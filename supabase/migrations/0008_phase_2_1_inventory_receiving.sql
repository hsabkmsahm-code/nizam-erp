-- ============================================================================
-- Nizam ERP - Migration 0008: Phase 2.1 Inventory & Receiving Core
-- Scope: Warehouses, Categories, Measure Units, Items, Warehouse Stock,
--        Stock Receipts (Inbound), Stock Receipt Lines, Stock Movements,
--        Atomic Approval & Posting RPCs, Low Stock Alerts, RLS & Grants.
-- Prerequisite: Run after 0001, 0002, 0003, 0005 (independent of deferred 0006).
-- ============================================================================

BEGIN;

-- 1. Align Department Descriptive Arabic Names (Keep codes & UUIDs unchanged)
UPDATE public.departments
SET name_ar = CASE code
    WHEN 'general_admin' THEN 'الإدارة العامة'
    WHEN 'accounting'    THEN 'الحسابات والإمداد المالي'
    WHEN 'warehouses'    THEN 'المخازن'
    WHEN 'missions'      THEN 'المهمات والتجهيزات العسكرية'
    WHEN 'catering'      THEN 'التموين'
    WHEN 'vegetables'    THEN 'الخضار'
    WHEN 'fuel'          THEN 'المحروقات'
    WHEN 'housing'       THEN 'الإسكان'
    ELSE name_ar
  END,
  description_ar = CASE code
    WHEN 'general_admin' THEN 'الإشراف العام، الدورات والدفعات، واعتماد طلبات وسندات الإمداد.'
    WHEN 'accounting'    THEN 'المخصصات المالية الواردة، سندات القبض والصرف المالي، المصروفات والمشتريات، وتكاليف الأقسام.'
    WHEN 'warehouses'    THEN 'المستودعات الرئيسية والفرعية، دليل الأصناف، أرصدة المخزون، وسندات الاستلام المخزني.'
    WHEN 'missions'      THEN 'المهمات والتجهيزات العسكرية والشخصية، المقاسات والأنواع، وعهد المتدربين.'
    WHEN 'catering'      THEN 'مقررات الإعاشة، المواد الغذائية الجافة، ومتابعة الاستهلاك اليومي للمعسكر.'
    WHEN 'vegetables'    THEN 'الاستلام اليومي للخضار والفواكه الطازجة، الفرز، وضبط الفاقد والتوزيع.'
    WHEN 'fuel'          THEN 'خزانات الوقود، الوارد من الصهاريج، وصرف المحروقات للآليات والمولدات.'
    WHEN 'housing'       THEN 'إسكان المعسكر الداخلي: المباني، العنابر، الغرف، الأسرّة، الصيانة، والإخلاء.'
    ELSE description_ar
  END
WHERE code IN ('general_admin', 'accounting', 'warehouses', 'missions', 'catering', 'vegetables', 'fuel', 'housing');

-- 2. Register Phase 2.1 Inventory & Receiving Permissions
INSERT INTO public.permissions (code, module, name_ar, description_ar)
VALUES
  ('inventory.warehouses.view',   'warehouses', 'عرض المستودعات والأرصدة',       'الاطلاع على المستودعات ودليل الأصناف وأرصدة المخزون والتنبيهات.'),
  ('inventory.warehouses.manage', 'warehouses', 'إدارة المستودعات',              'إنشاء وتعديل المستودعات الرئيسية والفرعية وتحديد مسؤوليها.'),
  ('inventory.items.manage',      'warehouses', 'إدارة الأصناف والوحدات',        'إدارة تصنيفات الأصناف، وحدات القياس، وبطاقات الأصناف.'),
  ('inventory.receipts.view',     'warehouses', 'عرض سندات الاستلام المخزني',    'الاطلاع على سندات الاستلام المخزني وتفاصيلها.'),
  ('inventory.receipts.create',   'warehouses', 'إنشاء وتعديل سندات الاستلام',   'إنشاء مسودات سندات الاستلام المخزني وتعديلها قبل الاعتماد.'),
  ('inventory.receipts.submit',   'warehouses', 'إرسال سندات الاستلام للاعتماد', 'رفع سندات الاستلام المكتملة للمراجعة والاعتماد.'),
  ('inventory.receipts.approve',  'warehouses', 'اعتماد ورفض سندات الاستلام',    'مراجعة سندات الاستلام المخزني واعتمادها أو رفضها.'),
  ('inventory.receipts.post',     'warehouses', 'ترحيل سندات الاستلام للمخزون',  'ترحيل سندات الاستلام المعتمدة وتحديث أرصدة المستودعات.'),
  ('inventory.movements.view',    'warehouses', 'عرض دفتر الحركات المخزنية',     'الاطلاع على السجل التاريخي غير القابل للتعديل لحركات المخزون.')
ON CONFLICT (code) DO UPDATE SET
  module = EXCLUDED.module,
  name_ar = EXCLUDED.name_ar,
  description_ar = EXCLUDED.description_ar;

-- Map Permissions to the 3 Existing Roles (No 4th role created)
WITH role_map AS (SELECT id, code FROM public.roles),
     perm_map AS (SELECT id, code FROM public.permissions)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM role_map r
JOIN perm_map p ON (
  (r.code = 'admin' AND p.code LIKE 'inventory.%')
  OR (r.code = 'warehouse_manager' AND p.code IN (
    'inventory.warehouses.view',
    'inventory.warehouses.manage',
    'inventory.items.manage',
    'inventory.receipts.view',
    'inventory.receipts.create',
    'inventory.receipts.submit',
    'inventory.movements.view'
  ))
  OR (r.code = 'accountant' AND p.code IN (
    'inventory.warehouses.view',
    'inventory.receipts.view',
    'inventory.movements.view'
  ))
)
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- 3. Core Tables
-- 3.1 Warehouses (Main & Sub-warehouses across 6 camp supply types)
CREATE TABLE IF NOT EXISTS public.warehouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name_ar TEXT NOT NULL,
  warehouse_type TEXT NOT NULL CHECK (warehouse_type IN ('general', 'catering', 'missions', 'vegetables', 'fuel', 'maintenance')),
  parent_id UUID REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  is_main BOOLEAN NOT NULL DEFAULT false,
  manager_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  location_notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (parent_id IS NULL OR parent_id <> id)
);

-- 3.2 Item Categories (Hierarchical & extensible)
CREATE TABLE IF NOT EXISTS public.item_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name_ar TEXT NOT NULL,
  parent_id UUID REFERENCES public.item_categories(id) ON DELETE RESTRICT,
  department_code TEXT REFERENCES public.departments(code) ON DELETE SET NULL,
  description_ar TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (parent_id IS NULL OR parent_id <> id)
);

-- 3.3 Measurement Units (Extensible catalog, starter rows seeded below)
CREATE TABLE IF NOT EXISTS public.measure_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name_ar TEXT NOT NULL,
  symbol TEXT,
  allow_fractional BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.measure_units (code, name_ar, symbol, allow_fractional)
VALUES
  ('PIECE',  'حبة',      'حبة',  false),
  ('CARTON', 'كرتون',    'كرتون', false),
  ('KG',     'كيلوغرام', 'كجم',  true),
  ('LITER',  'لتر',      'لتر',  true),
  ('PAIR',   'زوج',      'زوج',  false),
  ('SET',    'طقم',      'طقم',  false),
  ('BOX',    'صندوق',    'صندوق', false)
ON CONFLICT (code) DO NOTHING;

-- 3.4 Items Catalog (Extensible size/variant flags without hardcoded sizes/types)
CREATE TABLE IF NOT EXISTS public.items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name_ar TEXT NOT NULL,
  description TEXT,
  category_id UUID NOT NULL REFERENCES public.item_categories(id) ON DELETE RESTRICT,
  base_unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  min_stock_level NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (min_stock_level >= 0),
  has_size BOOLEAN NOT NULL DEFAULT false,
  has_variant BOOLEAN NOT NULL DEFAULT false,
  attributes_schema JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3.5 Warehouse Stock (Per-warehouse balance; mutated ONLY by atomic DB RPCs)
CREATE TABLE IF NOT EXISTS public.warehouse_stock (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  quantity_on_hand NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
  last_movement_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (warehouse_id, item_id)
);

-- 3.6 Stock Receipts Header (Inbound Goods Only — distinct from financial receipts)
CREATE SEQUENCE IF NOT EXISTS public.stock_receipt_number_seq START 1 INCREMENT 1;

CREATE TABLE IF NOT EXISTS public.stock_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number TEXT UNIQUE NOT NULL,
  receipt_date DATE NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  source_name TEXT NOT NULL,
  source_reference TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'posted', 'rejected')),
  total_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_quantity >= 0),
  total_cost NUMERIC(18, 4) CHECK (total_cost IS NULL OR total_cost >= 0),
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_name TEXT NOT NULL,
  submitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ,
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  rejected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT,
  posted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  posted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3.7 Stock Receipt Lines (Optional cost: NULL when no actual purchase cost exists)
CREATE TABLE IF NOT EXISTS public.stock_receipt_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id UUID NOT NULL REFERENCES public.stock_receipts(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(18, 4) CHECK (unit_cost IS NULL OR unit_cost >= 0),
  line_total NUMERIC(18, 4) CHECK (line_total IS NULL OR line_total >= 0),
  variant_label TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (receipt_id, line_no),
  CHECK ((unit_cost IS NULL AND line_total IS NULL) OR (unit_cost IS NOT NULL AND line_total IS NOT NULL))
);

-- 3.8 Stock Movements Ledger (Immutable historical movement log)
CREATE SEQUENCE IF NOT EXISTS public.stock_movement_number_seq START 1 INCREMENT 1;

CREATE TABLE IF NOT EXISTS public.stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  movement_number TEXT UNIQUE NOT NULL,
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  movement_type TEXT NOT NULL CHECK (
    movement_type IN ('receipt_in', 'issue_out', 'transfer_in', 'transfer_out', 'adjustment_in', 'adjustment_out', 'return_in')
  ),
  document_type TEXT NOT NULL,
  document_id UUID NOT NULL,
  source_line_id UUID NOT NULL,
  document_number TEXT NOT NULL,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
  signed_quantity NUMERIC(18, 4) NOT NULL CHECK (signed_quantity <> 0),
  unit_cost NUMERIC(18, 4) CHECK (unit_cost IS NULL OR unit_cost >= 0),
  total_cost NUMERIC(18, 4) CHECK (total_cost IS NULL OR total_cost >= 0),
  balance_after NUMERIC(18, 4) NOT NULL CHECK (balance_after >= 0),
  movement_date DATE NOT NULL,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (document_type, source_line_id)
);

-- Search & Reporting Indexes
CREATE INDEX IF NOT EXISTS idx_warehouses_parent ON public.warehouses(parent_id);
CREATE INDEX IF NOT EXISTS idx_warehouses_type_active ON public.warehouses(warehouse_type, is_active);
CREATE INDEX IF NOT EXISTS idx_item_categories_parent ON public.item_categories(parent_id);
CREATE INDEX IF NOT EXISTS idx_items_code ON public.items(code);
CREATE INDEX IF NOT EXISTS idx_items_category ON public.items(category_id, is_active);
CREATE INDEX IF NOT EXISTS idx_warehouse_stock_wh_item ON public.warehouse_stock(warehouse_id, item_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_stock_item ON public.warehouse_stock(item_id);
CREATE INDEX IF NOT EXISTS idx_stock_receipts_status_date ON public.stock_receipts(status, receipt_date DESC);
CREATE INDEX IF NOT EXISTS idx_stock_receipts_warehouse ON public.stock_receipts(warehouse_id, receipt_date DESC);
CREATE INDEX IF NOT EXISTS idx_stock_receipt_lines_receipt ON public.stock_receipt_lines(receipt_id, line_no);
CREATE INDEX IF NOT EXISTS idx_stock_receipt_lines_item ON public.stock_receipt_lines(item_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_item_date ON public.stock_movements(item_id, movement_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_wh_date ON public.stock_movements(warehouse_id, movement_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_doc ON public.stock_movements(document_type, document_id);

-- 4. Validation & Immutability Triggers
-- 4.1 Warehouses Hierarchy Validation
CREATE OR REPLACE FUNCTION public.validate_warehouse()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cycle BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.warehouses WHERE parent_id = OLD.id) THEN
      RAISE EXCEPTION 'لا يمكن حذف مستودع رئيسي يحتوي على مستودعات فرعية.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.warehouse_stock WHERE warehouse_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.stock_receipts WHERE warehouse_id = OLD.id) THEN
      RAISE EXCEPTION 'لا يمكن حذف مستودع مرتبط بأرصدة أو سندات؛ يمكنك إيقافه بدلاً من ذلك.';
    END IF;
    RETURN OLD;
  END IF;

  NEW.code := UPPER(TRIM(NEW.code));
  NEW.name_ar := TRIM(NEW.name_ar);
  NEW.updated_at := now();
  IF NEW.code = '' OR NEW.name_ar = '' THEN
    RAISE EXCEPTION 'رمز المستودع واسمه العربي حقول إلزامية.';
  END IF;

  IF NEW.parent_id IS NOT NULL THEN
    WITH RECURSIVE anc AS (
      SELECT id, parent_id FROM public.warehouses WHERE id = NEW.parent_id
      UNION ALL
      SELECT w.id, w.parent_id FROM public.warehouses w JOIN anc a ON w.id = a.parent_id
    )
    SELECT EXISTS (SELECT 1 FROM anc WHERE id = NEW.id) INTO v_cycle;
    IF v_cycle THEN
      RAISE EXCEPTION 'تم اكتشاف حلقة دائرية في شجرة المستودعات.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_warehouse ON public.warehouses;
CREATE TRIGGER trg_validate_warehouse
  BEFORE INSERT OR UPDATE OR DELETE ON public.warehouses
  FOR EACH ROW EXECUTE FUNCTION public.validate_warehouse();

-- 4.2 Item Categories Hierarchy Validation
CREATE OR REPLACE FUNCTION public.validate_item_category()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cycle BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.item_categories WHERE parent_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.items WHERE category_id = OLD.id) THEN
      RAISE EXCEPTION 'لا يمكن حذف تصنيف مرتبط بأصناف أو تصنيفات فرعية.';
    END IF;
    RETURN OLD;
  END IF;

  NEW.code := UPPER(TRIM(NEW.code));
  NEW.name_ar := TRIM(NEW.name_ar);
  NEW.updated_at := now();
  IF NEW.code = '' OR NEW.name_ar = '' THEN
    RAISE EXCEPTION 'رمز التصنيف واسمه العربي حقول إلزامية.';
  END IF;

  IF NEW.parent_id IS NOT NULL THEN
    WITH RECURSIVE anc AS (
      SELECT id, parent_id FROM public.item_categories WHERE id = NEW.parent_id
      UNION ALL
      SELECT c.id, c.parent_id FROM public.item_categories c JOIN anc a ON c.id = a.parent_id
    )
    SELECT EXISTS (SELECT 1 FROM anc WHERE id = NEW.id) INTO v_cycle;
    IF v_cycle THEN
      RAISE EXCEPTION 'تم اكتشاف حلقة دائرية في شجرة التصنيفات.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_item_category ON public.item_categories;
CREATE TRIGGER trg_validate_item_category
  BEFORE INSERT OR UPDATE OR DELETE ON public.item_categories
  FOR EACH ROW EXECUTE FUNCTION public.validate_item_category();

-- 4.3 Items Validation (Prevent structural unit change after stock movements exist)
CREATE OR REPLACE FUNCTION public.validate_item()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.stock_receipt_lines WHERE item_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.stock_movements WHERE item_id = OLD.id) THEN
      RAISE EXCEPTION 'لا يمكن حذف صنف مرتبط بسندات أو حركات مخزنية؛ قم بإيقافه فقط.';
    END IF;
    RETURN OLD;
  END IF;

  NEW.code := UPPER(TRIM(NEW.code));
  NEW.name_ar := TRIM(NEW.name_ar);
  NEW.updated_at := now();
  IF NEW.code = '' OR NEW.name_ar = '' THEN
    RAISE EXCEPTION 'رمز الصنف واسمه العربي حقول إلزامية.';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.base_unit_id IS DISTINCT FROM OLD.base_unit_id THEN
    IF EXISTS (SELECT 1 FROM public.stock_movements WHERE item_id = OLD.id) THEN
      RAISE EXCEPTION 'لا يمكن تغيير وحدة القياس الأساسية لصنف لديه حركات مخزنية مرحلة.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_item ON public.items;
CREATE TRIGGER trg_validate_item
  BEFORE INSERT OR UPDATE OR DELETE ON public.items
  FOR EACH ROW EXECUTE FUNCTION public.validate_item();

-- 4.4 Block Direct Mutation on warehouse_stock
CREATE OR REPLACE FUNCTION public.protect_warehouse_stock()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_setting('nizam.stock_tx', true) IS DISTINCT FROM 'authorized' THEN
    RAISE EXCEPTION 'يُحظر تعديل أرصدة المخزون مباشرة؛ يتم التحديث حصرياً عند ترحيل السندات المعتمدة.';
  END IF;
  IF TG_OP <> 'DELETE' THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_warehouse_stock ON public.warehouse_stock;
CREATE TRIGGER trg_protect_warehouse_stock
  BEFORE INSERT OR UPDATE OR DELETE ON public.warehouse_stock
  FOR EACH ROW EXECUTE FUNCTION public.protect_warehouse_stock();

-- 4.5 Block UPDATE & DELETE on stock_movements (Append-only Ledger)
CREATE OR REPLACE FUNCTION public.protect_stock_movements()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    RAISE EXCEPTION 'دفتر الحركات المخزنية سجل تاريخي غير قابل للتعديل أو الحذف.';
  END IF;
  IF current_setting('nizam.stock_tx', true) IS DISTINCT FROM 'authorized' THEN
    RAISE EXCEPTION 'يُنشأ سجل الحركة المخزنية تلقائياً فقط عبر إجراءات الترحيل الذرية.';
  END IF;
  IF COALESCE(TRIM(NEW.movement_number), '') = '' THEN
    NEW.movement_number := 'MOV-' || to_char(NEW.movement_date, 'YYYY') || '-' || lpad(nextval('public.stock_movement_number_seq')::text, 6, '0');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_stock_movements ON public.stock_movements;
CREATE TRIGGER trg_protect_stock_movements
  BEFORE INSERT OR UPDATE OR DELETE ON public.stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.protect_stock_movements();

-- 4.6 Stock Receipts Header & Workflow Protection
CREATE OR REPLACE FUNCTION public.protect_stock_receipts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wf TEXT;
  v_sync TEXT;
BEGIN
  v_wf := current_setting('nizam.receipt_workflow', true);
  v_sync := current_setting('nizam.receipt_totals_sync', true);

  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('pending_approval', 'approved', 'posted') THEN
      RAISE EXCEPTION 'لا يمكن حذف سند استلام مرسل للاعتماد أو معتمد أو مرحّل.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(TRIM(NEW.receipt_number), '') = '' THEN
      NEW.receipt_number := 'RCV-' || to_char(NEW.receipt_date, 'YYYY') || '-' || lpad(nextval('public.stock_receipt_number_seq')::text, 5, '0');
    END IF;
    IF v_wf IS DISTINCT FROM 'create_authorized' THEN
      NEW.status := 'draft';
      NEW.submitted_by := NULL; NEW.submitted_at := NULL;
      NEW.approved_by := NULL;  NEW.approved_at := NULL;
      NEW.posted_by := NULL;    NEW.posted_at := NULL;
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- UPDATE
  IF OLD.status = 'posted' THEN
    RAISE EXCEPTION 'سندات الاستلام المرحلة محمية بالكامل ولا يمكن تعديلها أو حذفها.';
  END IF;

  IF v_sync = '1' THEN
    IF OLD.status NOT IN ('draft', 'rejected') THEN
      RAISE EXCEPTION 'لا يمكن تعديل مجاميع سند غير مسودة.';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF OLD.status IN ('pending_approval', 'approved') AND v_wf IS DISTINCT FROM 'workflow_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تعديل سند قيد الاعتماد أو معتمد بشكل مباشر؛ استخدم إجراءات الاعتماد والترحيل المعتمدة.';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     AND v_wf IS DISTINCT FROM 'workflow_authorized'
     AND v_wf IS DISTINCT FROM 'update_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تغيير حالة السند مباشرة خارج دورة العمل المعتمدة.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_stock_receipts ON public.stock_receipts;
CREATE TRIGGER trg_protect_stock_receipts
  BEFORE INSERT OR UPDATE OR DELETE ON public.stock_receipts
  FOR EACH ROW EXECUTE FUNCTION public.protect_stock_receipts();

-- 4.7 Stock Receipt Lines Validation & Optional Cost Totals Sync
CREATE OR REPLACE FUNCTION public.protect_stock_receipt_lines()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_receipt_id UUID;
  v_status TEXT;
  v_item RECORD;
  v_unit RECORD;
BEGIN
  v_receipt_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.receipt_id ELSE NEW.receipt_id END;
  SELECT status INTO v_status FROM public.stock_receipts WHERE id = v_receipt_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الاستلام المرتبط غير موجود.';
  END IF;
  IF v_status IN ('pending_approval', 'approved', 'posted') THEN
    RAISE EXCEPTION 'لا يمكن تعديل أو حذف أسطر سند مرسل للاعتماد أو معتمد أو مرحّل.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  IF NEW.quantity <= 0 THEN
    RAISE EXCEPTION 'يجب أن تكون الكمية المستلمة أكبر من الصفر.';
  END IF;

  SELECT id, base_unit_id, is_active INTO v_item FROM public.items WHERE id = NEW.item_id;
  IF NOT FOUND OR NOT v_item.is_active THEN
    RAISE EXCEPTION 'الصنف المحدد غير موجود أو موقوف.';
  END IF;

  SELECT id, is_active, allow_fractional INTO v_unit FROM public.measure_units WHERE id = NEW.unit_id;
  IF NOT FOUND OR NOT v_unit.is_active THEN
    RAISE EXCEPTION 'وحدة القياس المحددة غير موجودة أو موقوفة.';
  END IF;
  IF NEW.unit_id <> v_item.base_unit_id THEN
    RAISE EXCEPTION 'يجب أن تطابق وحدة القياس في السطر وحدة القياس الأساسية للصنف.';
  END IF;
  IF NOT v_unit.allow_fractional AND NEW.quantity <> trunc(NEW.quantity) THEN
    RAISE EXCEPTION 'وحدة القياس المحددة لهذا الصنف لا تقبل الكسور العشرية.';
  END IF;

  -- Preserve NULL when no actual cost is entered (never store 0 as fake free price)
  IF NEW.unit_cost IS NULL THEN
    NEW.line_total := NULL;
  ELSE
    IF NEW.unit_cost < 0 THEN
      RAISE EXCEPTION 'سعر الوحدة لا يمكن أن يكون سالباً.';
    END IF;
    NEW.line_total := ROUND(NEW.quantity * NEW.unit_cost, 4);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_stock_receipt_lines ON public.stock_receipt_lines;
CREATE TRIGGER trg_protect_stock_receipt_lines
  BEFORE INSERT OR UPDATE OR DELETE ON public.stock_receipt_lines
  FOR EACH ROW EXECUTE FUNCTION public.protect_stock_receipt_lines();

CREATE OR REPLACE FUNCTION public.sync_stock_receipt_totals()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_receipt_id UUID;
  v_qty NUMERIC(18, 4);
  v_cost NUMERIC(18, 4);
BEGIN
  v_receipt_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.receipt_id ELSE NEW.receipt_id END;
  IF NOT EXISTS (SELECT 1 FROM public.stock_receipts WHERE id = v_receipt_id) THEN
    RETURN NULL;
  END IF;

  SELECT
    COALESCE(SUM(quantity), 0),
    CASE WHEN COUNT(*) FILTER (WHERE line_total IS NOT NULL) > 0
         THEN COALESCE(SUM(line_total), 0)
         ELSE NULL
    END
  INTO v_qty, v_cost
  FROM public.stock_receipt_lines
  WHERE receipt_id = v_receipt_id;

  PERFORM set_config('nizam.receipt_totals_sync', '1', true);
  UPDATE public.stock_receipts
  SET total_quantity = v_qty,
      total_cost = v_cost
  WHERE id = v_receipt_id;
  PERFORM set_config('nizam.receipt_totals_sync', '', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_stock_receipt_totals ON public.stock_receipt_lines;
CREATE TRIGGER trg_sync_stock_receipt_totals
  AFTER INSERT OR UPDATE OR DELETE ON public.stock_receipt_lines
  FOR EACH ROW EXECUTE FUNCTION public.sync_stock_receipt_totals();

-- 5. Transactional RPC Functions (Self-contained on 0001..0005)
CREATE OR REPLACE FUNCTION public.inv_require_active_actor()
RETURNS TABLE (actor_id UUID, actor_name TEXT, role_code TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'يجب تسجيل الدخول لتنفيذ هذه العملية.';
  END IF;

  RETURN QUERY
  SELECT p.id, p.full_name, p.role_code
  FROM public.profiles p
  WHERE p.id = v_uid AND p.is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'الحساب موقوف أو غير موجود.';
  END IF;
END;
$$;

-- 5.1 Create Draft Stock Receipt
CREATE OR REPLACE FUNCTION public.create_draft_stock_receipt(
  p_receipt_date DATE,
  p_warehouse_id UUID,
  p_source_name TEXT,
  p_source_reference TEXT,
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
  v_wh RECORD;
  v_receipt_id UUID;
  v_receipt_no TEXT;
  v_line JSONB;
  v_idx INT := 0;
  v_unit_cost NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.receipts.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إنشاء سندات الاستلام المخزني.';
  END IF;
  IF p_receipt_date IS NULL THEN
    RAISE EXCEPTION 'تاريخ سند الاستلام مطلوب.';
  END IF;
  IF COALESCE(TRIM(p_source_name), '') = '' THEN
    RAISE EXCEPTION 'اسم مصدر التوريد أو المورد مطلوب.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي سند الاستلام على صنف واحد على الأقل.';
  END IF;

  SELECT id, is_active INTO v_wh FROM public.warehouses WHERE id = p_warehouse_id;
  IF NOT FOUND OR NOT v_wh.is_active THEN
    RAISE EXCEPTION 'المستودع المحدد غير موجود أو موقوف.';
  END IF;

  PERFORM set_config('nizam.receipt_workflow', 'create_authorized', true);
  INSERT INTO public.stock_receipts (
    receipt_number, receipt_date, warehouse_id, source_name, source_reference, notes, status, created_by, created_by_name
  )
  VALUES (
    '', p_receipt_date, p_warehouse_id, TRIM(p_source_name),
    NULLIF(TRIM(COALESCE(p_source_reference, '')), ''),
    NULLIF(TRIM(COALESCE(p_notes, '')), ''),
    'draft', v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, receipt_number INTO v_receipt_id, v_receipt_no;
  PERFORM set_config('nizam.receipt_workflow', '', true);

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    v_unit_cost := NULLIF(TRIM(COALESCE(v_line->>'unit_cost', '')), '')::NUMERIC(18, 4);
    INSERT INTO public.stock_receipt_lines (
      receipt_id, line_no, item_id, unit_id, quantity, unit_cost, variant_label, notes
    )
    VALUES (
      v_receipt_id,
      v_idx,
      NULLIF(TRIM(COALESCE(v_line->>'item_id', '')), '')::UUID,
      NULLIF(TRIM(COALESCE(v_line->>'unit_id', '')), '')::UUID,
      (v_line->>'quantity')::NUMERIC(18, 4),
      v_unit_cost,
      NULLIF(TRIM(COALESCE(v_line->>'variant_label', '')), ''),
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_receipt.create', 'stock_receipts', v_receipt_id, 'warehouses',
    jsonb_build_object('receipt_number', v_receipt_no, 'warehouse_id', p_warehouse_id, 'lines_count', v_idx)
  );

  RETURN v_receipt_id;
END;
$$;

-- 5.2 Update Draft / Rejected Stock Receipt
CREATE OR REPLACE FUNCTION public.update_draft_stock_receipt(
  p_receipt_id UUID,
  p_receipt_date DATE,
  p_warehouse_id UUID,
  p_source_name TEXT,
  p_source_reference TEXT,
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
  v_rec RECORD;
  v_wh RECORD;
  v_line JSONB;
  v_idx INT := 0;
  v_unit_cost NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.receipts.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل سندات الاستلام.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_receipts WHERE id = p_receipt_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الاستلام غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل سند استلام بعد إرساله للاعتماد أو ترحيله.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ السند أو المدير فقط تعديل المسودة.';
  END IF;
  IF p_receipt_date IS NULL THEN
    RAISE EXCEPTION 'تاريخ سند الاستلام مطلوب.';
  END IF;
  IF COALESCE(TRIM(p_source_name), '') = '' THEN
    RAISE EXCEPTION 'اسم مصدر التوريد أو المورد مطلوب.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي السند على سطر واحد على الأقل.';
  END IF;

  SELECT id, is_active INTO v_wh FROM public.warehouses WHERE id = p_warehouse_id;
  IF NOT FOUND OR NOT v_wh.is_active THEN
    RAISE EXCEPTION 'المستودع المحدد غير موجود أو موقوف.';
  END IF;

  PERFORM set_config('nizam.receipt_workflow', 'update_authorized', true);
  UPDATE public.stock_receipts
  SET receipt_date = p_receipt_date,
      warehouse_id = p_warehouse_id,
      source_name = TRIM(p_source_name),
      source_reference = NULLIF(TRIM(COALESCE(p_source_reference, '')), ''),
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_receipt_id;
  PERFORM set_config('nizam.receipt_workflow', '', true);

  DELETE FROM public.stock_receipt_lines WHERE receipt_id = p_receipt_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    v_unit_cost := NULLIF(TRIM(COALESCE(v_line->>'unit_cost', '')), '')::NUMERIC(18, 4);
    INSERT INTO public.stock_receipt_lines (
      receipt_id, line_no, item_id, unit_id, quantity, unit_cost, variant_label, notes
    )
    VALUES (
      p_receipt_id,
      v_idx,
      NULLIF(TRIM(COALESCE(v_line->>'item_id', '')), '')::UUID,
      NULLIF(TRIM(COALESCE(v_line->>'unit_id', '')), '')::UUID,
      (v_line->>'quantity')::NUMERIC(18, 4),
      v_unit_cost,
      NULLIF(TRIM(COALESCE(v_line->>'variant_label', '')), ''),
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_receipt.update', 'stock_receipts', p_receipt_id, 'warehouses',
    jsonb_build_object('receipt_number', v_rec.receipt_number, 'lines_count', v_idx)
  );

  RETURN p_receipt_id;
END;
$$;

-- 5.3 Submit Stock Receipt for Approval
CREATE OR REPLACE FUNCTION public.submit_stock_receipt(
  p_receipt_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_line_count INT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.receipts.submit') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إرسال سندات الاستلام للاعتماد.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_receipts WHERE id = p_receipt_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الاستلام غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن إرسال السند للاعتماد إلا من حالة مسودة أو مرفوض.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ السند أو المدير فقط إرساله للاعتماد.';
  END IF;

  SELECT COUNT(*) INTO v_line_count FROM public.stock_receipt_lines WHERE receipt_id = p_receipt_id;
  IF v_line_count < 1 THEN
    RAISE EXCEPTION 'لا يمكن إرسال سند استلام خالٍ من الأصناف.';
  END IF;

  PERFORM set_config('nizam.receipt_workflow', 'workflow_authorized', true);
  UPDATE public.stock_receipts
  SET status = 'pending_approval',
      submitted_by = v_actor.actor_id,
      submitted_at = now(),
      rejection_reason = NULL
  WHERE id = p_receipt_id;
  PERFORM set_config('nizam.receipt_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_receipt.submit', 'stock_receipts', p_receipt_id, 'warehouses',
    jsonb_build_object('receipt_number', v_rec.receipt_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), ''))
  );
END;
$$;

-- 5.4 Approve Stock Receipt (Strict Separation of Duties: Creator CANNOT self-approve)
CREATE OR REPLACE FUNCTION public.approve_stock_receipt(
  p_receipt_id UUID,
  p_notes TEXT DEFAULT NULL
)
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
  IF NOT public.has_permission('inventory.receipts.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية اعتماد سندات الاستلام المخزني.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_receipts WHERE id = p_receipt_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الاستلام غير موجود.';
  END IF;
  IF v_rec.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'يمكن اعتماد السندات المرسلة للاعتماد فقط.';
  END IF;
  IF v_rec.created_by = v_actor.actor_id THEN
    RAISE EXCEPTION 'لا يسمح لمنشئ السند باعتماده بنفسه (فصل المهام).';
  END IF;

  PERFORM set_config('nizam.receipt_workflow', 'workflow_authorized', true);
  UPDATE public.stock_receipts
  SET status = 'approved',
      approved_by = v_actor.actor_id,
      approved_at = now()
  WHERE id = p_receipt_id;
  PERFORM set_config('nizam.receipt_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_receipt.approve', 'stock_receipts', p_receipt_id, 'warehouses',
    jsonb_build_object('receipt_number', v_rec.receipt_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), ''))
  );
END;
$$;

-- 5.5 Reject Stock Receipt
CREATE OR REPLACE FUNCTION public.reject_stock_receipt(
  p_receipt_id UUID,
  p_reason TEXT
)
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
  IF NOT public.has_permission('inventory.receipts.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية رفض سندات الاستلام.';
  END IF;

  v_reason := TRIM(COALESCE(p_reason, ''));
  IF v_reason = '' THEN
    RAISE EXCEPTION 'يجب توضيح سبب الرفض.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_receipts WHERE id = p_receipt_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الاستلام غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('pending_approval', 'approved') THEN
    RAISE EXCEPTION 'يمكن رفض السندات المرسلة للاعتماد أو المعتمدة قبل الترحيل فقط.';
  END IF;

  PERFORM set_config('nizam.receipt_workflow', 'workflow_authorized', true);
  UPDATE public.stock_receipts
  SET status = 'rejected',
      rejected_by = v_actor.actor_id,
      rejected_at = now(),
      rejection_reason = v_reason
  WHERE id = p_receipt_id;
  PERFORM set_config('nizam.receipt_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_receipt.reject', 'stock_receipts', p_receipt_id, 'warehouses',
    jsonb_build_object('receipt_number', v_rec.receipt_number, 'reason', v_reason)
  );
END;
$$;

-- 5.6 Atomic Post Stock Receipt (Updates warehouse_stock + inserts stock_movements + locks receipt)
CREATE OR REPLACE FUNCTION public.post_stock_receipt(
  p_receipt_id UUID,
  p_notes TEXT DEFAULT NULL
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
  v_line RECORD;
  v_new_balance NUMERIC(18, 4);
  v_line_count INT := 0;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.receipts.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل سندات الاستلام إلى المخزون.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_receipts WHERE id = p_receipt_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الاستلام غير موجود.';
  END IF;
  IF v_rec.status = 'posted' THEN
    RAISE EXCEPTION 'تم ترحيل هذا السند مسبقاً ولا يمكن إعادة ترحيله.';
  END IF;
  IF v_rec.status <> 'approved' THEN
    RAISE EXCEPTION 'لا يمكن ترحيل سند غير معتمد؛ يجب اعتماده أولاً.';
  END IF;

  SELECT id, is_active INTO v_wh FROM public.warehouses WHERE id = v_rec.warehouse_id;
  IF NOT FOUND OR NOT v_wh.is_active THEN
    RAISE EXCEPTION 'المستودع المستلم موقوف أو غير موجود.';
  END IF;

  PERFORM set_config('nizam.stock_tx', 'authorized', true);

  FOR v_line IN
    SELECT srl.*, i.is_active AS item_active, i.base_unit_id
    FROM public.stock_receipt_lines srl
    JOIN public.items i ON i.id = srl.item_id
    WHERE srl.receipt_id = p_receipt_id
    ORDER BY srl.line_no ASC
  LOOP
    v_line_count := v_line_count + 1;
    IF NOT v_line.item_active THEN
      RAISE EXCEPTION 'يحتوي السند على صنف موقوف ولا يمكن ترحيله.';
    END IF;
    IF v_line.unit_id <> v_line.base_unit_id THEN
      RAISE EXCEPTION 'وحدة القياس لا تطابق الوحدة الأساسية للصنف.';
    END IF;

    INSERT INTO public.warehouse_stock (warehouse_id, item_id, quantity_on_hand, last_movement_at)
    VALUES (v_rec.warehouse_id, v_line.item_id, v_line.quantity, now())
    ON CONFLICT (warehouse_id, item_id) DO UPDATE
      SET quantity_on_hand = public.warehouse_stock.quantity_on_hand + EXCLUDED.quantity_on_hand,
          last_movement_at = now()
    RETURNING quantity_on_hand INTO v_new_balance;

    INSERT INTO public.stock_movements (
      movement_number, item_id, warehouse_id, movement_type,
      document_type, document_id, source_line_id, document_number,
      unit_id, quantity, signed_quantity, unit_cost, total_cost,
      balance_after, movement_date, created_by, created_by_name
    )
    VALUES (
      '', v_line.item_id, v_rec.warehouse_id, 'receipt_in',
      'stock_receipt', v_rec.id, v_line.id, v_rec.receipt_number,
      v_line.unit_id, v_line.quantity, v_line.quantity, v_line.unit_cost, v_line.line_total,
      v_new_balance, v_rec.receipt_date, v_actor.actor_id, v_actor.actor_name
    );
  END LOOP;

  IF v_line_count < 1 THEN
    RAISE EXCEPTION 'لا يمكن ترحيل سند استلام لا يحتوي على أصناف.';
  END IF;

  PERFORM set_config('nizam.stock_tx', '', true);
  PERFORM set_config('nizam.receipt_workflow', 'workflow_authorized', true);
  UPDATE public.stock_receipts
  SET status = 'posted',
      posted_by = v_actor.actor_id,
      posted_at = now()
  WHERE id = p_receipt_id;
  PERFORM set_config('nizam.receipt_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_receipt.post', 'stock_receipts', p_receipt_id, 'warehouses',
    jsonb_build_object(
      'receipt_number', v_rec.receipt_number,
      'warehouse_id', v_rec.warehouse_id,
      'total_quantity', v_rec.total_quantity,
      'total_cost', v_rec.total_cost,
      'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')
    )
  );
END;
$$;

-- 5.7 Low Stock Alerts Query RPC (Items at or below min_stock_level)
CREATE OR REPLACE FUNCTION public.get_low_stock_alerts(p_warehouse_id UUID DEFAULT NULL)
RETURNS TABLE (
  warehouse_id UUID,
  warehouse_code TEXT,
  warehouse_name_ar TEXT,
  item_id UUID,
  item_code TEXT,
  item_name_ar TEXT,
  unit_name_ar TEXT,
  quantity_on_hand NUMERIC(18, 4),
  min_stock_level NUMERIC(18, 4),
  shortage_quantity NUMERIC(18, 4)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_permission('inventory.warehouses.view') THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على تنبيهات المخزون.';
  END IF;

  RETURN QUERY
  SELECT
    w.id,
    w.code,
    w.name_ar,
    i.id,
    i.code,
    i.name_ar,
    u.name_ar,
    COALESCE(ws.quantity_on_hand, 0)::NUMERIC(18, 4),
    i.min_stock_level,
    GREATEST(i.min_stock_level - COALESCE(ws.quantity_on_hand, 0), 0)::NUMERIC(18, 4)
  FROM public.warehouse_stock ws
  JOIN public.warehouses w ON w.id = ws.warehouse_id
  JOIN public.items i ON i.id = ws.item_id
  JOIN public.measure_units u ON u.id = i.base_unit_id
  WHERE w.is_active = true
    AND i.is_active = true
    AND i.min_stock_level > 0
    AND ws.quantity_on_hand <= i.min_stock_level
    AND (p_warehouse_id IS NULL OR w.id = p_warehouse_id)
  ORDER BY (i.min_stock_level - ws.quantity_on_hand) DESC, i.code ASC;
END;
$$;

-- 6. Row Level Security (RLS) & Least-Privilege Grants
ALTER TABLE public.warehouses          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_categories     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.measure_units       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.items               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_stock     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_receipts      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_receipt_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements     ENABLE ROW LEVEL SECURITY;

-- Reference & Catalog Policies
DROP POLICY IF EXISTS "Inventory viewers read warehouses" ON public.warehouses;
CREATE POLICY "Inventory viewers read warehouses" ON public.warehouses
  FOR SELECT TO authenticated USING (public.has_permission('inventory.warehouses.view') OR public.is_admin());

DROP POLICY IF EXISTS "Warehouse managers manage warehouses" ON public.warehouses;
CREATE POLICY "Warehouse managers manage warehouses" ON public.warehouses
  FOR ALL TO authenticated
  USING (public.has_permission('inventory.warehouses.manage'))
  WITH CHECK (public.has_permission('inventory.warehouses.manage'));

DROP POLICY IF EXISTS "Inventory viewers read categories" ON public.item_categories;
CREATE POLICY "Inventory viewers read categories" ON public.item_categories
  FOR SELECT TO authenticated USING (public.has_permission('inventory.warehouses.view') OR public.is_admin());

DROP POLICY IF EXISTS "Item managers manage categories" ON public.item_categories;
CREATE POLICY "Item managers manage categories" ON public.item_categories
  FOR ALL TO authenticated
  USING (public.has_permission('inventory.items.manage'))
  WITH CHECK (public.has_permission('inventory.items.manage'));

DROP POLICY IF EXISTS "Inventory viewers read units" ON public.measure_units;
CREATE POLICY "Inventory viewers read units" ON public.measure_units
  FOR SELECT TO authenticated USING (public.has_permission('inventory.warehouses.view') OR public.is_admin());

DROP POLICY IF EXISTS "Item managers manage units" ON public.measure_units;
CREATE POLICY "Item managers manage units" ON public.measure_units
  FOR ALL TO authenticated
  USING (public.has_permission('inventory.items.manage'))
  WITH CHECK (public.has_permission('inventory.items.manage'));

DROP POLICY IF EXISTS "Inventory viewers read items" ON public.items;
CREATE POLICY "Inventory viewers read items" ON public.items
  FOR SELECT TO authenticated USING (public.has_permission('inventory.warehouses.view') OR public.is_admin());

DROP POLICY IF EXISTS "Item managers manage items" ON public.items;
CREATE POLICY "Item managers manage items" ON public.items
  FOR ALL TO authenticated
  USING (public.has_permission('inventory.items.manage'))
  WITH CHECK (public.has_permission('inventory.items.manage'));

-- Stock & Movements (Read-Only in RLS; all writes strictly inside SECURITY DEFINER RPCs)
DROP POLICY IF EXISTS "Inventory viewers read warehouse stock" ON public.warehouse_stock;
CREATE POLICY "Inventory viewers read warehouse stock" ON public.warehouse_stock
  FOR SELECT TO authenticated USING (public.has_permission('inventory.warehouses.view') OR public.is_admin());

DROP POLICY IF EXISTS "Inventory viewers read stock movements" ON public.stock_movements;
CREATE POLICY "Inventory viewers read stock movements" ON public.stock_movements
  FOR SELECT TO authenticated USING (public.has_permission('inventory.movements.view') OR public.is_admin());

-- Stock Receipts & Lines
DROP POLICY IF EXISTS "Receipt viewers read stock receipts" ON public.stock_receipts;
CREATE POLICY "Receipt viewers read stock receipts" ON public.stock_receipts
  FOR SELECT TO authenticated USING (public.has_permission('inventory.receipts.view') OR public.is_admin());

DROP POLICY IF EXISTS "Creators insert draft stock receipts" ON public.stock_receipts;
CREATE POLICY "Creators insert draft stock receipts" ON public.stock_receipts
  FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('inventory.receipts.create') AND created_by = auth.uid() AND status = 'draft');

DROP POLICY IF EXISTS "Creators update own draft stock receipts" ON public.stock_receipts;
CREATE POLICY "Creators update own draft stock receipts" ON public.stock_receipts
  FOR UPDATE TO authenticated
  USING (status IN ('draft', 'rejected') AND (created_by = auth.uid() OR public.is_admin()) AND public.has_permission('inventory.receipts.create'))
  WITH CHECK (status IN ('draft', 'rejected') AND (created_by = auth.uid() OR public.is_admin()) AND public.has_permission('inventory.receipts.create'));

DROP POLICY IF EXISTS "Creators delete own draft stock receipts" ON public.stock_receipts;
CREATE POLICY "Creators delete own draft stock receipts" ON public.stock_receipts
  FOR DELETE TO authenticated
  USING (status = 'draft' AND (created_by = auth.uid() OR public.is_admin()) AND public.has_permission('inventory.receipts.create'));

DROP POLICY IF EXISTS "Receipt viewers read receipt lines" ON public.stock_receipt_lines;
CREATE POLICY "Receipt viewers read receipt lines" ON public.stock_receipt_lines
  FOR SELECT TO authenticated USING (public.has_permission('inventory.receipts.view') OR public.is_admin());

DROP POLICY IF EXISTS "Creators manage draft receipt lines" ON public.stock_receipt_lines;
CREATE POLICY "Creators manage draft receipt lines" ON public.stock_receipt_lines
  FOR ALL TO authenticated
  USING (
    public.has_permission('inventory.receipts.create')
    AND EXISTS (
      SELECT 1 FROM public.stock_receipts sr
      WHERE sr.id = receipt_id AND sr.status IN ('draft', 'rejected') AND (sr.created_by = auth.uid() OR public.is_admin())
    )
  )
  WITH CHECK (
    public.has_permission('inventory.receipts.create')
    AND EXISTS (
      SELECT 1 FROM public.stock_receipts sr
      WHERE sr.id = receipt_id AND sr.status IN ('draft', 'rejected') AND (sr.created_by = auth.uid() OR public.is_admin())
    )
  );

-- Explicit Grants (Lock down PUBLIC and anon completely)
REVOKE ALL ON TABLE
  public.warehouses,
  public.item_categories,
  public.measure_units,
  public.items,
  public.warehouse_stock,
  public.stock_receipts,
  public.stock_receipt_lines,
  public.stock_movements
FROM PUBLIC, anon;

REVOKE ALL ON SEQUENCE public.stock_receipt_number_seq, public.stock_movement_number_seq FROM PUBLIC, anon;
GRANT USAGE, SELECT ON SEQUENCE public.stock_receipt_number_seq, public.stock_movement_number_seq TO authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.warehouses,
  public.item_categories,
  public.measure_units,
  public.items,
  public.stock_receipts,
  public.stock_receipt_lines
TO authenticated;

GRANT SELECT ON TABLE public.warehouse_stock, public.stock_movements TO authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.warehouse_stock, public.stock_movements FROM authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.warehouses,
  public.item_categories,
  public.measure_units,
  public.items,
  public.warehouse_stock,
  public.stock_receipts,
  public.stock_receipt_lines
TO service_role;

GRANT SELECT, INSERT ON TABLE public.stock_movements TO service_role;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.stock_movements FROM service_role;

REVOKE ALL ON FUNCTION public.inv_require_active_actor() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_draft_stock_receipt(DATE, UUID, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_stock_receipt(UUID, DATE, UUID, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_stock_receipt(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_stock_receipt(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_stock_receipt(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_stock_receipt(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_low_stock_alerts(UUID) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_draft_stock_receipt(DATE, UUID, TEXT, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_stock_receipt(UUID, DATE, UUID, TEXT, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_stock_receipt(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_stock_receipt(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_stock_receipt(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_stock_receipt(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_low_stock_alerts(UUID) TO authenticated, service_role;

COMMIT;
