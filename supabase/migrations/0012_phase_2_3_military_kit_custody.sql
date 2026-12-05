-- ============================================================================
-- Nizam ERP - Phase 2.3 Military & Personal Kit Custody Management
-- Migration: 0012_phase_2_3_military_kit_custody.sql
--
-- Scope:
--   1. Training Courses & Batches (training_courses, training_batches)
--   2. Configurable Trainee Statuses & Trainees (trainee_statuses, trainees)
--   3. Military Kit Catalog extending existing `items` (mission_kit_types, mission_kit_items)
--   4. Batch Kit Entitlement Plans (batch_kit_plans, batch_kit_plan_lines)
--   5. Personal Deliveries linked to posted Phase 2.2 `stock_issues` without double deduction
--      (trainee_kit_deliveries, trainee_kit_delivery_lines)
--   6. Paired Exchanges: Return old piece + Issue replacement (trainee_kit_exchanges, lines)
--   7. Graduation / Withdrawal Returns & Clearance (trainee_kit_returns, lines)
--   8. Standalone Damage & Loss Reports (kit_damage_loss_reports, lines)
--   9. Personal Custody State & Immutable Ledger (trainee_custody_items, trainee_custody_ledger)
--  10. 10 Filterable Reporting RPCs (with optional cost visibility)
--  11. RLS Policies, Triggers, Least-Privilege Grants & Audit Logging
--
-- Prerequisites (MUST be executed in Supabase BEFORE this migration):
--   - 0001_initial_schema.sql
--   - 0002_rls_and_security.sql
--   - 0003_seed_roles_departments.sql
--   - 0005_explicit_grants.sql
--   - 0008_phase_2_1_inventory_receiving.sql
--   - 0010_phase_2_2_issues_transfers_counts.sql (stock_issues / stock_issue_lines)
--
-- Design Guarantees:
--   * Zero duplicate item or variant tables (extends public.items & variant_label).
--   * Zero double stock deduction (deliveries allocate strictly from posted stock_issue_lines).
--   * Zero automatic financial fines or punitive salary deductions.
--   * Three existing roles only (admin, warehouse_manager, accountant).
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. Register Phase 2.3 Permissions (3 Existing Roles Only)
-- ============================================================================
INSERT INTO public.permissions (code, module, name_ar, description_ar)
VALUES
  ('missions.view',               'missions', 'عرض قسم المهمات والتجهيزات',        'الاطلاع على لوحة المهمات والعهد الشخصية وسجلاتها.'),
  ('missions.courses.manage',     'missions', 'إدارة الدورات والدفعات',            'إنشاء وتحديث وإغلاق الدورات التدريبية والدفعات.'),
  ('missions.trainees.view',      'missions', 'عرض سجل المتدربين',                 'الاطلاع على قائمة المتدربين وحالاتهم وعهدهم.'),
  ('missions.trainees.manage',    'missions', 'إدارة سجل المتدربين',               'تسجيل المتدربين وتحديث حالاتهم وبيانات التحاقهم.'),
  ('missions.catalog.manage',     'missions', 'إدارة دليل المهمات وإعداداتها',     'تصنيف أصناف التجهيزات وتحديد خصائص العهدة والمقاسات.'),
  ('missions.plans.manage',       'missions', 'إدارة خطط تجهيز الدفعات',           'إعداد وتعديل مقررات التجهيز لكل دفعة ومقارنتها بالمخزون.'),
  ('missions.deliveries.view',    'missions', 'عرض محاضر التسليم الشخصي',          'الاطلاع على محاضر تسليم المهمات للمتدربين.'),
  ('missions.deliveries.create',  'missions', 'إنشاء وتعديل محاضر التسليم',        'إنشاء وتعديل مسودات تسليم التجهيزات المرتبطة بسندات الصرف.'),
  ('missions.deliveries.submit',  'missions', 'إرسال محاضر التسليم للاعتماد',      'رفع محاضر التسليم المكتملة للمراجعة والاعتماد.'),
  ('missions.deliveries.approve', 'missions', 'اعتماد ورفض محاضر التسليم',         'مراجعة واعتماد أو رفض محاضر التسليم (مع فصل المهام).'),
  ('missions.deliveries.post',    'missions', 'ترحيل محاضر التسليم للعهد',         'تثبيت العهدة الشخصية للمتدربين والتحقق من سند الصرف المرحل.'),
  ('missions.exchanges.view',     'missions', 'عرض محاضر الاستبدال',               'الاطلاع على عمليات استبدال التجهيزات للمتدربين.'),
  ('missions.exchanges.create',   'missions', 'إنشاء محاضر الاستبدال',             'تسجيل طلبات استبدال القطع المستلمة بقطع بديلة.'),
  ('missions.exchanges.submit',   'missions', 'إرسال محاضر الاستبدال للاعتماد',    'رفع محاضر الاستبدال للمراجعة والاعتماد.'),
  ('missions.exchanges.approve',  'missions', 'اعتماد ورفض محاضر الاستبدال',       'مراجعة واعتماد أو رفض محاضر الاستبدال.'),
  ('missions.exchanges.post',     'missions', 'ترحيل الاستبدال للمخزون والعهدة',   'تنفيذ الاستبدال ذرياً وتحديث العهدة والمخزون عند اللزوم.'),
  ('missions.returns.view',       'missions', 'عرض محاضر الاسترجاع وإخلاء العهدة', 'الاطلاع على سجلات استرجاع المهمات عند التخرج أو الانسحاب.'),
  ('missions.returns.create',     'missions', 'تسجيل استرجاع المهمات',             'إنشاء محاضر استرجاع العهد القابلة للإرجاع وتسجيل حالتها.'),
  ('missions.returns.submit',     'missions', 'إرسال محاضر الاسترجاع للاعتماد',    'إرسال محاضر الاسترجاع للاعتماد.'),
  ('missions.returns.approve',    'missions', 'اعتماد ورفض محاضر الاسترجاع',       'مراجعة واعتماد محاضر الاسترجاع وأسباب عدم الإرجاع.'),
  ('missions.returns.post',       'missions', 'ترحيل محاضر الاسترجاع',             'تثبيت المرتجع في العهدة والمخزون للقطع الصالحة.'),
  ('missions.custody.close',      'missions', 'اعتماد إغلاق عهدة المتدرب',         'إغلاق عهدة المتدرب نهائياً بعد استكمال الإرجاع أو التسوية المعتمدة.'),
  ('missions.damage_loss.view',   'missions', 'عرض محاضر التالف والمفقود',         'الاطلاع على بلاغات التلف والفقد للعهد الشخصية والمخزنية.'),
  ('missions.damage_loss.create', 'missions', 'إعداد محاضر التالف والمفقود',       'إنشاء وتعديل مسودات محاضر التلف والفقد.'),
  ('missions.damage_loss.submit', 'missions', 'إرسال محاضر التالف والمفقود',       'رفع بلاغات التلف والفقد للاعتماد الإداري.'),
  ('missions.damage_loss.approve','missions', 'اعتماد ورفض محاضر التالف والمفقود', 'مراجعة واعتماد أو رفض محاضر التلف والفقد.'),
  ('missions.damage_loss.post',   'missions', 'ترحيل محاضر التالف والمفقود',       'إغلاق واعتماد أثر التلف والفقد على العهدة أو المخزون.'),
  ('missions.reports.view',       'missions', 'عرض تقارير المهمات والتجهيزات',     'الاطلاع على تقارير العهد والمقاسات والتجهيزات والتالف والمفقود.')
ON CONFLICT (code) DO UPDATE SET
  module = EXCLUDED.module,
  name_ar = EXCLUDED.name_ar,
  description_ar = EXCLUDED.description_ar;

WITH role_map AS (SELECT id, code FROM public.roles),
     perm_map AS (SELECT id, code FROM public.permissions)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM role_map r
JOIN perm_map p ON (
  (r.code = 'admin' AND p.code LIKE 'missions.%')
  OR (r.code = 'warehouse_manager' AND p.code IN (
    'missions.view',
    'missions.trainees.view',
    'missions.catalog.manage',
    'missions.plans.manage',
    'missions.deliveries.view', 'missions.deliveries.create', 'missions.deliveries.submit',
    'missions.exchanges.view',  'missions.exchanges.create',  'missions.exchanges.submit',
    'missions.returns.view',    'missions.returns.create',    'missions.returns.submit',
    'missions.damage_loss.view','missions.damage_loss.create','missions.damage_loss.submit',
    'missions.reports.view'
  ))
  OR (r.code = 'accountant' AND p.code IN (
    'missions.view',
    'missions.trainees.view',
    'missions.deliveries.view',
    'missions.exchanges.view',
    'missions.returns.view',
    'missions.damage_loss.view',
    'missions.reports.view'
  ))
)
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- ============================================================================
-- 2. Courses, Batches & Trainees
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.training_courses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name_ar TEXT NOT NULL,
  description TEXT,
  start_date DATE NOT NULL,
  end_date DATE,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'active', 'completed', 'cancelled')),
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date)
);

CREATE TABLE IF NOT EXISTS public.training_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID NOT NULL REFERENCES public.training_courses(id) ON DELETE RESTRICT,
  code TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE,
  target_trainees_count INT NOT NULL DEFAULT 0 CHECK (target_trainees_count >= 0),
  enrolled_trainees_count INT NOT NULL DEFAULT 0 CHECK (enrolled_trainees_count >= 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('planned', 'open', 'in_training', 'closed', 'cancelled')),
  closed_at TIMESTAMPTZ,
  closed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  notes TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (course_id, code),
  UNIQUE (id, course_id),
  CHECK (end_date IS NULL OR end_date >= start_date),
  CHECK (status <> 'closed' OR closed_at IS NOT NULL)
);

-- Configurable Trainee Statuses (No hardcoded code limit in application)
CREATE TABLE IF NOT EXISTS public.trainee_statuses (
  code TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  description_ar TEXT,
  is_terminal BOOLEAN NOT NULL DEFAULT false,
  requires_clearance BOOLEAN NOT NULL DEFAULT false,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.trainee_statuses (code, name_ar, description_ar, is_terminal, requires_clearance, sort_order)
VALUES
  ('active',    'مستمر',          'المتدرب على رأس التدريب حالياً.',                           false, false, 1),
  ('graduated', 'متخرج',          'أنهى المتدرب الدورة التدريبية.',                            true,  true,  2),
  ('withdrawn', 'منسحب',          'انسحب المتدرب من الدورة ويلزم استرجاع العهد القابلة للإرجاع.', true,  true,  3),
  ('suspended', 'موقوف إدارياً',  'إيقاف إداري مؤقت عن التدريب.',                              false, false, 4)
ON CONFLICT (code) DO UPDATE SET
  name_ar = EXCLUDED.name_ar,
  description_ar = EXCLUDED.description_ar,
  is_terminal = EXCLUDED.is_terminal,
  requires_clearance = EXCLUDED.requires_clearance;

-- Trainees Registry (Strictly supply-relevant administrative fields; NO sensitive PII/medical/security data)
CREATE TABLE IF NOT EXISTS public.trainees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trainee_number TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  course_id UUID NOT NULL REFERENCES public.training_courses(id) ON DELETE RESTRICT,
  batch_id UUID NOT NULL,
  enrollment_date DATE NOT NULL,
  status_code TEXT NOT NULL DEFAULT 'active' REFERENCES public.trainee_statuses(code) ON DELETE RESTRICT,
  admin_notes TEXT,
  custody_closed BOOLEAN NOT NULL DEFAULT false,
  custody_closed_at TIMESTAMPTZ,
  custody_closed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  custody_closure_notes TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (batch_id, course_id) REFERENCES public.training_batches(id, course_id) ON DELETE RESTRICT
);

-- ============================================================================
-- 3. Military Kit Catalog (Extends existing public.items, NO duplicate items)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.mission_kit_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name_ar TEXT NOT NULL,
  description_ar TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.mission_kit_types (code, name_ar, description_ar, sort_order)
VALUES
  ('UNIFORM',       'الملابس والزي',         'البدلات والسترات والقبعات التدريبية.',             1),
  ('BOOTS',         'البيادات والأحذية',     'البيادات والأحذية الرياضية والتدريبية.',          2),
  ('COVERS',        'الأغطية',               'البطانيات والمفارش والأغطية الميدانية.',         3),
  ('SOCKS',         'الجوارب',               'الجوارب التدريبية واليومية.',                     4),
  ('PERSONAL_GEAR', 'المستلزمات الشخصية',    'الأحزمة والحقائب والمطارات والمهمات الفردية.',    5)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.mission_kit_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID UNIQUE NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  kit_type_id UUID NOT NULL REFERENCES public.mission_kit_types(id) ON DELETE RESTRICT,
  custody_kind TEXT NOT NULL CHECK (custody_kind IN ('returnable', 'consumable')),
  is_exchangeable BOOLEAN NOT NULL DEFAULT true,
  requires_size BOOLEAN NOT NULL DEFAULT false,
  requires_variant BOOLEAN NOT NULL DEFAULT false,
  default_condition TEXT NOT NULL DEFAULT 'new' CHECK (default_condition IN ('new', 'used_good', 'used_fair')),
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 4. Batch Kit Entitlement Plans (No auto-issue created!)
-- ============================================================================
CREATE SEQUENCE IF NOT EXISTS public.batch_kit_plan_number_seq START 1 INCREMENT 1;

CREATE TABLE IF NOT EXISTS public.batch_kit_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_number TEXT UNIQUE NOT NULL,
  batch_id UUID UNIQUE NOT NULL REFERENCES public.training_batches(id) ON DELETE RESTRICT,
  warehouse_id UUID REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.batch_kit_plan_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id UUID NOT NULL REFERENCES public.batch_kit_plans(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  quantity_per_trainee NUMERIC(18, 4) NOT NULL CHECK (quantity_per_trainee > 0),
  required_variant_label TEXT,
  size_distribution JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (plan_id, line_no),
  UNIQUE (plan_id, item_id, required_variant_label)
);

-- ============================================================================
-- 5. Personal Delivery Records (Linked to posted Phase 2.2 stock_issues)
-- ============================================================================
CREATE SEQUENCE IF NOT EXISTS public.kit_delivery_number_seq START 1 INCREMENT 1;

CREATE TABLE IF NOT EXISTS public.trainee_kit_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_number TEXT UNIQUE NOT NULL,
  trainee_id UUID NOT NULL REFERENCES public.trainees(id) ON DELETE RESTRICT,
  course_id UUID NOT NULL REFERENCES public.training_courses(id) ON DELETE RESTRICT,
  batch_id UUID NOT NULL,
  delivery_date DATE NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  stock_issue_id UUID NOT NULL REFERENCES public.stock_issues(id) ON DELETE RESTRICT,
  delivered_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  delivered_by_name TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'posted', 'rejected')),
  total_planned_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_planned_quantity >= 0),
  total_delivered_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_delivered_quantity >= 0),
  notes TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_name TEXT NOT NULL,
  submitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ,
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  rejected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT,
  posted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  posted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (batch_id, course_id) REFERENCES public.training_batches(id, course_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.trainee_kit_delivery_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id UUID NOT NULL REFERENCES public.trainee_kit_deliveries(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  stock_issue_line_id UUID NOT NULL REFERENCES public.stock_issue_lines(id) ON DELETE RESTRICT,
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  variant_label TEXT,
  custody_kind TEXT NOT NULL CHECK (custody_kind IN ('returnable', 'consumable')),
  planned_quantity NUMERIC(18, 4) NOT NULL CHECK (planned_quantity > 0),
  delivered_quantity NUMERIC(18, 4) NOT NULL CHECK (delivered_quantity > 0),
  delivery_condition TEXT NOT NULL DEFAULT 'new' CHECK (delivery_condition IN ('new', 'used_good', 'used_fair')),
  delivered_date DATE NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (delivery_id, line_no),
  UNIQUE (delivery_id, stock_issue_line_id, item_id, variant_label)
);

-- ============================================================================
-- 6. Paired Kit Exchanges Header & Lines (Must exist before custody FK)
-- ============================================================================
CREATE SEQUENCE IF NOT EXISTS public.kit_exchange_number_seq START 1 INCREMENT 1;

CREATE TABLE IF NOT EXISTS public.trainee_kit_exchanges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exchange_number TEXT UNIQUE NOT NULL,
  trainee_id UUID NOT NULL REFERENCES public.trainees(id) ON DELETE RESTRICT,
  course_id UUID NOT NULL REFERENCES public.training_courses(id) ON DELETE RESTRICT,
  batch_id UUID NOT NULL,
  exchange_date DATE NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  replacement_stock_issue_id UUID REFERENCES public.stock_issues(id) ON DELETE RESTRICT,
  responsible_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  responsible_by_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'posted', 'rejected')),
  notes TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_name TEXT NOT NULL,
  submitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ,
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  rejected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT,
  posted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  posted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (batch_id, course_id) REFERENCES public.training_batches(id, course_id) ON DELETE RESTRICT
);

-- ============================================================================
-- 7. Trainee Personal Custody Positions (Mutated ONLY inside custody RPCs)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.trainee_custody_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trainee_id UUID NOT NULL REFERENCES public.trainees(id) ON DELETE RESTRICT,
  course_id UUID NOT NULL REFERENCES public.training_courses(id) ON DELETE RESTRICT,
  batch_id UUID NOT NULL,
  delivery_id UUID REFERENCES public.trainee_kit_deliveries(id) ON DELETE RESTRICT,
  delivery_line_id UUID UNIQUE REFERENCES public.trainee_kit_delivery_lines(id) ON DELETE RESTRICT,
  source_exchange_id UUID REFERENCES public.trainee_kit_exchanges(id) ON DELETE RESTRICT,
  source_exchange_line_id UUID UNIQUE,
  stock_issue_id UUID REFERENCES public.stock_issues(id) ON DELETE RESTRICT,
  stock_issue_line_id UUID REFERENCES public.stock_issue_lines(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  variant_label TEXT,
  custody_kind TEXT NOT NULL CHECK (custody_kind IN ('returnable', 'consumable')),
  delivery_condition TEXT NOT NULL DEFAULT 'new' CHECK (delivery_condition IN ('new', 'used_good', 'used_fair')),
  original_quantity NUMERIC(18, 4) NOT NULL CHECK (original_quantity > 0),
  returned_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (returned_quantity >= 0),
  exchanged_out_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (exchanged_out_quantity >= 0),
  damaged_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (damaged_quantity >= 0),
  lost_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (lost_quantity >= 0),
  remaining_quantity NUMERIC(18, 4) GENERATED ALWAYS AS (
    original_quantity - returned_quantity - exchanged_out_quantity - damaged_quantity - lost_quantity
  ) STORED,
  clearance_status TEXT NOT NULL DEFAULT 'open' CHECK (
    clearance_status IN ('open', 'partial_return', 'fully_returned', 'not_returned', 'consumable_exempt', 'closed')
  ),
  non_return_reason TEXT,
  non_return_approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  delivered_date DATE NOT NULL,
  last_event_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (batch_id, course_id) REFERENCES public.training_batches(id, course_id) ON DELETE RESTRICT,
  CHECK (
    (delivery_line_id IS NOT NULL AND source_exchange_line_id IS NULL)
    OR (delivery_line_id IS NULL AND source_exchange_line_id IS NOT NULL)
  ),
  CHECK (returned_quantity + exchanged_out_quantity + damaged_quantity + lost_quantity <= original_quantity)
);

CREATE TABLE IF NOT EXISTS public.trainee_kit_exchange_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exchange_id UUID NOT NULL REFERENCES public.trainee_kit_exchanges(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  custody_item_id UUID NOT NULL REFERENCES public.trainee_custody_items(id) ON DELETE RESTRICT,
  returned_item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  old_variant_label TEXT,
  returned_condition TEXT NOT NULL CHECK (returned_condition IN ('reusable', 'damaged')),
  exchange_reason TEXT NOT NULL,
  replacement_item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  replacement_unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  replacement_variant_label TEXT,
  replacement_stock_issue_line_id UUID REFERENCES public.stock_issue_lines(id) ON DELETE RESTRICT,
  quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
  return_movement_id UUID REFERENCES public.stock_movements(id) ON DELETE RESTRICT,
  issue_movement_id UUID REFERENCES public.stock_movements(id) ON DELETE RESTRICT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (exchange_id, line_no),
  UNIQUE (exchange_id, custody_item_id)
);

ALTER TABLE public.trainee_custody_items
  DROP CONSTRAINT IF EXISTS fk_custody_source_exchange_line;
ALTER TABLE public.trainee_custody_items
  ADD CONSTRAINT fk_custody_source_exchange_line
  FOREIGN KEY (source_exchange_line_id) REFERENCES public.trainee_kit_exchange_lines(id) ON DELETE RESTRICT;

-- ============================================================================
-- 8. Returns Upon Graduation / Withdrawal / Transfer
-- ============================================================================
CREATE SEQUENCE IF NOT EXISTS public.kit_return_number_seq START 1 INCREMENT 1;

CREATE TABLE IF NOT EXISTS public.trainee_kit_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_number TEXT UNIQUE NOT NULL,
  trainee_id UUID NOT NULL REFERENCES public.trainees(id) ON DELETE RESTRICT,
  course_id UUID NOT NULL REFERENCES public.training_courses(id) ON DELETE RESTRICT,
  batch_id UUID NOT NULL,
  return_date DATE NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  return_trigger TEXT NOT NULL DEFAULT 'graduation' CHECK (return_trigger IN ('graduation', 'withdrawal', 'transfer', 'administrative')),
  received_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  received_by_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'posted', 'rejected')),
  notes TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_name TEXT NOT NULL,
  submitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ,
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  rejected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT,
  posted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  posted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (batch_id, course_id) REFERENCES public.training_batches(id, course_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.trainee_kit_return_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id UUID NOT NULL REFERENCES public.trainee_kit_returns(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  custody_item_id UUID NOT NULL REFERENCES public.trainee_custody_items(id) ON DELETE RESTRICT,
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  variant_label TEXT,
  custody_kind TEXT NOT NULL CHECK (custody_kind IN ('returnable', 'consumable')),
  original_quantity NUMERIC(18, 4) NOT NULL CHECK (original_quantity > 0),
  returned_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (returned_quantity >= 0),
  remaining_after_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (remaining_after_quantity >= 0),
  return_outcome TEXT NOT NULL CHECK (return_outcome IN ('fully_returned', 'partial_return', 'not_returned', 'consumable_exempt')),
  piece_condition TEXT CHECK (piece_condition IS NULL OR piece_condition IN ('reusable', 'damaged', 'unusable')),
  non_return_reason TEXT,
  stock_movement_id UUID REFERENCES public.stock_movements(id) ON DELETE RESTRICT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (return_id, line_no),
  UNIQUE (return_id, custody_item_id),
  CHECK (
    (return_outcome = 'not_returned' AND returned_quantity = 0 AND COALESCE(TRIM(non_return_reason), '') <> '')
    OR (return_outcome = 'partial_return' AND returned_quantity > 0 AND COALESCE(TRIM(non_return_reason), '') <> '')
    OR (return_outcome IN ('fully_returned', 'consumable_exempt'))
  )
);

-- ============================================================================
-- 9. Standalone Damage & Loss Reports (Distinguishes Custody vs Warehouse Stock)
-- ============================================================================
CREATE SEQUENCE IF NOT EXISTS public.kit_damage_loss_number_seq START 1 INCREMENT 1;

CREATE TABLE IF NOT EXISTS public.kit_damage_loss_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_number TEXT UNIQUE NOT NULL,
  report_date DATE NOT NULL,
  report_type TEXT NOT NULL CHECK (report_type IN ('damage', 'loss')),
  report_scope TEXT NOT NULL CHECK (report_scope IN ('trainee_custody', 'warehouse_stock')),
  trainee_id UUID REFERENCES public.trainees(id) ON DELETE RESTRICT,
  course_id UUID REFERENCES public.training_courses(id) ON DELETE RESTRICT,
  batch_id UUID,
  warehouse_id UUID REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  description TEXT NOT NULL,
  attachment_paths JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'posted', 'rejected')),
  decision_notes TEXT,
  closed_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_name TEXT NOT NULL,
  submitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ,
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  rejected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT,
  posted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  posted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (report_scope = 'trainee_custody' AND trainee_id IS NOT NULL)
    OR (report_scope = 'warehouse_stock' AND warehouse_id IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.kit_damage_loss_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES public.kit_damage_loss_reports(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  custody_item_id UUID REFERENCES public.trainee_custody_items(id) ON DELETE RESTRICT,
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  variant_label TEXT,
  quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
  stock_movement_id UUID REFERENCES public.stock_movements(id) ON DELETE RESTRICT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (report_id, line_no)
);

-- ============================================================================
-- 10. Immutable Trainee Personal Custody Historical Ledger
-- ============================================================================
CREATE SEQUENCE IF NOT EXISTS public.custody_ledger_number_seq START 1 INCREMENT 1;

CREATE TABLE IF NOT EXISTS public.trainee_custody_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_number TEXT UNIQUE NOT NULL,
  trainee_id UUID NOT NULL REFERENCES public.trainees(id) ON DELETE RESTRICT,
  course_id UUID NOT NULL REFERENCES public.training_courses(id) ON DELETE RESTRICT,
  batch_id UUID NOT NULL REFERENCES public.training_batches(id) ON DELETE RESTRICT,
  custody_item_id UUID NOT NULL REFERENCES public.trainee_custody_items(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (
    event_type IN ('delivery', 'exchange_return', 'exchange_issue', 'return', 'damage', 'loss', 'non_return_recorded')
  ),
  document_type TEXT NOT NULL,
  document_id UUID NOT NULL,
  source_line_id UUID NOT NULL,
  document_number TEXT NOT NULL,
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  variant_label TEXT,
  quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
  signed_custody_delta NUMERIC(18, 4) NOT NULL,
  condition_label TEXT,
  stock_movement_id UUID REFERENCES public.stock_movements(id) ON DELETE RESTRICT,
  event_date DATE NOT NULL,
  notes TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (document_type, source_line_id, event_type)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_training_batches_course ON public.training_batches(course_id, status);
CREATE INDEX IF NOT EXISTS idx_trainees_course_batch ON public.trainees(course_id, batch_id, status_code);
CREATE INDEX IF NOT EXISTS idx_trainees_number ON public.trainees(trainee_number);
CREATE INDEX IF NOT EXISTS idx_mission_kit_items_type ON public.mission_kit_items(kit_type_id, is_active);
CREATE INDEX IF NOT EXISTS idx_kit_deliveries_trainee ON public.trainee_kit_deliveries(trainee_id, delivery_date DESC);
CREATE INDEX IF NOT EXISTS idx_kit_deliveries_issue ON public.trainee_kit_deliveries(stock_issue_id, status);
CREATE INDEX IF NOT EXISTS idx_kit_delivery_lines_issue_line ON public.trainee_kit_delivery_lines(stock_issue_line_id);
CREATE INDEX IF NOT EXISTS idx_custody_items_trainee ON public.trainee_custody_items(trainee_id, item_id);
CREATE INDEX IF NOT EXISTS idx_custody_items_batch ON public.trainee_custody_items(batch_id, clearance_status);
CREATE INDEX IF NOT EXISTS idx_custody_ledger_trainee_date ON public.trainee_custody_ledger(trainee_id, event_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kit_exchanges_trainee ON public.trainee_kit_exchanges(trainee_id, exchange_date DESC);
CREATE INDEX IF NOT EXISTS idx_kit_returns_trainee ON public.trainee_kit_returns(trainee_id, return_date DESC);
CREATE INDEX IF NOT EXISTS idx_kit_damage_loss_scope ON public.kit_damage_loss_reports(report_scope, status, report_date DESC);
CREATE INDEX IF NOT EXISTS idx_kit_damage_loss_trainee ON public.kit_damage_loss_reports(trainee_id, status);

-- ============================================================================
-- 11. Triggers: Sync Batch Counts, Immutability, & Workflow Guards
-- ============================================================================
-- 11.1 Keep training_batches.enrolled_trainees_count synchronized automatically
CREATE OR REPLACE FUNCTION public.sync_batch_trainee_count()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch_id UUID;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    UPDATE public.training_batches
    SET enrolled_trainees_count = (
      SELECT COUNT(*) FROM public.trainees WHERE batch_id = OLD.batch_id
    ),
    updated_at = now()
    WHERE id = OLD.batch_id;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_batch_id := NEW.batch_id;
    UPDATE public.training_batches
    SET enrolled_trainees_count = (
      SELECT COUNT(*) FROM public.trainees WHERE batch_id = v_batch_id
    ),
    updated_at = now()
    WHERE id = v_batch_id;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_batch_trainee_count ON public.trainees;
CREATE TRIGGER trg_sync_batch_trainee_count
  AFTER INSERT OR UPDATE OF batch_id OR DELETE ON public.trainees
  FOR EACH ROW EXECUTE FUNCTION public.sync_batch_trainee_count();

-- 11.2 Protect trainee_custody_items & trainee_custody_ledger
CREATE OR REPLACE FUNCTION public.protect_trainee_custody_items()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'سجل العهدة الشخصية محفوظ تاريخياً ولا يمكن حذفه.';
  END IF;
  IF current_setting('nizam.custody_tx', true) IS DISTINCT FROM 'authorized' THEN
    RAISE EXCEPTION 'يُحظر تعديل سجل العهدة الشخصية مباشرة؛ يتم التحديث حصرياً عبر العمليات المعتمدة.';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_trainee_custody_items ON public.trainee_custody_items;
CREATE TRIGGER trg_protect_trainee_custody_items
  BEFORE INSERT OR UPDATE OR DELETE ON public.trainee_custody_items
  FOR EACH ROW EXECUTE FUNCTION public.protect_trainee_custody_items();

CREATE OR REPLACE FUNCTION public.protect_trainee_custody_ledger()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    RAISE EXCEPTION 'السجل التاريخي للعهدة الشخصية ثابت وغير قابل للتعديل أو الحذف.';
  END IF;
  IF current_setting('nizam.custody_tx', true) IS DISTINCT FROM 'authorized' THEN
    RAISE EXCEPTION 'يُنشأ قيد السجل التاريخي للعهدة تلقائياً عبر الترحيل المعتمد فقط.';
  END IF;
  IF COALESCE(TRIM(NEW.entry_number), '') = '' THEN
    NEW.entry_number := 'CLG-' || to_char(NEW.event_date, 'YYYY') || '-' || lpad(nextval('public.custody_ledger_number_seq')::text, 6, '0');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_trainee_custody_ledger ON public.trainee_custody_ledger;
CREATE TRIGGER trg_protect_trainee_custody_ledger
  BEFORE INSERT OR UPDATE OR DELETE ON public.trainee_custody_ledger
  FOR EACH ROW EXECUTE FUNCTION public.protect_trainee_custody_ledger();

-- 11.3 Generic Document Header Workflow Protection for Phase 2.3 Docs
CREATE OR REPLACE FUNCTION public.protect_mission_document_header()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wf TEXT;
  v_seq_name TEXT;
  v_prefix TEXT;
  v_doc_date DATE;
BEGIN
  v_wf := current_setting('nizam.mission_workflow', true);

  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('pending_approval', 'approved', 'posted') THEN
      RAISE EXCEPTION 'لا يمكن حذف مستند مهمات مرسل للاعتماد أو معتمد أو مرحّل.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF TG_TABLE_NAME = 'trainee_kit_deliveries' THEN
      v_seq_name := 'public.kit_delivery_number_seq'; v_prefix := 'KDL'; v_doc_date := NEW.delivery_date;
      IF COALESCE(TRIM(NEW.delivery_number), '') = '' THEN
        NEW.delivery_number := v_prefix || '-' || to_char(v_doc_date, 'YYYY') || '-' || lpad(nextval(v_seq_name)::text, 5, '0');
      END IF;
    ELSIF TG_TABLE_NAME = 'trainee_kit_exchanges' THEN
      v_seq_name := 'public.kit_exchange_number_seq'; v_prefix := 'KEX'; v_doc_date := NEW.exchange_date;
      IF COALESCE(TRIM(NEW.exchange_number), '') = '' THEN
        NEW.exchange_number := v_prefix || '-' || to_char(v_doc_date, 'YYYY') || '-' || lpad(nextval(v_seq_name)::text, 5, '0');
      END IF;
    ELSIF TG_TABLE_NAME = 'trainee_kit_returns' THEN
      v_seq_name := 'public.kit_return_number_seq'; v_prefix := 'KRT'; v_doc_date := NEW.return_date;
      IF COALESCE(TRIM(NEW.return_number), '') = '' THEN
        NEW.return_number := v_prefix || '-' || to_char(v_doc_date, 'YYYY') || '-' || lpad(nextval(v_seq_name)::text, 5, '0');
      END IF;
    ELSIF TG_TABLE_NAME = 'kit_damage_loss_reports' THEN
      v_seq_name := 'public.kit_damage_loss_number_seq'; v_prefix := 'DLR'; v_doc_date := NEW.report_date;
      IF COALESCE(TRIM(NEW.report_number), '') = '' THEN
        NEW.report_number := v_prefix || '-' || to_char(v_doc_date, 'YYYY') || '-' || lpad(nextval(v_seq_name)::text, 5, '0');
      END IF;
    END IF;

    IF v_wf IS DISTINCT FROM 'create_authorized' THEN
      NEW.status := 'draft';
      NEW.submitted_by := NULL; NEW.submitted_at := NULL;
      NEW.approved_by := NULL;  NEW.approved_by_name := NULL; NEW.approved_at := NULL;
      NEW.rejected_by := NULL;  NEW.rejected_at := NULL;      NEW.rejection_reason := NULL;
      NEW.posted_by := NULL;    NEW.posted_at := NULL;
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- UPDATE
  IF OLD.status = 'posted' THEN
    RAISE EXCEPTION 'المستندات المرحلة في وحدة المهمات محمية بالكامل ولا يمكن تعديلها أو حذفها.';
  END IF;

  IF OLD.status IN ('pending_approval', 'approved') AND v_wf IS DISTINCT FROM 'workflow_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تعديل مستند قيد الاعتماد أو معتمد بشكل مباشر؛ استخدم إجراءات الاعتماد والترحيل المعتمدة.';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     AND v_wf IS DISTINCT FROM 'workflow_authorized'
     AND v_wf IS DISTINCT FROM 'update_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تغيير حالة المستند خارج دورة الاعتماد المعتمدة.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_kit_deliveries ON public.trainee_kit_deliveries;
CREATE TRIGGER trg_protect_kit_deliveries
  BEFORE INSERT OR UPDATE OR DELETE ON public.trainee_kit_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.protect_mission_document_header();

DROP TRIGGER IF EXISTS trg_protect_kit_exchanges ON public.trainee_kit_exchanges;
CREATE TRIGGER trg_protect_kit_exchanges
  BEFORE INSERT OR UPDATE OR DELETE ON public.trainee_kit_exchanges
  FOR EACH ROW EXECUTE FUNCTION public.protect_mission_document_header();

DROP TRIGGER IF EXISTS trg_protect_kit_returns ON public.trainee_kit_returns;
CREATE TRIGGER trg_protect_kit_returns
  BEFORE INSERT OR UPDATE OR DELETE ON public.trainee_kit_returns
  FOR EACH ROW EXECUTE FUNCTION public.protect_mission_document_header();

DROP TRIGGER IF EXISTS trg_protect_kit_damage_loss ON public.kit_damage_loss_reports;
CREATE TRIGGER trg_protect_kit_damage_loss
  BEFORE INSERT OR UPDATE OR DELETE ON public.kit_damage_loss_reports
  FOR EACH ROW EXECUTE FUNCTION public.protect_mission_document_header();

-- 11.4 Protect Delivery Lines & Sync Delivery Totals
CREATE OR REPLACE FUNCTION public.protect_delivery_lines()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deliv RECORD;
  v_wf TEXT;
BEGIN
  v_wf := current_setting('nizam.mission_workflow', true);
  SELECT status INTO v_deliv FROM public.trainee_kit_deliveries
  WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.delivery_id ELSE NEW.delivery_id END;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'محضر التسليم غير موجود.';
  END IF;
  IF v_deliv.status = 'posted' OR (v_deliv.status IN ('pending_approval', 'approved') AND v_wf IS DISTINCT FROM 'workflow_authorized') THEN
    RAISE EXCEPTION 'لا يمكن تعديل أو حذف أسطر محضر تسليم مرسل للاعتماد أو معتمد أو مرحّل.';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_delivery_lines ON public.trainee_kit_delivery_lines;
CREATE TRIGGER trg_protect_delivery_lines
  BEFORE INSERT OR UPDATE OR DELETE ON public.trainee_kit_delivery_lines
  FOR EACH ROW EXECUTE FUNCTION public.protect_delivery_lines();

CREATE OR REPLACE FUNCTION public.sync_delivery_totals()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  v_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.delivery_id ELSE NEW.delivery_id END;
  IF NOT EXISTS (SELECT 1 FROM public.trainee_kit_deliveries WHERE id = v_id) THEN
    RETURN NULL;
  END IF;
  PERFORM set_config('nizam.mission_workflow', 'update_authorized', true);
  UPDATE public.trainee_kit_deliveries
  SET total_planned_quantity = COALESCE((SELECT SUM(planned_quantity) FROM public.trainee_kit_delivery_lines WHERE delivery_id = v_id), 0),
      total_delivered_quantity = COALESCE((SELECT SUM(delivered_quantity) FROM public.trainee_kit_delivery_lines WHERE delivery_id = v_id), 0)
  WHERE id = v_id;
  PERFORM set_config('nizam.mission_workflow', '', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_delivery_totals ON public.trainee_kit_delivery_lines;
CREATE TRIGGER trg_sync_delivery_totals
  AFTER INSERT OR UPDATE OR DELETE ON public.trainee_kit_delivery_lines
  FOR EACH ROW EXECUTE FUNCTION public.sync_delivery_totals();

-- Protect child lines of exchanges, returns, damage/loss once submitted/posted
CREATE OR REPLACE FUNCTION public.protect_mission_child_lines()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status TEXT;
  v_wf TEXT;
BEGIN
  v_wf := current_setting('nizam.mission_workflow', true);

  IF TG_TABLE_NAME = 'trainee_kit_exchange_lines' THEN
    SELECT status INTO v_status FROM public.trainee_kit_exchanges
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.exchange_id ELSE NEW.exchange_id END;
  ELSIF TG_TABLE_NAME = 'trainee_kit_return_lines' THEN
    SELECT status INTO v_status FROM public.trainee_kit_returns
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.return_id ELSE NEW.return_id END;
  ELSIF TG_TABLE_NAME = 'kit_damage_loss_lines' THEN
    SELECT status INTO v_status FROM public.kit_damage_loss_reports
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.report_id ELSE NEW.report_id END;
  END IF;

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'المستند الأب غير موجود.';
  END IF;
  IF v_status = 'posted' OR (v_status IN ('pending_approval', 'approved') AND v_wf IS DISTINCT FROM 'workflow_authorized') THEN
    RAISE EXCEPTION 'لا يمكن تعديل أو حذف أسطر مستند مرسل للاعتماد أو معتمد أو مرحّل.';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_exchange_lines ON public.trainee_kit_exchange_lines;
CREATE TRIGGER trg_protect_exchange_lines
  BEFORE INSERT OR UPDATE OR DELETE ON public.trainee_kit_exchange_lines
  FOR EACH ROW EXECUTE FUNCTION public.protect_mission_child_lines();

DROP TRIGGER IF EXISTS trg_protect_return_lines ON public.trainee_kit_return_lines;
CREATE TRIGGER trg_protect_return_lines
  BEFORE INSERT OR UPDATE OR DELETE ON public.trainee_kit_return_lines
  FOR EACH ROW EXECUTE FUNCTION public.protect_mission_child_lines();

DROP TRIGGER IF EXISTS trg_protect_damage_loss_lines ON public.kit_damage_loss_lines;
CREATE TRIGGER trg_protect_damage_loss_lines
  BEFORE INSERT OR UPDATE OR DELETE ON public.kit_damage_loss_lines
  FOR EACH ROW EXECUTE FUNCTION public.protect_mission_child_lines();

-- ============================================================================
-- 12. Transactional RPCs
-- ============================================================================

-- 12A. Batch Kit Plan Live Availability Comparison (Read-Only, NO auto stock issue)
CREATE OR REPLACE FUNCTION public.get_batch_kit_plan_availability(
  p_plan_id UUID,
  p_warehouse_id UUID DEFAULT NULL
)
RETURNS TABLE (
  line_id UUID,
  item_id UUID,
  item_code TEXT,
  item_name_ar TEXT,
  unit_name_ar TEXT,
  custody_kind TEXT,
  quantity_per_trainee NUMERIC(18, 4),
  batch_trainees_count INT,
  total_required_quantity NUMERIC(18, 4),
  available_warehouse_stock NUMERIC(18, 4),
  shortage_quantity NUMERIC(18, 4)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan RECORD;
  v_trainees INT;
  v_wh_id UUID;
BEGIN
  IF NOT public.has_permission('missions.view') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على خطط تجهيز الدفعات.';
  END IF;

  SELECT p.*, b.enrolled_trainees_count, b.target_trainees_count
  INTO v_plan
  FROM public.batch_kit_plans p
  JOIN public.training_batches b ON b.id = p.batch_id
  WHERE p.id = p_plan_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'خطة تجهيز الدفعة غير موجودة.';
  END IF;

  v_trainees := GREATEST(v_plan.enrolled_trainees_count, v_plan.target_trainees_count);
  v_wh_id := COALESCE(p_warehouse_id, v_plan.warehouse_id);

  RETURN QUERY
  SELECT
    l.id,
    i.id,
    i.code,
    i.name_ar,
    u.name_ar,
    COALESCE(mki.custody_kind, 'returnable'),
    l.quantity_per_trainee,
    v_trainees,
    (l.quantity_per_trainee * v_trainees)::NUMERIC(18, 4) AS total_required_quantity,
    COALESCE((
      SELECT SUM(ws.quantity_on_hand)
      FROM public.warehouse_stock ws
      JOIN public.warehouses w ON w.id = ws.warehouse_id
      WHERE ws.item_id = l.item_id
        AND w.is_active = true
        AND (v_wh_id IS NULL OR ws.warehouse_id = v_wh_id)
    ), 0)::NUMERIC(18, 4) AS available_warehouse_stock,
    GREATEST(
      (l.quantity_per_trainee * v_trainees) - COALESCE((
        SELECT SUM(ws.quantity_on_hand)
        FROM public.warehouse_stock ws
        JOIN public.warehouses w ON w.id = ws.warehouse_id
        WHERE ws.item_id = l.item_id
          AND w.is_active = true
          AND (v_wh_id IS NULL OR ws.warehouse_id = v_wh_id)
      ), 0),
      0
    )::NUMERIC(18, 4) AS shortage_quantity
  FROM public.batch_kit_plan_lines l
  JOIN public.items i ON i.id = l.item_id
  JOIN public.measure_units u ON u.id = l.unit_id
  LEFT JOIN public.mission_kit_items mki ON mki.item_id = l.item_id
  WHERE l.plan_id = p_plan_id
  ORDER BY l.line_no ASC;
END;
$$;

-- 12B. Unallocated Posted Issue Lines Helper (Prevents over-allocation / double-deduction)
CREATE OR REPLACE FUNCTION public.get_unallocated_mission_issue_lines(
  p_warehouse_id UUID DEFAULT NULL
)
RETURNS TABLE (
  stock_issue_id UUID,
  issue_number TEXT,
  issue_date DATE,
  warehouse_id UUID,
  warehouse_name_ar TEXT,
  stock_issue_line_id UUID,
  item_id UUID,
  item_code TEXT,
  item_name_ar TEXT,
  unit_id UUID,
  unit_name_ar TEXT,
  variant_label TEXT,
  custody_kind TEXT,
  issued_quantity NUMERIC(18, 4),
  allocated_quantity NUMERIC(18, 4),
  remaining_to_allocate NUMERIC(18, 4)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_permission('missions.deliveries.view') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على أرصدة سندات الصرف المخصصة للتسليم.';
  END IF;

  RETURN QUERY
  WITH allocated AS (
    SELECT line_id AS stock_issue_line_id, SUM(qty) AS qty_allocated
    FROM (
      SELECT dl.stock_issue_line_id AS line_id, dl.delivered_quantity AS qty
      FROM public.trainee_kit_delivery_lines dl
      JOIN public.trainee_kit_deliveries d ON d.id = dl.delivery_id
      WHERE d.status = 'posted'
      UNION ALL
      SELECT el.replacement_stock_issue_line_id AS line_id, el.quantity AS qty
      FROM public.trainee_kit_exchange_lines el
      JOIN public.trainee_kit_exchanges e ON e.id = el.exchange_id
      WHERE e.status = 'posted' AND el.replacement_stock_issue_line_id IS NOT NULL
    ) t
    GROUP BY line_id
  )
  SELECT
    si.id,
    si.issue_number,
    si.issue_date,
    si.warehouse_id,
    w.name_ar,
    sil.id,
    sil.item_id,
    i.code,
    i.name_ar,
    sil.unit_id,
    u.name_ar,
    sil.variant_label,
    mki.custody_kind,
    sil.issued_quantity,
    COALESCE(a.qty_allocated, 0)::NUMERIC(18, 4),
    GREATEST(sil.issued_quantity - COALESCE(a.qty_allocated, 0), 0)::NUMERIC(18, 4)
  FROM public.stock_issue_lines sil
  JOIN public.stock_issues si ON si.id = sil.issue_id
  JOIN public.warehouses w ON w.id = si.warehouse_id
  JOIN public.items i ON i.id = sil.item_id
  JOIN public.measure_units u ON u.id = sil.unit_id
  JOIN public.mission_kit_items mki ON mki.item_id = sil.item_id AND mki.is_active = true
  LEFT JOIN allocated a ON a.stock_issue_line_id = sil.id
  WHERE si.status = 'posted'
    AND sil.issued_quantity > 0
    AND (p_warehouse_id IS NULL OR si.warehouse_id = p_warehouse_id)
    AND sil.issued_quantity > COALESCE(a.qty_allocated, 0)
  ORDER BY si.issue_date DESC, si.issue_number DESC, sil.line_no ASC;
END;
$$;

-- 12C. Personal Delivery Workflow RPCs
CREATE OR REPLACE FUNCTION public.create_draft_kit_delivery(
  p_trainee_id UUID,
  p_delivery_date DATE,
  p_stock_issue_id UUID,
  p_recipient_name TEXT,
  p_notes TEXT,
  p_lines JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_trainee RECORD;
  v_issue RECORD;
  v_delivery_id UUID;
  v_delivery_no TEXT;
  v_line JSONB;
  v_idx INT := 0;
  v_sil RECORD;
  v_mki RECORD;
  v_planned NUMERIC(18, 4);
  v_delivered NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.deliveries.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إنشاء محاضر التسليم الشخصي.';
  END IF;

  SELECT t.*, ts.is_terminal
  INTO v_trainee
  FROM public.trainees t
  JOIN public.trainee_statuses ts ON ts.code = t.status_code
  WHERE t.id = p_trainee_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'المتدرب المحدد غير موجود.';
  END IF;
  IF v_trainee.custody_closed THEN
    RAISE EXCEPTION 'عهدة هذا المتدرب مغلقة نهائياً ولا يمكن إضافة تسليمات جديدة عليها.';
  END IF;

  SELECT * INTO v_issue FROM public.stock_issues WHERE id = p_stock_issue_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الصرف المخزني المرجعي غير موجود.';
  END IF;
  IF v_issue.status <> 'posted' THEN
    RAISE EXCEPTION 'يجب أن يكون سند الصرف المخزني مرحّلاً قبل ربط التسليم الشخصي به (منعاً لازدواج الخصم أو صرف رصيد غير مرحّل).';
  END IF;

  IF p_delivery_date IS NULL OR COALESCE(TRIM(p_recipient_name), '') = '' THEN
    RAISE EXCEPTION 'تاريخ التسليم واسم المستلم حقول مطلوبة.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي محضر التسليم على صنف واحد على الأقل.';
  END IF;

  PERFORM set_config('nizam.mission_workflow', 'create_authorized', true);
  INSERT INTO public.trainee_kit_deliveries (
    delivery_number, trainee_id, course_id, batch_id, delivery_date,
    warehouse_id, stock_issue_id, delivered_by, delivered_by_name,
    recipient_name, status, notes, created_by, created_by_name
  )
  VALUES (
    '', v_trainee.id, v_trainee.course_id, v_trainee.batch_id, p_delivery_date,
    v_issue.warehouse_id, v_issue.id, v_actor.actor_id, v_actor.actor_name,
    TRIM(p_recipient_name), 'draft', NULLIF(TRIM(COALESCE(p_notes, '')), ''),
    v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, delivery_number INTO v_delivery_id, v_delivery_no;
  PERFORM set_config('nizam.mission_workflow', '', true);

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    SELECT sil.*, u.allow_fractional
    INTO v_sil
    FROM public.stock_issue_lines sil
    JOIN public.measure_units u ON u.id = sil.unit_id
    WHERE sil.id = (v_line->>'stock_issue_line_id')::UUID
      AND sil.issue_id = p_stock_issue_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'سطر سند الصرف المحدد لا يتبع سند الصرف المرجعي.';
    END IF;

    SELECT * INTO v_mki FROM public.mission_kit_items WHERE item_id = v_sil.item_id AND is_active = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'الصنف في السطر (%) غير مفعّل ضمن دليل المهمات والتجهيزات.', v_idx;
    END IF;

    v_planned := (v_line->>'planned_quantity')::NUMERIC(18, 4);
    v_delivered := (v_line->>'delivered_quantity')::NUMERIC(18, 4);
    IF v_planned <= 0 OR v_delivered <= 0 THEN
      RAISE EXCEPTION 'الكميات في السطر (%) يجب أن تكون موجبة.', v_idx;
    END IF;
    IF NOT v_sil.allow_fractional AND (v_planned <> trunc(v_planned) OR v_delivered <> trunc(v_delivered)) THEN
      RAISE EXCEPTION 'وحدة القياس للصنف في السطر (%) لا تقبل الكسور العشرية.', v_idx;
    END IF;
    IF v_mki.requires_size AND COALESCE(NULLIF(TRIM(COALESCE(v_line->>'variant_label', '')), ''), v_sil.variant_label, '') = '' THEN
      RAISE EXCEPTION 'الصنف في السطر (%) يتطلب تحديد المقاس.', v_idx;
    END IF;

    INSERT INTO public.trainee_kit_delivery_lines (
      delivery_id, line_no, stock_issue_line_id, item_id, unit_id,
      variant_label, custody_kind, planned_quantity, delivered_quantity,
      delivery_condition, delivered_date, notes
    )
    VALUES (
      v_delivery_id, v_idx, v_sil.id, v_sil.item_id, v_sil.unit_id,
      COALESCE(NULLIF(TRIM(COALESCE(v_line->>'variant_label', '')), ''), v_sil.variant_label),
      v_mki.custody_kind, v_planned, v_delivered,
      COALESCE(NULLIF(TRIM(COALESCE(v_line->>'delivery_condition', '')), ''), v_mki.default_condition),
      p_delivery_date,
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'kit_delivery.create', 'trainee_kit_deliveries', v_delivery_id, 'missions',
    jsonb_build_object('delivery_number', v_delivery_no, 'trainee_id', p_trainee_id, 'stock_issue_id', p_stock_issue_id, 'lines_count', v_idx)
  );

  RETURN v_delivery_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_draft_kit_delivery(
  p_delivery_id UUID,
  p_delivery_date DATE,
  p_stock_issue_id UUID,
  p_recipient_name TEXT,
  p_notes TEXT,
  p_lines JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_issue RECORD;
  v_line JSONB;
  v_idx INT := 0;
  v_sil RECORD;
  v_mki RECORD;
  v_planned NUMERIC(18, 4);
  v_delivered NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.deliveries.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل محاضر التسليم الشخصي.';
  END IF;

  SELECT * INTO v_rec FROM public.trainee_kit_deliveries WHERE id = p_delivery_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التسليم غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل محضر التسليم إلا في حالة مسودة أو مرفوض.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط تعديله.';
  END IF;

  SELECT * INTO v_issue FROM public.stock_issues WHERE id = p_stock_issue_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الصرف المخزني المرجعي غير موجود.';
  END IF;
  IF v_issue.status <> 'posted' THEN
    RAISE EXCEPTION 'يجب أن يكون سند الصرف المخزني المرجعي مرحّلاً.';
  END IF;
  IF p_delivery_date IS NULL OR COALESCE(TRIM(p_recipient_name), '') = '' THEN
    RAISE EXCEPTION 'تاريخ التسليم واسم المستلم حقول مطلوبة.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي محضر التسليم على سطر واحد على الأقل.';
  END IF;

  PERFORM set_config('nizam.mission_workflow', 'update_authorized', true);
  UPDATE public.trainee_kit_deliveries
  SET delivery_date = p_delivery_date,
      warehouse_id = v_issue.warehouse_id,
      stock_issue_id = v_issue.id,
      recipient_name = TRIM(p_recipient_name),
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_delivery_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  DELETE FROM public.trainee_kit_delivery_lines WHERE delivery_id = p_delivery_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    SELECT sil.*, u.allow_fractional
    INTO v_sil
    FROM public.stock_issue_lines sil
    JOIN public.measure_units u ON u.id = sil.unit_id
    WHERE sil.id = (v_line->>'stock_issue_line_id')::UUID
      AND sil.issue_id = p_stock_issue_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'سطر سند الصرف المحدد لا يتبع سند الصرف المرجعي.';
    END IF;

    SELECT * INTO v_mki FROM public.mission_kit_items WHERE item_id = v_sil.item_id AND is_active = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'الصنف في السطر (%) غير مفعّل ضمن دليل المهمات والتجهيزات.', v_idx;
    END IF;

    v_planned := (v_line->>'planned_quantity')::NUMERIC(18, 4);
    v_delivered := (v_line->>'delivered_quantity')::NUMERIC(18, 4);
    IF v_planned <= 0 OR v_delivered <= 0 THEN
      RAISE EXCEPTION 'الكميات في السطر (%) يجب أن تكون موجبة.', v_idx;
    END IF;
    IF NOT v_sil.allow_fractional AND (v_planned <> trunc(v_planned) OR v_delivered <> trunc(v_delivered)) THEN
      RAISE EXCEPTION 'وحدة القياس للصنف في السطر (%) لا تقبل الكسور العشرية.', v_idx;
    END IF;
    IF v_mki.requires_size AND COALESCE(NULLIF(TRIM(COALESCE(v_line->>'variant_label', '')), ''), v_sil.variant_label, '') = '' THEN
      RAISE EXCEPTION 'الصنف في السطر (%) يتطلب تحديد المقاس.', v_idx;
    END IF;

    INSERT INTO public.trainee_kit_delivery_lines (
      delivery_id, line_no, stock_issue_line_id, item_id, unit_id,
      variant_label, custody_kind, planned_quantity, delivered_quantity,
      delivery_condition, delivered_date, notes
    )
    VALUES (
      p_delivery_id, v_idx, v_sil.id, v_sil.item_id, v_sil.unit_id,
      COALESCE(NULLIF(TRIM(COALESCE(v_line->>'variant_label', '')), ''), v_sil.variant_label),
      v_mki.custody_kind, v_planned, v_delivered,
      COALESCE(NULLIF(TRIM(COALESCE(v_line->>'delivery_condition', '')), ''), v_mki.default_condition),
      p_delivery_date,
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_delivery.update', 'trainee_kit_deliveries', p_delivery_id, 'missions',
          jsonb_build_object('delivery_number', v_rec.delivery_number, 'lines_count', v_idx));
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_kit_delivery(p_delivery_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.deliveries.submit') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إرسال محاضر التسليم للاعتماد.';
  END IF;

  SELECT * INTO v_rec FROM public.trainee_kit_deliveries WHERE id = p_delivery_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التسليم غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'يمكن إرسال محضر التسليم من حالة مسودة أو مرفوض فقط.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط إرساله للاعتماد.';
  END IF;

  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);
  UPDATE public.trainee_kit_deliveries
  SET status = 'pending_approval', submitted_by = v_actor.actor_id, submitted_at = now(), rejection_reason = NULL
  WHERE id = p_delivery_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_delivery.submit', 'trainee_kit_deliveries', p_delivery_id, 'missions',
          jsonb_build_object('delivery_number', v_rec.delivery_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_kit_delivery(p_delivery_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.deliveries.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية اعتماد محاضر التسليم.';
  END IF;

  SELECT * INTO v_rec FROM public.trainee_kit_deliveries WHERE id = p_delivery_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التسليم غير موجود.'; END IF;
  IF v_rec.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'يمكن اعتماد المحاضر المرسلة للاعتماد فقط.';
  END IF;
  IF v_rec.created_by = v_actor.actor_id THEN
    RAISE EXCEPTION 'لا يسمح لمنشئ محضر التسليم باعتماده بنفسه (فصل المهام).';
  END IF;

  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);
  UPDATE public.trainee_kit_deliveries
  SET status = 'approved', approved_by = v_actor.actor_id, approved_by_name = v_actor.actor_name, approved_at = now()
  WHERE id = p_delivery_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_delivery.approve', 'trainee_kit_deliveries', p_delivery_id, 'missions',
          jsonb_build_object('delivery_number', v_rec.delivery_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_kit_delivery(p_delivery_id UUID, p_reason TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.deliveries.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية رفض محاضر التسليم.';
  END IF;
  v_reason := TRIM(COALESCE(p_reason, ''));
  IF v_reason = '' THEN RAISE EXCEPTION 'يجب توضيح سبب الرفض.'; END IF;

  SELECT * INTO v_rec FROM public.trainee_kit_deliveries WHERE id = p_delivery_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التسليم غير موجود.'; END IF;
  IF v_rec.status NOT IN ('pending_approval', 'approved') THEN
    RAISE EXCEPTION 'يمكن رفض المحاضر المرسلة للاعتماد أو المعتمدة قبل الترحيل فقط.';
  END IF;

  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);
  UPDATE public.trainee_kit_deliveries
  SET status = 'rejected', rejected_by = v_actor.actor_id, rejected_at = now(), rejection_reason = v_reason
  WHERE id = p_delivery_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_delivery.reject', 'trainee_kit_deliveries', p_delivery_id, 'missions',
          jsonb_build_object('delivery_number', v_rec.delivery_number, 'reason', v_reason));
END;
$$;

-- Atomic Post Personal Delivery:
-- * Verifies linked stock_issue is 'posted'.
-- * Locks stock_issue_lines FOR UPDATE and guarantees SUM(delivered) <= stock_issue_line.issued_quantity.
-- * NEVER deducts warehouse_stock again (zero double-deduction!).
-- * Registers trainee_custody_items + immutable trainee_custody_ledger entries.
CREATE OR REPLACE FUNCTION public.post_kit_delivery(p_delivery_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_issue RECORD;
  v_line RECORD;
  v_sil RECORD;
  v_already_allocated NUMERIC(18, 4);
  v_custody_id UUID;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.deliveries.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل محاضر التسليم للعهد.';
  END IF;

  SELECT * INTO v_rec FROM public.trainee_kit_deliveries WHERE id = p_delivery_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التسليم غير موجود.'; END IF;
  IF v_rec.status = 'posted' THEN RAISE EXCEPTION 'تم ترحيل محضر التسليم مسبقاً.'; END IF;
  IF v_rec.status <> 'approved' THEN RAISE EXCEPTION 'يجب اعتماد محضر التسليم قبل ترحيله.'; END IF;

  SELECT * INTO v_issue FROM public.stock_issues WHERE id = v_rec.stock_issue_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الصرف المرتبط غير موجود؛ لا يمكن تثبيت العهدة.';
  END IF;
  IF v_issue.status <> 'posted' THEN
    RAISE EXCEPTION 'سند الصرف المرتبط غير مرحّل؛ لا يمكن تثبيت العهدة قبل ترحيل سند الصرف المخزني.';
  END IF;

  PERFORM set_config('nizam.custody_tx', 'authorized', true);
  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);

  FOR v_line IN
    SELECT * FROM public.trainee_kit_delivery_lines
    WHERE delivery_id = p_delivery_id
    ORDER BY stock_issue_line_id ASC, line_no ASC
  LOOP
    SELECT * INTO v_sil FROM public.stock_issue_lines
    WHERE id = v_line.stock_issue_line_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'سطر سند الصرف المرتبط غير موجود.';
    END IF;

    SELECT COALESCE((
      SELECT SUM(dl.delivered_quantity)
      FROM public.trainee_kit_delivery_lines dl
      JOIN public.trainee_kit_deliveries d ON d.id = dl.delivery_id
      WHERE dl.stock_issue_line_id = v_line.stock_issue_line_id
        AND d.status = 'posted'
    ), 0) + COALESCE((
      SELECT SUM(el.quantity)
      FROM public.trainee_kit_exchange_lines el
      JOIN public.trainee_kit_exchanges e ON e.id = el.exchange_id
      WHERE el.replacement_stock_issue_line_id = v_line.stock_issue_line_id
        AND e.status = 'posted'
    ), 0)
    INTO v_already_allocated;

    IF v_already_allocated + v_line.delivered_quantity > v_sil.issued_quantity THEN
      RAISE EXCEPTION 'الكمية المسلمة تتجاوز الكمية المصروفة فعلاً في سند الصرف (المصروف: %، المخصص سابقاً: %، المطلوب الآن: %).',
        v_sil.issued_quantity, v_already_allocated, v_line.delivered_quantity;
    END IF;

    INSERT INTO public.trainee_custody_items (
      trainee_id, course_id, batch_id, delivery_id, delivery_line_id,
      stock_issue_id, stock_issue_line_id, warehouse_id, item_id, unit_id,
      variant_label, custody_kind, delivery_condition, original_quantity,
      clearance_status, delivered_date, last_event_at
    )
    VALUES (
      v_rec.trainee_id, v_rec.course_id, v_rec.batch_id, v_rec.id, v_line.id,
      v_rec.stock_issue_id, v_line.stock_issue_line_id, v_rec.warehouse_id, v_line.item_id, v_line.unit_id,
      v_line.variant_label, v_line.custody_kind, v_line.delivery_condition, v_line.delivered_quantity,
      CASE WHEN v_line.custody_kind = 'consumable' THEN 'consumable_exempt' ELSE 'open' END,
      v_line.delivered_date, now()
    )
    RETURNING id INTO v_custody_id;

    INSERT INTO public.trainee_custody_ledger (
      entry_number, trainee_id, course_id, batch_id, custody_item_id,
      event_type, document_type, document_id, source_line_id, document_number,
      item_id, unit_id, variant_label, quantity, signed_custody_delta,
      condition_label, stock_movement_id, event_date, notes, created_by, created_by_name
    )
    VALUES (
      '', v_rec.trainee_id, v_rec.course_id, v_rec.batch_id, v_custody_id,
      'delivery', 'trainee_kit_delivery', v_rec.id, v_line.id, v_rec.delivery_number,
      v_line.item_id, v_line.unit_id, v_line.variant_label, v_line.delivered_quantity, v_line.delivered_quantity,
      v_line.delivery_condition, NULL, v_line.delivered_date, v_line.notes, v_actor.actor_id, v_actor.actor_name
    );
  END LOOP;

  UPDATE public.trainee_kit_deliveries
  SET status = 'posted', posted_by = v_actor.actor_id, posted_at = now()
  WHERE id = p_delivery_id;

  PERFORM set_config('nizam.custody_tx', '', true);
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_delivery.post', 'trainee_kit_deliveries', p_delivery_id, 'missions',
          jsonb_build_object('delivery_number', v_rec.delivery_number, 'stock_issue_id', v_rec.stock_issue_id, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

-- 12D. Paired Exchanges Workflow RPCs
CREATE OR REPLACE FUNCTION public.create_draft_kit_exchange(
  p_trainee_id UUID,
  p_exchange_date DATE,
  p_warehouse_id UUID,
  p_notes TEXT,
  p_lines JSONB,
  p_replacement_stock_issue_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_trainee RECORD;
  v_wh RECORD;
  v_ex_id UUID;
  v_ex_no TEXT;
  v_line JSONB;
  v_idx INT := 0;
  v_cust RECORD;
  v_is_exchangeable BOOLEAN := NULL;
  v_rep_item RECORD;
  v_qty NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.exchanges.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إنشاء محاضر الاستبدال.';
  END IF;

  SELECT * INTO v_trainee FROM public.trainees WHERE id = p_trainee_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'المتدرب غير موجود.'; END IF;
  IF v_trainee.custody_closed THEN RAISE EXCEPTION 'عهدة المتدرب مغلقة نهائياً.'; END IF;

  SELECT * INTO v_wh FROM public.warehouses WHERE id = p_warehouse_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'المستودع المحدد غير موجود أو موقوف.'; END IF;
  IF p_exchange_date IS NULL OR p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'تاريخ الاستبدال وسطرا واحدا على الأقل حقول إلزامية.';
  END IF;

  PERFORM set_config('nizam.mission_workflow', 'create_authorized', true);
  INSERT INTO public.trainee_kit_exchanges (
    exchange_number, trainee_id, course_id, batch_id, exchange_date,
    warehouse_id, replacement_stock_issue_id, responsible_by, responsible_by_name,
    status, notes, created_by, created_by_name
  )
  VALUES (
    '', v_trainee.id, v_trainee.course_id, v_trainee.batch_id, p_exchange_date,
    p_warehouse_id, p_replacement_stock_issue_id, v_actor.actor_id, v_actor.actor_name,
    'draft', NULLIF(TRIM(COALESCE(p_notes, '')), ''), v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, exchange_number INTO v_ex_id, v_ex_no;
  PERFORM set_config('nizam.mission_workflow', '', true);

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    SELECT * INTO v_cust FROM public.trainee_custody_items
    WHERE id = (v_line->>'custody_item_id')::UUID AND trainee_id = p_trainee_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'سجل العهدة المحدد للاستبدال لا يتبع هذا المتدرب.'; END IF;

    v_is_exchangeable := NULL;
    SELECT is_exchangeable INTO v_is_exchangeable FROM public.mission_kit_items WHERE item_id = v_cust.item_id;
    IF FOUND AND COALESCE(v_is_exchangeable, true) = false THEN
      RAISE EXCEPTION 'هذا الصنف غير مصرح باستبداله وفق إعدادات دليل المهمات.';
    END IF;

    v_qty := (v_line->>'quantity')::NUMERIC(18, 4);
    IF v_qty <= 0 OR v_qty > v_cust.remaining_quantity THEN
      RAISE EXCEPTION 'كمية الاستبدال يجب أن تكون موجبة ولا تتجاوز المتبقي في العهدة (%).', v_cust.remaining_quantity;
    END IF;

    SELECT i.*, u.allow_fractional INTO v_rep_item
    FROM public.items i
    JOIN public.measure_units u ON u.id = i.base_unit_id
    WHERE i.id = COALESCE(NULLIF(TRIM(COALESCE(v_line->>'replacement_item_id', '')), '')::UUID, v_cust.item_id)
      AND i.is_active = true;
    IF NOT FOUND THEN RAISE EXCEPTION 'الصنف البديل غير موجود أو موقوف.'; END IF;

    INSERT INTO public.trainee_kit_exchange_lines (
      exchange_id, line_no, custody_item_id, returned_item_id, old_variant_label,
      returned_condition, exchange_reason, replacement_item_id, replacement_unit_id,
      replacement_variant_label, replacement_stock_issue_line_id, quantity, notes
    )
    VALUES (
      v_ex_id, v_idx, v_cust.id, v_cust.item_id, v_cust.variant_label,
      v_line->>'returned_condition', TRIM(v_line->>'exchange_reason'),
      v_rep_item.id, v_rep_item.base_unit_id,
      NULLIF(TRIM(COALESCE(v_line->>'replacement_variant_label', '')), ''),
      NULLIF(TRIM(COALESCE(v_line->>'replacement_stock_issue_line_id', '')), '')::UUID,
      v_qty,
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_exchange.create', 'trainee_kit_exchanges', v_ex_id, 'missions',
          jsonb_build_object('exchange_number', v_ex_no, 'trainee_id', p_trainee_id, 'lines_count', v_idx));

  RETURN v_ex_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_draft_kit_exchange(
  p_exchange_id UUID,
  p_exchange_date DATE,
  p_warehouse_id UUID,
  p_notes TEXT,
  p_lines JSONB,
  p_replacement_stock_issue_id UUID DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_wh RECORD;
  v_line JSONB;
  v_idx INT := 0;
  v_cust RECORD;
  v_is_exchangeable BOOLEAN := NULL;
  v_rep_item RECORD;
  v_qty NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.exchanges.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل محاضر الاستبدال.';
  END IF;

  SELECT * INTO v_rec FROM public.trainee_kit_exchanges WHERE id = p_exchange_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستبدال غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل محضر الاستبدال إلا في حالة مسودة أو مرفوض.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط تعديله.';
  END IF;

  SELECT * INTO v_wh FROM public.warehouses WHERE id = p_warehouse_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'المستودع المحدد غير موجود أو موقوف.'; END IF;
  IF p_exchange_date IS NULL OR p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'تاريخ الاستبدال وسطرا واحدا على الأقل حقول إلزامية.';
  END IF;

  PERFORM set_config('nizam.mission_workflow', 'update_authorized', true);
  UPDATE public.trainee_kit_exchanges
  SET exchange_date = p_exchange_date,
      warehouse_id = p_warehouse_id,
      replacement_stock_issue_id = p_replacement_stock_issue_id,
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_exchange_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  DELETE FROM public.trainee_kit_exchange_lines WHERE exchange_id = p_exchange_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    SELECT * INTO v_cust FROM public.trainee_custody_items
    WHERE id = (v_line->>'custody_item_id')::UUID AND trainee_id = v_rec.trainee_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'سجل العهدة المحدد للاستبدال لا يتبع هذا المتدرب.'; END IF;

    v_is_exchangeable := NULL;
    SELECT is_exchangeable INTO v_is_exchangeable FROM public.mission_kit_items WHERE item_id = v_cust.item_id;
    IF FOUND AND COALESCE(v_is_exchangeable, true) = false THEN
      RAISE EXCEPTION 'هذا الصنف غير مصرح باستبداله وفق إعدادات دليل المهمات.';
    END IF;

    v_qty := (v_line->>'quantity')::NUMERIC(18, 4);
    IF v_qty <= 0 OR v_qty > v_cust.remaining_quantity THEN
      RAISE EXCEPTION 'كمية الاستبدال يجب أن تكون موجبة ولا تتجاوز المتبقي في العهدة (%).', v_cust.remaining_quantity;
    END IF;

    SELECT i.*, u.allow_fractional INTO v_rep_item
    FROM public.items i
    JOIN public.measure_units u ON u.id = i.base_unit_id
    WHERE i.id = COALESCE(NULLIF(TRIM(COALESCE(v_line->>'replacement_item_id', '')), '')::UUID, v_cust.item_id)
      AND i.is_active = true;
    IF NOT FOUND THEN RAISE EXCEPTION 'الصنف البديل غير موجود أو موقوف.'; END IF;

    INSERT INTO public.trainee_kit_exchange_lines (
      exchange_id, line_no, custody_item_id, returned_item_id, old_variant_label,
      returned_condition, exchange_reason, replacement_item_id, replacement_unit_id,
      replacement_variant_label, replacement_stock_issue_line_id, quantity, notes
    )
    VALUES (
      p_exchange_id, v_idx, v_cust.id, v_cust.item_id, v_cust.variant_label,
      v_line->>'returned_condition', TRIM(v_line->>'exchange_reason'),
      v_rep_item.id, v_rep_item.base_unit_id,
      NULLIF(TRIM(COALESCE(v_line->>'replacement_variant_label', '')), ''),
      NULLIF(TRIM(COALESCE(v_line->>'replacement_stock_issue_line_id', '')), '')::UUID,
      v_qty,
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_exchange.update', 'trainee_kit_exchanges', p_exchange_id, 'missions',
          jsonb_build_object('exchange_number', v_rec.exchange_number, 'lines_count', v_idx));
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_kit_exchange(p_exchange_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.exchanges.submit') THEN RAISE EXCEPTION 'لا تملك صلاحية إرسال محاضر الاستبدال للاعتماد.'; END IF;
  SELECT * INTO v_rec FROM public.trainee_kit_exchanges WHERE id = p_exchange_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستبدال غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN RAISE EXCEPTION 'لا يمكن إرسال المحضر من حالته الحالية.'; END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط إرساله.'; END IF;

  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);
  UPDATE public.trainee_kit_exchanges SET status = 'pending_approval', submitted_by = v_actor.actor_id, submitted_at = now(), rejection_reason = NULL WHERE id = p_exchange_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_exchange.submit', 'trainee_kit_exchanges', p_exchange_id, 'missions',
          jsonb_build_object('exchange_number', v_rec.exchange_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_kit_exchange(p_exchange_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.exchanges.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية اعتماد محاضر الاستبدال.'; END IF;
  SELECT * INTO v_rec FROM public.trainee_kit_exchanges WHERE id = p_exchange_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستبدال غير موجود.'; END IF;
  IF v_rec.status <> 'pending_approval' THEN RAISE EXCEPTION 'يمكن اعتماد المحاضر المرسلة للاعتماد فقط.'; END IF;
  IF v_rec.created_by = v_actor.actor_id THEN RAISE EXCEPTION 'لا يسمح لمنشئ محضر الاستبدال باعتماده بنفسه (فصل المهام).'; END IF;

  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);
  UPDATE public.trainee_kit_exchanges SET status = 'approved', approved_by = v_actor.actor_id, approved_by_name = v_actor.actor_name, approved_at = now() WHERE id = p_exchange_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_exchange.approve', 'trainee_kit_exchanges', p_exchange_id, 'missions',
          jsonb_build_object('exchange_number', v_rec.exchange_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_kit_exchange(p_exchange_id UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD; v_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.exchanges.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية رفض محاضر الاستبدال.'; END IF;
  v_reason := TRIM(COALESCE(p_reason, ''));
  IF v_reason = '' THEN RAISE EXCEPTION 'يجب توضيح سبب الرفض.'; END IF;
  SELECT * INTO v_rec FROM public.trainee_kit_exchanges WHERE id = p_exchange_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستبدال غير موجود.'; END IF;
  IF v_rec.status NOT IN ('pending_approval', 'approved') THEN RAISE EXCEPTION 'لا يمكن رفض المحضر في حالته الحالية.'; END IF;

  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);
  UPDATE public.trainee_kit_exchanges SET status = 'rejected', rejected_by = v_actor.actor_id, rejected_at = now(), rejection_reason = v_reason WHERE id = p_exchange_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_exchange.reject', 'trainee_kit_exchanges', p_exchange_id, 'missions',
          jsonb_build_object('exchange_number', v_rec.exchange_number, 'reason', v_reason));
END;
$$;

-- Atomic Post Kit Exchange:
--   1. Reduces old custody item (`exchanged_out_quantity += qty`).
--   2. If old piece is 'reusable' -> returns to warehouse_stock (`return_in`).
--   3. If old piece is 'damaged'  -> NEVER adds back to usable warehouse_stock.
--   4. Issues replacement piece: either from linked posted stock_issue_line (no double deduction)
--      or atomically deducts from warehouse_stock (`issue_out`), and opens new custody item!
CREATE OR REPLACE FUNCTION public.post_kit_exchange(p_exchange_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_line RECORD;
  v_cust RECORD;
  v_ws_id UUID := NULL;
  v_before NUMERIC(18, 4) := 0;
  v_after NUMERIC(18, 4);
  v_ret_mov_id UUID;
  v_iss_mov_id UUID;
  v_new_cust_id UUID;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.exchanges.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل محاضر الاستبدال.';
  END IF;

  SELECT * INTO v_rec FROM public.trainee_kit_exchanges WHERE id = p_exchange_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستبدال غير موجود.'; END IF;
  IF v_rec.status = 'posted' THEN RAISE EXCEPTION 'تم ترحيل محضر الاستبدال مسبقاً.'; END IF;
  IF v_rec.status <> 'approved' THEN RAISE EXCEPTION 'يجب اعتماد محضر الاستبدال قبل ترحيله.'; END IF;

  PERFORM set_config('nizam.stock_tx', 'authorized', true);
  PERFORM set_config('nizam.custody_tx', 'authorized', true);
  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);

  FOR v_line IN
    SELECT * FROM public.trainee_kit_exchange_lines WHERE exchange_id = p_exchange_id ORDER BY line_no ASC
  LOOP
    SELECT * INTO v_cust FROM public.trainee_custody_items WHERE id = v_line.custody_item_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'سجل العهدة المرتبط بالاستبدال غير موجود.'; END IF;
    IF v_cust.remaining_quantity < v_line.quantity THEN
      RAISE EXCEPTION 'الكمية المتبقية في العهدة (%) أقل من الكمية المطلوب استبدالها (%).', v_cust.remaining_quantity, v_line.quantity;
    END IF;

    v_ret_mov_id := NULL;
    v_iss_mov_id := NULL;

    -- Step 1: Handle returned old piece
    IF v_line.returned_condition = 'reusable' THEN
      SELECT quantity_on_hand INTO v_before FROM public.warehouse_stock
      WHERE warehouse_id = v_rec.warehouse_id AND item_id = v_line.returned_item_id FOR UPDATE;
      v_before := COALESCE(v_before, 0);

      INSERT INTO public.warehouse_stock (warehouse_id, item_id, quantity_on_hand, last_movement_at)
      VALUES (v_rec.warehouse_id, v_line.returned_item_id, v_line.quantity, now())
      ON CONFLICT (warehouse_id, item_id) DO UPDATE
        SET quantity_on_hand = public.warehouse_stock.quantity_on_hand + EXCLUDED.quantity_on_hand,
            last_movement_at = now()
      RETURNING quantity_on_hand INTO v_after;

      INSERT INTO public.stock_movements (
        movement_number, item_id, warehouse_id, movement_type,
        document_type, document_id, source_line_id, document_number,
        unit_id, quantity, signed_quantity, unit_cost, total_cost,
        balance_before, balance_after, movement_date, created_by, created_by_name
      )
      VALUES (
        '', v_line.returned_item_id, v_rec.warehouse_id, 'return_in',
        'trainee_kit_exchange', v_rec.id, v_line.id, v_rec.exchange_number,
        v_cust.unit_id, v_line.quantity, v_line.quantity, NULL, NULL,
        v_before, v_after, v_rec.exchange_date, v_actor.actor_id, v_actor.actor_name
      )
      RETURNING id INTO v_ret_mov_id;
    END IF;

    -- Update old custody position
    UPDATE public.trainee_custody_items
    SET exchanged_out_quantity = exchanged_out_quantity + v_line.quantity,
        clearance_status = CASE
          WHEN (original_quantity - (returned_quantity + exchanged_out_quantity + v_line.quantity + damaged_quantity + lost_quantity)) = 0
          THEN 'fully_returned' ELSE 'partial_return'
        END,
        last_event_at = now()
    WHERE id = v_cust.id;

    INSERT INTO public.trainee_custody_ledger (
      entry_number, trainee_id, course_id, batch_id, custody_item_id,
      event_type, document_type, document_id, source_line_id, document_number,
      item_id, unit_id, variant_label, quantity, signed_custody_delta,
      condition_label, stock_movement_id, event_date, notes, created_by, created_by_name
    )
    VALUES (
      '', v_rec.trainee_id, v_rec.course_id, v_rec.batch_id, v_cust.id,
      'exchange_return', 'trainee_kit_exchange', v_rec.id, v_line.id, v_rec.exchange_number,
      v_line.returned_item_id, v_cust.unit_id, v_line.old_variant_label, v_line.quantity, -v_line.quantity,
      v_line.returned_condition, v_ret_mov_id, v_rec.exchange_date, v_line.exchange_reason, v_actor.actor_id, v_actor.actor_name
    );

    -- Step 2: Handle replacement piece
    IF v_line.replacement_stock_issue_line_id IS NULL THEN
      v_ws_id := NULL;
      v_before := 0;
      SELECT id, quantity_on_hand INTO v_ws_id, v_before
      FROM public.warehouse_stock
      WHERE warehouse_id = v_rec.warehouse_id AND item_id = v_line.replacement_item_id
      FOR UPDATE;
      v_before := COALESCE(v_before, 0);
      IF v_ws_id IS NULL OR v_before < v_line.quantity THEN
        RAISE EXCEPTION 'الرصيد المتاح للصنف البديل في المستودع (%) أقل من المطلوب للاستبدال (%).', v_before, v_line.quantity;
      END IF;
      v_after := v_before - v_line.quantity;

      UPDATE public.warehouse_stock
      SET quantity_on_hand = v_after, last_movement_at = now()
      WHERE id = v_ws_id;

      INSERT INTO public.stock_movements (
        movement_number, item_id, warehouse_id, movement_type,
        document_type, document_id, source_line_id, document_number,
        unit_id, quantity, signed_quantity, unit_cost, total_cost,
        balance_before, balance_after, movement_date, created_by, created_by_name
      )
      VALUES (
        '', v_line.replacement_item_id, v_rec.warehouse_id, 'issue_out',
        'trainee_kit_exchange', v_rec.id, v_line.id, v_rec.exchange_number,
        v_line.replacement_unit_id, v_line.quantity, -v_line.quantity, NULL, NULL,
        v_before, v_after, v_rec.exchange_date, v_actor.actor_id, v_actor.actor_name
      )
      RETURNING id INTO v_iss_mov_id;
    ELSE
      -- Verify linked posted stock_issue_line has sufficient unallocated balance (no double deduction)
      DECLARE
        v_rep_sil RECORD;
        v_rep_allocated NUMERIC(18, 4);
      BEGIN
        SELECT sil.*, si.status AS issue_status INTO v_rep_sil
        FROM public.stock_issue_lines sil
        JOIN public.stock_issues si ON si.id = sil.issue_id
        WHERE sil.id = v_line.replacement_stock_issue_line_id
        FOR UPDATE OF sil;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'سند الصرف المرتبط بالقطعة البديلة غير موجود.';
        END IF;
        IF v_rep_sil.issue_status <> 'posted' THEN
          RAISE EXCEPTION 'سند الصرف المرتبط بالقطعة البديلة غير مرحّل.';
        END IF;

        SELECT COALESCE((
          SELECT SUM(dl.delivered_quantity) FROM public.trainee_kit_delivery_lines dl
          JOIN public.trainee_kit_deliveries d ON d.id = dl.delivery_id
          WHERE dl.stock_issue_line_id = v_line.replacement_stock_issue_line_id AND d.status = 'posted'
        ), 0) + COALESCE((
          SELECT SUM(el.quantity) FROM public.trainee_kit_exchange_lines el
          JOIN public.trainee_kit_exchanges e ON e.id = el.exchange_id
          WHERE el.replacement_stock_issue_line_id = v_line.replacement_stock_issue_line_id AND e.status = 'posted'
        ), 0) INTO v_rep_allocated;

        IF v_rep_allocated + v_line.quantity > v_rep_sil.issued_quantity THEN
          RAISE EXCEPTION 'الكمية البديلة المطلوبة تتجاوز المتاح غير المخصص في سطر سند الصرف المرتبط.';
        END IF;
      END;
    END IF;

    UPDATE public.trainee_kit_exchange_lines
    SET return_movement_id = v_ret_mov_id,
        issue_movement_id = v_iss_mov_id
    WHERE id = v_line.id;

    INSERT INTO public.trainee_custody_items (
      trainee_id, course_id, batch_id, source_exchange_id, source_exchange_line_id,
      stock_issue_id, stock_issue_line_id, warehouse_id, item_id, unit_id,
      variant_label, custody_kind, delivery_condition, original_quantity,
      clearance_status, delivered_date, last_event_at
    )
    VALUES (
      v_rec.trainee_id, v_rec.course_id, v_rec.batch_id, v_rec.id, v_line.id,
      v_rec.replacement_stock_issue_id, v_line.replacement_stock_issue_line_id,
      v_rec.warehouse_id, v_line.replacement_item_id, v_line.replacement_unit_id,
      v_line.replacement_variant_label, v_cust.custody_kind, 'new', v_line.quantity,
      CASE WHEN v_cust.custody_kind = 'consumable' THEN 'consumable_exempt' ELSE 'open' END,
      v_rec.exchange_date, now()
    )
    RETURNING id INTO v_new_cust_id;

    INSERT INTO public.trainee_custody_ledger (
      entry_number, trainee_id, course_id, batch_id, custody_item_id,
      event_type, document_type, document_id, source_line_id, document_number,
      item_id, unit_id, variant_label, quantity, signed_custody_delta,
      condition_label, stock_movement_id, event_date, notes, created_by, created_by_name
    )
    VALUES (
      '', v_rec.trainee_id, v_rec.course_id, v_rec.batch_id, v_new_cust_id,
      'exchange_issue', 'trainee_kit_exchange', v_rec.id, v_line.id, v_rec.exchange_number,
      v_line.replacement_item_id, v_line.replacement_unit_id, v_line.replacement_variant_label,
      v_line.quantity, v_line.quantity, 'new', v_iss_mov_id, v_rec.exchange_date,
      v_line.exchange_reason, v_actor.actor_id, v_actor.actor_name
    );
  END LOOP;

  UPDATE public.trainee_kit_exchanges
  SET status = 'posted', posted_by = v_actor.actor_id, posted_at = now()
  WHERE id = p_exchange_id;

  PERFORM set_config('nizam.stock_tx', '', true);
  PERFORM set_config('nizam.custody_tx', '', true);
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_exchange.post', 'trainee_kit_exchanges', p_exchange_id, 'missions',
          jsonb_build_object('exchange_number', v_rec.exchange_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

-- 12E. Returns & Trainee Custody Closure RPCs
CREATE OR REPLACE FUNCTION public.create_draft_kit_return(
  p_trainee_id UUID,
  p_return_date DATE,
  p_warehouse_id UUID,
  p_return_trigger TEXT,
  p_notes TEXT,
  p_lines JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_trainee RECORD;
  v_wh RECORD;
  v_ret_id UUID;
  v_ret_no TEXT;
  v_line JSONB;
  v_idx INT := 0;
  v_cust RECORD;
  v_ret_qty NUMERIC(18, 4);
  v_rem_after NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.returns.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تسجيل استرجاع المهمات.';
  END IF;

  SELECT * INTO v_trainee FROM public.trainees WHERE id = p_trainee_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'المتدرب غير موجود.'; END IF;
  SELECT * INTO v_wh FROM public.warehouses WHERE id = p_warehouse_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'المستودع غير موجود أو موقوف.'; END IF;

  PERFORM set_config('nizam.mission_workflow', 'create_authorized', true);
  INSERT INTO public.trainee_kit_returns (
    return_number, trainee_id, course_id, batch_id, return_date, warehouse_id,
    return_trigger, received_by, received_by_name, status, notes, created_by, created_by_name
  )
  VALUES (
    '', v_trainee.id, v_trainee.course_id, v_trainee.batch_id, p_return_date, p_warehouse_id,
    COALESCE(p_return_trigger, 'graduation'), v_actor.actor_id, v_actor.actor_name,
    'draft', NULLIF(TRIM(COALESCE(p_notes, '')), ''), v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, return_number INTO v_ret_id, v_ret_no;
  PERFORM set_config('nizam.mission_workflow', '', true);

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    SELECT * INTO v_cust FROM public.trainee_custody_items
    WHERE id = (v_line->>'custody_item_id')::UUID AND trainee_id = p_trainee_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'سجل العهدة لا يتبع المتدرب المحدد.'; END IF;

    v_ret_qty := COALESCE((v_line->>'returned_quantity')::NUMERIC(18, 4), 0);
    IF v_ret_qty < 0 OR v_ret_qty > v_cust.remaining_quantity THEN
      RAISE EXCEPTION 'الكمية المسترجعة تتجاوز المتبقي في العهدة (%).', v_cust.remaining_quantity;
    END IF;
    v_rem_after := v_cust.remaining_quantity - v_ret_qty;

    INSERT INTO public.trainee_kit_return_lines (
      return_id, line_no, custody_item_id, item_id, unit_id, variant_label,
      custody_kind, original_quantity, returned_quantity, remaining_after_quantity,
      return_outcome, piece_condition, non_return_reason, notes
    )
    VALUES (
      v_ret_id, v_idx, v_cust.id, v_cust.item_id, v_cust.unit_id, v_cust.variant_label,
      v_cust.custody_kind, v_cust.original_quantity, v_ret_qty, v_rem_after,
      v_line->>'return_outcome',
      NULLIF(TRIM(COALESCE(v_line->>'piece_condition', '')), ''),
      NULLIF(TRIM(COALESCE(v_line->>'non_return_reason', '')), ''),
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_return.create', 'trainee_kit_returns', v_ret_id, 'missions',
          jsonb_build_object('return_number', v_ret_no, 'trainee_id', p_trainee_id, 'lines_count', v_idx));

  RETURN v_ret_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_draft_kit_return(
  p_return_id UUID,
  p_return_date DATE,
  p_warehouse_id UUID,
  p_return_trigger TEXT,
  p_notes TEXT,
  p_lines JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_wh RECORD;
  v_line JSONB;
  v_idx INT := 0;
  v_cust RECORD;
  v_ret_qty NUMERIC(18, 4);
  v_rem_after NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.returns.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل محاضر الاسترجاع.';
  END IF;

  SELECT * INTO v_rec FROM public.trainee_kit_returns WHERE id = p_return_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاسترجاع غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل محضر الاسترجاع إلا في حالة مسودة أو مرفوض.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط تعديله.';
  END IF;

  SELECT * INTO v_wh FROM public.warehouses WHERE id = p_warehouse_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'المستودع غير موجود أو موقوف.'; END IF;

  PERFORM set_config('nizam.mission_workflow', 'update_authorized', true);
  UPDATE public.trainee_kit_returns
  SET return_date = p_return_date,
      warehouse_id = p_warehouse_id,
      return_trigger = COALESCE(p_return_trigger, 'graduation'),
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_return_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  DELETE FROM public.trainee_kit_return_lines WHERE return_id = p_return_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    SELECT * INTO v_cust FROM public.trainee_custody_items
    WHERE id = (v_line->>'custody_item_id')::UUID AND trainee_id = v_rec.trainee_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'سجل العهدة لا يتبع المتدرب المحدد.'; END IF;

    v_ret_qty := COALESCE((v_line->>'returned_quantity')::NUMERIC(18, 4), 0);
    IF v_ret_qty < 0 OR v_ret_qty > v_cust.remaining_quantity THEN
      RAISE EXCEPTION 'الكمية المسترجعة تتجاوز المتبقي في العهدة (%).', v_cust.remaining_quantity;
    END IF;
    v_rem_after := v_cust.remaining_quantity - v_ret_qty;

    INSERT INTO public.trainee_kit_return_lines (
      return_id, line_no, custody_item_id, item_id, unit_id, variant_label,
      custody_kind, original_quantity, returned_quantity, remaining_after_quantity,
      return_outcome, piece_condition, non_return_reason, notes
    )
    VALUES (
      p_return_id, v_idx, v_cust.id, v_cust.item_id, v_cust.unit_id, v_cust.variant_label,
      v_cust.custody_kind, v_cust.original_quantity, v_ret_qty, v_rem_after,
      v_line->>'return_outcome',
      NULLIF(TRIM(COALESCE(v_line->>'piece_condition', '')), ''),
      NULLIF(TRIM(COALESCE(v_line->>'non_return_reason', '')), ''),
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_return.update', 'trainee_kit_returns', p_return_id, 'missions',
          jsonb_build_object('return_number', v_rec.return_number, 'lines_count', v_idx));
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_kit_return(p_return_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.returns.submit') THEN RAISE EXCEPTION 'لا تملك صلاحية إرسال محاضر الاسترجاع للاعتماد.'; END IF;
  SELECT * INTO v_rec FROM public.trainee_kit_returns WHERE id = p_return_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاسترجاع غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN RAISE EXCEPTION 'لا يمكن الإرسال من الحالة الحالية.'; END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط إرساله.'; END IF;

  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);
  UPDATE public.trainee_kit_returns SET status = 'pending_approval', submitted_by = v_actor.actor_id, submitted_at = now(), rejection_reason = NULL WHERE id = p_return_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_return.submit', 'trainee_kit_returns', p_return_id, 'missions',
          jsonb_build_object('return_number', v_rec.return_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_kit_return(p_return_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.returns.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية اعتماد محاضر الاسترجاع.'; END IF;
  SELECT * INTO v_rec FROM public.trainee_kit_returns WHERE id = p_return_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاسترجاع غير موجود.'; END IF;
  IF v_rec.status <> 'pending_approval' THEN RAISE EXCEPTION 'يمكن اعتماد المحاضر المرسلة للاعتماد فقط.'; END IF;
  IF v_rec.created_by = v_actor.actor_id THEN RAISE EXCEPTION 'لا يسمح لمنشئ محضر الاسترجاع باعتماده بنفسه (فصل المهام).'; END IF;

  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);
  UPDATE public.trainee_kit_returns SET status = 'approved', approved_by = v_actor.actor_id, approved_by_name = v_actor.actor_name, approved_at = now() WHERE id = p_return_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_return.approve', 'trainee_kit_returns', p_return_id, 'missions',
          jsonb_build_object('return_number', v_rec.return_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_kit_return(p_return_id UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD; v_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.returns.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية رفض محاضر الاسترجاع.'; END IF;
  v_reason := TRIM(COALESCE(p_reason, ''));
  IF v_reason = '' THEN RAISE EXCEPTION 'يجب توضيح سبب الرفض.'; END IF;
  SELECT * INTO v_rec FROM public.trainee_kit_returns WHERE id = p_return_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاسترجاع غير موجود.'; END IF;
  IF v_rec.status NOT IN ('pending_approval', 'approved') THEN RAISE EXCEPTION 'لا يمكن رفض المحضر في حالته الحالية.'; END IF;

  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);
  UPDATE public.trainee_kit_returns SET status = 'rejected', rejected_by = v_actor.actor_id, rejected_at = now(), rejection_reason = v_reason WHERE id = p_return_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_return.reject', 'trainee_kit_returns', p_return_id, 'missions',
          jsonb_build_object('return_number', v_rec.return_number, 'reason', v_reason));
END;
$$;

CREATE OR REPLACE FUNCTION public.post_kit_return(p_return_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_line RECORD;
  v_cust RECORD;
  v_before NUMERIC(18, 4);
  v_after NUMERIC(18, 4);
  v_mov_id UUID;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.returns.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل محاضر الاسترجاع.';
  END IF;

  SELECT * INTO v_rec FROM public.trainee_kit_returns WHERE id = p_return_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاسترجاع غير موجود.'; END IF;
  IF v_rec.status = 'posted' THEN RAISE EXCEPTION 'تم ترحيل محضر الاسترجاع مسبقاً.'; END IF;
  IF v_rec.status <> 'approved' THEN RAISE EXCEPTION 'يجب اعتماد محضر الاسترجاع قبل الترحيل.'; END IF;

  PERFORM set_config('nizam.stock_tx', 'authorized', true);
  PERFORM set_config('nizam.custody_tx', 'authorized', true);
  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);

  FOR v_line IN
    SELECT * FROM public.trainee_kit_return_lines WHERE return_id = p_return_id ORDER BY line_no ASC
  LOOP
    SELECT * INTO v_cust FROM public.trainee_custody_items WHERE id = v_line.custody_item_id FOR UPDATE;
    IF v_line.returned_quantity > v_cust.remaining_quantity THEN
      RAISE EXCEPTION 'الكمية المسترجعة (%) تتجاوز المتبقي في العهدة (%).', v_line.returned_quantity, v_cust.remaining_quantity;
    END IF;

    v_mov_id := NULL;
    IF v_line.returned_quantity > 0 AND v_line.piece_condition = 'reusable' THEN
      SELECT quantity_on_hand INTO v_before FROM public.warehouse_stock
      WHERE warehouse_id = v_rec.warehouse_id AND item_id = v_line.item_id FOR UPDATE;
      v_before := COALESCE(v_before, 0);

      INSERT INTO public.warehouse_stock (warehouse_id, item_id, quantity_on_hand, last_movement_at)
      VALUES (v_rec.warehouse_id, v_line.item_id, v_line.returned_quantity, now())
      ON CONFLICT (warehouse_id, item_id) DO UPDATE
        SET quantity_on_hand = public.warehouse_stock.quantity_on_hand + EXCLUDED.quantity_on_hand,
            last_movement_at = now()
      RETURNING quantity_on_hand INTO v_after;

      INSERT INTO public.stock_movements (
        movement_number, item_id, warehouse_id, movement_type,
        document_type, document_id, source_line_id, document_number,
        unit_id, quantity, signed_quantity, unit_cost, total_cost,
        balance_before, balance_after, movement_date, created_by, created_by_name
      )
      VALUES (
        '', v_line.item_id, v_rec.warehouse_id, 'return_in',
        'trainee_kit_return', v_rec.id, v_line.id, v_rec.return_number,
        v_line.unit_id, v_line.returned_quantity, v_line.returned_quantity, NULL, NULL,
        v_before, v_after, v_rec.return_date, v_actor.actor_id, v_actor.actor_name
      )
      RETURNING id INTO v_mov_id;

      UPDATE public.trainee_kit_return_lines SET stock_movement_id = v_mov_id WHERE id = v_line.id;
    END IF;

    UPDATE public.trainee_custody_items
    SET returned_quantity = returned_quantity + v_line.returned_quantity,
        clearance_status = CASE
          WHEN v_line.return_outcome = 'consumable_exempt' THEN 'consumable_exempt'
          WHEN v_line.return_outcome = 'not_returned' THEN 'not_returned'
          WHEN (original_quantity - (returned_quantity + v_line.returned_quantity + exchanged_out_quantity + damaged_quantity + lost_quantity)) = 0
          THEN 'fully_returned'
          ELSE 'partial_return'
        END,
        non_return_reason = COALESCE(v_line.non_return_reason, non_return_reason),
        non_return_approved_by = CASE WHEN v_line.non_return_reason IS NOT NULL THEN v_rec.approved_by ELSE non_return_approved_by END,
        last_event_at = now()
    WHERE id = v_cust.id;

    IF v_line.returned_quantity > 0 THEN
      INSERT INTO public.trainee_custody_ledger (
        entry_number, trainee_id, course_id, batch_id, custody_item_id,
        event_type, document_type, document_id, source_line_id, document_number,
        item_id, unit_id, variant_label, quantity, signed_custody_delta,
        condition_label, stock_movement_id, event_date, notes, created_by, created_by_name
      )
      VALUES (
        '', v_rec.trainee_id, v_rec.course_id, v_rec.batch_id, v_cust.id,
        'return', 'trainee_kit_return', v_rec.id, v_line.id, v_rec.return_number,
        v_line.item_id, v_line.unit_id, v_line.variant_label, v_line.returned_quantity, -v_line.returned_quantity,
        v_line.piece_condition, v_mov_id, v_rec.return_date, v_line.notes, v_actor.actor_id, v_actor.actor_name
      );
    ELSIF v_line.return_outcome = 'not_returned' THEN
      INSERT INTO public.trainee_custody_ledger (
        entry_number, trainee_id, course_id, batch_id, custody_item_id,
        event_type, document_type, document_id, source_line_id, document_number,
        item_id, unit_id, variant_label, quantity, signed_custody_delta,
        condition_label, stock_movement_id, event_date, notes, created_by, created_by_name
      )
      VALUES (
        '', v_rec.trainee_id, v_rec.course_id, v_rec.batch_id, v_cust.id,
        'non_return_recorded', 'trainee_kit_return', v_rec.id, v_line.id, v_rec.return_number,
        v_line.item_id, v_line.unit_id, v_line.variant_label, v_cust.remaining_quantity, 0,
        'not_returned', NULL, v_rec.return_date, v_line.non_return_reason, v_actor.actor_id, v_actor.actor_name
      );
    END IF;
  END LOOP;

  UPDATE public.trainee_kit_returns
  SET status = 'posted', posted_by = v_actor.actor_id, posted_at = now()
  WHERE id = p_return_id;

  PERFORM set_config('nizam.stock_tx', '', true);
  PERFORM set_config('nizam.custody_tx', '', true);
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_return.post', 'trainee_kit_returns', p_return_id, 'missions',
          jsonb_build_object('return_number', v_rec.return_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

-- Close Trainee Custody (Enforces clearance of ALL returnable items or approved reason)
CREATE OR REPLACE FUNCTION public.close_trainee_custody(
  p_trainee_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_trainee RECORD;
  v_unresolved INT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.custody.close') THEN
    RAISE EXCEPTION 'لا تملك صلاحية اعتماد إغلاق عهدة المتدرب.';
  END IF;

  SELECT * INTO v_trainee FROM public.trainees WHERE id = p_trainee_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'المتدرب غير موجود.'; END IF;
  IF v_trainee.custody_closed THEN RAISE EXCEPTION 'عهدة المتدرب مغلقة مسبقاً.'; END IF;

  SELECT COUNT(*) INTO v_unresolved
  FROM public.trainee_custody_items
  WHERE trainee_id = p_trainee_id
    AND custody_kind = 'returnable'
    AND remaining_quantity > 0
    AND NOT (
      clearance_status = 'not_returned'
      AND COALESCE(TRIM(non_return_reason), '') <> ''
      AND non_return_approved_by IS NOT NULL
    );

  IF v_unresolved > 0 THEN
    RAISE EXCEPTION 'لا يمكن إغلاق عهدة المتدرب نهائياً لوجود (%) بنود قابلة للاسترجاع لم تُسترجع أو يُعتمد سبب عدم إرجاعها بعد.', v_unresolved;
  END IF;

  PERFORM set_config('nizam.custody_tx', 'authorized', true);
  UPDATE public.trainee_custody_items
  SET clearance_status = 'closed'
  WHERE trainee_id = p_trainee_id
    AND clearance_status NOT IN ('not_returned', 'consumable_exempt');
  PERFORM set_config('nizam.custody_tx', '', true);

  UPDATE public.trainees
  SET custody_closed = true,
      custody_closed_at = now(),
      custody_closed_by = v_actor.actor_id,
      custody_closure_notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      updated_at = now()
  WHERE id = p_trainee_id;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'trainee_custody.close', 'trainees', p_trainee_id, 'missions',
          jsonb_build_object('trainee_number', v_trainee.trainee_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

-- 12F. Standalone Damage & Loss Reports RPCs
CREATE OR REPLACE FUNCTION public.create_draft_damage_loss_report(
  p_report_date DATE,
  p_report_type TEXT,
  p_report_scope TEXT,
  p_trainee_id UUID,
  p_warehouse_id UUID,
  p_reason TEXT,
  p_description TEXT,
  p_attachment_paths JSONB,
  p_lines JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_course_id UUID := NULL;
  v_batch_id UUID := NULL;
  v_rep_id UUID;
  v_rep_no TEXT;
  v_line JSONB;
  v_idx INT := 0;
  v_cust RECORD;
  v_item RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.damage_loss.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إعداد محاضر التالف والمفقود.';
  END IF;

  IF p_report_date IS NULL OR COALESCE(TRIM(p_reason), '') = '' OR COALESCE(TRIM(p_description), '') = '' THEN
    RAISE EXCEPTION 'تاريخ البلاغ وسبب البلاغ والوصف حقول مطلوبة.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي المحضر على سطر واحد على الأقل.';
  END IF;

  IF p_report_scope = 'trainee_custody' THEN
    IF p_trainee_id IS NULL THEN
      RAISE EXCEPTION 'يجب تحديد المتدرب عند إعداد محضر تالف أو مفقود لعهدة متدرب.';
    END IF;
    SELECT course_id, batch_id
    INTO v_course_id, v_batch_id
    FROM public.trainees
    WHERE id = p_trainee_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'المتدرب المرتبط بالبلاغ غير موجود.';
    END IF;
  ELSIF p_report_scope = 'warehouse_stock' THEN
    v_course_id := NULL;
    v_batch_id := NULL;
    IF p_warehouse_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.warehouses WHERE id = p_warehouse_id AND is_active = true) THEN
      RAISE EXCEPTION 'المستودع المرتبط ببلاغ تلف المخزون غير موجود أو موقوف.';
    END IF;
  ELSE
    RAISE EXCEPTION 'نطاق البلاغ غير صالح.';
  END IF;

  PERFORM set_config('nizam.mission_workflow', 'create_authorized', true);
  INSERT INTO public.kit_damage_loss_reports (
    report_number, report_date, report_type, report_scope,
    trainee_id, course_id, batch_id, warehouse_id,
    reason, description, attachment_paths, status, created_by, created_by_name
  )
  VALUES (
    '', p_report_date, p_report_type, p_report_scope,
    CASE WHEN p_report_scope = 'trainee_custody' THEN p_trainee_id ELSE NULL END,
    v_course_id,
    v_batch_id,
    p_warehouse_id,
    TRIM(p_reason), TRIM(p_description), COALESCE(p_attachment_paths, '[]'::jsonb),
    'draft', v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, report_number INTO v_rep_id, v_rep_no;
  PERFORM set_config('nizam.mission_workflow', '', true);

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    IF COALESCE((v_line->>'quantity')::NUMERIC(18, 4), 0) <= 0 THEN
      RAISE EXCEPTION 'الكمية المبلغ عنها في السطر (%) يجب أن تكون أكبر من صفر.', v_idx;
    END IF;

    IF p_report_scope = 'trainee_custody' THEN
      SELECT * INTO v_cust FROM public.trainee_custody_items
      WHERE id = (v_line->>'custody_item_id')::UUID AND trainee_id = p_trainee_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'سجل العهدة لا يتبع المتدرب.'; END IF;
      IF (v_line->>'quantity')::NUMERIC(18, 4) > v_cust.remaining_quantity THEN
        RAISE EXCEPTION 'الكمية المبلغ عنها تتجاوز المتبقي في عهدة المتدرب (%).', v_cust.remaining_quantity;
      END IF;
      INSERT INTO public.kit_damage_loss_lines (report_id, line_no, custody_item_id, item_id, unit_id, variant_label, quantity, notes)
      VALUES (v_rep_id, v_idx, v_cust.id, v_cust.item_id, v_cust.unit_id, v_cust.variant_label, (v_line->>'quantity')::NUMERIC(18, 4), NULLIF(TRIM(COALESCE(v_line->>'notes', '')), ''));
    ELSE
      SELECT * INTO v_item FROM public.items WHERE id = (v_line->>'item_id')::UUID;
      IF NOT FOUND THEN RAISE EXCEPTION 'الصنف غير موجود.'; END IF;
      INSERT INTO public.kit_damage_loss_lines (report_id, line_no, custody_item_id, item_id, unit_id, variant_label, quantity, notes)
      VALUES (v_rep_id, v_idx, NULL, v_item.id, v_item.base_unit_id, NULLIF(TRIM(COALESCE(v_line->>'variant_label', '')), ''), (v_line->>'quantity')::NUMERIC(18, 4), NULLIF(TRIM(COALESCE(v_line->>'notes', '')), ''));
    END IF;
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'damage_loss.create', 'kit_damage_loss_reports', v_rep_id, 'missions',
          jsonb_build_object('report_number', v_rep_no, 'report_type', p_report_type, 'report_scope', p_report_scope, 'lines_count', v_idx));

  RETURN v_rep_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_draft_damage_loss_report(
  p_report_id UUID,
  p_report_date DATE,
  p_report_type TEXT,
  p_report_scope TEXT,
  p_trainee_id UUID,
  p_warehouse_id UUID,
  p_reason TEXT,
  p_description TEXT,
  p_attachment_paths JSONB,
  p_lines JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_course_id UUID := NULL;
  v_batch_id UUID := NULL;
  v_line JSONB;
  v_idx INT := 0;
  v_cust RECORD;
  v_item RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.damage_loss.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل محاضر التالف والمفقود.';
  END IF;

  SELECT * INTO v_rec FROM public.kit_damage_loss_reports WHERE id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'المحضر غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل المحضر إلا في حالة مسودة أو مرفوض.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمعد المحضر أو المدير فقط تعديله.';
  END IF;

  IF p_report_date IS NULL OR COALESCE(TRIM(p_reason), '') = '' OR COALESCE(TRIM(p_description), '') = '' THEN
    RAISE EXCEPTION 'تاريخ البلاغ وسبب البلاغ والوصف حقول مطلوبة.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي المحضر على سطر واحد على الأقل.';
  END IF;

  IF p_report_scope = 'trainee_custody' THEN
    IF p_trainee_id IS NULL THEN
      RAISE EXCEPTION 'يجب تحديد المتدرب عند إعداد محضر تالف أو مفقود لعهدة متدرب.';
    END IF;
    SELECT course_id, batch_id
    INTO v_course_id, v_batch_id
    FROM public.trainees
    WHERE id = p_trainee_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'المتدرب المرتبط بالبلاغ غير موجود.';
    END IF;
  ELSIF p_report_scope = 'warehouse_stock' THEN
    v_course_id := NULL;
    v_batch_id := NULL;
    IF p_warehouse_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.warehouses WHERE id = p_warehouse_id AND is_active = true) THEN
      RAISE EXCEPTION 'المستودع المرتبط ببلاغ تلف المخزون غير موجود أو موقوف.';
    END IF;
  ELSE
    RAISE EXCEPTION 'نطاق البلاغ غير صالح.';
  END IF;

  PERFORM set_config('nizam.mission_workflow', 'update_authorized', true);
  UPDATE public.kit_damage_loss_reports
  SET report_date = p_report_date,
      report_type = p_report_type,
      report_scope = p_report_scope,
      trainee_id = CASE WHEN p_report_scope = 'trainee_custody' THEN p_trainee_id ELSE NULL END,
      course_id = v_course_id,
      batch_id = v_batch_id,
      warehouse_id = p_warehouse_id,
      reason = TRIM(p_reason),
      description = TRIM(p_description),
      attachment_paths = COALESCE(p_attachment_paths, '[]'::jsonb),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_report_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  DELETE FROM public.kit_damage_loss_lines WHERE report_id = p_report_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    IF COALESCE((v_line->>'quantity')::NUMERIC(18, 4), 0) <= 0 THEN
      RAISE EXCEPTION 'الكمية المبلغ عنها في السطر (%) يجب أن تكون أكبر من صفر.', v_idx;
    END IF;

    IF p_report_scope = 'trainee_custody' THEN
      SELECT * INTO v_cust FROM public.trainee_custody_items
      WHERE id = (v_line->>'custody_item_id')::UUID AND trainee_id = p_trainee_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'سجل العهدة لا يتبع المتدرب.'; END IF;
      IF (v_line->>'quantity')::NUMERIC(18, 4) > v_cust.remaining_quantity THEN
        RAISE EXCEPTION 'الكمية المبلغ عنها تتجاوز المتبقي في عهدة المتدرب (%).', v_cust.remaining_quantity;
      END IF;
      INSERT INTO public.kit_damage_loss_lines (report_id, line_no, custody_item_id, item_id, unit_id, variant_label, quantity, notes)
      VALUES (p_report_id, v_idx, v_cust.id, v_cust.item_id, v_cust.unit_id, v_cust.variant_label, (v_line->>'quantity')::NUMERIC(18, 4), NULLIF(TRIM(COALESCE(v_line->>'notes', '')), ''));
    ELSE
      SELECT * INTO v_item FROM public.items WHERE id = (v_line->>'item_id')::UUID;
      IF NOT FOUND THEN RAISE EXCEPTION 'الصنف غير موجود.'; END IF;
      INSERT INTO public.kit_damage_loss_lines (report_id, line_no, custody_item_id, item_id, unit_id, variant_label, quantity, notes)
      VALUES (p_report_id, v_idx, NULL, v_item.id, v_item.base_unit_id, NULLIF(TRIM(COALESCE(v_line->>'variant_label', '')), ''), (v_line->>'quantity')::NUMERIC(18, 4), NULLIF(TRIM(COALESCE(v_line->>'notes', '')), ''));
    END IF;
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'damage_loss.update', 'kit_damage_loss_reports', p_report_id, 'missions',
          jsonb_build_object('report_number', v_rec.report_number, 'lines_count', v_idx));
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_damage_loss_report(p_report_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.damage_loss.submit') THEN RAISE EXCEPTION 'لا تملك صلاحية إرسال محاضر التالف والمفقود.'; END IF;
  SELECT * INTO v_rec FROM public.kit_damage_loss_reports WHERE id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التالف والمفقود غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN RAISE EXCEPTION 'لا يمكن الإرسال من الحالة الحالية.'; END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN RAISE EXCEPTION 'يمكن لمعد المحضر أو المدير فقط إرساله.'; END IF;

  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);
  UPDATE public.kit_damage_loss_reports SET status = 'pending_approval', submitted_by = v_actor.actor_id, submitted_at = now(), rejection_reason = NULL WHERE id = p_report_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'damage_loss.submit', 'kit_damage_loss_reports', p_report_id, 'missions',
          jsonb_build_object('report_number', v_rec.report_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_damage_loss_report(p_report_id UUID, p_decision_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.damage_loss.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية اعتماد محاضر التالف والمفقود.'; END IF;
  SELECT * INTO v_rec FROM public.kit_damage_loss_reports WHERE id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'المحضر غير موجود.'; END IF;
  IF v_rec.status <> 'pending_approval' THEN RAISE EXCEPTION 'يمكن اعتماد المحاضر المرسلة فقط.'; END IF;
  IF v_rec.created_by = v_actor.actor_id THEN RAISE EXCEPTION 'لا يسمح لمعد المحضر باعتماده بنفسه (فصل المهام).'; END IF;

  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);
  UPDATE public.kit_damage_loss_reports
  SET status = 'approved', approved_by = v_actor.actor_id, approved_by_name = v_actor.actor_name,
      approved_at = now(), decision_notes = NULLIF(TRIM(COALESCE(p_decision_notes, '')), '')
  WHERE id = p_report_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'damage_loss.approve', 'kit_damage_loss_reports', p_report_id, 'missions',
          jsonb_build_object('report_number', v_rec.report_number, 'decision_notes', NULLIF(TRIM(COALESCE(p_decision_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_damage_loss_report(p_report_id UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD; v_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.damage_loss.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية رفض محاضر التالف والمفقود.'; END IF;
  v_reason := TRIM(COALESCE(p_reason, ''));
  IF v_reason = '' THEN RAISE EXCEPTION 'يجب توضيح سبب الرفض.'; END IF;
  SELECT * INTO v_rec FROM public.kit_damage_loss_reports WHERE id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'المحضر غير موجود.'; END IF;
  IF v_rec.status NOT IN ('pending_approval', 'approved') THEN RAISE EXCEPTION 'لا يمكن رفض المحضر في حالته الحالية.'; END IF;

  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);
  UPDATE public.kit_damage_loss_reports SET status = 'rejected', rejected_by = v_actor.actor_id, rejected_at = now(), rejection_reason = v_reason WHERE id = p_report_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'damage_loss.reject', 'kit_damage_loss_reports', p_report_id, 'missions',
          jsonb_build_object('report_number', v_rec.report_number, 'reason', v_reason));
END;
$$;

-- Atomic Post Damage / Loss Report:
-- * trainee_custody scope: DOES NOT touch warehouse_stock (already issued to trainee!).
--   Updates trainee_custody_items.damaged_quantity or lost_quantity + writes custody ledger.
-- * warehouse_stock scope: Atomically deducts damaged/lost warehouse goods (`adjustment_out`).
CREATE OR REPLACE FUNCTION public.post_damage_loss_report(p_report_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_line RECORD;
  v_cust RECORD;
  v_ws_id UUID := NULL;
  v_before NUMERIC(18, 4) := 0;
  v_after NUMERIC(18, 4);
  v_mov_id UUID;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.damage_loss.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل وإغلاق محاضر التالف والمفقود.';
  END IF;

  SELECT * INTO v_rec FROM public.kit_damage_loss_reports WHERE id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'المحضر غير موجود.'; END IF;
  IF v_rec.status = 'posted' THEN RAISE EXCEPTION 'تم ترحيل وإغلاق المحضر مسبقاً.'; END IF;
  IF v_rec.status <> 'approved' THEN RAISE EXCEPTION 'يجب اعتماد المحضر من المدير قبل الترحيل.'; END IF;

  PERFORM set_config('nizam.stock_tx', 'authorized', true);
  PERFORM set_config('nizam.custody_tx', 'authorized', true);
  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);

  FOR v_line IN
    SELECT * FROM public.kit_damage_loss_lines WHERE report_id = p_report_id ORDER BY line_no ASC
  LOOP
    IF v_rec.report_scope = 'trainee_custody' THEN
      SELECT * INTO v_cust FROM public.trainee_custody_items WHERE id = v_line.custody_item_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'سجل العهدة المرتبط بالسطر غير موجود.'; END IF;
      IF v_line.quantity > v_cust.remaining_quantity THEN
        RAISE EXCEPTION 'الكمية المبلغ عنها (%) تتجاوز المتبقي في عهدة المتدرب (%).', v_line.quantity, v_cust.remaining_quantity;
      END IF;

      IF v_rec.report_type = 'damage' THEN
        UPDATE public.trainee_custody_items
        SET damaged_quantity = damaged_quantity + v_line.quantity,
            clearance_status = CASE WHEN (original_quantity - (returned_quantity + exchanged_out_quantity + damaged_quantity + v_line.quantity + lost_quantity)) = 0 THEN 'fully_returned' ELSE 'partial_return' END,
            last_event_at = now()
        WHERE id = v_cust.id;
      ELSE
        UPDATE public.trainee_custody_items
        SET lost_quantity = lost_quantity + v_line.quantity,
            clearance_status = CASE WHEN (original_quantity - (returned_quantity + exchanged_out_quantity + damaged_quantity + lost_quantity + v_line.quantity)) = 0 THEN 'fully_returned' ELSE 'partial_return' END,
            last_event_at = now()
        WHERE id = v_cust.id;
      END IF;

      INSERT INTO public.trainee_custody_ledger (
        entry_number, trainee_id, course_id, batch_id, custody_item_id,
        event_type, document_type, document_id, source_line_id, document_number,
        item_id, unit_id, variant_label, quantity, signed_custody_delta,
        condition_label, stock_movement_id, event_date, notes, created_by, created_by_name
      )
      VALUES (
        '', v_rec.trainee_id, v_rec.course_id, v_rec.batch_id, v_cust.id,
        v_rec.report_type, 'kit_damage_loss_report', v_rec.id, v_line.id, v_rec.report_number,
        v_line.item_id, v_line.unit_id, v_line.variant_label, v_line.quantity, -v_line.quantity,
        v_rec.report_type, NULL, v_rec.report_date, v_rec.reason, v_actor.actor_id, v_actor.actor_name
      );
    ELSE
      -- warehouse_stock scope: deduct atomically from warehouse_stock
      v_ws_id := NULL;
      v_before := 0;
      SELECT id, quantity_on_hand INTO v_ws_id, v_before
      FROM public.warehouse_stock
      WHERE warehouse_id = v_rec.warehouse_id AND item_id = v_line.item_id
      FOR UPDATE;
      v_before := COALESCE(v_before, 0);
      IF v_ws_id IS NULL OR v_before < v_line.quantity THEN
        RAISE EXCEPTION 'رصيد المستودع (%) أقل من كمية التلف/الفقد المسجلة (%).', v_before, v_line.quantity;
      END IF;
      v_after := v_before - v_line.quantity;

      UPDATE public.warehouse_stock SET quantity_on_hand = v_after, last_movement_at = now() WHERE id = v_ws_id;

      INSERT INTO public.stock_movements (
        movement_number, item_id, warehouse_id, movement_type,
        document_type, document_id, source_line_id, document_number,
        unit_id, quantity, signed_quantity, unit_cost, total_cost,
        balance_before, balance_after, movement_date, created_by, created_by_name
      )
      VALUES (
        '', v_line.item_id, v_rec.warehouse_id, 'adjustment_out',
        'kit_damage_loss_report', v_rec.id, v_line.id, v_rec.report_number,
        v_line.unit_id, v_line.quantity, -v_line.quantity, NULL, NULL,
        v_before, v_after, v_rec.report_date, v_actor.actor_id, v_actor.actor_name
      )
      RETURNING id INTO v_mov_id;

      UPDATE public.kit_damage_loss_lines SET stock_movement_id = v_mov_id WHERE id = v_line.id;
    END IF;
  END LOOP;

  UPDATE public.kit_damage_loss_reports
  SET status = 'posted', posted_by = v_actor.actor_id, posted_at = now(), closed_at = now()
  WHERE id = p_report_id;

  PERFORM set_config('nizam.stock_tx', '', true);
  PERFORM set_config('nizam.custody_tx', '', true);
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'damage_loss.post', 'kit_damage_loss_reports', p_report_id, 'missions',
          jsonb_build_object('report_number', v_rec.report_number, 'report_scope', v_rec.report_scope, 'report_type', v_rec.report_type));
END;
$$;

-- ============================================================================
-- 13. Filterable Reporting RPCs (Covers All 10 Required Reports)
-- ============================================================================
-- Report 1 & 9: Current Custody per Trainee + Pending Clearance Filter
CREATE OR REPLACE FUNCTION public.rpt_trainee_custody_summary(
  p_course_id UUID DEFAULT NULL,
  p_batch_id UUID DEFAULT NULL,
  p_item_id UUID DEFAULT NULL,
  p_from_date DATE DEFAULT NULL,
  p_to_date DATE DEFAULT NULL,
  p_only_pending_clearance BOOLEAN DEFAULT false
)
RETURNS TABLE (
  trainee_id UUID,
  trainee_number TEXT,
  trainee_name TEXT,
  status_code TEXT,
  custody_closed BOOLEAN,
  course_name_ar TEXT,
  batch_name_ar TEXT,
  item_id UUID,
  item_code TEXT,
  item_name_ar TEXT,
  variant_label TEXT,
  custody_kind TEXT,
  original_quantity NUMERIC(18, 4),
  returned_quantity NUMERIC(18, 4),
  exchanged_out_quantity NUMERIC(18, 4),
  damaged_quantity NUMERIC(18, 4),
  lost_quantity NUMERIC(18, 4),
  remaining_quantity NUMERIC(18, 4),
  clearance_status TEXT,
  delivered_date DATE
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_permission('missions.reports.view') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على تقارير المهمات.';
  END IF;

  RETURN QUERY
  SELECT
    t.id, t.trainee_number, t.full_name, t.status_code, t.custody_closed,
    c.name_ar, b.name_ar,
    i.id, i.code, i.name_ar, ci.variant_label, ci.custody_kind,
    ci.original_quantity, ci.returned_quantity, ci.exchanged_out_quantity,
    ci.damaged_quantity, ci.lost_quantity, ci.remaining_quantity,
    ci.clearance_status, ci.delivered_date
  FROM public.trainee_custody_items ci
  JOIN public.trainees t ON t.id = ci.trainee_id
  JOIN public.training_courses c ON c.id = ci.course_id
  JOIN public.training_batches b ON b.id = ci.batch_id
  JOIN public.items i ON i.id = ci.item_id
  WHERE (p_course_id IS NULL OR ci.course_id = p_course_id)
    AND (p_batch_id IS NULL OR ci.batch_id = p_batch_id)
    AND (p_item_id IS NULL OR ci.item_id = p_item_id)
    AND (p_from_date IS NULL OR ci.delivered_date >= p_from_date)
    AND (p_to_date IS NULL OR ci.delivered_date <= p_to_date)
    AND (
      NOT p_only_pending_clearance
      OR (ci.custody_kind = 'returnable' AND ci.remaining_quantity > 0 AND NOT t.custody_closed)
    )
  ORDER BY t.trainee_number ASC, ci.delivered_date DESC;
END;
$$;

-- Report 2, 3, 4 & 10: Batch Planned vs Actual & Total Delivered by Item (with optional latest receipt cost)
CREATE OR REPLACE FUNCTION public.rpt_batch_planned_vs_actual(
  p_course_id UUID DEFAULT NULL,
  p_batch_id UUID DEFAULT NULL,
  p_item_id UUID DEFAULT NULL,
  p_from_date DATE DEFAULT NULL,
  p_to_date DATE DEFAULT NULL
)
RETURNS TABLE (
  batch_id UUID,
  course_name_ar TEXT,
  batch_name_ar TEXT,
  trainees_count INT,
  item_id UUID,
  item_code TEXT,
  item_name_ar TEXT,
  unit_name_ar TEXT,
  planned_per_trainee NUMERIC(18, 4),
  total_planned_quantity NUMERIC(18, 4),
  actual_delivered_quantity NUMERIC(18, 4),
  variance_quantity NUMERIC(18, 4),
  latest_unit_cost NUMERIC(18, 4),
  estimated_total_cost NUMERIC(18, 4)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_can_see_cost BOOLEAN;
BEGIN
  IF NOT public.has_permission('missions.reports.view') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على تقارير المهمات.';
  END IF;

  v_can_see_cost := public.is_admin() OR public.current_user_role() = 'accountant';

  RETURN QUERY
  WITH delivered_agg AS (
    SELECT
      ci.batch_id,
      ci.item_id,
      SUM(ci.original_quantity) AS qty_delivered
    FROM public.trainee_custody_items ci
    WHERE ci.delivery_line_id IS NOT NULL
      AND (p_from_date IS NULL OR ci.delivered_date >= p_from_date)
      AND (p_to_date IS NULL OR ci.delivered_date <= p_to_date)
    GROUP BY ci.batch_id, ci.item_id
  ),
  latest_cost AS (
    SELECT DISTINCT ON (srl.item_id)
      srl.item_id,
      srl.unit_cost
    FROM public.stock_receipt_lines srl
    JOIN public.stock_receipts sr ON sr.id = srl.receipt_id
    WHERE sr.status = 'posted' AND srl.unit_cost IS NOT NULL
    ORDER BY srl.item_id, sr.receipt_date DESC, sr.created_at DESC
  )
  SELECT
    b.id,
    c.name_ar,
    b.name_ar,
    GREATEST(b.enrolled_trainees_count, b.target_trainees_count),
    i.id,
    i.code,
    i.name_ar,
    u.name_ar,
    COALESCE(bpl.quantity_per_trainee, 0)::NUMERIC(18, 4),
    (COALESCE(bpl.quantity_per_trainee, 0) * GREATEST(b.enrolled_trainees_count, b.target_trainees_count))::NUMERIC(18, 4) AS total_planned,
    COALESCE(da.qty_delivered, 0)::NUMERIC(18, 4) AS total_actual,
    (COALESCE(da.qty_delivered, 0) - (COALESCE(bpl.quantity_per_trainee, 0) * GREATEST(b.enrolled_trainees_count, b.target_trainees_count)))::NUMERIC(18, 4),
    CASE WHEN v_can_see_cost THEN lc.unit_cost ELSE NULL END,
    CASE WHEN v_can_see_cost AND lc.unit_cost IS NOT NULL THEN ROUND(COALESCE(da.qty_delivered, 0) * lc.unit_cost, 4) ELSE NULL END
  FROM public.training_batches b
  JOIN public.training_courses c ON c.id = b.course_id
  JOIN public.batch_kit_plans bp ON bp.batch_id = b.id
  JOIN public.batch_kit_plan_lines bpl ON bpl.plan_id = bp.id
  JOIN public.items i ON i.id = bpl.item_id
  JOIN public.measure_units u ON u.id = bpl.unit_id
  LEFT JOIN delivered_agg da ON da.batch_id = b.id AND da.item_id = bpl.item_id
  LEFT JOIN latest_cost lc ON lc.item_id = bpl.item_id
  WHERE (p_course_id IS NULL OR b.course_id = p_course_id)
    AND (p_batch_id IS NULL OR b.id = p_batch_id)
    AND (p_item_id IS NULL OR bpl.item_id = p_item_id)
  ORDER BY c.start_date DESC, b.code ASC, bpl.line_no ASC;
END;
$$;

-- Report 5: Required Sizes vs Available Stock
CREATE OR REPLACE FUNCTION public.rpt_sizes_required_vs_available(
  p_course_id UUID DEFAULT NULL,
  p_batch_id UUID DEFAULT NULL,
  p_item_id UUID DEFAULT NULL
)
RETURNS TABLE (
  item_id UUID,
  item_code TEXT,
  item_name_ar TEXT,
  variant_label TEXT,
  planned_quantity NUMERIC(18, 4),
  delivered_quantity NUMERIC(18, 4),
  warehouse_total_stock NUMERIC(18, 4)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_permission('missions.reports.view') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على تقرير المقاسات.';
  END IF;

  RETURN QUERY
  WITH delivered_by_variant AS (
    SELECT ci.item_id, COALESCE(ci.variant_label, 'غير محدد') AS v_label, SUM(ci.original_quantity) AS qty
    FROM public.trainee_custody_items ci
    WHERE (p_course_id IS NULL OR ci.course_id = p_course_id)
      AND (p_batch_id IS NULL OR ci.batch_id = p_batch_id)
      AND (p_item_id IS NULL OR ci.item_id = p_item_id)
    GROUP BY ci.item_id, COALESCE(ci.variant_label, 'غير محدد')
  ),
  planned_by_item AS (
    SELECT
      bpl.item_id,
      COALESCE(bpl.required_variant_label, 'حسب مقاس المتدرب') AS v_label,
      SUM(bpl.quantity_per_trainee * GREATEST(b.enrolled_trainees_count, b.target_trainees_count)) AS qty
    FROM public.batch_kit_plan_lines bpl
    JOIN public.batch_kit_plans bp ON bp.id = bpl.plan_id
    JOIN public.training_batches b ON b.id = bp.batch_id
    WHERE (p_course_id IS NULL OR b.course_id = p_course_id)
      AND (p_batch_id IS NULL OR b.id = p_batch_id)
      AND (p_item_id IS NULL OR bpl.item_id = p_item_id)
    GROUP BY bpl.item_id, COALESCE(bpl.required_variant_label, 'حسب مقاس المتدرب')
  ),
  all_keys AS (
    SELECT dbv.item_id, dbv.v_label FROM delivered_by_variant dbv
    UNION
    SELECT pbi.item_id, pbi.v_label FROM planned_by_item pbi
  )
  SELECT
    i.id,
    i.code,
    i.name_ar,
    ak.v_label,
    COALESCE(pi.qty, 0)::NUMERIC(18, 4),
    COALESCE(dv.qty, 0)::NUMERIC(18, 4),
    COALESCE((SELECT SUM(ws.quantity_on_hand) FROM public.warehouse_stock ws WHERE ws.item_id = i.id), 0)::NUMERIC(18, 4)
  FROM all_keys ak
  JOIN public.items i ON i.id = ak.item_id
  LEFT JOIN planned_by_item pi ON pi.item_id = ak.item_id AND pi.v_label = ak.v_label
  LEFT JOIN delivered_by_variant dv ON dv.item_id = ak.item_id AND dv.v_label = ak.v_label
  ORDER BY i.code ASC, ak.v_label ASC;
END;
$$;

-- Report 6: Paired Exchanges Report
CREATE OR REPLACE FUNCTION public.rpt_kit_exchanges(
  p_course_id UUID DEFAULT NULL,
  p_batch_id UUID DEFAULT NULL,
  p_item_id UUID DEFAULT NULL,
  p_from_date DATE DEFAULT NULL,
  p_to_date DATE DEFAULT NULL
)
RETURNS TABLE (
  exchange_id UUID,
  exchange_number TEXT,
  exchange_date DATE,
  status TEXT,
  trainee_number TEXT,
  trainee_name TEXT,
  course_name_ar TEXT,
  batch_name_ar TEXT,
  returned_item_name_ar TEXT,
  old_variant_label TEXT,
  returned_condition TEXT,
  replacement_item_name_ar TEXT,
  replacement_variant_label TEXT,
  quantity NUMERIC(18, 4),
  exchange_reason TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_permission('missions.reports.view') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على تقرير الاستبدالات.';
  END IF;

  RETURN QUERY
  SELECT
    e.id, e.exchange_number, e.exchange_date, e.status,
    t.trainee_number, t.full_name, c.name_ar, b.name_ar,
    ri.name_ar, el.old_variant_label, el.returned_condition,
    ni.name_ar, el.replacement_variant_label, el.quantity, el.exchange_reason
  FROM public.trainee_kit_exchanges e
  JOIN public.trainee_kit_exchange_lines el ON el.exchange_id = e.id
  JOIN public.trainees t ON t.id = e.trainee_id
  JOIN public.training_courses c ON c.id = e.course_id
  JOIN public.training_batches b ON b.id = e.batch_id
  JOIN public.items ri ON ri.id = el.returned_item_id
  JOIN public.items ni ON ni.id = el.replacement_item_id
  WHERE (p_course_id IS NULL OR e.course_id = p_course_id)
    AND (p_batch_id IS NULL OR e.batch_id = p_batch_id)
    AND (p_item_id IS NULL OR el.returned_item_id = p_item_id OR el.replacement_item_id = p_item_id)
    AND (p_from_date IS NULL OR e.exchange_date >= p_from_date)
    AND (p_to_date IS NULL OR e.exchange_date <= p_to_date)
  ORDER BY e.exchange_date DESC, e.exchange_number DESC, el.line_no ASC;
END;
$$;

-- Report 7: Returns & Clearance Report
CREATE OR REPLACE FUNCTION public.rpt_kit_returns(
  p_course_id UUID DEFAULT NULL,
  p_batch_id UUID DEFAULT NULL,
  p_item_id UUID DEFAULT NULL,
  p_from_date DATE DEFAULT NULL,
  p_to_date DATE DEFAULT NULL
)
RETURNS TABLE (
  return_id UUID,
  return_number TEXT,
  return_date DATE,
  return_trigger TEXT,
  status TEXT,
  trainee_number TEXT,
  trainee_name TEXT,
  course_name_ar TEXT,
  batch_name_ar TEXT,
  item_code TEXT,
  item_name_ar TEXT,
  variant_label TEXT,
  returned_quantity NUMERIC(18, 4),
  remaining_after_quantity NUMERIC(18, 4),
  return_outcome TEXT,
  piece_condition TEXT,
  non_return_reason TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_permission('missions.reports.view') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على تقرير المرتجعات.';
  END IF;

  RETURN QUERY
  SELECT
    r.id, r.return_number, r.return_date, r.return_trigger, r.status,
    t.trainee_number, t.full_name, c.name_ar, b.name_ar,
    i.code, i.name_ar, rl.variant_label, rl.returned_quantity, rl.remaining_after_quantity,
    rl.return_outcome, rl.piece_condition, rl.non_return_reason
  FROM public.trainee_kit_returns r
  JOIN public.trainee_kit_return_lines rl ON rl.return_id = r.id
  JOIN public.trainees t ON t.id = r.trainee_id
  JOIN public.training_courses c ON c.id = r.course_id
  JOIN public.training_batches b ON b.id = r.batch_id
  JOIN public.items i ON i.id = rl.item_id
  WHERE (p_course_id IS NULL OR r.course_id = p_course_id)
    AND (p_batch_id IS NULL OR r.batch_id = p_batch_id)
    AND (p_item_id IS NULL OR rl.item_id = p_item_id)
    AND (p_from_date IS NULL OR r.return_date >= p_from_date)
    AND (p_to_date IS NULL OR r.return_date <= p_to_date)
  ORDER BY r.return_date DESC, r.return_number DESC, rl.line_no ASC;
END;
$$;

-- Report 8: Damage & Loss Reports Summary
CREATE OR REPLACE FUNCTION public.rpt_kit_damage_loss(
  p_course_id UUID DEFAULT NULL,
  p_batch_id UUID DEFAULT NULL,
  p_item_id UUID DEFAULT NULL,
  p_from_date DATE DEFAULT NULL,
  p_to_date DATE DEFAULT NULL
)
RETURNS TABLE (
  report_id UUID,
  report_number TEXT,
  report_date DATE,
  report_type TEXT,
  report_scope TEXT,
  status TEXT,
  trainee_number TEXT,
  trainee_name TEXT,
  course_name_ar TEXT,
  batch_name_ar TEXT,
  warehouse_name_ar TEXT,
  item_code TEXT,
  item_name_ar TEXT,
  variant_label TEXT,
  quantity NUMERIC(18, 4),
  reason TEXT,
  decision_notes TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_permission('missions.reports.view') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على تقرير التالف والمفقود.';
  END IF;

  RETURN QUERY
  SELECT
    rep.id, rep.report_number, rep.report_date, rep.report_type, rep.report_scope, rep.status,
    t.trainee_number, t.full_name, c.name_ar, b.name_ar, w.name_ar,
    i.code, i.name_ar, l.variant_label, l.quantity, rep.reason, rep.decision_notes
  FROM public.kit_damage_loss_reports rep
  JOIN public.kit_damage_loss_lines l ON l.report_id = rep.id
  JOIN public.items i ON i.id = l.item_id
  LEFT JOIN public.trainees t ON t.id = rep.trainee_id
  LEFT JOIN public.training_courses c ON c.id = rep.course_id
  LEFT JOIN public.training_batches b ON b.id = rep.batch_id
  LEFT JOIN public.warehouses w ON w.id = rep.warehouse_id
  WHERE (p_course_id IS NULL OR rep.course_id = p_course_id)
    AND (p_batch_id IS NULL OR rep.batch_id = p_batch_id)
    AND (p_item_id IS NULL OR l.item_id = p_item_id)
    AND (p_from_date IS NULL OR rep.report_date >= p_from_date)
    AND (p_to_date IS NULL OR rep.report_date <= p_to_date)
  ORDER BY rep.report_date DESC, rep.report_number DESC, l.line_no ASC;
END;
$$;

-- Trainee Full Historical Custody Card & Timeline (Preserved after graduation/closure)
CREATE OR REPLACE FUNCTION public.get_trainee_custody_history(
  p_trainee_id UUID
)
RETURNS TABLE (
  ledger_id UUID,
  entry_number TEXT,
  event_date DATE,
  event_type TEXT,
  document_type TEXT,
  document_number TEXT,
  item_code TEXT,
  item_name_ar TEXT,
  unit_name_ar TEXT,
  variant_label TEXT,
  quantity NUMERIC(18, 4),
  signed_custody_delta NUMERIC(18, 4),
  condition_label TEXT,
  notes TEXT,
  created_by_name TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_permission('missions.trainees.view') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على سجل عهدة المتدرب.';
  END IF;

  RETURN QUERY
  SELECT
    l.id, l.entry_number, l.event_date, l.event_type, l.document_type, l.document_number,
    i.code, i.name_ar, u.name_ar, l.variant_label, l.quantity, l.signed_custody_delta,
    l.condition_label, l.notes, l.created_by_name, l.created_at
  FROM public.trainee_custody_ledger l
  JOIN public.items i ON i.id = l.item_id
  JOIN public.measure_units u ON u.id = l.unit_id
  WHERE l.trainee_id = p_trainee_id
  ORDER BY l.event_date DESC, l.created_at DESC;
END;
$$;

-- ============================================================================
-- 14. Enable RLS, Policies & Explicit Least-Privilege Grants
-- ============================================================================
ALTER TABLE public.training_courses           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_batches           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trainee_statuses           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trainees                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mission_kit_types          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mission_kit_items          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batch_kit_plans            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batch_kit_plan_lines       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trainee_kit_deliveries     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trainee_kit_delivery_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trainee_kit_exchanges      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trainee_kit_exchange_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trainee_kit_returns        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trainee_kit_return_lines   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kit_damage_loss_reports    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kit_damage_loss_lines      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trainee_custody_items      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trainee_custody_ledger     ENABLE ROW LEVEL SECURITY;

-- Read & Manage Policies
CREATE POLICY "Missions viewers read courses" ON public.training_courses
  FOR SELECT TO authenticated USING (public.has_permission('missions.view') OR public.is_admin());
CREATE POLICY "Course managers manage courses" ON public.training_courses
  FOR ALL TO authenticated USING (public.has_permission('missions.courses.manage')) WITH CHECK (public.has_permission('missions.courses.manage'));

CREATE POLICY "Missions viewers read batches" ON public.training_batches
  FOR SELECT TO authenticated USING (public.has_permission('missions.view') OR public.is_admin());
CREATE POLICY "Course managers manage batches" ON public.training_batches
  FOR ALL TO authenticated USING (public.has_permission('missions.courses.manage')) WITH CHECK (public.has_permission('missions.courses.manage'));

CREATE POLICY "Missions viewers read trainee statuses" ON public.trainee_statuses
  FOR SELECT TO authenticated USING (public.has_permission('missions.view') OR public.is_admin());
CREATE POLICY "Course managers manage trainee statuses" ON public.trainee_statuses
  FOR ALL TO authenticated USING (public.has_permission('missions.courses.manage')) WITH CHECK (public.has_permission('missions.courses.manage'));

CREATE POLICY "Trainee viewers read trainees" ON public.trainees
  FOR SELECT TO authenticated USING (public.has_permission('missions.trainees.view') OR public.is_admin());
CREATE POLICY "Trainee managers manage trainees" ON public.trainees
  FOR ALL TO authenticated USING (public.has_permission('missions.trainees.manage')) WITH CHECK (public.has_permission('missions.trainees.manage'));

CREATE POLICY "Missions viewers read kit types" ON public.mission_kit_types
  FOR SELECT TO authenticated USING (public.has_permission('missions.view') OR public.is_admin());
CREATE POLICY "Kit catalog managers manage kit types" ON public.mission_kit_types
  FOR ALL TO authenticated USING (public.has_permission('missions.catalog.manage')) WITH CHECK (public.has_permission('missions.catalog.manage'));

CREATE POLICY "Missions viewers read kit items" ON public.mission_kit_items
  FOR SELECT TO authenticated USING (public.has_permission('missions.view') OR public.is_admin());
CREATE POLICY "Kit catalog managers manage kit items" ON public.mission_kit_items
  FOR ALL TO authenticated USING (public.has_permission('missions.catalog.manage')) WITH CHECK (public.has_permission('missions.catalog.manage'));

CREATE POLICY "Missions viewers read batch plans" ON public.batch_kit_plans
  FOR SELECT TO authenticated USING (public.has_permission('missions.view') OR public.is_admin());
CREATE POLICY "Plan managers manage batch plans" ON public.batch_kit_plans
  FOR ALL TO authenticated USING (public.has_permission('missions.plans.manage')) WITH CHECK (public.has_permission('missions.plans.manage'));

CREATE POLICY "Missions viewers read batch plan lines" ON public.batch_kit_plan_lines
  FOR SELECT TO authenticated USING (public.has_permission('missions.view') OR public.is_admin());
CREATE POLICY "Plan managers manage batch plan lines" ON public.batch_kit_plan_lines
  FOR ALL TO authenticated USING (public.has_permission('missions.plans.manage')) WITH CHECK (public.has_permission('missions.plans.manage'));

CREATE POLICY "Delivery viewers read deliveries" ON public.trainee_kit_deliveries
  FOR SELECT TO authenticated USING (public.has_permission('missions.deliveries.view') OR public.is_admin());
CREATE POLICY "Delivery viewers read delivery lines" ON public.trainee_kit_delivery_lines
  FOR SELECT TO authenticated USING (public.has_permission('missions.deliveries.view') OR public.is_admin());

CREATE POLICY "Exchange viewers read exchanges" ON public.trainee_kit_exchanges
  FOR SELECT TO authenticated USING (public.has_permission('missions.exchanges.view') OR public.is_admin());
CREATE POLICY "Exchange viewers read exchange lines" ON public.trainee_kit_exchange_lines
  FOR SELECT TO authenticated USING (public.has_permission('missions.exchanges.view') OR public.is_admin());

CREATE POLICY "Return viewers read returns" ON public.trainee_kit_returns
  FOR SELECT TO authenticated USING (public.has_permission('missions.returns.view') OR public.is_admin());
CREATE POLICY "Return viewers read return lines" ON public.trainee_kit_return_lines
  FOR SELECT TO authenticated USING (public.has_permission('missions.returns.view') OR public.is_admin());

CREATE POLICY "Damage loss viewers read reports" ON public.kit_damage_loss_reports
  FOR SELECT TO authenticated USING (public.has_permission('missions.damage_loss.view') OR public.is_admin());
CREATE POLICY "Damage loss viewers read report lines" ON public.kit_damage_loss_lines
  FOR SELECT TO authenticated USING (public.has_permission('missions.damage_loss.view') OR public.is_admin());

CREATE POLICY "Missions viewers read custody items" ON public.trainee_custody_items
  FOR SELECT TO authenticated USING (public.has_permission('missions.view') OR public.is_admin());
CREATE POLICY "Missions viewers read custody ledger" ON public.trainee_custody_ledger
  FOR SELECT TO authenticated USING (public.has_permission('missions.view') OR public.is_admin());

-- Lock down PUBLIC & anon completely
REVOKE ALL ON TABLE
  public.training_courses,
  public.training_batches,
  public.trainee_statuses,
  public.trainees,
  public.mission_kit_types,
  public.mission_kit_items,
  public.batch_kit_plans,
  public.batch_kit_plan_lines,
  public.trainee_kit_deliveries,
  public.trainee_kit_delivery_lines,
  public.trainee_kit_exchanges,
  public.trainee_kit_exchange_lines,
  public.trainee_kit_returns,
  public.trainee_kit_return_lines,
  public.kit_damage_loss_reports,
  public.kit_damage_loss_lines,
  public.trainee_custody_items,
  public.trainee_custody_ledger
FROM PUBLIC, anon;

-- Catalog & Course Management Grants
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.training_courses,
  public.training_batches,
  public.trainee_statuses,
  public.trainees,
  public.mission_kit_types,
  public.mission_kit_items,
  public.batch_kit_plans,
  public.batch_kit_plan_lines
TO authenticated, service_role;

-- Document & Custody Tables: Read-only SELECT for authenticated (all writes strictly via SECURITY DEFINER RPCs!)
GRANT SELECT ON TABLE
  public.trainee_kit_deliveries,
  public.trainee_kit_delivery_lines,
  public.trainee_kit_exchanges,
  public.trainee_kit_exchange_lines,
  public.trainee_kit_returns,
  public.trainee_kit_return_lines,
  public.kit_damage_loss_reports,
  public.kit_damage_loss_lines,
  public.trainee_custody_items,
  public.trainee_custody_ledger
TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.trainee_kit_deliveries,
  public.trainee_kit_delivery_lines,
  public.trainee_kit_exchanges,
  public.trainee_kit_exchange_lines,
  public.trainee_kit_returns,
  public.trainee_kit_return_lines,
  public.kit_damage_loss_reports,
  public.kit_damage_loss_lines,
  public.trainee_custody_items
TO service_role;

GRANT SELECT, INSERT ON TABLE public.trainee_custody_ledger TO service_role;

GRANT USAGE, SELECT ON SEQUENCE
  public.batch_kit_plan_number_seq,
  public.kit_delivery_number_seq,
  public.kit_exchange_number_seq,
  public.kit_return_number_seq,
  public.kit_damage_loss_number_seq,
  public.custody_ledger_number_seq
TO authenticated, service_role;

-- RPC Execute Grants
REVOKE ALL ON FUNCTION public.get_batch_kit_plan_availability(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_unallocated_mission_issue_lines(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_draft_kit_delivery(UUID, DATE, UUID, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_kit_delivery(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_kit_delivery(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_kit_delivery(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_kit_delivery(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_draft_kit_exchange(UUID, DATE, UUID, TEXT, JSONB, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_kit_exchange(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_kit_exchange(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_kit_exchange(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_kit_exchange(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_draft_kit_return(UUID, DATE, UUID, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_kit_return(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_kit_return(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_kit_return(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_kit_return(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.close_trainee_custody(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_draft_damage_loss_report(DATE, TEXT, TEXT, UUID, UUID, TEXT, TEXT, JSONB, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_damage_loss_report(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_damage_loss_report(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_damage_loss_report(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_damage_loss_report(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpt_trainee_custody_summary(UUID, UUID, UUID, DATE, DATE, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpt_batch_planned_vs_actual(UUID, UUID, UUID, DATE, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpt_sizes_required_vs_available(UUID, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpt_kit_exchanges(UUID, UUID, UUID, DATE, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpt_kit_returns(UUID, UUID, UUID, DATE, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpt_kit_damage_loss(UUID, UUID, UUID, DATE, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_trainee_custody_history(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_kit_delivery(UUID, DATE, UUID, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_kit_exchange(UUID, DATE, UUID, TEXT, JSONB, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_kit_return(UUID, DATE, UUID, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_damage_loss_report(UUID, DATE, TEXT, TEXT, UUID, UUID, TEXT, TEXT, JSONB, JSONB) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_batch_kit_plan_availability(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_unallocated_mission_issue_lines(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_draft_kit_delivery(UUID, DATE, UUID, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_kit_delivery(UUID, DATE, UUID, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_kit_delivery(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_kit_delivery(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_kit_delivery(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_kit_delivery(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_draft_kit_exchange(UUID, DATE, UUID, TEXT, JSONB, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_kit_exchange(UUID, DATE, UUID, TEXT, JSONB, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_kit_exchange(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_kit_exchange(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_kit_exchange(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_kit_exchange(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_draft_kit_return(UUID, DATE, UUID, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_kit_return(UUID, DATE, UUID, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_kit_return(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_kit_return(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_kit_return(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_kit_return(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.close_trainee_custody(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_draft_damage_loss_report(DATE, TEXT, TEXT, UUID, UUID, TEXT, TEXT, JSONB, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_damage_loss_report(UUID, DATE, TEXT, TEXT, UUID, UUID, TEXT, TEXT, JSONB, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_damage_loss_report(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_damage_loss_report(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_damage_loss_report(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_damage_loss_report(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpt_trainee_custody_summary(UUID, UUID, UUID, DATE, DATE, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpt_batch_planned_vs_actual(UUID, UUID, UUID, DATE, DATE) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpt_sizes_required_vs_available(UUID, UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpt_kit_exchanges(UUID, UUID, UUID, DATE, DATE) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpt_kit_returns(UUID, UUID, UUID, DATE, DATE) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpt_kit_damage_loss(UUID, UUID, UUID, DATE, DATE) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_trainee_custody_history(UUID) TO authenticated, service_role;

COMMIT;
