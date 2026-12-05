-- ============================================================================
-- Nizam ERP - Migration 0018: Phase 2.8 General Administration (الإدارة العامة)
-- Scope:
--   1. Registers 14 general_admin.* permissions mapped strictly to the 3 roles
--   2. Adds 11 General Administration tables:
--      - camp_admin_settings (singleton operational/SLA config)
--      - org_units (camp departments sub-units/sections/committees)
--      - user_org_assignments (single active primary + multi-unit history)
--      - admin_delegations (scoped, time-bound, non-escalating, never-delegable block)
--      - admin_directives, admin_directive_targets, admin_directive_acknowledgments
--      - admin_correspondence, admin_correspondence_actions (append-only)
--      - admin_tasks, admin_task_updates (append-only)
--   3. Extends public.has_permission(TEXT) cleanly with time-bound delegations
--      (preserving profiles.is_active + user_permissions explicit deny precedence)
--   4. Hardens storage.objects ('erp-documents') for departments/general_admin/*
--   5. Adds get_admin_executive_overview, get_unified_pending_approvals,
--      rpt_department_performance, rpt_directive_compliance, search_audit_logs,
--      and mark_all_notifications_read (zero Phase 2.6/2.7 references)
-- Prerequisite: Runs strictly after 0001..0017 (zero edits to 0001..0017).
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. Register 14 Phase 2.8 Permissions & Map Strictly to Existing 3 Roles
-- ============================================================================
INSERT INTO public.permissions (code, module, name_ar, description_ar)
VALUES
  ('general_admin.dashboard.view',     'general_admin', 'عرض لوحة القيادة التنفيذية',          'الاطلاع على مؤشرات الإدارة العامة وطابور الاعتمادات الموحد.'),
  ('general_admin.org.view',           'general_admin', 'عرض الهيكل التنظيمي والتعيينات',       'الاطلاع على الوحدات الإدارية وتعيينات الموظفين وإعدادات المعسكر.'),
  ('general_admin.org.manage',         'general_admin', 'إدارة الهيكل التنظيمي والتعيينات',     'إنشاء وتعديل الوحدات والأقسام الفرعية وتعيينات الموظفين وإعدادات المعسكر.'),
  ('general_admin.permissions.manage', 'general_admin', 'إدارة الاستثناءات الفردية للصلاحيات', 'منح أو سحب استثناءات صلاحيات فردية للمستخدمين فوق الدور الوظيفي.'),
  ('general_admin.delegations.view',   'general_admin', 'عرض سجل الإنابات والتكليفات',          'الاطلاع على تفويضات الصلاحيات المؤقتة ونطاقاتها وتواريخ انتهائها.'),
  ('general_admin.delegations.manage', 'general_admin', 'إدارة الإنابات والتكليفات المؤقتة',    'إنشاء وإلغاء تفويضات الصلاحيات المؤقتة المربوطة بالنطاق والمدة.'),
  ('general_admin.directives.view',    'general_admin', 'عرض القرارات والتعاميم الإدارية',      'الاطلاع على القرارات والتوجيهات والتعاميم الموجهة وتسجيل الإقرار بالاطلاع.'),
  ('general_admin.directives.create',  'general_admin', 'إنشاء وإرسال القرارات والتعاميم',      'إعداد مسودات القرارات والتوجيهات والتعاميم وتحديد المستهدفين وإرسالها للاعتماد.'),
  ('general_admin.directives.approve', 'general_admin', 'اعتماد ونشر القرارات والتعاميم',       'مراجعة واعتماد ونشر وأرشفة القرارات الإدارية مع الالتزام بفصل المهام.'),
  ('general_admin.correspondence.view','general_admin', 'عرض المراسلات والمعاملات الإدارية',   'الاطلاع على المعاملات الصادرة والواردة والداخلية حسب الصلاحية والسرية.'),
  ('general_admin.correspondence.manage','general_admin','إدارة وإحالة المراسلات والمعاملات',  'إنشاء المعاملات الإدارية وإحالتها والرد عليها وإغلاقها.'),
  ('general_admin.tasks.view',         'general_admin', 'عرض المهام والتكليفات الإدارية',      'متابعة المهام والتكليفات المسندة وتحديثات التقدم.'),
  ('general_admin.tasks.manage',       'general_admin', 'إسناد ومراجعة المهام الإدارية',       'إنشاء المهام وإسنادها ومراجعة الإنجاز واعتماد الإغلاق.'),
  ('general_admin.reports.view',       'general_admin', 'عرض تقارير الأداء والالتزام الإداري', 'الاطلاع على تقارير كفاءة الأقسام والالتزام بالقرارات والمهام والمعاملات.')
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
  (r.code = 'admin' AND (p.code LIKE 'general_admin.%' OR p.code = 'department.general_admin.view'))
  OR (r.code = 'accountant' AND p.code IN (
    'department.general_admin.view',
    'general_admin.dashboard.view',
    'general_admin.org.view',
    'general_admin.delegations.view',
    'general_admin.directives.view',
    'general_admin.correspondence.view',
    'general_admin.tasks.view',
    'general_admin.reports.view'
  ))
  OR (r.code = 'warehouse_manager' AND p.code IN (
    'department.general_admin.view',
    'general_admin.dashboard.view',
    'general_admin.org.view',
    'general_admin.directives.view',
    'general_admin.correspondence.view',
    'general_admin.tasks.view'
  ))
)
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- ============================================================================
-- 2. Document Sequences
-- ============================================================================
CREATE SEQUENCE IF NOT EXISTS public.admin_delegation_number_seq START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.admin_directive_number_seq START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.admin_correspondence_number_seq START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.admin_task_number_seq START 1 INCREMENT 1;

-- ============================================================================
-- 3. Phase 2.8 Tables (11 Tables)
-- ============================================================================

-- 3.1 Camp Administrative Settings (Singleton)
CREATE TABLE IF NOT EXISTS public.camp_admin_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton_key BOOLEAN UNIQUE NOT NULL DEFAULT true CHECK (singleton_key = true),
  camp_name_ar TEXT NOT NULL,
  camp_code TEXT NOT NULL,
  commander_title_ar TEXT NOT NULL,
  approval_sla_hours INT NOT NULL DEFAULT 48 CHECK (approval_sla_hours BETWEEN 1 AND 720),
  task_overdue_alert_days INT NOT NULL DEFAULT 3 CHECK (task_overdue_alert_days BETWEEN 0 AND 90),
  require_directive_ack_default BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.camp_admin_settings (
  singleton_key,
  camp_name_ar,
  camp_code,
  commander_title_ar,
  approval_sla_hours,
  task_overdue_alert_days,
  require_directive_ack_default
)
VALUES (
  true,
  'مركز التدريب العسكري المتكامل',
  'CAMP-01',
  'قائد المعسكر / المدير العام',
  48,
  3,
  true
)
ON CONFLICT (singleton_key) DO NOTHING;

-- 3.2 Organizational Sub-Units / Sections / Committees
CREATE TABLE IF NOT EXISTS public.org_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name_ar TEXT NOT NULL,
  department_id UUID NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  parent_id UUID REFERENCES public.org_units(id) ON DELETE RESTRICT,
  unit_type TEXT NOT NULL DEFAULT 'section'
    CHECK (unit_type IN ('department_head', 'section', 'unit', 'committee')),
  head_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  description_ar TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (parent_id IS NULL OR parent_id <> id)
);

-- 3.3 User Organizational Assignments (Primary + Secondary + Full History; no DELETE)
CREATE TABLE IF NOT EXISTS public.user_org_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  department_id UUID NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  org_unit_id UUID REFERENCES public.org_units(id) ON DELETE RESTRICT,
  assignment_role TEXT NOT NULL DEFAULT 'member'
    CHECK (assignment_role IN ('manager', 'deputy', 'member', 'coordinator')),
  title_ar TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  starts_at DATE NOT NULL DEFAULT CURRENT_DATE,
  ends_at DATE,
  notes TEXT,
  assigned_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at >= starts_at),
  CHECK (NOT (is_primary = true AND is_active = false))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_org_assignments_primary_active
  ON public.user_org_assignments (profile_id)
  WHERE is_primary = true AND is_active = true;

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_org_assignments_active_unit_role
  ON public.user_org_assignments (
    profile_id,
    department_id,
    COALESCE(org_unit_id, '00000000-0000-0000-0000-000000000000'::uuid),
    assignment_role
  )
  WHERE is_active = true;

-- 3.4 Administrative Delegations (Scoped, Time-bound, Non-Escalating)
CREATE TABLE IF NOT EXISTS public.admin_delegations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delegation_number TEXT UNIQUE NOT NULL,
  delegator_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  delegate_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  permission_id UUID NOT NULL REFERENCES public.permissions(id) ON DELETE RESTRICT,
  permission_code TEXT NOT NULL,
  department_code TEXT REFERENCES public.departments(code) ON DELETE RESTRICT,
  org_unit_id UUID REFERENCES public.org_units(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'expired')),
  revoked_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at TIMESTAMPTZ,
  revoke_reason TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (delegator_id <> delegate_id),
  CHECK (ends_at > starts_at),
  CHECK (
    permission_code NOT IN (
      'users.manage',
      'settings.manage',
      'general_admin.permissions.manage',
      'general_admin.delegations.manage',
      'general_admin.org.manage'
    )
  )
);

-- 3.5 Administrative Directives / Decisions / Circulars
CREATE TABLE IF NOT EXISTS public.admin_directives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  directive_number TEXT UNIQUE NOT NULL,
  directive_date DATE NOT NULL,
  directive_type TEXT NOT NULL CHECK (directive_type IN ('decision', 'directive', 'circular')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'urgent', 'critical')),
  title TEXT NOT NULL,
  summary TEXT,
  body TEXT NOT NULL,
  issuing_department_code TEXT NOT NULL DEFAULT 'general_admin'
    REFERENCES public.departments(code) ON DELETE RESTRICT,
  requires_acknowledgment BOOLEAN NOT NULL DEFAULT true,
  effective_from DATE NOT NULL,
  effective_to DATE,
  attachment_path TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'published', 'rejected', 'archived')),
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_name TEXT NOT NULL,
  submitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ,
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  published_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  rejected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT,
  archived_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

-- 3.6 Directive Targets
CREATE TABLE IF NOT EXISTS public.admin_directive_targets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  directive_id UUID NOT NULL REFERENCES public.admin_directives(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('all', 'department', 'org_unit', 'role', 'user')),
  department_code TEXT REFERENCES public.departments(code) ON DELETE RESTRICT,
  org_unit_id UUID REFERENCES public.org_units(id) ON DELETE RESTRICT,
  role_code TEXT CHECK (role_code IS NULL OR role_code IN ('admin', 'accountant', 'warehouse_manager')),
  user_id UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (target_type = 'all' AND department_code IS NULL AND org_unit_id IS NULL AND role_code IS NULL AND user_id IS NULL)
    OR (target_type = 'department' AND department_code IS NOT NULL AND org_unit_id IS NULL AND role_code IS NULL AND user_id IS NULL)
    OR (target_type = 'org_unit' AND department_code IS NULL AND org_unit_id IS NOT NULL AND role_code IS NULL AND user_id IS NULL)
    OR (target_type = 'role' AND department_code IS NULL AND org_unit_id IS NULL AND role_code IS NOT NULL AND user_id IS NULL)
    OR (target_type = 'user' AND department_code IS NULL AND org_unit_id IS NULL AND role_code IS NULL AND user_id IS NOT NULL)
  )
);

-- 3.7 Directive Acknowledgments (Protected against tampering/deletion)
CREATE TABLE IF NOT EXISTS public.admin_directive_acknowledgments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  directive_id UUID NOT NULL REFERENCES public.admin_directives(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  read_at TIMESTAMPTZ,
  acknowledged_at TIMESTAMPTZ,
  ack_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (directive_id, user_id)
);

-- 3.8 Administrative Correspondence
CREATE TABLE IF NOT EXISTS public.admin_correspondence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  correspondence_number TEXT UNIQUE NOT NULL,
  correspondence_date DATE NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('internal', 'incoming', 'outgoing')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'urgent', 'confidential')),
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  external_party TEXT,
  reference_no TEXT,
  origin_department_code TEXT REFERENCES public.departments(code) ON DELETE RESTRICT,
  current_department_code TEXT REFERENCES public.departments(code) ON DELETE RESTRICT,
  current_assignee_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  due_date DATE,
  attachment_path TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_review', 'replied', 'closed', 'archived')),
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_name TEXT NOT NULL,
  closed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3.9 Correspondence Action Trail (100% Append-Only)
CREATE TABLE IF NOT EXISTS public.admin_correspondence_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  correspondence_id UUID NOT NULL REFERENCES public.admin_correspondence(id) ON DELETE CASCADE,
  action_no INT NOT NULL CHECK (action_no >= 1),
  action_type TEXT NOT NULL CHECK (action_type IN ('create', 'refer', 'reply', 'note', 'close', 'reopen')),
  from_department_code TEXT REFERENCES public.departments(code) ON DELETE RESTRICT,
  to_department_code TEXT REFERENCES public.departments(code) ON DELETE RESTRICT,
  from_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  to_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  comment TEXT NOT NULL,
  attachment_path TEXT,
  actor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  actor_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (correspondence_id, action_no)
);

-- 3.10 Administrative Tasks
CREATE TABLE IF NOT EXISTS public.admin_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_number TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  source_directive_id UUID REFERENCES public.admin_directives(id) ON DELETE SET NULL,
  source_correspondence_id UUID REFERENCES public.admin_correspondence(id) ON DELETE SET NULL,
  department_code TEXT REFERENCES public.departments(code) ON DELETE RESTRICT,
  org_unit_id UUID REFERENCES public.org_units(id) ON DELETE RESTRICT,
  assigned_to_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  assigned_by_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  due_date DATE NOT NULL,
  progress_percent INT NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
  status TEXT NOT NULL DEFAULT 'assigned'
    CHECK (status IN ('assigned', 'in_progress', 'submitted_review', 'completed', 'cancelled')),
  completion_notes TEXT,
  completed_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3.11 Administrative Task Updates (100% Append-Only)
CREATE TABLE IF NOT EXISTS public.admin_task_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.admin_tasks(id) ON DELETE CASCADE,
  update_no INT NOT NULL CHECK (update_no >= 1),
  update_type TEXT NOT NULL CHECK (update_type IN ('progress', 'comment', 'status_change', 'review')),
  progress_percent INT NOT NULL CHECK (progress_percent BETWEEN 0 AND 100),
  from_status TEXT,
  to_status TEXT,
  notes TEXT NOT NULL,
  attachment_path TEXT,
  actor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  actor_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (task_id, update_no)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_org_units_dept ON public.org_units(department_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_org_units_parent ON public.org_units(parent_id);
CREATE INDEX IF NOT EXISTS idx_user_org_assignments_profile ON public.user_org_assignments(profile_id, is_active);
CREATE INDEX IF NOT EXISTS idx_user_org_assignments_dept ON public.user_org_assignments(department_id, is_active);
CREATE INDEX IF NOT EXISTS idx_admin_delegations_delegate ON public.admin_delegations(delegate_id, status, ends_at);
CREATE INDEX IF NOT EXISTS idx_admin_delegations_delegator ON public.admin_delegations(delegator_id, status);
CREATE INDEX IF NOT EXISTS idx_admin_directives_status_date ON public.admin_directives(status, directive_date DESC);
CREATE INDEX IF NOT EXISTS idx_admin_directive_targets_dir ON public.admin_directive_targets(directive_id, target_type);
CREATE INDEX IF NOT EXISTS idx_admin_directive_acks_user ON public.admin_directive_acknowledgments(user_id, directive_id);
CREATE INDEX IF NOT EXISTS idx_admin_corr_status_date ON public.admin_correspondence(status, correspondence_date DESC);
CREATE INDEX IF NOT EXISTS idx_admin_corr_assignee ON public.admin_correspondence(current_assignee_id, status);
CREATE INDEX IF NOT EXISTS idx_admin_corr_actions_corr ON public.admin_correspondence_actions(correspondence_id, action_no);
CREATE INDEX IF NOT EXISTS idx_admin_tasks_assignee_status ON public.admin_tasks(assigned_to_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_admin_tasks_dept_status ON public.admin_tasks(department_code, status, due_date);
CREATE INDEX IF NOT EXISTS idx_admin_task_updates_task ON public.admin_task_updates(task_id, update_no);

-- ============================================================================
-- 4. Permission Engine Integration (Single Unified has_permission + Scoping)
-- ============================================================================
CREATE OR REPLACE FUNCTION public._user_has_direct_permission(p_user_id UUID, perm_code TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_user_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.profiles WHERE id = p_user_id AND is_active = true
    ) THEN false
    ELSE COALESCE(
      (
        SELECT up.granted
        FROM public.user_permissions up
        JOIN public.permissions p ON p.id = up.permission_id
        WHERE up.user_id = p_user_id AND p.code = perm_code
        LIMIT 1
      ),
      EXISTS (
        SELECT 1
        FROM public.profiles prof
        JOIN public.role_permissions rp ON rp.role_id = prof.role_id
        JOIN public.permissions p ON p.id = rp.permission_id
        WHERE prof.id = p_user_id
          AND prof.is_active = true
          AND p.code = perm_code
      )
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.has_permission(perm_code TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active = true
    ) THEN false
    -- Step 1: Explicit per-user override ALWAYS takes strict precedence
    -- (granted = false blocks even role_permissions AND active admin_delegations)
    WHEN EXISTS (
      SELECT 1
      FROM public.user_permissions up
      JOIN public.permissions p ON p.id = up.permission_id
      WHERE up.user_id = auth.uid() AND p.code = perm_code
    ) THEN (
      SELECT up.granted
      FROM public.user_permissions up
      JOIN public.permissions p ON p.id = up.permission_id
      WHERE up.user_id = auth.uid() AND p.code = perm_code
      LIMIT 1
    )
    -- Step 2: Standard Role Permissions
    WHEN EXISTS (
      SELECT 1
      FROM public.profiles prof
      JOIN public.role_permissions rp ON rp.role_id = prof.role_id
      JOIN public.permissions p ON p.id = rp.permission_id
      WHERE prof.id = auth.uid()
        AND prof.is_active = true
        AND p.code = perm_code
    ) THEN true
    -- Step 3: Never allow delegation of sensitive governance/system permissions
    WHEN perm_code IN (
      'users.manage',
      'settings.manage',
      'general_admin.permissions.manage',
      'general_admin.delegations.manage',
      'general_admin.org.manage'
    ) THEN false
    -- Step 4: Active, time-valid, non-self delegation from an active direct holder
    ELSE EXISTS (
      SELECT 1
      FROM public.admin_delegations d
      JOIN public.profiles delegator ON delegator.id = d.delegator_id AND delegator.is_active = true
      WHERE d.delegate_id = auth.uid()
        AND d.delegator_id <> auth.uid()
        AND d.permission_code = perm_code
        AND d.status = 'active'
        AND now() >= d.starts_at
        AND now() <= d.ends_at
        AND public._user_has_direct_permission(d.delegator_id, perm_code)
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.has_scoped_delegation(
  perm_code TEXT,
  p_department_code TEXT DEFAULT NULL,
  p_org_unit_id UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active = true
    ) THEN false
    -- Explicit deny blocks everything
    WHEN EXISTS (
      SELECT 1
      FROM public.user_permissions up
      JOIN public.permissions p ON p.id = up.permission_id
      WHERE up.user_id = auth.uid() AND p.code = perm_code AND up.granted = false
    ) THEN false
    -- Direct permission (override=true or role) applies globally
    WHEN public._user_has_direct_permission(auth.uid(), perm_code) THEN true
    -- Never delegable
    WHEN perm_code IN (
      'users.manage',
      'settings.manage',
      'general_admin.permissions.manage',
      'general_admin.delegations.manage',
      'general_admin.org.manage'
    ) THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.admin_delegations d
      JOIN public.profiles delegator ON delegator.id = d.delegator_id AND delegator.is_active = true
      WHERE d.delegate_id = auth.uid()
        AND d.delegator_id <> auth.uid()
        AND d.permission_code = perm_code
        AND d.status = 'active'
        AND now() >= d.starts_at
        AND now() <= d.ends_at
        AND public._user_has_direct_permission(d.delegator_id, perm_code)
        AND (d.department_code IS NULL OR p_department_code IS NULL OR d.department_code = p_department_code)
        AND (d.org_unit_id IS NULL OR p_org_unit_id IS NULL OR d.org_unit_id = p_org_unit_id)
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_effective_permissions()
RETURNS TABLE (
  permission_code TEXT,
  grant_source TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.code AS permission_code,
    CASE
      WHEN EXISTS (
        SELECT 1 FROM public.user_permissions up
        WHERE up.user_id = auth.uid() AND up.permission_id = p.id AND up.granted = true
      ) THEN 'user_override'
      WHEN public._user_has_direct_permission(auth.uid(), p.code) THEN 'role'
      ELSE 'delegation'
    END AS grant_source
  FROM public.permissions p
  WHERE public.has_permission(p.code)
  ORDER BY p.code ASC;
$$;

-- ============================================================================
-- 5. Validation & Immutability Triggers
-- ============================================================================

-- 5.1 Org Units validation & cycle guard
CREATE OR REPLACE FUNCTION public.validate_org_unit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_parent_dept UUID;
  v_cursor UUID;
  v_depth INT := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.departments WHERE id = NEW.department_id AND is_active = true) THEN
    RAISE EXCEPTION 'القسم الإداري المرتبط بالوحدة غير موجود أو موقوف.';
  END IF;

  IF NEW.head_profile_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = NEW.head_profile_id AND is_active = true
  ) THEN
    RAISE EXCEPTION 'رئيس الوحدة المختار غير نشط أو غير موجود.';
  END IF;

  IF NEW.parent_id IS NOT NULL THEN
    SELECT department_id INTO v_parent_dept FROM public.org_units WHERE id = NEW.parent_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'الوحدة الأب المحددة غير موجودة.';
    END IF;
    IF v_parent_dept <> NEW.department_id THEN
      RAISE EXCEPTION 'يجب أن تنتمي الوحدة الفرعية إلى نفس القسم الإداري للوحدة الأب.';
    END IF;

    IF TG_OP = 'UPDATE' THEN
      v_cursor := NEW.parent_id;
      WHILE v_cursor IS NOT NULL AND v_depth < 25 LOOP
        IF v_cursor = NEW.id THEN
          RAISE EXCEPTION 'تم رصد حلقة تكرارية في التسلسل الهرمي للوحدات الإدارية.';
        END IF;
        SELECT parent_id INTO v_cursor FROM public.org_units WHERE id = v_cursor;
        v_depth := v_depth + 1;
      END LOOP;
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_org_unit ON public.org_units;
CREATE TRIGGER trg_validate_org_unit
  BEFORE INSERT OR UPDATE ON public.org_units
  FOR EACH ROW EXECUTE FUNCTION public.validate_org_unit();

-- 5.2 User Org Assignments validation + history protection (no DELETE)
CREATE OR REPLACE FUNCTION public.protect_user_org_assignment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_unit_dept UUID;
  v_unit_active BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'لا يمكن حذف سجلات التعيينات التنظيمية؛ يتم إنهاؤها عبر التعديل لحفظ السجل التاريخي.';
  END IF;

  IF auth.uid() IS NOT NULL AND COALESCE(current_setting('nizam.allow_org_assignment_rpc', true), '') <> 'true' THEN
    RAISE EXCEPTION 'يتم إدارة التعيينات التنظيمية حصراً عبر الإجراءات المعتمدة في النظام.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.departments WHERE id = NEW.department_id AND is_active = true) THEN
    RAISE EXCEPTION 'القسم المحدد في التعيين غير موجود أو موقوف.';
  END IF;

  IF NEW.is_active THEN
    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.profile_id AND is_active = true) THEN
      RAISE EXCEPTION 'لا يمكن تفعيل تعيين تنظيمي لمستخدم موقوف أو غير موجود.';
    END IF;
  END IF;

  IF NEW.org_unit_id IS NOT NULL THEN
    SELECT department_id, is_active INTO v_unit_dept, v_unit_active
    FROM public.org_units WHERE id = NEW.org_unit_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'الوحدة الإدارية المحددة غير موجودة.';
    END IF;
    IF v_unit_dept <> NEW.department_id THEN
      RAISE EXCEPTION 'الوحدة الإدارية المختارة لا تتبع القسم المحدد في التعيين.';
    END IF;
    IF NEW.is_active AND NOT v_unit_active THEN
      RAISE EXCEPTION 'لا يمكن التعيين في وحدة إدارية موقوفة.';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_user_org_assignment ON public.user_org_assignments;
CREATE TRIGGER trg_protect_user_org_assignment
  BEFORE INSERT OR UPDATE OR DELETE ON public.user_org_assignments
  FOR EACH ROW EXECUTE FUNCTION public.protect_user_org_assignment();

-- 5.3 Admin Delegations integrity trigger
CREATE OR REPLACE FUNCTION public.protect_admin_delegation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_perm_code TEXT;
  v_unit_dept_code TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'لا يمكن حذف الإنابات الإدارية؛ استخدم الإلغاء (revoke) لحفظ سجل التدقيق.';
  END IF;

  IF auth.uid() IS NOT NULL AND COALESCE(current_setting('nizam.allow_delegation_rpc', true), '') <> 'true' THEN
    RAISE EXCEPTION 'يتم إنشاء وإلغاء الإنابات الإدارية عبر الإجراءات المعتمدة فقط.';
  END IF;

  SELECT code INTO v_perm_code FROM public.permissions WHERE id = NEW.permission_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'الصلاحية المطلوب تفويضها غير موجودة.';
  END IF;
  NEW.permission_code := v_perm_code;

  IF NEW.permission_code IN (
    'users.manage',
    'settings.manage',
    'general_admin.permissions.manage',
    'general_admin.delegations.manage',
    'general_admin.org.manage'
  ) THEN
    RAISE EXCEPTION 'الصلاحية (%) حساسة ولا يجوز تفويضها عبر الإنابات المؤقتة.', NEW.permission_code;
  END IF;

  IF NEW.delegator_id = NEW.delegate_id THEN
    RAISE EXCEPTION 'لا يجوز للمستخدم تفويض الصلاحيات لنفسه.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.delegator_id AND is_active = true) THEN
    RAISE EXCEPTION 'المفوِّض غير نشط أو غير موجود.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.delegate_id AND is_active = true) THEN
    RAISE EXCEPTION 'المفوَّض إليه غير نشط أو غير موجود.';
  END IF;

  IF TG_OP = 'INSERT' AND NOT public._user_has_direct_permission(NEW.delegator_id, NEW.permission_code) THEN
    RAISE EXCEPTION 'لا يملك المفوِّض الصلاحية (%) بشكل مباشر ولا يمكنه تفويض صلاحية لا يملكها.', NEW.permission_code;
  END IF;

  IF NEW.org_unit_id IS NOT NULL THEN
    SELECT d.code INTO v_unit_dept_code
    FROM public.org_units u
    JOIN public.departments d ON d.id = u.department_id
    WHERE u.id = NEW.org_unit_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'الوحدة الإدارية المحددة في نطاق الإنابة غير موجودة.';
    END IF;
    IF NEW.department_code IS NOT NULL AND NEW.department_code <> v_unit_dept_code THEN
      RAISE EXCEPTION 'نطاق الوحدة الإدارية لا يتطابق مع القسم المحدد في الإنابة.';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_admin_delegation ON public.admin_delegations;
CREATE TRIGGER trg_protect_admin_delegation
  BEFORE INSERT OR UPDATE OR DELETE ON public.admin_delegations
  FOR EACH ROW EXECUTE FUNCTION public.protect_admin_delegation();

-- 5.4 Directives protection trigger (Strict lifecycle & immutability)
CREATE OR REPLACE FUNCTION public.protect_admin_directive()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'لا يمكن حذف قرار أو تعميم غير مسودة.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL AND COALESCE(current_setting('nizam.allow_directive_rpc', true), '') <> 'true' THEN
    IF OLD.status NOT IN ('draft', 'rejected') THEN
      RAISE EXCEPTION 'لا يمكن تعديل قرار أو تعميم بعد إرساله للاعتماد إلا عبر الإجراءات المعتمدة.';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
       OR NEW.published_by IS DISTINCT FROM OLD.published_by
       OR NEW.directive_number IS DISTINCT FROM OLD.directive_number THEN
      RAISE EXCEPTION 'لا يمكن تغيير حالة الاعتماد أو حقول التدقيق بشكل مباشر.';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_admin_directive ON public.admin_directives;
CREATE TRIGGER trg_protect_admin_directive
  BEFORE INSERT OR UPDATE OR DELETE ON public.admin_directives
  FOR EACH ROW EXECUTE FUNCTION public.protect_admin_directive();

-- 5.5 Directive Acknowledgments immutability trigger
CREATE OR REPLACE FUNCTION public.protect_admin_directive_acknowledgment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'لا يمكن حذف سجلات الإقرار بالاطلاع على القرارات الإدارية.';
  END IF;

  IF auth.uid() IS NOT NULL AND COALESCE(current_setting('nizam.allow_ack_rpc', true), '') <> 'true' THEN
    RAISE EXCEPTION 'يتم توثيق الاطلاع والإقرار حصراً عبر الإجراءات المعتمدة.';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.directive_id IS DISTINCT FROM OLD.directive_id OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'لا يمكن تغيير معرف القرار أو المستخدم في سجل الإقرار.';
    END IF;
    IF OLD.acknowledged_at IS NOT NULL AND NEW.acknowledged_at IS DISTINCT FROM OLD.acknowledged_at THEN
      RAISE EXCEPTION 'تم توثيق الإقرار بالاطلاع مسبقاً ولا يمكن تعديل تاريخه أو إلغاؤه.';
    END IF;
    IF OLD.read_at IS NOT NULL AND NEW.read_at IS NULL THEN
      NEW.read_at := OLD.read_at;
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_admin_directive_acknowledgment ON public.admin_directive_acknowledgments;
CREATE TRIGGER trg_protect_admin_directive_acknowledgment
  BEFORE INSERT OR UPDATE OR DELETE ON public.admin_directive_acknowledgments
  FOR EACH ROW EXECUTE FUNCTION public.protect_admin_directive_acknowledgment();

-- 5.6 Correspondence & Append-Only Action Trail triggers
CREATE OR REPLACE FUNCTION public.protect_admin_correspondence()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'لا يمكن حذف المعاملات الإدارية؛ يتم أرشفتها أو إغلاقها للحفظ التاريخي.';
  END IF;

  IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL AND COALESCE(current_setting('nizam.allow_corr_rpc', true), '') <> 'true' THEN
    RAISE EXCEPTION 'تُدار حالات وإحالات المعاملات الإدارية عبر الإجراءات المعتمدة فقط.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_admin_correspondence ON public.admin_correspondence;
CREATE TRIGGER trg_protect_admin_correspondence
  BEFORE INSERT OR UPDATE OR DELETE ON public.admin_correspondence
  FOR EACH ROW EXECUTE FUNCTION public.protect_admin_correspondence();

CREATE OR REPLACE FUNCTION public.prevent_admin_append_only_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'هذا السجل تاريخي غير قابل للتعديل أو الحذف (Append-Only).';
END;
$$;

DROP TRIGGER IF EXISTS trg_immutable_correspondence_actions ON public.admin_correspondence_actions;
CREATE TRIGGER trg_immutable_correspondence_actions
  BEFORE UPDATE OR DELETE ON public.admin_correspondence_actions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_admin_append_only_mutation();

-- 5.7 Tasks & Append-Only Task Updates triggers
CREATE OR REPLACE FUNCTION public.protect_admin_task()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'لا يمكن حذف المهام الإدارية؛ يمكن إلغاؤها عبر الإجراء المعتمد فقط.';
  END IF;

  IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL AND COALESCE(current_setting('nizam.allow_task_rpc', true), '') <> 'true' THEN
    RAISE EXCEPTION 'تُحدّث المهام الإدارية وتُسجل نسبة إنجازها عبر الإجراءات المعتمدة فقط.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_admin_task ON public.admin_tasks;
CREATE TRIGGER trg_protect_admin_task
  BEFORE INSERT OR UPDATE OR DELETE ON public.admin_tasks
  FOR EACH ROW EXECUTE FUNCTION public.protect_admin_task();

DROP TRIGGER IF EXISTS trg_immutable_task_updates ON public.admin_task_updates;
CREATE TRIGGER trg_immutable_task_updates
  BEFORE UPDATE OR DELETE ON public.admin_task_updates
  FOR EACH ROW EXECUTE FUNCTION public.prevent_admin_append_only_mutation();

-- ============================================================================
-- 6. Storage Path Visibility & Upload Helpers (erp-documents Hardening)
-- ============================================================================
CREATE OR REPLACE FUNCTION public._user_can_read_directive(p_directive_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_directives d
    JOIN public.profiles prof ON prof.id = p_user_id AND prof.is_active = true
    WHERE d.id = p_directive_id
      AND (
        public.is_admin()
        OR d.created_by = p_user_id
        OR (
          d.status IN ('pending_approval', 'approved', 'published', 'archived', 'rejected')
          AND public.has_permission('general_admin.directives.approve')
        )
        OR (
          d.status IN ('published', 'archived')
          AND (
            NOT EXISTS (SELECT 1 FROM public.admin_directive_targets t0 WHERE t0.directive_id = d.id)
            OR EXISTS (
              SELECT 1
              FROM public.admin_directive_targets t
              WHERE t.directive_id = d.id
                AND (
                  t.target_type = 'all'
                  OR (t.target_type = 'user' AND t.user_id = p_user_id)
                  OR (t.target_type = 'role' AND t.role_code = prof.role_code)
                  OR (
                    t.target_type = 'department'
                    AND (
                      prof.department_id IN (SELECT id FROM public.departments WHERE code = t.department_code)
                      OR EXISTS (
                        SELECT 1 FROM public.user_org_assignments uoa
                        JOIN public.departments dept ON dept.id = uoa.department_id
                        WHERE uoa.profile_id = p_user_id AND uoa.is_active = true AND dept.code = t.department_code
                      )
                    )
                  )
                  OR (
                    t.target_type = 'org_unit'
                    AND EXISTS (
                      SELECT 1 FROM public.user_org_assignments uoa
                      WHERE uoa.profile_id = p_user_id AND uoa.is_active = true AND uoa.org_unit_id = t.org_unit_id
                    )
                  )
                )
            )
          )
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public._user_can_read_correspondence(p_corr_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_correspondence c
    JOIN public.profiles prof ON prof.id = p_user_id AND prof.is_active = true
    WHERE c.id = p_corr_id
      AND (
        public.is_admin()
        OR c.created_by = p_user_id
        OR c.current_assignee_id = p_user_id
        OR EXISTS (
          SELECT 1 FROM public.admin_correspondence_actions a
          WHERE a.correspondence_id = c.id
            AND (a.actor_id = p_user_id OR a.from_user_id = p_user_id OR a.to_user_id = p_user_id)
        )
        OR (
          c.priority <> 'confidential'
          AND public.has_permission('general_admin.correspondence.view')
          AND (
            prof.role_code IN ('admin', 'accountant')
            OR c.origin_department_code IN (
              SELECT d.code FROM public.departments d WHERE d.id = prof.department_id
              UNION
              SELECT d2.code FROM public.user_org_assignments uoa
              JOIN public.departments d2 ON d2.id = uoa.department_id
              WHERE uoa.profile_id = p_user_id AND uoa.is_active = true
            )
            OR c.current_department_code IN (
              SELECT d.code FROM public.departments d WHERE d.id = prof.department_id
              UNION
              SELECT d2.code FROM public.user_org_assignments uoa
              JOIN public.departments d2 ON d2.id = uoa.department_id
              WHERE uoa.profile_id = p_user_id AND uoa.is_active = true
            )
          )
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public._user_can_read_task(p_task_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_tasks t
    JOIN public.profiles prof ON prof.id = p_user_id AND prof.is_active = true
    WHERE t.id = p_task_id
      AND (
        public.is_admin()
        OR public.has_permission('general_admin.tasks.manage')
        OR t.assigned_by_id = p_user_id
        OR t.assigned_to_id = p_user_id
        OR (
          public.has_permission('general_admin.tasks.view')
          AND prof.role_code = 'accountant'
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_read_general_admin_object(p_object_name TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_parts TEXT[];
  v_sub TEXT;
  v_id UUID;
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() IS NULL THEN
    RETURN false;
  END IF;

  v_parts := storage.foldername(p_object_name);
  IF array_length(v_parts, 1) < 4 THEN
    RETURN public.is_admin();
  END IF;

  IF v_parts[1] <> 'departments' OR v_parts[2] <> 'general_admin' THEN
    RETURN false;
  END IF;

  v_sub := v_parts[3];
  BEGIN
    v_id := v_parts[4]::uuid;
  EXCEPTION WHEN others THEN
    RETURN public.is_admin();
  END;

  IF v_sub = 'directives' THEN
    RETURN public._user_can_read_directive(v_id, auth.uid());
  ELSIF v_sub = 'correspondence' THEN
    RETURN public._user_can_read_correspondence(v_id, auth.uid());
  ELSIF v_sub = 'tasks' THEN
    RETURN public._user_can_read_task(v_id, auth.uid());
  END IF;

  RETURN public.is_admin();
END;
$$;

CREATE OR REPLACE FUNCTION public.can_upload_general_admin_object(p_object_name TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_parts TEXT[];
  v_sub TEXT;
  v_id UUID;
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() IS NULL THEN
    RETURN false;
  END IF;

  v_parts := storage.foldername(p_object_name);
  IF array_length(v_parts, 1) < 4 THEN
    RETURN false;
  END IF;

  IF v_parts[1] <> 'departments' OR v_parts[2] <> 'general_admin' THEN
    RETURN false;
  END IF;

  v_sub := v_parts[3];
  BEGIN
    v_id := v_parts[4]::uuid;
  EXCEPTION WHEN others THEN
    RETURN false;
  END;

  IF v_sub = 'directives' THEN
    RETURN public.has_permission('general_admin.directives.create')
      AND EXISTS (
        SELECT 1 FROM public.admin_directives d
        WHERE d.id = v_id
          AND d.status IN ('draft', 'rejected')
          AND (d.created_by = auth.uid() OR public.is_admin())
      );
  ELSIF v_sub = 'correspondence' THEN
    RETURN public.has_permission('general_admin.correspondence.manage')
      AND EXISTS (
        SELECT 1 FROM public.admin_correspondence c
        WHERE c.id = v_id
          AND (
            public.is_admin()
            OR c.created_by = auth.uid()
            OR c.current_assignee_id = auth.uid()
          )
      );
  ELSIF v_sub = 'tasks' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.admin_tasks t
      WHERE t.id = v_id
        AND (
          public.is_admin()
          OR public.has_permission('general_admin.tasks.manage')
          OR t.assigned_by_id = auth.uid()
          OR t.assigned_to_id = auth.uid()
        )
    );
  END IF;

  RETURN false;
END;
$$;

-- Upgrade storage.objects policies for erp-documents WITHOUT editing 0002
DROP POLICY IF EXISTS "Authenticated active users read erp documents" ON storage.objects;
CREATE POLICY "Authenticated active users read erp documents"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'erp-documents'
    AND (
      (
        (storage.foldername(name))[1] = 'departments'
        AND (storage.foldername(name))[2] = 'general_admin'
        AND public.can_read_general_admin_object(name)
      )
      OR (
        NOT (
          (storage.foldername(name))[1] = 'departments'
          AND (storage.foldername(name))[2] = 'general_admin'
        )
        AND (
          public.is_admin()
          OR (storage.foldername(name))[1] = auth.uid()::text
          OR (
            public.current_user_role() = 'accountant'
            AND (storage.foldername(name))[1] = 'departments'
            AND (storage.foldername(name))[2] = 'accounting'
          )
          OR (
            public.current_user_role() = 'warehouse_manager'
            AND (storage.foldername(name))[1] = 'departments'
            AND (storage.foldername(name))[2] IN ('warehouses', 'catering', 'vegetables', 'fuel', 'missions')
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS "Authenticated active users upload erp documents" ON storage.objects;
CREATE POLICY "Authenticated active users upload erp documents"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'erp-documents'
    AND public.current_user_role() IS NOT NULL
    AND (
      (
        (storage.foldername(name))[1] = 'departments'
        AND (storage.foldername(name))[2] = 'general_admin'
        AND public.can_upload_general_admin_object(name)
      )
      OR (
        NOT (
          (storage.foldername(name))[1] = 'departments'
          AND (storage.foldername(name))[2] = 'general_admin'
        )
        AND (
          public.is_admin()
          OR (storage.foldername(name))[1] = auth.uid()::text
        )
      )
    )
  );

-- ============================================================================
-- 7. Transactional RPCs: Settings, Org Units, Assignments, Permissions, Delegations
-- ============================================================================

-- 7.1 Camp Admin Settings
CREATE OR REPLACE FUNCTION public.get_camp_admin_settings()
RETURNS public.camp_admin_settings
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.camp_admin_settings;
BEGIN
  IF NOT (
    public.has_permission('general_admin.org.view')
    OR public.has_permission('general_admin.dashboard.view')
    OR public.is_admin()
  ) THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على إعدادات الإدارة العامة.';
  END IF;
  SELECT * INTO v_row FROM public.camp_admin_settings WHERE singleton_key = true LIMIT 1;
  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_camp_admin_settings(
  p_camp_name_ar TEXT,
  p_camp_code TEXT,
  p_commander_title_ar TEXT,
  p_approval_sla_hours INT,
  p_task_overdue_alert_days INT,
  p_require_directive_ack_default BOOLEAN
)
RETURNS public.camp_admin_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.camp_admin_settings;
BEGIN
  IF NOT (public.has_permission('general_admin.org.manage') OR public.is_admin()) THEN
    RAISE EXCEPTION 'تعديل إعدادات المعسكر مقتصر على المخولين بإدارة الهيكل التنظيمي.';
  END IF;

  IF COALESCE(TRIM(p_camp_name_ar), '') = '' OR COALESCE(TRIM(p_camp_code), '') = '' OR COALESCE(TRIM(p_commander_title_ar), '') = '' THEN
    RAISE EXCEPTION 'اسم المعسكر والرمز والمسمى القيادي حقول إلزامية.';
  END IF;

  UPDATE public.camp_admin_settings
  SET camp_name_ar = TRIM(p_camp_name_ar),
      camp_code = TRIM(p_camp_code),
      commander_title_ar = TRIM(p_commander_title_ar),
      approval_sla_hours = p_approval_sla_hours,
      task_overdue_alert_days = p_task_overdue_alert_days,
      require_directive_ack_default = p_require_directive_ack_default,
      updated_by = auth.uid(),
      updated_at = now()
  WHERE singleton_key = true
  RETURNING * INTO v_row;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    'general_admin.settings.update',
    'camp_admin_settings',
    v_row.id,
    'general_admin',
    jsonb_build_object(
      'camp_code', v_row.camp_code,
      'approval_sla_hours', v_row.approval_sla_hours,
      'task_overdue_alert_days', v_row.task_overdue_alert_days
    )
  );

  RETURN v_row;
END;
$$;

-- 7.2 Org Units Save
CREATE OR REPLACE FUNCTION public.save_org_unit(
  p_id UUID,
  p_code TEXT,
  p_name_ar TEXT,
  p_department_code TEXT,
  p_parent_id UUID,
  p_unit_type TEXT,
  p_head_profile_id UUID,
  p_description_ar TEXT,
  p_sort_order INT,
  p_is_active BOOLEAN
)
RETURNS public.org_units
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_dept_id UUID;
  v_row public.org_units;
  v_action TEXT;
BEGIN
  IF NOT (public.has_permission('general_admin.org.manage') OR public.is_admin()) THEN
    RAISE EXCEPTION 'إدارة الوحدات التنظيمية مقتصرة على المخولين بذلك.';
  END IF;

  SELECT id INTO v_dept_id FROM public.departments WHERE code = p_department_code;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'رمز القسم المحدد غير صالح.';
  END IF;

  IF COALESCE(TRIM(p_code), '') = '' OR COALESCE(TRIM(p_name_ar), '') = '' THEN
    RAISE EXCEPTION 'رمز الوحدة واسمها بالعربية حقول مطلوبة.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.org_units (
      code, name_ar, department_id, parent_id, unit_type,
      head_profile_id, description_ar, sort_order, is_active, created_by
    ) VALUES (
      UPPER(TRIM(p_code)), TRIM(p_name_ar), v_dept_id, p_parent_id, COALESCE(p_unit_type, 'section'),
      p_head_profile_id, NULLIF(TRIM(COALESCE(p_description_ar, '')), ''), COALESCE(p_sort_order, 0), COALESCE(p_is_active, true), auth.uid()
    )
    RETURNING * INTO v_row;
    v_action := 'general_admin.org_unit.create';
  ELSE
    UPDATE public.org_units
    SET code = UPPER(TRIM(p_code)),
        name_ar = TRIM(p_name_ar),
        department_id = v_dept_id,
        parent_id = p_parent_id,
        unit_type = COALESCE(p_unit_type, 'section'),
        head_profile_id = p_head_profile_id,
        description_ar = NULLIF(TRIM(COALESCE(p_description_ar, '')), ''),
        sort_order = COALESCE(p_sort_order, 0),
        is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'الوحدة الإدارية غير موجودة.';
    END IF;
    v_action := 'general_admin.org_unit.update';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    v_action,
    'org_units',
    v_row.id,
    p_department_code,
    jsonb_build_object('code', v_row.code, 'name_ar', v_row.name_ar, 'is_active', v_row.is_active)
  );

  RETURN v_row;
END;
$$;

-- 7.3 Save / Update User Organizational Assignment & Sync profiles.department_id
CREATE OR REPLACE FUNCTION public.save_user_org_assignment(
  p_assignment_id UUID,
  p_profile_id UUID,
  p_department_code TEXT,
  p_org_unit_id UUID,
  p_assignment_role TEXT,
  p_title_ar TEXT,
  p_is_primary BOOLEAN,
  p_is_active BOOLEAN,
  p_starts_at DATE,
  p_ends_at DATE,
  p_notes TEXT
)
RETURNS public.user_org_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_dept_id UUID;
  v_row public.user_org_assignments;
  v_action TEXT;
BEGIN
  IF NOT (public.has_permission('general_admin.org.manage') OR public.is_admin()) THEN
    RAISE EXCEPTION 'إدارة التعيينات التنظيمية مقتصرة على المخولين بذلك.';
  END IF;

  SELECT id INTO v_dept_id FROM public.departments WHERE code = p_department_code;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'القسم المحدد غير موجود.';
  END IF;

  PERFORM set_config('nizam.allow_org_assignment_rpc', 'true', true);

  -- If promoting/creating an active primary assignment, close any previous active primary row cleanly (preserve history!)
  IF COALESCE(p_is_primary, false) AND COALESCE(p_is_active, true) THEN
    UPDATE public.user_org_assignments
    SET is_primary = false,
        is_active = false,
        ends_at = COALESCE(ends_at, CURRENT_DATE)
    WHERE profile_id = p_profile_id
      AND is_primary = true
      AND is_active = true
      AND (p_assignment_id IS NULL OR id <> p_assignment_id);
  END IF;

  IF p_assignment_id IS NULL THEN
    INSERT INTO public.user_org_assignments (
      profile_id, department_id, org_unit_id, assignment_role, title_ar,
      is_primary, is_active, starts_at, ends_at, notes, assigned_by
    ) VALUES (
      p_profile_id,
      v_dept_id,
      p_org_unit_id,
      COALESCE(p_assignment_role, 'member'),
      NULLIF(TRIM(COALESCE(p_title_ar, '')), ''),
      COALESCE(p_is_primary, false),
      COALESCE(p_is_active, true),
      COALESCE(p_starts_at, CURRENT_DATE),
      p_ends_at,
      NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      auth.uid()
    )
    RETURNING * INTO v_row;
    v_action := 'general_admin.assignment.create';
  ELSE
    UPDATE public.user_org_assignments
    SET department_id = v_dept_id,
        org_unit_id = p_org_unit_id,
        assignment_role = COALESCE(p_assignment_role, 'member'),
        title_ar = NULLIF(TRIM(COALESCE(p_title_ar, '')), ''),
        is_primary = CASE WHEN COALESCE(p_is_active, true) = false THEN false ELSE COALESCE(p_is_primary, false) END,
        is_active = COALESCE(p_is_active, true),
        starts_at = COALESCE(p_starts_at, starts_at),
        ends_at = CASE WHEN COALESCE(p_is_active, true) = false THEN COALESCE(p_ends_at, CURRENT_DATE) ELSE p_ends_at END,
        notes = NULLIF(TRIM(COALESCE(p_notes, '')), '')
    WHERE id = p_assignment_id
      AND profile_id = p_profile_id
    RETURNING * INTO v_row;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'سجل التعيين المحدد غير موجود أو لا يخص هذا الموظف.';
    END IF;
    v_action := 'general_admin.assignment.update';
  END IF;

  -- Keep profiles.department_id synchronized with the single active primary assignment
  IF v_row.is_primary AND v_row.is_active THEN
    UPDATE public.profiles
    SET department_id = v_dept_id
    WHERE id = p_profile_id;
  ELSIF NOT EXISTS (
    SELECT 1 FROM public.user_org_assignments
    WHERE profile_id = p_profile_id AND is_primary = true AND is_active = true
  ) THEN
    -- If user no longer has an active primary assignment, clear profiles.department_id if it matched old dept
    UPDATE public.profiles
    SET department_id = NULL
    WHERE id = p_profile_id AND department_id = v_dept_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    v_action,
    'user_org_assignments',
    v_row.id,
    p_department_code,
    jsonb_build_object(
      'profile_id', p_profile_id,
      'org_unit_id', p_org_unit_id,
      'assignment_role', v_row.assignment_role,
      'is_primary', v_row.is_primary,
      'is_active', v_row.is_active
    )
  );

  RETURN v_row;
END;
$$;

-- 7.4 Manage Individual Permission Override (Admin / general_admin.permissions.manage)
CREATE OR REPLACE FUNCTION public.manage_user_permission_override(
  p_user_id UUID,
  p_permission_code TEXT,
  p_mode TEXT -- 'grant' | 'deny' | 'reset'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_perm_id UUID;
  v_target_role TEXT;
BEGIN
  IF NOT (public.is_admin() OR public.has_permission('general_admin.permissions.manage')) THEN
    RAISE EXCEPTION 'إدارة الاستثناءات الفردية للصلاحيات مقتصرة على المخولين بذلك.';
  END IF;

  IF p_user_id = auth.uid() AND p_mode IN ('deny', 'grant') AND p_permission_code IN ('users.manage', 'general_admin.permissions.manage') THEN
    RAISE EXCEPTION 'لا يمكنك تعديل صلاحياتك الإدارية الحساسة ذاتياً.';
  END IF;

  SELECT role_code INTO v_target_role FROM public.profiles WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'المستخدم المحدد غير موجود.';
  END IF;

  SELECT id INTO v_perm_id FROM public.permissions WHERE code = p_permission_code;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'رمز الصلاحية (%) غير موجود.', p_permission_code;
  END IF;

  IF p_mode = 'reset' THEN
    DELETE FROM public.user_permissions
    WHERE user_id = p_user_id AND permission_id = v_perm_id;
  ELSIF p_mode IN ('grant', 'deny') THEN
    INSERT INTO public.user_permissions (user_id, permission_id, granted, granted_by)
    VALUES (p_user_id, v_perm_id, (p_mode = 'grant'), auth.uid())
    ON CONFLICT (user_id, permission_id) DO UPDATE
      SET granted = EXCLUDED.granted,
          granted_by = auth.uid();
  ELSE
    RAISE EXCEPTION 'وضع الاستثناء غير صالح (المسموح: grant / deny / reset).';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    'general_admin.permission_override.' || p_mode,
    'user_permissions',
    p_user_id,
    'general_admin',
    jsonb_build_object('target_user_id', p_user_id, 'permission_code', p_permission_code, 'mode', p_mode)
  );

  RETURN jsonb_build_object('ok', true, 'user_id', p_user_id, 'permission_code', p_permission_code, 'mode', p_mode);
END;
$$;

-- 7.5 Create & Revoke Admin Delegations
CREATE OR REPLACE FUNCTION public.create_admin_delegation(
  p_delegator_id UUID,
  p_delegate_id UUID,
  p_permission_code TEXT,
  p_department_code TEXT,
  p_org_unit_id UUID,
  p_reason TEXT,
  p_starts_at TIMESTAMPTZ,
  p_ends_at TIMESTAMPTZ
)
RETURNS public.admin_delegations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_perm_id UUID;
  v_effective_delegator UUID;
  v_num TEXT;
  v_row public.admin_delegations;
BEGIN
  IF NOT (public.has_permission('general_admin.delegations.manage') OR public.is_admin()) THEN
    RAISE EXCEPTION 'إنشاء الإنابات الإدارية مقتصر على المخولين بذلك.';
  END IF;

  v_effective_delegator := COALESCE(p_delegator_id, auth.uid());
  IF v_effective_delegator = p_delegate_id THEN
    RAISE EXCEPTION 'لا يجوز تكليف المستخدم بالإنابة عن نفسه.';
  END IF;

  IF COALESCE(TRIM(p_reason), '') = '' THEN
    RAISE EXCEPTION 'يجب توثيق سبب الإنابة والتكليف الإداري.';
  END IF;

  IF p_ends_at <= p_starts_at THEN
    RAISE EXCEPTION 'تاريخ نهاية الإنابة يجب أن يكون بعد تاريخ بدايتها.';
  END IF;

  SELECT id INTO v_perm_id FROM public.permissions WHERE code = p_permission_code;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'الصلاحية (%) غير موجودة.', p_permission_code;
  END IF;

  PERFORM set_config('nizam.allow_delegation_rpc', 'true', true);

  v_num := 'DEL-' || to_char(CURRENT_DATE, 'YYYY') || '-' || lpad(nextval('public.admin_delegation_number_seq')::text, 4, '0');

  INSERT INTO public.admin_delegations (
    delegation_number, delegator_id, delegate_id, permission_id, permission_code,
    department_code, org_unit_id, reason, starts_at, ends_at, status, created_by
  ) VALUES (
    v_num, v_effective_delegator, p_delegate_id, v_perm_id, p_permission_code,
    NULLIF(TRIM(COALESCE(p_department_code, '')), ''), p_org_unit_id,
    TRIM(p_reason), p_starts_at, p_ends_at, 'active', auth.uid()
  )
  RETURNING * INTO v_row;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    'general_admin.delegation.create',
    'admin_delegations',
    v_row.id,
    COALESCE(v_row.department_code, 'general_admin'),
    jsonb_build_object(
      'delegation_number', v_row.delegation_number,
      'delegator_id', v_row.delegator_id,
      'delegate_id', v_row.delegate_id,
      'permission_code', v_row.permission_code,
      'starts_at', v_row.starts_at,
      'ends_at', v_row.ends_at
    )
  );

  INSERT INTO public.notifications (recipient_id, title, body, category, severity, department_code, link_path)
  VALUES (
    v_row.delegate_id,
    'تكليف وإنابة صلاحية مؤقتة (' || v_row.delegation_number || ')',
    'تم منحك إنابة مؤقتة للصلاحية (' || v_row.permission_code || ') حتى ' || to_char(v_row.ends_at, 'YYYY-MM-DD HH24:MI'),
    'security',
    'info',
    'general_admin',
    'admin_org_structure'
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_admin_delegation(
  p_delegation_id UUID,
  p_revoke_reason TEXT
)
RETURNS public.admin_delegations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.admin_delegations;
BEGIN
  IF NOT (public.has_permission('general_admin.delegations.manage') OR public.is_admin()) THEN
    RAISE EXCEPTION 'إلغاء الإنابات الإدارية مقتصر على المخولين بذلك.';
  END IF;

  IF COALESCE(TRIM(p_revoke_reason), '') = '' THEN
    RAISE EXCEPTION 'يرجى توضيح سبب إلغاء الإنابة.';
  END IF;

  PERFORM set_config('nizam.allow_delegation_rpc', 'true', true);

  UPDATE public.admin_delegations
  SET status = 'revoked',
      revoked_by = auth.uid(),
      revoked_at = now(),
      revoke_reason = TRIM(p_revoke_reason)
  WHERE id = p_delegation_id
    AND status = 'active'
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'الإنابة غير موجودة أو ليست في حالة نشطة.';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    'general_admin.delegation.revoke',
    'admin_delegations',
    v_row.id,
    COALESCE(v_row.department_code, 'general_admin'),
    jsonb_build_object(
      'delegation_number', v_row.delegation_number,
      'revoke_reason', v_row.revoke_reason
    )
  );

  RETURN v_row;
END;
$$;

-- ============================================================================
-- 8. Directives Lifecycle RPCs (Readiness, Strict SoD, Targets, Acknowledgments)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.check_admin_directive_approval_readiness(
  p_creator_id UUID DEFAULT auth.uid(),
  p_submitter_id UUID DEFAULT NULL
)
RETURNS TABLE (
  other_approvers_count INT,
  is_ready BOOLEAN,
  message_ar TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INT;
BEGIN
  SELECT COUNT(DISTINCT p.id)::INT INTO v_count
  FROM public.profiles p
  WHERE p.is_active = true
    AND p.id <> COALESCE(p_creator_id, '00000000-0000-0000-0000-000000000000'::uuid)
    AND (p_submitter_id IS NULL OR p.id <> p_submitter_id)
    AND NOT EXISTS (
      SELECT 1
      FROM public.user_permissions up
      JOIN public.permissions pm ON pm.id = up.permission_id
      WHERE up.user_id = p.id AND pm.code = 'general_admin.directives.approve' AND up.granted = false
    )
    AND (
      public._user_has_direct_permission(p.id, 'general_admin.directives.approve')
      OR EXISTS (
        SELECT 1
        FROM public.admin_delegations d
        JOIN public.profiles del ON del.id = d.delegator_id AND del.is_active = true
        WHERE d.delegate_id = p.id
          AND d.delegator_id <> p.id
          AND d.permission_code = 'general_admin.directives.approve'
          AND d.status = 'active'
          AND now() >= d.starts_at
          AND now() <= d.ends_at
          AND public._user_has_direct_permission(d.delegator_id, 'general_admin.directives.approve')
      )
    );

  RETURN QUERY SELECT
    v_count,
    (v_count > 0),
    CASE
      WHEN v_count > 0 THEN 'يوجد معتمد مستقل مؤهل (' || v_count || ') لاستكمال دورة الاعتماد.'
      ELSE 'لا يوجد مستخدم آخر نشط يملك صلاحية اعتماد القرارات (general_admin.directives.approve) لتحقيق فصل المهام.'
    END;
END;
$$;

CREATE OR REPLACE FUNCTION public._replace_directive_targets(
  p_directive_id UUID,
  p_targets JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item JSONB;
  v_type TEXT;
BEGIN
  DELETE FROM public.admin_directive_targets WHERE directive_id = p_directive_id;

  IF p_targets IS NULL OR jsonb_typeof(p_targets) <> 'array' OR jsonb_array_length(p_targets) = 0 THEN
    INSERT INTO public.admin_directive_targets (directive_id, target_type)
    VALUES (p_directive_id, 'all');
    RETURN;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_targets)
  LOOP
    v_type := v_item->>'target_type';
    INSERT INTO public.admin_directive_targets (
      directive_id, target_type, department_code, org_unit_id, role_code, user_id
    ) VALUES (
      p_directive_id,
      v_type,
      CASE WHEN v_type = 'department' THEN v_item->>'department_code' ELSE NULL END,
      CASE WHEN v_type = 'org_unit' THEN (v_item->>'org_unit_id')::uuid ELSE NULL END,
      CASE WHEN v_type = 'role' THEN v_item->>'role_code' ELSE NULL END,
      CASE WHEN v_type = 'user' THEN (v_item->>'user_id')::uuid ELSE NULL END
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_draft_admin_directive(
  p_directive_date DATE,
  p_directive_type TEXT,
  p_priority TEXT,
  p_title TEXT,
  p_summary TEXT,
  p_body TEXT,
  p_issuing_department_code TEXT,
  p_requires_acknowledgment BOOLEAN,
  p_effective_from DATE,
  p_effective_to DATE,
  p_attachment_path TEXT,
  p_targets JSONB
)
RETURNS public.admin_directives
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_name TEXT;
  v_num TEXT;
  v_row public.admin_directives;
BEGIN
  IF NOT public.has_permission('general_admin.directives.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إنشاء القرارات والتعاميم الإدارية.';
  END IF;

  IF COALESCE(TRIM(p_title), '') = '' OR COALESCE(TRIM(p_body), '') = '' THEN
    RAISE EXCEPTION 'عنوان القرار ونصه الكامل حقول مطلوبة.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid() AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'حساب المستخدم غير نشط.';
  END IF;

  PERFORM set_config('nizam.allow_directive_rpc', 'true', true);

  v_num := 'DIR-' || to_char(COALESCE(p_directive_date, CURRENT_DATE), 'YYYY') || '-' ||
           lpad(nextval('public.admin_directive_number_seq')::text, 4, '0');

  INSERT INTO public.admin_directives (
    directive_number, directive_date, directive_type, priority, title, summary, body,
    issuing_department_code, requires_acknowledgment, effective_from, effective_to,
    attachment_path, status, created_by, created_by_name
  ) VALUES (
    v_num,
    COALESCE(p_directive_date, CURRENT_DATE),
    COALESCE(p_directive_type, 'directive'),
    COALESCE(p_priority, 'normal'),
    TRIM(p_title),
    NULLIF(TRIM(COALESCE(p_summary, '')), ''),
    TRIM(p_body),
    COALESCE(NULLIF(TRIM(COALESCE(p_issuing_department_code, '')), ''), 'general_admin'),
    COALESCE(p_requires_acknowledgment, true),
    COALESCE(p_effective_from, COALESCE(p_directive_date, CURRENT_DATE)),
    p_effective_to,
    NULLIF(TRIM(COALESCE(p_attachment_path, '')), ''),
    'draft',
    auth.uid(),
    v_actor_name
  )
  RETURNING * INTO v_row;

  PERFORM public._replace_directive_targets(v_row.id, p_targets);

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    'general_admin.directive.create',
    'admin_directives',
    v_row.id,
    v_row.issuing_department_code,
    jsonb_build_object('directive_number', v_row.directive_number, 'title', v_row.title)
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_draft_admin_directive(
  p_id UUID,
  p_directive_date DATE,
  p_directive_type TEXT,
  p_priority TEXT,
  p_title TEXT,
  p_summary TEXT,
  p_body TEXT,
  p_issuing_department_code TEXT,
  p_requires_acknowledgment BOOLEAN,
  p_effective_from DATE,
  p_effective_to DATE,
  p_attachment_path TEXT,
  p_targets JSONB
)
RETURNS public.admin_directives
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cur public.admin_directives;
  v_row public.admin_directives;
BEGIN
  IF NOT public.has_permission('general_admin.directives.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل القرارات والتعاميم الإدارية.';
  END IF;

  SELECT * INTO v_cur FROM public.admin_directives WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'القرار أو التعميم غير موجود.';
  END IF;

  IF v_cur.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل القرار إلا في حالة المسودة أو المرفوض.';
  END IF;

  IF v_cur.created_by <> auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'تعديل المسودة مقتصر على منشئها أو المدير العام.';
  END IF;

  PERFORM set_config('nizam.allow_directive_rpc', 'true', true);

  UPDATE public.admin_directives
  SET directive_date = COALESCE(p_directive_date, directive_date),
      directive_type = COALESCE(p_directive_type, directive_type),
      priority = COALESCE(p_priority, priority),
      title = TRIM(COALESCE(p_title, title)),
      summary = NULLIF(TRIM(COALESCE(p_summary, '')), ''),
      body = TRIM(COALESCE(p_body, body)),
      issuing_department_code = COALESCE(NULLIF(TRIM(COALESCE(p_issuing_department_code, '')), ''), issuing_department_code),
      requires_acknowledgment = COALESCE(p_requires_acknowledgment, requires_acknowledgment),
      effective_from = COALESCE(p_effective_from, effective_from),
      effective_to = p_effective_to,
      attachment_path = COALESCE(NULLIF(TRIM(COALESCE(p_attachment_path, '')), ''), attachment_path),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_id
  RETURNING * INTO v_row;

  PERFORM public._replace_directive_targets(v_row.id, p_targets);

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    'general_admin.directive.update',
    'admin_directives',
    v_row.id,
    v_row.issuing_department_code,
    jsonb_build_object('directive_number', v_row.directive_number)
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_admin_directive(
  p_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.admin_directives
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cur public.admin_directives;
  v_row public.admin_directives;
  v_ready BOOLEAN;
  v_msg TEXT;
BEGIN
  IF NOT public.has_permission('general_admin.directives.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إرسال القرار للاعتماد.';
  END IF;

  SELECT * INTO v_cur FROM public.admin_directives WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'القرار أو التعميم غير موجود.';
  END IF;

  IF v_cur.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن إرسال هذا القرار للاعتماد من حالته الحالية (%).', v_cur.status;
  END IF;

  IF v_cur.created_by <> auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'إرسال المسودة مقتصر على منشئها أو المدير العام.';
  END IF;

  SELECT r.is_ready, r.message_ar INTO v_ready, v_msg
  FROM public.check_admin_directive_approval_readiness(v_cur.created_by, auth.uid()) r;

  IF NOT COALESCE(v_ready, false) THEN
    RAISE EXCEPTION '%', COALESCE(v_msg, 'لا يوجد معتمد مستقل مؤهل لاستكمال الاعتماد.');
  END IF;

  PERFORM set_config('nizam.allow_directive_rpc', 'true', true);

  UPDATE public.admin_directives
  SET status = 'pending_approval',
      submitted_by = auth.uid(),
      submitted_at = now(),
      rejection_reason = NULL
  WHERE id = p_id
  RETURNING * INTO v_row;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    'general_admin.directive.submit',
    'admin_directives',
    v_row.id,
    v_row.issuing_department_code,
    jsonb_build_object('directive_number', v_row.directive_number, 'notes', p_notes)
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_admin_directive(
  p_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.admin_directives
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cur public.admin_directives;
  v_row public.admin_directives;
  v_actor_name TEXT;
BEGIN
  IF NOT public.has_permission('general_admin.directives.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية اعتماد القرارات والتعاميم الإدارية.';
  END IF;

  SELECT * INTO v_cur FROM public.admin_directives WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'القرار أو التعميم غير موجود.';
  END IF;

  IF v_cur.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'لا يمكن اعتماد قرار غير مرسل للاعتماد.';
  END IF;

  -- Strict SoD: Creator / Submitter CANNOT approve even if admin
  IF auth.uid() = v_cur.created_by OR (v_cur.submitted_by IS NOT NULL AND auth.uid() = v_cur.submitted_by) THEN
    RAISE EXCEPTION 'فصل المهام: لا يجوز لمنشئ القرار أو مرسله اعتماده حتى لو كان مدير نظام.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid() AND is_active = true;
  PERFORM set_config('nizam.allow_directive_rpc', 'true', true);

  UPDATE public.admin_directives
  SET status = 'approved',
      approved_by = auth.uid(),
      approved_by_name = v_actor_name,
      approved_at = now()
  WHERE id = p_id
  RETURNING * INTO v_row;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    'general_admin.directive.approve',
    'admin_directives',
    v_row.id,
    v_row.issuing_department_code,
    jsonb_build_object('directive_number', v_row.directive_number, 'notes', p_notes)
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_admin_directive(
  p_id UUID,
  p_reason TEXT
)
RETURNS public.admin_directives
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cur public.admin_directives;
  v_row public.admin_directives;
BEGIN
  IF NOT public.has_permission('general_admin.directives.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية رفض القرارات والتعاميم الإدارية.';
  END IF;

  IF COALESCE(TRIM(p_reason), '') = '' THEN
    RAISE EXCEPTION 'يجب ذكر سبب الرفض.';
  END IF;

  SELECT * INTO v_cur FROM public.admin_directives WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'القرار أو التعميم غير موجود.';
  END IF;

  IF v_cur.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'لا يمكن رفض قرار غير مرسل للاعتماد.';
  END IF;

  IF auth.uid() = v_cur.created_by OR (v_cur.submitted_by IS NOT NULL AND auth.uid() = v_cur.submitted_by) THEN
    RAISE EXCEPTION 'فصل المهام: لا يجوز لمنشئ القرار أو مرسله رفضه ذاتياً.';
  END IF;

  PERFORM set_config('nizam.allow_directive_rpc', 'true', true);

  UPDATE public.admin_directives
  SET status = 'rejected',
      rejected_by = auth.uid(),
      rejected_at = now(),
      rejection_reason = TRIM(p_reason)
  WHERE id = p_id
  RETURNING * INTO v_row;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    'general_admin.directive.reject',
    'admin_directives',
    v_row.id,
    v_row.issuing_department_code,
    jsonb_build_object('directive_number', v_row.directive_number, 'reason', v_row.rejection_reason)
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.publish_admin_directive(p_id UUID)
RETURNS public.admin_directives
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cur public.admin_directives;
  v_row public.admin_directives;
  v_target_user RECORD;
BEGIN
  IF NOT public.has_permission('general_admin.directives.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية نشر القرارات والتعاميم الإدارية.';
  END IF;

  SELECT * INTO v_cur FROM public.admin_directives WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'القرار أو التعميم غير موجود.';
  END IF;

  IF v_cur.status <> 'approved' THEN
    RAISE EXCEPTION 'يجب اعتماد القرار قبل نشره وتعميمه.';
  END IF;

  -- Strict SoD: Creator / Submitter CANNOT publish
  IF auth.uid() = v_cur.created_by OR (v_cur.submitted_by IS NOT NULL AND auth.uid() = v_cur.submitted_by) THEN
    RAISE EXCEPTION 'فصل المهام: لا يجوز لمنشئ القرار أو مرسله نشره ذاتياً.';
  END IF;

  PERFORM set_config('nizam.allow_directive_rpc', 'true', true);

  UPDATE public.admin_directives
  SET status = 'published',
      published_by = auth.uid(),
      published_at = now()
  WHERE id = p_id
  RETURNING * INTO v_row;

  -- Notify targeted active users
  FOR v_target_user IN
    SELECT DISTINCT prof.id
    FROM public.profiles prof
    WHERE prof.is_active = true
      AND (
        NOT EXISTS (SELECT 1 FROM public.admin_directive_targets t0 WHERE t0.directive_id = v_row.id)
        OR EXISTS (
          SELECT 1 FROM public.admin_directive_targets t
          WHERE t.directive_id = v_row.id
            AND (
              t.target_type = 'all'
              OR (t.target_type = 'user' AND t.user_id = prof.id)
              OR (t.target_type = 'role' AND t.role_code = prof.role_code)
              OR (
                t.target_type = 'department'
                AND (
                  prof.department_id IN (SELECT id FROM public.departments WHERE code = t.department_code)
                  OR EXISTS (
                    SELECT 1 FROM public.user_org_assignments uoa
                    JOIN public.departments dept ON dept.id = uoa.department_id
                    WHERE uoa.profile_id = prof.id AND uoa.is_active = true AND dept.code = t.department_code
                  )
                )
              )
              OR (
                t.target_type = 'org_unit'
                AND EXISTS (
                  SELECT 1 FROM public.user_org_assignments uoa
                  WHERE uoa.profile_id = prof.id AND uoa.is_active = true AND uoa.org_unit_id = t.org_unit_id
                )
              )
            )
        )
      )
  LOOP
    INSERT INTO public.notifications (
      recipient_id, title, body, category, severity, department_code, link_path
    ) VALUES (
      v_target_user.id,
      'تعميم إداري منشور: ' || v_row.directive_number,
      v_row.title || CASE WHEN v_row.requires_acknowledgment THEN ' (يتطلب الإقرار بالاطلاع)' ELSE '' END,
      'system',
      CASE WHEN v_row.priority = 'critical' THEN 'warning' ELSE 'info' END,
      'general_admin',
      'admin_directives'
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    'general_admin.directive.publish',
    'admin_directives',
    v_row.id,
    v_row.issuing_department_code,
    jsonb_build_object('directive_number', v_row.directive_number, 'priority', v_row.priority)
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.archive_admin_directive(p_id UUID)
RETURNS public.admin_directives
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cur public.admin_directives;
  v_row public.admin_directives;
BEGIN
  IF NOT (public.has_permission('general_admin.directives.approve') OR public.is_admin()) THEN
    RAISE EXCEPTION 'لا تملك صلاحية أرشفة القرارات والتعاميم.';
  END IF;

  SELECT * INTO v_cur FROM public.admin_directives WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR v_cur.status <> 'published' THEN
    RAISE EXCEPTION 'يمكن أرشفة القرارات المنشورة فقط.';
  END IF;

  PERFORM set_config('nizam.allow_directive_rpc', 'true', true);

  UPDATE public.admin_directives
  SET status = 'archived',
      archived_by = auth.uid(),
      archived_at = now()
  WHERE id = p_id
  RETURNING * INTO v_row;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    'general_admin.directive.archive',
    'admin_directives',
    v_row.id,
    v_row.issuing_department_code,
    jsonb_build_object('directive_number', v_row.directive_number)
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_admin_directive_read(p_directive_id UUID)
RETURNS public.admin_directive_acknowledgments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.admin_directive_acknowledgments;
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() IS NULL THEN
    RAISE EXCEPTION 'يلزم تسجيل الدخول بحساب نشط.';
  END IF;

  IF NOT public._user_can_read_directive(p_directive_id, auth.uid()) THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على هذا القرار.';
  END IF;

  PERFORM set_config('nizam.allow_ack_rpc', 'true', true);

  INSERT INTO public.admin_directive_acknowledgments (directive_id, user_id, read_at)
  VALUES (p_directive_id, auth.uid(), now())
  ON CONFLICT (directive_id, user_id) DO UPDATE
    SET read_at = COALESCE(public.admin_directive_acknowledgments.read_at, now())
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.acknowledge_admin_directive(
  p_directive_id UUID,
  p_ack_notes TEXT DEFAULT NULL
)
RETURNS public.admin_directive_acknowledgments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status TEXT;
  v_existing public.admin_directive_acknowledgments;
  v_row public.admin_directive_acknowledgments;
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() IS NULL THEN
    RAISE EXCEPTION 'يلزم تسجيل الدخول بحساب نشط.';
  END IF;

  SELECT status INTO v_status FROM public.admin_directives WHERE id = p_directive_id;
  IF NOT FOUND OR v_status NOT IN ('published', 'archived') THEN
    RAISE EXCEPTION 'يمكن تسجيل الإقرار بالاطلاع للقرارات المنشورة فقط.';
  END IF;

  IF NOT public._user_can_read_directive(p_directive_id, auth.uid()) THEN
    RAISE EXCEPTION 'غير مصرح لك بالإقرار على قرار غير موجه إليك.';
  END IF;

  SELECT * INTO v_existing
  FROM public.admin_directive_acknowledgments
  WHERE directive_id = p_directive_id AND user_id = auth.uid();

  IF FOUND AND v_existing.acknowledged_at IS NOT NULL THEN
    RAISE EXCEPTION 'تم تسجيل إقرارك بالاطلاع على هذا القرار مسبقاً ولا يمكن تعديله.';
  END IF;

  PERFORM set_config('nizam.allow_ack_rpc', 'true', true);

  INSERT INTO public.admin_directive_acknowledgments (
    directive_id, user_id, read_at, acknowledged_at, ack_notes
  ) VALUES (
    p_directive_id, auth.uid(), now(), now(), NULLIF(TRIM(COALESCE(p_ack_notes, '')), '')
  )
  ON CONFLICT (directive_id, user_id) DO UPDATE
    SET read_at = COALESCE(public.admin_directive_acknowledgments.read_at, now()),
        acknowledged_at = now(),
        ack_notes = COALESCE(NULLIF(TRIM(COALESCE(p_ack_notes, '')), ''), public.admin_directive_acknowledgments.ack_notes)
  RETURNING * INTO v_row;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    'general_admin.directive.acknowledge',
    'admin_directive_acknowledgments',
    v_row.id,
    'general_admin',
    jsonb_build_object('directive_id', p_directive_id)
  );

  RETURN v_row;
END;
$$;

-- ============================================================================
-- 9. Correspondence Lifecycle RPCs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_admin_correspondence(
  p_correspondence_date DATE,
  p_direction TEXT,
  p_priority TEXT,
  p_subject TEXT,
  p_body TEXT,
  p_external_party TEXT,
  p_reference_no TEXT,
  p_origin_department_code TEXT,
  p_current_department_code TEXT,
  p_current_assignee_id UUID,
  p_due_date DATE,
  p_attachment_path TEXT
)
RETURNS public.admin_correspondence
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_name TEXT;
  v_num TEXT;
  v_row public.admin_correspondence;
  v_target_dept TEXT;
BEGIN
  IF NOT (public.has_permission('general_admin.correspondence.manage') OR public.is_admin()) THEN
    RAISE EXCEPTION 'لا تملك صلاحية إنشاء المعاملات الإدارية.';
  END IF;

  IF COALESCE(TRIM(p_subject), '') = '' OR COALESCE(TRIM(p_body), '') = '' THEN
    RAISE EXCEPTION 'موضوع المعاملة ومحتواها حقول مطلوبة.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid() AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'حساب المستخدم غير نشط.';
  END IF;

  IF p_current_assignee_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_current_assignee_id AND is_active = true
  ) THEN
    RAISE EXCEPTION 'الموظف المحال إليه المعاملة غير نشط أو غير موجود.';
  END IF;

  v_target_dept := COALESCE(NULLIF(TRIM(COALESCE(p_current_department_code, '')), ''), NULLIF(TRIM(COALESCE(p_origin_department_code, '')), ''), 'general_admin');

  PERFORM set_config('nizam.allow_corr_rpc', 'true', true);

  v_num := 'COR-' || to_char(COALESCE(p_correspondence_date, CURRENT_DATE), 'YYYY') || '-' ||
           lpad(nextval('public.admin_correspondence_number_seq')::text, 4, '0');

  INSERT INTO public.admin_correspondence (
    correspondence_number, correspondence_date, direction, priority, subject, body,
    external_party, reference_no, origin_department_code, current_department_code,
    current_assignee_id, due_date, attachment_path, status, created_by, created_by_name
  ) VALUES (
    v_num,
    COALESCE(p_correspondence_date, CURRENT_DATE),
    COALESCE(p_direction, 'internal'),
    COALESCE(p_priority, 'normal'),
    TRIM(p_subject),
    TRIM(p_body),
    NULLIF(TRIM(COALESCE(p_external_party, '')), ''),
    NULLIF(TRIM(COALESCE(p_reference_no, '')), ''),
    COALESCE(NULLIF(TRIM(COALESCE(p_origin_department_code, '')), ''), 'general_admin'),
    v_target_dept,
    p_current_assignee_id,
    p_due_date,
    NULLIF(TRIM(COALESCE(p_attachment_path, '')), ''),
    CASE WHEN p_current_assignee_id IS NOT NULL THEN 'in_review' ELSE 'open' END,
    auth.uid(),
    v_actor_name
  )
  RETURNING * INTO v_row;

  INSERT INTO public.admin_correspondence_actions (
    correspondence_id, action_no, action_type, from_department_code, to_department_code,
    from_user_id, to_user_id, comment, attachment_path, actor_id, actor_name
  ) VALUES (
    v_row.id,
    1,
    'create',
    v_row.origin_department_code,
    v_row.current_department_code,
    auth.uid(),
    v_row.current_assignee_id,
    'قيد وإنشاء المعاملة الإدارية: ' || v_row.subject,
    v_row.attachment_path,
    auth.uid(),
    v_actor_name
  );

  IF v_row.current_assignee_id IS NOT NULL AND v_row.current_assignee_id <> auth.uid() THEN
    INSERT INTO public.notifications (
      recipient_id, title, body, category, severity, department_code, link_path
    ) VALUES (
      v_row.current_assignee_id,
      'معاملة إدارية محالة إليك (' || v_row.correspondence_number || ')',
      v_row.subject,
      'system',
      CASE WHEN v_row.priority IN ('urgent', 'confidential') THEN 'warning' ELSE 'info' END,
      'general_admin',
      'admin_correspondence'
    );
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    'general_admin.correspondence.create',
    'admin_correspondence',
    v_row.id,
    v_row.origin_department_code,
    jsonb_build_object(
      'correspondence_number', v_row.correspondence_number,
      'priority', v_row.priority,
      'direction', v_row.direction
    )
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.act_on_admin_correspondence(
  p_correspondence_id UUID,
  p_action_type TEXT, -- 'refer' | 'reply' | 'note' | 'close' | 'reopen'
  p_to_department_code TEXT,
  p_to_user_id UUID,
  p_comment TEXT,
  p_attachment_path TEXT DEFAULT NULL
)
RETURNS public.admin_correspondence
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cur public.admin_correspondence;
  v_row public.admin_correspondence;
  v_actor_name TEXT;
  v_next_no INT;
  v_can_act BOOLEAN;
BEGIN
  IF p_action_type NOT IN ('refer', 'reply', 'note', 'close', 'reopen') THEN
    RAISE EXCEPTION 'نوع الإجراء غير صالح.';
  END IF;

  IF COALESCE(TRIM(p_comment), '') = '' THEN
    RAISE EXCEPTION 'يجب كتابة شرح أو تعليق للإجراء.';
  END IF;

  SELECT * INTO v_cur FROM public.admin_correspondence WHERE id = p_correspondence_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'المعاملة الإدارية غير موجودة.';
  END IF;

  v_can_act := public.is_admin()
    OR public.has_permission('general_admin.correspondence.manage')
    OR v_cur.current_assignee_id = auth.uid()
    OR v_cur.created_by = auth.uid();

  IF NOT v_can_act OR NOT public._user_can_read_correspondence(p_correspondence_id, auth.uid()) THEN
    RAISE EXCEPTION 'غير مصرح لك باتخاذ إجراء على هذه المعاملة.';
  END IF;

  IF p_action_type = 'reopen' AND NOT (public.is_admin() OR public.has_permission('general_admin.correspondence.manage')) THEN
    RAISE EXCEPTION 'إعادة فتح المعاملة مقتصرة على المخولين بإدارة المراسلات.';
  END IF;

  IF p_action_type = 'refer' AND p_to_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_to_user_id AND is_active = true
  ) THEN
    RAISE EXCEPTION 'الموظف المحال إليه غير نشط أو غير موجود.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid() AND is_active = true;
  SELECT COALESCE(MAX(action_no), 0) + 1 INTO v_next_no
  FROM public.admin_correspondence_actions WHERE correspondence_id = p_correspondence_id;

  PERFORM set_config('nizam.allow_corr_rpc', 'true', true);

  UPDATE public.admin_correspondence
  SET current_department_code = CASE
        WHEN p_action_type = 'refer' AND NULLIF(TRIM(COALESCE(p_to_department_code, '')), '') IS NOT NULL
          THEN TRIM(p_to_department_code)
        ELSE current_department_code
      END,
      current_assignee_id = CASE
        WHEN p_action_type = 'refer' THEN p_to_user_id
        WHEN p_action_type = 'reopen' THEN COALESCE(p_to_user_id, current_assignee_id)
        ELSE current_assignee_id
      END,
      attachment_path = COALESCE(NULLIF(TRIM(COALESCE(p_attachment_path, '')), ''), attachment_path),
      status = CASE
        WHEN p_action_type = 'refer' THEN 'in_review'
        WHEN p_action_type = 'reply' THEN 'replied'
        WHEN p_action_type = 'close' THEN 'closed'
        WHEN p_action_type = 'reopen' THEN 'open'
        ELSE status
      END,
      closed_by = CASE WHEN p_action_type = 'close' THEN auth.uid() WHEN p_action_type = 'reopen' THEN NULL ELSE closed_by END,
      closed_at = CASE WHEN p_action_type = 'close' THEN now() WHEN p_action_type = 'reopen' THEN NULL ELSE closed_at END
  WHERE id = p_correspondence_id
  RETURNING * INTO v_row;

  INSERT INTO public.admin_correspondence_actions (
    correspondence_id, action_no, action_type, from_department_code, to_department_code,
    from_user_id, to_user_id, comment, attachment_path, actor_id, actor_name
  ) VALUES (
    p_correspondence_id,
    v_next_no,
    p_action_type,
    v_cur.current_department_code,
    v_row.current_department_code,
    auth.uid(),
    CASE WHEN p_action_type = 'refer' THEN p_to_user_id ELSE NULL END,
    TRIM(p_comment),
    NULLIF(TRIM(COALESCE(p_attachment_path, '')), ''),
    auth.uid(),
    v_actor_name
  );

  IF p_action_type = 'refer' AND p_to_user_id IS NOT NULL AND p_to_user_id <> auth.uid() THEN
    INSERT INTO public.notifications (
      recipient_id, title, body, category, severity, department_code, link_path
    ) VALUES (
      p_to_user_id,
      'إحالة معاملة إدارية (' || v_row.correspondence_number || ')',
      v_row.subject || ' — ' || LEFT(TRIM(p_comment), 120),
      'system',
      CASE WHEN v_row.priority IN ('urgent', 'confidential') THEN 'warning' ELSE 'info' END,
      'general_admin',
      'admin_correspondence'
    );
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    'general_admin.correspondence.' || p_action_type,
    'admin_correspondence',
    v_row.id,
    COALESCE(v_row.current_department_code, 'general_admin'),
    jsonb_build_object('correspondence_number', v_row.correspondence_number, 'status', v_row.status)
  );

  RETURN v_row;
END;
$$;

-- ============================================================================
-- 10. Tasks Lifecycle RPCs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_admin_task(
  p_title TEXT,
  p_description TEXT,
  p_priority TEXT,
  p_source_directive_id UUID,
  p_source_correspondence_id UUID,
  p_department_code TEXT,
  p_org_unit_id UUID,
  p_assigned_to_id UUID,
  p_due_date DATE
)
RETURNS public.admin_tasks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_name TEXT;
  v_num TEXT;
  v_row public.admin_tasks;
BEGIN
  IF NOT (public.has_permission('general_admin.tasks.manage') OR public.is_admin()) THEN
    RAISE EXCEPTION 'إسناد المهام الإدارية مقتصر على المخولين بذلك.';
  END IF;

  IF COALESCE(TRIM(p_title), '') = '' THEN
    RAISE EXCEPTION 'عنوان المهمة مطلوب.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_assigned_to_id AND is_active = true) THEN
    RAISE EXCEPTION 'الموظف المكلف بالمهمة غير نشط أو غير موجود.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid() AND is_active = true;
  PERFORM set_config('nizam.allow_task_rpc', 'true', true);

  v_num := 'TSK-' || to_char(CURRENT_DATE, 'YYYY') || '-' ||
           lpad(nextval('public.admin_task_number_seq')::text, 4, '0');

  INSERT INTO public.admin_tasks (
    task_number, title, description, priority, source_directive_id, source_correspondence_id,
    department_code, org_unit_id, assigned_to_id, assigned_by_id, due_date, progress_percent, status
  ) VALUES (
    v_num,
    TRIM(p_title),
    NULLIF(TRIM(COALESCE(p_description, '')), ''),
    COALESCE(p_priority, 'normal'),
    p_source_directive_id,
    p_source_correspondence_id,
    NULLIF(TRIM(COALESCE(p_department_code, '')), ''),
    p_org_unit_id,
    p_assigned_to_id,
    auth.uid(),
    COALESCE(p_due_date, CURRENT_DATE + 7),
    0,
    'assigned'
  )
  RETURNING * INTO v_row;

  INSERT INTO public.admin_task_updates (
    task_id, update_no, update_type, progress_percent, from_status, to_status,
    notes, actor_id, actor_name
  ) VALUES (
    v_row.id, 1, 'status_change', 0, NULL, 'assigned',
    'إنشاء وإسناد المهمة الإدارية: ' || v_row.title, auth.uid(), v_actor_name
  );

  IF v_row.assigned_to_id <> auth.uid() THEN
    INSERT INTO public.notifications (
      recipient_id, title, body, category, severity, department_code, link_path
    ) VALUES (
      v_row.assigned_to_id,
      'مهمة إدارية جديدة (' || v_row.task_number || ')',
      v_row.title || ' — موعد الاستحقاق: ' || v_row.due_date::text,
      'system',
      CASE WHEN v_row.priority IN ('high', 'urgent') THEN 'warning' ELSE 'info' END,
      'general_admin',
      'admin_tasks'
    );
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    'general_admin.task.create',
    'admin_tasks',
    v_row.id,
    COALESCE(v_row.department_code, 'general_admin'),
    jsonb_build_object('task_number', v_row.task_number, 'assigned_to_id', v_row.assigned_to_id, 'due_date', v_row.due_date)
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_admin_task_progress(
  p_task_id UUID,
  p_progress_percent INT,
  p_status TEXT,
  p_notes TEXT,
  p_attachment_path TEXT DEFAULT NULL
)
RETURNS public.admin_tasks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cur public.admin_tasks;
  v_row public.admin_tasks;
  v_actor_name TEXT;
  v_next_no INT;
  v_next_status TEXT;
  v_next_progress INT;
  v_is_manager BOOLEAN;
BEGIN
  SELECT * INTO v_cur FROM public.admin_tasks WHERE id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'المهمة الإدارية غير موجودة.';
  END IF;

  v_is_manager := public.is_admin() OR public.has_permission('general_admin.tasks.manage') OR v_cur.assigned_by_id = auth.uid();

  IF NOT v_is_manager AND v_cur.assigned_to_id <> auth.uid() THEN
    RAISE EXCEPTION 'غير مصرح لك بتحديث هذه المهمة.';
  END IF;

  IF COALESCE(TRIM(p_notes), '') = '' THEN
    RAISE EXCEPTION 'يجب كتابة وصف أو ملاحظة لتحديث المهمة.';
  END IF;

  v_next_status := COALESCE(p_status, v_cur.status);
  v_next_progress := COALESCE(p_progress_percent, v_cur.progress_percent);

  IF v_next_status IN ('completed', 'cancelled') AND NOT v_is_manager THEN
    RAISE EXCEPTION 'اعتماد إكمال المهمة أو إلغاؤها مقتصر على مسند المهمة أو مخولي الإدارة.';
  END IF;

  IF v_cur.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'لا يمكن تعديل مهمة مكتملة أو ملغاة.';
  END IF;

  IF v_next_status = 'submitted_review' AND v_next_progress < 100 THEN
    v_next_progress := 100;
  ELSIF v_next_status = 'completed' THEN
    v_next_progress := 100;
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid() AND is_active = true;
  SELECT COALESCE(MAX(update_no), 0) + 1 INTO v_next_no FROM public.admin_task_updates WHERE task_id = p_task_id;

  PERFORM set_config('nizam.allow_task_rpc', 'true', true);

  UPDATE public.admin_tasks
  SET progress_percent = v_next_progress,
      status = v_next_status,
      completion_notes = CASE WHEN v_next_status IN ('completed', 'submitted_review') THEN TRIM(p_notes) ELSE completion_notes END,
      completed_at = CASE WHEN v_next_status = 'completed' THEN now() ELSE completed_at END,
      reviewed_by = CASE WHEN v_next_status IN ('completed', 'cancelled') THEN auth.uid() ELSE reviewed_by END,
      reviewed_at = CASE WHEN v_next_status IN ('completed', 'cancelled') THEN now() ELSE reviewed_at END
  WHERE id = p_task_id
  RETURNING * INTO v_row;

  INSERT INTO public.admin_task_updates (
    task_id, update_no, update_type, progress_percent, from_status, to_status,
    notes, attachment_path, actor_id, actor_name
  ) VALUES (
    p_task_id,
    v_next_no,
    CASE WHEN v_next_status IN ('completed', 'cancelled') THEN 'review' WHEN v_next_status <> v_cur.status THEN 'status_change' ELSE 'progress' END,
    v_row.progress_percent,
    v_cur.status,
    v_row.status,
    TRIM(p_notes),
    NULLIF(TRIM(COALESCE(p_attachment_path, '')), ''),
    auth.uid(),
    v_actor_name
  );

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, department_code, details)
  VALUES (
    auth.uid(),
    'general_admin.task.' || v_row.status,
    'admin_tasks',
    v_row.id,
    COALESCE(v_row.department_code, 'general_admin'),
    jsonb_build_object('task_number', v_row.task_number, 'progress', v_row.progress_percent, 'status', v_row.status)
  );

  RETURN v_row;
END;
$$;

-- ============================================================================
-- 11. Analytical & Unified Queue RPCs (Strictly Real Active Phases 2.1..2.5 + 2.8)
--     NO Phase 2.6 housing ops & NO Phase 2.7 journal_entries!
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_unified_pending_approvals(
  p_department_code TEXT DEFAULT NULL,
  p_only_overdue BOOLEAN DEFAULT false
)
RETURNS TABLE (
  doc_id UUID,
  doc_type TEXT,
  doc_type_ar TEXT,
  doc_number TEXT,
  department_code TEXT,
  department_name_ar TEXT,
  title TEXT,
  status TEXT,
  created_by_name TEXT,
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ,
  hours_pending NUMERIC,
  sla_hours INT,
  is_overdue BOOLEAN,
  target_page_key TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sla_hours INT := 48;
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() IS NULL THEN
    RAISE EXCEPTION 'يلزم تسجيل الدخول بحساب نشط.';
  END IF;

  SELECT COALESCE(approval_sla_hours, 48) INTO v_sla_hours
  FROM public.camp_admin_settings WHERE singleton_key = true LIMIT 1;

  RETURN QUERY
  WITH raw_docs AS (
    -- 1. Stock Receipts (Phase 2.1, excluding Produce Intakes & Tanker Receipts wrappers)
    SELECT
      sr.id AS doc_id,
      'stock_receipts'::text AS doc_type,
      'سند استلام مخزني'::text AS doc_type_ar,
      sr.receipt_number AS doc_number,
      CASE w.warehouse_type
        WHEN 'general' THEN 'warehouses'
        WHEN 'maintenance' THEN 'warehouses'
        ELSE w.warehouse_type
      END AS department_code,
      sr.source_name AS title,
      sr.status,
      sr.created_by_name,
      COALESCE(sr.submitted_at, sr.created_at) AS submitted_at,
      sr.created_at,
      'stock_receipts'::text AS target_page_key
    FROM public.stock_receipts sr
    JOIN public.warehouses w ON w.id = sr.warehouse_id
    WHERE sr.status IN ('pending_approval', 'approved')
      AND (public.has_permission('inventory.receipts.view') OR public.is_admin())
      AND NOT EXISTS (SELECT 1 FROM public.produce_daily_intakes pdi WHERE pdi.linked_stock_receipt_id = sr.id)
      AND NOT EXISTS (SELECT 1 FROM public.fuel_tanker_receipts ftr WHERE ftr.linked_stock_receipt_id = sr.id)

    UNION ALL

    -- 2. Stock Issues (Phase 2.2, excluding Fuel Dispensing Order wrappers)
    SELECT
      si.id,
      'stock_issues'::text,
      'سند صرف مخزني'::text,
      si.issue_number,
      COALESCE(
        si.department_code,
        CASE w.warehouse_type WHEN 'general' THEN 'warehouses' WHEN 'maintenance' THEN 'warehouses' ELSE w.warehouse_type END
      ),
      si.beneficiary_name || ' — ' || si.issue_reason,
      si.status,
      si.created_by_name,
      COALESCE(si.submitted_at, si.created_at),
      si.created_at,
      'stock_issues'::text
    FROM public.stock_issues si
    JOIN public.warehouses w ON w.id = si.warehouse_id
    WHERE si.status IN ('pending_approval', 'approved')
      AND (public.has_permission('inventory.issues.view') OR public.is_admin())
      AND NOT EXISTS (SELECT 1 FROM public.fuel_dispensing_orders fdo WHERE fdo.linked_stock_issue_id = si.id)

    UNION ALL

    -- 3. Stock Transfers (Phase 2.2)
    SELECT
      st.id,
      'stock_transfers'::text,
      'تحويل بين المستودعات'::text,
      st.transfer_number,
      CASE fw.warehouse_type WHEN 'general' THEN 'warehouses' WHEN 'maintenance' THEN 'warehouses' ELSE fw.warehouse_type END,
      'من ' || fw.name_ar || ' إلى ' || tw.name_ar,
      st.status,
      st.created_by_name,
      COALESCE(st.submitted_at, st.created_at),
      st.created_at,
      'stock_transfers'::text
    FROM public.stock_transfers st
    JOIN public.warehouses fw ON fw.id = st.from_warehouse_id
    JOIN public.warehouses tw ON tw.id = st.to_warehouse_id
    WHERE st.status IN ('pending_approval', 'approved')
      AND (public.has_permission('inventory.transfers.view') OR public.is_admin())

    UNION ALL

    -- 4. Stock Counts (Phase 2.2)
    SELECT
      sc.id,
      'stock_counts'::text,
      'محضر جرد مخزني'::text,
      sc.count_number,
      CASE w.warehouse_type WHEN 'general' THEN 'warehouses' WHEN 'maintenance' THEN 'warehouses' ELSE w.warehouse_type END,
      'جرد مستودع ' || w.name_ar,
      sc.status,
      sc.created_by_name,
      COALESCE(sc.submitted_at, sc.created_at),
      sc.created_at,
      'stock_counts'::text
    FROM public.stock_counts sc
    JOIN public.warehouses w ON w.id = sc.warehouse_id
    WHERE sc.status IN ('pending_approval', 'approved')
      AND (public.has_permission('inventory.counts.view') OR public.is_admin())

    UNION ALL

    -- 5. Missions Deliveries (Phase 2.3)
    SELECT
      tkd.id,
      'missions_deliveries'::text,
      'تسليم مهمات لمتدرب'::text,
      tkd.delivery_number,
      'missions'::text,
      'تسليم عهدة: ' || t.full_name,
      tkd.status,
      tkd.created_by_name,
      COALESCE(tkd.submitted_at, tkd.created_at),
      tkd.created_at,
      'missions_deliveries'::text
    FROM public.trainee_kit_deliveries tkd
    JOIN public.trainees t ON t.id = tkd.trainee_id
    WHERE tkd.status IN ('pending_approval', 'approved')
      AND (public.has_permission('missions.deliveries.view') OR public.is_admin())

    UNION ALL

    -- 6. Missions Exchanges (Phase 2.3)
    SELECT
      tke.id,
      'missions_exchanges'::text,
      'استبدال مهمات'::text,
      tke.exchange_number,
      'missions'::text,
      'استبدال عهدة: ' || t.full_name,
      tke.status,
      tke.created_by_name,
      COALESCE(tke.submitted_at, tke.created_at),
      tke.created_at,
      'missions_exchanges'::text
    FROM public.trainee_kit_exchanges tke
    JOIN public.trainees t ON t.id = tke.trainee_id
    WHERE tke.status IN ('pending_approval', 'approved')
      AND (public.has_permission('missions.exchanges.view') OR public.is_admin())

    UNION ALL

    -- 7. Missions Returns (Phase 2.3)
    SELECT
      tkr.id,
      'missions_returns'::text,
      'استرجاع وإخلاء عهدة'::text,
      tkr.return_number,
      'missions'::text,
      'إخلاء عهدة: ' || t.full_name,
      tkr.status,
      tkr.created_by_name,
      COALESCE(tkr.submitted_at, tkr.created_at),
      tkr.created_at,
      'missions_returns'::text
    FROM public.trainee_kit_returns tkr
    JOIN public.trainees t ON t.id = tkr.trainee_id
    WHERE tkr.status IN ('pending_approval', 'approved')
      AND (public.has_permission('missions.returns.view') OR public.is_admin())

    UNION ALL

    -- 8. Missions Damage/Loss (Phase 2.3)
    SELECT
      kdl.id,
      'missions_damage_loss'::text,
      'محضر تالف أو مفقود'::text,
      kdl.report_number,
      'missions'::text,
      kdl.reason,
      kdl.status,
      kdl.created_by_name,
      COALESCE(kdl.submitted_at, kdl.created_at),
      kdl.created_at,
      'missions_damage_loss'::text
    FROM public.kit_damage_loss_reports kdl
    WHERE kdl.status IN ('pending_approval', 'approved')
      AND (public.has_permission('missions.damage_loss.view') OR public.is_admin())

    UNION ALL

    -- 9. Catering Supply Requests (Phase 2.4 — terminal status is approved)
    SELECT
      csr.id,
      'catering_requests'::text,
      'طلب تموين غذائي'::text,
      csr.request_number,
      'catering'::text,
      csr.beneficiary_name || ' (' || csr.trainees_count || ' متدرب)',
      csr.status,
      csr.created_by_name,
      COALESCE(csr.submitted_at, csr.created_at),
      csr.created_at,
      'catering_requests'::text
    FROM public.catering_supply_requests csr
    WHERE csr.status = 'pending_approval'
      AND (public.has_permission('catering.requests.view') OR public.is_admin())

    UNION ALL

    -- 10. Catering Consumption Logs (Phase 2.4)
    SELECT
      ccl.id,
      'catering_consumption'::text,
      'محضر استهلاك المطبخ'::text,
      ccl.consumption_number,
      'catering'::text,
      'استهلاك وجبة (' || ccl.kitchen_supervisor_name || ')',
      ccl.status,
      ccl.created_by_name,
      COALESCE(ccl.submitted_at, ccl.created_at),
      ccl.created_at,
      'catering_consumption'::text
    FROM public.catering_consumption_logs ccl
    WHERE ccl.status IN ('pending_approval', 'approved')
      AND (public.has_permission('catering.consumption.view') OR public.is_admin())

    UNION ALL

    -- 11. Vegetables Daily Intakes (Phase 2.4)
    SELECT
      pdi.id,
      'vegetables_intakes'::text,
      'استلام وفرز خضار'::text,
      pdi.intake_number,
      'vegetables'::text,
      'توريد: ' || pdi.supplier_name,
      pdi.status,
      pdi.created_by_name,
      COALESCE(pdi.submitted_at, pdi.created_at),
      pdi.created_at,
      'vegetables_intakes'::text
    FROM public.produce_daily_intakes pdi
    WHERE pdi.status IN ('pending_approval', 'approved')
      AND (public.has_permission('vegetables.intakes.view') OR public.is_admin())

    UNION ALL

    -- 12. Vegetables Kitchen Distributions (Phase 2.4)
    SELECT
      pkd.id,
      'vegetables_distributions'::text,
      'توزيع خضار للمطبخ'::text,
      pkd.distribution_number,
      'vegetables'::text,
      pkd.target_kitchen_section || ' — ' || pkd.recipient_name,
      pkd.status,
      pkd.created_by_name,
      COALESCE(pkd.submitted_at, pkd.created_at),
      pkd.created_at,
      'vegetables_distributions'::text
    FROM public.produce_kitchen_distributions pkd
    WHERE pkd.status IN ('pending_approval', 'approved')
      AND (public.has_permission('vegetables.distributions.view') OR public.is_admin())

    UNION ALL

    -- 13. Vegetables Spoilage Reports (Phase 2.4)
    SELECT
      psr.id,
      'vegetables_spoilage'::text,
      'محضر تالف وهالك خضار'::text,
      psr.spoilage_number,
      'vegetables'::text,
      psr.cause_details,
      psr.status,
      psr.created_by_name,
      COALESCE(psr.submitted_at, psr.created_at),
      psr.created_at,
      'vegetables_spoilage'::text
    FROM public.produce_spoilage_reports psr
    WHERE psr.status IN ('pending_approval', 'approved')
      AND (public.has_permission('vegetables.spoilage.view') OR public.is_admin())

    UNION ALL

    -- 14. Fuel Tanker Receipts (Phase 2.5)
    SELECT
      ftr.id,
      'fuel_tanker_receipts'::text,
      'استلام صهريج وقود'::text,
      ftr.receipt_number,
      'fuel'::text,
      'صهريج: ' || ftr.supplier_name || ' (' || ROUND(ftr.quantity_liters, 0) || ' لتر)',
      ftr.status,
      ftr.created_by_name,
      COALESCE(ftr.submitted_at, ftr.created_at),
      ftr.created_at,
      'fuel_tanker_receipts'::text
    FROM public.fuel_tanker_receipts ftr
    WHERE ftr.status IN ('pending_approval', 'approved')
      AND (public.has_permission('fuel.tanker_receipts.view') OR public.is_admin())

    UNION ALL

    -- 15. Fuel Dispensing Orders (Phase 2.5)
    SELECT
      fdo.id,
      'fuel_dispensing'::text,
      'أمر صرف محروقات'::text,
      fdo.order_number,
      'fuel'::text,
      'صرف محروقات (' || ROUND(fdo.total_liters, 0) || ' لتر)',
      fdo.status,
      fdo.created_by_name,
      COALESCE(fdo.submitted_at, fdo.created_at),
      fdo.created_at,
      'fuel_dispensing'::text
    FROM public.fuel_dispensing_orders fdo
    WHERE fdo.status IN ('pending_approval', 'approved')
      AND (public.has_permission('fuel.dispensing.view') OR public.is_admin())

    UNION ALL

    -- 16. Admin Directives (Phase 2.8)
    SELECT
      ad.id,
      'admin_directives'::text,
      'قرار / تعميم إداري'::text,
      ad.directive_number,
      'general_admin'::text,
      ad.title,
      ad.status,
      ad.created_by_name,
      COALESCE(ad.submitted_at, ad.created_at),
      ad.created_at,
      'admin_directives'::text
    FROM public.admin_directives ad
    WHERE ad.status IN ('pending_approval', 'approved')
      AND (public.has_permission('general_admin.directives.view') OR public.has_permission('general_admin.directives.approve') OR public.is_admin())

    UNION ALL

    -- 17. Legacy / General Approval Requests (Phase 1)
    SELECT
      ar.id,
      'approval_requests'::text,
      'طلب اعتماد إداري'::text,
      ar.request_number,
      ar.department_code,
      ar.title,
      'pending_approval'::text,
      COALESCE(p.full_name, 'موظف'),
      ar.created_at,
      ar.created_at,
      ar.department_code
    FROM public.approval_requests ar
    LEFT JOIN public.profiles p ON p.id = ar.requested_by
    WHERE ar.status = 'pending'
      AND (
        public.is_admin()
        OR ar.requested_by = auth.uid()
        OR public.has_permission('approvals.decide')
      )
  )
  SELECT
    r.doc_id,
    r.doc_type,
    r.doc_type_ar,
    r.doc_number,
    r.department_code,
    COALESCE(d.name_ar, r.department_code) AS department_name_ar,
    r.title,
    r.status,
    r.created_by_name,
    r.submitted_at,
    r.created_at,
    ROUND((EXTRACT(EPOCH FROM (now() - r.submitted_at)) / 3600.0)::numeric, 1) AS hours_pending,
    v_sla_hours AS sla_hours,
    (EXTRACT(EPOCH FROM (now() - r.submitted_at)) / 3600.0 > v_sla_hours) AS is_overdue,
    r.target_page_key
  FROM raw_docs r
  LEFT JOIN public.departments d ON d.code = r.department_code
  WHERE (p_department_code IS NULL OR r.department_code = p_department_code)
    AND (
      NOT COALESCE(p_only_overdue, false)
      OR (EXTRACT(EPOCH FROM (now() - r.submitted_at)) / 3600.0 > v_sla_hours)
    )
  ORDER BY (EXTRACT(EPOCH FROM (now() - r.submitted_at)) / 3600.0 > v_sla_hours) DESC, r.submitted_at ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpt_department_performance(
  p_date_from DATE DEFAULT NULL,
  p_date_to DATE DEFAULT NULL
)
RETURNS TABLE (
  department_code TEXT,
  department_name_ar TEXT,
  active_users_count BIGINT,
  created_docs_count BIGINT,
  approved_docs_count BIGINT,
  posted_docs_count BIGINT,
  rejected_docs_count BIGINT,
  overdue_pending_docs_count BIGINT,
  avg_approval_hours NUMERIC,
  tasks_completed_count BIGINT,
  tasks_overdue_count BIGINT,
  correspondence_open_count BIGINT,
  correspondence_closed_count BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sla_hours INT := 48;
  v_from TIMESTAMPTZ := CASE WHEN p_date_from IS NOT NULL THEN p_date_from::timestamptz ELSE NULL END;
  v_to TIMESTAMPTZ := CASE WHEN p_date_to IS NOT NULL THEN (p_date_to + 1)::timestamptz ELSE NULL END;
BEGIN
  IF NOT (
    public.has_permission('general_admin.reports.view')
    OR public.has_permission('general_admin.dashboard.view')
    OR public.is_admin()
  ) THEN
    RAISE EXCEPTION 'غير مصرح لك بعرض تقارير كفاءة الأقسام.';
  END IF;

  SELECT COALESCE(approval_sla_hours, 48) INTO v_sla_hours
  FROM public.camp_admin_settings WHERE singleton_key = true LIMIT 1;

  RETURN QUERY
  WITH op_docs AS (
    -- Stock Receipts (excluding linked produce & fuel wrappers)
    SELECT
      CASE w.warehouse_type WHEN 'general' THEN 'warehouses' WHEN 'maintenance' THEN 'warehouses' ELSE w.warehouse_type END AS dept,
      sr.status, sr.submitted_at, sr.approved_at, sr.created_at
    FROM public.stock_receipts sr
    JOIN public.warehouses w ON w.id = sr.warehouse_id
    WHERE NOT EXISTS (SELECT 1 FROM public.produce_daily_intakes pdi WHERE pdi.linked_stock_receipt_id = sr.id)
      AND NOT EXISTS (SELECT 1 FROM public.fuel_tanker_receipts ftr WHERE ftr.linked_stock_receipt_id = sr.id)

    UNION ALL
    -- Stock Issues (excluding linked fuel dispensing orders)
    SELECT
      COALESCE(si.department_code, CASE w.warehouse_type WHEN 'general' THEN 'warehouses' WHEN 'maintenance' THEN 'warehouses' ELSE w.warehouse_type END),
      si.status, si.submitted_at, si.approved_at, si.created_at
    FROM public.stock_issues si
    JOIN public.warehouses w ON w.id = si.warehouse_id
    WHERE NOT EXISTS (SELECT 1 FROM public.fuel_dispensing_orders fdo WHERE fdo.linked_stock_issue_id = si.id)

    UNION ALL
    -- Stock Transfers
    SELECT
      CASE w.warehouse_type WHEN 'general' THEN 'warehouses' WHEN 'maintenance' THEN 'warehouses' ELSE w.warehouse_type END,
      st.status, st.submitted_at, st.approved_at, st.created_at
    FROM public.stock_transfers st
    JOIN public.warehouses w ON w.id = st.from_warehouse_id

    UNION ALL
    -- Stock Counts
    SELECT
      CASE w.warehouse_type WHEN 'general' THEN 'warehouses' WHEN 'maintenance' THEN 'warehouses' ELSE w.warehouse_type END,
      sc.status, sc.submitted_at, sc.approved_at, sc.created_at
    FROM public.stock_counts sc
    JOIN public.warehouses w ON w.id = sc.warehouse_id

    UNION ALL
    -- Phase 2.3 Missions
    SELECT 'missions'::text, status, submitted_at, approved_at, created_at FROM public.trainee_kit_deliveries
    UNION ALL
    SELECT 'missions'::text, status, submitted_at, approved_at, created_at FROM public.trainee_kit_exchanges
    UNION ALL
    SELECT 'missions'::text, status, submitted_at, approved_at, created_at FROM public.trainee_kit_returns
    UNION ALL
    SELECT 'missions'::text, status, submitted_at, approved_at, created_at FROM public.kit_damage_loss_reports

    UNION ALL
    -- Phase 2.4 Catering (supply requests terminate at 'approved'; map as posted/executed equivalent? keep approved & count in approved_docs_count + posted_docs_count when approved)
    SELECT 'catering'::text, CASE WHEN status = 'approved' THEN 'posted' ELSE status END, submitted_at, approved_at, created_at
    FROM public.catering_supply_requests
    UNION ALL
    SELECT 'catering'::text, status, submitted_at, approved_at, created_at FROM public.catering_consumption_logs

    UNION ALL
    -- Phase 2.4 Vegetables
    SELECT 'vegetables'::text, status, submitted_at, approved_at, created_at FROM public.produce_daily_intakes
    UNION ALL
    SELECT 'vegetables'::text, status, submitted_at, approved_at, created_at FROM public.produce_kitchen_distributions
    UNION ALL
    SELECT 'vegetables'::text, status, submitted_at, approved_at, created_at FROM public.produce_spoilage_reports

    UNION ALL
    -- Phase 2.5 Fuel
    SELECT 'fuel'::text, status, submitted_at, approved_at, created_at FROM public.fuel_tanker_receipts
    UNION ALL
    SELECT 'fuel'::text, status, submitted_at, approved_at, created_at FROM public.fuel_dispensing_orders

    UNION ALL
    -- Phase 2.8 General Admin Directives
    SELECT
      issuing_department_code,
      CASE WHEN status IN ('published', 'archived') THEN 'posted' ELSE status END,
      submitted_at, approved_at, created_at
    FROM public.admin_directives
  ),
  filtered_docs AS (
    SELECT * FROM op_docs
    WHERE (v_from IS NULL OR created_at >= v_from)
      AND (v_to IS NULL OR created_at < v_to)
  ),
  doc_agg AS (
    SELECT
      dept,
      COUNT(*)::bigint AS created_docs_count,
      COUNT(*) FILTER (WHERE status IN ('approved', 'posted') OR approved_at IS NOT NULL)::bigint AS approved_docs_count,
      COUNT(*) FILTER (WHERE status = 'posted')::bigint AS posted_docs_count,
      COUNT(*) FILTER (WHERE status = 'rejected')::bigint AS rejected_docs_count,
      COUNT(*) FILTER (
        WHERE status = 'pending_approval'
          AND EXTRACT(EPOCH FROM (now() - COALESCE(submitted_at, created_at))) / 3600.0 > v_sla_hours
      )::bigint AS overdue_pending_docs_count,
      ROUND(
        AVG(EXTRACT(EPOCH FROM (approved_at - submitted_at)) / 3600.0)
        FILTER (WHERE approved_at IS NOT NULL AND submitted_at IS NOT NULL AND approved_at >= submitted_at)::numeric,
        1
      ) AS avg_approval_hours
    FROM filtered_docs
    GROUP BY dept
  ),
  user_agg AS (
    SELECT d.code AS dept, COUNT(DISTINCT u_id)::bigint AS active_users_count
    FROM public.departments d
    LEFT JOIN (
      SELECT p.department_id AS dept_id, p.id AS u_id FROM public.profiles p WHERE p.is_active = true AND p.department_id IS NOT NULL
      UNION
      SELECT uoa.department_id AS dept_id, uoa.profile_id AS u_id
      FROM public.user_org_assignments uoa
      JOIN public.profiles p2 ON p2.id = uoa.profile_id AND p2.is_active = true
      WHERE uoa.is_active = true
    ) u ON u.dept_id = d.id
    GROUP BY d.code
  ),
  task_agg AS (
    SELECT
      COALESCE(department_code, 'general_admin') AS dept,
      COUNT(*) FILTER (WHERE status = 'completed')::bigint AS tasks_completed_count,
      COUNT(*) FILTER (WHERE status IN ('assigned', 'in_progress', 'submitted_review') AND due_date < CURRENT_DATE)::bigint AS tasks_overdue_count
    FROM public.admin_tasks
    WHERE (v_from IS NULL OR created_at >= v_from)
      AND (v_to IS NULL OR created_at < v_to)
    GROUP BY COALESCE(department_code, 'general_admin')
  ),
  corr_agg AS (
    SELECT
      COALESCE(current_department_code, origin_department_code, 'general_admin') AS dept,
      COUNT(*) FILTER (WHERE status IN ('open', 'in_review', 'replied'))::bigint AS correspondence_open_count,
      COUNT(*) FILTER (WHERE status IN ('closed', 'archived'))::bigint AS correspondence_closed_count
    FROM public.admin_correspondence
    WHERE (v_from IS NULL OR created_at >= v_from)
      AND (v_to IS NULL OR created_at < v_to)
    GROUP BY COALESCE(current_department_code, origin_department_code, 'general_admin')
  )
  SELECT
    d.code AS department_code,
    d.name_ar AS department_name_ar,
    COALESCE(ua.active_users_count, 0) AS active_users_count,
    COALESCE(da.created_docs_count, 0) AS created_docs_count,
    COALESCE(da.approved_docs_count, 0) AS approved_docs_count,
    COALESCE(da.posted_docs_count, 0) AS posted_docs_count,
    COALESCE(da.rejected_docs_count, 0) AS rejected_docs_count,
    COALESCE(da.overdue_pending_docs_count, 0) AS overdue_pending_docs_count,
    da.avg_approval_hours,
    COALESCE(ta.tasks_completed_count, 0) AS tasks_completed_count,
    COALESCE(ta.tasks_overdue_count, 0) AS tasks_overdue_count,
    COALESCE(ca.correspondence_open_count, 0) AS correspondence_open_count,
    COALESCE(ca.correspondence_closed_count, 0) AS correspondence_closed_count
  FROM public.departments d
  LEFT JOIN user_agg ua ON ua.dept = d.code
  LEFT JOIN doc_agg da ON da.dept = d.code
  LEFT JOIN task_agg ta ON ta.dept = d.code
  LEFT JOIN corr_agg ca ON ca.dept = d.code
  ORDER BY d.sort_order ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpt_directive_compliance()
RETURNS TABLE (
  directive_id UUID,
  directive_number TEXT,
  title TEXT,
  directive_type TEXT,
  priority TEXT,
  status TEXT,
  requires_acknowledgment BOOLEAN,
  published_at TIMESTAMPTZ,
  targeted_users_count BIGINT,
  read_count BIGINT,
  acknowledged_count BIGINT,
  compliance_percent NUMERIC
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT (
    public.has_permission('general_admin.reports.view')
    OR public.has_permission('general_admin.directives.approve')
    OR public.is_admin()
  ) THEN
    RAISE EXCEPTION 'غير مصرح لك بعرض تقارير الالتزام بالقرارات الإدارية.';
  END IF;

  RETURN QUERY
  WITH target_users AS (
    SELECT
      d.id AS directive_id,
      prof.id AS user_id
    FROM public.admin_directives d
    JOIN public.profiles prof ON prof.is_active = true
    WHERE d.status IN ('published', 'archived')
      AND (
        NOT EXISTS (SELECT 1 FROM public.admin_directive_targets t0 WHERE t0.directive_id = d.id)
        OR EXISTS (
          SELECT 1 FROM public.admin_directive_targets t
          WHERE t.directive_id = d.id
            AND (
              t.target_type = 'all'
              OR (t.target_type = 'user' AND t.user_id = prof.id)
              OR (t.target_type = 'role' AND t.role_code = prof.role_code)
              OR (
                t.target_type = 'department'
                AND (
                  prof.department_id IN (SELECT id FROM public.departments WHERE code = t.department_code)
                  OR EXISTS (
                    SELECT 1 FROM public.user_org_assignments uoa
                    JOIN public.departments dept ON dept.id = uoa.department_id
                    WHERE uoa.profile_id = prof.id AND uoa.is_active = true AND dept.code = t.department_code
                  )
                )
              )
              OR (
                t.target_type = 'org_unit'
                AND EXISTS (
                  SELECT 1 FROM public.user_org_assignments uoa
                  WHERE uoa.profile_id = prof.id AND uoa.is_active = true AND uoa.org_unit_id = t.org_unit_id
                )
              )
            )
        )
      )
  )
  SELECT
    d.id AS directive_id,
    d.directive_number,
    d.title,
    d.directive_type,
    d.priority,
    d.status,
    d.requires_acknowledgment,
    d.published_at,
    COUNT(DISTINCT tu.user_id)::bigint AS targeted_users_count,
    COUNT(DISTINCT CASE WHEN ack.read_at IS NOT NULL THEN ack.user_id END)::bigint AS read_count,
    COUNT(DISTINCT CASE WHEN ack.acknowledged_at IS NOT NULL THEN ack.user_id END)::bigint AS acknowledged_count,
    CASE
      WHEN COUNT(DISTINCT tu.user_id) = 0 THEN 0::numeric
      ELSE ROUND(
        (COUNT(DISTINCT CASE WHEN ack.acknowledged_at IS NOT NULL THEN ack.user_id END)::numeric * 100.0)
        / COUNT(DISTINCT tu.user_id)::numeric,
        1
      )
    END AS compliance_percent
  FROM public.admin_directives d
  LEFT JOIN target_users tu ON tu.directive_id = d.id
  LEFT JOIN public.admin_directive_acknowledgments ack
    ON ack.directive_id = d.id AND ack.user_id = tu.user_id
  WHERE d.status IN ('published', 'archived')
  GROUP BY d.id, d.directive_number, d.title, d.directive_type, d.priority, d.status, d.requires_acknowledgment, d.published_at
  ORDER BY d.published_at DESC NULLS LAST;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_executive_overview()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pending_count INT := 0;
  v_overdue_pending INT := 0;
  v_active_users INT := 0;
  v_org_units_count INT := 0;
  v_active_delegations INT := 0;
  v_published_directives INT := 0;
  v_open_correspondence INT := 0;
  v_open_tasks INT := 0;
  v_overdue_tasks INT := 0;
BEGIN
  IF NOT (
    public.has_permission('general_admin.dashboard.view')
    OR public.has_permission('dashboard.view')
    OR public.is_admin()
  ) THEN
    RAISE EXCEPTION 'غير مصرح لك بعرض المؤشرات التنفيذية للإدارة العامة.';
  END IF;

  SELECT COUNT(*)::int, COUNT(*) FILTER (WHERE is_overdue)::int
  INTO v_pending_count, v_overdue_pending
  FROM public.get_unified_pending_approvals(NULL, false);

  SELECT COUNT(*)::int INTO v_active_users FROM public.profiles WHERE is_active = true;
  SELECT COUNT(*)::int INTO v_org_units_count FROM public.org_units WHERE is_active = true;
  SELECT COUNT(*)::int INTO v_active_delegations
  FROM public.admin_delegations
  WHERE status = 'active' AND now() BETWEEN starts_at AND ends_at;

  SELECT COUNT(*)::int INTO v_published_directives
  FROM public.admin_directives WHERE status = 'published';

  SELECT COUNT(*)::int INTO v_open_correspondence
  FROM public.admin_correspondence WHERE status IN ('open', 'in_review', 'replied');

  SELECT
    COUNT(*) FILTER (WHERE status IN ('assigned', 'in_progress', 'submitted_review'))::int,
    COUNT(*) FILTER (WHERE status IN ('assigned', 'in_progress', 'submitted_review') AND due_date < CURRENT_DATE)::int
  INTO v_open_tasks, v_overdue_tasks
  FROM public.admin_tasks;

  RETURN jsonb_build_object(
    'pending_approvals_count', v_pending_count,
    'overdue_approvals_count', v_overdue_pending,
    'active_users_count', v_active_users,
    'active_org_units_count', v_org_units_count,
    'active_delegations_count', v_active_delegations,
    'published_directives_count', v_published_directives,
    'open_correspondence_count', v_open_correspondence,
    'open_tasks_count', v_open_tasks,
    'overdue_tasks_count', v_overdue_tasks
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.search_audit_logs(
  p_date_from DATE DEFAULT NULL,
  p_date_to DATE DEFAULT NULL,
  p_department_code TEXT DEFAULT NULL,
  p_role_code TEXT DEFAULT NULL,
  p_action_prefix TEXT DEFAULT NULL,
  p_search TEXT DEFAULT NULL,
  p_limit INT DEFAULT 200
)
RETURNS TABLE (
  id UUID,
  actor_id UUID,
  actor_name TEXT,
  actor_role TEXT,
  action TEXT,
  entity_type TEXT,
  entity_id UUID,
  department_code TEXT,
  details JSONB,
  ip_address TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_q TEXT := NULLIF(LOWER(TRIM(COALESCE(p_search, ''))), '');
  v_lim INT := LEAST(GREATEST(COALESCE(p_limit, 200), 1), 500);
BEGIN
  IF NOT (public.has_permission('audit.view') OR public.is_admin()) THEN
    RAISE EXCEPTION 'الاطلاع على سجل التدقيق مقتصر على المخولين بذلك.';
  END IF;

  RETURN QUERY
  SELECT
    al.id,
    al.actor_id,
    al.actor_name,
    al.actor_role,
    al.action,
    al.entity_type,
    al.entity_id,
    al.department_code,
    al.details,
    al.ip_address,
    al.created_at
  FROM public.audit_logs al
  WHERE (p_date_from IS NULL OR al.created_at >= p_date_from::timestamptz)
    AND (p_date_to IS NULL OR al.created_at < (p_date_to + 1)::timestamptz)
    AND (p_department_code IS NULL OR al.department_code = p_department_code)
    AND (p_role_code IS NULL OR al.actor_role = p_role_code)
    AND (p_action_prefix IS NULL OR al.action ILIKE p_action_prefix || '%')
    AND (
      v_q IS NULL
      OR LOWER(COALESCE(al.actor_name, '')) LIKE '%' || v_q || '%'
      OR LOWER(al.action) LIKE '%' || v_q || '%'
      OR LOWER(al.entity_type) LIKE '%' || v_q || '%'
    )
  ORDER BY al.created_at DESC
  LIMIT v_lim;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_all_notifications_read()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INT := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'يلزم تسجيل الدخول.';
  END IF;

  UPDATE public.notifications
  SET is_read = true,
      read_at = now()
  WHERE recipient_id = auth.uid()
    AND is_read = false;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_admin_document_attachment(
  p_entity_type TEXT, -- 'directive' | 'correspondence'
  p_entity_id UUID,
  p_attachment_path TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_path TEXT := NULLIF(TRIM(COALESCE(p_attachment_path, '')), '');
  v_dir public.admin_directives;
  v_corr public.admin_correspondence;
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() IS NULL THEN
    RAISE EXCEPTION 'يلزم تسجيل الدخول.';
  END IF;

  IF v_clean_path IS NULL THEN
    RAISE EXCEPTION 'مسار المرفق غير صالح.';
  END IF;

  IF p_entity_type = 'directive' THEN
    IF v_clean_path NOT LIKE 'departments/general_admin/directives/' || p_entity_id::text || '/%' THEN
      RAISE EXCEPTION 'مسار مرفق القرار يجب أن يكون ضمن مجلد القرار المخصص.';
    END IF;
    SELECT * INTO v_dir FROM public.admin_directives WHERE id = p_entity_id FOR UPDATE;
    IF NOT FOUND OR v_dir.status NOT IN ('draft', 'rejected') THEN
      RAISE EXCEPTION 'يمكن إرفاق المستندات في حالة المسودة أو المرفوض فقط.';
    END IF;
    IF v_dir.created_by <> auth.uid() AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'غير مصرح لك بتعديل مرفق هذا القرار.';
    END IF;
    PERFORM set_config('nizam.allow_directive_rpc', 'true', true);
    UPDATE public.admin_directives SET attachment_path = v_clean_path WHERE id = p_entity_id;
    RETURN true;
  ELSIF p_entity_type = 'correspondence' THEN
    IF v_clean_path NOT LIKE 'departments/general_admin/correspondence/' || p_entity_id::text || '/%' THEN
      RAISE EXCEPTION 'مسار مرفق المعاملة يجب أن يكون ضمن مجلد المعاملة المخصص.';
    END IF;
    SELECT * INTO v_corr FROM public.admin_correspondence WHERE id = p_entity_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'المعاملة غير موجودة.';
    END IF;
    IF NOT (public.is_admin() OR v_corr.created_by = auth.uid() OR v_corr.current_assignee_id = auth.uid()) THEN
      RAISE EXCEPTION 'غير مصرح لك بتعديل مرفق هذه المعاملة.';
    END IF;
    PERFORM set_config('nizam.allow_corr_rpc', 'true', true);
    UPDATE public.admin_correspondence SET attachment_path = v_clean_path WHERE id = p_entity_id;
    RETURN true;
  ELSE
    RAISE EXCEPTION 'نوع الكيان غير مدعوم للمرفق.';
  END IF;
END;
$$;

-- ============================================================================
-- 12. Row Level Security (RLS) on All 11 Tables + Least-Privilege Grants
-- ============================================================================
ALTER TABLE public.camp_admin_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_org_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_delegations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_directives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_directive_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_directive_acknowledgments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_correspondence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_correspondence_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_task_updates ENABLE ROW LEVEL SECURITY;

-- 12.1 camp_admin_settings
DROP POLICY IF EXISTS "General admin viewers read settings" ON public.camp_admin_settings;
CREATE POLICY "General admin viewers read settings" ON public.camp_admin_settings
  FOR SELECT TO authenticated
  USING (
    public.has_permission('general_admin.org.view')
    OR public.has_permission('general_admin.dashboard.view')
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "Org managers update settings" ON public.camp_admin_settings;
CREATE POLICY "Org managers update settings" ON public.camp_admin_settings
  FOR UPDATE TO authenticated
  USING (public.has_permission('general_admin.org.manage') OR public.is_admin())
  WITH CHECK (public.has_permission('general_admin.org.manage') OR public.is_admin());

-- 12.2 org_units
DROP POLICY IF EXISTS "Org viewers read org_units" ON public.org_units;
CREATE POLICY "Org viewers read org_units" ON public.org_units
  FOR SELECT TO authenticated
  USING (
    public.has_permission('general_admin.org.view')
    OR public.current_user_role() IS NOT NULL
  );

DROP POLICY IF EXISTS "Org managers write org_units" ON public.org_units;
CREATE POLICY "Org managers write org_units" ON public.org_units
  FOR ALL TO authenticated
  USING (public.has_permission('general_admin.org.manage') OR public.is_admin())
  WITH CHECK (public.has_permission('general_admin.org.manage') OR public.is_admin());

-- 12.3 user_org_assignments
DROP POLICY IF EXISTS "Users read own or org managers read assignments" ON public.user_org_assignments;
CREATE POLICY "Users read own or org managers read assignments" ON public.user_org_assignments
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.has_permission('general_admin.org.view')
    OR public.has_permission('general_admin.org.manage')
    OR public.is_admin()
  );

-- 12.4 admin_delegations
DROP POLICY IF EXISTS "Participants or delegation viewers read delegations" ON public.admin_delegations;
CREATE POLICY "Participants or delegation viewers read delegations" ON public.admin_delegations
  FOR SELECT TO authenticated
  USING (
    delegator_id = auth.uid()
    OR delegate_id = auth.uid()
    OR public.has_permission('general_admin.delegations.view')
    OR public.has_permission('general_admin.delegations.manage')
    OR public.is_admin()
  );

-- 12.5 admin_directives
DROP POLICY IF EXISTS "Authorized users read relevant directives" ON public.admin_directives;
CREATE POLICY "Authorized users read relevant directives" ON public.admin_directives
  FOR SELECT TO authenticated
  USING (public._user_can_read_directive(id, auth.uid()));

DROP POLICY IF EXISTS "Creators insert draft directives" ON public.admin_directives;
CREATE POLICY "Creators insert draft directives" ON public.admin_directives
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_permission('general_admin.directives.create')
    AND created_by = auth.uid()
    AND status = 'draft'
  );

DROP POLICY IF EXISTS "Creators update draft directives" ON public.admin_directives;
CREATE POLICY "Creators update draft directives" ON public.admin_directives
  FOR UPDATE TO authenticated
  USING (
    status IN ('draft', 'rejected')
    AND (created_by = auth.uid() OR public.is_admin())
    AND public.has_permission('general_admin.directives.create')
  )
  WITH CHECK (
    status IN ('draft', 'rejected')
    AND (created_by = auth.uid() OR public.is_admin())
    AND public.has_permission('general_admin.directives.create')
  );

DROP POLICY IF EXISTS "Creators delete draft directives" ON public.admin_directives;
CREATE POLICY "Creators delete draft directives" ON public.admin_directives
  FOR DELETE TO authenticated
  USING (
    status = 'draft'
    AND (created_by = auth.uid() OR public.is_admin())
    AND public.has_permission('general_admin.directives.create')
  );

-- 12.6 admin_directive_targets
DROP POLICY IF EXISTS "Directive readers read targets" ON public.admin_directive_targets;
CREATE POLICY "Directive readers read targets" ON public.admin_directive_targets
  FOR SELECT TO authenticated
  USING (public._user_can_read_directive(directive_id, auth.uid()));

-- 12.7 admin_directive_acknowledgments
DROP POLICY IF EXISTS "Users read own or approvers read directive acks" ON public.admin_directive_acknowledgments;
CREATE POLICY "Users read own or approvers read directive acks" ON public.admin_directive_acknowledgments
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_permission('general_admin.directives.approve')
    OR public.has_permission('general_admin.reports.view')
    OR public.is_admin()
  );

-- 12.8 admin_correspondence
DROP POLICY IF EXISTS "Authorized users read correspondence respecting confidentiality" ON public.admin_correspondence;
CREATE POLICY "Authorized users read correspondence respecting confidentiality" ON public.admin_correspondence
  FOR SELECT TO authenticated
  USING (public._user_can_read_correspondence(id, auth.uid()));

-- 12.9 admin_correspondence_actions
DROP POLICY IF EXISTS "Authorized users read correspondence actions" ON public.admin_correspondence_actions;
CREATE POLICY "Authorized users read correspondence actions" ON public.admin_correspondence_actions
  FOR SELECT TO authenticated
  USING (public._user_can_read_correspondence(correspondence_id, auth.uid()));

-- 12.10 admin_tasks
DROP POLICY IF EXISTS "Authorized users read tasks" ON public.admin_tasks;
CREATE POLICY "Authorized users read tasks" ON public.admin_tasks
  FOR SELECT TO authenticated
  USING (public._user_can_read_task(id, auth.uid()));

-- 12.11 admin_task_updates
DROP POLICY IF EXISTS "Authorized users read task updates" ON public.admin_task_updates;
CREATE POLICY "Authorized users read task updates" ON public.admin_task_updates
  FOR SELECT TO authenticated
  USING (public._user_can_read_task(task_id, auth.uid()));

-- Explicit Table & Sequence Grants (Lock down PUBLIC and anon completely)
REVOKE ALL ON TABLE
  public.camp_admin_settings,
  public.org_units,
  public.user_org_assignments,
  public.admin_delegations,
  public.admin_directives,
  public.admin_directive_targets,
  public.admin_directive_acknowledgments,
  public.admin_correspondence,
  public.admin_correspondence_actions,
  public.admin_tasks,
  public.admin_task_updates
FROM PUBLIC, anon;

REVOKE ALL ON SEQUENCE
  public.admin_delegation_number_seq,
  public.admin_directive_number_seq,
  public.admin_correspondence_number_seq,
  public.admin_task_number_seq
FROM PUBLIC, anon;

GRANT USAGE, SELECT ON SEQUENCE
  public.admin_delegation_number_seq,
  public.admin_directive_number_seq,
  public.admin_correspondence_number_seq,
  public.admin_task_number_seq
TO authenticated, service_role;

GRANT SELECT, UPDATE ON TABLE public.camp_admin_settings TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.org_units TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.user_org_assignments TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.admin_delegations TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.admin_directives TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.admin_directive_targets TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.admin_directive_acknowledgments TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.admin_correspondence TO authenticated, service_role;
GRANT SELECT, INSERT ON TABLE public.admin_correspondence_actions TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.admin_tasks TO authenticated, service_role;
GRANT SELECT, INSERT ON TABLE public.admin_task_updates TO authenticated, service_role;

GRANT ALL ON TABLE
  public.camp_admin_settings,
  public.org_units,
  public.user_org_assignments,
  public.admin_delegations,
  public.admin_directives,
  public.admin_directive_targets,
  public.admin_directive_acknowledgments,
  public.admin_correspondence,
  public.admin_correspondence_actions,
  public.admin_tasks,
  public.admin_task_updates
TO service_role;

-- Explicit RPC Grants
REVOKE ALL ON FUNCTION public._user_has_direct_permission(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_permission(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_scoped_delegation(TEXT, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_effective_permissions() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._user_can_read_directive(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._user_can_read_correspondence(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._user_can_read_task(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_read_general_admin_object(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_upload_general_admin_object(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_camp_admin_settings() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_camp_admin_settings(TEXT, TEXT, TEXT, INT, INT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_org_unit(UUID, TEXT, TEXT, TEXT, UUID, TEXT, UUID, TEXT, INT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_user_org_assignment(UUID, UUID, TEXT, UUID, TEXT, TEXT, BOOLEAN, BOOLEAN, DATE, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.manage_user_permission_override(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_admin_delegation(UUID, UUID, TEXT, TEXT, UUID, TEXT, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_admin_delegation(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.check_admin_directive_approval_readiness(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._replace_directive_targets(UUID, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_draft_admin_directive(DATE, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, DATE, DATE, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_admin_directive(UUID, DATE, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, DATE, DATE, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_admin_directive(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_admin_directive(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_admin_directive(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.publish_admin_directive(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.archive_admin_directive(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_admin_directive_read(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.acknowledge_admin_directive(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_admin_correspondence(DATE, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.act_on_admin_correspondence(UUID, TEXT, TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_admin_task(TEXT, TEXT, TEXT, UUID, UUID, TEXT, UUID, UUID, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_admin_task_progress(UUID, INT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_unified_pending_approvals(TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpt_department_performance(DATE, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpt_directive_compliance() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_admin_executive_overview() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.search_audit_logs(DATE, DATE, TEXT, TEXT, TEXT, TEXT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_all_notifications_read() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_admin_document_attachment(TEXT, UUID, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.has_permission(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_scoped_delegation(TEXT, TEXT, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_effective_permissions() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public._user_can_read_directive(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public._user_can_read_correspondence(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public._user_can_read_task(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_read_general_admin_object(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_upload_general_admin_object(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_camp_admin_settings() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_camp_admin_settings(TEXT, TEXT, TEXT, INT, INT, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_org_unit(UUID, TEXT, TEXT, TEXT, UUID, TEXT, UUID, TEXT, INT, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_user_org_assignment(UUID, UUID, TEXT, UUID, TEXT, TEXT, BOOLEAN, BOOLEAN, DATE, DATE, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.manage_user_permission_override(UUID, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_admin_delegation(UUID, UUID, TEXT, TEXT, UUID, TEXT, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.revoke_admin_delegation(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.check_admin_directive_approval_readiness(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_draft_admin_directive(DATE, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, DATE, DATE, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_admin_directive(UUID, DATE, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, DATE, DATE, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_admin_directive(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_admin_directive(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_admin_directive(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.publish_admin_directive(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.archive_admin_directive(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_admin_directive_read(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.acknowledge_admin_directive(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_admin_correspondence(DATE, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, DATE, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.act_on_admin_correspondence(UUID, TEXT, TEXT, UUID, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_admin_task(TEXT, TEXT, TEXT, UUID, UUID, TEXT, UUID, UUID, DATE) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_admin_task_progress(UUID, INT, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_unified_pending_approvals(TEXT, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpt_department_performance(DATE, DATE) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpt_directive_compliance() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_admin_executive_overview() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.search_audit_logs(DATE, DATE, TEXT, TEXT, TEXT, TEXT, INT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_all_notifications_read() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_admin_document_attachment(TEXT, UUID, TEXT) TO authenticated, service_role;

COMMIT;
