-- Nizam ERP - Migration 0006: Phase 2.1 Core Accounting System
-- Chart of Accounts, Fiscal Periods, Cost Centers, Double-Entry Journal Entries,
-- Transactional Approval/Posting/Reversal RPCs, Strict Immutability, RLS & Least-Privilege Grants.
-- Idempotent migration: safe to re-execute cleanly in Supabase SQL Editor.

BEGIN;

-- 1. Register Phase 2.1 Accounting Permissions into RBAC Catalog
INSERT INTO public.permissions (code, module, name_ar, description_ar)
VALUES
  ('accounting.coa.view', 'accounting', 'عرض دليل الحسابات', 'الاطلاع على شجرة دليل الحسابات والأرصدة المرحلة.'),
  ('accounting.coa.manage', 'accounting', 'إدارة دليل الحسابات', 'إنشاء وتعديل وإيقاف الحسابات وتحميل القالب المقترح.'),
  ('accounting.periods.manage', 'accounting', 'إدارة الفترات المالية', 'فتح وإغلاق ومراجعة السنوات والفترات المالية.'),
  ('accounting.cost_centers.manage', 'accounting', 'إدارة مراكز التكلفة', 'إنشاء وتعديل مراكز التكلفة وربطها بالأقسام.'),
  ('accounting.journal.create', 'accounting', 'إنشاء وتعديل مسودات القيود', 'إدخال وتعديل مسودات القيود اليومية المزدوجة.'),
  ('accounting.journal.submit', 'accounting', 'إرسال القيود للاعتماد', 'إرسال القيود المتوازنة للمراجعة والاعتماد.'),
  ('accounting.journal.approve', 'accounting', 'اعتماد ورفض القيود', 'مراجعة القيود المرسلة واعتمادها أو رفضها.'),
  ('accounting.journal.post', 'accounting', 'ترحيل القيود اليومية', 'ترحيل القيود المعتمدة إلى الأستاذ العام.'),
  ('accounting.journal.reverse', 'accounting', 'عكس القيود المرحلة', 'إنشاء قيود عكسية مرتبطة بالقيود المرحلة.'),
  ('accounting.reports.view', 'accounting', 'عرض التقارير المحاسبية', 'الاطلاع على ميزان المراجعة والأستاذ العام وكشف الحساب.'),
  ('accounting.settings.manage', 'accounting', 'إدارة إعدادات العملة المحاسبية', 'إعداد وتحديث العملة الأساسية للنظام المحاسبي.')
ON CONFLICT (code) DO UPDATE SET
  module = EXCLUDED.module,
  name_ar = EXCLUDED.name_ar,
  description_ar = EXCLUDED.description_ar;

-- Map new permissions strictly to existing roles (admin gets all; accountant gets operational accounting without self-approval/posting; warehouse_manager gets none)
WITH role_map AS (
  SELECT id, code FROM public.roles
),
perm_map AS (
  SELECT id, code FROM public.permissions
)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM role_map r
JOIN perm_map p ON (
  (r.code = 'admin' AND p.code LIKE 'accounting.%')
  OR
  (r.code = 'accountant' AND p.code IN (
    'accounting.coa.view',
    'accounting.coa.manage',
    'accounting.cost_centers.manage',
    'accounting.journal.create',
    'accounting.journal.submit',
    'accounting.reports.view'
  ))
)
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- 2. Base Currency & Accounting Settings (Single-row configuration, multi-currency ready)
CREATE TABLE IF NOT EXISTS public.accounting_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton_key BOOLEAN NOT NULL UNIQUE DEFAULT true CHECK (singleton_key = true),
  base_currency_code TEXT NOT NULL DEFAULT 'SAR',
  base_currency_name_ar TEXT NOT NULL DEFAULT 'ريال سعودي',
  base_currency_symbol TEXT NOT NULL DEFAULT 'ر.س',
  decimal_places SMALLINT NOT NULL DEFAULT 2 CHECK (decimal_places BETWEEN 0 AND 4),
  allow_multi_currency BOOLEAN NOT NULL DEFAULT false,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.accounting_settings (
  singleton_key,
  base_currency_code,
  base_currency_name_ar,
  base_currency_symbol,
  decimal_places,
  allow_multi_currency
)
VALUES (true, 'SAR', 'ريال سعودي', 'ر.س', 2, false)
ON CONFLICT (singleton_key) DO NOTHING;

-- 3. Fiscal Years / Periods
CREATE TABLE IF NOT EXISTS public.fiscal_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  closed_at TIMESTAMPTZ,
  notes TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);

-- 4. Cost Centers (linked optionally to the 8 unified ERP departments + hierarchy)
CREATE TABLE IF NOT EXISTS public.cost_centers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name_ar TEXT NOT NULL,
  description_ar TEXT,
  department_code TEXT REFERENCES public.departments(code) ON DELETE SET NULL,
  parent_id UUID REFERENCES public.cost_centers(id) ON DELETE RESTRICT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  allow_posting BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (parent_id IS NULL OR parent_id <> id)
);

-- 5. Chart of Accounts (Multi-level tree, Group vs Detail accounts)
CREATE TABLE IF NOT EXISTS public.chart_of_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name_ar TEXT NOT NULL,
  name_en TEXT,
  account_type TEXT NOT NULL CHECK (account_type IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
  normal_balance TEXT NOT NULL CHECK (normal_balance IN ('debit', 'credit')),
  parent_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE RESTRICT,
  level INT NOT NULL DEFAULT 1 CHECK (level >= 1 AND level <= 10),
  is_group BOOLEAN NOT NULL DEFAULT false,
  allow_direct_posting BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true,
  department_code TEXT REFERENCES public.departments(code) ON DELETE SET NULL,
  notes TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (parent_id IS NULL OR parent_id <> id),
  CHECK (NOT (is_group = true AND allow_direct_posting = true))
);

-- 6. Sequential Journal Entry Numbering
CREATE SEQUENCE IF NOT EXISTS public.journal_entry_number_seq START 1 INCREMENT 1;

-- 7. Journal Entries Header (Double-entry & lifecycle states)
CREATE TABLE IF NOT EXISTS public.journal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_number TEXT UNIQUE NOT NULL,
  entry_date DATE NOT NULL,
  description TEXT NOT NULL,
  reference_no TEXT,
  fiscal_period_id UUID NOT NULL REFERENCES public.fiscal_periods(id) ON DELETE RESTRICT,
  currency_code TEXT NOT NULL DEFAULT 'SAR',
  exchange_rate NUMERIC(18, 6) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0),
  total_debit NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_debit >= 0),
  total_credit NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_credit >= 0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'posted', 'rejected')),
  reversal_of_entry_id UUID REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
  is_reversed BOOLEAN NOT NULL DEFAULT false,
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

-- 8. Journal Entry Lines (NUMERIC precision, strictly either debit or credit > 0)
CREATE TABLE IF NOT EXISTS public.journal_entry_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_entry_id UUID NOT NULL REFERENCES public.journal_entries(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  account_id UUID NOT NULL REFERENCES public.chart_of_accounts(id) ON DELETE RESTRICT,
  cost_center_id UUID REFERENCES public.cost_centers(id) ON DELETE RESTRICT,
  description TEXT,
  debit NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  currency_code TEXT NOT NULL DEFAULT 'SAR',
  exchange_rate NUMERIC(18, 6) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (journal_entry_id, line_no),
  CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
);

-- 9. Journal Reversals Registry (Each posted entry can be reversed once)
CREATE TABLE IF NOT EXISTS public.journal_reversals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  original_entry_id UUID UNIQUE NOT NULL REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
  reversal_entry_id UUID UNIQUE NOT NULL REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  reversed_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  reversed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (original_entry_id <> reversal_entry_id)
);

-- 10. Journal Entry Lifecycle History (Immutable stage log per entry)
CREATE TABLE IF NOT EXISTS public.journal_entry_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_entry_id UUID NOT NULL REFERENCES public.journal_entries(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_name TEXT NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Helpful Indexes
CREATE INDEX IF NOT EXISTS idx_coa_parent_id ON public.chart_of_accounts(parent_id);
CREATE INDEX IF NOT EXISTS idx_coa_type_active ON public.chart_of_accounts(account_type, is_active);
CREATE INDEX IF NOT EXISTS idx_cost_centers_dept ON public.cost_centers(department_code);
CREATE INDEX IF NOT EXISTS idx_cost_centers_parent ON public.cost_centers(parent_id);
CREATE INDEX IF NOT EXISTS idx_fiscal_periods_dates ON public.fiscal_periods(start_date, end_date, status);
CREATE INDEX IF NOT EXISTS idx_je_status_date ON public.journal_entries(status, entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_je_period_status ON public.journal_entries(fiscal_period_id, status);
CREATE INDEX IF NOT EXISTS idx_je_created_by ON public.journal_entries(created_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jel_entry_id ON public.journal_entry_lines(journal_entry_id, line_no);
CREATE INDEX IF NOT EXISTS idx_jel_account_id ON public.journal_entry_lines(account_id);
CREATE INDEX IF NOT EXISTS idx_jel_cost_center_id ON public.journal_entry_lines(cost_center_id);
CREATE INDEX IF NOT EXISTS idx_jeh_entry_id ON public.journal_entry_history(journal_entry_id, created_at ASC);

-- ============================================================================
-- INTEGRITY, VALIDATION & IMMUTABILITY TRIGGERS
-- ============================================================================

-- A. Accounting Settings Protection (prevent currency changes once posted entries exist unless authorized via admin RPC)
CREATE OR REPLACE FUNCTION public.protect_accounting_settings()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_has_posted BOOLEAN;
BEGIN
  NEW.base_currency_code := UPPER(TRIM(NEW.base_currency_code));
  IF NEW.base_currency_code = '' OR length(NEW.base_currency_code) > 10 THEN
    RAISE EXCEPTION 'رمز العملة الأساسية غير صالح.';
  END IF;
  NEW.updated_at := now();

  IF TG_OP = 'UPDATE' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.journal_entries WHERE status = 'posted'
    ) INTO v_has_posted;

    IF v_has_posted AND (
      NEW.base_currency_code IS DISTINCT FROM OLD.base_currency_code
      OR NEW.decimal_places IS DISTINCT FROM OLD.decimal_places
      OR NEW.base_currency_symbol IS DISTINCT FROM OLD.base_currency_symbol
    ) THEN
      IF current_setting('nizam.currency_override', true) IS DISTINCT FROM 'authorized' THEN
        RAISE EXCEPTION 'لا يمكن تعديل العملة الأساسية أو منازلها العشرية بعد وجود قيود مرحلة إلا عبر الآلية الإدارية المعتمدة.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_accounting_settings ON public.accounting_settings;
CREATE TRIGGER trg_protect_accounting_settings
  BEFORE INSERT OR UPDATE ON public.accounting_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_accounting_settings();

-- B. Fiscal Period Overlap & Posted-Entry Integrity Trigger
CREATE OR REPLACE FUNCTION public.validate_fiscal_period()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_has_posted BOOLEAN;
  v_has_any BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.journal_entries WHERE fiscal_period_id = OLD.id
    ) INTO v_has_any;
    IF v_has_any THEN
      RAISE EXCEPTION 'لا يمكن حذف فترة مالية مرتبطة بقيود يومية.';
    END IF;
    RETURN OLD;
  END IF;

  NEW.code := UPPER(TRIM(NEW.code));
  NEW.name := TRIM(NEW.name);
  NEW.updated_at := now();

  IF NEW.code = '' OR NEW.name = '' THEN
    RAISE EXCEPTION 'رمز الفترة المالية واسمها حقول إلزامية.';
  END IF;
  IF NEW.end_date < NEW.start_date THEN
    RAISE EXCEPTION 'تاريخ نهاية الفترة المالية يجب أن يكون مساوياً أو لاحقاً لتاريخ البداية.';
  END IF;

  -- Lock table row-exclusively during validation to prevent concurrent overlapping periods
  LOCK TABLE public.fiscal_periods IN SHARE ROW EXCLUSIVE MODE;

  IF EXISTS (
    SELECT 1
    FROM public.fiscal_periods fp
    WHERE fp.id <> NEW.id
      AND daterange(fp.start_date, fp.end_date, '[]') && daterange(NEW.start_date, NEW.end_date, '[]')
  ) THEN
    RAISE EXCEPTION 'تواريخ الفترة المالية تتداخل مع فترة مالية مسجلة مسبقاً.';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'closed' AND current_setting('nizam.period_workflow', true) IS DISTINCT FROM 'authorized' THEN
      RAISE EXCEPTION 'لا يمكن تعديل فترة مالية مغلقة.';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status AND current_setting('nizam.period_workflow', true) IS DISTINCT FROM 'authorized' THEN
      RAISE EXCEPTION 'يرجى استخدام إجراء إغلاق أو إعادة فتح الفترة المالية المعتمد.';
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.journal_entries WHERE fiscal_period_id = OLD.id AND status = 'posted'
    ) INTO v_has_posted;

    IF v_has_posted AND (
      NEW.start_date IS DISTINCT FROM OLD.start_date
      OR NEW.end_date IS DISTINCT FROM OLD.end_date
      OR NEW.code IS DISTINCT FROM OLD.code
    ) THEN
      RAISE EXCEPTION 'لا يمكن تغيير تواريخ أو رمز فترة مالية تحتوي على قيود مرحلة.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_fiscal_period ON public.fiscal_periods;
CREATE TRIGGER trg_validate_fiscal_period
  BEFORE INSERT OR UPDATE OR DELETE ON public.fiscal_periods
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_fiscal_period();

-- C. Cost Center Hierarchy & Deletion Protection
CREATE OR REPLACE FUNCTION public.validate_cost_center()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cycle BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.cost_centers WHERE parent_id = OLD.id) THEN
      RAISE EXCEPTION 'لا يمكن حذف مركز تكلفة يحتوي على مراكز فرعية.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.journal_entry_lines WHERE cost_center_id = OLD.id) THEN
      RAISE EXCEPTION 'لا يمكن حذف مركز تكلفة مستخدم في قيود يومية؛ يمكنك إيقافه بدلاً من ذلك.';
    END IF;
    RETURN OLD;
  END IF;

  NEW.code := UPPER(TRIM(NEW.code));
  NEW.name_ar := TRIM(NEW.name_ar);
  NEW.updated_at := now();

  IF NEW.code = '' OR NEW.name_ar = '' THEN
    RAISE EXCEPTION 'رمز مركز التكلفة واسمه حقول إلزامية.';
  END IF;

  IF NEW.parent_id IS NOT NULL THEN
    IF NEW.parent_id = NEW.id THEN
      RAISE EXCEPTION 'لا يمكن أن يكون مركز التكلفة أباً لنفسه.';
    END IF;
    WITH RECURSIVE anc AS (
      SELECT id, parent_id FROM public.cost_centers WHERE id = NEW.parent_id
      UNION ALL
      SELECT cc.id, cc.parent_id FROM public.cost_centers cc JOIN anc a ON cc.id = a.parent_id
    )
    SELECT EXISTS (SELECT 1 FROM anc WHERE id = NEW.id) INTO v_cycle;
    IF v_cycle THEN
      RAISE EXCEPTION 'تم اكتشاف حلقة دائرية في شجرة مراكز التكلفة.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_cost_center ON public.cost_centers;
CREATE TRIGGER trg_validate_cost_center
  BEFORE INSERT OR UPDATE OR DELETE ON public.cost_centers
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_cost_center();

-- D. Chart of Accounts Tree Integrity & Posted-History Protection
CREATE OR REPLACE FUNCTION public.validate_chart_of_accounts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_parent RECORD;
  v_cycle BOOLEAN;
  v_used_posted BOOLEAN;
  v_used_any BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.chart_of_accounts WHERE parent_id = OLD.id) THEN
      RAISE EXCEPTION 'لا يمكن حذف حساب رئيسي يحتوي على حسابات فرعية.';
    END IF;
    SELECT EXISTS (
      SELECT 1 FROM public.journal_entry_lines WHERE account_id = OLD.id
    ) INTO v_used_any;
    IF v_used_any THEN
      RAISE EXCEPTION 'لا يمكن حذف حساب مرتبط بقيود يومية؛ قم بإيقافه للحفاظ على التاريخ المالي.';
    END IF;
    RETURN OLD;
  END IF;

  NEW.code := TRIM(NEW.code);
  NEW.name_ar := TRIM(NEW.name_ar);
  NEW.updated_at := now();

  IF NEW.code = '' OR NEW.name_ar = '' THEN
    RAISE EXCEPTION 'رمز الحساب واسمه العربي حقول إلزامية.';
  END IF;

  IF NEW.is_group THEN
    NEW.allow_direct_posting := false;
  END IF;

  IF NEW.parent_id IS NULL THEN
    NEW.level := 1;
  ELSE
    IF NEW.parent_id = NEW.id THEN
      RAISE EXCEPTION 'لا يمكن ربط الحساب بنفسه كحساب أب.';
    END IF;

    SELECT id, account_type, is_group, level INTO v_parent
    FROM public.chart_of_accounts
    WHERE id = NEW.parent_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'الحساب الأب المحدد غير موجود.';
    END IF;
    IF NOT v_parent.is_group THEN
      RAISE EXCEPTION 'يجب أن يكون الحساب الأب حساباً تجميعياً وليس حساباً تفصيلياً.';
    END IF;
    IF v_parent.account_type <> NEW.account_type THEN
      RAISE EXCEPTION 'يجب أن يتطابق نوع الحساب الفرعي مع نوع الحساب الأب.';
    END IF;
    IF v_parent.level >= 10 THEN
      RAISE EXCEPTION 'تم الوصول إلى الحد الأقصى لمستويات شجرة الحسابات (10 مستويات).';
    END IF;

    WITH RECURSIVE anc AS (
      SELECT id, parent_id FROM public.chart_of_accounts WHERE id = NEW.parent_id
      UNION ALL
      SELECT c.id, c.parent_id FROM public.chart_of_accounts c JOIN anc a ON c.id = a.parent_id
    )
    SELECT EXISTS (SELECT 1 FROM anc WHERE id = NEW.id) INTO v_cycle;
    IF v_cycle THEN
      RAISE EXCEPTION 'تم اكتشاف حلقة دائرية في شجرة الحسابات.';
    END IF;

    NEW.level := v_parent.level + 1;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Prevent converting a parent group with children into a detail account
    IF OLD.is_group AND NOT NEW.is_group AND EXISTS (
      SELECT 1 FROM public.chart_of_accounts WHERE parent_id = OLD.id
    ) THEN
      RAISE EXCEPTION 'لا يمكن تحويل حساب تجميعي يحتوي على حسابات فرعية إلى حساب تفصيلي.';
    END IF;

    -- Prevent modifying structural properties once used in posted journal entries
    SELECT EXISTS (
      SELECT 1
      FROM public.journal_entry_lines jel
      JOIN public.journal_entries je ON je.id = jel.journal_entry_id
      WHERE jel.account_id = OLD.id AND je.status = 'posted'
    ) INTO v_used_posted;

    IF v_used_posted AND (
      NEW.code IS DISTINCT FROM OLD.code
      OR NEW.name_ar IS DISTINCT FROM OLD.name_ar
      OR NEW.account_type IS DISTINCT FROM OLD.account_type
      OR NEW.normal_balance IS DISTINCT FROM OLD.normal_balance
      OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
      OR NEW.is_group IS DISTINCT FROM OLD.is_group
      OR NEW.allow_direct_posting IS DISTINCT FROM OLD.allow_direct_posting
    ) THEN
      RAISE EXCEPTION 'لا يمكن تعديل الحساب بعد استخدامه في قيود مرحلة؛ يمكنك فقط إيقافه أو تفعيله.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_chart_of_accounts ON public.chart_of_accounts;
CREATE TRIGGER trg_validate_chart_of_accounts
  BEFORE INSERT OR UPDATE OR DELETE ON public.chart_of_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_chart_of_accounts();

-- E. Journal Entries Header Immutability & Workflow Guard Trigger
CREATE OR REPLACE FUNCTION public.protect_journal_entries()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_period RECORD;
  v_workflow TEXT;
  v_totals_sync TEXT;
BEGIN
  v_workflow := current_setting('nizam.journal_workflow', true);
  v_totals_sync := current_setting('nizam.journal_totals_sync', true);

  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('pending_approval', 'approved', 'posted') THEN
      RAISE EXCEPTION 'لا يمكن حذف قيد مرسل للاعتماد أو معتمد أو مرحّل.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(TRIM(NEW.entry_number), '') = '' THEN
      NEW.entry_number := 'JV-' || to_char(NEW.entry_date, 'YYYY') || '-' || lpad(nextval('public.journal_entry_number_seq')::text, 5, '0');
    END IF;

    SELECT id, start_date, end_date, status INTO v_period
    FROM public.fiscal_periods
    WHERE id = NEW.fiscal_period_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'الفترة المالية المحددة غير موجودة.';
    END IF;
    IF v_period.status <> 'open' THEN
      RAISE EXCEPTION 'لا يمكن إنشاء قيد في فترة مالية مغلقة.';
    END IF;
    IF NEW.entry_date < v_period.start_date OR NEW.entry_date > v_period.end_date THEN
      RAISE EXCEPTION 'تاريخ القيد يجب أن يقع ضمن نطاق الفترة المالية المحددة.';
    END IF;

    IF v_workflow IS DISTINCT FROM 'reverse_authorized' AND v_workflow IS DISTINCT FROM 'create_authorized' THEN
      NEW.status := 'draft';
      NEW.is_reversed := false;
      NEW.reversal_of_entry_id := NULL;
      NEW.submitted_by := NULL;
      NEW.submitted_at := NULL;
      NEW.approved_by := NULL;
      NEW.approved_at := NULL;
      NEW.posted_by := NULL;
      NEW.posted_at := NULL;
    END IF;

    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  IF OLD.status = 'posted' THEN
    -- Posted entries are strictly immutable; only reversal RPC may flip is_reversed from false -> true
    IF v_workflow = 'reverse_authorized'
       AND OLD.is_reversed = false
       AND NEW.is_reversed = true
       AND NEW.status = OLD.status
       AND NEW.entry_number = OLD.entry_number
       AND NEW.entry_date = OLD.entry_date
       AND NEW.description = OLD.description
       AND NEW.reference_no IS NOT DISTINCT FROM OLD.reference_no
       AND NEW.fiscal_period_id = OLD.fiscal_period_id
       AND NEW.total_debit = OLD.total_debit
       AND NEW.total_credit = OLD.total_credit
       AND NEW.posted_by IS NOT DISTINCT FROM OLD.posted_by
       AND NEW.posted_at IS NOT DISTINCT FROM OLD.posted_at THEN
      NEW.updated_at := now();
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'القيود المرحلة محمية بالكامل ولا يمكن تعديلها أو تغيير تواريخها أو مبالغها.';
  END IF;

  -- Allow internal totals synchronization only on editable drafts
  IF v_totals_sync = '1' THEN
    IF OLD.status NOT IN ('draft', 'rejected') AND v_workflow IS DISTINCT FROM 'reverse_authorized' THEN
      RAISE EXCEPTION 'لا يمكن تعديل مجاميع قيد غير مسودة.';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF OLD.status IN ('pending_approval', 'approved') AND v_workflow IS DISTINCT FROM 'workflow_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تعديل قيد قيد الاعتماد أو معتمد بشكل مباشر؛ استخدم إجراءات دورة الاعتماد المعتمدة.';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     AND v_workflow IS DISTINCT FROM 'workflow_authorized'
     AND v_workflow IS DISTINCT FROM 'update_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تغيير حالة القيد مباشرة؛ استخدم دوال الاعتماد والترحيل المعتمدة.';
  END IF;

  -- Validate open fiscal period & date range for any header update
  SELECT id, start_date, end_date, status INTO v_period
  FROM public.fiscal_periods
  WHERE id = NEW.fiscal_period_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'الفترة المالية المحددة غير موجودة.';
  END IF;
  IF v_period.status <> 'open' THEN
    RAISE EXCEPTION 'الفترة المالية المحددة مغلقة ولا تقبل التعديل أو الترحيل.';
  END IF;
  IF NEW.entry_date < v_period.start_date OR NEW.entry_date > v_period.end_date THEN
    RAISE EXCEPTION 'تاريخ القيد يجب أن يقع ضمن نطاق الفترة المالية المحددة.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_journal_entries ON public.journal_entries;
CREATE TRIGGER trg_protect_journal_entries
  BEFORE INSERT OR UPDATE OR DELETE ON public.journal_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_journal_entries();

-- F. Journal Entry Lines Protection & Auto-Totals Sync
CREATE OR REPLACE FUNCTION public.protect_journal_entry_lines()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_entry_id UUID;
  v_entry_status TEXT;
  v_acct RECORD;
  v_cc RECORD;
  v_workflow TEXT;
BEGIN
  v_workflow := current_setting('nizam.journal_workflow', true);
  v_entry_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.journal_entry_id ELSE NEW.journal_entry_id END;

  SELECT status INTO v_entry_status
  FROM public.journal_entries
  WHERE id = v_entry_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'القيد المرتبط غير موجود.';
  END IF;

  IF v_entry_status IN ('pending_approval', 'approved', 'posted')
     AND v_workflow IS DISTINCT FROM 'reverse_authorized' THEN
    RAISE EXCEPTION 'لا يمكن إضافة أو تعديل أو حذف سطور قيد مرسل للاعتماد أو معتمد أو مرحّل.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  IF NEW.debit < 0 OR NEW.credit < 0 THEN
    RAISE EXCEPTION 'لا يسمح بالمبالغ السالبة في سطور القيد.';
  END IF;
  IF NOT ((NEW.debit > 0 AND NEW.credit = 0) OR (NEW.credit > 0 AND NEW.debit = 0)) THEN
    RAISE EXCEPTION 'يجب أن يحتوي كل سطر على مبلغ مدين فقط أو مبلغ دائن فقط أكبر من الصفر.';
  END IF;

  SELECT id, is_active, is_group, allow_direct_posting INTO v_acct
  FROM public.chart_of_accounts
  WHERE id = NEW.account_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'الحساب المحدد غير موجود في دليل الحسابات.';
  END IF;
  IF NOT v_acct.is_active THEN
    RAISE EXCEPTION 'لا يمكن استخدام حساب موقوف في القيد اليومي.';
  END IF;
  IF v_acct.is_group OR NOT v_acct.allow_direct_posting THEN
    RAISE EXCEPTION 'لا يمكن الترحيل المباشر إلى حساب تجميعي أو غير قابل للترحيل.';
  END IF;

  IF NEW.cost_center_id IS NOT NULL THEN
    SELECT id, is_active, allow_posting INTO v_cc
    FROM public.cost_centers
    WHERE id = NEW.cost_center_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'مركز التكلفة المحدد غير موجود.';
    END IF;
    IF NOT v_cc.is_active OR NOT v_cc.allow_posting THEN
      RAISE EXCEPTION 'مركز التكلفة المحدد موقوف أو غير متاح للتخصيص المباشر.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_journal_entry_lines ON public.journal_entry_lines;
CREATE TRIGGER trg_protect_journal_entry_lines
  BEFORE INSERT OR UPDATE OR DELETE ON public.journal_entry_lines
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_journal_entry_lines();

CREATE OR REPLACE FUNCTION public.sync_journal_entry_totals()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_entry_id UUID;
  v_sum_debit NUMERIC(18, 4);
  v_sum_credit NUMERIC(18, 4);
BEGIN
  v_entry_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.journal_entry_id ELSE NEW.journal_entry_id END;

  -- Skip if parent entry itself is being cascade-deleted
  IF NOT EXISTS (SELECT 1 FROM public.journal_entries WHERE id = v_entry_id) THEN
    RETURN NULL;
  END IF;

  SELECT
    COALESCE(SUM(debit), 0),
    COALESCE(SUM(credit), 0)
  INTO v_sum_debit, v_sum_credit
  FROM public.journal_entry_lines
  WHERE journal_entry_id = v_entry_id;

  PERFORM set_config('nizam.journal_totals_sync', '1', true);
  UPDATE public.journal_entries
  SET total_debit = v_sum_debit,
      total_credit = v_sum_credit
  WHERE id = v_entry_id;
  PERFORM set_config('nizam.journal_totals_sync', '', true);

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_journal_entry_totals ON public.journal_entry_lines;
CREATE TRIGGER trg_sync_journal_entry_totals
  AFTER INSERT OR UPDATE OR DELETE ON public.journal_entry_lines
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_journal_entry_totals();

-- ============================================================================
-- TRANSACTIONAL WORKFLOW & REPORTING RPC FUNCTIONS
-- ============================================================================

-- Helper: verify active caller profile
CREATE OR REPLACE FUNCTION public.require_active_actor()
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
    RAISE EXCEPTION 'الحساب غير مفعل أو غير موجود.';
  END IF;
END;
$$;

-- 1. Create Draft Journal Entry (Transactional: header + lines + history + audit)
CREATE OR REPLACE FUNCTION public.create_draft_journal_entry(
  p_entry_date DATE,
  p_description TEXT,
  p_reference_no TEXT,
  p_fiscal_period_id UUID,
  p_lines JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_settings RECORD;
  v_entry_id UUID;
  v_entry_number TEXT;
  v_line JSONB;
  v_idx INT := 0;
  v_sum_debit NUMERIC(18, 4) := 0;
  v_sum_credit NUMERIC(18, 4) := 0;
  v_debit NUMERIC(18, 4);
  v_credit NUMERIC(18, 4);
  v_account_id UUID;
  v_cost_center_id UUID;
BEGIN
  SELECT * INTO v_actor FROM public.require_active_actor();

  IF NOT public.has_permission('accounting.journal.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إنشاء القيود اليومية.';
  END IF;

  IF COALESCE(TRIM(p_description), '') = '' THEN
    RAISE EXCEPTION 'وصف القيد اليومي مطلوب.';
  END IF;

  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 2 THEN
    RAISE EXCEPTION 'يجب أن يحتوي القيد على سطرين صالحين على الأقل.';
  END IF;

  SELECT base_currency_code INTO v_settings FROM public.accounting_settings LIMIT 1;

  PERFORM set_config('nizam.journal_workflow', 'create_authorized', true);

  INSERT INTO public.journal_entries (
    entry_number,
    entry_date,
    description,
    reference_no,
    fiscal_period_id,
    currency_code,
    exchange_rate,
    status,
    created_by,
    created_by_name
  )
  VALUES (
    '',
    p_entry_date,
    TRIM(p_description),
    NULLIF(TRIM(COALESCE(p_reference_no, '')), ''),
    p_fiscal_period_id,
    COALESCE(v_settings.base_currency_code, 'SAR'),
    1,
    'draft',
    v_actor.actor_id,
    v_actor.actor_name
  )
  RETURNING id, entry_number INTO v_entry_id, v_entry_number;

  PERFORM set_config('nizam.journal_workflow', '', true);

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    v_account_id := NULLIF(TRIM(COALESCE(v_line->>'account_id', '')), '')::UUID;
    v_cost_center_id := NULLIF(TRIM(COALESCE(v_line->>'cost_center_id', '')), '')::UUID;
    v_debit := COALESCE((v_line->>'debit')::NUMERIC(18, 4), 0);
    v_credit := COALESCE((v_line->>'credit')::NUMERIC(18, 4), 0);

    IF v_account_id IS NULL THEN
      RAISE EXCEPTION 'يجب تحديد الحساب في كل سطر من سطور القيد.';
    END IF;

    INSERT INTO public.journal_entry_lines (
      journal_entry_id,
      line_no,
      account_id,
      cost_center_id,
      description,
      debit,
      credit,
      currency_code,
      exchange_rate
    )
    VALUES (
      v_entry_id,
      v_idx,
      v_account_id,
      v_cost_center_id,
      NULLIF(TRIM(COALESCE(v_line->>'description', '')), ''),
      v_debit,
      v_credit,
      COALESCE(v_settings.base_currency_code, 'SAR'),
      1
    );

    v_sum_debit := v_sum_debit + v_debit;
    v_sum_credit := v_sum_credit + v_credit;
  END LOOP;

  IF v_idx < 2 THEN
    RAISE EXCEPTION 'يجب أن يحتوي القيد على سطرين صالحين على الأقل.';
  END IF;
  IF v_sum_debit <= 0 OR v_sum_debit <> v_sum_credit THEN
    RAISE EXCEPTION 'القيد غير متوازن: مجموع المدين (%) لا يساوي مجموع الدائن (%).', v_sum_debit, v_sum_credit;
  END IF;

  INSERT INTO public.journal_entry_history (
    journal_entry_id, from_status, to_status, action, actor_id, actor_name, notes
  )
  VALUES (
    v_entry_id, NULL, 'draft', 'journal.create', v_actor.actor_id, v_actor.actor_name, 'إنشاء مسودة قيد يومي'
  );

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id,
    v_actor.actor_name,
    v_actor.role_code,
    'journal.create',
    'journal_entries',
    v_entry_id,
    'accounting',
    jsonb_build_object(
      'entry_number', v_entry_number,
      'entry_date', p_entry_date,
      'total_debit', v_sum_debit,
      'total_credit', v_sum_credit,
      'lines_count', v_idx
    )
  );

  RETURN v_entry_id;
END;
$$;

-- 2. Update Draft / Rejected Journal Entry
CREATE OR REPLACE FUNCTION public.update_draft_journal_entry(
  p_entry_id UUID,
  p_entry_date DATE,
  p_description TEXT,
  p_reference_no TEXT,
  p_fiscal_period_id UUID,
  p_lines JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_entry RECORD;
  v_settings RECORD;
  v_line JSONB;
  v_idx INT := 0;
  v_sum_debit NUMERIC(18, 4) := 0;
  v_sum_credit NUMERIC(18, 4) := 0;
  v_debit NUMERIC(18, 4);
  v_credit NUMERIC(18, 4);
  v_account_id UUID;
  v_cost_center_id UUID;
BEGIN
  SELECT * INTO v_actor FROM public.require_active_actor();

  IF NOT public.has_permission('accounting.journal.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل القيود اليومية.';
  END IF;

  SELECT * INTO v_entry FROM public.journal_entries WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'القيد المطلوب غير موجود.';
  END IF;
  IF v_entry.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل قيد بعد إرساله للاعتماد أو ترحيله.';
  END IF;
  IF v_entry.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ القيد أو المدير العام فقط تعديل المسودة.';
  END IF;
  IF COALESCE(TRIM(p_description), '') = '' THEN
    RAISE EXCEPTION 'وصف القيد اليومي مطلوب.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 2 THEN
    RAISE EXCEPTION 'يجب أن يحتوي القيد على سطرين صالحين على الأقل.';
  END IF;

  SELECT base_currency_code INTO v_settings FROM public.accounting_settings LIMIT 1;

  PERFORM set_config('nizam.journal_workflow', 'update_authorized', true);
  UPDATE public.journal_entries
  SET entry_date = p_entry_date,
      description = TRIM(p_description),
      reference_no = NULLIF(TRIM(COALESCE(p_reference_no, '')), ''),
      fiscal_period_id = p_fiscal_period_id,
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_entry_id;
  PERFORM set_config('nizam.journal_workflow', '', true);

  DELETE FROM public.journal_entry_lines WHERE journal_entry_id = p_entry_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    v_account_id := NULLIF(TRIM(COALESCE(v_line->>'account_id', '')), '')::UUID;
    v_cost_center_id := NULLIF(TRIM(COALESCE(v_line->>'cost_center_id', '')), '')::UUID;
    v_debit := COALESCE((v_line->>'debit')::NUMERIC(18, 4), 0);
    v_credit := COALESCE((v_line->>'credit')::NUMERIC(18, 4), 0);

    IF v_account_id IS NULL THEN
      RAISE EXCEPTION 'يجب تحديد الحساب في كل سطر من سطور القيد.';
    END IF;

    INSERT INTO public.journal_entry_lines (
      journal_entry_id, line_no, account_id, cost_center_id, description, debit, credit, currency_code, exchange_rate
    )
    VALUES (
      p_entry_id,
      v_idx,
      v_account_id,
      v_cost_center_id,
      NULLIF(TRIM(COALESCE(v_line->>'description', '')), ''),
      v_debit,
      v_credit,
      COALESCE(v_settings.base_currency_code, 'SAR'),
      1
    );

    v_sum_debit := v_sum_debit + v_debit;
    v_sum_credit := v_sum_credit + v_credit;
  END LOOP;

  IF v_idx < 2 THEN
    RAISE EXCEPTION 'يجب أن يحتوي القيد على سطرين صالحين على الأقل.';
  END IF;
  IF v_sum_debit <= 0 OR v_sum_debit <> v_sum_credit THEN
    RAISE EXCEPTION 'القيد غير متوازن: مجموع المدين (%) لا يساوي مجموع الدائن (%).', v_sum_debit, v_sum_credit;
  END IF;

  INSERT INTO public.journal_entry_history (
    journal_entry_id, from_status, to_status, action, actor_id, actor_name, notes
  )
  VALUES (
    p_entry_id, v_entry.status, 'draft', 'journal.update', v_actor.actor_id, v_actor.actor_name, 'تحديث سطور وبيانات مسودة القيد'
  );

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id,
    v_actor.actor_name,
    v_actor.role_code,
    'journal.update',
    'journal_entries',
    p_entry_id,
    'accounting',
    jsonb_build_object(
      'entry_number', v_entry.entry_number,
      'total_debit', v_sum_debit,
      'total_credit', v_sum_credit,
      'lines_count', v_idx
    )
  );

  RETURN p_entry_id;
END;
$$;

-- 3. Submit Journal Entry for Approval
CREATE OR REPLACE FUNCTION public.submit_journal_entry(
  p_entry_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_entry RECORD;
  v_period RECORD;
  v_line_count INT;
  v_sum_debit NUMERIC(18, 4);
  v_sum_credit NUMERIC(18, 4);
  v_invalid_lines INT;
BEGIN
  SELECT * INTO v_actor FROM public.require_active_actor();

  IF NOT public.has_permission('accounting.journal.submit') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إرسال القيود للاعتماد.';
  END IF;

  SELECT * INTO v_entry FROM public.journal_entries WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'القيد المطلوب غير موجود.';
  END IF;
  IF v_entry.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن إرسال القيد للاعتماد إلا إذا كان في حالة مسودة أو مرفوض.';
  END IF;
  IF v_entry.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ القيد أو المدير العام فقط إرسال القيد للاعتماد.';
  END IF;

  SELECT * INTO v_period FROM public.fiscal_periods WHERE id = v_entry.fiscal_period_id;
  IF NOT FOUND OR v_period.status <> 'open' THEN
    RAISE EXCEPTION 'الفترة المالية للقيد مغلقة.';
  END IF;
  IF v_entry.entry_date < v_period.start_date OR v_entry.entry_date > v_period.end_date THEN
    RAISE EXCEPTION 'تاريخ القيد خارج نطاق الفترة المالية.';
  END IF;

  SELECT COUNT(*), COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0)
  INTO v_line_count, v_sum_debit, v_sum_credit
  FROM public.journal_entry_lines
  WHERE journal_entry_id = p_entry_id;

  IF v_line_count < 2 THEN
    RAISE EXCEPTION 'يجب أن يحتوي القيد على سطرين صالحين على الأقل.';
  END IF;
  IF v_sum_debit <= 0 OR v_sum_debit <> v_sum_credit THEN
    RAISE EXCEPTION 'لا يمكن إرسال قيد غير متوازن للاعتماد.';
  END IF;

  SELECT COUNT(*) INTO v_invalid_lines
  FROM public.journal_entry_lines jel
  JOIN public.chart_of_accounts coa ON coa.id = jel.account_id
  LEFT JOIN public.cost_centers cc ON cc.id = jel.cost_center_id
  WHERE jel.journal_entry_id = p_entry_id
    AND (
      coa.is_active = false
      OR coa.is_group = true
      OR coa.allow_direct_posting = false
      OR (jel.cost_center_id IS NOT NULL AND (cc.is_active = false OR cc.allow_posting = false))
    );

  IF v_invalid_lines > 0 THEN
    RAISE EXCEPTION 'يحتوي القيد على حساب أو مركز تكلفة موقوف أو غير قابل للترحيل.';
  END IF;

  PERFORM set_config('nizam.journal_workflow', 'workflow_authorized', true);
  UPDATE public.journal_entries
  SET status = 'pending_approval',
      submitted_by = v_actor.actor_id,
      submitted_at = now(),
      rejection_reason = NULL
  WHERE id = p_entry_id;
  PERFORM set_config('nizam.journal_workflow', '', true);

  INSERT INTO public.journal_entry_history (
    journal_entry_id, from_status, to_status, action, actor_id, actor_name, notes
  )
  VALUES (
    p_entry_id, v_entry.status, 'pending_approval', 'journal.submit', v_actor.actor_id, v_actor.actor_name,
    COALESCE(NULLIF(TRIM(p_notes), ''), 'إرسال القيد للمراجعة والاعتماد')
  );

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'journal.submit', 'journal_entries', p_entry_id, 'accounting',
    jsonb_build_object('entry_number', v_entry.entry_number, 'total_debit', v_sum_debit)
  );
END;
$$;

-- 4. Approve Journal Entry (Requires accounting.journal.approve; non-admins cannot self-approve)
CREATE OR REPLACE FUNCTION public.approve_journal_entry(
  p_entry_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_entry RECORD;
  v_period RECORD;
  v_line_count INT;
  v_sum_debit NUMERIC(18, 4);
  v_sum_credit NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.require_active_actor();

  IF NOT public.has_permission('accounting.journal.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية اعتماد القيود اليومية.';
  END IF;

  SELECT * INTO v_entry FROM public.journal_entries WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'القيد المطلوب غير موجود.';
  END IF;
  IF v_entry.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'يمكن اعتماد القيود المرسلة للاعتماد فقط.';
  END IF;
  IF v_entry.created_by = v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'لا يسمح للمحاسب باعتماد قيده بنفسه (فصل المهام).';
  END IF;

  SELECT * INTO v_period FROM public.fiscal_periods WHERE id = v_entry.fiscal_period_id;
  IF NOT FOUND OR v_period.status <> 'open' THEN
    RAISE EXCEPTION 'لا يمكن اعتماد قيد في فترة مالية مغلقة.';
  END IF;

  SELECT COUNT(*), COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0)
  INTO v_line_count, v_sum_debit, v_sum_credit
  FROM public.journal_entry_lines
  WHERE journal_entry_id = p_entry_id;

  IF v_line_count < 2 OR v_sum_debit <= 0 OR v_sum_debit <> v_sum_credit THEN
    RAISE EXCEPTION 'القيد غير متوازن أو لا يستوفي شروط القيد المزدوج.';
  END IF;

  PERFORM set_config('nizam.journal_workflow', 'workflow_authorized', true);
  UPDATE public.journal_entries
  SET status = 'approved',
      approved_by = v_actor.actor_id,
      approved_at = now()
  WHERE id = p_entry_id;
  PERFORM set_config('nizam.journal_workflow', '', true);

  INSERT INTO public.journal_entry_history (
    journal_entry_id, from_status, to_status, action, actor_id, actor_name, notes
  )
  VALUES (
    p_entry_id, 'pending_approval', 'approved', 'journal.approve', v_actor.actor_id, v_actor.actor_name,
    COALESCE(NULLIF(TRIM(p_notes), ''), 'اعتماد القيد المالي تمهيداً للترحيل')
  );

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'journal.approve', 'journal_entries', p_entry_id, 'accounting',
    jsonb_build_object('entry_number', v_entry.entry_number, 'total_debit', v_sum_debit)
  );
END;
$$;

-- 5. Reject Journal Entry
CREATE OR REPLACE FUNCTION public.reject_journal_entry(
  p_entry_id UUID,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_entry RECORD;
  v_clean_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.require_active_actor();

  IF NOT public.has_permission('accounting.journal.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية رفض القيود اليومية.';
  END IF;

  v_clean_reason := TRIM(COALESCE(p_reason, ''));
  IF v_clean_reason = '' THEN
    RAISE EXCEPTION 'يجب إدخال سبب واضح عند رفض القيد.';
  END IF;

  SELECT * INTO v_entry FROM public.journal_entries WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'القيد المطلوب غير موجود.';
  END IF;
  IF v_entry.status NOT IN ('pending_approval', 'approved') THEN
    RAISE EXCEPTION 'يمكن رفض القيود المرسلة للاعتماد أو المعتمدة غير المرحلة فقط.';
  END IF;

  PERFORM set_config('nizam.journal_workflow', 'workflow_authorized', true);
  UPDATE public.journal_entries
  SET status = 'rejected',
      rejected_by = v_actor.actor_id,
      rejected_at = now(),
      rejection_reason = v_clean_reason
  WHERE id = p_entry_id;
  PERFORM set_config('nizam.journal_workflow', '', true);

  INSERT INTO public.journal_entry_history (
    journal_entry_id, from_status, to_status, action, actor_id, actor_name, notes
  )
  VALUES (
    p_entry_id, v_entry.status, 'rejected', 'journal.reject', v_actor.actor_id, v_actor.actor_name, v_clean_reason
  );

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'journal.reject', 'journal_entries', p_entry_id, 'accounting',
    jsonb_build_object('entry_number', v_entry.entry_number, 'reason', v_clean_reason)
  );
END;
$$;

-- 6. Post Journal Entry (Atomic Transactional Posting — only approved entries, open period, balanced, active non-group accounts)
CREATE OR REPLACE FUNCTION public.post_journal_entry(
  p_entry_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_entry RECORD;
  v_period RECORD;
  v_line_count INT;
  v_sum_debit NUMERIC(18, 4);
  v_sum_credit NUMERIC(18, 4);
  v_invalid_lines INT;
BEGIN
  SELECT * INTO v_actor FROM public.require_active_actor();

  IF NOT public.has_permission('accounting.journal.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل القيود اليومية.';
  END IF;

  SELECT * INTO v_entry FROM public.journal_entries WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'القيد المطلوب غير موجود.';
  END IF;
  IF v_entry.status <> 'approved' THEN
    RAISE EXCEPTION 'لا يمكن ترحيل قيد غير معتمد؛ يجب اعتماده أولاً.';
  END IF;
  IF v_entry.created_by = v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'لا يسمح للمحاسب بترحيل قيده بنفسه (فصل المهام).';
  END IF;

  SELECT * INTO v_period FROM public.fiscal_periods WHERE id = v_entry.fiscal_period_id FOR SHARE;
  IF NOT FOUND OR v_period.status <> 'open' THEN
    RAISE EXCEPTION 'لا يمكن ترحيل القيد إلى فترة مالية مغلقة.';
  END IF;
  IF v_entry.entry_date < v_period.start_date OR v_entry.entry_date > v_period.end_date THEN
    RAISE EXCEPTION 'تاريخ القيد يقع خارج نطاق الفترة المالية المحددة.';
  END IF;

  SELECT COUNT(*), COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0)
  INTO v_line_count, v_sum_debit, v_sum_credit
  FROM public.journal_entry_lines
  WHERE journal_entry_id = p_entry_id;

  IF v_line_count < 2 THEN
    RAISE EXCEPTION 'لا يمكن ترحيل قيد يحتوي على أقل من سطرين صالحين.';
  END IF;
  IF v_sum_debit <= 0 OR v_sum_debit <> v_sum_credit THEN
    RAISE EXCEPTION 'لا يمكن ترحيل قيد غير متوازن (المدين % لا يساوي الدائن %).', v_sum_debit, v_sum_credit;
  END IF;

  SELECT COUNT(*) INTO v_invalid_lines
  FROM public.journal_entry_lines jel
  JOIN public.chart_of_accounts coa ON coa.id = jel.account_id
  LEFT JOIN public.cost_centers cc ON cc.id = jel.cost_center_id
  WHERE jel.journal_entry_id = p_entry_id
    AND (
      coa.is_active = false
      OR coa.is_group = true
      OR coa.allow_direct_posting = false
      OR jel.debit < 0
      OR jel.credit < 0
      OR NOT ((jel.debit > 0 AND jel.credit = 0) OR (jel.credit > 0 AND jel.debit = 0))
      OR (jel.cost_center_id IS NOT NULL AND (cc.is_active = false OR cc.allow_posting = false))
    );

  IF v_invalid_lines > 0 THEN
    RAISE EXCEPTION 'فشل التحقق المحاسبي لسطور القيد (حساب موقوف أو تجميعي أو مبالغ غير صالحة).';
  END IF;

  PERFORM set_config('nizam.journal_workflow', 'workflow_authorized', true);
  UPDATE public.journal_entries
  SET status = 'posted',
      posted_by = v_actor.actor_id,
      posted_at = now()
  WHERE id = p_entry_id;
  PERFORM set_config('nizam.journal_workflow', '', true);

  INSERT INTO public.journal_entry_history (
    journal_entry_id, from_status, to_status, action, actor_id, actor_name, notes
  )
  VALUES (
    p_entry_id, 'approved', 'posted', 'journal.post', v_actor.actor_id, v_actor.actor_name,
    COALESCE(NULLIF(TRIM(p_notes), ''), 'ترحيل القيد نهائياً إلى دفتر الأستاذ العام')
  );

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'journal.post', 'journal_entries', p_entry_id, 'accounting',
    jsonb_build_object(
      'entry_number', v_entry.entry_number,
      'entry_date', v_entry.entry_date,
      'total_debit', v_sum_debit,
      'total_credit', v_sum_credit
    )
  );
END;
$$;

-- 7. Reverse Posted Journal Entry (Atomic Transactional Reversal)
CREATE OR REPLACE FUNCTION public.reverse_journal_entry(
  p_entry_id UUID,
  p_reversal_date DATE,
  p_fiscal_period_id UUID,
  p_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_orig RECORD;
  v_period RECORD;
  v_clean_reason TEXT;
  v_rev_entry_id UUID;
  v_rev_entry_number TEXT;
  v_line RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.require_active_actor();

  IF NOT public.has_permission('accounting.journal.reverse') THEN
    RAISE EXCEPTION 'لا تملك صلاحية عكس القيود المرحلة.';
  END IF;

  v_clean_reason := TRIM(COALESCE(p_reason, ''));
  IF v_clean_reason = '' THEN
    RAISE EXCEPTION 'يجب توضيح سبب عكس القيد.';
  END IF;

  SELECT * INTO v_orig FROM public.journal_entries WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'القيد الأصلي غير موجود.';
  END IF;
  IF v_orig.status <> 'posted' THEN
    RAISE EXCEPTION 'لا يمكن عكس إلا القيد المرحّل.';
  END IF;
  IF v_orig.is_reversed OR EXISTS (SELECT 1 FROM public.journal_reversals WHERE original_entry_id = p_entry_id) THEN
    RAISE EXCEPTION 'تم عكس هذا القيد مسبقاً ولا يمكن عكسه مرتين.';
  END IF;

  SELECT * INTO v_period FROM public.fiscal_periods WHERE id = p_fiscal_period_id FOR SHARE;
  IF NOT FOUND OR v_period.status <> 'open' THEN
    RAISE EXCEPTION 'الفترة المالية المستهدفة لقيد العكس مغلقة أو غير موجودة.';
  END IF;
  IF p_reversal_date < v_period.start_date OR p_reversal_date > v_period.end_date THEN
    RAISE EXCEPTION 'تاريخ قيد العكس يقع خارج نطاق الفترة المالية المستهدفة.';
  END IF;

  PERFORM set_config('nizam.journal_workflow', 'reverse_authorized', true);

  INSERT INTO public.journal_entries (
    entry_number,
    entry_date,
    description,
    reference_no,
    fiscal_period_id,
    currency_code,
    exchange_rate,
    total_debit,
    total_credit,
    status,
    reversal_of_entry_id,
    is_reversed,
    created_by,
    created_by_name,
    submitted_by,
    submitted_at,
    approved_by,
    approved_at,
    posted_by,
    posted_at
  )
  VALUES (
    '',
    p_reversal_date,
    'قيد عكسي للقيد ' || v_orig.entry_number || ' — ' || v_clean_reason,
    'REV-' || v_orig.entry_number,
    p_fiscal_period_id,
    v_orig.currency_code,
    v_orig.exchange_rate,
    v_orig.total_credit,
    v_orig.total_debit,
    'posted',
    v_orig.id,
    false,
    v_actor.actor_id,
    v_actor.actor_name,
    v_actor.actor_id,
    now(),
    v_actor.actor_id,
    now(),
    v_actor.actor_id,
    now()
  )
  RETURNING id, entry_number INTO v_rev_entry_id, v_rev_entry_number;

  FOR v_line IN
    SELECT * FROM public.journal_entry_lines WHERE journal_entry_id = v_orig.id ORDER BY line_no ASC
  LOOP
    INSERT INTO public.journal_entry_lines (
      journal_entry_id,
      line_no,
      account_id,
      cost_center_id,
      description,
      debit,
      credit,
      currency_code,
      exchange_rate
    )
    VALUES (
      v_rev_entry_id,
      v_line.line_no,
      v_line.account_id,
      v_line.cost_center_id,
      COALESCE(v_line.description, 'عكس سطر القيد ' || v_orig.entry_number),
      v_line.credit,
      v_line.debit,
      v_line.currency_code,
      v_line.exchange_rate
    );
  END LOOP;

  UPDATE public.journal_entries
  SET is_reversed = true
  WHERE id = v_orig.id;

  PERFORM set_config('nizam.journal_workflow', '', true);

  INSERT INTO public.journal_reversals (
    original_entry_id, reversal_entry_id, reason, reversed_by
  )
  VALUES (
    v_orig.id, v_rev_entry_id, v_clean_reason, v_actor.actor_id
  );

  INSERT INTO public.journal_entry_history (
    journal_entry_id, from_status, to_status, action, actor_id, actor_name, notes
  )
  VALUES
    (v_orig.id, 'posted', 'posted', 'journal.reverse', v_actor.actor_id, v_actor.actor_name, 'تم عكس القيد بالقيد العكسي رقم ' || v_rev_entry_number || ': ' || v_clean_reason),
    (v_rev_entry_id, NULL, 'posted', 'journal.reverse.created', v_actor.actor_id, v_actor.actor_name, 'قيد عكسي مرحّل آلياً للأصل ' || v_orig.entry_number);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'journal.reverse', 'journal_entries', v_orig.id, 'accounting',
    jsonb_build_object(
      'original_entry_number', v_orig.entry_number,
      'reversal_entry_id', v_rev_entry_id,
      'reversal_entry_number', v_rev_entry_number,
      'reason', v_clean_reason
    )
  );

  RETURN v_rev_entry_id;
END;
$$;

-- 8. Close Fiscal Period RPC (with pending-entry check and audit log)
CREATE OR REPLACE FUNCTION public.close_fiscal_period(
  p_period_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_period RECORD;
  v_unposted_cnt INT;
BEGIN
  SELECT * INTO v_actor FROM public.require_active_actor();

  IF NOT public.has_permission('accounting.periods.manage') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إغلاق الفترات المالية.';
  END IF;

  SELECT * INTO v_period FROM public.fiscal_periods WHERE id = p_period_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'الفترة المالية غير موجودة.';
  END IF;
  IF v_period.status = 'closed' THEN
    RAISE EXCEPTION 'الفترة المالية مغلقة بالفعل.';
  END IF;

  SELECT COUNT(*) INTO v_unposted_cnt
  FROM public.journal_entries
  WHERE fiscal_period_id = p_period_id
    AND status IN ('pending_approval', 'approved');

  IF v_unposted_cnt > 0 THEN
    RAISE EXCEPTION 'يوجد % قيداً بانتظار الاعتماد أو الترحيل ضمن هذه الفترة؛ يجب البت فيها أو ترحيلها قبل الإغلاق.', v_unposted_cnt;
  END IF;

  PERFORM set_config('nizam.period_workflow', 'authorized', true);
  UPDATE public.fiscal_periods
  SET status = 'closed',
      closed_by = v_actor.actor_id,
      closed_at = now(),
      notes = COALESCE(NULLIF(TRIM(p_notes), ''), notes)
  WHERE id = p_period_id;
  PERFORM set_config('nizam.period_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'fiscal_period.close', 'fiscal_periods', p_period_id, 'accounting',
    jsonb_build_object('code', v_period.code, 'name', v_period.name, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), ''))
  );
END;
$$;

-- 9. Update Base Currency RPC (Safe administrative override if posted entries exist)
CREATE OR REPLACE FUNCTION public.update_accounting_currency(
  p_code TEXT,
  p_name_ar TEXT,
  p_symbol TEXT,
  p_decimal_places SMALLINT,
  p_review_note TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_has_posted BOOLEAN;
  v_old RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.require_active_actor();

  IF NOT public.is_admin() OR NOT public.has_permission('accounting.settings.manage') THEN
    RAISE EXCEPTION 'تغيير العملة الأساسية مقتصر على المدير العام المخول فقط.';
  END IF;

  SELECT * INTO v_old FROM public.accounting_settings LIMIT 1 FOR UPDATE;
  SELECT EXISTS (SELECT 1 FROM public.journal_entries WHERE status = 'posted') INTO v_has_posted;

  IF v_has_posted AND length(TRIM(COALESCE(p_review_note, ''))) < 10 THEN
    RAISE EXCEPTION 'توجد قيود مرحلة بالفعل؛ يلزم إدخال مذكرة مراجعة مالية لا تقل عن 10 أحرف لتغيير العملة الأساسية.';
  END IF;

  PERFORM set_config('nizam.currency_override', 'authorized', true);
  UPDATE public.accounting_settings
  SET base_currency_code = UPPER(TRIM(p_code)),
      base_currency_name_ar = TRIM(p_name_ar),
      base_currency_symbol = TRIM(p_symbol),
      decimal_places = p_decimal_places,
      updated_by = v_actor.actor_id
  WHERE id = v_old.id;
  PERFORM set_config('nizam.currency_override', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'accounting.currency.update', 'accounting_settings', v_old.id, 'accounting',
    jsonb_build_object(
      'old_currency', v_old.base_currency_code,
      'new_currency', UPPER(TRIM(p_code)),
      'decimal_places', p_decimal_places,
      'had_posted_entries', v_has_posted,
      'review_note', NULLIF(TRIM(COALESCE(p_review_note, '')), '')
    )
  );
END;
$$;

-- 10. Load Suggested Starter Chart of Accounts Template (Explicit User Action Only — NOT an official chart)
CREATE OR REPLACE FUNCTION public.load_suggested_coa()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_existing_count INT;
  v_inserted INT := 0;
  v_id_assets UUID;
  v_id_curr_assets UUID;
  v_id_liab UUID;
  v_id_curr_liab UUID;
  v_id_equity UUID;
  v_id_rev UUID;
  v_id_exp UUID;
  v_id_ops_exp UUID;
BEGIN
  SELECT * INTO v_actor FROM public.require_active_actor();

  IF NOT public.has_permission('accounting.coa.manage') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تحميل دليل الحسابات المقترح.';
  END IF;

  SELECT COUNT(*) INTO v_existing_count FROM public.chart_of_accounts;
  IF v_existing_count > 0 THEN
    RAISE EXCEPTION 'يوجد حسابات مسجلة بالفعل في الدليل؛ تحميل القالب المقترح متاح عند خلو الدليل فقط.';
  END IF;

  INSERT INTO public.chart_of_accounts (code, name_ar, name_en, account_type, normal_balance, parent_id, is_group, allow_direct_posting, created_by)
  VALUES ('1', 'الأصول', 'Assets', 'asset', 'debit', NULL, true, false, v_actor.actor_id)
  RETURNING id INTO v_id_assets;

  INSERT INTO public.chart_of_accounts (code, name_ar, name_en, account_type, normal_balance, parent_id, is_group, allow_direct_posting, created_by)
  VALUES ('11', 'الأصول المتداولة', 'Current Assets', 'asset', 'debit', v_id_assets, true, false, v_actor.actor_id)
  RETURNING id INTO v_id_curr_assets;

  INSERT INTO public.chart_of_accounts (code, name_ar, name_en, account_type, normal_balance, parent_id, is_group, allow_direct_posting, department_code, created_by)
  VALUES
    ('1101', 'الصندوق الرئيسي', 'Main Cash Box', 'asset', 'debit', v_id_curr_assets, false, true, 'accounting', v_actor.actor_id),
    ('1102', 'الحساب البنكي الجاري', 'Operating Bank Account', 'asset', 'debit', v_id_curr_assets, false, true, 'accounting', v_actor.actor_id),
    ('1103', 'العهد الميدانية تحت التسوية', 'Field Advances', 'asset', 'debit', v_id_curr_assets, false, true, 'missions', v_actor.actor_id),
    ('1104', 'مخزون المستودعات', 'Warehouse Inventory', 'asset', 'debit', v_id_curr_assets, false, true, 'warehouses', v_actor.actor_id);

  INSERT INTO public.chart_of_accounts (code, name_ar, name_en, account_type, normal_balance, parent_id, is_group, allow_direct_posting, created_by)
  VALUES ('2', 'الالتزامات', 'Liabilities', 'liability', 'credit', NULL, true, false, v_actor.actor_id)
  RETURNING id INTO v_id_liab;

  INSERT INTO public.chart_of_accounts (code, name_ar, name_en, account_type, normal_balance, parent_id, is_group, allow_direct_posting, created_by)
  VALUES ('21', 'الالتزامات المتداولة', 'Current Liabilities', 'liability', 'credit', v_id_liab, true, false, v_actor.actor_id)
  RETURNING id INTO v_id_curr_liab;

  INSERT INTO public.chart_of_accounts (code, name_ar, name_en, account_type, normal_balance, parent_id, is_group, allow_direct_posting, department_code, created_by)
  VALUES
    ('2101', 'ذمم الموردين', 'Accounts Payable', 'liability', 'credit', v_id_curr_liab, false, true, 'accounting', v_actor.actor_id),
    ('2102', 'مصروفات مستحقة', 'Accrued Expenses', 'liability', 'credit', v_id_curr_liab, false, true, 'accounting', v_actor.actor_id);

  INSERT INTO public.chart_of_accounts (code, name_ar, name_en, account_type, normal_balance, parent_id, is_group, allow_direct_posting, created_by)
  VALUES ('3', 'حقوق الملكية', 'Equity', 'equity', 'credit', NULL, true, false, v_actor.actor_id)
  RETURNING id INTO v_id_equity;

  INSERT INTO public.chart_of_accounts (code, name_ar, name_en, account_type, normal_balance, parent_id, is_group, allow_direct_posting, created_by)
  VALUES
    ('3101', 'رأس المال', 'Capital', 'equity', 'credit', v_id_equity, false, true, v_actor.actor_id),
    ('3102', 'الأرباح المبقاة', 'Retained Earnings', 'equity', 'credit', v_id_equity, false, true, v_actor.actor_id);

  INSERT INTO public.chart_of_accounts (code, name_ar, name_en, account_type, normal_balance, parent_id, is_group, allow_direct_posting, created_by)
  VALUES ('4', 'الإيرادات', 'Revenues', 'revenue', 'credit', NULL, true, false, v_actor.actor_id)
  RETURNING id INTO v_id_rev;

  INSERT INTO public.chart_of_accounts (code, name_ar, name_en, account_type, normal_balance, parent_id, is_group, allow_direct_posting, department_code, created_by)
  VALUES
    ('4101', 'إيرادات التشغيل والخدمات', 'Operating Revenues', 'revenue', 'credit', v_id_rev, false, true, 'general_admin', v_actor.actor_id),
    ('4102', 'إيرادات متنوعة', 'Other Revenues', 'revenue', 'credit', v_id_rev, false, true, 'accounting', v_actor.actor_id);

  INSERT INTO public.chart_of_accounts (code, name_ar, name_en, account_type, normal_balance, parent_id, is_group, allow_direct_posting, created_by)
  VALUES ('5', 'المصروفات', 'Expenses', 'expense', 'debit', NULL, true, false, v_actor.actor_id)
  RETURNING id INTO v_id_exp;

  INSERT INTO public.chart_of_accounts (code, name_ar, name_en, account_type, normal_balance, parent_id, is_group, allow_direct_posting, created_by)
  VALUES ('51', 'مصروفات الأقسام التشغيلية', 'Department Operating Expenses', 'expense', 'debit', v_id_exp, true, false, v_actor.actor_id)
  RETURNING id INTO v_id_ops_exp;

  INSERT INTO public.chart_of_accounts (code, name_ar, name_en, account_type, normal_balance, parent_id, is_group, allow_direct_posting, department_code, created_by)
  VALUES
    ('5101', 'مصروفات التموين والإعاشة', 'Catering Expenses', 'expense', 'debit', v_id_ops_exp, false, true, 'catering', v_actor.actor_id),
    ('5102', 'مصروفات الخضار الطازجة', 'Vegetables Supply Expenses', 'expense', 'debit', v_id_ops_exp, false, true, 'vegetables', v_actor.actor_id),
    ('5103', 'مصروفات المحروقات والوقود', 'Fuel Expenses', 'expense', 'debit', v_id_ops_exp, false, true, 'fuel', v_actor.actor_id),
    ('5104', 'مصروفات الإسكان والمرافق', 'Housing & Utilities Expenses', 'expense', 'debit', v_id_ops_exp, false, true, 'housing', v_actor.actor_id),
    ('5105', 'مصروفات المهمات الميدانية', 'Missions Expenses', 'expense', 'debit', v_id_ops_exp, false, true, 'missions', v_actor.actor_id),
    ('5106', 'مصروفات عمومية وإدارية', 'General & Admin Expenses', 'expense', 'debit', v_id_ops_exp, false, true, 'general_admin', v_actor.actor_id);

  SELECT COUNT(*) INTO v_inserted FROM public.chart_of_accounts;

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'coa.template_load', 'chart_of_accounts', 'accounting',
    jsonb_build_object('accounts_created', v_inserted, 'note', 'تم تحميل قالب دليل الحسابات المقترح القابل للتعديل')
  );

  RETURN v_inserted;
END;
$$;

-- 11. Reporting RPC: Account Balances strictly from POSTED entries (with filters)
CREATE OR REPLACE FUNCTION public.get_posted_account_balances(
  p_from_date DATE DEFAULT NULL,
  p_to_date DATE DEFAULT NULL,
  p_fiscal_period_id UUID DEFAULT NULL,
  p_cost_center_id UUID DEFAULT NULL
)
RETURNS TABLE (
  account_id UUID,
  total_debit NUMERIC(18, 4),
  total_credit NUMERIC(18, 4)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT (
    public.has_permission('accounting.reports.view')
    OR public.has_permission('accounting.coa.view')
    OR public.has_permission('department.accounting.view')
    OR public.is_admin()
  ) THEN
    RAISE EXCEPTION 'غير مصرح لك بعرض أرصدة وتقارير الحسابات.';
  END IF;

  RETURN QUERY
  SELECT
    jel.account_id,
    COALESCE(SUM(jel.debit), 0)::NUMERIC(18, 4) AS total_debit,
    COALESCE(SUM(jel.credit), 0)::NUMERIC(18, 4) AS total_credit
  FROM public.journal_entry_lines jel
  JOIN public.journal_entries je ON je.id = jel.journal_entry_id
  WHERE je.status = 'posted'
    AND (p_from_date IS NULL OR je.entry_date >= p_from_date)
    AND (p_to_date IS NULL OR je.entry_date <= p_to_date)
    AND (p_fiscal_period_id IS NULL OR je.fiscal_period_id = p_fiscal_period_id)
    AND (p_cost_center_id IS NULL OR jel.cost_center_id = p_cost_center_id)
  GROUP BY jel.account_id;
END;
$$;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) & LEAST-PRIVILEGE GRANTS
-- ============================================================================

ALTER TABLE public.accounting_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiscal_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cost_centers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chart_of_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entry_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_reversals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entry_history ENABLE ROW LEVEL SECURITY;

-- Accounting Settings
DROP POLICY IF EXISTS "Accounting users read settings" ON public.accounting_settings;
CREATE POLICY "Accounting users read settings"
  ON public.accounting_settings FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.has_permission('department.accounting.view')
    OR public.has_permission('accounting.coa.view')
    OR public.has_permission('accounting.reports.view')
  );

DROP POLICY IF EXISTS "Admins manage accounting settings" ON public.accounting_settings;
CREATE POLICY "Admins manage accounting settings"
  ON public.accounting_settings FOR UPDATE
  TO authenticated
  USING (public.is_admin() AND public.has_permission('accounting.settings.manage'))
  WITH CHECK (public.is_admin() AND public.has_permission('accounting.settings.manage'));

-- Fiscal Periods
DROP POLICY IF EXISTS "Accounting users read fiscal periods" ON public.fiscal_periods;
CREATE POLICY "Accounting users read fiscal periods"
  ON public.fiscal_periods FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.has_permission('department.accounting.view')
    OR public.has_permission('accounting.coa.view')
    OR public.has_permission('accounting.reports.view')
  );

DROP POLICY IF EXISTS "Period managers insert fiscal periods" ON public.fiscal_periods;
CREATE POLICY "Period managers insert fiscal periods"
  ON public.fiscal_periods FOR INSERT
  TO authenticated
  WITH CHECK (public.has_permission('accounting.periods.manage'));

DROP POLICY IF EXISTS "Period managers update fiscal periods" ON public.fiscal_periods;
CREATE POLICY "Period managers update fiscal periods"
  ON public.fiscal_periods FOR UPDATE
  TO authenticated
  USING (public.has_permission('accounting.periods.manage'))
  WITH CHECK (public.has_permission('accounting.periods.manage'));

DROP POLICY IF EXISTS "Period managers delete fiscal periods" ON public.fiscal_periods;
CREATE POLICY "Period managers delete fiscal periods"
  ON public.fiscal_periods FOR DELETE
  TO authenticated
  USING (public.has_permission('accounting.periods.manage'));

-- Cost Centers
DROP POLICY IF EXISTS "Accounting users read cost centers" ON public.cost_centers;
CREATE POLICY "Accounting users read cost centers"
  ON public.cost_centers FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.has_permission('department.accounting.view')
    OR public.has_permission('accounting.coa.view')
    OR public.has_permission('accounting.reports.view')
  );

DROP POLICY IF EXISTS "Cost center managers manage cost centers" ON public.cost_centers;
CREATE POLICY "Cost center managers manage cost centers"
  ON public.cost_centers FOR ALL
  TO authenticated
  USING (public.has_permission('accounting.cost_centers.manage'))
  WITH CHECK (public.has_permission('accounting.cost_centers.manage'));

-- Chart of Accounts
DROP POLICY IF EXISTS "Accounting users read chart of accounts" ON public.chart_of_accounts;
CREATE POLICY "Accounting users read chart of accounts"
  ON public.chart_of_accounts FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.has_permission('accounting.coa.view')
    OR public.has_permission('department.accounting.view')
    OR public.has_permission('accounting.reports.view')
  );

DROP POLICY IF EXISTS "COA managers manage chart of accounts" ON public.chart_of_accounts;
CREATE POLICY "COA managers manage chart of accounts"
  ON public.chart_of_accounts FOR ALL
  TO authenticated
  USING (public.has_permission('accounting.coa.manage'))
  WITH CHECK (public.has_permission('accounting.coa.manage'));

-- Journal Entries (Strict read access for accounting; writes controlled by draft/creator + triggers/RPCs)
DROP POLICY IF EXISTS "Accounting users read journal entries" ON public.journal_entries;
CREATE POLICY "Accounting users read journal entries"
  ON public.journal_entries FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.has_permission('department.accounting.view')
    OR public.has_permission('accounting.reports.view')
    OR public.has_permission('accounting.journal.create')
  );

DROP POLICY IF EXISTS "Creators insert draft journal entries" ON public.journal_entries;
CREATE POLICY "Creators insert draft journal entries"
  ON public.journal_entries FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_permission('accounting.journal.create')
    AND created_by = auth.uid()
    AND status = 'draft'
  );

DROP POLICY IF EXISTS "Creators update own draft journal entries" ON public.journal_entries;
CREATE POLICY "Creators update own draft journal entries"
  ON public.journal_entries FOR UPDATE
  TO authenticated
  USING (
    status IN ('draft', 'rejected')
    AND (created_by = auth.uid() OR public.is_admin())
    AND public.has_permission('accounting.journal.create')
  )
  WITH CHECK (
    status IN ('draft', 'rejected')
    AND (created_by = auth.uid() OR public.is_admin())
    AND public.has_permission('accounting.journal.create')
  );

DROP POLICY IF EXISTS "Creators delete own draft journal entries" ON public.journal_entries;
CREATE POLICY "Creators delete own draft journal entries"
  ON public.journal_entries FOR DELETE
  TO authenticated
  USING (
    status = 'draft'
    AND (created_by = auth.uid() OR public.is_admin())
    AND public.has_permission('accounting.journal.create')
  );

-- Journal Entry Lines
DROP POLICY IF EXISTS "Accounting users read journal lines" ON public.journal_entry_lines;
CREATE POLICY "Accounting users read journal lines"
  ON public.journal_entry_lines FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.has_permission('department.accounting.view')
    OR public.has_permission('accounting.reports.view')
    OR public.has_permission('accounting.journal.create')
  );

DROP POLICY IF EXISTS "Creators manage draft journal lines" ON public.journal_entry_lines;
CREATE POLICY "Creators manage draft journal lines"
  ON public.journal_entry_lines FOR ALL
  TO authenticated
  USING (
    public.has_permission('accounting.journal.create')
    AND EXISTS (
      SELECT 1 FROM public.journal_entries je
      WHERE je.id = journal_entry_id
        AND je.status IN ('draft', 'rejected')
        AND (je.created_by = auth.uid() OR public.is_admin())
    )
  )
  WITH CHECK (
    public.has_permission('accounting.journal.create')
    AND EXISTS (
      SELECT 1 FROM public.journal_entries je
      WHERE je.id = journal_entry_id
        AND je.status IN ('draft', 'rejected')
        AND (je.created_by = auth.uid() OR public.is_admin())
    )
  );

-- Journal Reversals & History (Read-only for accounting users; inserted solely via SECURITY DEFINER RPCs)
DROP POLICY IF EXISTS "Accounting users read journal reversals" ON public.journal_reversals;
CREATE POLICY "Accounting users read journal reversals"
  ON public.journal_reversals FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.has_permission('department.accounting.view')
    OR public.has_permission('accounting.reports.view')
  );

DROP POLICY IF EXISTS "Accounting users read journal history" ON public.journal_entry_history;
CREATE POLICY "Accounting users read journal history"
  ON public.journal_entry_history FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.has_permission('department.accounting.view')
    OR public.has_permission('accounting.reports.view')
    OR public.has_permission('accounting.journal.create')
  );

-- Explicit Least-Privilege Grants
REVOKE ALL ON TABLE
  public.accounting_settings,
  public.fiscal_periods,
  public.cost_centers,
  public.chart_of_accounts,
  public.journal_entries,
  public.journal_entry_lines,
  public.journal_reversals,
  public.journal_entry_history
FROM PUBLIC, anon;

REVOKE ALL ON SEQUENCE public.journal_entry_number_seq FROM PUBLIC, anon;
GRANT USAGE, SELECT ON SEQUENCE public.journal_entry_number_seq TO authenticated, service_role;

GRANT SELECT, UPDATE ON TABLE public.accounting_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.fiscal_periods,
  public.cost_centers,
  public.chart_of_accounts,
  public.journal_entries,
  public.journal_entry_lines
TO authenticated;

GRANT SELECT ON TABLE
  public.journal_reversals,
  public.journal_entry_history
TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.accounting_settings,
  public.fiscal_periods,
  public.cost_centers,
  public.chart_of_accounts,
  public.journal_entries,
  public.journal_entry_lines
TO service_role;

GRANT SELECT, INSERT ON TABLE
  public.journal_reversals,
  public.journal_entry_history
TO service_role;

REVOKE ALL ON FUNCTION public.require_active_actor() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_draft_journal_entry(DATE, TEXT, TEXT, UUID, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_journal_entry(UUID, DATE, TEXT, TEXT, UUID, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_journal_entry(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_journal_entry(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_journal_entry(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_journal_entry(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reverse_journal_entry(UUID, DATE, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.close_fiscal_period(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_accounting_currency(TEXT, TEXT, TEXT, SMALLINT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.load_suggested_coa() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_posted_account_balances(DATE, DATE, UUID, UUID) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_draft_journal_entry(DATE, TEXT, TEXT, UUID, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_journal_entry(UUID, DATE, TEXT, TEXT, UUID, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_journal_entry(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_journal_entry(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_journal_entry(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_journal_entry(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reverse_journal_entry(UUID, DATE, UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.close_fiscal_period(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_accounting_currency(TEXT, TEXT, TEXT, SMALLINT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.load_suggested_coa() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_posted_account_balances(DATE, DATE, UUID, UUID) TO authenticated, service_role;

COMMIT;
