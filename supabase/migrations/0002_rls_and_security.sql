-- Nizam ERP - Migration 0002: Row Level Security (RLS), Privilege Escalation Prevention & Immutable Audit Triggers
-- Idempotent migration: safe to re-execute cleanly.

-- 1. Helper Functions (Pinned search_path for security)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role_code
  FROM public.profiles
  WHERE id = auth.uid() AND is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role_code = 'admin'
      AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.has_permission(perm_code TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active = true
    ) THEN false
    ELSE COALESCE(
      (
        SELECT up.granted
        FROM public.user_permissions up
        JOIN public.permissions p ON p.id = up.permission_id
        WHERE up.user_id = auth.uid() AND p.code = perm_code
        LIMIT 1
      ),
      EXISTS (
        SELECT 1
        FROM public.profiles prof
        JOIN public.role_permissions rp ON rp.role_id = prof.role_id
        JOIN public.permissions p ON p.id = rp.permission_id
        WHERE prof.id = auth.uid()
          AND prof.is_active = true
          AND p.code = perm_code
      )
    )
  END;
$$;

-- Safe directory RPC for internal messaging without exposing personal phone/email PII
CREATE OR REPLACE FUNCTION public.list_active_directory()
RETURNS TABLE (
  id UUID,
  full_name TEXT,
  job_title TEXT,
  role_code TEXT,
  role_name_ar TEXT,
  department_code TEXT,
  department_name_ar TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    p.full_name,
    p.job_title,
    p.role_code,
    r.name_ar AS role_name_ar,
    d.code AS department_code,
    d.name_ar AS department_name_ar
  FROM public.profiles p
  JOIN public.roles r ON r.id = p.role_id
  LEFT JOIN public.departments d ON d.id = p.department_id
  WHERE p.is_active = true
    AND public.current_user_role() IS NOT NULL
  ORDER BY p.full_name ASC;
$$;

REVOKE ALL ON FUNCTION public.list_active_directory() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_active_directory() TO authenticated;

-- 2. Prevent Self-Privilege Escalation & Keep role_id/role_code Synchronized
CREATE OR REPLACE FUNCTION public.enforce_profile_security()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  expected_role_code TEXT;
BEGIN
  -- Sync role_code with role_id automatically
  SELECT code INTO expected_role_code FROM public.roles WHERE id = NEW.role_id;
  IF expected_role_code IS NULL THEN
    RAISE EXCEPTION 'Invalid role_id referenced in profile';
  END IF;
  NEW.role_code := expected_role_code;
  NEW.updated_at := now();

  -- When triggered from an authenticated user context (not service_role / postgres migration)
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'Only administrators may create user profiles';
    END IF;

    IF NEW.role_id IS DISTINCT FROM OLD.role_id
       OR NEW.role_code IS DISTINCT FROM OLD.role_code
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.department_id IS DISTINCT FROM OLD.department_id
       OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'Unauthorized attempt to modify protected profile attributes or escalate privileges';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_profile_security ON public.profiles;
CREATE TRIGGER trg_enforce_profile_security
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_profile_security();

-- 3. Audit Logs Integrity: Prevent Actor Spoofing on INSERT & Block UPDATE/DELETE
CREATE OR REPLACE FUNCTION public.enforce_audit_log_actor()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT;
  v_role TEXT;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    SELECT full_name, role_code INTO v_name, v_role
    FROM public.profiles
    WHERE id = auth.uid() AND is_active = true;

    IF v_role IS NULL THEN
      RAISE EXCEPTION 'Inactive or unknown user cannot write audit logs';
    END IF;

    NEW.actor_id := auth.uid();
    NEW.actor_name := v_name;
    NEW.actor_role := v_role;
    NEW.created_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_audit_log_actor ON public.audit_logs;
CREATE TRIGGER trg_enforce_audit_log_actor
  BEFORE INSERT ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_audit_log_actor();

CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs are immutable and cannot be modified or deleted';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_audit_log_update_delete ON public.audit_logs;
CREATE TRIGGER trg_prevent_audit_log_update_delete
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- 4. Protect Notifications and Messages from Content Tampering on UPDATE
CREATE OR REPLACE FUNCTION public.enforce_notification_update_security()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.body IS DISTINCT FROM OLD.body
       OR NEW.category IS DISTINCT FROM OLD.category
       OR NEW.severity IS DISTINCT FROM OLD.severity
       OR NEW.department_code IS DISTINCT FROM OLD.department_code
       OR NEW.link_path IS DISTINCT FROM OLD.link_path
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Users may only mark their notifications as read';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_notification_update_security ON public.notifications;
CREATE TRIGGER trg_enforce_notification_update_security
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_notification_update_security();

CREATE OR REPLACE FUNCTION public.enforce_message_update_security()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF NEW.sender_id IS DISTINCT FROM OLD.sender_id
       OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
       OR NEW.subject IS DISTINCT FROM OLD.subject
       OR NEW.body IS DISTINCT FROM OLD.body
       OR NEW.department_code IS DISTINCT FROM OLD.department_code
       OR NEW.attachment_path IS DISTINCT FROM OLD.attachment_path
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Recipients may only update read status of received messages';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_message_update_security ON public.messages;
CREATE TRIGGER trg_enforce_message_update_security
  BEFORE UPDATE ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_message_update_security();

-- 5. Enable Row Level Security on All Tables
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_requests ENABLE ROW LEVEL SECURITY;

-- 5b. Explicit Least-Privilege Schema & Table Grants (fixes missing default privileges)
GRANT USAGE ON SCHEMA public TO authenticated, service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.roles,
  public.permissions,
  public.role_permissions,
  public.departments,
  public.profiles,
  public.user_permissions,
  public.notifications,
  public.messages,
  public.approval_requests
TO authenticated;

-- audit_logs is strictly append-only for authenticated users (no UPDATE/DELETE grant)
GRANT SELECT, INSERT ON public.audit_logs TO authenticated;

GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_permission(TEXT) TO authenticated, service_role;

-- 6. RLS Policies: Reference Tables
DROP POLICY IF EXISTS "Authenticated users read roles" ON public.roles;
CREATE POLICY "Authenticated users read roles"
  ON public.roles FOR SELECT
  TO authenticated
  USING (public.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "Admins manage roles" ON public.roles;
CREATE POLICY "Admins manage roles"
  ON public.roles FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Authenticated users read permissions" ON public.permissions;
CREATE POLICY "Authenticated users read permissions"
  ON public.permissions FOR SELECT
  TO authenticated
  USING (public.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "Admins manage permissions" ON public.permissions;
CREATE POLICY "Admins manage permissions"
  ON public.permissions FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Authenticated users read role_permissions" ON public.role_permissions;
CREATE POLICY "Authenticated users read role_permissions"
  ON public.role_permissions FOR SELECT
  TO authenticated
  USING (public.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "Admins manage role_permissions" ON public.role_permissions;
CREATE POLICY "Admins manage role_permissions"
  ON public.role_permissions FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Authenticated users read departments" ON public.departments;
CREATE POLICY "Authenticated users read departments"
  ON public.departments FOR SELECT
  TO authenticated
  USING (public.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "Admins manage departments" ON public.departments;
CREATE POLICY "Admins manage departments"
  ON public.departments FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 7. RLS Policies: Profiles (Strict PII Isolation: own profile or admin only)
DROP POLICY IF EXISTS "Users read own profile or admins read all" ON public.profiles;
CREATE POLICY "Users read own profile or admins read all"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Only admins insert profiles" ON public.profiles;
CREATE POLICY "Only admins insert profiles"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins update any profile or users update own safe fields" ON public.profiles;
CREATE POLICY "Admins update any profile or users update own safe fields"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Only admins delete profiles" ON public.profiles;
CREATE POLICY "Only admins delete profiles"
  ON public.profiles FOR DELETE
  TO authenticated
  USING (public.is_admin() AND id <> auth.uid());

-- 8. RLS Policies: User Permissions
DROP POLICY IF EXISTS "Users read own overrides or admins read all" ON public.user_permissions;
CREATE POLICY "Users read own overrides or admins read all"
  ON public.user_permissions FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Only admins manage user permissions" ON public.user_permissions;
CREATE POLICY "Only admins manage user permissions"
  ON public.user_permissions FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 9. RLS Policies: Audit Logs (Append-only, Admin read-only)
DROP POLICY IF EXISTS "Admins read audit logs" ON public.audit_logs;
CREATE POLICY "Admins read audit logs"
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Authenticated users insert own audit logs" ON public.audit_logs;
CREATE POLICY "Authenticated users insert own audit logs"
  ON public.audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (actor_id = auth.uid() AND public.current_user_role() IS NOT NULL);

-- 10. RLS Policies: Notifications
DROP POLICY IF EXISTS "Users read own notifications" ON public.notifications;
CREATE POLICY "Users read own notifications"
  ON public.notifications FOR SELECT
  TO authenticated
  USING (recipient_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Users mark own notifications read" ON public.notifications;
CREATE POLICY "Users mark own notifications read"
  ON public.notifications FOR UPDATE
  TO authenticated
  USING (recipient_id = auth.uid())
  WITH CHECK (recipient_id = auth.uid());

DROP POLICY IF EXISTS "Admins create notifications" ON public.notifications;
CREATE POLICY "Admins create notifications"
  ON public.notifications FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

-- 11. RLS Policies: Messages
DROP POLICY IF EXISTS "Users read messages they sent or received" ON public.messages;
CREATE POLICY "Users read messages they sent or received"
  ON public.messages FOR SELECT
  TO authenticated
  USING (sender_id = auth.uid() OR recipient_id = auth.uid());

DROP POLICY IF EXISTS "Active users send messages as themselves" ON public.messages;
CREATE POLICY "Active users send messages as themselves"
  ON public.messages FOR INSERT
  TO authenticated
  WITH CHECK (sender_id = auth.uid() AND public.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "Recipients mark received messages read" ON public.messages;
CREATE POLICY "Recipients mark received messages read"
  ON public.messages FOR UPDATE
  TO authenticated
  USING (recipient_id = auth.uid())
  WITH CHECK (recipient_id = auth.uid());

-- 12. RLS Policies: Approval Requests
DROP POLICY IF EXISTS "Active users read relevant approval requests" ON public.approval_requests;
CREATE POLICY "Active users read relevant approval requests"
  ON public.approval_requests FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR requested_by = auth.uid()
    OR (public.current_user_role() = 'accountant' AND department_code IN ('accounting', 'general_admin', 'missions', 'catering', 'housing', 'vegetables', 'fuel'))
    OR (public.current_user_role() = 'warehouse_manager' AND department_code IN ('warehouses', 'catering', 'vegetables', 'fuel', 'missions'))
  );

DROP POLICY IF EXISTS "Active users create approval requests" ON public.approval_requests;
CREATE POLICY "Active users create approval requests"
  ON public.approval_requests FOR INSERT
  TO authenticated
  WITH CHECK (requested_by = auth.uid() AND public.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "Only admins approve or reject requests" ON public.approval_requests;
CREATE POLICY "Only admins approve or reject requests"
  ON public.approval_requests FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 13. Private Storage Bucket for Documents & Attachments (Owner & Role Scoped)
INSERT INTO storage.buckets (id, name, public)
VALUES ('erp-documents', 'erp-documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Authenticated active users read erp documents" ON storage.objects;
CREATE POLICY "Authenticated active users read erp documents"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'erp-documents'
    AND (
      public.is_admin()
      OR (storage.foldername(name))[1] = auth.uid()::text
      OR (
        public.current_user_role() = 'accountant'
        AND (storage.foldername(name))[1] = 'departments'
        AND (storage.foldername(name))[2] IN ('accounting', 'general_admin')
      )
      OR (
        public.current_user_role() = 'warehouse_manager'
        AND (storage.foldername(name))[1] = 'departments'
        AND (storage.foldername(name))[2] IN ('warehouses', 'catering', 'vegetables', 'fuel', 'missions')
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
      public.is_admin()
      OR (storage.foldername(name))[1] = auth.uid()::text
    )
  );

DROP POLICY IF EXISTS "Admins update erp documents" ON storage.objects;
CREATE POLICY "Admins update erp documents"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (bucket_id = 'erp-documents' AND public.is_admin())
  WITH CHECK (bucket_id = 'erp-documents' AND public.is_admin());

DROP POLICY IF EXISTS "Admins delete erp documents" ON storage.objects;
CREATE POLICY "Admins delete erp documents"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'erp-documents' AND public.is_admin());
