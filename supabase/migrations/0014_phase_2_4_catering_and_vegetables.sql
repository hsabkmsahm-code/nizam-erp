-- ============================================================================
-- Nizam ERP - Migration 0014: Phase 2.4 Food Supply (Catering) & Vegetables/Fruits
-- Scope:
--   Section 1 (Catering / التموين الغذائي):
--     - Catering & Produce Item Configurations + Unit Conversions (to base_unit_id)
--     - Daily & Weekly Meal/Ration Plans + Trainee Needs Calculator
--     - Supply Requests (strictly separated from Approval & Stock Issues)
--     - Kitchen Consumption Logs linked to Posted Stock Issues (Surplus/Deficit, no double-deduction)
--   Section 2 (Vegetables & Fruits / الخضار والفواكه):
--     - Daily Inbound Receiving & Quality Sorting (Accepted vs Rejected)
--       -> Generates Stock Receipt strictly for Accepted Quantity ONLY
--     - Kitchen Distribution linked to Posted Stock Issues (no double-deduction)
--     - Spoilage & Wastage Reports (warehouse_stock adjustment_out vs kitchen_distribution)
--   Section 3: Reporting RPCs (with Accountant/Admin cost gating), RLS & Grants
-- Prerequisite: Runs strictly after 0001..0005, 0008, 0010, 0012 (reuses existing inventory & training tables).
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. Register Phase 2.4 Permissions & Map to Existing 3 Roles
-- ============================================================================
INSERT INTO public.permissions (code, module, name_ar, description_ar)
VALUES
  ('catering.view',                  'catering',   'عرض قسم التموين الغذائي',            'الاطلاع على الأصناف الغذائية والمقررات والاحتياجات.'),
  ('catering.catalog.manage',        'catering',   'إدارة الأصناف الغذائية والتحويلات',  'تصنيف الأصناف الغذائية وإعداد معاملات تحويل وحدات القياس.'),
  ('catering.plans.manage',          'catering',   'إدارة المقررات الغذائية والاحتياجات','إعداد المقررات اليومية والأسبوعية واحتساب احتياجات المتدربين.'),
  ('catering.requests.view',         'catering',   'عرض طلبات التموين الغذائي',          'الاطلاع على طلبات التموين وحالة اعتمادها وربطها بالصرف.'),
  ('catering.requests.create',       'catering',   'إنشاء وتعديل طلبات التموين',         'إعداد مسودات طلبات التموين الغذائي وتعديلها قبل الاعتماد.'),
  ('catering.requests.submit',       'catering',   'إرسال طلبات التموين للاعتماد',       'رفع طلبات التموين للمراجعة والاعتماد الإداري.'),
  ('catering.requests.approve',      'catering',   'اعتماد ورفض طلبات التموين',          'مراجعة طلبات التموين الغذائي واعتمادها أو رفضها.'),
  ('catering.consumption.view',      'catering',   'عرض الاستهلاك الفعلي للمطبخ',        'متابعة الكميات المصروفة والمستهلكة والمتبقية والعجز والفائض.'),
  ('catering.consumption.create',    'catering',   'تسجيل الاستهلاك الفعلي والمتبقي',    'تسجيل محاضر الاستهلاك الفعلي للمطبخ ربطاً بسندات الصرف.'),
  ('catering.consumption.submit',    'catering',   'إرسال محاضر الاستهلاك للاعتماد',     'إرسال محاضر الاستهلاك للمراجعة والاعتماد.'),
  ('catering.consumption.approve',   'catering',   'اعتماد ورفض محاضر الاستهلاك',        'مراجعة واعتماد أو رفض محاضر الاستهلاك الفعلي.'),
  ('catering.consumption.post',      'catering',   'ترحيل وإقفال محاضر الاستهلاك',      'إقفال واعتماد محاضر الاستهلاك الفعلي نهائياً.'),
  ('catering.reports.view',          'catering',   'عرض تقارير التموين الغذائي',         'الاطلاع على تقارير الكميات والاستهلاك والعجز والفائض والتكاليف.'),

  ('vegetables.view',                'vegetables', 'عرض قسم الخضار والفواكه',            'الاطلاع على أصناف الخضار والفواكه والأرصدة.'),
  ('vegetables.catalog.manage',      'vegetables', 'إدارة أصناف الخضار وتحويلاتها',      'تهيئة أصناف الخضار والفواكه ووحدات الوزن والتحويل.'),
  ('vegetables.intakes.view',        'vegetables', 'عرض الاستلام اليومي والفرز',         'الاطلاع على محاضر الاستلام اليومي للخضار ونتائج الفرز.'),
  ('vegetables.intakes.create',      'vegetables', 'تسجيل الاستلام اليومي والفرز',       'تسجيل الأوزان الواردة ونتائج الفرز (المقبول والمرفوض).'),
  ('vegetables.intakes.submit',      'vegetables', 'إرسال محاضر الاستلام والفرز',        'رفع محاضر الاستلام والفرز للاعتماد.'),
  ('vegetables.intakes.approve',     'vegetables', 'اعتماد ورفض الاستلام والفرز',        'اعتماد أو رفض محاضر استلام وفرز الخضار والفواكه.'),
  ('vegetables.intakes.post',        'vegetables', 'ترحيل المقبول للمخزون',              'ترحيل الكميات المقبولة فقط إلى سند استلام مخزني معتمد.'),
  ('vegetables.distributions.view',  'vegetables', 'عرض توزيع الخضار للمطبخ',           'الاطلاع على سجلات توزيع الخضار والفواكه للمطبخ.'),
  ('vegetables.distributions.create','vegetables', 'تسجيل توزيع الخضار للمطبخ',         'تسجيل محاضر توزيع الخضار للمطبخ من سندات الصرف المرحلة.'),
  ('vegetables.distributions.submit','vegetables', 'إرسال التوزيع للمطبخ للاعتماد',      'إرسال محاضر توزيع الخضار للمراجعة والاعتماد.'),
  ('vegetables.distributions.approve','vegetables','اعتماد ورفض توزيع الخضار للمطبخ',    'اعتماد أو رفض محاضر توزيع الخضار للمطبخ.'),
  ('vegetables.distributions.post',  'vegetables', 'ترحيل توزيع الخضار للمطبخ',         'ترحيل التوزيع وتوثيق المخصوم من سند الصرف دون خصم مزدوج.'),
  ('vegetables.spoilage.view',       'vegetables', 'عرض محاضر التالف والهالك',           'الاطلاع على محاضر التالف والهالك وأسبابه.'),
  ('vegetables.spoilage.create',     'vegetables', 'تسجيل محاضر التالف والهالك',         'تسجيل بلاغات التلف والهالك في المستودع أو المطبخ.'),
  ('vegetables.spoilage.submit',     'vegetables', 'إرسال التالف والهالك للاعتماد',      'إرسال محاضر التالف والهالك للاعتماد.'),
  ('vegetables.spoilage.approve',    'vegetables', 'اعتماد ورفض التالف والهالك',         'اعتماد أو رفض محاضر التالف والهالك.'),
  ('vegetables.spoilage.post',       'vegetables', 'ترحيل محاضر التالف والهالك',         'تنفيذ التسوية المخزنية للتالف بالمستودع أو توثيق هالك المطبخ.'),
  ('vegetables.reports.view',        'vegetables', 'عرض تقارير الخضار والفواكه',         'الاطلاع على تقارير الوارد والفرز والتوزيع والهالك والاستهلاك.')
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
  (r.code = 'admin' AND (p.code LIKE 'catering.%' OR p.code LIKE 'vegetables.%'))
  OR (r.code = 'warehouse_manager' AND p.code IN (
    'catering.view',
    'catering.catalog.manage',
    'catering.plans.manage',
    'catering.requests.view',
    'catering.requests.create',
    'catering.requests.submit',
    'catering.consumption.view',
    'catering.consumption.create',
    'catering.consumption.submit',
    'catering.reports.view',
    'vegetables.view',
    'vegetables.catalog.manage',
    'vegetables.intakes.view',
    'vegetables.intakes.create',
    'vegetables.intakes.submit',
    'vegetables.distributions.view',
    'vegetables.distributions.create',
    'vegetables.distributions.submit',
    'vegetables.spoilage.view',
    'vegetables.spoilage.create',
    'vegetables.spoilage.submit',
    'vegetables.reports.view'
  ))
  OR (r.code = 'accountant' AND p.code IN (
    'catering.view',
    'catering.requests.view',
    'catering.consumption.view',
    'catering.reports.view',
    'vegetables.view',
    'vegetables.intakes.view',
    'vegetables.distributions.view',
    'vegetables.spoilage.view',
    'vegetables.reports.view'
  ))
)
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Seed practical food & produce measurement units (idempotent; preserves existing units)
INSERT INTO public.measure_units (code, name_ar, symbol, allow_fractional)
VALUES
  ('GRAM',   'غرام',       'جم',   true),
  ('TON',    'طن',         'طن',   true),
  ('ML',     'ملليلتر',    'مل',   true),
  ('BAG',    'كيس',        'كيس',  false),
  ('BUNCH',  'ربطة',       'ربطة', false),
  ('CRATE',  'سلة خضار',   'سلة',  false)
ON CONFLICT (code) DO NOTHING;

-- ============================================================================
-- 2. Shared Catalog Extension & Unit Conversions
-- ============================================================================
-- 2.1 Food & Produce Item Configuration (extends public.items)
CREATE TABLE IF NOT EXISTS public.catering_item_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL UNIQUE REFERENCES public.items(id) ON DELETE RESTRICT,
  department_scope TEXT NOT NULL CHECK (department_scope IN ('catering', 'vegetables')),
  food_group TEXT NOT NULL CHECK (
    food_group IN ('dry_goods', 'proteins', 'dairy', 'oils_fats', 'beverages', 'spices', 'bakery', 'vegetables', 'fruits', 'other')
  ),
  storage_type TEXT NOT NULL DEFAULT 'dry' CHECK (storage_type IN ('dry', 'chilled', 'frozen', 'fresh')),
  shelf_life_days INT CHECK (shelf_life_days IS NULL OR shelf_life_days > 0),
  default_ration_unit_id UUID REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2.2 Item Unit Conversions (converts ration/order/intake units to items.base_unit_id)
CREATE TABLE IF NOT EXISTS public.item_unit_conversions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  from_unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  to_base_factor NUMERIC(18, 6) NOT NULL CHECK (to_base_factor > 0),
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (item_id, from_unit_id)
);

-- Helper: Convert any configured unit quantity into items.base_unit_id quantity
CREATE OR REPLACE FUNCTION public.convert_item_quantity_to_base(
  p_item_id UUID,
  p_unit_id UUID,
  p_quantity NUMERIC
)
RETURNS NUMERIC(18, 4)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_base_unit_id UUID;
  v_item_name TEXT;
  v_factor NUMERIC(18, 6);
  v_unit_name TEXT;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'الكمية المطلوب تحويلها يجب أن تكون أكبر من صفر.';
  END IF;

  SELECT i.base_unit_id, i.name_ar INTO v_base_unit_id, v_item_name
  FROM public.items i WHERE i.id = p_item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'الصنف غير موجود.';
  END IF;

  IF p_unit_id = v_base_unit_id THEN
    RETURN ROUND(p_quantity, 4);
  END IF;

  SELECT c.to_base_factor INTO v_factor
  FROM public.item_unit_conversions c
  WHERE c.item_id = p_item_id
    AND c.from_unit_id = p_unit_id
    AND c.is_active = true;

  IF NOT FOUND THEN
    SELECT name_ar INTO v_unit_name FROM public.measure_units WHERE id = p_unit_id;
    RAISE EXCEPTION 'لا يوجد معامل تحويل مفعل للصنف (%) من الوحدة (%) إلى وحدته الأساسية.',
      v_item_name, COALESCE(v_unit_name, p_unit_id::text);
  END IF;

  RETURN ROUND(p_quantity * v_factor, 4);
END;
$$;

-- Trigger to validate item_unit_conversions (prevent identity 1:1 overriding base_unit_id with bad factor)
CREATE OR REPLACE FUNCTION public.validate_item_unit_conversion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_base_unit_id UUID;
BEGIN
  SELECT base_unit_id INTO v_base_unit_id FROM public.items WHERE id = NEW.item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'الصنف المحدد غير موجود.';
  END IF;
  IF NEW.from_unit_id = v_base_unit_id THEN
    RAISE EXCEPTION 'لا يلزم إضافة معامل تحويل للوحدة الأساسية نفسها.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.measure_units WHERE id = NEW.from_unit_id AND is_active = true) THEN
    RAISE EXCEPTION 'وحدة القياس المختارة غير موجودة أو موقوفة.';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_item_unit_conversion ON public.item_unit_conversions;
CREATE TRIGGER trg_validate_item_unit_conversion
  BEFORE INSERT OR UPDATE ON public.item_unit_conversions
  FOR EACH ROW EXECUTE FUNCTION public.validate_item_unit_conversion();

-- ============================================================================
-- 3. Section 1 Tables: Catering Meal Plans, Supply Requests & Consumption
-- ============================================================================
CREATE SEQUENCE IF NOT EXISTS public.catering_plan_number_seq START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.catering_request_number_seq START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.catering_consumption_number_seq START 1 INCREMENT 1;

-- 3.1 Daily & Weekly Meal/Ration Plans
CREATE TABLE IF NOT EXISTS public.catering_meal_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_number TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  plan_scope TEXT NOT NULL CHECK (plan_scope IN ('daily', 'weekly')),
  course_id UUID REFERENCES public.training_courses(id) ON DELETE SET NULL,
  batch_id UUID REFERENCES public.training_batches(id) ON DELETE SET NULL,
  warehouse_id UUID REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  effective_from DATE NOT NULL,
  effective_to DATE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  notes TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE TABLE IF NOT EXISTS public.catering_meal_plan_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id UUID NOT NULL REFERENCES public.catering_meal_plans(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  day_of_week SMALLINT CHECK (day_of_week IS NULL OR day_of_week BETWEEN 1 AND 7), -- 1=السبت .. 7=الجمعة, NULL=يومياً
  meal_type TEXT NOT NULL CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack', 'all_day')),
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  quantity_per_trainee NUMERIC(18, 4) NOT NULL CHECK (quantity_per_trainee > 0),
  base_quantity_per_trainee NUMERIC(18, 4) NOT NULL CHECK (base_quantity_per_trainee > 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (plan_id, line_no)
);

-- 3.2 Catering Supply Requests (Strictly separated from approval & stock deduction)
CREATE TABLE IF NOT EXISTS public.catering_supply_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_number TEXT UNIQUE NOT NULL,
  request_date DATE NOT NULL,
  period_from DATE NOT NULL,
  period_to DATE NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  meal_plan_id UUID REFERENCES public.catering_meal_plans(id) ON DELETE SET NULL,
  course_id UUID REFERENCES public.training_courses(id) ON DELETE SET NULL,
  batch_id UUID REFERENCES public.training_batches(id) ON DELETE SET NULL,
  trainees_count INT NOT NULL CHECK (trainees_count > 0),
  beneficiary_name TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'rejected')),
  total_requested_base_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_requested_base_quantity >= 0),
  linked_stock_issue_id UUID REFERENCES public.stock_issues(id) ON DELETE SET NULL,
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (period_to >= period_from)
);

CREATE TABLE IF NOT EXISTS public.catering_supply_request_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES public.catering_supply_requests(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  requested_quantity NUMERIC(18, 4) NOT NULL CHECK (requested_quantity > 0),
  requested_base_quantity NUMERIC(18, 4) NOT NULL CHECK (requested_base_quantity > 0),
  planned_base_quantity NUMERIC(18, 4) CHECK (planned_base_quantity IS NULL OR planned_base_quantity >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (request_id, line_no)
);

-- 3.3 Catering Actual Consumption & Remaining Logs (Linked to Posted Stock Issues; zero double-deduction)
CREATE TABLE IF NOT EXISTS public.catering_consumption_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consumption_number TEXT UNIQUE NOT NULL,
  consumption_date DATE NOT NULL,
  meal_type TEXT NOT NULL DEFAULT 'all_day' CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack', 'all_day')),
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  stock_issue_id UUID NOT NULL REFERENCES public.stock_issues(id) ON DELETE RESTRICT,
  supply_request_id UUID REFERENCES public.catering_supply_requests(id) ON DELETE SET NULL,
  meal_plan_id UUID REFERENCES public.catering_meal_plans(id) ON DELETE SET NULL,
  course_id UUID REFERENCES public.training_courses(id) ON DELETE SET NULL,
  batch_id UUID REFERENCES public.training_batches(id) ON DELETE SET NULL,
  trainees_fed_count INT NOT NULL CHECK (trainees_fed_count > 0),
  kitchen_supervisor_name TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'posted', 'rejected')),
  total_consumed_base_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_consumed_base_quantity >= 0),
  total_remaining_base_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_remaining_base_quantity >= 0),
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
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.catering_consumption_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consumption_id UUID NOT NULL REFERENCES public.catering_consumption_logs(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  stock_issue_line_id UUID NOT NULL REFERENCES public.stock_issue_lines(id) ON DELETE RESTRICT,
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  issued_base_quantity NUMERIC(18, 4) NOT NULL CHECK (issued_base_quantity > 0),
  planned_base_quantity NUMERIC(18, 4) CHECK (planned_base_quantity IS NULL OR planned_base_quantity >= 0),
  actual_consumed_quantity NUMERIC(18, 4) NOT NULL CHECK (actual_consumed_quantity >= 0),
  actual_consumed_base_quantity NUMERIC(18, 4) NOT NULL CHECK (actual_consumed_base_quantity >= 0),
  remaining_base_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (remaining_base_quantity >= 0),
  wastage_base_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (wastage_base_quantity >= 0),
  plan_variance_base_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0, -- planned - actual (>0 surplus/saving, <0 deficit/overuse)
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (consumption_id, line_no),
  CHECK (actual_consumed_base_quantity + remaining_base_quantity + wastage_base_quantity <= issued_base_quantity)
);

-- ============================================================================
-- 4. Section 2 Tables: Vegetables & Fruits (Intakes, Sorting, Distributions, Spoilage)
-- ============================================================================
CREATE SEQUENCE IF NOT EXISTS public.produce_intake_number_seq START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.produce_dist_number_seq START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.produce_spoilage_number_seq START 1 INCREMENT 1;

-- 4.1 Daily Inbound Produce Receiving & Sorting Inspection
-- Accepted quantity ONLY enters warehouse_stock via linked stock_receipt upon POST.
CREATE TABLE IF NOT EXISTS public.produce_daily_intakes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intake_number TEXT UNIQUE NOT NULL,
  intake_date DATE NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  supplier_name TEXT NOT NULL,
  source_reference TEXT,
  inspector_name TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'posted', 'rejected')),
  total_received_base_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_received_base_quantity >= 0),
  total_accepted_base_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_accepted_base_quantity >= 0),
  total_rejected_base_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_rejected_base_quantity >= 0),
  total_accepted_cost NUMERIC(18, 4) CHECK (total_accepted_cost IS NULL OR total_accepted_cost >= 0),
  linked_stock_receipt_id UUID REFERENCES public.stock_receipts(id) ON DELETE RESTRICT,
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
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.produce_daily_intake_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intake_id UUID NOT NULL REFERENCES public.produce_daily_intakes(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  quality_grade TEXT NOT NULL DEFAULT 'good' CHECK (quality_grade IN ('excellent', 'good', 'fair', 'poor')),
  received_quantity NUMERIC(18, 4) NOT NULL CHECK (received_quantity > 0),
  accepted_quantity NUMERIC(18, 4) NOT NULL CHECK (accepted_quantity >= 0),
  rejected_quantity NUMERIC(18, 4) NOT NULL CHECK (rejected_quantity >= 0),
  received_base_quantity NUMERIC(18, 4) NOT NULL CHECK (received_base_quantity > 0),
  accepted_base_quantity NUMERIC(18, 4) NOT NULL CHECK (accepted_base_quantity >= 0),
  rejected_base_quantity NUMERIC(18, 4) NOT NULL CHECK (rejected_base_quantity >= 0),
  unit_cost NUMERIC(18, 4) CHECK (unit_cost IS NULL OR unit_cost >= 0), -- cost per base unit
  accepted_line_total NUMERIC(18, 4) CHECK (accepted_line_total IS NULL OR accepted_line_total >= 0),
  rejection_reason TEXT,
  sorting_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (intake_id, line_no),
  CHECK (accepted_quantity + rejected_quantity = received_quantity),
  CHECK (accepted_base_quantity + rejected_base_quantity = received_base_quantity),
  CHECK (rejected_quantity = 0 OR COALESCE(TRIM(rejection_reason), '') <> ''),
  CHECK ((unit_cost IS NULL AND accepted_line_total IS NULL) OR (unit_cost IS NOT NULL AND accepted_line_total IS NOT NULL))
);

-- 4.2 Vegetables & Fruits Kitchen Distribution (Linked to Posted Stock Issues; zero double-deduction)
CREATE TABLE IF NOT EXISTS public.produce_kitchen_distributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  distribution_number TEXT UNIQUE NOT NULL,
  distribution_date DATE NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  stock_issue_id UUID NOT NULL REFERENCES public.stock_issues(id) ON DELETE RESTRICT,
  target_kitchen_section TEXT NOT NULL,
  meal_type TEXT NOT NULL DEFAULT 'all_day' CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack', 'all_day')),
  recipient_name TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'posted', 'rejected')),
  total_distributed_base_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_distributed_base_quantity >= 0),
  total_consumed_base_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_consumed_base_quantity >= 0),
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
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.produce_kitchen_distribution_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  distribution_id UUID NOT NULL REFERENCES public.produce_kitchen_distributions(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  stock_issue_line_id UUID NOT NULL REFERENCES public.stock_issue_lines(id) ON DELETE RESTRICT,
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  distributed_quantity NUMERIC(18, 4) NOT NULL CHECK (distributed_quantity > 0),
  distributed_base_quantity NUMERIC(18, 4) NOT NULL CHECK (distributed_base_quantity > 0),
  consumed_base_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (consumed_base_quantity >= 0),
  remaining_base_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (remaining_base_quantity >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (distribution_id, line_no),
  CHECK (consumed_base_quantity <= distributed_base_quantity),
  CHECK (consumed_base_quantity + remaining_base_quantity <= distributed_base_quantity)
);

-- 4.3 Produce Spoilage & Wastage Reports
-- Scope 'warehouse_stock': atomically deducts warehouse_stock via adjustment_out upon POST.
-- Scope 'kitchen_distribution': logs wastage on distributed kitchen produce WITHOUT deducting warehouse_stock again.
CREATE TABLE IF NOT EXISTS public.produce_spoilage_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  spoilage_number TEXT UNIQUE NOT NULL,
  spoilage_date DATE NOT NULL,
  spoilage_scope TEXT NOT NULL CHECK (spoilage_scope IN ('warehouse_stock', 'kitchen_distribution')),
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  distribution_id UUID REFERENCES public.produce_kitchen_distributions(id) ON DELETE RESTRICT,
  spoilage_cause TEXT NOT NULL CHECK (
    spoilage_cause IN ('storage_spoilage', 'expiry', 'sorting_handling', 'preparation_waste', 'pest_or_humidity', 'other')
  ),
  cause_details TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'posted', 'rejected')),
  total_spoilage_base_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_spoilage_base_quantity >= 0),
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
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.produce_spoilage_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  spoilage_id UUID NOT NULL REFERENCES public.produce_spoilage_reports(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  distribution_line_id UUID REFERENCES public.produce_kitchen_distribution_lines(id) ON DELETE RESTRICT,
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
  base_quantity NUMERIC(18, 4) NOT NULL CHECK (base_quantity > 0),
  stock_movement_id UUID REFERENCES public.stock_movements(id) ON DELETE RESTRICT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (spoilage_id, line_no)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_catering_item_configs_scope ON public.catering_item_configs(department_scope, is_active);
CREATE INDEX IF NOT EXISTS idx_item_unit_conversions_item ON public.item_unit_conversions(item_id, is_active);
CREATE INDEX IF NOT EXISTS idx_catering_meal_plans_scope ON public.catering_meal_plans(plan_scope, status);
CREATE INDEX IF NOT EXISTS idx_catering_requests_status_date ON public.catering_supply_requests(status, request_date DESC);
CREATE INDEX IF NOT EXISTS idx_catering_consumption_status_date ON public.catering_consumption_logs(status, consumption_date DESC);
CREATE INDEX IF NOT EXISTS idx_catering_consumption_issue ON public.catering_consumption_logs(stock_issue_id);
CREATE INDEX IF NOT EXISTS idx_produce_intakes_status_date ON public.produce_daily_intakes(status, intake_date DESC);
CREATE INDEX IF NOT EXISTS idx_produce_dist_status_date ON public.produce_kitchen_distributions(status, distribution_date DESC);
CREATE INDEX IF NOT EXISTS idx_produce_dist_issue ON public.produce_kitchen_distributions(stock_issue_id);
CREATE INDEX IF NOT EXISTS idx_produce_spoilage_status_date ON public.produce_spoilage_reports(status, spoilage_date DESC);

-- ============================================================================
-- 5. Triggers: Auto-Numbering, Totals Sync & Workflow Immutability Guards
-- ============================================================================
CREATE OR REPLACE FUNCTION public.assign_catering_plan_number()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' AND COALESCE(TRIM(NEW.plan_number), '') = '' THEN
    NEW.plan_number := 'MP-' || to_char(CURRENT_DATE, 'YYYY') || '-' || lpad(nextval('public.catering_plan_number_seq')::text, 5, '0');
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_catering_plan_number ON public.catering_meal_plans;
CREATE TRIGGER trg_assign_catering_plan_number
  BEFORE INSERT OR UPDATE ON public.catering_meal_plans
  FOR EACH ROW EXECUTE FUNCTION public.assign_catering_plan_number();

-- Generic Phase 2.4 workflow document protector
CREATE OR REPLACE FUNCTION public.protect_phase_2_4_doc()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wf TEXT;
  v_sync TEXT;
  v_prefix TEXT;
  v_seq TEXT;
  v_date DATE;
  v_expected_spoilage_total NUMERIC(18, 4);
BEGIN
  v_wf := current_setting('nizam.catering_workflow', true);
  v_sync := current_setting('nizam.catering_totals_sync', true);

  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('pending_approval', 'approved', 'posted') THEN
      RAISE EXCEPTION 'لا يمكن حذف مستند مرسل للاعتماد أو معتمد أو مرحّل.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF TG_TABLE_NAME = 'catering_supply_requests' THEN
      v_prefix := 'CSR'; v_seq := 'public.catering_request_number_seq'; v_date := NEW.request_date;
      IF COALESCE(TRIM(NEW.request_number), '') = '' THEN
        NEW.request_number := v_prefix || '-' || to_char(v_date, 'YYYY') || '-' || lpad(nextval(v_seq)::text, 5, '0');
      END IF;
    ELSIF TG_TABLE_NAME = 'catering_consumption_logs' THEN
      v_prefix := 'CCL'; v_seq := 'public.catering_consumption_number_seq'; v_date := NEW.consumption_date;
      IF COALESCE(TRIM(NEW.consumption_number), '') = '' THEN
        NEW.consumption_number := v_prefix || '-' || to_char(v_date, 'YYYY') || '-' || lpad(nextval(v_seq)::text, 5, '0');
      END IF;
    ELSIF TG_TABLE_NAME = 'produce_daily_intakes' THEN
      v_prefix := 'PRV'; v_seq := 'public.produce_intake_number_seq'; v_date := NEW.intake_date;
      IF COALESCE(TRIM(NEW.intake_number), '') = '' THEN
        NEW.intake_number := v_prefix || '-' || to_char(v_date, 'YYYY') || '-' || lpad(nextval(v_seq)::text, 5, '0');
      END IF;
    ELSIF TG_TABLE_NAME = 'produce_kitchen_distributions' THEN
      v_prefix := 'PKD'; v_seq := 'public.produce_dist_number_seq'; v_date := NEW.distribution_date;
      IF COALESCE(TRIM(NEW.distribution_number), '') = '' THEN
        NEW.distribution_number := v_prefix || '-' || to_char(v_date, 'YYYY') || '-' || lpad(nextval(v_seq)::text, 5, '0');
      END IF;
    ELSIF TG_TABLE_NAME = 'produce_spoilage_reports' THEN
      v_prefix := 'PSP'; v_seq := 'public.produce_spoilage_number_seq'; v_date := NEW.spoilage_date;
      IF COALESCE(TRIM(NEW.spoilage_number), '') = '' THEN
        NEW.spoilage_number := v_prefix || '-' || to_char(v_date, 'YYYY') || '-' || lpad(nextval(v_seq)::text, 5, '0');
      END IF;
    END IF;

    IF v_wf IS DISTINCT FROM 'create_authorized' THEN
      RAISE EXCEPTION 'يتم إنشاء هذا المستند حصرياً عبر الإجراءات النظامية المعتمدة.';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- UPDATE protection
  -- Note: Allow strictly linking stock_issue_id on an approved catering_supply_request when workflow_authorized
  IF TG_TABLE_NAME = 'catering_supply_requests' THEN
    IF OLD.status = 'approved' AND v_wf IS DISTINCT FROM 'workflow_authorized' THEN
      RAISE EXCEPTION 'لا يمكن تعديل طلب تموين معتمد إلا عبر إجراءات ربط الصرف المخزني المعتمدة.';
    END IF;
    IF v_sync = '1' THEN
      IF OLD.status NOT IN ('draft', 'rejected') THEN
        RAISE EXCEPTION 'لا يمكن تعديل مجاميع طلب تموين غير مسودة.';
      END IF;
      NEW.updated_at := now();
      RETURN NEW;
    END IF;
    IF OLD.status IN ('pending_approval', 'approved') AND v_wf IS DISTINCT FROM 'workflow_authorized' THEN
      RAISE EXCEPTION 'لا يمكن تعديل طلب التموين في حالته الحالية مباشرة.';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND v_wf NOT IN ('workflow_authorized', 'update_authorized') THEN
      RAISE EXCEPTION 'لا يمكن تغيير حالة الطلب خارج دورة الاعتماد.';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF OLD.status = 'posted' THEN
    RAISE EXCEPTION 'المستندات المرحلة محمية بالكامل ولا يمكن تعديلها أو حذفها.';
  END IF;

  IF v_sync = '1' THEN
    IF TG_TABLE_NAME = 'produce_spoilage_reports' AND OLD.status = 'approved' THEN
      IF NEW.updated_at IS DISTINCT FROM OLD.updated_at
         OR (to_jsonb(NEW) - 'total_spoilage_base_quantity') IS DISTINCT FROM (to_jsonb(OLD) - 'total_spoilage_base_quantity') THEN
        RAISE EXCEPTION 'لا يمكن تعديل أي حقل آخر في محضر التالف والهالك أثناء مزامنة المجموع.';
      END IF;

      SELECT COALESCE(SUM(psl.base_quantity), 0)::NUMERIC(18, 4)
      INTO v_expected_spoilage_total
      FROM public.produce_spoilage_lines psl
      WHERE psl.spoilage_id = OLD.id;

      IF NEW.total_spoilage_base_quantity IS DISTINCT FROM v_expected_spoilage_total THEN
        RAISE EXCEPTION 'إجمالي التالف والهالك (%) لا يطابق مجموع بنود المحضر (%).',
          NEW.total_spoilage_base_quantity, v_expected_spoilage_total;
      END IF;

      RETURN NEW;
    END IF;

    IF OLD.status NOT IN ('draft', 'rejected') THEN
      RAISE EXCEPTION 'لا يمكن تعديل مجاميع مستند غير مسودة.';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF OLD.status IN ('pending_approval', 'approved') AND v_wf IS DISTINCT FROM 'workflow_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تعديل مستند قيد الاعتماد أو معتمد بشكل مباشر؛ استخدم إجراءات الاعتماد والترحيل المعتمدة.';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status AND v_wf NOT IN ('workflow_authorized', 'update_authorized') THEN
    RAISE EXCEPTION 'لا يمكن تغيير حالة المستند خارج دورة العمل المعتمدة.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_catering_supply_requests ON public.catering_supply_requests;
CREATE TRIGGER trg_protect_catering_supply_requests
  BEFORE INSERT OR UPDATE OR DELETE ON public.catering_supply_requests
  FOR EACH ROW EXECUTE FUNCTION public.protect_phase_2_4_doc();

DROP TRIGGER IF EXISTS trg_protect_catering_consumption_logs ON public.catering_consumption_logs;
CREATE TRIGGER trg_protect_catering_consumption_logs
  BEFORE INSERT OR UPDATE OR DELETE ON public.catering_consumption_logs
  FOR EACH ROW EXECUTE FUNCTION public.protect_phase_2_4_doc();

DROP TRIGGER IF EXISTS trg_protect_produce_daily_intakes ON public.produce_daily_intakes;
CREATE TRIGGER trg_protect_produce_daily_intakes
  BEFORE INSERT OR UPDATE OR DELETE ON public.produce_daily_intakes
  FOR EACH ROW EXECUTE FUNCTION public.protect_phase_2_4_doc();

DROP TRIGGER IF EXISTS trg_protect_produce_kitchen_distributions ON public.produce_kitchen_distributions;
CREATE TRIGGER trg_protect_produce_kitchen_distributions
  BEFORE INSERT OR UPDATE OR DELETE ON public.produce_kitchen_distributions
  FOR EACH ROW EXECUTE FUNCTION public.protect_phase_2_4_doc();

DROP TRIGGER IF EXISTS trg_protect_produce_spoilage_reports ON public.produce_spoilage_reports;
CREATE TRIGGER trg_protect_produce_spoilage_reports
  BEFORE INSERT OR UPDATE OR DELETE ON public.produce_spoilage_reports
  FOR EACH ROW EXECUTE FUNCTION public.protect_phase_2_4_doc();

-- Totals synchronization triggers
CREATE OR REPLACE FUNCTION public.sync_catering_supply_request_totals()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_tot NUMERIC(18, 4);
BEGIN
  v_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.request_id ELSE NEW.request_id END;
  IF NOT EXISTS (SELECT 1 FROM public.catering_supply_requests WHERE id = v_id) THEN RETURN NULL; END IF;
  SELECT COALESCE(SUM(requested_base_quantity), 0) INTO v_tot
  FROM public.catering_supply_request_lines WHERE request_id = v_id;
  PERFORM set_config('nizam.catering_totals_sync', '1', true);
  UPDATE public.catering_supply_requests SET total_requested_base_quantity = v_tot WHERE id = v_id;
  PERFORM set_config('nizam.catering_totals_sync', '', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_catering_supply_request_totals ON public.catering_supply_request_lines;
CREATE TRIGGER trg_sync_catering_supply_request_totals
  AFTER INSERT OR UPDATE OR DELETE ON public.catering_supply_request_lines
  FOR EACH ROW EXECUTE FUNCTION public.sync_catering_supply_request_totals();

CREATE OR REPLACE FUNCTION public.sync_catering_consumption_totals()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_c NUMERIC(18, 4); v_r NUMERIC(18, 4);
BEGIN
  v_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.consumption_id ELSE NEW.consumption_id END;
  IF NOT EXISTS (SELECT 1 FROM public.catering_consumption_logs WHERE id = v_id) THEN RETURN NULL; END IF;
  SELECT COALESCE(SUM(actual_consumed_base_quantity), 0), COALESCE(SUM(remaining_base_quantity), 0)
  INTO v_c, v_r FROM public.catering_consumption_lines WHERE consumption_id = v_id;
  PERFORM set_config('nizam.catering_totals_sync', '1', true);
  UPDATE public.catering_consumption_logs
  SET total_consumed_base_quantity = v_c, total_remaining_base_quantity = v_r
  WHERE id = v_id;
  PERFORM set_config('nizam.catering_totals_sync', '', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_catering_consumption_totals ON public.catering_consumption_lines;
CREATE TRIGGER trg_sync_catering_consumption_totals
  AFTER INSERT OR UPDATE OR DELETE ON public.catering_consumption_lines
  FOR EACH ROW EXECUTE FUNCTION public.sync_catering_consumption_totals();

CREATE OR REPLACE FUNCTION public.sync_produce_intake_totals()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_rec NUMERIC(18, 4); v_acc NUMERIC(18, 4); v_rej NUMERIC(18, 4); v_cost NUMERIC(18, 4);
BEGIN
  v_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.intake_id ELSE NEW.intake_id END;
  IF NOT EXISTS (SELECT 1 FROM public.produce_daily_intakes WHERE id = v_id) THEN RETURN NULL; END IF;
  SELECT
    COALESCE(SUM(received_base_quantity), 0),
    COALESCE(SUM(accepted_base_quantity), 0),
    COALESCE(SUM(rejected_base_quantity), 0),
    CASE WHEN COUNT(*) FILTER (WHERE accepted_line_total IS NOT NULL) > 0
         THEN COALESCE(SUM(accepted_line_total), 0)
         ELSE NULL END
  INTO v_rec, v_acc, v_rej, v_cost
  FROM public.produce_daily_intake_lines WHERE intake_id = v_id;
  PERFORM set_config('nizam.catering_totals_sync', '1', true);
  UPDATE public.produce_daily_intakes
  SET total_received_base_quantity = v_rec,
      total_accepted_base_quantity = v_acc,
      total_rejected_base_quantity = v_rej,
      total_accepted_cost = v_cost
  WHERE id = v_id;
  PERFORM set_config('nizam.catering_totals_sync', '', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_produce_intake_totals ON public.produce_daily_intake_lines;
CREATE TRIGGER trg_sync_produce_intake_totals
  AFTER INSERT OR UPDATE OR DELETE ON public.produce_daily_intake_lines
  FOR EACH ROW EXECUTE FUNCTION public.sync_produce_intake_totals();

CREATE OR REPLACE FUNCTION public.sync_produce_distribution_totals()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_d NUMERIC(18, 4); v_c NUMERIC(18, 4);
BEGIN
  v_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.distribution_id ELSE NEW.distribution_id END;
  IF NOT EXISTS (SELECT 1 FROM public.produce_kitchen_distributions WHERE id = v_id) THEN RETURN NULL; END IF;
  SELECT COALESCE(SUM(distributed_base_quantity), 0), COALESCE(SUM(consumed_base_quantity), 0)
  INTO v_d, v_c FROM public.produce_kitchen_distribution_lines WHERE distribution_id = v_id;
  PERFORM set_config('nizam.catering_totals_sync', '1', true);
  UPDATE public.produce_kitchen_distributions
  SET total_distributed_base_quantity = v_d, total_consumed_base_quantity = v_c
  WHERE id = v_id;
  PERFORM set_config('nizam.catering_totals_sync', '', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_produce_distribution_totals ON public.produce_kitchen_distribution_lines;
CREATE TRIGGER trg_sync_produce_distribution_totals
  AFTER INSERT OR UPDATE OR DELETE ON public.produce_kitchen_distribution_lines
  FOR EACH ROW EXECUTE FUNCTION public.sync_produce_distribution_totals();

CREATE OR REPLACE FUNCTION public.sync_produce_spoilage_totals()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_tot NUMERIC(18, 4);
BEGIN
  v_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.spoilage_id ELSE NEW.spoilage_id END;
  IF NOT EXISTS (SELECT 1 FROM public.produce_spoilage_reports WHERE id = v_id) THEN RETURN NULL; END IF;
  SELECT COALESCE(SUM(base_quantity), 0) INTO v_tot FROM public.produce_spoilage_lines WHERE spoilage_id = v_id;
  PERFORM set_config('nizam.catering_totals_sync', '1', true);
  UPDATE public.produce_spoilage_reports SET total_spoilage_base_quantity = v_tot WHERE id = v_id;
  PERFORM set_config('nizam.catering_totals_sync', '', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_produce_spoilage_totals ON public.produce_spoilage_lines;
CREATE TRIGGER trg_sync_produce_spoilage_totals
  AFTER INSERT OR UPDATE OR DELETE ON public.produce_spoilage_lines
  FOR EACH ROW EXECUTE FUNCTION public.sync_produce_spoilage_totals();

-- ============================================================================
-- 6. Section 1 RPCs: Catering Plans, Requirements, Supply Requests & Consumption
-- ============================================================================
-- 6.1 Save Catering Meal Plan (Daily / Weekly)
CREATE OR REPLACE FUNCTION public.save_catering_meal_plan(
  p_plan_id UUID,
  p_title TEXT,
  p_plan_scope TEXT,
  p_course_id UUID,
  p_batch_id UUID,
  p_warehouse_id UUID,
  p_effective_from DATE,
  p_effective_to DATE,
  p_status TEXT,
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
  v_plan_id UUID;
  v_plan_no TEXT;
  v_line JSONB;
  v_idx INT := 0;
  v_item_id UUID;
  v_unit_id UUID;
  v_qty NUMERIC(18, 4);
  v_base_qty NUMERIC(18, 4);
  v_dow SMALLINT;
  v_meal TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('catering.plans.manage') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إدارة المقررات الغذائية.';
  END IF;
  IF COALESCE(TRIM(p_title), '') = '' OR p_effective_from IS NULL THEN
    RAISE EXCEPTION 'عنوان المقرر وتاريخ السريان حقول مطلوبة.';
  END IF;
  IF p_plan_scope NOT IN ('daily', 'weekly') THEN
    RAISE EXCEPTION 'نطاق المقرر يجب أن يكون يومياً أو أسبوعياً.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب إضافة صنف واحد على الأقل إلى المقرر الغذائي.';
  END IF;

  IF p_plan_id IS NULL THEN
    INSERT INTO public.catering_meal_plans (
      plan_number, title, plan_scope, course_id, batch_id, warehouse_id,
      effective_from, effective_to, status, notes, created_by, created_by_name
    )
    VALUES (
      '', TRIM(p_title), p_plan_scope, p_course_id, p_batch_id, p_warehouse_id,
      p_effective_from, p_effective_to, COALESCE(NULLIF(TRIM(p_status), ''), 'active'),
      NULLIF(TRIM(COALESCE(p_notes, '')), ''), v_actor.actor_id, v_actor.actor_name
    )
    RETURNING id, plan_number INTO v_plan_id, v_plan_no;
  ELSE
    UPDATE public.catering_meal_plans
    SET title = TRIM(p_title),
        plan_scope = p_plan_scope,
        course_id = p_course_id,
        batch_id = p_batch_id,
        warehouse_id = p_warehouse_id,
        effective_from = p_effective_from,
        effective_to = p_effective_to,
        status = COALESCE(NULLIF(TRIM(p_status), ''), status),
        notes = NULLIF(TRIM(COALESCE(p_notes, '')), '')
    WHERE id = p_plan_id
    RETURNING id, plan_number INTO v_plan_id, v_plan_no;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'المقرر الغذائي غير موجود.';
    END IF;
    DELETE FROM public.catering_meal_plan_lines WHERE plan_id = p_plan_id;
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    v_item_id := (v_line->>'item_id')::UUID;
    v_unit_id := (v_line->>'unit_id')::UUID;
    v_qty := (v_line->>'quantity_per_trainee')::NUMERIC(18, 4);
    v_dow := CASE WHEN NULLIF(TRIM(COALESCE(v_line->>'day_of_week', '')), '') IS NULL THEN NULL ELSE (v_line->>'day_of_week')::SMALLINT END;
    v_meal := COALESCE(NULLIF(TRIM(COALESCE(v_line->>'meal_type', '')), ''), 'all_day');
    IF p_plan_scope = 'daily' THEN
      v_dow := NULL;
    END IF;

    v_base_qty := public.convert_item_quantity_to_base(v_item_id, v_unit_id, v_qty);

    INSERT INTO public.catering_meal_plan_lines (
      plan_id, line_no, day_of_week, meal_type, item_id, unit_id,
      quantity_per_trainee, base_quantity_per_trainee, notes
    )
    VALUES (
      v_plan_id, v_idx, v_dow, v_meal, v_item_id, v_unit_id,
      v_qty, v_base_qty, NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
          CASE WHEN p_plan_id IS NULL THEN 'catering_plan.create' ELSE 'catering_plan.update' END,
          'catering_meal_plans', v_plan_id, 'catering',
          jsonb_build_object('plan_number', v_plan_no, 'plan_scope', p_plan_scope, 'lines_count', v_idx));

  RETURN v_plan_id;
END;
$$;

-- 6.2 Calculate Trainee Food Requirements (Read-Only Calculation — ZERO stock mutation)
-- Uses ISO/camp day mapping: Saturday=1, Sunday=2, Monday=3, Tuesday=4, Wednesday=5, Thursday=6, Friday=7
CREATE OR REPLACE FUNCTION public.calculate_catering_requirements(
  p_plan_id UUID,
  p_from_date DATE,
  p_to_date DATE,
  p_batch_id UUID DEFAULT NULL,
  p_trainees_count INT DEFAULT NULL,
  p_warehouse_id UUID DEFAULT NULL
)
RETURNS TABLE (
  item_id UUID,
  item_code TEXT,
  item_name_ar TEXT,
  base_unit_id UUID,
  base_unit_name_ar TEXT,
  trainees_count INT,
  days_count INT,
  required_base_quantity NUMERIC(18, 4),
  available_warehouse_stock NUMERIC(18, 4),
  shortage_base_quantity NUMERIC(18, 4)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan_scope TEXT;
  v_plan_batch_id UUID;
  v_plan_wh_id UUID;
  v_eff_batch_id UUID;
  v_eff_wh_id UUID;
  v_trainees INT;
  v_days INT;
BEGIN
  IF NOT public.has_permission('catering.view') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك باحتساب احتياجات التموين.';
  END IF;
  IF p_from_date IS NULL OR p_to_date IS NULL OR p_to_date < p_from_date THEN
    RAISE EXCEPTION 'نطاق الفترة التدريبية غير صالح.';
  END IF;

  SELECT cmp.plan_scope, cmp.batch_id, cmp.warehouse_id
  INTO v_plan_scope, v_plan_batch_id, v_plan_wh_id
  FROM public.catering_meal_plans cmp
  WHERE cmp.id = p_plan_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'المقرر الغذائي غير موجود.';
  END IF;

  v_eff_batch_id := COALESCE(p_batch_id, v_plan_batch_id);
  v_eff_wh_id := COALESCE(p_warehouse_id, v_plan_wh_id);
  v_days := (p_to_date - p_from_date) + 1;

  IF p_trainees_count IS NOT NULL AND p_trainees_count > 0 THEN
    v_trainees := p_trainees_count;
  ELSIF v_eff_batch_id IS NOT NULL THEN
    SELECT GREATEST(tb.enrolled_trainees_count, tb.target_trainees_count, 1)
    INTO v_trainees
    FROM public.training_batches tb WHERE tb.id = v_eff_batch_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'الدفعة التدريبية المحددة غير موجودة.';
    END IF;
  ELSE
    SELECT GREATEST(COUNT(*)::INT, 1) INTO v_trainees
    FROM public.trainees t WHERE t.status_code = 'active';
  END IF;

  RETURN QUERY
  WITH period_days AS (
    SELECT
      gs::DATE AS cal_date,
      -- PostgreSQL DOW: 0=Sun..6=Sat -> map Sat(6)=1, Sun(0)=2, Mon(1)=3, Tue(2)=4, Wed(3)=5, Thu(4)=6, Fri(5)=7
      (((EXTRACT(DOW FROM gs)::INT + 1) % 7) + 1)::SMALLINT AS camp_dow
    FROM generate_series(p_from_date, p_to_date, INTERVAL '1 day') AS gs
  ),
  line_needs AS (
    SELECT
      mpl.item_id AS req_item_id,
      SUM(
        mpl.base_quantity_per_trainee * v_trainees *
        CASE
          WHEN v_plan_scope = 'daily' OR mpl.day_of_week IS NULL THEN v_days
          ELSE (SELECT COUNT(*) FROM period_days pd WHERE pd.camp_dow = mpl.day_of_week)
        END
      ) AS req_qty
    FROM public.catering_meal_plan_lines mpl
    WHERE mpl.plan_id = p_plan_id
    GROUP BY mpl.item_id
  ),
  stock_avail AS (
    SELECT
      ws.item_id AS stk_item_id,
      COALESCE(SUM(ws.quantity_on_hand), 0) AS qty_avail
    FROM public.warehouse_stock ws
    JOIN public.warehouses w ON w.id = ws.warehouse_id
    WHERE w.is_active = true
      AND (
        (v_eff_wh_id IS NOT NULL AND ws.warehouse_id = v_eff_wh_id)
        OR (v_eff_wh_id IS NULL AND w.warehouse_type IN ('catering', 'general'))
      )
    GROUP BY ws.item_id
  )
  SELECT
    i.id,
    i.code,
    i.name_ar,
    u.id,
    u.name_ar,
    v_trainees,
    v_days,
    ROUND(ln.req_qty, 4)::NUMERIC(18, 4),
    COALESCE(sa.qty_avail, 0)::NUMERIC(18, 4),
    GREATEST(ROUND(ln.req_qty, 4) - COALESCE(sa.qty_avail, 0), 0)::NUMERIC(18, 4)
  FROM line_needs ln
  JOIN public.items i ON i.id = ln.req_item_id
  JOIN public.measure_units u ON u.id = i.base_unit_id
  LEFT JOIN stock_avail sa ON sa.stk_item_id = ln.req_item_id
  WHERE ln.req_qty > 0
  ORDER BY i.code ASC;
END;
$$;

-- 6.3 Catering Supply Requests Workflow (Draft -> Pending Approval -> Approved/Rejected)
-- NEVER deducts warehouse_stock!
CREATE OR REPLACE FUNCTION public.create_draft_catering_request(
  p_request_date DATE,
  p_period_from DATE,
  p_period_to DATE,
  p_warehouse_id UUID,
  p_meal_plan_id UUID,
  p_course_id UUID,
  p_batch_id UUID,
  p_trainees_count INT,
  p_beneficiary_name TEXT,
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
  v_wh_active BOOLEAN := false;
  v_req_id UUID;
  v_req_no TEXT;
  v_line JSONB;
  v_idx INT := 0;
  v_item_id UUID;
  v_unit_id UUID;
  v_qty NUMERIC(18, 4);
  v_base_qty NUMERIC(18, 4);
  v_planned_qty NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('catering.requests.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إنشاء طلبات التموين الغذائي.';
  END IF;
  IF p_request_date IS NULL OR p_period_from IS NULL OR p_period_to IS NULL OR p_period_to < p_period_from THEN
    RAISE EXCEPTION 'تاريخ الطلب والفترة المطلوبة حقول إلزامية ويجب أن يكون تاريخ النهاية بعد البداية.';
  END IF;
  IF COALESCE(p_trainees_count, 0) <= 0 THEN
    RAISE EXCEPTION 'عدد المتدربين المستهدفين يجب أن يكون أكبر من صفر.';
  END IF;
  IF COALESCE(TRIM(p_beneficiary_name), '') = '' THEN
    RAISE EXCEPTION 'اسم الجهة أو المطبخ المستفيد مطلوب.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي طلب التموين على صنف واحد على الأقل.';
  END IF;

  SELECT is_active INTO v_wh_active FROM public.warehouses WHERE id = p_warehouse_id;
  IF NOT FOUND OR NOT v_wh_active THEN
    RAISE EXCEPTION 'مستودع التموين المحدد غير موجود أو موقوف.';
  END IF;

  PERFORM set_config('nizam.catering_workflow', 'create_authorized', true);
  INSERT INTO public.catering_supply_requests (
    request_number, request_date, period_from, period_to, warehouse_id,
    meal_plan_id, course_id, batch_id, trainees_count, beneficiary_name,
    notes, status, created_by, created_by_name
  )
  VALUES (
    '', p_request_date, p_period_from, p_period_to, p_warehouse_id,
    p_meal_plan_id, p_course_id, p_batch_id, p_trainees_count, TRIM(p_beneficiary_name),
    NULLIF(TRIM(COALESCE(p_notes, '')), ''), 'draft', v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, request_number INTO v_req_id, v_req_no;
  PERFORM set_config('nizam.catering_workflow', '', true);

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    v_item_id := (v_line->>'item_id')::UUID;
    v_unit_id := (v_line->>'unit_id')::UUID;
    v_qty := (v_line->>'requested_quantity')::NUMERIC(18, 4);
    v_planned_qty := NULLIF(TRIM(COALESCE(v_line->>'planned_base_quantity', '')), '')::NUMERIC(18, 4);
    v_base_qty := public.convert_item_quantity_to_base(v_item_id, v_unit_id, v_qty);

    INSERT INTO public.catering_supply_request_lines (
      request_id, line_no, item_id, unit_id, requested_quantity, requested_base_quantity, planned_base_quantity, notes
    )
    VALUES (
      v_req_id, v_idx, v_item_id, v_unit_id, v_qty, v_base_qty, v_planned_qty,
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'catering_request.create', 'catering_supply_requests', v_req_id, 'catering',
          jsonb_build_object('request_number', v_req_no, 'warehouse_id', p_warehouse_id, 'trainees_count', p_trainees_count, 'lines_count', v_idx));

  RETURN v_req_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_draft_catering_request(
  p_request_id UUID,
  p_request_date DATE,
  p_period_from DATE,
  p_period_to DATE,
  p_warehouse_id UUID,
  p_meal_plan_id UUID,
  p_course_id UUID,
  p_batch_id UUID,
  p_trainees_count INT,
  p_beneficiary_name TEXT,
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
  v_wh_active BOOLEAN := false;
  v_line JSONB;
  v_idx INT := 0;
  v_item_id UUID;
  v_unit_id UUID;
  v_qty NUMERIC(18, 4);
  v_base_qty NUMERIC(18, 4);
  v_planned_qty NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('catering.requests.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل طلبات التموين الغذائي.';
  END IF;

  SELECT * INTO v_rec FROM public.catering_supply_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'طلب التموين غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل طلب التموين إلا في حالة مسودة أو مرفوض.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ الطلب أو المدير فقط تعديله.';
  END IF;

  SELECT is_active INTO v_wh_active FROM public.warehouses WHERE id = p_warehouse_id;
  IF NOT FOUND OR NOT v_wh_active THEN
    RAISE EXCEPTION 'مستودع التموين المحدد غير موجود أو موقوف.';
  END IF;

  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي طلب التموين على صنف واحد على الأقل.';
  END IF;

  PERFORM set_config('nizam.catering_workflow', 'update_authorized', true);
  UPDATE public.catering_supply_requests
  SET request_date = p_request_date,
      period_from = p_period_from,
      period_to = p_period_to,
      warehouse_id = p_warehouse_id,
      meal_plan_id = p_meal_plan_id,
      course_id = p_course_id,
      batch_id = p_batch_id,
      trainees_count = p_trainees_count,
      beneficiary_name = TRIM(p_beneficiary_name),
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_request_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  DELETE FROM public.catering_supply_request_lines WHERE request_id = p_request_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    v_item_id := (v_line->>'item_id')::UUID;
    v_unit_id := (v_line->>'unit_id')::UUID;
    v_qty := (v_line->>'requested_quantity')::NUMERIC(18, 4);
    v_planned_qty := NULLIF(TRIM(COALESCE(v_line->>'planned_base_quantity', '')), '')::NUMERIC(18, 4);
    v_base_qty := public.convert_item_quantity_to_base(v_item_id, v_unit_id, v_qty);

    INSERT INTO public.catering_supply_request_lines (
      request_id, line_no, item_id, unit_id, requested_quantity, requested_base_quantity, planned_base_quantity, notes
    )
    VALUES (
      p_request_id, v_idx, v_item_id, v_unit_id, v_qty, v_base_qty, v_planned_qty,
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'catering_request.update', 'catering_supply_requests', p_request_id, 'catering',
          jsonb_build_object('request_number', v_rec.request_number, 'lines_count', v_idx));
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_catering_request(p_request_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD; v_cnt INT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('catering.requests.submit') THEN RAISE EXCEPTION 'لا تملك صلاحية إرسال طلبات التموين للاعتماد.'; END IF;
  SELECT * INTO v_rec FROM public.catering_supply_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'طلب التموين غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN RAISE EXCEPTION 'لا يمكن إرسال الطلب من حالته الحالية.'; END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN RAISE EXCEPTION 'يمكن لمنشئ الطلب أو المدير فقط إرساله.'; END IF;
  SELECT COUNT(*) INTO v_cnt FROM public.catering_supply_request_lines WHERE request_id = p_request_id;
  IF v_cnt < 1 THEN RAISE EXCEPTION 'لا يمكن إرسال طلب تموين خالٍ من الأصناف.'; END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.catering_supply_requests
  SET status = 'pending_approval', submitted_by = v_actor.actor_id, submitted_at = now(), rejection_reason = NULL
  WHERE id = p_request_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'catering_request.submit', 'catering_supply_requests', p_request_id, 'catering',
          jsonb_build_object('request_number', v_rec.request_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_catering_request(p_request_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('catering.requests.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية اعتماد طلبات التموين الغذائي.'; END IF;
  SELECT * INTO v_rec FROM public.catering_supply_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'طلب التموين غير موجود.'; END IF;
  IF v_rec.status <> 'pending_approval' THEN RAISE EXCEPTION 'يمكن اعتماد الطلبات المرسلة للاعتماد فقط.'; END IF;
  IF v_rec.created_by = v_actor.actor_id THEN RAISE EXCEPTION 'لا يسمح لمنشئ طلب التموين باعتماده بنفسه (فصل المهام).'; END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.catering_supply_requests
  SET status = 'approved', approved_by = v_actor.actor_id, approved_by_name = v_actor.actor_name, approved_at = now()
  WHERE id = p_request_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'catering_request.approve', 'catering_supply_requests', p_request_id, 'catering',
          jsonb_build_object('request_number', v_rec.request_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_catering_request(p_request_id UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD; v_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('catering.requests.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية رفض طلبات التموين الغذائي.'; END IF;
  v_reason := TRIM(COALESCE(p_reason, ''));
  IF v_reason = '' THEN RAISE EXCEPTION 'يجب توضيح سبب الرفض.'; END IF;
  SELECT * INTO v_rec FROM public.catering_supply_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'طلب التموين غير موجود.'; END IF;
  IF v_rec.status <> 'pending_approval' THEN RAISE EXCEPTION 'يمكن رفض الطلبات المرسلة للاعتماد فقط.'; END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.catering_supply_requests
  SET status = 'rejected', rejected_by = v_actor.actor_id, rejected_at = now(), rejection_reason = v_reason
  WHERE id = p_request_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'catering_request.reject', 'catering_supply_requests', p_request_id, 'catering',
          jsonb_build_object('request_number', v_rec.request_number, 'reason', v_reason));
END;
$$;

-- Generate a DRAFT stock_issue from an APPROVED catering_supply_request
-- Strictly creates a DRAFT stock_issue (base_unit_id, base quantities); does NOT deduct stock!
CREATE OR REPLACE FUNCTION public.generate_stock_issue_for_catering_request(
  p_request_id UUID,
  p_issue_date DATE DEFAULT CURRENT_DATE,
  p_recipient_name TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_req RECORD;
  v_lines JSONB;
  v_issue_id UUID;
  v_recip TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.issues.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إنشاء سند صرف مخزني من طلب التموين.';
  END IF;

  SELECT * INTO v_req FROM public.catering_supply_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'طلب التموين غير موجود.'; END IF;
  IF v_req.status <> 'approved' THEN
    RAISE EXCEPTION 'يجب اعتماد طلب التموين قبل إنشاء سند الصرف المخزني المرتبط به.';
  END IF;
  IF v_req.linked_stock_issue_id IS NOT NULL THEN
    RAISE EXCEPTION 'تم إنشاء وربط سند صرف مخزني لهذا الطلب مسبقاً.';
  END IF;

  SELECT jsonb_agg(
    jsonb_build_object(
      'item_id', aggregated.item_id,
      'unit_id', aggregated.base_unit_id,
      'requested_quantity', aggregated.total_base_qty,
      'notes', 'من طلب التموين ' || v_req.request_number
    )
    ORDER BY aggregated.min_line_no ASC
  )
  INTO v_lines
  FROM (
    SELECT
      l.item_id,
      i.base_unit_id,
      SUM(l.requested_base_quantity) AS total_base_qty,
      MIN(l.line_no) AS min_line_no
    FROM public.catering_supply_request_lines l
    JOIN public.items i ON i.id = l.item_id
    WHERE l.request_id = p_request_id
    GROUP BY l.item_id, i.base_unit_id
  ) aggregated;

  IF v_lines IS NULL THEN
    RAISE EXCEPTION 'لا توجد بنود صالحة لإنشاء سند الصرف.';
  END IF;

  v_recip := COALESCE(NULLIF(TRIM(COALESCE(p_recipient_name, '')), ''), v_req.beneficiary_name);

  v_issue_id := public.create_draft_stock_issue(
    COALESCE(p_issue_date, CURRENT_DATE),
    v_req.warehouse_id,
    'catering',
    v_req.beneficiary_name,
    v_recip,
    'صرف تموين غذائي وفق طلب التموين المعتمد ' || v_req.request_number,
    v_req.request_number,
    NULLIF(TRIM(COALESCE(p_notes, COALESCE(v_req.notes, ''))), ''),
    v_lines,
    NULL
  );

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.catering_supply_requests
  SET linked_stock_issue_id = v_issue_id
  WHERE id = p_request_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'catering_request.generate_issue', 'catering_supply_requests', p_request_id, 'catering',
          jsonb_build_object('request_number', v_req.request_number, 'stock_issue_id', v_issue_id));

  RETURN v_issue_id;
END;
$$;

-- 6.4 Helper: Unallocated Posted Catering Issue Lines (Prevents over-allocation / double-deduction)
CREATE OR REPLACE FUNCTION public.get_unallocated_catering_issue_lines(
  p_warehouse_id UUID DEFAULT NULL
)
RETURNS TABLE (
  stock_issue_id UUID,
  issue_number TEXT,
  issue_date DATE,
  warehouse_id UUID,
  warehouse_name_ar TEXT,
  reference_request_no TEXT,
  stock_issue_line_id UUID,
  item_id UUID,
  item_code TEXT,
  item_name_ar TEXT,
  unit_id UUID,
  unit_name_ar TEXT,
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
  IF NOT public.has_permission('catering.consumption.view') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على سندات صرف التموين الغذائي.';
  END IF;

  RETURN QUERY
  WITH allocated AS (
    SELECT
      cl.stock_issue_line_id AS sil_id,
      SUM(cl.actual_consumed_base_quantity + cl.remaining_base_quantity + cl.wastage_base_quantity) AS qty_used
    FROM public.catering_consumption_lines cl
    JOIN public.catering_consumption_logs c ON c.id = cl.consumption_id
    WHERE c.status = 'posted'
    GROUP BY cl.stock_issue_line_id
  )
  SELECT
    si.id,
    si.issue_number,
    si.issue_date,
    si.warehouse_id,
    w.name_ar,
    si.reference_request_no,
    sil.id,
    sil.item_id,
    i.code,
    i.name_ar,
    sil.unit_id,
    u.name_ar,
    sil.issued_quantity,
    COALESCE(a.qty_used, 0)::NUMERIC(18, 4),
    GREATEST(sil.issued_quantity - COALESCE(a.qty_used, 0), 0)::NUMERIC(18, 4)
  FROM public.stock_issue_lines sil
  JOIN public.stock_issues si ON si.id = sil.issue_id
  JOIN public.warehouses w ON w.id = si.warehouse_id
  JOIN public.items i ON i.id = sil.item_id
  JOIN public.measure_units u ON u.id = sil.unit_id
  LEFT JOIN public.catering_item_configs cic ON cic.item_id = sil.item_id AND cic.is_active = true
  LEFT JOIN allocated a ON a.sil_id = sil.id
  WHERE si.status = 'posted'
    AND sil.issued_quantity > 0
    AND (p_warehouse_id IS NULL OR si.warehouse_id = p_warehouse_id)
    AND (
      cic.department_scope = 'catering'
      OR (cic.id IS NULL AND (w.warehouse_type = 'catering' OR si.department_code = 'catering'))
    )
    AND sil.issued_quantity > COALESCE(a.qty_used, 0)
  ORDER BY si.issue_date DESC, si.issue_number DESC, sil.line_no ASC;
END;
$$;

-- 6.5 Catering Consumption Log Workflow (Draft -> Submit -> Approve -> Post without double-deducting stock)
CREATE OR REPLACE FUNCTION public.create_draft_catering_consumption(
  p_consumption_date DATE,
  p_meal_type TEXT,
  p_stock_issue_id UUID,
  p_supply_request_id UUID,
  p_meal_plan_id UUID,
  p_course_id UUID,
  p_batch_id UUID,
  p_trainees_fed_count INT,
  p_kitchen_supervisor_name TEXT,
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
  v_issue_status TEXT;
  v_issue_wh_id UUID;
  v_log_id UUID;
  v_log_no TEXT;
  v_line JSONB;
  v_idx INT := 0;
  v_sil RECORD;
  v_consumed_qty NUMERIC(18, 4);
  v_remaining_base NUMERIC(18, 4);
  v_wastage_base NUMERIC(18, 4);
  v_planned_base NUMERIC(18, 4);
  v_variance NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('catering.consumption.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تسجيل محاضر الاستهلاك الفعلي للمطبخ.';
  END IF;
  IF p_consumption_date IS NULL OR COALESCE(TRIM(p_kitchen_supervisor_name), '') = '' OR COALESCE(p_trainees_fed_count, 0) <= 0 THEN
    RAISE EXCEPTION 'تاريخ الاستهلاك واسم مسؤول المطبخ وعدد المستفيدين حقول مطلوبة.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي محضر الاستهلاك على بند واحد على الأقل.';
  END IF;

  SELECT status, warehouse_id INTO v_issue_status, v_issue_wh_id
  FROM public.stock_issues WHERE id = p_stock_issue_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الصرف المخزني المرجعي غير موجود.';
  END IF;
  IF v_issue_status <> 'posted' THEN
    RAISE EXCEPTION 'يجب أن يكون سند الصرف المخزني مرحّلاً قبل تسجيل استهلاك المطبخ عليه.';
  END IF;

  PERFORM set_config('nizam.catering_workflow', 'create_authorized', true);
  INSERT INTO public.catering_consumption_logs (
    consumption_number, consumption_date, meal_type, warehouse_id, stock_issue_id,
    supply_request_id, meal_plan_id, course_id, batch_id, trainees_fed_count,
    kitchen_supervisor_name, notes, status, created_by, created_by_name
  )
  VALUES (
    '', p_consumption_date, COALESCE(NULLIF(TRIM(p_meal_type), ''), 'all_day'),
    v_issue_wh_id, p_stock_issue_id, p_supply_request_id, p_meal_plan_id, p_course_id, p_batch_id,
    p_trainees_fed_count, TRIM(p_kitchen_supervisor_name), NULLIF(TRIM(COALESCE(p_notes, '')), ''),
    'draft', v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, consumption_number INTO v_log_id, v_log_no;
  PERFORM set_config('nizam.catering_workflow', '', true);

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    SELECT sil.*, i.base_unit_id INTO v_sil
    FROM public.stock_issue_lines sil
    JOIN public.items i ON i.id = sil.item_id
    WHERE sil.id = (v_line->>'stock_issue_line_id')::UUID
      AND sil.issue_id = p_stock_issue_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'سطر الصرف المحدد لا يتبع سند الصرف المرجعي.';
    END IF;

    v_consumed_qty := COALESCE((v_line->>'actual_consumed_quantity')::NUMERIC(18, 4), 0);
    v_remaining_base := COALESCE((v_line->>'remaining_base_quantity')::NUMERIC(18, 4), 0);
    v_wastage_base := COALESCE((v_line->>'wastage_base_quantity')::NUMERIC(18, 4), 0);
    v_planned_base := NULLIF(TRIM(COALESCE(v_line->>'planned_base_quantity', '')), '')::NUMERIC(18, 4);

    IF v_consumed_qty < 0 OR v_remaining_base < 0 OR v_wastage_base < 0 THEN
      RAISE EXCEPTION 'الكميات في السطر (%) لا يمكن أن تكون سالبة.', v_idx;
    END IF;
    IF v_consumed_qty + v_remaining_base + v_wastage_base > v_sil.issued_quantity THEN
      RAISE EXCEPTION 'مجموع المستهلك والمتبقي والهالك في السطر (%) يتجاوز الكمية المصروفة (%).', v_idx, v_sil.issued_quantity;
    END IF;

    v_variance := COALESCE(v_planned_base, v_sil.issued_quantity) - v_consumed_qty;

    INSERT INTO public.catering_consumption_lines (
      consumption_id, line_no, stock_issue_line_id, item_id, unit_id,
      issued_base_quantity, planned_base_quantity,
      actual_consumed_quantity, actual_consumed_base_quantity,
      remaining_base_quantity, wastage_base_quantity, plan_variance_base_quantity, notes
    )
    VALUES (
      v_log_id, v_idx, v_sil.id, v_sil.item_id, v_sil.base_unit_id,
      v_sil.issued_quantity, v_planned_base,
      v_consumed_qty, v_consumed_qty,
      v_remaining_base, v_wastage_base, v_variance,
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'catering_consumption.create', 'catering_consumption_logs', v_log_id, 'catering',
          jsonb_build_object('consumption_number', v_log_no, 'stock_issue_id', p_stock_issue_id, 'lines_count', v_idx));

  RETURN v_log_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_draft_catering_consumption(
  p_consumption_id UUID,
  p_consumption_date DATE,
  p_meal_type TEXT,
  p_stock_issue_id UUID,
  p_supply_request_id UUID,
  p_meal_plan_id UUID,
  p_course_id UUID,
  p_batch_id UUID,
  p_trainees_fed_count INT,
  p_kitchen_supervisor_name TEXT,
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
  v_issue_status TEXT;
  v_issue_wh_id UUID;
  v_line JSONB;
  v_idx INT := 0;
  v_sil RECORD;
  v_consumed_qty NUMERIC(18, 4);
  v_remaining_base NUMERIC(18, 4);
  v_wastage_base NUMERIC(18, 4);
  v_planned_base NUMERIC(18, 4);
  v_variance NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('catering.consumption.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل محاضر الاستهلاك الفعلي للمطبخ.';
  END IF;

  SELECT * INTO v_rec FROM public.catering_consumption_logs WHERE id = p_consumption_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستهلاك غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل محضر الاستهلاك إلا في حالة مسودة أو مرفوض.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط تعديله.';
  END IF;
  IF p_consumption_date IS NULL OR COALESCE(TRIM(p_kitchen_supervisor_name), '') = '' OR COALESCE(p_trainees_fed_count, 0) <= 0 THEN
    RAISE EXCEPTION 'تاريخ الاستهلاك واسم مسؤول المطبخ وعدد المستفيدين حقول مطلوبة.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي محضر الاستهلاك على بند واحد على الأقل.';
  END IF;

  SELECT status, warehouse_id INTO v_issue_status, v_issue_wh_id
  FROM public.stock_issues WHERE id = p_stock_issue_id;
  IF NOT FOUND OR v_issue_status <> 'posted' THEN
    RAISE EXCEPTION 'يجب أن يكون سند الصرف المخزني المرتبط موجوداً ومرحّلاً.';
  END IF;

  PERFORM set_config('nizam.catering_workflow', 'update_authorized', true);
  UPDATE public.catering_consumption_logs
  SET consumption_date = p_consumption_date,
      meal_type = COALESCE(NULLIF(TRIM(p_meal_type), ''), 'all_day'),
      warehouse_id = v_issue_wh_id,
      stock_issue_id = p_stock_issue_id,
      supply_request_id = p_supply_request_id,
      meal_plan_id = p_meal_plan_id,
      course_id = p_course_id,
      batch_id = p_batch_id,
      trainees_fed_count = p_trainees_fed_count,
      kitchen_supervisor_name = TRIM(p_kitchen_supervisor_name),
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_consumption_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  DELETE FROM public.catering_consumption_lines WHERE consumption_id = p_consumption_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    SELECT sil.*, i.base_unit_id INTO v_sil
    FROM public.stock_issue_lines sil
    JOIN public.items i ON i.id = sil.item_id
    WHERE sil.id = (v_line->>'stock_issue_line_id')::UUID
      AND sil.issue_id = p_stock_issue_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'سطر الصرف المحدد لا يتبع سند الصرف المرجعي.';
    END IF;

    v_consumed_qty := COALESCE((v_line->>'actual_consumed_quantity')::NUMERIC(18, 4), 0);
    v_remaining_base := COALESCE((v_line->>'remaining_base_quantity')::NUMERIC(18, 4), 0);
    v_wastage_base := COALESCE((v_line->>'wastage_base_quantity')::NUMERIC(18, 4), 0);
    v_planned_base := NULLIF(TRIM(COALESCE(v_line->>'planned_base_quantity', '')), '')::NUMERIC(18, 4);

    IF v_consumed_qty < 0 OR v_remaining_base < 0 OR v_wastage_base < 0 THEN
      RAISE EXCEPTION 'الكميات في السطر (%) لا يمكن أن تكون سالبة.', v_idx;
    END IF;
    IF v_consumed_qty + v_remaining_base + v_wastage_base > v_sil.issued_quantity THEN
      RAISE EXCEPTION 'مجموع المستهلك والمتبقي والهالك في السطر (%) يتجاوز الكمية المصروفة (%).', v_idx, v_sil.issued_quantity;
    END IF;

    v_variance := COALESCE(v_planned_base, v_sil.issued_quantity) - v_consumed_qty;

    INSERT INTO public.catering_consumption_lines (
      consumption_id, line_no, stock_issue_line_id, item_id, unit_id,
      issued_base_quantity, planned_base_quantity,
      actual_consumed_quantity, actual_consumed_base_quantity,
      remaining_base_quantity, wastage_base_quantity, plan_variance_base_quantity, notes
    )
    VALUES (
      p_consumption_id, v_idx, v_sil.id, v_sil.item_id, v_sil.base_unit_id,
      v_sil.issued_quantity, v_planned_base,
      v_consumed_qty, v_consumed_qty,
      v_remaining_base, v_wastage_base, v_variance,
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'catering_consumption.update', 'catering_consumption_logs', p_consumption_id, 'catering',
          jsonb_build_object('consumption_number', v_rec.consumption_number, 'lines_count', v_idx));
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_catering_consumption(p_consumption_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('catering.consumption.submit') THEN RAISE EXCEPTION 'لا تملك صلاحية إرسال محاضر الاستهلاك للاعتماد.'; END IF;
  SELECT * INTO v_rec FROM public.catering_consumption_logs WHERE id = p_consumption_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستهلاك غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN RAISE EXCEPTION 'يمكن الإرسال من حالة مسودة أو مرفوض فقط.'; END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط إرساله.'; END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.catering_consumption_logs
  SET status = 'pending_approval', submitted_by = v_actor.actor_id, submitted_at = now(), rejection_reason = NULL
  WHERE id = p_consumption_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'catering_consumption.submit', 'catering_consumption_logs', p_consumption_id, 'catering',
          jsonb_build_object('consumption_number', v_rec.consumption_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_catering_consumption(p_consumption_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('catering.consumption.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية اعتماد محاضر الاستهلاك.'; END IF;
  SELECT * INTO v_rec FROM public.catering_consumption_logs WHERE id = p_consumption_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستهلاك غير موجود.'; END IF;
  IF v_rec.status <> 'pending_approval' THEN RAISE EXCEPTION 'يمكن اعتماد المحاضر المرسلة للاعتماد فقط.'; END IF;
  IF v_rec.created_by = v_actor.actor_id THEN RAISE EXCEPTION 'لا يسمح لمنشئ المحضر باعتماده بنفسه (فصل المهام).'; END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.catering_consumption_logs
  SET status = 'approved', approved_by = v_actor.actor_id, approved_by_name = v_actor.actor_name, approved_at = now()
  WHERE id = p_consumption_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'catering_consumption.approve', 'catering_consumption_logs', p_consumption_id, 'catering',
          jsonb_build_object('consumption_number', v_rec.consumption_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_catering_consumption(p_consumption_id UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD; v_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('catering.consumption.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية رفض محاضر الاستهلاك.'; END IF;
  v_reason := TRIM(COALESCE(p_reason, ''));
  IF v_reason = '' THEN RAISE EXCEPTION 'يجب توضيح سبب الرفض.'; END IF;
  SELECT * INTO v_rec FROM public.catering_consumption_logs WHERE id = p_consumption_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستهلاك غير موجود.'; END IF;
  IF v_rec.status NOT IN ('pending_approval', 'approved') THEN RAISE EXCEPTION 'لا يمكن رفض المحضر في حالته الحالية.'; END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.catering_consumption_logs
  SET status = 'rejected', rejected_by = v_actor.actor_id, rejected_at = now(), rejection_reason = v_reason
  WHERE id = p_consumption_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'catering_consumption.reject', 'catering_consumption_logs', p_consumption_id, 'catering',
          jsonb_build_object('consumption_number', v_rec.consumption_number, 'reason', v_reason));
END;
$$;

-- Post Consumption Log: Validates stock_issue_line allocation limits, NEVER deducts warehouse_stock again!
CREATE OR REPLACE FUNCTION public.post_catering_consumption(p_consumption_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_issue_status TEXT;
  v_line RECORD;
  v_sil RECORD;
  v_already NUMERIC(18, 4);
  v_line_total NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('catering.consumption.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل وإقفال محاضر الاستهلاك.';
  END IF;

  SELECT * INTO v_rec FROM public.catering_consumption_logs WHERE id = p_consumption_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستهلاك غير موجود.'; END IF;
  IF v_rec.status = 'posted' THEN RAISE EXCEPTION 'تم ترحيل محضر الاستهلاك مسبقاً.'; END IF;
  IF v_rec.status <> 'approved' THEN RAISE EXCEPTION 'يجب اعتماد محضر الاستهلاك قبل ترحيله.'; END IF;

  SELECT status INTO v_issue_status FROM public.stock_issues WHERE id = v_rec.stock_issue_id;
  IF NOT FOUND OR v_issue_status <> 'posted' THEN
    RAISE EXCEPTION 'سند الصرف المخزني المرتبط غير مرحّل.';
  END IF;

  FOR v_line IN
    SELECT * FROM public.catering_consumption_lines WHERE consumption_id = p_consumption_id ORDER BY stock_issue_line_id ASC, line_no ASC
  LOOP
    SELECT * INTO v_sil FROM public.stock_issue_lines WHERE id = v_line.stock_issue_line_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'سطر سند الصرف المرتبط غير موجود.'; END IF;

    SELECT COALESCE(SUM(cl.actual_consumed_base_quantity + cl.remaining_base_quantity + cl.wastage_base_quantity), 0)
    INTO v_already
    FROM public.catering_consumption_lines cl
    JOIN public.catering_consumption_logs c ON c.id = cl.consumption_id
    WHERE cl.stock_issue_line_id = v_line.stock_issue_line_id
      AND c.status = 'posted';

    v_line_total := v_line.actual_consumed_base_quantity + v_line.remaining_base_quantity + v_line.wastage_base_quantity;
    IF v_already + v_line_total > v_sil.issued_quantity THEN
      RAISE EXCEPTION 'إجمالي الاستهلاك المسجل (%) يتجاوز المتاح من سند الصرف (%).', v_already + v_line_total, v_sil.issued_quantity;
    END IF;
  END LOOP;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.catering_consumption_logs
  SET status = 'posted', posted_by = v_actor.actor_id, posted_at = now()
  WHERE id = p_consumption_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'catering_consumption.post', 'catering_consumption_logs', p_consumption_id, 'catering',
          jsonb_build_object('consumption_number', v_rec.consumption_number, 'stock_issue_id', v_rec.stock_issue_id, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

-- ============================================================================
-- 7. Section 2 RPCs: Vegetables & Fruits (Intakes/Sorting, Distributions, Spoilage)
-- ============================================================================
-- 7.1 Daily Produce Intake & Sorting Inspection
CREATE OR REPLACE FUNCTION public.create_draft_produce_intake(
  p_intake_date DATE,
  p_warehouse_id UUID,
  p_supplier_name TEXT,
  p_source_reference TEXT,
  p_inspector_name TEXT,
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
  v_wh_active BOOLEAN := false;
  v_intake_id UUID;
  v_intake_no TEXT;
  v_line JSONB;
  v_idx INT := 0;
  v_item_id UUID;
  v_unit_id UUID;
  v_rec_qty NUMERIC(18, 4);
  v_acc_qty NUMERIC(18, 4);
  v_rej_qty NUMERIC(18, 4);
  v_rec_base NUMERIC(18, 4);
  v_acc_base NUMERIC(18, 4);
  v_rej_base NUMERIC(18, 4);
  v_unit_cost NUMERIC(18, 4);
  v_acc_total NUMERIC(18, 4);
  v_rej_reason TEXT;
  v_grade TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.intakes.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تسجيل الاستلام اليومي وفرز الخضار والفواكه.';
  END IF;
  IF p_intake_date IS NULL OR COALESCE(TRIM(p_supplier_name), '') = '' OR COALESCE(TRIM(p_inspector_name), '') = '' THEN
    RAISE EXCEPTION 'تاريخ الاستلام واسم المورد واسم مسؤول الفرز حقول مطلوبة.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي محضر الاستلام والفرز على صنف واحد على الأقل.';
  END IF;

  SELECT is_active INTO v_wh_active FROM public.warehouses WHERE id = p_warehouse_id;
  IF NOT FOUND OR NOT v_wh_active THEN
    RAISE EXCEPTION 'مستودع الخضار والفواكه المحدد غير موجود أو موقوف.';
  END IF;

  PERFORM set_config('nizam.catering_workflow', 'create_authorized', true);
  INSERT INTO public.produce_daily_intakes (
    intake_number, intake_date, warehouse_id, supplier_name, source_reference,
    inspector_name, notes, status, created_by, created_by_name
  )
  VALUES (
    '', p_intake_date, p_warehouse_id, TRIM(p_supplier_name), NULLIF(TRIM(COALESCE(p_source_reference, '')), ''),
    TRIM(p_inspector_name), NULLIF(TRIM(COALESCE(p_notes, '')), ''), 'draft', v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, intake_number INTO v_intake_id, v_intake_no;
  PERFORM set_config('nizam.catering_workflow', '', true);

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    v_item_id := (v_line->>'item_id')::UUID;
    v_unit_id := (v_line->>'unit_id')::UUID;
    v_rec_qty := (v_line->>'received_quantity')::NUMERIC(18, 4);
    v_acc_qty := (v_line->>'accepted_quantity')::NUMERIC(18, 4);
    v_rej_qty := (v_line->>'rejected_quantity')::NUMERIC(18, 4);
    v_unit_cost := NULLIF(TRIM(COALESCE(v_line->>'unit_cost', '')), '')::NUMERIC(18, 4);
    v_rej_reason := NULLIF(TRIM(COALESCE(v_line->>'rejection_reason', '')), '');
    v_grade := COALESCE(NULLIF(TRIM(COALESCE(v_line->>'quality_grade', '')), ''), 'good');

    IF v_rec_qty <= 0 OR v_acc_qty < 0 OR v_rej_qty < 0 OR (v_acc_qty + v_rej_qty) <> v_rec_qty THEN
      RAISE EXCEPTION 'في السطر (%): يجب أن يساوي مجموع المقبول والمرفوض الكمية المستلمة.', v_idx;
    END IF;
    IF v_rej_qty > 0 AND v_rej_reason IS NULL THEN
      RAISE EXCEPTION 'في السطر (%): يجب توضيح سبب رفض الكمية المرفوضة.', v_idx;
    END IF;

    v_rec_base := public.convert_item_quantity_to_base(v_item_id, v_unit_id, v_rec_qty);
    v_acc_base := CASE WHEN v_acc_qty = 0 THEN 0 ELSE public.convert_item_quantity_to_base(v_item_id, v_unit_id, v_acc_qty) END;
    v_rej_base := ROUND(v_rec_base - v_acc_base, 4);
    v_acc_total := CASE WHEN v_unit_cost IS NULL THEN NULL ELSE ROUND(v_acc_base * v_unit_cost, 4) END;

    INSERT INTO public.produce_daily_intake_lines (
      intake_id, line_no, item_id, unit_id, quality_grade,
      received_quantity, accepted_quantity, rejected_quantity,
      received_base_quantity, accepted_base_quantity, rejected_base_quantity,
      unit_cost, accepted_line_total, rejection_reason, sorting_notes
    )
    VALUES (
      v_intake_id, v_idx, v_item_id, v_unit_id, v_grade,
      v_rec_qty, v_acc_qty, v_rej_qty,
      v_rec_base, v_acc_base, v_rej_base,
      v_unit_cost, v_acc_total, v_rej_reason, NULLIF(TRIM(COALESCE(v_line->>'sorting_notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_intake.create', 'produce_daily_intakes', v_intake_id, 'vegetables',
          jsonb_build_object('intake_number', v_intake_no, 'warehouse_id', p_warehouse_id, 'lines_count', v_idx));

  RETURN v_intake_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_draft_produce_intake(
  p_intake_id UUID,
  p_intake_date DATE,
  p_warehouse_id UUID,
  p_supplier_name TEXT,
  p_source_reference TEXT,
  p_inspector_name TEXT,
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
  v_wh_active BOOLEAN := false;
  v_line JSONB;
  v_idx INT := 0;
  v_item_id UUID;
  v_unit_id UUID;
  v_rec_qty NUMERIC(18, 4);
  v_acc_qty NUMERIC(18, 4);
  v_rej_qty NUMERIC(18, 4);
  v_rec_base NUMERIC(18, 4);
  v_acc_base NUMERIC(18, 4);
  v_rej_base NUMERIC(18, 4);
  v_unit_cost NUMERIC(18, 4);
  v_acc_total NUMERIC(18, 4);
  v_rej_reason TEXT;
  v_grade TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.intakes.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل محاضر استلام وفرز الخضار والفواكه.';
  END IF;
  SELECT * INTO v_rec FROM public.produce_daily_intakes WHERE id = p_intake_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستلام والفرز غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل محضر الاستلام إلا في حالة مسودة أو مرفوض.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط تعديله.';
  END IF;
  IF p_intake_date IS NULL OR COALESCE(TRIM(p_supplier_name), '') = '' OR COALESCE(TRIM(p_inspector_name), '') = '' THEN
    RAISE EXCEPTION 'تاريخ الاستلام واسم المورد واسم مسؤول الفرز حقول مطلوبة.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي محضر الاستلام والفرز على صنف واحد على الأقل.';
  END IF;

  SELECT is_active INTO v_wh_active FROM public.warehouses WHERE id = p_warehouse_id;
  IF NOT FOUND OR NOT v_wh_active THEN
    RAISE EXCEPTION 'مستودع الخضار والفواكه المحدد غير موجود أو موقوف.';
  END IF;

  PERFORM set_config('nizam.catering_workflow', 'update_authorized', true);
  UPDATE public.produce_daily_intakes
  SET intake_date = p_intake_date,
      warehouse_id = p_warehouse_id,
      supplier_name = TRIM(p_supplier_name),
      source_reference = NULLIF(TRIM(COALESCE(p_source_reference, '')), ''),
      inspector_name = TRIM(p_inspector_name),
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_intake_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  DELETE FROM public.produce_daily_intake_lines WHERE intake_id = p_intake_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    v_item_id := (v_line->>'item_id')::UUID;
    v_unit_id := (v_line->>'unit_id')::UUID;
    v_rec_qty := (v_line->>'received_quantity')::NUMERIC(18, 4);
    v_acc_qty := (v_line->>'accepted_quantity')::NUMERIC(18, 4);
    v_rej_qty := (v_line->>'rejected_quantity')::NUMERIC(18, 4);
    v_unit_cost := NULLIF(TRIM(COALESCE(v_line->>'unit_cost', '')), '')::NUMERIC(18, 4);
    v_rej_reason := NULLIF(TRIM(COALESCE(v_line->>'rejection_reason', '')), '');
    v_grade := COALESCE(NULLIF(TRIM(COALESCE(v_line->>'quality_grade', '')), ''), 'good');

    IF v_rec_qty <= 0 OR v_acc_qty < 0 OR v_rej_qty < 0 OR (v_acc_qty + v_rej_qty) <> v_rec_qty THEN
      RAISE EXCEPTION 'في السطر (%): يجب أن يساوي مجموع المقبول والمرفوض الكمية المستلمة.', v_idx;
    END IF;
    IF v_rej_qty > 0 AND v_rej_reason IS NULL THEN
      RAISE EXCEPTION 'في السطر (%): يجب توضيح سبب رفض الكمية المرفوضة.', v_idx;
    END IF;

    v_rec_base := public.convert_item_quantity_to_base(v_item_id, v_unit_id, v_rec_qty);
    v_acc_base := CASE WHEN v_acc_qty = 0 THEN 0 ELSE public.convert_item_quantity_to_base(v_item_id, v_unit_id, v_acc_qty) END;
    v_rej_base := ROUND(v_rec_base - v_acc_base, 4);
    v_acc_total := CASE WHEN v_unit_cost IS NULL THEN NULL ELSE ROUND(v_acc_base * v_unit_cost, 4) END;

    INSERT INTO public.produce_daily_intake_lines (
      intake_id, line_no, item_id, unit_id, quality_grade,
      received_quantity, accepted_quantity, rejected_quantity,
      received_base_quantity, accepted_base_quantity, rejected_base_quantity,
      unit_cost, accepted_line_total, rejection_reason, sorting_notes
    )
    VALUES (
      p_intake_id, v_idx, v_item_id, v_unit_id, v_grade,
      v_rec_qty, v_acc_qty, v_rej_qty,
      v_rec_base, v_acc_base, v_rej_base,
      v_unit_cost, v_acc_total, v_rej_reason, NULLIF(TRIM(COALESCE(v_line->>'sorting_notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_intake.update', 'produce_daily_intakes', p_intake_id, 'vegetables',
          jsonb_build_object('intake_number', v_rec.intake_number, 'lines_count', v_idx));
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_produce_intake(p_intake_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.intakes.submit') THEN RAISE EXCEPTION 'لا تملك صلاحية إرسال محاضر استلام الخضار للاعتماد.'; END IF;
  SELECT * INTO v_rec FROM public.produce_daily_intakes WHERE id = p_intake_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستلام والفرز غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN RAISE EXCEPTION 'يمكن الإرسال من حالة مسودة أو مرفوض فقط.'; END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط إرساله.'; END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.produce_daily_intakes
  SET status = 'pending_approval', submitted_by = v_actor.actor_id, submitted_at = now(), rejection_reason = NULL
  WHERE id = p_intake_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_intake.submit', 'produce_daily_intakes', p_intake_id, 'vegetables',
          jsonb_build_object('intake_number', v_rec.intake_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_produce_intake(p_intake_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.intakes.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية اعتماد محاضر استلام وفرز الخضار.'; END IF;
  SELECT * INTO v_rec FROM public.produce_daily_intakes WHERE id = p_intake_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستلام غير موجود.'; END IF;
  IF v_rec.status <> 'pending_approval' THEN RAISE EXCEPTION 'يمكن اعتماد المحاضر المرسلة للاعتماد فقط.'; END IF;
  IF v_rec.created_by = v_actor.actor_id THEN RAISE EXCEPTION 'لا يسمح لمنشئ المحضر باعتماده بنفسه (فصل المهام).'; END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.produce_daily_intakes
  SET status = 'approved', approved_by = v_actor.actor_id, approved_by_name = v_actor.actor_name, approved_at = now()
  WHERE id = p_intake_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_intake.approve', 'produce_daily_intakes', p_intake_id, 'vegetables',
          jsonb_build_object('intake_number', v_rec.intake_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_produce_intake(p_intake_id UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD; v_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.intakes.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية رفض محاضر استلام الخضار.'; END IF;
  v_reason := TRIM(COALESCE(p_reason, ''));
  IF v_reason = '' THEN RAISE EXCEPTION 'يجب توضيح سبب الرفض.'; END IF;
  SELECT * INTO v_rec FROM public.produce_daily_intakes WHERE id = p_intake_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستلام غير موجود.'; END IF;
  IF v_rec.status NOT IN ('pending_approval', 'approved') THEN RAISE EXCEPTION 'لا يمكن رفض المحضر في حالته الحالية.'; END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.produce_daily_intakes
  SET status = 'rejected', rejected_by = v_actor.actor_id, rejected_at = now(), rejection_reason = v_reason
  WHERE id = p_intake_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_intake.reject', 'produce_daily_intakes', p_intake_id, 'vegetables',
          jsonb_build_object('intake_number', v_rec.intake_number, 'reason', v_reason));
END;
$$;

-- Atomic Post Produce Daily Intake:
-- * Creates and posts an official stock_receipt ONLY for accepted_base_quantity (rejected_base_quantity NEVER enters usable warehouse_stock!).
-- * If all quantities were rejected (total_accepted = 0), posts intake with linked_stock_receipt_id = NULL and zero warehouse mutation.
CREATE OR REPLACE FUNCTION public.post_produce_intake(p_intake_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_wh_active BOOLEAN := false;
  v_receipt_id UUID := NULL;
  v_receipt_no TEXT := NULL;
  v_line RECORD;
  v_rline_id UUID;
  v_rline_no INT := 0;
  v_before NUMERIC(18, 4);
  v_after NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.intakes.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل استلام الخضار والفواكه للمخزون.';
  END IF;

  SELECT * INTO v_rec FROM public.produce_daily_intakes WHERE id = p_intake_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستلام والفرز غير موجود.'; END IF;
  IF v_rec.status = 'posted' THEN RAISE EXCEPTION 'تم ترحيل هذا المحضر مسبقاً.'; END IF;
  IF v_rec.status <> 'approved' THEN RAISE EXCEPTION 'يجب اعتماد محضر الاستلام والفرز قبل ترحيله للمخزون.'; END IF;

  SELECT is_active INTO v_wh_active FROM public.warehouses WHERE id = v_rec.warehouse_id;
  IF NOT FOUND OR NOT v_wh_active THEN
    RAISE EXCEPTION 'المستودع المرتبط بالمحضر غير موجود أو موقوف.';
  END IF;

  IF v_rec.total_accepted_base_quantity > 0 THEN
    -- 1) Create draft stock_receipt while status='draft' so totals sync trigger runs cleanly
    PERFORM set_config('nizam.receipt_workflow', 'create_authorized', true);
    INSERT INTO public.stock_receipts (
      receipt_number, receipt_date, warehouse_id, source_name, source_reference, notes, status,
      created_by, created_by_name, submitted_by, submitted_at, approved_by, approved_at
    )
    VALUES (
      '', v_rec.intake_date, v_rec.warehouse_id, v_rec.supplier_name, v_rec.intake_number,
      'استلام كميات خضار وفواكه مقبولة بعد الفرز - محضر ' || v_rec.intake_number,
      'draft',
      v_rec.created_by, v_rec.created_by_name,
      v_rec.submitted_by, v_rec.submitted_at,
      v_rec.approved_by, v_rec.approved_at
    )
    RETURNING id, receipt_number INTO v_receipt_id, v_receipt_no;
    PERFORM set_config('nizam.receipt_workflow', '', true);

    PERFORM set_config('nizam.stock_tx', 'authorized', true);

    FOR v_line IN
      SELECT pil.*, i.base_unit_id, i.is_active AS item_active, i.name_ar AS item_name
      FROM public.produce_daily_intake_lines pil
      JOIN public.items i ON i.id = pil.item_id
      WHERE pil.intake_id = p_intake_id AND pil.accepted_base_quantity > 0
      ORDER BY pil.line_no ASC
    LOOP
      IF NOT v_line.item_active THEN
        RAISE EXCEPTION 'الصنف (%) موقوف ولا يمكن ترحيله.', v_line.item_name;
      END IF;
      v_rline_no := v_rline_no + 1;

      INSERT INTO public.stock_receipt_lines (
        receipt_id, line_no, item_id, unit_id, quantity, unit_cost, notes
      )
      VALUES (
        v_receipt_id, v_rline_no, v_line.item_id, v_line.base_unit_id,
        v_line.accepted_base_quantity, v_line.unit_cost,
        'فرز (' || v_line.quality_grade || ') - مرفوض: ' || v_line.rejected_base_quantity
      )
      RETURNING id INTO v_rline_id;

      SELECT COALESCE(quantity_on_hand, 0) INTO v_before
      FROM public.warehouse_stock
      WHERE warehouse_id = v_rec.warehouse_id AND item_id = v_line.item_id
      FOR UPDATE;
      v_before := COALESCE(v_before, 0);

      INSERT INTO public.warehouse_stock (warehouse_id, item_id, quantity_on_hand, last_movement_at)
      VALUES (v_rec.warehouse_id, v_line.item_id, v_line.accepted_base_quantity, now())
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
        '', v_line.item_id, v_rec.warehouse_id, 'receipt_in',
        'stock_receipt', v_receipt_id, v_rline_id, v_receipt_no,
        v_line.base_unit_id, v_line.accepted_base_quantity, v_line.accepted_base_quantity,
        v_line.unit_cost, v_line.accepted_line_total,
        v_before, v_after, v_rec.intake_date, v_actor.actor_id, v_actor.actor_name
      );
    END LOOP;

    PERFORM set_config('nizam.stock_tx', '', true);
    PERFORM set_config('nizam.receipt_workflow', 'workflow_authorized', true);
    UPDATE public.stock_receipts
    SET status = 'posted', posted_by = v_actor.actor_id, posted_at = now()
    WHERE id = v_receipt_id;
    PERFORM set_config('nizam.receipt_workflow', '', true);
  END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.produce_daily_intakes
  SET status = 'posted',
      linked_stock_receipt_id = v_receipt_id,
      posted_by = v_actor.actor_id,
      posted_at = now()
  WHERE id = p_intake_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_intake.post', 'produce_daily_intakes', p_intake_id, 'vegetables',
          jsonb_build_object(
            'intake_number', v_rec.intake_number,
            'linked_stock_receipt_id', v_receipt_id,
            'accepted_base_quantity', v_rec.total_accepted_base_quantity,
            'rejected_base_quantity', v_rec.total_rejected_base_quantity,
            'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')
          ));

  RETURN v_receipt_id;
END;
$$;

-- 7.2 Unallocated Posted Produce Issue Lines (for Kitchen Distribution without double-deduction)
CREATE OR REPLACE FUNCTION public.get_unallocated_produce_issue_lines(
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
  IF NOT public.has_permission('vegetables.distributions.view') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على سندات صرف الخضار والفواكه.';
  END IF;

  RETURN QUERY
  WITH allocated AS (
    SELECT
      dl.stock_issue_line_id AS sil_id,
      SUM(dl.distributed_base_quantity) AS qty_used
    FROM public.produce_kitchen_distribution_lines dl
    JOIN public.produce_kitchen_distributions d ON d.id = dl.distribution_id
    WHERE d.status = 'posted'
    GROUP BY dl.stock_issue_line_id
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
    sil.issued_quantity,
    COALESCE(a.qty_used, 0)::NUMERIC(18, 4),
    GREATEST(sil.issued_quantity - COALESCE(a.qty_used, 0), 0)::NUMERIC(18, 4)
  FROM public.stock_issue_lines sil
  JOIN public.stock_issues si ON si.id = sil.issue_id
  JOIN public.warehouses w ON w.id = si.warehouse_id
  JOIN public.items i ON i.id = sil.item_id
  JOIN public.measure_units u ON u.id = sil.unit_id
  LEFT JOIN public.catering_item_configs cic ON cic.item_id = sil.item_id AND cic.is_active = true
  LEFT JOIN allocated a ON a.sil_id = sil.id
  WHERE si.status = 'posted'
    AND sil.issued_quantity > 0
    AND (p_warehouse_id IS NULL OR si.warehouse_id = p_warehouse_id)
    AND (
      cic.department_scope = 'vegetables'
      OR (cic.id IS NULL AND (w.warehouse_type = 'vegetables' OR si.department_code = 'vegetables'))
    )
    AND sil.issued_quantity > COALESCE(a.qty_used, 0)
  ORDER BY si.issue_date DESC, si.issue_number DESC, sil.line_no ASC;
END;
$$;

-- 7.3 Produce Kitchen Distribution Workflow (Draft -> Submit -> Approve -> Post without double-deduction)
CREATE OR REPLACE FUNCTION public.create_draft_produce_distribution(
  p_distribution_date DATE,
  p_stock_issue_id UUID,
  p_target_kitchen_section TEXT,
  p_meal_type TEXT,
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
  v_issue_status TEXT;
  v_issue_wh_id UUID;
  v_dist_id UUID;
  v_dist_no TEXT;
  v_line JSONB;
  v_idx INT := 0;
  v_sil RECORD;
  v_unit_id UUID;
  v_qty NUMERIC(18, 4);
  v_base_qty NUMERIC(18, 4);
  v_consumed_base NUMERIC(18, 4);
  v_remaining_base NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.distributions.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تسجيل محاضر توزيع الخضار والفواكه للمطبخ.';
  END IF;
  IF p_distribution_date IS NULL OR COALESCE(TRIM(p_target_kitchen_section), '') = '' OR COALESCE(TRIM(p_recipient_name), '') = '' THEN
    RAISE EXCEPTION 'تاريخ التوزيع وقسم المطبخ واسم المستلم حقول مطلوبة.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي محضر التوزيع على صنف واحد على الأقل.';
  END IF;

  SELECT status, warehouse_id INTO v_issue_status, v_issue_wh_id
  FROM public.stock_issues WHERE id = p_stock_issue_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'سند الصرف المخزني غير موجود.'; END IF;
  IF v_issue_status <> 'posted' THEN
    RAISE EXCEPTION 'يجب أن يكون سند الصرف المخزني مرحّلاً قبل توزيعه للمطبخ.';
  END IF;

  PERFORM set_config('nizam.catering_workflow', 'create_authorized', true);
  INSERT INTO public.produce_kitchen_distributions (
    distribution_number, distribution_date, warehouse_id, stock_issue_id,
    target_kitchen_section, meal_type, recipient_name, notes, status,
    created_by, created_by_name
  )
  VALUES (
    '', p_distribution_date, v_issue_wh_id, p_stock_issue_id,
    TRIM(p_target_kitchen_section), COALESCE(NULLIF(TRIM(p_meal_type), ''), 'all_day'),
    TRIM(p_recipient_name), NULLIF(TRIM(COALESCE(p_notes, '')), ''), 'draft',
    v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, distribution_number INTO v_dist_id, v_dist_no;
  PERFORM set_config('nizam.catering_workflow', '', true);

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    SELECT sil.*, i.base_unit_id INTO v_sil
    FROM public.stock_issue_lines sil
    JOIN public.items i ON i.id = sil.item_id
    WHERE sil.id = (v_line->>'stock_issue_line_id')::UUID
      AND sil.issue_id = p_stock_issue_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'سطر الصرف المحدد لا يتبع سند الصرف المرجعي.';
    END IF;

    v_unit_id := COALESCE(NULLIF(TRIM(COALESCE(v_line->>'unit_id', '')), '')::UUID, v_sil.base_unit_id);
    v_qty := (v_line->>'distributed_quantity')::NUMERIC(18, 4);
    v_base_qty := public.convert_item_quantity_to_base(v_sil.item_id, v_unit_id, v_qty);
    v_consumed_base := COALESCE((v_line->>'consumed_base_quantity')::NUMERIC(18, 4), v_base_qty);
    v_remaining_base := COALESCE((v_line->>'remaining_base_quantity')::NUMERIC(18, 4), GREATEST(v_base_qty - v_consumed_base, 0));

    IF v_consumed_base + v_remaining_base > v_base_qty THEN
      RAISE EXCEPTION 'المستهلك والمتبقي في السطر (%) يتجاوز الكمية الموزعة (%).', v_idx, v_base_qty;
    END IF;

    INSERT INTO public.produce_kitchen_distribution_lines (
      distribution_id, line_no, stock_issue_line_id, item_id, unit_id,
      distributed_quantity, distributed_base_quantity, consumed_base_quantity, remaining_base_quantity, notes
    )
    VALUES (
      v_dist_id, v_idx, v_sil.id, v_sil.item_id, v_unit_id,
      v_qty, v_base_qty, v_consumed_base, v_remaining_base, NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_distribution.create', 'produce_kitchen_distributions', v_dist_id, 'vegetables',
          jsonb_build_object('distribution_number', v_dist_no, 'stock_issue_id', p_stock_issue_id, 'lines_count', v_idx));

  RETURN v_dist_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_draft_produce_distribution(
  p_distribution_id UUID,
  p_distribution_date DATE,
  p_stock_issue_id UUID,
  p_target_kitchen_section TEXT,
  p_meal_type TEXT,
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
  v_issue_status TEXT;
  v_issue_wh_id UUID;
  v_line JSONB;
  v_idx INT := 0;
  v_sil RECORD;
  v_unit_id UUID;
  v_qty NUMERIC(18, 4);
  v_base_qty NUMERIC(18, 4);
  v_consumed_base NUMERIC(18, 4);
  v_remaining_base NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.distributions.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل محاضر توزيع الخضار والفواكه للمطبخ.';
  END IF;
  SELECT * INTO v_rec FROM public.produce_kitchen_distributions WHERE id = p_distribution_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التوزيع غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل محضر التوزيع إلا في حالة مسودة أو مرفوض.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط تعديله.';
  END IF;
  IF p_distribution_date IS NULL OR COALESCE(TRIM(p_target_kitchen_section), '') = '' OR COALESCE(TRIM(p_recipient_name), '') = '' THEN
    RAISE EXCEPTION 'تاريخ التوزيع وقسم المطبخ واسم المستلم حقول مطلوبة.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي محضر التوزيع على صنف واحد على الأقل.';
  END IF;

  SELECT status, warehouse_id INTO v_issue_status, v_issue_wh_id
  FROM public.stock_issues WHERE id = p_stock_issue_id;
  IF NOT FOUND OR v_issue_status <> 'posted' THEN
    RAISE EXCEPTION 'يجب أن يكون سند الصرف المخزني المرتبط موجوداً ومرحّلاً.';
  END IF;

  PERFORM set_config('nizam.catering_workflow', 'update_authorized', true);
  UPDATE public.produce_kitchen_distributions
  SET distribution_date = p_distribution_date,
      warehouse_id = v_issue_wh_id,
      stock_issue_id = p_stock_issue_id,
      target_kitchen_section = TRIM(p_target_kitchen_section),
      meal_type = COALESCE(NULLIF(TRIM(p_meal_type), ''), 'all_day'),
      recipient_name = TRIM(p_recipient_name),
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_distribution_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  DELETE FROM public.produce_kitchen_distribution_lines WHERE distribution_id = p_distribution_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    SELECT sil.*, i.base_unit_id INTO v_sil
    FROM public.stock_issue_lines sil
    JOIN public.items i ON i.id = sil.item_id
    WHERE sil.id = (v_line->>'stock_issue_line_id')::UUID
      AND sil.issue_id = p_stock_issue_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'سطر الصرف المحدد لا يتبع سند الصرف المرجعي.';
    END IF;

    v_unit_id := COALESCE(NULLIF(TRIM(COALESCE(v_line->>'unit_id', '')), '')::UUID, v_sil.base_unit_id);
    v_qty := (v_line->>'distributed_quantity')::NUMERIC(18, 4);
    v_base_qty := public.convert_item_quantity_to_base(v_sil.item_id, v_unit_id, v_qty);
    v_consumed_base := COALESCE((v_line->>'consumed_base_quantity')::NUMERIC(18, 4), v_base_qty);
    v_remaining_base := COALESCE((v_line->>'remaining_base_quantity')::NUMERIC(18, 4), GREATEST(v_base_qty - v_consumed_base, 0));

    IF v_consumed_base + v_remaining_base > v_base_qty THEN
      RAISE EXCEPTION 'المستهلك والمتبقي في السطر (%) يتجاوز الكمية الموزعة (%).', v_idx, v_base_qty;
    END IF;

    INSERT INTO public.produce_kitchen_distribution_lines (
      distribution_id, line_no, stock_issue_line_id, item_id, unit_id,
      distributed_quantity, distributed_base_quantity, consumed_base_quantity, remaining_base_quantity, notes
    )
    VALUES (
      p_distribution_id, v_idx, v_sil.id, v_sil.item_id, v_unit_id,
      v_qty, v_base_qty, v_consumed_base, v_remaining_base, NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_distribution.update', 'produce_kitchen_distributions', p_distribution_id, 'vegetables',
          jsonb_build_object('distribution_number', v_rec.distribution_number, 'lines_count', v_idx));
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_produce_distribution(p_distribution_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.distributions.submit') THEN RAISE EXCEPTION 'لا تملك صلاحية إرسال محاضر التوزيع للاعتماد.'; END IF;
  SELECT * INTO v_rec FROM public.produce_kitchen_distributions WHERE id = p_distribution_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التوزيع غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN RAISE EXCEPTION 'يمكن الإرسال من حالة مسودة أو مرفوض فقط.'; END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط إرساله.'; END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.produce_kitchen_distributions
  SET status = 'pending_approval', submitted_by = v_actor.actor_id, submitted_at = now(), rejection_reason = NULL
  WHERE id = p_distribution_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_distribution.submit', 'produce_kitchen_distributions', p_distribution_id, 'vegetables',
          jsonb_build_object('distribution_number', v_rec.distribution_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_produce_distribution(p_distribution_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.distributions.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية اعتماد توزيع الخضار للمطبخ.'; END IF;
  SELECT * INTO v_rec FROM public.produce_kitchen_distributions WHERE id = p_distribution_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التوزيع غير موجود.'; END IF;
  IF v_rec.status <> 'pending_approval' THEN RAISE EXCEPTION 'يمكن اعتماد المحاضر المرسلة للاعتماد فقط.'; END IF;
  IF v_rec.created_by = v_actor.actor_id THEN RAISE EXCEPTION 'لا يسمح لمنشئ المحضر باعتماده بنفسه (فصل المهام).'; END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.produce_kitchen_distributions
  SET status = 'approved', approved_by = v_actor.actor_id, approved_by_name = v_actor.actor_name, approved_at = now()
  WHERE id = p_distribution_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_distribution.approve', 'produce_kitchen_distributions', p_distribution_id, 'vegetables',
          jsonb_build_object('distribution_number', v_rec.distribution_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_produce_distribution(p_distribution_id UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD; v_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.distributions.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية رفض محاضر التوزيع.'; END IF;
  v_reason := TRIM(COALESCE(p_reason, ''));
  IF v_reason = '' THEN RAISE EXCEPTION 'يجب توضيح سبب الرفض.'; END IF;
  SELECT * INTO v_rec FROM public.produce_kitchen_distributions WHERE id = p_distribution_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التوزيع غير موجود.'; END IF;
  IF v_rec.status NOT IN ('pending_approval', 'approved') THEN RAISE EXCEPTION 'لا يمكن رفض المحضر في حالته الحالية.'; END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.produce_kitchen_distributions
  SET status = 'rejected', rejected_by = v_actor.actor_id, rejected_at = now(), rejection_reason = v_reason
  WHERE id = p_distribution_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_distribution.reject', 'produce_kitchen_distributions', p_distribution_id, 'vegetables',
          jsonb_build_object('distribution_number', v_rec.distribution_number, 'reason', v_reason));
END;
$$;

-- Post Produce Distribution: Checks stock_issue_line allocation; NEVER deducts warehouse_stock again!
CREATE OR REPLACE FUNCTION public.post_produce_distribution(p_distribution_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_issue_status TEXT;
  v_line RECORD;
  v_sil RECORD;
  v_already NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.distributions.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل محاضر توزيع الخضار للمطبخ.';
  END IF;

  SELECT * INTO v_rec FROM public.produce_kitchen_distributions WHERE id = p_distribution_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التوزيع غير موجود.'; END IF;
  IF v_rec.status = 'posted' THEN RAISE EXCEPTION 'تم ترحيل محضر التوزيع مسبقاً.'; END IF;
  IF v_rec.status <> 'approved' THEN RAISE EXCEPTION 'يجب اعتماد محضر التوزيع قبل ترحيله.'; END IF;

  SELECT status INTO v_issue_status FROM public.stock_issues WHERE id = v_rec.stock_issue_id;
  IF NOT FOUND OR v_issue_status <> 'posted' THEN
    RAISE EXCEPTION 'سند الصرف المرتبط غير مرحّل.';
  END IF;

  FOR v_line IN
    SELECT * FROM public.produce_kitchen_distribution_lines WHERE distribution_id = p_distribution_id ORDER BY stock_issue_line_id ASC, line_no ASC
  LOOP
    SELECT * INTO v_sil FROM public.stock_issue_lines WHERE id = v_line.stock_issue_line_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'سطر سند الصرف المرتبط غير موجود.'; END IF;

    SELECT COALESCE(SUM(dl.distributed_base_quantity), 0)
    INTO v_already
    FROM public.produce_kitchen_distribution_lines dl
    JOIN public.produce_kitchen_distributions d ON d.id = dl.distribution_id
    WHERE dl.stock_issue_line_id = v_line.stock_issue_line_id
      AND d.status = 'posted';

    IF v_already + v_line.distributed_base_quantity > v_sil.issued_quantity THEN
      RAISE EXCEPTION 'الكمية الموزعة (%) تتجاوز المتاح من سند الصرف (%).', v_already + v_line.distributed_base_quantity, v_sil.issued_quantity;
    END IF;
  END LOOP;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.produce_kitchen_distributions
  SET status = 'posted', posted_by = v_actor.actor_id, posted_at = now()
  WHERE id = p_distribution_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_distribution.post', 'produce_kitchen_distributions', p_distribution_id, 'vegetables',
          jsonb_build_object('distribution_number', v_rec.distribution_number, 'stock_issue_id', v_rec.stock_issue_id, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

-- 7.4 Produce Spoilage & Wastage Workflow
CREATE OR REPLACE FUNCTION public.create_draft_produce_spoilage(
  p_spoilage_date DATE,
  p_spoilage_scope TEXT,
  p_warehouse_id UUID,
  p_distribution_id UUID,
  p_spoilage_cause TEXT,
  p_cause_details TEXT,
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
  v_wh_id UUID := NULL;
  v_wh_active BOOLEAN := false;
  v_dist_status TEXT;
  v_dist_wh_id UUID;
  v_sp_id UUID;
  v_sp_no TEXT;
  v_line JSONB;
  v_idx INT := 0;
  v_dline RECORD;
  v_item_id UUID;
  v_unit_id UUID;
  v_qty NUMERIC(18, 4);
  v_base_qty NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.spoilage.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تسجيل محاضر التالف والهالك للخضار والفواكه.';
  END IF;
  IF p_spoilage_date IS NULL OR COALESCE(TRIM(p_cause_details), '') = '' THEN
    RAISE EXCEPTION 'التاريخ وتفاصيل سبب التلف/الهالك حقول مطلوبة.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي محضر التالف والهالك على سطر واحد على الأقل.';
  END IF;

  IF p_spoilage_scope = 'warehouse_stock' THEN
    SELECT id, is_active INTO v_wh_id, v_wh_active FROM public.warehouses WHERE id = p_warehouse_id;
    IF NOT FOUND OR NOT v_wh_active THEN
      RAISE EXCEPTION 'المستودع المحدد غير موجود أو موقوف.';
    END IF;
  ELSIF p_spoilage_scope = 'kitchen_distribution' THEN
    IF p_distribution_id IS NULL THEN
      RAISE EXCEPTION 'يجب تحديد محضر التوزيع للمطبخ عند تسجيل هالك المطبخ.';
    END IF;
    SELECT status, warehouse_id INTO v_dist_status, v_dist_wh_id
    FROM public.produce_kitchen_distributions WHERE id = p_distribution_id;
    IF NOT FOUND OR v_dist_status <> 'posted' THEN
      RAISE EXCEPTION 'محضر التوزيع للمطبخ غير موجود أو غير مرحّل.';
    END IF;
    v_wh_id := v_dist_wh_id;
  ELSE
    RAISE EXCEPTION 'نطاق التلف/الهالك غير صالح.';
  END IF;

  PERFORM set_config('nizam.catering_workflow', 'create_authorized', true);
  INSERT INTO public.produce_spoilage_reports (
    spoilage_number, spoilage_date, spoilage_scope, warehouse_id, distribution_id,
    spoilage_cause, cause_details, notes, status, created_by, created_by_name
  )
  VALUES (
    '', p_spoilage_date, p_spoilage_scope, v_wh_id,
    CASE WHEN p_spoilage_scope = 'kitchen_distribution' THEN p_distribution_id ELSE NULL END,
    p_spoilage_cause, TRIM(p_cause_details), NULLIF(TRIM(COALESCE(p_notes, '')), ''),
    'draft', v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, spoilage_number INTO v_sp_id, v_sp_no;
  PERFORM set_config('nizam.catering_workflow', '', true);

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    v_qty := (v_line->>'quantity')::NUMERIC(18, 4);
    IF COALESCE(v_qty, 0) <= 0 THEN
      RAISE EXCEPTION 'كمية التلف في السطر (%) يجب أن تكون أكبر من صفر.', v_idx;
    END IF;

    IF p_spoilage_scope = 'kitchen_distribution' THEN
      SELECT * INTO v_dline FROM public.produce_kitchen_distribution_lines
      WHERE id = (v_line->>'distribution_line_id')::UUID AND distribution_id = p_distribution_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'سطر التوزيع لا يتبع المحضر المحدد.'; END IF;
      v_item_id := v_dline.item_id;
      v_unit_id := COALESCE(NULLIF(TRIM(COALESCE(v_line->>'unit_id', '')), '')::UUID, v_dline.unit_id);
      v_base_qty := public.convert_item_quantity_to_base(v_item_id, v_unit_id, v_qty);
      IF v_base_qty > v_dline.distributed_base_quantity THEN
        RAISE EXCEPTION 'كمية الهالك (%) تتجاوز الكمية الموزعة (%).', v_base_qty, v_dline.distributed_base_quantity;
      END IF;
      INSERT INTO public.produce_spoilage_lines (
        spoilage_id, line_no, distribution_line_id, item_id, unit_id, quantity, base_quantity, notes
      )
      VALUES (v_sp_id, v_idx, v_dline.id, v_item_id, v_unit_id, v_qty, v_base_qty, NULLIF(TRIM(COALESCE(v_line->>'notes', '')), ''));
    ELSE
      v_item_id := (v_line->>'item_id')::UUID;
      v_unit_id := (v_line->>'unit_id')::UUID;
      v_base_qty := public.convert_item_quantity_to_base(v_item_id, v_unit_id, v_qty);
      INSERT INTO public.produce_spoilage_lines (
        spoilage_id, line_no, distribution_line_id, item_id, unit_id, quantity, base_quantity, notes
      )
      VALUES (v_sp_id, v_idx, NULL, v_item_id, v_unit_id, v_qty, v_base_qty, NULLIF(TRIM(COALESCE(v_line->>'notes', '')), ''));
    END IF;
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_spoilage.create', 'produce_spoilage_reports', v_sp_id, 'vegetables',
          jsonb_build_object('spoilage_number', v_sp_no, 'spoilage_scope', p_spoilage_scope, 'lines_count', v_idx));

  RETURN v_sp_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_draft_produce_spoilage(
  p_spoilage_id UUID,
  p_spoilage_date DATE,
  p_spoilage_scope TEXT,
  p_warehouse_id UUID,
  p_distribution_id UUID,
  p_spoilage_cause TEXT,
  p_cause_details TEXT,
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
  v_wh_id UUID := NULL;
  v_wh_active BOOLEAN := false;
  v_dist_status TEXT;
  v_dist_wh_id UUID;
  v_line JSONB;
  v_idx INT := 0;
  v_dline RECORD;
  v_item_id UUID;
  v_unit_id UUID;
  v_qty NUMERIC(18, 4);
  v_base_qty NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.spoilage.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل محاضر التالف والهالك للخضار والفواكه.';
  END IF;
  SELECT * INTO v_rec FROM public.produce_spoilage_reports WHERE id = p_spoilage_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التالف والهالك غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل محضر التالف والهالك إلا في حالة مسودة أو مرفوض.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط تعديله.';
  END IF;
  IF p_spoilage_date IS NULL OR COALESCE(TRIM(p_cause_details), '') = '' THEN
    RAISE EXCEPTION 'التاريخ وتفاصيل سبب التلف/الهالك حقول مطلوبة.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي محضر التالف والهالك على سطر واحد على الأقل.';
  END IF;

  IF p_spoilage_scope = 'warehouse_stock' THEN
    SELECT id, is_active INTO v_wh_id, v_wh_active FROM public.warehouses WHERE id = p_warehouse_id;
    IF NOT FOUND OR NOT v_wh_active THEN
      RAISE EXCEPTION 'المستودع المحدد غير موجود أو موقوف.';
    END IF;
  ELSIF p_spoilage_scope = 'kitchen_distribution' THEN
    IF p_distribution_id IS NULL THEN
      RAISE EXCEPTION 'يجب تحديد محضر التوزيع للمطبخ عند تسجيل هالك المطبخ.';
    END IF;
    SELECT status, warehouse_id INTO v_dist_status, v_dist_wh_id
    FROM public.produce_kitchen_distributions WHERE id = p_distribution_id;
    IF NOT FOUND OR v_dist_status <> 'posted' THEN
      RAISE EXCEPTION 'محضر التوزيع للمطبخ غير موجود أو غير مرحّل.';
    END IF;
    v_wh_id := v_dist_wh_id;
  ELSE
    RAISE EXCEPTION 'نطاق التلف/الهالك غير صالح.';
  END IF;

  PERFORM set_config('nizam.catering_workflow', 'update_authorized', true);
  UPDATE public.produce_spoilage_reports
  SET spoilage_date = p_spoilage_date,
      spoilage_scope = p_spoilage_scope,
      warehouse_id = v_wh_id,
      distribution_id = CASE WHEN p_spoilage_scope = 'kitchen_distribution' THEN p_distribution_id ELSE NULL END,
      spoilage_cause = p_spoilage_cause,
      cause_details = TRIM(p_cause_details),
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_spoilage_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  DELETE FROM public.produce_spoilage_lines WHERE spoilage_id = p_spoilage_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    v_qty := (v_line->>'quantity')::NUMERIC(18, 4);
    IF COALESCE(v_qty, 0) <= 0 THEN
      RAISE EXCEPTION 'كمية التلف في السطر (%) يجب أن تكون أكبر من صفر.', v_idx;
    END IF;

    IF p_spoilage_scope = 'kitchen_distribution' THEN
      SELECT * INTO v_dline FROM public.produce_kitchen_distribution_lines
      WHERE id = (v_line->>'distribution_line_id')::UUID AND distribution_id = p_distribution_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'سطر التوزيع لا يتبع المحضر المحدد.'; END IF;
      v_item_id := v_dline.item_id;
      v_unit_id := COALESCE(NULLIF(TRIM(COALESCE(v_line->>'unit_id', '')), '')::UUID, v_dline.unit_id);
      v_base_qty := public.convert_item_quantity_to_base(v_item_id, v_unit_id, v_qty);
      IF v_base_qty > v_dline.distributed_base_quantity THEN
        RAISE EXCEPTION 'كمية الهالك (%) تتجاوز الكمية الموزعة (%).', v_base_qty, v_dline.distributed_base_quantity;
      END IF;
      INSERT INTO public.produce_spoilage_lines (
        spoilage_id, line_no, distribution_line_id, item_id, unit_id, quantity, base_quantity, notes
      )
      VALUES (p_spoilage_id, v_idx, v_dline.id, v_item_id, v_unit_id, v_qty, v_base_qty, NULLIF(TRIM(COALESCE(v_line->>'notes', '')), ''));
    ELSE
      v_item_id := (v_line->>'item_id')::UUID;
      v_unit_id := (v_line->>'unit_id')::UUID;
      v_base_qty := public.convert_item_quantity_to_base(v_item_id, v_unit_id, v_qty);
      INSERT INTO public.produce_spoilage_lines (
        spoilage_id, line_no, distribution_line_id, item_id, unit_id, quantity, base_quantity, notes
      )
      VALUES (p_spoilage_id, v_idx, NULL, v_item_id, v_unit_id, v_qty, v_base_qty, NULLIF(TRIM(COALESCE(v_line->>'notes', '')), ''));
    END IF;
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_spoilage.update', 'produce_spoilage_reports', p_spoilage_id, 'vegetables',
          jsonb_build_object('spoilage_number', v_rec.spoilage_number, 'lines_count', v_idx));
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_produce_spoilage(p_spoilage_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.spoilage.submit') THEN RAISE EXCEPTION 'لا تملك صلاحية إرسال محاضر التالف والهالك.'; END IF;
  SELECT * INTO v_rec FROM public.produce_spoilage_reports WHERE id = p_spoilage_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التالف والهالك غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN RAISE EXCEPTION 'يمكن الإرسال من حالة مسودة أو مرفوض فقط.'; END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط إرساله.'; END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.produce_spoilage_reports
  SET status = 'pending_approval', submitted_by = v_actor.actor_id, submitted_at = now(), rejection_reason = NULL
  WHERE id = p_spoilage_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_spoilage.submit', 'produce_spoilage_reports', p_spoilage_id, 'vegetables',
          jsonb_build_object('spoilage_number', v_rec.spoilage_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_produce_spoilage(p_spoilage_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.spoilage.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية اعتماد محاضر التالف والهالك.'; END IF;
  SELECT * INTO v_rec FROM public.produce_spoilage_reports WHERE id = p_spoilage_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التالف والهالك غير موجود.'; END IF;
  IF v_rec.status <> 'pending_approval' THEN RAISE EXCEPTION 'يمكن اعتماد المحاضر المرسلة للاعتماد فقط.'; END IF;
  IF v_rec.created_by = v_actor.actor_id THEN RAISE EXCEPTION 'لا يسمح لمنشئ المحضر باعتماده بنفسه (فصل المهام).'; END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.produce_spoilage_reports
  SET status = 'approved', approved_by = v_actor.actor_id, approved_by_name = v_actor.actor_name, approved_at = now()
  WHERE id = p_spoilage_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_spoilage.approve', 'produce_spoilage_reports', p_spoilage_id, 'vegetables',
          jsonb_build_object('spoilage_number', v_rec.spoilage_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_produce_spoilage(p_spoilage_id UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor RECORD; v_rec RECORD; v_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.spoilage.approve') THEN RAISE EXCEPTION 'لا تملك صلاحية رفض محاضر التالف والهالك.'; END IF;
  v_reason := TRIM(COALESCE(p_reason, ''));
  IF v_reason = '' THEN RAISE EXCEPTION 'يجب توضيح سبب الرفض.'; END IF;
  SELECT * INTO v_rec FROM public.produce_spoilage_reports WHERE id = p_spoilage_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التالف والهالك غير موجود.'; END IF;
  IF v_rec.status NOT IN ('pending_approval', 'approved') THEN RAISE EXCEPTION 'لا يمكن رفض المحضر في حالته الحالية.'; END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.produce_spoilage_reports
  SET status = 'rejected', rejected_by = v_actor.actor_id, rejected_at = now(), rejection_reason = v_reason
  WHERE id = p_spoilage_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_spoilage.reject', 'produce_spoilage_reports', p_spoilage_id, 'vegetables',
          jsonb_build_object('spoilage_number', v_rec.spoilage_number, 'reason', v_reason));
END;
$$;

CREATE OR REPLACE FUNCTION public.post_produce_spoilage(p_spoilage_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_line RECORD;
  v_base_unit_id UUID;
  v_ws_id UUID := NULL;
  v_before NUMERIC(18, 4) := 0;
  v_after NUMERIC(18, 4);
  v_mov_id UUID;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('vegetables.spoilage.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل محاضر التالف والهالك.';
  END IF;

  SELECT * INTO v_rec FROM public.produce_spoilage_reports WHERE id = p_spoilage_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التالف والهالك غير موجود.'; END IF;
  IF v_rec.status = 'posted' THEN RAISE EXCEPTION 'تم ترحيل محضر التالف والهالك مسبقاً.'; END IF;
  IF v_rec.status <> 'approved' THEN RAISE EXCEPTION 'يجب اعتماد المحضر قبل الترحيل.'; END IF;

  IF v_rec.spoilage_scope = 'warehouse_stock' THEN
    PERFORM set_config('nizam.stock_tx', 'authorized', true);
  END IF;

  FOR v_line IN
    SELECT * FROM public.produce_spoilage_lines WHERE spoilage_id = p_spoilage_id ORDER BY item_id ASC, line_no ASC
  LOOP
    IF v_rec.spoilage_scope = 'warehouse_stock' THEN
      v_ws_id := NULL;
      v_before := 0;
      SELECT id, quantity_on_hand INTO v_ws_id, v_before
      FROM public.warehouse_stock
      WHERE warehouse_id = v_rec.warehouse_id AND item_id = v_line.item_id
      FOR UPDATE;
      v_before := COALESCE(v_before, 0);
      IF v_ws_id IS NULL OR v_before < v_line.base_quantity THEN
        RAISE EXCEPTION 'رصيد المستودع (%) أقل من كمية التلف المسجلة (%).', v_before, v_line.base_quantity;
      END IF;
      v_after := v_before - v_line.base_quantity;
      SELECT base_unit_id INTO v_base_unit_id FROM public.items WHERE id = v_line.item_id;

      UPDATE public.warehouse_stock SET quantity_on_hand = v_after, last_movement_at = now() WHERE id = v_ws_id;

      INSERT INTO public.stock_movements (
        movement_number, item_id, warehouse_id, movement_type,
        document_type, document_id, source_line_id, document_number,
        unit_id, quantity, signed_quantity, unit_cost, total_cost,
        balance_before, balance_after, movement_date, created_by, created_by_name
      )
      VALUES (
        '', v_line.item_id, v_rec.warehouse_id, 'adjustment_out',
        'produce_spoilage_report', v_rec.id, v_line.id, v_rec.spoilage_number,
        v_base_unit_id, v_line.base_quantity, -v_line.base_quantity, NULL, NULL,
        v_before, v_after, v_rec.spoilage_date, v_actor.actor_id, v_actor.actor_name
      )
      RETURNING id INTO v_mov_id;

      UPDATE public.produce_spoilage_lines SET stock_movement_id = v_mov_id WHERE id = v_line.id;
    END IF;
    -- For kitchen_distribution scope, warehouse_stock was ALREADY deducted on stock_issue; do NOT double-deduct!
  END LOOP;

  IF v_rec.spoilage_scope = 'warehouse_stock' THEN
    PERFORM set_config('nizam.stock_tx', '', true);
  END IF;

  PERFORM set_config('nizam.catering_workflow', 'workflow_authorized', true);
  UPDATE public.produce_spoilage_reports
  SET status = 'posted', posted_by = v_actor.actor_id, posted_at = now()
  WHERE id = p_spoilage_id;
  PERFORM set_config('nizam.catering_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'produce_spoilage.post', 'produce_spoilage_reports', p_spoilage_id, 'vegetables',
          jsonb_build_object('spoilage_number', v_rec.spoilage_number, 'spoilage_scope', v_rec.spoilage_scope, 'total_base_quantity', v_rec.total_spoilage_base_quantity, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

-- ============================================================================
-- 8. Reporting RPCs (All column references explicitly qualified; cost gated for admin/accountant)
-- ============================================================================
-- 8.1 Catering Planned vs Requested vs Issued vs Consumed + Deficit/Surplus + Costs
CREATE OR REPLACE FUNCTION public.rpt_catering_consumption_summary(
  p_warehouse_id UUID DEFAULT NULL,
  p_item_id UUID DEFAULT NULL,
  p_from_date DATE DEFAULT NULL,
  p_to_date DATE DEFAULT NULL
)
RETURNS TABLE (
  item_id UUID,
  item_code TEXT,
  item_name_ar TEXT,
  base_unit_name_ar TEXT,
  planned_quantity NUMERIC(18, 4),
  requested_quantity NUMERIC(18, 4),
  issued_quantity NUMERIC(18, 4),
  actual_consumed_quantity NUMERIC(18, 4),
  kitchen_remaining_quantity NUMERIC(18, 4),
  kitchen_wastage_quantity NUMERIC(18, 4),
  variance_quantity NUMERIC(18, 4),
  latest_unit_cost NUMERIC(18, 4),
  estimated_consumed_cost NUMERIC(18, 4)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_can_see_cost BOOLEAN;
BEGIN
  IF NOT public.has_permission('catering.reports.view') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على تقارير التموين الغذائي.';
  END IF;

  v_can_see_cost := public.is_admin() OR public.current_user_role() = 'accountant';

  RETURN QUERY
  WITH req_agg AS (
    SELECT
      csrl.item_id AS r_item_id,
      SUM(COALESCE(csrl.planned_base_quantity, csrl.requested_base_quantity)) AS qty_planned,
      SUM(csrl.requested_base_quantity) AS qty_requested
    FROM public.catering_supply_request_lines csrl
    JOIN public.catering_supply_requests csr ON csr.id = csrl.request_id
    WHERE csr.status = 'approved'
      AND (p_warehouse_id IS NULL OR csr.warehouse_id = p_warehouse_id)
      AND (p_item_id IS NULL OR csrl.item_id = p_item_id)
      AND (p_from_date IS NULL OR csr.request_date >= p_from_date)
      AND (p_to_date IS NULL OR csr.request_date <= p_to_date)
    GROUP BY csrl.item_id
  ),
  iss_agg AS (
    SELECT
      sil.item_id AS i_item_id,
      SUM(sil.issued_quantity) AS qty_issued
    FROM public.stock_issue_lines sil
    JOIN public.stock_issues si ON si.id = sil.issue_id
    JOIN public.warehouses w ON w.id = si.warehouse_id
    LEFT JOIN public.catering_item_configs cic ON cic.item_id = sil.item_id AND cic.is_active = true
    WHERE si.status = 'posted'
      AND (cic.department_scope = 'catering' OR (cic.id IS NULL AND (w.warehouse_type = 'catering' OR si.department_code = 'catering')))
      AND (p_warehouse_id IS NULL OR si.warehouse_id = p_warehouse_id)
      AND (p_item_id IS NULL OR sil.item_id = p_item_id)
      AND (p_from_date IS NULL OR si.issue_date >= p_from_date)
      AND (p_to_date IS NULL OR si.issue_date <= p_to_date)
    GROUP BY sil.item_id
  ),
  cons_agg AS (
    SELECT
      ccl.item_id AS c_item_id,
      SUM(ccl.actual_consumed_base_quantity) AS qty_consumed,
      SUM(ccl.remaining_base_quantity) AS qty_remaining,
      SUM(ccl.wastage_base_quantity) AS qty_wasted,
      SUM(ccl.plan_variance_base_quantity) AS qty_variance
    FROM public.catering_consumption_lines ccl
    JOIN public.catering_consumption_logs ccl_hdr ON ccl_hdr.id = ccl.consumption_id
    WHERE ccl_hdr.status = 'posted'
      AND (p_warehouse_id IS NULL OR ccl_hdr.warehouse_id = p_warehouse_id)
      AND (p_item_id IS NULL OR ccl.item_id = p_item_id)
      AND (p_from_date IS NULL OR ccl_hdr.consumption_date >= p_from_date)
      AND (p_to_date IS NULL OR ccl_hdr.consumption_date <= p_to_date)
    GROUP BY ccl.item_id
  ),
  latest_cost AS (
    SELECT DISTINCT ON (srl.item_id)
      srl.item_id AS lc_item_id,
      srl.unit_cost
    FROM public.stock_receipt_lines srl
    JOIN public.stock_receipts sr ON sr.id = srl.receipt_id
    WHERE sr.status = 'posted' AND srl.unit_cost IS NOT NULL
    ORDER BY srl.item_id, sr.receipt_date DESC, sr.created_at DESC
  ),
  all_items AS (
    SELECT ra.r_item_id AS k_item_id FROM req_agg ra
    UNION
    SELECT ia.i_item_id AS k_item_id FROM iss_agg ia
    UNION
    SELECT ca.c_item_id AS k_item_id FROM cons_agg ca
  )
  SELECT
    i.id,
    i.code,
    i.name_ar,
    u.name_ar,
    COALESCE(ra.qty_planned, 0)::NUMERIC(18, 4),
    COALESCE(ra.qty_requested, 0)::NUMERIC(18, 4),
    COALESCE(ia.qty_issued, 0)::NUMERIC(18, 4),
    COALESCE(ca.qty_consumed, 0)::NUMERIC(18, 4),
    COALESCE(ca.qty_remaining, 0)::NUMERIC(18, 4),
    COALESCE(ca.qty_wasted, 0)::NUMERIC(18, 4),
    COALESCE(ca.qty_variance, 0)::NUMERIC(18, 4),
    CASE WHEN v_can_see_cost THEN lc.unit_cost ELSE NULL END,
    CASE WHEN v_can_see_cost AND lc.unit_cost IS NOT NULL THEN ROUND(COALESCE(ca.qty_consumed, 0) * lc.unit_cost, 4) ELSE NULL END
  FROM all_items ai
  JOIN public.items i ON i.id = ai.k_item_id
  JOIN public.measure_units u ON u.id = i.base_unit_id
  LEFT JOIN req_agg ra ON ra.r_item_id = i.id
  LEFT JOIN iss_agg ia ON ia.i_item_id = i.id
  LEFT JOIN cons_agg ca ON ca.c_item_id = i.id
  LEFT JOIN latest_cost lc ON lc.lc_item_id = i.id
  ORDER BY i.code ASC;
END;
$$;

-- 8.2 Vegetables & Fruits Comprehensive Report (Inbound, Accepted/Rejected, Distribution, Spoilage, Remaining Stock)
CREATE OR REPLACE FUNCTION public.rpt_produce_operations_summary(
  p_warehouse_id UUID DEFAULT NULL,
  p_item_id UUID DEFAULT NULL,
  p_from_date DATE DEFAULT NULL,
  p_to_date DATE DEFAULT NULL
)
RETURNS TABLE (
  item_id UUID,
  item_code TEXT,
  item_name_ar TEXT,
  base_unit_name_ar TEXT,
  received_quantity NUMERIC(18, 4),
  accepted_quantity NUMERIC(18, 4),
  rejected_quantity NUMERIC(18, 4),
  distributed_quantity NUMERIC(18, 4),
  consumed_quantity NUMERIC(18, 4),
  warehouse_spoilage_quantity NUMERIC(18, 4),
  kitchen_wastage_quantity NUMERIC(18, 4),
  current_warehouse_balance NUMERIC(18, 4),
  accepted_total_cost NUMERIC(18, 4)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_can_see_cost BOOLEAN;
BEGIN
  IF NOT public.has_permission('vegetables.reports.view') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على تقارير الخضار والفواكه.';
  END IF;

  v_can_see_cost := public.is_admin() OR public.current_user_role() = 'accountant';

  RETURN QUERY
  WITH intake_agg AS (
    SELECT
      pil.item_id AS i_item_id,
      SUM(pil.received_base_quantity) AS qty_rec,
      SUM(pil.accepted_base_quantity) AS qty_acc,
      SUM(pil.rejected_base_quantity) AS qty_rej,
      SUM(COALESCE(pil.accepted_line_total, 0)) FILTER (WHERE pil.accepted_line_total IS NOT NULL) AS cost_acc
    FROM public.produce_daily_intake_lines pil
    JOIN public.produce_daily_intakes pi ON pi.id = pil.intake_id
    WHERE pi.status = 'posted'
      AND (p_warehouse_id IS NULL OR pi.warehouse_id = p_warehouse_id)
      AND (p_item_id IS NULL OR pil.item_id = p_item_id)
      AND (p_from_date IS NULL OR pi.intake_date >= p_from_date)
      AND (p_to_date IS NULL OR pi.intake_date <= p_to_date)
    GROUP BY pil.item_id
  ),
  dist_agg AS (
    SELECT
      pdl.item_id AS d_item_id,
      SUM(pdl.distributed_base_quantity) AS qty_dist,
      SUM(pdl.consumed_base_quantity) AS qty_cons
    FROM public.produce_kitchen_distribution_lines pdl
    JOIN public.produce_kitchen_distributions pkd ON pkd.id = pdl.distribution_id
    WHERE pkd.status = 'posted'
      AND (p_warehouse_id IS NULL OR pkd.warehouse_id = p_warehouse_id)
      AND (p_item_id IS NULL OR pdl.item_id = p_item_id)
      AND (p_from_date IS NULL OR pkd.distribution_date >= p_from_date)
      AND (p_to_date IS NULL OR pkd.distribution_date <= p_to_date)
    GROUP BY pdl.item_id
  ),
  spoil_agg AS (
    SELECT
      psl.item_id AS s_item_id,
      SUM(CASE WHEN psr.spoilage_scope = 'warehouse_stock' THEN psl.base_quantity ELSE 0 END) AS qty_wh_spoil,
      SUM(CASE WHEN psr.spoilage_scope = 'kitchen_distribution' THEN psl.base_quantity ELSE 0 END) AS qty_kit_waste
    FROM public.produce_spoilage_lines psl
    JOIN public.produce_spoilage_reports psr ON psr.id = psl.spoilage_id
    WHERE psr.status = 'posted'
      AND (p_warehouse_id IS NULL OR psr.warehouse_id = p_warehouse_id)
      AND (p_item_id IS NULL OR psl.item_id = p_item_id)
      AND (p_from_date IS NULL OR psr.spoilage_date >= p_from_date)
      AND (p_to_date IS NULL OR psr.spoilage_date <= p_to_date)
    GROUP BY psl.item_id
  ),
  bal_agg AS (
    SELECT
      ws.item_id AS b_item_id,
      SUM(ws.quantity_on_hand) AS qty_bal
    FROM public.warehouse_stock ws
    JOIN public.warehouses w ON w.id = ws.warehouse_id
    LEFT JOIN public.catering_item_configs cic ON cic.item_id = ws.item_id
    WHERE w.is_active = true
      AND (p_warehouse_id IS NULL OR ws.warehouse_id = p_warehouse_id)
      AND (p_item_id IS NULL OR ws.item_id = p_item_id)
      AND (cic.department_scope = 'vegetables' OR w.warehouse_type = 'vegetables')
    GROUP BY ws.item_id
  ),
  all_items AS (
    SELECT ia.i_item_id AS k_item_id FROM intake_agg ia
    UNION
    SELECT da.d_item_id AS k_item_id FROM dist_agg da
    UNION
    SELECT sa.s_item_id AS k_item_id FROM spoil_agg sa
    UNION
    SELECT ba.b_item_id AS k_item_id FROM bal_agg ba
  )
  SELECT
    i.id,
    i.code,
    i.name_ar,
    u.name_ar,
    COALESCE(ia.qty_rec, 0)::NUMERIC(18, 4),
    COALESCE(ia.qty_acc, 0)::NUMERIC(18, 4),
    COALESCE(ia.qty_rej, 0)::NUMERIC(18, 4),
    COALESCE(da.qty_dist, 0)::NUMERIC(18, 4),
    COALESCE(da.qty_cons, 0)::NUMERIC(18, 4),
    COALESCE(sa.qty_wh_spoil, 0)::NUMERIC(18, 4),
    COALESCE(sa.qty_kit_waste, 0)::NUMERIC(18, 4),
    COALESCE(ba.qty_bal, 0)::NUMERIC(18, 4),
    CASE WHEN v_can_see_cost THEN ia.cost_acc ELSE NULL END
  FROM all_items ai
  JOIN public.items i ON i.id = ai.k_item_id
  JOIN public.measure_units u ON u.id = i.base_unit_id
  LEFT JOIN intake_agg ia ON ia.i_item_id = i.id
  LEFT JOIN dist_agg da ON da.d_item_id = i.id
  LEFT JOIN spoil_agg sa ON sa.s_item_id = i.id
  LEFT JOIN bal_agg ba ON ba.b_item_id = i.id
  ORDER BY i.code ASC;
END;
$$;

-- ============================================================================
-- 9. Enable RLS, Policies & Explicit Least-Privilege Grants
-- ============================================================================
ALTER TABLE public.catering_item_configs             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_unit_conversions             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catering_meal_plans               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catering_meal_plan_lines          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catering_supply_requests          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catering_supply_request_lines     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catering_consumption_logs         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catering_consumption_lines        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.produce_daily_intakes             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.produce_daily_intake_lines        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.produce_kitchen_distributions     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.produce_kitchen_distribution_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.produce_spoilage_reports          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.produce_spoilage_lines            ENABLE ROW LEVEL SECURITY;

-- Policies: Catalog & Conversions
CREATE POLICY "Catering and produce viewers read configs" ON public.catering_item_configs
  FOR SELECT TO authenticated
  USING (public.has_permission('catering.view') OR public.has_permission('vegetables.view') OR public.is_admin());

CREATE POLICY "Catering and produce managers manage configs" ON public.catering_item_configs
  FOR ALL TO authenticated
  USING (
    (department_scope = 'catering' AND public.has_permission('catering.catalog.manage'))
    OR (department_scope = 'vegetables' AND public.has_permission('vegetables.catalog.manage'))
    OR public.is_admin()
  )
  WITH CHECK (
    (department_scope = 'catering' AND public.has_permission('catering.catalog.manage'))
    OR (department_scope = 'vegetables' AND public.has_permission('vegetables.catalog.manage'))
    OR public.is_admin()
  );

CREATE POLICY "Authenticated users read unit conversions" ON public.item_unit_conversions
  FOR SELECT TO authenticated
  USING (public.has_permission('catering.view') OR public.has_permission('vegetables.view') OR public.has_permission('inventory.warehouses.view') OR public.is_admin());

CREATE POLICY "Catalog managers manage unit conversions" ON public.item_unit_conversions
  FOR ALL TO authenticated
  USING (public.has_permission('catering.catalog.manage') OR public.has_permission('vegetables.catalog.manage') OR public.has_permission('inventory.items.manage') OR public.is_admin())
  WITH CHECK (public.has_permission('catering.catalog.manage') OR public.has_permission('vegetables.catalog.manage') OR public.has_permission('inventory.items.manage') OR public.is_admin());

-- Meal Plans Policies
CREATE POLICY "Catering viewers read meal plans" ON public.catering_meal_plans
  FOR SELECT TO authenticated USING (public.has_permission('catering.view') OR public.is_admin());
CREATE POLICY "Plan managers manage meal plans" ON public.catering_meal_plans
  FOR ALL TO authenticated USING (public.has_permission('catering.plans.manage') OR public.is_admin())
  WITH CHECK (public.has_permission('catering.plans.manage') OR public.is_admin());

CREATE POLICY "Catering viewers read meal plan lines" ON public.catering_meal_plan_lines
  FOR SELECT TO authenticated USING (public.has_permission('catering.view') OR public.is_admin());
CREATE POLICY "Plan managers manage meal plan lines" ON public.catering_meal_plan_lines
  FOR ALL TO authenticated USING (public.has_permission('catering.plans.manage') OR public.is_admin())
  WITH CHECK (public.has_permission('catering.plans.manage') OR public.is_admin());

-- Read-Only SELECT Policies on Operational Workflow Tables (Mutations strictly via SECURITY DEFINER RPCs)
CREATE POLICY "Catering request viewers read requests" ON public.catering_supply_requests
  FOR SELECT TO authenticated USING (public.has_permission('catering.requests.view') OR public.is_admin());
CREATE POLICY "Catering request viewers read request lines" ON public.catering_supply_request_lines
  FOR SELECT TO authenticated USING (public.has_permission('catering.requests.view') OR public.is_admin());

CREATE POLICY "Catering consumption viewers read logs" ON public.catering_consumption_logs
  FOR SELECT TO authenticated USING (public.has_permission('catering.consumption.view') OR public.is_admin());
CREATE POLICY "Catering consumption viewers read lines" ON public.catering_consumption_lines
  FOR SELECT TO authenticated USING (public.has_permission('catering.consumption.view') OR public.is_admin());

CREATE POLICY "Produce intake viewers read intakes" ON public.produce_daily_intakes
  FOR SELECT TO authenticated USING (public.has_permission('vegetables.intakes.view') OR public.is_admin());
CREATE POLICY "Produce intake viewers read intake lines" ON public.produce_daily_intake_lines
  FOR SELECT TO authenticated USING (public.has_permission('vegetables.intakes.view') OR public.is_admin());

CREATE POLICY "Produce dist viewers read distributions" ON public.produce_kitchen_distributions
  FOR SELECT TO authenticated USING (public.has_permission('vegetables.distributions.view') OR public.is_admin());
CREATE POLICY "Produce dist viewers read distribution lines" ON public.produce_kitchen_distribution_lines
  FOR SELECT TO authenticated USING (public.has_permission('vegetables.distributions.view') OR public.is_admin());

CREATE POLICY "Produce spoilage viewers read reports" ON public.produce_spoilage_reports
  FOR SELECT TO authenticated USING (public.has_permission('vegetables.spoilage.view') OR public.is_admin());
CREATE POLICY "Produce spoilage viewers read report lines" ON public.produce_spoilage_lines
  FOR SELECT TO authenticated USING (public.has_permission('vegetables.spoilage.view') OR public.is_admin());

-- Lock down PUBLIC & anon completely
REVOKE ALL ON TABLE
  public.catering_item_configs,
  public.item_unit_conversions,
  public.catering_meal_plans,
  public.catering_meal_plan_lines,
  public.catering_supply_requests,
  public.catering_supply_request_lines,
  public.catering_consumption_logs,
  public.catering_consumption_lines,
  public.produce_daily_intakes,
  public.produce_daily_intake_lines,
  public.produce_kitchen_distributions,
  public.produce_kitchen_distribution_lines,
  public.produce_spoilage_reports,
  public.produce_spoilage_lines
FROM PUBLIC, anon;

REVOKE ALL ON SEQUENCE
  public.catering_plan_number_seq,
  public.catering_request_number_seq,
  public.catering_consumption_number_seq,
  public.produce_intake_number_seq,
  public.produce_dist_number_seq,
  public.produce_spoilage_number_seq
FROM PUBLIC, anon;

-- Catalog & Plans Table Grants
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.catering_item_configs,
  public.item_unit_conversions,
  public.catering_meal_plans,
  public.catering_meal_plan_lines
TO authenticated, service_role;

-- Operational Documents: Read-only SELECT for authenticated; full for service_role
GRANT SELECT ON TABLE
  public.catering_supply_requests,
  public.catering_supply_request_lines,
  public.catering_consumption_logs,
  public.catering_consumption_lines,
  public.produce_daily_intakes,
  public.produce_daily_intake_lines,
  public.produce_kitchen_distributions,
  public.produce_kitchen_distribution_lines,
  public.produce_spoilage_reports,
  public.produce_spoilage_lines
TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.catering_supply_requests,
  public.catering_supply_request_lines,
  public.catering_consumption_logs,
  public.catering_consumption_lines,
  public.produce_daily_intakes,
  public.produce_daily_intake_lines,
  public.produce_kitchen_distributions,
  public.produce_kitchen_distribution_lines,
  public.produce_spoilage_reports,
  public.produce_spoilage_lines
TO service_role;

GRANT USAGE, SELECT ON SEQUENCE
  public.catering_plan_number_seq,
  public.catering_request_number_seq,
  public.catering_consumption_number_seq,
  public.produce_intake_number_seq,
  public.produce_dist_number_seq,
  public.produce_spoilage_number_seq
TO authenticated, service_role;

-- RPC Execute Grants
REVOKE ALL ON FUNCTION public.convert_item_quantity_to_base(UUID, UUID, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_catering_meal_plan(UUID, TEXT, TEXT, UUID, UUID, UUID, DATE, DATE, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.calculate_catering_requirements(UUID, DATE, DATE, UUID, INT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_draft_catering_request(DATE, DATE, DATE, UUID, UUID, UUID, UUID, INT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_catering_request(UUID, DATE, DATE, DATE, UUID, UUID, UUID, UUID, INT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_catering_request(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_catering_request(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_catering_request(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.generate_stock_issue_for_catering_request(UUID, DATE, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_unallocated_catering_issue_lines(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_draft_catering_consumption(DATE, TEXT, UUID, UUID, UUID, UUID, UUID, INT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_catering_consumption(UUID, DATE, TEXT, UUID, UUID, UUID, UUID, UUID, INT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_catering_consumption(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_catering_consumption(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_catering_consumption(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_catering_consumption(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_draft_produce_intake(DATE, UUID, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_produce_intake(UUID, DATE, UUID, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_produce_intake(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_produce_intake(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_produce_intake(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_produce_intake(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_unallocated_produce_issue_lines(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_draft_produce_distribution(DATE, UUID, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_produce_distribution(UUID, DATE, UUID, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_produce_distribution(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_produce_distribution(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_produce_distribution(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_produce_distribution(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_draft_produce_spoilage(DATE, TEXT, UUID, UUID, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_produce_spoilage(UUID, DATE, TEXT, UUID, UUID, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_produce_spoilage(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_produce_spoilage(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_produce_spoilage(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_produce_spoilage(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpt_catering_consumption_summary(UUID, UUID, DATE, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpt_produce_operations_summary(UUID, UUID, DATE, DATE) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.convert_item_quantity_to_base(UUID, UUID, NUMERIC) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_catering_meal_plan(UUID, TEXT, TEXT, UUID, UUID, UUID, DATE, DATE, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.calculate_catering_requirements(UUID, DATE, DATE, UUID, INT, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_draft_catering_request(DATE, DATE, DATE, UUID, UUID, UUID, UUID, INT, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_catering_request(UUID, DATE, DATE, DATE, UUID, UUID, UUID, UUID, INT, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_catering_request(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_catering_request(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_catering_request(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.generate_stock_issue_for_catering_request(UUID, DATE, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_unallocated_catering_issue_lines(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_draft_catering_consumption(DATE, TEXT, UUID, UUID, UUID, UUID, UUID, INT, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_catering_consumption(UUID, DATE, TEXT, UUID, UUID, UUID, UUID, UUID, INT, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_catering_consumption(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_catering_consumption(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_catering_consumption(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_catering_consumption(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_draft_produce_intake(DATE, UUID, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_produce_intake(UUID, DATE, UUID, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_produce_intake(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_produce_intake(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_produce_intake(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_produce_intake(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_unallocated_produce_issue_lines(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_draft_produce_distribution(DATE, UUID, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_produce_distribution(UUID, DATE, UUID, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_produce_distribution(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_produce_distribution(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_produce_distribution(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_produce_distribution(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_draft_produce_spoilage(DATE, TEXT, UUID, UUID, TEXT, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_produce_spoilage(UUID, DATE, TEXT, UUID, UUID, TEXT, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_produce_spoilage(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_produce_spoilage(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_produce_spoilage(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_produce_spoilage(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpt_catering_consumption_summary(UUID, UUID, DATE, DATE) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpt_produce_operations_summary(UUID, UUID, DATE, DATE) TO authenticated, service_role;

COMMIT;
