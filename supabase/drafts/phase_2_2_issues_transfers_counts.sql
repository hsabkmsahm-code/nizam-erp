-- ============================================================================
-- Nizam ERP - Draft SQL: Phase 2.2 Stock Issues, Transfers & Physical Counts
-- Scope: Stock Issues (stock_issues / stock_issue_lines),
--        Warehouse Transfers (stock_transfers / stock_transfer_lines),
--        Physical Counts & Adjustments (stock_counts / stock_count_lines),
--        stock_movements direction-aware uniqueness compatibility,
--        Atomic RPCs, Locking, RLS, Least-Privilege Grants & Audit Trail.
-- Prerequisite: Builds strictly on 0001..0005 and 0008 (does NOT modify 0008).
-- Note: Trainee mission custody/issuance (Phase 2.3) and Accounting vouchers
--       (Phase 2.7 / deferred 0006) are intentionally excluded.
-- ============================================================================

BEGIN;

-- 1. Register Phase 2.2 Permissions (Mapped strictly to the 3 existing roles)
INSERT INTO public.permissions (code, module, name_ar, description_ar)
VALUES
  ('inventory.issues.view',      'warehouses', 'عرض سندات الصرف المخزني',        'الاطلاع على سندات الصرف المخزني وتفاصيلها.'),
  ('inventory.issues.create',    'warehouses', 'إنشاء وتعديل سندات الصرف',       'إنشاء مسودات سندات الصرف المخزني وتعديلها قبل الإرسال.'),
  ('inventory.issues.submit',    'warehouses', 'إرسال سندات الصرف للاعتماد',     'إرسال سندات الصرف المكتملة للمراجعة والاعتماد.'),
  ('inventory.issues.approve',   'warehouses', 'اعتماد ورفض سندات الصرف',        'اعتماد الكميات المطلوب صرفها أو رفض سند الصرف.'),
  ('inventory.issues.post',      'warehouses', 'ترحيل سندات الصرف للمخزون',      'ترحيل سندات الصرف المعتمدة وخصم الكميات من المستودع.'),
  ('inventory.transfers.view',   'warehouses', 'عرض تحويلات المستودعات',         'الاطلاع على أوامر التحويل بين المستودعات.'),
  ('inventory.transfers.create', 'warehouses', 'إنشاء وتعديل تحويلات المستودعات', 'إنشاء مسودات التحويل بين المستودعات وتعديلها قبل الإرسال.'),
  ('inventory.transfers.submit', 'warehouses', 'إرسال التحويلات للاعتماد',       'إرسال طلبات التحويل بين المستودعات للاعتماد.'),
  ('inventory.transfers.approve','warehouses', 'اعتماد ورفض تحويلات المستودعات', 'مراجعة واعتماد أو رفض التحويلات بين المستودعات.'),
  ('inventory.transfers.post',   'warehouses', 'ترحيل التحويلات بين المستودعات', 'تنفيذ الترحيل الذري للتحويل خصماً من المصدر وإضافة للوجهة.'),
  ('inventory.counts.view',      'warehouses', 'عرض محاضر الجرد والتسويات',      'الاطلاع على محاضر الجرد الفعلي وفروقات التسوية.'),
  ('inventory.counts.create',    'warehouses', 'فتح وتسجيل الجرد المخزني',       'فتح محاضر الجرد الفعلي وتسجيل الكميات المعدودة وأسباب الفروقات.'),
  ('inventory.counts.submit',    'warehouses', 'إتمام وإرسال الجرد للاعتماد',    'إقفال العد الفعلي وإرسال محضر التسوية للاعتماد.'),
  ('inventory.counts.approve',   'warehouses', 'اعتماد ورفض تسويات الجرد',       'مراجعة واعتماد أو رفض محاضر الجرد والتسويات المخزنية.'),
  ('inventory.counts.post',      'warehouses', 'ترحيل تسويات فروقات الجرد',      'ترحيل فروقات الجرد المعتمدة وإنشاء حركات التسوية المخزنية.')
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
  (r.code = 'admin' AND p.code IN (
    'inventory.issues.view', 'inventory.issues.create', 'inventory.issues.submit', 'inventory.issues.approve', 'inventory.issues.post',
    'inventory.transfers.view', 'inventory.transfers.create', 'inventory.transfers.submit', 'inventory.transfers.approve', 'inventory.transfers.post',
    'inventory.counts.view', 'inventory.counts.create', 'inventory.counts.submit', 'inventory.counts.approve', 'inventory.counts.post'
  ))
  OR (r.code = 'warehouse_manager' AND p.code IN (
    'inventory.issues.view', 'inventory.issues.create', 'inventory.issues.submit',
    'inventory.transfers.view', 'inventory.transfers.create', 'inventory.transfers.submit',
    'inventory.counts.view', 'inventory.counts.create', 'inventory.counts.submit'
  ))
  OR (r.code = 'accountant' AND p.code IN (
    'inventory.issues.view',
    'inventory.transfers.view',
    'inventory.counts.view'
  ))
)
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- 2. Extend existing stock_movements safely (without modifying 0008)
-- 2.1 Preserve before-balance for auditability on issues, transfers & count adjustments
ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS balance_before NUMERIC(18, 4) CHECK (balance_before IS NULL OR balance_before >= 0);

-- 2.2 Replace UNIQUE (document_type, source_line_id) with direction-aware
--     UNIQUE (document_type, source_line_id, movement_type) so a single
--     stock_transfer_line legitimately creates one 'transfer_out' and one 'transfer_in',
--     while strictly blocking duplicate posting in either direction.
DO $$
DECLARE
  v_old_constraint TEXT;
BEGIN
  SELECT con.conname INTO v_old_constraint
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
  WHERE nsp.nspname = 'public'
    AND rel.relname = 'stock_movements'
    AND con.contype = 'u'
    AND (
      SELECT array_agg(att.attname::text ORDER BY u.ord)
      FROM unnest(con.conkey) WITH ORDINALITY AS u(attnum, ord)
      JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = u.attnum
    ) = ARRAY['document_type', 'source_line_id'];

  IF v_old_constraint IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.stock_movements DROP CONSTRAINT %I', v_old_constraint);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'stock_movements'
      AND con.contype = 'u'
      AND (
        SELECT array_agg(att.attname::text ORDER BY u.ord)
        FROM unnest(con.conkey) WITH ORDINALITY AS u(attnum, ord)
        JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = u.attnum
      ) = ARRAY['document_type', 'source_line_id', 'movement_type']
  ) THEN
    ALTER TABLE public.stock_movements
      ADD CONSTRAINT uq_stock_movements_doc_line_type UNIQUE (document_type, source_line_id, movement_type);
  END IF;
END $$;

-- 3. Phase 2.2 Tables
-- 3.1 Stock Issues Header (سند الصرف المخزني)
CREATE SEQUENCE IF NOT EXISTS public.stock_issue_number_seq START 1 INCREMENT 1;

CREATE TABLE IF NOT EXISTS public.stock_issues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_number TEXT UNIQUE NOT NULL,
  issue_date DATE NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  department_code TEXT REFERENCES public.departments(code) ON DELETE RESTRICT,
  beneficiary_name TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  issue_reason TEXT NOT NULL,
  reference_request_id UUID REFERENCES public.approval_requests(id) ON DELETE SET NULL,
  reference_request_no TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'posted', 'rejected')),
  total_requested_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_requested_quantity >= 0),
  total_approved_quantity NUMERIC(18, 4) CHECK (total_approved_quantity IS NULL OR total_approved_quantity >= 0),
  total_issued_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_issued_quantity >= 0),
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

-- 3.2 Stock Issue Lines (تفاصيل الصرف)
CREATE TABLE IF NOT EXISTS public.stock_issue_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id UUID NOT NULL REFERENCES public.stock_issues(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  requested_quantity NUMERIC(18, 4) NOT NULL CHECK (requested_quantity > 0),
  approved_quantity NUMERIC(18, 4) CHECK (approved_quantity IS NULL OR (approved_quantity >= 0 AND approved_quantity <= requested_quantity)),
  issued_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (issued_quantity >= 0),
  variant_label TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (issue_id, line_no),
  CHECK (approved_quantity IS NULL OR issued_quantity <= approved_quantity)
);

-- 3.3 Stock Transfers Header (التحويل بين المستودعات)
CREATE SEQUENCE IF NOT EXISTS public.stock_transfer_number_seq START 1 INCREMENT 1;

CREATE TABLE IF NOT EXISTS public.stock_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_number TEXT UNIQUE NOT NULL,
  transfer_date DATE NOT NULL,
  from_warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  to_warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'posted', 'rejected')),
  total_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_quantity >= 0),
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
  CHECK (from_warehouse_id <> to_warehouse_id)
);

-- 3.4 Stock Transfer Lines
CREATE TABLE IF NOT EXISTS public.stock_transfer_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id UUID NOT NULL REFERENCES public.stock_transfers(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
  variant_label TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (transfer_id, line_no)
);

-- 3.5 Stock Counts Header (محاضر الجرد المخزني)
CREATE SEQUENCE IF NOT EXISTS public.stock_count_number_seq START 1 INCREMENT 1;

CREATE TABLE IF NOT EXISTS public.stock_counts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  count_number TEXT UNIQUE NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  count_start_date DATE NOT NULL,
  count_end_date DATE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  counted_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  counted_by_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'pending_approval', 'approved', 'posted', 'rejected')),
  notes TEXT,
  total_items_count INT NOT NULL DEFAULT 0 CHECK (total_items_count >= 0),
  discrepancy_items_count INT NOT NULL DEFAULT 0 CHECK (discrepancy_items_count >= 0),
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
  CHECK (count_end_date IS NULL OR count_end_date >= count_start_date)
);

-- 3.6 Stock Count Lines (تفاصيل الجرد وفروقاته + بصمة التزامن)
CREATE TABLE IF NOT EXISTS public.stock_count_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  count_id UUID NOT NULL REFERENCES public.stock_counts(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.measure_units(id) ON DELETE RESTRICT,
  system_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (system_quantity >= 0),
  counted_quantity NUMERIC(18, 4) CHECK (counted_quantity IS NULL OR counted_quantity >= 0),
  variance_quantity NUMERIC(18, 4),
  variance_reason TEXT,
  notes TEXT,
  snapshot_taken_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  snapshot_movement_at TIMESTAMPTZ,
  snapshot_movement_count BIGINT NOT NULL DEFAULT 0 CHECK (snapshot_movement_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (count_id, line_no),
  UNIQUE (count_id, item_id)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_stock_issues_status_date ON public.stock_issues(status, issue_date DESC);
CREATE INDEX IF NOT EXISTS idx_stock_issues_wh_date ON public.stock_issues(warehouse_id, issue_date DESC);
CREATE INDEX IF NOT EXISTS idx_stock_issues_dept ON public.stock_issues(department_code, issue_date DESC);
CREATE INDEX IF NOT EXISTS idx_stock_issue_lines_issue ON public.stock_issue_lines(issue_id, line_no);
CREATE INDEX IF NOT EXISTS idx_stock_issue_lines_item ON public.stock_issue_lines(item_id);

CREATE INDEX IF NOT EXISTS idx_stock_transfers_status_date ON public.stock_transfers(status, transfer_date DESC);
CREATE INDEX IF NOT EXISTS idx_stock_transfers_from_wh ON public.stock_transfers(from_warehouse_id, transfer_date DESC);
CREATE INDEX IF NOT EXISTS idx_stock_transfers_to_wh ON public.stock_transfers(to_warehouse_id, transfer_date DESC);
CREATE INDEX IF NOT EXISTS idx_stock_transfer_lines_transfer ON public.stock_transfer_lines(transfer_id, line_no);
CREATE INDEX IF NOT EXISTS idx_stock_transfer_lines_item ON public.stock_transfer_lines(item_id);

CREATE INDEX IF NOT EXISTS idx_stock_counts_status_date ON public.stock_counts(status, count_start_date DESC);
CREATE INDEX IF NOT EXISTS idx_stock_counts_wh_date ON public.stock_counts(warehouse_id, count_start_date DESC);
CREATE INDEX IF NOT EXISTS idx_stock_count_lines_count ON public.stock_count_lines(count_id, line_no);
CREATE INDEX IF NOT EXISTS idx_stock_count_lines_item ON public.stock_count_lines(item_id);

-- 4. Validation & Immutability Triggers
-- 4.1 Stock Issues Protection
CREATE OR REPLACE FUNCTION public.protect_stock_issues()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wf TEXT;
  v_sync TEXT;
BEGIN
  v_wf := current_setting('nizam.issue_workflow', true);
  v_sync := current_setting('nizam.issue_totals_sync', true);

  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('pending_approval', 'approved', 'posted') THEN
      RAISE EXCEPTION 'لا يمكن حذف سند صرف مرسل للاعتماد أو معتمد أو مرحّل.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(TRIM(NEW.issue_number), '') = '' THEN
      NEW.issue_number := 'ISS-' || to_char(NEW.issue_date, 'YYYY') || '-' || lpad(nextval('public.stock_issue_number_seq')::text, 5, '0');
    END IF;
    IF v_wf IS DISTINCT FROM 'create_authorized' THEN
      NEW.status := 'draft';
      NEW.submitted_by := NULL; NEW.submitted_at := NULL;
      NEW.approved_by := NULL;  NEW.approved_by_name := NULL; NEW.approved_at := NULL;
      NEW.rejected_by := NULL;  NEW.rejected_at := NULL;      NEW.rejection_reason := NULL;
      NEW.posted_by := NULL;    NEW.posted_at := NULL;
      NEW.total_approved_quantity := NULL;
      NEW.total_issued_quantity := 0;
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- UPDATE
  IF OLD.status = 'posted' THEN
    RAISE EXCEPTION 'سندات الصرف المرحلة محمية بالكامل ولا يمكن تعديلها أو حذفها.';
  END IF;

  IF v_sync = '1' THEN
    IF OLD.status NOT IN ('draft', 'rejected') AND v_wf IS DISTINCT FROM 'workflow_authorized' THEN
      RAISE EXCEPTION 'لا يمكن تعديل مجاميع سند صرف غير مسودة.';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF OLD.status IN ('pending_approval', 'approved') AND v_wf IS DISTINCT FROM 'workflow_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تعديل سند صرف قيد الاعتماد أو معتمد بشكل مباشر؛ استخدم إجراءات الاعتماد والترحيل المعتمدة.';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     AND v_wf IS DISTINCT FROM 'workflow_authorized'
     AND v_wf IS DISTINCT FROM 'update_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تغيير حالة سند الصرف مباشرة خارج دورة العمل المعتمدة.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_stock_issues ON public.stock_issues;
CREATE TRIGGER trg_protect_stock_issues
  BEFORE INSERT OR UPDATE OR DELETE ON public.stock_issues
  FOR EACH ROW EXECUTE FUNCTION public.protect_stock_issues();

CREATE OR REPLACE FUNCTION public.protect_stock_issue_lines()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_issue_id UUID;
  v_status TEXT;
  v_wf TEXT;
  v_item RECORD;
  v_unit RECORD;
BEGIN
  v_wf := current_setting('nizam.issue_workflow', true);
  v_issue_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.issue_id ELSE NEW.issue_id END;

  SELECT status INTO v_status FROM public.stock_issues WHERE id = v_issue_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الصرف المرتبط غير موجود.';
  END IF;

  IF v_status = 'posted' THEN
    RAISE EXCEPTION 'لا يمكن تعديل أو حذف أسطر سند صرف مرحّل.';
  END IF;
  IF v_status IN ('pending_approval', 'approved') AND v_wf IS DISTINCT FROM 'workflow_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تعديل أو حذف أسطر سند صرف مرسل للاعتماد أو معتمد.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  IF NEW.requested_quantity <= 0 THEN
    RAISE EXCEPTION 'يجب أن تكون الكمية المطلوبة أكبر من الصفر.';
  END IF;
  IF NEW.approved_quantity IS NOT NULL AND (NEW.approved_quantity < 0 OR NEW.approved_quantity > NEW.requested_quantity) THEN
    RAISE EXCEPTION 'الكمية المعتمدة يجب أن تكون بين الصفر والكمية المطلوبة.';
  END IF;
  IF NEW.issued_quantity < 0 OR (NEW.approved_quantity IS NOT NULL AND NEW.issued_quantity > NEW.approved_quantity) THEN
    RAISE EXCEPTION 'الكمية المصروفة لا يمكن أن تتجاوز الكمية المعتمدة.';
  END IF;
  IF v_wf IS DISTINCT FROM 'workflow_authorized' THEN
    NEW.approved_quantity := NULL;
    NEW.issued_quantity := 0;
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
  IF NOT v_unit.allow_fractional THEN
    IF NEW.requested_quantity <> trunc(NEW.requested_quantity)
       OR (NEW.approved_quantity IS NOT NULL AND NEW.approved_quantity <> trunc(NEW.approved_quantity))
       OR NEW.issued_quantity <> trunc(NEW.issued_quantity) THEN
      RAISE EXCEPTION 'وحدة القياس المحددة لهذا الصنف لا تقبل الكسور العشرية.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_stock_issue_lines ON public.stock_issue_lines;
CREATE TRIGGER trg_protect_stock_issue_lines
  BEFORE INSERT OR UPDATE OR DELETE ON public.stock_issue_lines
  FOR EACH ROW EXECUTE FUNCTION public.protect_stock_issue_lines();

CREATE OR REPLACE FUNCTION public.sync_stock_issue_totals()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_issue_id UUID;
  v_req NUMERIC(18, 4);
  v_app NUMERIC(18, 4);
  v_iss NUMERIC(18, 4);
BEGIN
  v_issue_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.issue_id ELSE NEW.issue_id END;
  IF NOT EXISTS (SELECT 1 FROM public.stock_issues WHERE id = v_issue_id) THEN
    RETURN NULL;
  END IF;

  SELECT
    COALESCE(SUM(requested_quantity), 0),
    CASE WHEN COUNT(*) FILTER (WHERE approved_quantity IS NOT NULL) > 0
         THEN COALESCE(SUM(approved_quantity), 0)
         ELSE NULL
    END,
    COALESCE(SUM(issued_quantity), 0)
  INTO v_req, v_app, v_iss
  FROM public.stock_issue_lines
  WHERE issue_id = v_issue_id;

  PERFORM set_config('nizam.issue_totals_sync', '1', true);
  UPDATE public.stock_issues
  SET total_requested_quantity = v_req,
      total_approved_quantity = v_app,
      total_issued_quantity = v_iss
  WHERE id = v_issue_id;
  PERFORM set_config('nizam.issue_totals_sync', '', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_stock_issue_totals ON public.stock_issue_lines;
CREATE TRIGGER trg_sync_stock_issue_totals
  AFTER INSERT OR UPDATE OR DELETE ON public.stock_issue_lines
  FOR EACH ROW EXECUTE FUNCTION public.sync_stock_issue_totals();

-- 4.2 Stock Transfers Protection
CREATE OR REPLACE FUNCTION public.protect_stock_transfers()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wf TEXT;
  v_sync TEXT;
BEGIN
  v_wf := current_setting('nizam.transfer_workflow', true);
  v_sync := current_setting('nizam.transfer_totals_sync', true);

  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('pending_approval', 'approved', 'posted') THEN
      RAISE EXCEPTION 'لا يمكن حذف أمر تحويل مرسل للاعتماد أو معتمد أو مرحّل.';
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.from_warehouse_id = NEW.to_warehouse_id THEN
    RAISE EXCEPTION 'لا يمكن التحويل من المستودع إلى المستودع نفسه.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(TRIM(NEW.transfer_number), '') = '' THEN
      NEW.transfer_number := 'TRF-' || to_char(NEW.transfer_date, 'YYYY') || '-' || lpad(nextval('public.stock_transfer_number_seq')::text, 5, '0');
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
    RAISE EXCEPTION 'أوامر التحويل المرحلة محمية بالكامل ولا يمكن تعديلها أو حذفها.';
  END IF;

  IF v_sync = '1' THEN
    IF OLD.status NOT IN ('draft', 'rejected') AND v_wf IS DISTINCT FROM 'workflow_authorized' THEN
      RAISE EXCEPTION 'لا يمكن تعديل مجاميع أمر تحويل غير مسودة.';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF OLD.status IN ('pending_approval', 'approved') AND v_wf IS DISTINCT FROM 'workflow_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تعديل أمر تحويل قيد الاعتماد أو معتمد بشكل مباشر؛ استخدم إجراءات الاعتماد والترحيل المعتمدة.';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     AND v_wf IS DISTINCT FROM 'workflow_authorized'
     AND v_wf IS DISTINCT FROM 'update_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تغيير حالة أمر التحويل مباشرة خارج دورة العمل المعتمدة.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_stock_transfers ON public.stock_transfers;
CREATE TRIGGER trg_protect_stock_transfers
  BEFORE INSERT OR UPDATE OR DELETE ON public.stock_transfers
  FOR EACH ROW EXECUTE FUNCTION public.protect_stock_transfers();

CREATE OR REPLACE FUNCTION public.protect_stock_transfer_lines()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_transfer_id UUID;
  v_status TEXT;
  v_item RECORD;
  v_unit RECORD;
BEGIN
  v_transfer_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.transfer_id ELSE NEW.transfer_id END;
  SELECT status INTO v_status FROM public.stock_transfers WHERE id = v_transfer_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'أمر التحويل المرتبط غير موجود.';
  END IF;
  IF v_status IN ('pending_approval', 'approved', 'posted') THEN
    RAISE EXCEPTION 'لا يمكن تعديل أو حذف أسطر أمر تحويل مرسل للاعتماد أو معتمد أو مرحّل.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  IF NEW.quantity <= 0 THEN
    RAISE EXCEPTION 'يجب أن تكون الكمية المحولة أكبر من الصفر.';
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

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_stock_transfer_lines ON public.stock_transfer_lines;
CREATE TRIGGER trg_protect_stock_transfer_lines
  BEFORE INSERT OR UPDATE OR DELETE ON public.stock_transfer_lines
  FOR EACH ROW EXECUTE FUNCTION public.protect_stock_transfer_lines();

CREATE OR REPLACE FUNCTION public.sync_stock_transfer_totals()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_transfer_id UUID;
  v_qty NUMERIC(18, 4);
BEGIN
  v_transfer_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.transfer_id ELSE NEW.transfer_id END;
  IF NOT EXISTS (SELECT 1 FROM public.stock_transfers WHERE id = v_transfer_id) THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(SUM(quantity), 0) INTO v_qty
  FROM public.stock_transfer_lines
  WHERE transfer_id = v_transfer_id;

  PERFORM set_config('nizam.transfer_totals_sync', '1', true);
  UPDATE public.stock_transfers
  SET total_quantity = v_qty
  WHERE id = v_transfer_id;
  PERFORM set_config('nizam.transfer_totals_sync', '', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_stock_transfer_totals ON public.stock_transfer_lines;
CREATE TRIGGER trg_sync_stock_transfer_totals
  AFTER INSERT OR UPDATE OR DELETE ON public.stock_transfer_lines
  FOR EACH ROW EXECUTE FUNCTION public.sync_stock_transfer_totals();

-- 4.3 Stock Counts Protection
CREATE OR REPLACE FUNCTION public.protect_stock_counts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wf TEXT;
  v_sync TEXT;
BEGIN
  v_wf := current_setting('nizam.count_workflow', true);
  v_sync := current_setting('nizam.count_totals_sync', true);

  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('pending_approval', 'approved', 'posted') THEN
      RAISE EXCEPTION 'لا يمكن حذف محضر جرد مرسل للاعتماد أو معتمد أو مرحّل.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(TRIM(NEW.count_number), '') = '' THEN
      NEW.count_number := 'CNT-' || to_char(NEW.count_start_date, 'YYYY') || '-' || lpad(nextval('public.stock_count_number_seq')::text, 5, '0');
    END IF;
    IF v_wf IS DISTINCT FROM 'create_authorized' THEN
      NEW.status := 'in_progress';
      NEW.completed_at := NULL;
      NEW.count_end_date := NULL;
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
    RAISE EXCEPTION 'محاضر الجرد المرحلة محمية بالكامل ولا يمكن تعديلها أو حذفها.';
  END IF;

  IF v_sync = '1' THEN
    IF OLD.status NOT IN ('in_progress', 'rejected') AND v_wf IS DISTINCT FROM 'workflow_authorized' THEN
      RAISE EXCEPTION 'لا يمكن تعديل ملخص محضر جرد قيد الاعتماد أو معتمد.';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF OLD.status IN ('pending_approval', 'approved') AND v_wf IS DISTINCT FROM 'workflow_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تعديل محضر جرد قيد الاعتماد أو معتمد بشكل مباشر؛ استخدم إجراءات الاعتماد والترحيل المعتمدة.';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     AND v_wf IS DISTINCT FROM 'workflow_authorized'
     AND v_wf IS DISTINCT FROM 'update_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تغيير حالة محضر الجرد مباشرة خارج دورة العمل المعتمدة.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_stock_counts ON public.stock_counts;
CREATE TRIGGER trg_protect_stock_counts
  BEFORE INSERT OR UPDATE OR DELETE ON public.stock_counts
  FOR EACH ROW EXECUTE FUNCTION public.protect_stock_counts();

CREATE OR REPLACE FUNCTION public.protect_stock_count_lines()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count_id UUID;
  v_status TEXT;
  v_wf TEXT;
  v_item RECORD;
  v_unit RECORD;
BEGIN
  v_wf := current_setting('nizam.count_workflow', true);
  v_count_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.count_id ELSE NEW.count_id END;

  SELECT status INTO v_status FROM public.stock_counts WHERE id = v_count_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'محضر الجرد المرتبط غير موجود.';
  END IF;
  IF v_status IN ('pending_approval', 'approved', 'posted') THEN
    RAISE EXCEPTION 'لا يمكن تعديل أو حذف أسطر محضر جرد مرسل للاعتماد أو معتمد أو مرحّل.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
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

  -- Prevent tampering with snapshot fields outside authorized snapshot open/refresh RPCs
  IF TG_OP = 'UPDATE' AND v_wf IS DISTINCT FROM 'snapshot_authorized' THEN
    IF NEW.system_quantity IS DISTINCT FROM OLD.system_quantity
       OR NEW.snapshot_taken_at IS DISTINCT FROM OLD.snapshot_taken_at
       OR NEW.snapshot_movement_at IS DISTINCT FROM OLD.snapshot_movement_at
       OR NEW.snapshot_movement_count IS DISTINCT FROM OLD.snapshot_movement_count THEN
      RAISE EXCEPTION 'لا يمكن تعديل الرصيد النظامي الملتقط أو بصمة الحركة يدوياً؛ استخدم تحديث لقطة الجرد المعتمدة.';
    END IF;
  END IF;

  IF NEW.counted_quantity IS NOT NULL THEN
    IF NEW.counted_quantity < 0 THEN
      RAISE EXCEPTION 'الرصيد الفعلي المعدود لا يمكن أن يكون سالباً.';
    END IF;
    IF NOT v_unit.allow_fractional AND NEW.counted_quantity <> trunc(NEW.counted_quantity) THEN
      RAISE EXCEPTION 'وحدة القياس المحددة لهذا الصنف لا تقبل الكسور العشرية.';
    END IF;
    NEW.variance_quantity := NEW.counted_quantity - NEW.system_quantity;
  ELSE
    NEW.variance_quantity := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_stock_count_lines ON public.stock_count_lines;
CREATE TRIGGER trg_protect_stock_count_lines
  BEFORE INSERT OR UPDATE OR DELETE ON public.stock_count_lines
  FOR EACH ROW EXECUTE FUNCTION public.protect_stock_count_lines();

CREATE OR REPLACE FUNCTION public.sync_stock_count_totals()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count_id UUID;
  v_total INT;
  v_diff INT;
BEGIN
  v_count_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.count_id ELSE NEW.count_id END;
  IF NOT EXISTS (SELECT 1 FROM public.stock_counts WHERE id = v_count_id) THEN
    RETURN NULL;
  END IF;

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE variance_quantity IS NOT NULL AND variance_quantity <> 0)
  INTO v_total, v_diff
  FROM public.stock_count_lines
  WHERE count_id = v_count_id;

  PERFORM set_config('nizam.count_totals_sync', '1', true);
  UPDATE public.stock_counts
  SET total_items_count = v_total,
      discrepancy_items_count = v_diff
  WHERE id = v_count_id;
  PERFORM set_config('nizam.count_totals_sync', '', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_stock_count_totals ON public.stock_count_lines;
CREATE TRIGGER trg_sync_stock_count_totals
  AFTER INSERT OR UPDATE OR DELETE ON public.stock_count_lines
  FOR EACH ROW EXECUTE FUNCTION public.sync_stock_count_totals();

-- 5. Transactional RPC Functions (Atomic Workflow, Locking, Separation of Duties)
-- ============================================================================
-- 5A. Stock Issues RPCs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_draft_stock_issue(
  p_issue_date DATE,
  p_warehouse_id UUID,
  p_department_code TEXT,
  p_beneficiary_name TEXT,
  p_recipient_name TEXT,
  p_issue_reason TEXT,
  p_reference_request_no TEXT,
  p_notes TEXT,
  p_lines JSONB,
  p_reference_request_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_wh RECORD;
  v_dept_code TEXT;
  v_issue_id UUID;
  v_issue_no TEXT;
  v_line JSONB;
  v_idx INT := 0;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.issues.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إنشاء سندات الصرف المخزني.';
  END IF;
  IF p_issue_date IS NULL THEN
    RAISE EXCEPTION 'تاريخ سند الصرف مطلوب.';
  END IF;
  IF COALESCE(TRIM(p_beneficiary_name), '') = '' THEN
    RAISE EXCEPTION 'اسم الجهة المستفيدة مطلوب.';
  END IF;
  IF COALESCE(TRIM(p_recipient_name), '') = '' THEN
    RAISE EXCEPTION 'اسم المستلم مطلوب.';
  END IF;
  IF COALESCE(TRIM(p_issue_reason), '') = '' THEN
    RAISE EXCEPTION 'سبب الصرف مطلوب.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي سند الصرف على صنف واحد على الأقل.';
  END IF;

  SELECT id, is_active INTO v_wh FROM public.warehouses WHERE id = p_warehouse_id;
  IF NOT FOUND OR NOT v_wh.is_active THEN
    RAISE EXCEPTION 'المستودع المصدر غير موجود أو موقوف.';
  END IF;

  v_dept_code := NULLIF(TRIM(COALESCE(p_department_code, '')), '');
  IF v_dept_code IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.departments WHERE code = v_dept_code AND is_active = true) THEN
      RAISE EXCEPTION 'القسم المستفيد المحدد غير موجود أو موقوف.';
    END IF;
  END IF;

  PERFORM set_config('nizam.issue_workflow', 'create_authorized', true);
  INSERT INTO public.stock_issues (
    issue_number, issue_date, warehouse_id, department_code, beneficiary_name,
    recipient_name, issue_reason, reference_request_id, reference_request_no,
    notes, status, created_by, created_by_name
  )
  VALUES (
    '', p_issue_date, p_warehouse_id, v_dept_code, TRIM(p_beneficiary_name),
    TRIM(p_recipient_name), TRIM(p_issue_reason), p_reference_request_id,
    NULLIF(TRIM(COALESCE(p_reference_request_no, '')), ''),
    NULLIF(TRIM(COALESCE(p_notes, '')), ''),
    'draft', v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, issue_number INTO v_issue_id, v_issue_no;
  PERFORM set_config('nizam.issue_workflow', '', true);

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    INSERT INTO public.stock_issue_lines (
      issue_id, line_no, item_id, unit_id, requested_quantity, variant_label, notes
    )
    VALUES (
      v_issue_id,
      v_idx,
      NULLIF(TRIM(COALESCE(v_line->>'item_id', '')), '')::UUID,
      NULLIF(TRIM(COALESCE(v_line->>'unit_id', '')), '')::UUID,
      (v_line->>'requested_quantity')::NUMERIC(18, 4),
      NULLIF(TRIM(COALESCE(v_line->>'variant_label', '')), ''),
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_issue.create', 'stock_issues', v_issue_id, COALESCE(v_dept_code, 'warehouses'),
    jsonb_build_object(
      'issue_number', v_issue_no,
      'warehouse_id', p_warehouse_id,
      'beneficiary_name', TRIM(p_beneficiary_name),
      'lines_count', v_idx
    )
  );

  RETURN v_issue_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_draft_stock_issue(
  p_issue_id UUID,
  p_issue_date DATE,
  p_warehouse_id UUID,
  p_department_code TEXT,
  p_beneficiary_name TEXT,
  p_recipient_name TEXT,
  p_issue_reason TEXT,
  p_reference_request_no TEXT,
  p_notes TEXT,
  p_lines JSONB,
  p_reference_request_id UUID DEFAULT NULL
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
  v_dept_code TEXT;
  v_line JSONB;
  v_idx INT := 0;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.issues.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل سندات الصرف المخزني.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_issues WHERE id = p_issue_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الصرف غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل سند صرف بعد إرساله للاعتماد أو ترحيله.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ السند أو المدير فقط تعديل المسودة.';
  END IF;
  IF p_issue_date IS NULL OR COALESCE(TRIM(p_beneficiary_name), '') = '' OR COALESCE(TRIM(p_recipient_name), '') = '' OR COALESCE(TRIM(p_issue_reason), '') = '' THEN
    RAISE EXCEPTION 'تاريخ الصرف والجهة المستفيدة والمستلم وسبب الصرف حقول مطلوبة.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي سند الصرف على صنف واحد على الأقل.';
  END IF;

  SELECT id, is_active INTO v_wh FROM public.warehouses WHERE id = p_warehouse_id;
  IF NOT FOUND OR NOT v_wh.is_active THEN
    RAISE EXCEPTION 'المستودع المصدر غير موجود أو موقوف.';
  END IF;

  v_dept_code := NULLIF(TRIM(COALESCE(p_department_code, '')), '');
  IF v_dept_code IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.departments WHERE code = v_dept_code AND is_active = true) THEN
      RAISE EXCEPTION 'القسم المستفيد المحدد غير موجود أو موقوف.';
    END IF;
  END IF;

  PERFORM set_config('nizam.issue_workflow', 'update_authorized', true);
  UPDATE public.stock_issues
  SET issue_date = p_issue_date,
      warehouse_id = p_warehouse_id,
      department_code = v_dept_code,
      beneficiary_name = TRIM(p_beneficiary_name),
      recipient_name = TRIM(p_recipient_name),
      issue_reason = TRIM(p_issue_reason),
      reference_request_id = p_reference_request_id,
      reference_request_no = NULLIF(TRIM(COALESCE(p_reference_request_no, '')), ''),
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_issue_id;
  PERFORM set_config('nizam.issue_workflow', '', true);

  DELETE FROM public.stock_issue_lines WHERE issue_id = p_issue_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    INSERT INTO public.stock_issue_lines (
      issue_id, line_no, item_id, unit_id, requested_quantity, variant_label, notes
    )
    VALUES (
      p_issue_id,
      v_idx,
      NULLIF(TRIM(COALESCE(v_line->>'item_id', '')), '')::UUID,
      NULLIF(TRIM(COALESCE(v_line->>'unit_id', '')), '')::UUID,
      (v_line->>'requested_quantity')::NUMERIC(18, 4),
      NULLIF(TRIM(COALESCE(v_line->>'variant_label', '')), ''),
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_issue.update', 'stock_issues', p_issue_id, COALESCE(v_dept_code, 'warehouses'),
    jsonb_build_object('issue_number', v_rec.issue_number, 'lines_count', v_idx)
  );

  RETURN p_issue_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_stock_issue(
  p_issue_id UUID,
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
  IF NOT public.has_permission('inventory.issues.submit') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إرسال سندات الصرف للاعتماد.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_issues WHERE id = p_issue_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الصرف غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن إرسال السند للاعتماد إلا من حالة مسودة أو مرفوض.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ السند أو المدير فقط إرساله للاعتماد.';
  END IF;

  SELECT COUNT(*) INTO v_line_count FROM public.stock_issue_lines WHERE issue_id = p_issue_id;
  IF v_line_count < 1 THEN
    RAISE EXCEPTION 'لا يمكن إرسال سند صرف خالٍ من الأصناف.';
  END IF;

  PERFORM set_config('nizam.issue_workflow', 'workflow_authorized', true);
  UPDATE public.stock_issues
  SET status = 'pending_approval',
      submitted_by = v_actor.actor_id,
      submitted_at = now(),
      rejection_reason = NULL
  WHERE id = p_issue_id;
  PERFORM set_config('nizam.issue_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_issue.submit', 'stock_issues', p_issue_id, COALESCE(v_rec.department_code, 'warehouses'),
    jsonb_build_object('issue_number', v_rec.issue_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), ''))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_stock_issue(
  p_issue_id UUID,
  p_notes TEXT DEFAULT NULL,
  p_approved_lines JSONB DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_item JSONB;
  v_line_id UUID;
  v_app_qty NUMERIC(18, 4);
  v_total_app NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.issues.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية اعتماد سندات الصرف المخزني.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_issues WHERE id = p_issue_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الصرف غير موجود.';
  END IF;
  IF v_rec.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'يمكن اعتماد سندات الصرف المرسلة للاعتماد فقط.';
  END IF;
  IF v_rec.created_by = v_actor.actor_id THEN
    RAISE EXCEPTION 'لا يسمح لمنشئ سند الصرف باعتماده بنفسه (فصل المهام).';
  END IF;

  PERFORM set_config('nizam.issue_workflow', 'workflow_authorized', true);

  IF p_approved_lines IS NULL THEN
    UPDATE public.stock_issue_lines
    SET approved_quantity = requested_quantity
    WHERE issue_id = p_issue_id;
  ELSE
    IF jsonb_typeof(p_approved_lines) <> 'array' THEN
      RAISE EXCEPTION 'صيغة الكميات المعتمدة غير صالحة.';
    END IF;
    -- Initialize unmentioned lines to requested_quantity first, then apply overrides
    UPDATE public.stock_issue_lines
    SET approved_quantity = requested_quantity
    WHERE issue_id = p_issue_id;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_approved_lines)
    LOOP
      v_line_id := (v_item->>'line_id')::UUID;
      v_app_qty := (v_item->>'approved_quantity')::NUMERIC(18, 4);
      UPDATE public.stock_issue_lines
      SET approved_quantity = v_app_qty
      WHERE id = v_line_id AND issue_id = p_issue_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'سطر الصرف المحدد غير موجود ضمن هذا السند.';
      END IF;
    END LOOP;
  END IF;

  SELECT COALESCE(SUM(approved_quantity), 0) INTO v_total_app
  FROM public.stock_issue_lines
  WHERE issue_id = p_issue_id;
  IF v_total_app <= 0 THEN
    RAISE EXCEPTION 'يجب اعتماد كمية موجبة واحدة على الأقل، أو رفض السند.';
  END IF;

  UPDATE public.stock_issues
  SET status = 'approved',
      approved_by = v_actor.actor_id,
      approved_by_name = v_actor.actor_name,
      approved_at = now()
  WHERE id = p_issue_id;
  PERFORM set_config('nizam.issue_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_issue.approve', 'stock_issues', p_issue_id, COALESCE(v_rec.department_code, 'warehouses'),
    jsonb_build_object(
      'issue_number', v_rec.issue_number,
      'total_approved_quantity', v_total_app,
      'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_stock_issue(
  p_issue_id UUID,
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
  IF NOT public.has_permission('inventory.issues.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية رفض سندات الصرف.';
  END IF;

  v_reason := TRIM(COALESCE(p_reason, ''));
  IF v_reason = '' THEN
    RAISE EXCEPTION 'يجب توضيح سبب الرفض.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_issues WHERE id = p_issue_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الصرف غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('pending_approval', 'approved') THEN
    RAISE EXCEPTION 'يمكن رفض سندات الصرف المرسلة للاعتماد أو المعتمدة قبل الترحيل فقط.';
  END IF;

  PERFORM set_config('nizam.issue_workflow', 'workflow_authorized', true);
  UPDATE public.stock_issue_lines
  SET approved_quantity = NULL,
      issued_quantity = 0
  WHERE issue_id = p_issue_id;

  UPDATE public.stock_issues
  SET status = 'rejected',
      rejected_by = v_actor.actor_id,
      rejected_at = now(),
      rejection_reason = v_reason
  WHERE id = p_issue_id;
  PERFORM set_config('nizam.issue_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_issue.reject', 'stock_issues', p_issue_id, COALESCE(v_rec.department_code, 'warehouses'),
    jsonb_build_object('issue_number', v_rec.issue_number, 'reason', v_reason)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.post_stock_issue(
  p_issue_id UUID,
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
  v_ws RECORD;
  v_qty NUMERIC(18, 4);
  v_before NUMERIC(18, 4);
  v_after NUMERIC(18, 4);
  v_posted_lines INT := 0;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.issues.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل سندات الصرف إلى المخزون.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_issues WHERE id = p_issue_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الصرف غير موجود.';
  END IF;
  IF v_rec.status = 'posted' THEN
    RAISE EXCEPTION 'تم ترحيل سند الصرف مسبقاً ولا يمكن إعادة ترحيله.';
  END IF;
  IF v_rec.status <> 'approved' THEN
    RAISE EXCEPTION 'لا يمكن ترحيل سند صرف غير معتمد؛ يجب اعتماده أولاً.';
  END IF;

  SELECT id, is_active INTO v_wh FROM public.warehouses WHERE id = v_rec.warehouse_id;
  IF NOT FOUND OR NOT v_wh.is_active THEN
    RAISE EXCEPTION 'المستودع المصدر موقوف أو غير موجود.';
  END IF;

  PERFORM set_config('nizam.stock_tx', 'authorized', true);
  PERFORM set_config('nizam.issue_workflow', 'workflow_authorized', true);

  -- Lock warehouse_stock rows in deterministic item_id order to avoid deadlocks
  PERFORM ws.id
  FROM public.warehouse_stock ws
  WHERE ws.warehouse_id = v_rec.warehouse_id
    AND ws.item_id IN (SELECT item_id FROM public.stock_issue_lines WHERE issue_id = p_issue_id)
  ORDER BY ws.item_id ASC
  FOR UPDATE;

  FOR v_line IN
    SELECT sil.*, i.name_ar AS item_name, i.code AS item_code, i.is_active AS item_active, i.base_unit_id
    FROM public.stock_issue_lines sil
    JOIN public.items i ON i.id = sil.item_id
    WHERE sil.issue_id = p_issue_id
    ORDER BY sil.item_id ASC, sil.line_no ASC
  LOOP
    v_qty := COALESCE(v_line.approved_quantity, v_line.requested_quantity);
    IF v_qty = 0 THEN
      CONTINUE;
    END IF;
    v_posted_lines := v_posted_lines + 1;

    IF NOT v_line.item_active THEN
      RAISE EXCEPTION 'يحتوي السند على صنف موقوف (%) ولا يمكن ترحيله.', v_line.item_name;
    END IF;
    IF v_line.unit_id <> v_line.base_unit_id THEN
      RAISE EXCEPTION 'وحدة القياس للصنف (%) لا تطابق وحدته الأساسية.', v_line.item_name;
    END IF;

    SELECT * INTO v_ws
    FROM public.warehouse_stock
    WHERE warehouse_id = v_rec.warehouse_id AND item_id = v_line.item_id
    FOR UPDATE;

    v_before := COALESCE(v_ws.quantity_on_hand, 0);
    IF v_before < v_qty THEN
      RAISE EXCEPTION 'الرصيد المتاح للصنف (%) في المستودع هو (%) فقط، وهو أقل من الكمية المطلوب صرفها (%).',
        v_line.item_name, v_before, v_qty;
    END IF;

    v_after := v_before - v_qty;

    UPDATE public.warehouse_stock
    SET quantity_on_hand = v_after,
        last_movement_at = now()
    WHERE id = v_ws.id;

    UPDATE public.stock_issue_lines
    SET issued_quantity = v_qty
    WHERE id = v_line.id;

    INSERT INTO public.stock_movements (
      movement_number, item_id, warehouse_id, movement_type,
      document_type, document_id, source_line_id, document_number,
      unit_id, quantity, signed_quantity, unit_cost, total_cost,
      balance_before, balance_after, movement_date, created_by, created_by_name
    )
    VALUES (
      '', v_line.item_id, v_rec.warehouse_id, 'issue_out',
      'stock_issue', v_rec.id, v_line.id, v_rec.issue_number,
      v_line.unit_id, v_qty, -v_qty, NULL, NULL,
      v_before, v_after, v_rec.issue_date, v_actor.actor_id, v_actor.actor_name
    );
  END LOOP;

  IF v_posted_lines < 1 THEN
    RAISE EXCEPTION 'لا يمكن ترحيل سند صرف خالٍ من الكميات المعتمدة.';
  END IF;

  UPDATE public.stock_issues
  SET status = 'posted',
      posted_by = v_actor.actor_id,
      posted_at = now()
  WHERE id = p_issue_id;

  PERFORM set_config('nizam.stock_tx', '', true);
  PERFORM set_config('nizam.issue_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_issue.post', 'stock_issues', p_issue_id, COALESCE(v_rec.department_code, 'warehouses'),
    jsonb_build_object(
      'issue_number', v_rec.issue_number,
      'warehouse_id', v_rec.warehouse_id,
      'posted_lines', v_posted_lines,
      'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')
    )
  );
END;
$$;

-- ============================================================================
-- 5B. Stock Transfers RPCs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_draft_stock_transfer(
  p_transfer_date DATE,
  p_from_warehouse_id UUID,
  p_to_warehouse_id UUID,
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
  v_from_wh RECORD;
  v_to_wh RECORD;
  v_transfer_id UUID;
  v_transfer_no TEXT;
  v_line JSONB;
  v_idx INT := 0;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.transfers.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إنشاء طلبات التحويل بين المستودعات.';
  END IF;
  IF p_transfer_date IS NULL THEN
    RAISE EXCEPTION 'تاريخ التحويل مطلوب.';
  END IF;
  IF p_from_warehouse_id IS NULL OR p_to_warehouse_id IS NULL THEN
    RAISE EXCEPTION 'المستودع المصدر والمستودع الوجهة حقول مطلوبة.';
  END IF;
  IF p_from_warehouse_id = p_to_warehouse_id THEN
    RAISE EXCEPTION 'لا يمكن التحويل من المستودع إلى المستودع نفسه.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي أمر التحويل على صنف واحد على الأقل.';
  END IF;

  SELECT id, is_active INTO v_from_wh FROM public.warehouses WHERE id = p_from_warehouse_id;
  IF NOT FOUND OR NOT v_from_wh.is_active THEN
    RAISE EXCEPTION 'المستودع المصدر غير موجود أو موقوف.';
  END IF;

  SELECT id, is_active INTO v_to_wh FROM public.warehouses WHERE id = p_to_warehouse_id;
  IF NOT FOUND OR NOT v_to_wh.is_active THEN
    RAISE EXCEPTION 'المستودع الوجهة غير موجود أو موقوف.';
  END IF;

  PERFORM set_config('nizam.transfer_workflow', 'create_authorized', true);
  INSERT INTO public.stock_transfers (
    transfer_number, transfer_date, from_warehouse_id, to_warehouse_id, notes, status, created_by, created_by_name
  )
  VALUES (
    '', p_transfer_date, p_from_warehouse_id, p_to_warehouse_id,
    NULLIF(TRIM(COALESCE(p_notes, '')), ''),
    'draft', v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, transfer_number INTO v_transfer_id, v_transfer_no;
  PERFORM set_config('nizam.transfer_workflow', '', true);

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    INSERT INTO public.stock_transfer_lines (
      transfer_id, line_no, item_id, unit_id, quantity, variant_label, notes
    )
    VALUES (
      v_transfer_id,
      v_idx,
      NULLIF(TRIM(COALESCE(v_line->>'item_id', '')), '')::UUID,
      NULLIF(TRIM(COALESCE(v_line->>'unit_id', '')), '')::UUID,
      (v_line->>'quantity')::NUMERIC(18, 4),
      NULLIF(TRIM(COALESCE(v_line->>'variant_label', '')), ''),
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_transfer.create', 'stock_transfers', v_transfer_id, 'warehouses',
    jsonb_build_object(
      'transfer_number', v_transfer_no,
      'from_warehouse_id', p_from_warehouse_id,
      'to_warehouse_id', p_to_warehouse_id,
      'lines_count', v_idx
    )
  );

  RETURN v_transfer_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_draft_stock_transfer(
  p_transfer_id UUID,
  p_transfer_date DATE,
  p_from_warehouse_id UUID,
  p_to_warehouse_id UUID,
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
  v_from_wh RECORD;
  v_to_wh RECORD;
  v_line JSONB;
  v_idx INT := 0;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.transfers.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل أوامر التحويل.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_transfers WHERE id = p_transfer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'أمر التحويل غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل أمر تحويل بعد إرساله للاعتماد أو ترحيله.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ التحويل أو المدير فقط تعديل المسودة.';
  END IF;
  IF p_transfer_date IS NULL OR p_from_warehouse_id IS NULL OR p_to_warehouse_id IS NULL THEN
    RAISE EXCEPTION 'تاريخ التحويل والمستودع المصدر والمستودع الوجهة حقول مطلوبة.';
  END IF;
  IF p_from_warehouse_id = p_to_warehouse_id THEN
    RAISE EXCEPTION 'لا يمكن التحويل من المستودع إلى المستودع نفسه.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي أمر التحويل على صنف واحد على الأقل.';
  END IF;

  SELECT id, is_active INTO v_from_wh FROM public.warehouses WHERE id = p_from_warehouse_id;
  IF NOT FOUND OR NOT v_from_wh.is_active THEN
    RAISE EXCEPTION 'المستودع المصدر غير موجود أو موقوف.';
  END IF;
  SELECT id, is_active INTO v_to_wh FROM public.warehouses WHERE id = p_to_warehouse_id;
  IF NOT FOUND OR NOT v_to_wh.is_active THEN
    RAISE EXCEPTION 'المستودع الوجهة غير موجود أو موقوف.';
  END IF;

  PERFORM set_config('nizam.transfer_workflow', 'update_authorized', true);
  UPDATE public.stock_transfers
  SET transfer_date = p_transfer_date,
      from_warehouse_id = p_from_warehouse_id,
      to_warehouse_id = p_to_warehouse_id,
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_transfer_id;
  PERFORM set_config('nizam.transfer_workflow', '', true);

  DELETE FROM public.stock_transfer_lines WHERE transfer_id = p_transfer_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    INSERT INTO public.stock_transfer_lines (
      transfer_id, line_no, item_id, unit_id, quantity, variant_label, notes
    )
    VALUES (
      p_transfer_id,
      v_idx,
      NULLIF(TRIM(COALESCE(v_line->>'item_id', '')), '')::UUID,
      NULLIF(TRIM(COALESCE(v_line->>'unit_id', '')), '')::UUID,
      (v_line->>'quantity')::NUMERIC(18, 4),
      NULLIF(TRIM(COALESCE(v_line->>'variant_label', '')), ''),
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_transfer.update', 'stock_transfers', p_transfer_id, 'warehouses',
    jsonb_build_object('transfer_number', v_rec.transfer_number, 'lines_count', v_idx)
  );

  RETURN p_transfer_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_stock_transfer(
  p_transfer_id UUID,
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
  IF NOT public.has_permission('inventory.transfers.submit') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إرسال التحويلات للاعتماد.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_transfers WHERE id = p_transfer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'أمر التحويل غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن إرسال التحويل للاعتماد إلا من حالة مسودة أو مرفوض.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ التحويل أو المدير فقط إرساله للاعتماد.';
  END IF;

  SELECT COUNT(*) INTO v_line_count FROM public.stock_transfer_lines WHERE transfer_id = p_transfer_id;
  IF v_line_count < 1 THEN
    RAISE EXCEPTION 'لا يمكن إرسال أمر تحويل خالٍ من الأصناف.';
  END IF;

  PERFORM set_config('nizam.transfer_workflow', 'workflow_authorized', true);
  UPDATE public.stock_transfers
  SET status = 'pending_approval',
      submitted_by = v_actor.actor_id,
      submitted_at = now(),
      rejection_reason = NULL
  WHERE id = p_transfer_id;
  PERFORM set_config('nizam.transfer_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_transfer.submit', 'stock_transfers', p_transfer_id, 'warehouses',
    jsonb_build_object('transfer_number', v_rec.transfer_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), ''))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_stock_transfer(
  p_transfer_id UUID,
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
  IF NOT public.has_permission('inventory.transfers.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية اعتماد التحويلات بين المستودعات.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_transfers WHERE id = p_transfer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'أمر التحويل غير موجود.';
  END IF;
  IF v_rec.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'يمكن اعتماد التحويلات المرسلة للاعتماد فقط.';
  END IF;
  IF v_rec.created_by = v_actor.actor_id THEN
    RAISE EXCEPTION 'لا يسمح لمنشئ التحويل باعتماده بنفسه (فصل المهام).';
  END IF;

  PERFORM set_config('nizam.transfer_workflow', 'workflow_authorized', true);
  UPDATE public.stock_transfers
  SET status = 'approved',
      approved_by = v_actor.actor_id,
      approved_by_name = v_actor.actor_name,
      approved_at = now()
  WHERE id = p_transfer_id;
  PERFORM set_config('nizam.transfer_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_transfer.approve', 'stock_transfers', p_transfer_id, 'warehouses',
    jsonb_build_object('transfer_number', v_rec.transfer_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), ''))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_stock_transfer(
  p_transfer_id UUID,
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
  IF NOT public.has_permission('inventory.transfers.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية رفض التحويلات بين المستودعات.';
  END IF;

  v_reason := TRIM(COALESCE(p_reason, ''));
  IF v_reason = '' THEN
    RAISE EXCEPTION 'يجب توضيح سبب الرفض.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_transfers WHERE id = p_transfer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'أمر التحويل غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('pending_approval', 'approved') THEN
    RAISE EXCEPTION 'يمكن رفض التحويلات المرسلة للاعتماد أو المعتمدة قبل الترحيل فقط.';
  END IF;

  PERFORM set_config('nizam.transfer_workflow', 'workflow_authorized', true);
  UPDATE public.stock_transfers
  SET status = 'rejected',
      rejected_by = v_actor.actor_id,
      rejected_at = now(),
      rejection_reason = v_reason
  WHERE id = p_transfer_id;
  PERFORM set_config('nizam.transfer_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_transfer.reject', 'stock_transfers', p_transfer_id, 'warehouses',
    jsonb_build_object('transfer_number', v_rec.transfer_number, 'reason', v_reason)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.post_stock_transfer(
  p_transfer_id UUID,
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
  v_from_wh RECORD;
  v_to_wh RECORD;
  v_line RECORD;
  v_src_ws RECORD;
  v_dst_ws RECORD;
  v_src_before NUMERIC(18, 4);
  v_src_after NUMERIC(18, 4);
  v_dst_before NUMERIC(18, 4);
  v_dst_after NUMERIC(18, 4);
  v_line_count INT := 0;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.transfers.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل التحويلات بين المستودعات.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_transfers WHERE id = p_transfer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'أمر التحويل غير موجود.';
  END IF;
  IF v_rec.status = 'posted' THEN
    RAISE EXCEPTION 'تم ترحيل أمر التحويل مسبقاً ولا يمكن إعادة ترحيله.';
  END IF;
  IF v_rec.status <> 'approved' THEN
    RAISE EXCEPTION 'لا يمكن ترحيل أمر تحويل غير معتمد؛ يجب اعتماده أولاً.';
  END IF;
  IF v_rec.from_warehouse_id = v_rec.to_warehouse_id THEN
    RAISE EXCEPTION 'لا يمكن التحويل من المستودع إلى المستودع نفسه.';
  END IF;

  SELECT id, is_active INTO v_from_wh FROM public.warehouses WHERE id = v_rec.from_warehouse_id;
  IF NOT FOUND OR NOT v_from_wh.is_active THEN
    RAISE EXCEPTION 'المستودع المصدر موقوف أو غير موجود.';
  END IF;
  SELECT id, is_active INTO v_to_wh FROM public.warehouses WHERE id = v_rec.to_warehouse_id;
  IF NOT FOUND OR NOT v_to_wh.is_active THEN
    RAISE EXCEPTION 'المستودع الوجهة موقوف أو غير موجود.';
  END IF;

  PERFORM set_config('nizam.stock_tx', 'authorized', true);

  -- Lock involved warehouse_stock rows in deterministic (warehouse_id, item_id) order
  -- to prevent deadlocks on concurrent A->B and B->A transfers.
  PERFORM ws.id
  FROM public.warehouse_stock ws
  WHERE ws.warehouse_id IN (v_rec.from_warehouse_id, v_rec.to_warehouse_id)
    AND ws.item_id IN (SELECT item_id FROM public.stock_transfer_lines WHERE transfer_id = p_transfer_id)
  ORDER BY ws.warehouse_id ASC, ws.item_id ASC
  FOR UPDATE;

  FOR v_line IN
    SELECT stl.*, i.name_ar AS item_name, i.is_active AS item_active, i.base_unit_id
    FROM public.stock_transfer_lines stl
    JOIN public.items i ON i.id = stl.item_id
    WHERE stl.transfer_id = p_transfer_id
    ORDER BY stl.item_id ASC, stl.line_no ASC
  LOOP
    v_line_count := v_line_count + 1;
    IF NOT v_line.item_active THEN
      RAISE EXCEPTION 'يحتوي أمر التحويل على صنف موقوف (%) ولا يمكن ترحيله.', v_line.item_name;
    END IF;
    IF v_line.unit_id <> v_line.base_unit_id THEN
      RAISE EXCEPTION 'وحدة القياس للصنف (%) لا تطابق وحدته الأساسية.', v_line.item_name;
    END IF;

    -- 1) Deduct from source warehouse (strictly no negative balance)
    SELECT * INTO v_src_ws
    FROM public.warehouse_stock
    WHERE warehouse_id = v_rec.from_warehouse_id AND item_id = v_line.item_id
    FOR UPDATE;

    v_src_before := COALESCE(v_src_ws.quantity_on_hand, 0);
    IF v_src_before < v_line.quantity THEN
      RAISE EXCEPTION 'الرصيد المتاح للصنف (%) في المستودع المصدر هو (%) فقط، وهو أقل من الكمية المطلوب تحويلها (%).',
        v_line.item_name, v_src_before, v_line.quantity;
    END IF;

    v_src_after := v_src_before - v_line.quantity;
    UPDATE public.warehouse_stock
    SET quantity_on_hand = v_src_after,
        last_movement_at = now()
    WHERE id = v_src_ws.id;

    INSERT INTO public.stock_movements (
      movement_number, item_id, warehouse_id, movement_type,
      document_type, document_id, source_line_id, document_number,
      unit_id, quantity, signed_quantity, unit_cost, total_cost,
      balance_before, balance_after, movement_date, created_by, created_by_name
    )
    VALUES (
      '', v_line.item_id, v_rec.from_warehouse_id, 'transfer_out',
      'stock_transfer', v_rec.id, v_line.id, v_rec.transfer_number,
      v_line.unit_id, v_line.quantity, -v_line.quantity, NULL, NULL,
      v_src_before, v_src_after, v_rec.transfer_date, v_actor.actor_id, v_actor.actor_name
    );

    -- 2) Add to destination warehouse
    SELECT * INTO v_dst_ws
    FROM public.warehouse_stock
    WHERE warehouse_id = v_rec.to_warehouse_id AND item_id = v_line.item_id
    FOR UPDATE;

    v_dst_before := COALESCE(v_dst_ws.quantity_on_hand, 0);

    INSERT INTO public.warehouse_stock (warehouse_id, item_id, quantity_on_hand, last_movement_at)
    VALUES (v_rec.to_warehouse_id, v_line.item_id, v_line.quantity, now())
    ON CONFLICT (warehouse_id, item_id) DO UPDATE
      SET quantity_on_hand = public.warehouse_stock.quantity_on_hand + EXCLUDED.quantity_on_hand,
          last_movement_at = now()
    RETURNING quantity_on_hand INTO v_dst_after;

    INSERT INTO public.stock_movements (
      movement_number, item_id, warehouse_id, movement_type,
      document_type, document_id, source_line_id, document_number,
      unit_id, quantity, signed_quantity, unit_cost, total_cost,
      balance_before, balance_after, movement_date, created_by, created_by_name
    )
    VALUES (
      '', v_line.item_id, v_rec.to_warehouse_id, 'transfer_in',
      'stock_transfer', v_rec.id, v_line.id, v_rec.transfer_number,
      v_line.unit_id, v_line.quantity, v_line.quantity, NULL, NULL,
      v_dst_before, v_dst_after, v_rec.transfer_date, v_actor.actor_id, v_actor.actor_name
    );
  END LOOP;

  IF v_line_count < 1 THEN
    RAISE EXCEPTION 'لا يمكن ترحيل أمر تحويل خالٍ من الأصناف.';
  END IF;

  PERFORM set_config('nizam.stock_tx', '', true);
  PERFORM set_config('nizam.transfer_workflow', 'workflow_authorized', true);
  UPDATE public.stock_transfers
  SET status = 'posted',
      posted_by = v_actor.actor_id,
      posted_at = now()
  WHERE id = p_transfer_id;
  PERFORM set_config('nizam.transfer_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_transfer.post', 'stock_transfers', p_transfer_id, 'warehouses',
    jsonb_build_object(
      'transfer_number', v_rec.transfer_number,
      'from_warehouse_id', v_rec.from_warehouse_id,
      'to_warehouse_id', v_rec.to_warehouse_id,
      'total_quantity', v_rec.total_quantity,
      'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')
    )
  );
END;
$$;

-- ============================================================================
-- 5C. Stock Counts & Reconciliation Adjustments RPCs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.open_stock_count(
  p_warehouse_id UUID,
  p_count_start_date DATE DEFAULT CURRENT_DATE,
  p_notes TEXT DEFAULT NULL,
  p_item_ids UUID[] DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_wh RECORD;
  v_count_id UUID;
  v_count_no TEXT;
  v_idx INT := 0;
  v_row RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.counts.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية فتح محاضر الجرد المخزني.';
  END IF;
  IF p_count_start_date IS NULL THEN
    RAISE EXCEPTION 'تاريخ بدء الجرد مطلوب.';
  END IF;

  SELECT id, is_active INTO v_wh FROM public.warehouses WHERE id = p_warehouse_id;
  IF NOT FOUND OR NOT v_wh.is_active THEN
    RAISE EXCEPTION 'المستودع المحدد غير موجود أو موقوف.';
  END IF;

  PERFORM set_config('nizam.count_workflow', 'create_authorized', true);
  INSERT INTO public.stock_counts (
    count_number, warehouse_id, count_start_date, counted_by, counted_by_name,
    status, notes, created_by, created_by_name
  )
  VALUES (
    '', p_warehouse_id, p_count_start_date, v_actor.actor_id, v_actor.actor_name,
    'in_progress', NULLIF(TRIM(COALESCE(p_notes, '')), ''), v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, count_number INTO v_count_id, v_count_no;
  PERFORM set_config('nizam.count_workflow', '', true);

  PERFORM set_config('nizam.count_workflow', 'snapshot_authorized', true);
  IF p_item_ids IS NOT NULL AND COALESCE(array_length(p_item_ids, 1), 0) > 0 THEN
    FOR v_row IN
      SELECT
        i.id AS item_id,
        i.base_unit_id AS unit_id,
        COALESCE(ws.quantity_on_hand, 0) AS sys_qty,
        ws.last_movement_at AS last_mov_at,
        (
          SELECT COUNT(*)
          FROM public.stock_movements sm
          WHERE sm.warehouse_id = p_warehouse_id AND sm.item_id = i.id
        ) AS mov_cnt
      FROM public.items i
      LEFT JOIN public.warehouse_stock ws
        ON ws.warehouse_id = p_warehouse_id AND ws.item_id = i.id
      WHERE i.id = ANY(p_item_ids)
        AND i.is_active = true
      ORDER BY i.code ASC
    LOOP
      v_idx := v_idx + 1;
      INSERT INTO public.stock_count_lines (
        count_id, line_no, item_id, unit_id, system_quantity,
        snapshot_taken_at, snapshot_movement_at, snapshot_movement_count
      )
      VALUES (
        v_count_id, v_idx, v_row.item_id, v_row.unit_id, v_row.sys_qty,
        now(), v_row.last_mov_at, v_row.mov_cnt
      );
    END LOOP;
  ELSE
    FOR v_row IN
      SELECT
        i.id AS item_id,
        i.base_unit_id AS unit_id,
        ws.quantity_on_hand AS sys_qty,
        ws.last_movement_at AS last_mov_at,
        (
          SELECT COUNT(*)
          FROM public.stock_movements sm
          WHERE sm.warehouse_id = p_warehouse_id AND sm.item_id = i.id
        ) AS mov_cnt
      FROM public.warehouse_stock ws
      JOIN public.items i ON i.id = ws.item_id
      WHERE ws.warehouse_id = p_warehouse_id
        AND i.is_active = true
      ORDER BY i.code ASC
    LOOP
      v_idx := v_idx + 1;
      INSERT INTO public.stock_count_lines (
        count_id, line_no, item_id, unit_id, system_quantity,
        snapshot_taken_at, snapshot_movement_at, snapshot_movement_count
      )
      VALUES (
        v_count_id, v_idx, v_row.item_id, v_row.unit_id, v_row.sys_qty,
        now(), v_row.last_mov_at, v_row.mov_cnt
      );
    END LOOP;
  END IF;
  PERFORM set_config('nizam.count_workflow', '', true);

  IF v_idx < 1 THEN
    RAISE EXCEPTION 'لا توجد أصناف متاحة لفتح محضر جرد في هذا المستودع.';
  END IF;

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_count.open', 'stock_counts', v_count_id, 'warehouses',
    jsonb_build_object(
      'count_number', v_count_no,
      'warehouse_id', p_warehouse_id,
      'items_count', v_idx
    )
  );

  RETURN v_count_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_stock_count_results(
  p_count_id UUID,
  p_lines JSONB,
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
  v_item JSONB;
  v_line_id UUID;
  v_item_id UUID;
  v_counted NUMERIC(18, 4);
  v_reason TEXT;
  v_line_notes TEXT;
  v_updated INT := 0;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.counts.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تسجيل نتائج الجرد المخزني.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_counts WHERE id = p_count_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'محضر الجرد غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('in_progress', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل نتائج الجرد بعد إرساله للاعتماد أو ترحيله.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND v_rec.counted_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن للمسؤول عن الجرد أو المدير فقط تسجيل النتائج.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب تمرير نتائج سطر واحد على الأقل.';
  END IF;

  PERFORM set_config('nizam.count_workflow', 'update_authorized', true);
  IF v_rec.status = 'rejected' THEN
    UPDATE public.stock_counts
    SET status = 'in_progress',
        rejection_reason = NULL,
        notes = COALESCE(NULLIF(TRIM(COALESCE(p_notes, '')), ''), notes)
    WHERE id = p_count_id;
  ELSIF p_notes IS NOT NULL THEN
    UPDATE public.stock_counts
    SET notes = NULLIF(TRIM(p_notes), '')
    WHERE id = p_count_id;
  END IF;
  PERFORM set_config('nizam.count_workflow', '', true);

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_line_id := NULLIF(TRIM(COALESCE(v_item->>'line_id', '')), '')::UUID;
    v_item_id := NULLIF(TRIM(COALESCE(v_item->>'item_id', '')), '')::UUID;
    v_counted := (v_item->>'counted_quantity')::NUMERIC(18, 4);
    v_reason := NULLIF(TRIM(COALESCE(v_item->>'variance_reason', '')), '');
    v_line_notes := NULLIF(TRIM(COALESCE(v_item->>'notes', '')), '');

    IF v_line_id IS NOT NULL THEN
      UPDATE public.stock_count_lines
      SET counted_quantity = v_counted,
          variance_reason = v_reason,
          notes = v_line_notes
      WHERE id = v_line_id AND count_id = p_count_id;
    ELSIF v_item_id IS NOT NULL THEN
      UPDATE public.stock_count_lines
      SET counted_quantity = v_counted,
          variance_reason = v_reason,
          notes = v_line_notes
      WHERE item_id = v_item_id AND count_id = p_count_id;
    ELSE
      RAISE EXCEPTION 'يجب تحديد معرف السطر أو الصنف في كل نتيجة جرد.';
    END IF;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'سطر الجرد المحدد غير موجود ضمن هذا المحضر.';
    END IF;
    v_updated := v_updated + 1;
  END LOOP;

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_count.save', 'stock_counts', p_count_id, 'warehouses',
    jsonb_build_object('count_number', v_rec.count_number, 'updated_lines', v_updated)
  );
END;
$$;

-- Allows refreshing snapshot on an in_progress/rejected count when prior movements made it stale
CREATE OR REPLACE FUNCTION public.refresh_stock_count_snapshot(p_count_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_line RECORD;
  v_ws RECORD;
  v_mov_cnt BIGINT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.counts.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تحديث لقطة الجرد.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_counts WHERE id = p_count_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'محضر الجرد غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('in_progress', 'rejected') THEN
    RAISE EXCEPTION 'يمكن تحديث الأرصدة النظامية فقط لمحاضر الجرد المفتوحة أو المرفوضة.';
  END IF;

  PERFORM set_config('nizam.count_workflow', 'snapshot_authorized', true);
  FOR v_line IN SELECT * FROM public.stock_count_lines WHERE count_id = p_count_id FOR UPDATE
  LOOP
    SELECT quantity_on_hand, last_movement_at INTO v_ws
    FROM public.warehouse_stock
    WHERE warehouse_id = v_rec.warehouse_id AND item_id = v_line.item_id;

    SELECT COUNT(*) INTO v_mov_cnt
    FROM public.stock_movements
    WHERE warehouse_id = v_rec.warehouse_id AND item_id = v_line.item_id;

    UPDATE public.stock_count_lines
    SET system_quantity = COALESCE(v_ws.quantity_on_hand, 0),
        snapshot_taken_at = now(),
        snapshot_movement_at = v_ws.last_movement_at,
        snapshot_movement_count = v_mov_cnt
    WHERE id = v_line.id;
  END LOOP;

  IF v_rec.status = 'rejected' THEN
    PERFORM set_config('nizam.count_workflow', 'update_authorized', true);
    UPDATE public.stock_counts
    SET status = 'in_progress',
        rejection_reason = NULL
    WHERE id = p_count_id;
  END IF;
  PERFORM set_config('nizam.count_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_count.refresh', 'stock_counts', p_count_id, 'warehouses',
    jsonb_build_object('count_number', v_rec.count_number)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_stock_count(
  p_count_id UUID,
  p_count_end_date DATE DEFAULT CURRENT_DATE,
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
  v_uncounted INT;
  v_unexplained INT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.counts.submit') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إرسال محاضر الجرد والتسوية للاعتماد.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_counts WHERE id = p_count_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'محضر الجرد غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('in_progress', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن إرسال محضر الجرد للاعتماد إلا من حالة قيد الجرد أو مرفوض.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND v_rec.counted_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن للمسؤول عن الجرد أو المدير فقط إقفاله وإرساله للاعتماد.';
  END IF;

  SELECT COUNT(*) INTO v_uncounted
  FROM public.stock_count_lines
  WHERE count_id = p_count_id AND counted_quantity IS NULL;
  IF v_uncounted > 0 THEN
    RAISE EXCEPTION 'يوجد (%) أصناف لم يُدخل لها الرصيد الفعلي المعدود بعد.', v_uncounted;
  END IF;

  SELECT COUNT(*) INTO v_unexplained
  FROM public.stock_count_lines
  WHERE count_id = p_count_id
    AND variance_quantity <> 0
    AND COALESCE(TRIM(variance_reason), '') = '';
  IF v_unexplained > 0 THEN
    RAISE EXCEPTION 'يجب توضيح سبب الفرق لجميع الأصناف التي بها عجز أو زيادة (%) قبل الإرسال.', v_unexplained;
  END IF;

  PERFORM set_config('nizam.count_workflow', 'workflow_authorized', true);
  UPDATE public.stock_counts
  SET status = 'pending_approval',
      count_end_date = COALESCE(p_count_end_date, CURRENT_DATE),
      completed_at = now(),
      submitted_by = v_actor.actor_id,
      submitted_at = now(),
      rejection_reason = NULL,
      notes = COALESCE(NULLIF(TRIM(COALESCE(p_notes, '')), ''), notes)
  WHERE id = p_count_id;
  PERFORM set_config('nizam.count_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_count.submit', 'stock_counts', p_count_id, 'warehouses',
    jsonb_build_object(
      'count_number', v_rec.count_number,
      'total_items_count', v_rec.total_items_count,
      'discrepancy_items_count', v_rec.discrepancy_items_count
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_stock_count(
  p_count_id UUID,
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
  IF NOT public.has_permission('inventory.counts.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية اعتماد محاضر الجرد والتسويات.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_counts WHERE id = p_count_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'محضر الجرد غير موجود.';
  END IF;
  IF v_rec.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'يمكن اعتماد محاضر الجرد المرسلة للاعتماد فقط.';
  END IF;
  IF v_rec.created_by = v_actor.actor_id OR v_rec.counted_by = v_actor.actor_id THEN
    RAISE EXCEPTION 'لا يسمح للمسؤول عن الجرد أو منشئ المحضر باعتماد التسوية بنفسه (فصل المهام).';
  END IF;

  PERFORM set_config('nizam.count_workflow', 'workflow_authorized', true);
  UPDATE public.stock_counts
  SET status = 'approved',
      approved_by = v_actor.actor_id,
      approved_by_name = v_actor.actor_name,
      approved_at = now()
  WHERE id = p_count_id;
  PERFORM set_config('nizam.count_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_count.approve', 'stock_counts', p_count_id, 'warehouses',
    jsonb_build_object(
      'count_number', v_rec.count_number,
      'discrepancy_items_count', v_rec.discrepancy_items_count,
      'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_stock_count(
  p_count_id UUID,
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
  IF NOT public.has_permission('inventory.counts.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية رفض محاضر الجرد والتسويات.';
  END IF;

  v_reason := TRIM(COALESCE(p_reason, ''));
  IF v_reason = '' THEN
    RAISE EXCEPTION 'يجب توضيح سبب رفض محضر الجرد.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_counts WHERE id = p_count_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'محضر الجرد غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('pending_approval', 'approved') THEN
    RAISE EXCEPTION 'يمكن رفض محاضر الجرد المرسلة للاعتماد أو المعتمدة قبل الترحيل فقط.';
  END IF;

  PERFORM set_config('nizam.count_workflow', 'workflow_authorized', true);
  UPDATE public.stock_counts
  SET status = 'rejected',
      rejected_by = v_actor.actor_id,
      rejected_at = now(),
      rejection_reason = v_reason
  WHERE id = p_count_id;
  PERFORM set_config('nizam.count_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_count.reject', 'stock_counts', p_count_id, 'warehouses',
    jsonb_build_object('count_number', v_rec.count_number, 'reason', v_reason)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.post_stock_count(
  p_count_id UUID,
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
  v_ws RECORD;
  v_curr_qty NUMERIC(18, 4);
  v_curr_mov_cnt BIGINT;
  v_after NUMERIC(18, 4);
  v_abs_diff NUMERIC(18, 4);
  v_mov_type TEXT;
  v_adj_count INT := 0;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.counts.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل تسويات الجرد المخزني.';
  END IF;

  SELECT * INTO v_rec FROM public.stock_counts WHERE id = p_count_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'محضر الجرد غير موجود.';
  END IF;
  IF v_rec.status = 'posted' THEN
    RAISE EXCEPTION 'تم ترحيل تسوية هذا المحضر مسبقاً ولا يمكن إعادة ترحيلها.';
  END IF;
  IF v_rec.status <> 'approved' THEN
    RAISE EXCEPTION 'لا يمكن ترحيل تسوية جرد غير معتمدة؛ يجب اعتمادها أولاً.';
  END IF;

  SELECT id, is_active INTO v_wh FROM public.warehouses WHERE id = v_rec.warehouse_id;
  IF NOT FOUND OR NOT v_wh.is_active THEN
    RAISE EXCEPTION 'المستودع المرتبط بالمحضر موقوف أو غير موجود.';
  END IF;

  PERFORM set_config('nizam.stock_tx', 'authorized', true);

  -- Lock all warehouse_stock rows for counted items deterministically
  PERFORM ws.id
  FROM public.warehouse_stock ws
  WHERE ws.warehouse_id = v_rec.warehouse_id
    AND ws.item_id IN (SELECT item_id FROM public.stock_count_lines WHERE count_id = p_count_id)
  ORDER BY ws.item_id ASC
  FOR UPDATE;

  -- Stale-snapshot verification across ALL lines before applying any adjustment
  FOR v_line IN
    SELECT scl.*, i.name_ar AS item_name, i.is_active AS item_active, i.base_unit_id
    FROM public.stock_count_lines scl
    JOIN public.items i ON i.id = scl.item_id
    WHERE scl.count_id = p_count_id
    ORDER BY scl.item_id ASC, scl.line_no ASC
  LOOP
    IF v_line.counted_quantity IS NULL THEN
      RAISE EXCEPTION 'السطر الخاص بالصنف (%) لا يحتوي على كمية فعلية معدودة.', v_line.item_name;
    END IF;
    IF NOT v_line.item_active THEN
      RAISE EXCEPTION 'الصنف (%) موقوف ولا يمكن ترحيل تسويته.', v_line.item_name;
    END IF;
    IF v_line.unit_id <> v_line.base_unit_id THEN
      RAISE EXCEPTION 'وحدة القياس للصنف (%) لا تطابق وحدته الأساسية.', v_line.item_name;
    END IF;

    SELECT quantity_on_hand, last_movement_at INTO v_ws
    FROM public.warehouse_stock
    WHERE warehouse_id = v_rec.warehouse_id AND item_id = v_line.item_id;

    v_curr_qty := COALESCE(v_ws.quantity_on_hand, 0);

    SELECT COUNT(*) INTO v_curr_mov_cnt
    FROM public.stock_movements
    WHERE warehouse_id = v_rec.warehouse_id AND item_id = v_line.item_id;

    IF v_curr_qty IS DISTINCT FROM v_line.system_quantity
       OR v_curr_mov_cnt IS DISTINCT FROM v_line.snapshot_movement_count
       OR v_ws.last_movement_at IS DISTINCT FROM v_line.snapshot_movement_at THEN
      RAISE EXCEPTION 'نتيجة الجرد للصنف (%) أصبحت قديمة لتغيّر الرصيد أو حدوث حركات مخزنية بعد بدء الجرد (الرصيد وقت الجرد: %، الرصيد الحالي: %). يجب رفض المحضر وإعادة مراجعة الجرد وتحديث الأرصدة قبل الترحيل.',
        v_line.item_name, v_line.system_quantity, v_curr_qty;
    END IF;
  END LOOP;

  -- Apply approved variances (adjustment_in for surplus, adjustment_out for shortage)
  FOR v_line IN
    SELECT scl.*, i.name_ar AS item_name
    FROM public.stock_count_lines scl
    JOIN public.items i ON i.id = scl.item_id
    WHERE scl.count_id = p_count_id
      AND scl.variance_quantity IS NOT NULL
      AND scl.variance_quantity <> 0
    ORDER BY scl.item_id ASC, scl.line_no ASC
  LOOP
    v_adj_count := v_adj_count + 1;
    v_abs_diff := ABS(v_line.variance_quantity);

    IF v_line.variance_quantity > 0 THEN
      v_mov_type := 'adjustment_in';
      INSERT INTO public.warehouse_stock (warehouse_id, item_id, quantity_on_hand, last_movement_at)
      VALUES (v_rec.warehouse_id, v_line.item_id, v_abs_diff, now())
      ON CONFLICT (warehouse_id, item_id) DO UPDATE
        SET quantity_on_hand = public.warehouse_stock.quantity_on_hand + EXCLUDED.quantity_on_hand,
            last_movement_at = now()
      RETURNING quantity_on_hand INTO v_after;
    ELSE
      v_mov_type := 'adjustment_out';
      IF v_line.system_quantity < v_abs_diff THEN
        RAISE EXCEPTION 'لا يمكن تسوية عجز يتجاوز الرصيد الحالي للصنف (%).', v_line.item_name;
      END IF;
      v_after := v_line.system_quantity - v_abs_diff;
      UPDATE public.warehouse_stock
      SET quantity_on_hand = v_after,
          last_movement_at = now()
      WHERE warehouse_id = v_rec.warehouse_id AND item_id = v_line.item_id;
    END IF;

    INSERT INTO public.stock_movements (
      movement_number, item_id, warehouse_id, movement_type,
      document_type, document_id, source_line_id, document_number,
      unit_id, quantity, signed_quantity, unit_cost, total_cost,
      balance_before, balance_after, movement_date, created_by, created_by_name
    )
    VALUES (
      '', v_line.item_id, v_rec.warehouse_id, v_mov_type,
      'stock_count', v_rec.id, v_line.id, v_rec.count_number,
      v_line.unit_id, v_abs_diff, v_line.variance_quantity, NULL, NULL,
      v_line.system_quantity, v_after, COALESCE(v_rec.count_end_date, CURRENT_DATE),
      v_actor.actor_id, v_actor.actor_name
    );
  END LOOP;

  PERFORM set_config('nizam.stock_tx', '', true);
  PERFORM set_config('nizam.count_workflow', 'workflow_authorized', true);
  UPDATE public.stock_counts
  SET status = 'posted',
      posted_by = v_actor.actor_id,
      posted_at = now()
  WHERE id = p_count_id;
  PERFORM set_config('nizam.count_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'stock_count.post', 'stock_counts', p_count_id, 'warehouses',
    jsonb_build_object(
      'count_number', v_rec.count_number,
      'warehouse_id', v_rec.warehouse_id,
      'adjustment_lines_posted', v_adj_count,
      'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')
    )
  );
END;
$$;

-- 6. Row Level Security (RLS) & Explicit Least-Privilege Grants
ALTER TABLE public.stock_issues         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_issue_lines    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_transfers      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_transfer_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_counts         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_count_lines    ENABLE ROW LEVEL SECURITY;

-- Stock Issues Policies
DROP POLICY IF EXISTS "Issue viewers read stock issues" ON public.stock_issues;
CREATE POLICY "Issue viewers read stock issues" ON public.stock_issues
  FOR SELECT TO authenticated USING (public.has_permission('inventory.issues.view') OR public.is_admin());

DROP POLICY IF EXISTS "Creators insert draft stock issues" ON public.stock_issues;
CREATE POLICY "Creators insert draft stock issues" ON public.stock_issues
  FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('inventory.issues.create') AND created_by = auth.uid() AND status = 'draft');

DROP POLICY IF EXISTS "Creators update own draft stock issues" ON public.stock_issues;
CREATE POLICY "Creators update own draft stock issues" ON public.stock_issues
  FOR UPDATE TO authenticated
  USING (status IN ('draft', 'rejected') AND (created_by = auth.uid() OR public.is_admin()) AND public.has_permission('inventory.issues.create'))
  WITH CHECK (status IN ('draft', 'rejected') AND (created_by = auth.uid() OR public.is_admin()) AND public.has_permission('inventory.issues.create'));

DROP POLICY IF EXISTS "Creators delete own draft stock issues" ON public.stock_issues;
CREATE POLICY "Creators delete own draft stock issues" ON public.stock_issues
  FOR DELETE TO authenticated
  USING (status = 'draft' AND (created_by = auth.uid() OR public.is_admin()) AND public.has_permission('inventory.issues.create'));

DROP POLICY IF EXISTS "Issue viewers read stock issue lines" ON public.stock_issue_lines;
CREATE POLICY "Issue viewers read stock issue lines" ON public.stock_issue_lines
  FOR SELECT TO authenticated USING (public.has_permission('inventory.issues.view') OR public.is_admin());

DROP POLICY IF EXISTS "Creators manage draft stock issue lines" ON public.stock_issue_lines;
CREATE POLICY "Creators manage draft stock issue lines" ON public.stock_issue_lines
  FOR ALL TO authenticated
  USING (
    public.has_permission('inventory.issues.create')
    AND EXISTS (
      SELECT 1 FROM public.stock_issues si
      WHERE si.id = issue_id AND si.status IN ('draft', 'rejected') AND (si.created_by = auth.uid() OR public.is_admin())
    )
  )
  WITH CHECK (
    public.has_permission('inventory.issues.create')
    AND EXISTS (
      SELECT 1 FROM public.stock_issues si
      WHERE si.id = issue_id AND si.status IN ('draft', 'rejected') AND (si.created_by = auth.uid() OR public.is_admin())
    )
  );

-- Stock Transfers Policies
DROP POLICY IF EXISTS "Transfer viewers read stock transfers" ON public.stock_transfers;
CREATE POLICY "Transfer viewers read stock transfers" ON public.stock_transfers
  FOR SELECT TO authenticated USING (public.has_permission('inventory.transfers.view') OR public.is_admin());

DROP POLICY IF EXISTS "Creators insert draft stock transfers" ON public.stock_transfers;
CREATE POLICY "Creators insert draft stock transfers" ON public.stock_transfers
  FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('inventory.transfers.create') AND created_by = auth.uid() AND status = 'draft');

DROP POLICY IF EXISTS "Creators update own draft stock transfers" ON public.stock_transfers;
CREATE POLICY "Creators update own draft stock transfers" ON public.stock_transfers
  FOR UPDATE TO authenticated
  USING (status IN ('draft', 'rejected') AND (created_by = auth.uid() OR public.is_admin()) AND public.has_permission('inventory.transfers.create'))
  WITH CHECK (status IN ('draft', 'rejected') AND (created_by = auth.uid() OR public.is_admin()) AND public.has_permission('inventory.transfers.create'));

DROP POLICY IF EXISTS "Creators delete own draft stock transfers" ON public.stock_transfers;
CREATE POLICY "Creators delete own draft stock transfers" ON public.stock_transfers
  FOR DELETE TO authenticated
  USING (status = 'draft' AND (created_by = auth.uid() OR public.is_admin()) AND public.has_permission('inventory.transfers.create'));

DROP POLICY IF EXISTS "Transfer viewers read stock transfer lines" ON public.stock_transfer_lines;
CREATE POLICY "Transfer viewers read stock transfer lines" ON public.stock_transfer_lines
  FOR SELECT TO authenticated USING (public.has_permission('inventory.transfers.view') OR public.is_admin());

DROP POLICY IF EXISTS "Creators manage draft stock transfer lines" ON public.stock_transfer_lines;
CREATE POLICY "Creators manage draft stock transfer lines" ON public.stock_transfer_lines
  FOR ALL TO authenticated
  USING (
    public.has_permission('inventory.transfers.create')
    AND EXISTS (
      SELECT 1 FROM public.stock_transfers st
      WHERE st.id = transfer_id AND st.status IN ('draft', 'rejected') AND (st.created_by = auth.uid() OR public.is_admin())
    )
  )
  WITH CHECK (
    public.has_permission('inventory.transfers.create')
    AND EXISTS (
      SELECT 1 FROM public.stock_transfers st
      WHERE st.id = transfer_id AND st.status IN ('draft', 'rejected') AND (st.created_by = auth.uid() OR public.is_admin())
    )
  );

-- Stock Counts Policies
DROP POLICY IF EXISTS "Count viewers read stock counts" ON public.stock_counts;
CREATE POLICY "Count viewers read stock counts" ON public.stock_counts
  FOR SELECT TO authenticated USING (public.has_permission('inventory.counts.view') OR public.is_admin());

DROP POLICY IF EXISTS "Creators insert in_progress stock counts" ON public.stock_counts;
CREATE POLICY "Creators insert in_progress stock counts" ON public.stock_counts
  FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('inventory.counts.create') AND created_by = auth.uid() AND status = 'in_progress');

DROP POLICY IF EXISTS "Creators update own in_progress stock counts" ON public.stock_counts;
CREATE POLICY "Creators update own in_progress stock counts" ON public.stock_counts
  FOR UPDATE TO authenticated
  USING (status IN ('in_progress', 'rejected') AND (created_by = auth.uid() OR counted_by = auth.uid() OR public.is_admin()) AND public.has_permission('inventory.counts.create'))
  WITH CHECK (status IN ('in_progress', 'rejected') AND (created_by = auth.uid() OR counted_by = auth.uid() OR public.is_admin()) AND public.has_permission('inventory.counts.create'));

DROP POLICY IF EXISTS "Creators delete own in_progress stock counts" ON public.stock_counts;
CREATE POLICY "Creators delete own in_progress stock counts" ON public.stock_counts
  FOR DELETE TO authenticated
  USING (status = 'in_progress' AND (created_by = auth.uid() OR public.is_admin()) AND public.has_permission('inventory.counts.create'));

DROP POLICY IF EXISTS "Count viewers read stock count lines" ON public.stock_count_lines;
CREATE POLICY "Count viewers read stock count lines" ON public.stock_count_lines
  FOR SELECT TO authenticated USING (public.has_permission('inventory.counts.view') OR public.is_admin());

DROP POLICY IF EXISTS "Creators manage in_progress stock count lines" ON public.stock_count_lines;
CREATE POLICY "Creators manage in_progress stock count lines" ON public.stock_count_lines
  FOR ALL TO authenticated
  USING (
    public.has_permission('inventory.counts.create')
    AND EXISTS (
      SELECT 1 FROM public.stock_counts sc
      WHERE sc.id = count_id AND sc.status IN ('in_progress', 'rejected') AND (sc.created_by = auth.uid() OR sc.counted_by = auth.uid() OR public.is_admin())
    )
  )
  WITH CHECK (
    public.has_permission('inventory.counts.create')
    AND EXISTS (
      SELECT 1 FROM public.stock_counts sc
      WHERE sc.id = count_id AND sc.status IN ('in_progress', 'rejected') AND (sc.created_by = auth.uid() OR sc.counted_by = auth.uid() OR public.is_admin())
    )
  );

-- Explicit Grants (Lock down PUBLIC and anon completely)
REVOKE ALL ON TABLE
  public.stock_issues,
  public.stock_issue_lines,
  public.stock_transfers,
  public.stock_transfer_lines,
  public.stock_counts,
  public.stock_count_lines
FROM PUBLIC, anon;

REVOKE ALL ON SEQUENCE
  public.stock_issue_number_seq,
  public.stock_transfer_number_seq,
  public.stock_count_number_seq
FROM PUBLIC, anon;

GRANT USAGE, SELECT ON SEQUENCE
  public.stock_issue_number_seq,
  public.stock_transfer_number_seq,
  public.stock_count_number_seq
TO authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.stock_issues,
  public.stock_issue_lines,
  public.stock_transfers,
  public.stock_transfer_lines,
  public.stock_counts,
  public.stock_count_lines
TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.create_draft_stock_issue(DATE, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_stock_issue(UUID, DATE, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_stock_issue(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_stock_issue(UUID, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_stock_issue(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_stock_issue(UUID, TEXT) FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION public.create_draft_stock_transfer(DATE, UUID, UUID, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_stock_transfer(UUID, DATE, UUID, UUID, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_stock_transfer(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_stock_transfer(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_stock_transfer(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_stock_transfer(UUID, TEXT) FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION public.open_stock_count(UUID, DATE, TEXT, UUID[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_stock_count_results(UUID, JSONB, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.refresh_stock_count_snapshot(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_stock_count(UUID, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_stock_count(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_stock_count(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_stock_count(UUID, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_draft_stock_issue(DATE, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_stock_issue(UUID, DATE, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_stock_issue(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_stock_issue(UUID, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_stock_issue(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_stock_issue(UUID, TEXT) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.create_draft_stock_transfer(DATE, UUID, UUID, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_stock_transfer(UUID, DATE, UUID, UUID, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_stock_transfer(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_stock_transfer(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_stock_transfer(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_stock_transfer(UUID, TEXT) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.open_stock_count(UUID, DATE, TEXT, UUID[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_stock_count_results(UUID, JSONB, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.refresh_stock_count_snapshot(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_stock_count(UUID, DATE, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_stock_count(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_stock_count(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_stock_count(UUID, TEXT) TO authenticated, service_role;

COMMIT;
