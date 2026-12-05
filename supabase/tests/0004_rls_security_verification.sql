-- Nizam ERP - Security & RBAC Verification Test Script
-- Run inside a transaction block (BEGIN ... ROLLBACK) in Supabase SQL Editor.
-- IMPORTANT: Requires 3 test users created in Supabase Auth (or replaces the placeholder UUIDs below
-- after creating test accounts in Supabase Authentication -> Users).

BEGIN;

-- 1. Verify schema integrity & required tables exist
DO $$
DECLARE
  missing_count INT;
BEGIN
  SELECT count(*) INTO missing_count
  FROM (
    VALUES
      ('roles'), ('permissions'), ('role_permissions'), ('departments'),
      ('profiles'), ('user_permissions'), ('audit_logs'),
      ('notifications'), ('messages'), ('approval_requests')
  ) AS req(tbl)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = req.tbl
  );

  IF missing_count > 0 THEN
    RAISE EXCEPTION 'Missing % required ERP tables', missing_count;
  END IF;
END $$;

-- 2. Verify Row Level Security (RLS) is enabled on all 10 tables
DO $$
DECLARE
  unprotected_count INT;
BEGIN
  SELECT count(*) INTO unprotected_count
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'r'
    AND c.relname IN (
      'roles', 'permissions', 'role_permissions', 'departments',
      'profiles', 'user_permissions', 'audit_logs',
      'notifications', 'messages', 'approval_requests'
    )
    AND c.relrowsecurity = false;

  IF unprotected_count > 0 THEN
    RAISE EXCEPTION '% public ERP tables do not have RLS enabled!', unprotected_count;
  END IF;
END $$;

-- 3. Verify roles & 8 departments are seeded correctly
DO $$
DECLARE
  role_cnt INT;
  dept_cnt INT;
BEGIN
  SELECT count(*) INTO role_cnt FROM public.roles WHERE code IN ('admin', 'accountant', 'warehouse_manager');
  SELECT count(*) INTO dept_cnt FROM public.departments;
  IF role_cnt <> 3 THEN
    RAISE EXCEPTION 'Expected 3 core roles, found %', role_cnt;
  END IF;
  IF dept_cnt <> 8 THEN
    RAISE EXCEPTION 'Expected 8 ERP departments, found %', dept_cnt;
  END IF;
END $$;

-- 4. Verify audit_logs immutability trigger blocks UPDATE and DELETE
INSERT INTO public.audit_logs (actor_name, actor_role, action, entity_type, details)
VALUES ('Test Runner', 'admin', 'security.test.insert', 'audit_logs', '{"source":"verification"}'::jsonb);

DO $$
DECLARE
  blocked_update BOOLEAN := false;
  blocked_delete BOOLEAN := false;
BEGIN
  BEGIN
    UPDATE public.audit_logs SET action = 'tampered' WHERE action = 'security.test.insert';
  EXCEPTION WHEN OTHERS THEN
    blocked_update := true;
  END;

  BEGIN
    DELETE FROM public.audit_logs WHERE action = 'security.test.insert';
  EXCEPTION WHEN OTHERS THEN
    blocked_delete := true;
  END;

  IF NOT blocked_update OR NOT blocked_delete THEN
    RAISE EXCEPTION 'audit_logs immutability check failed (update_blocked=%, delete_blocked=%)', blocked_update, blocked_delete;
  END IF;
END $$;

-- 5. Verify role-level RLS behavior using simulated JWT claims (when test profiles exist)
-- Replace these sample emails with the 3 test accounts you create in Supabase Auth -> Users:
--   admin.test@nizam-erp.local
--   accountant.test@nizam-erp.local
--   warehouse.test@nizam-erp.local
DO $$
DECLARE
  v_admin_id UUID;
  v_accountant_id UUID;
  v_warehouse_id UUID;
  v_admin_role_id UUID;
  v_escalation_blocked BOOLEAN := false;
  v_audit_denied BOOLEAN := false;
  v_visible_count INT;
BEGIN
  SELECT id INTO v_admin_id FROM public.profiles WHERE email = 'admin.test@nizam-erp.local' LIMIT 1;
  SELECT id INTO v_accountant_id FROM public.profiles WHERE email = 'accountant.test@nizam-erp.local' LIMIT 1;
  SELECT id INTO v_warehouse_id FROM public.profiles WHERE email = 'warehouse.test@nizam-erp.local' LIMIT 1;
  SELECT id INTO v_admin_role_id FROM public.roles WHERE code = 'admin' LIMIT 1;

  IF v_admin_id IS NULL OR v_accountant_id IS NULL OR v_warehouse_id IS NULL THEN
    RAISE NOTICE 'Skipping simulated JWT role tests: create the 3 test profiles first to run Section 5.';
    RETURN;
  END IF;

  -- Simulate authenticated Accountant session
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_accountant_id::text, 'role', 'authenticated')::text, true);

  -- 5a. Accountant must NOT be able to escalate their own role to admin
  BEGIN
    UPDATE public.profiles SET role_id = v_admin_role_id WHERE id = v_accountant_id;
  EXCEPTION WHEN OTHERS THEN
    v_escalation_blocked := true;
  END;
  IF NOT v_escalation_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Accountant was able to escalate own role!';
  END IF;

  -- 5b. Accountant must NOT be able to read audit_logs (RLS filters to 0 rows)
  SELECT count(*) INTO v_visible_count FROM public.audit_logs;
  IF v_visible_count > 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Accountant could read % audit log rows!', v_visible_count;
  END IF;

  -- 5c. Accountant must ONLY see their own profile row
  SELECT count(*) INTO v_visible_count FROM public.profiles;
  IF v_visible_count <> 1 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Accountant saw % profile rows instead of only their own!', v_visible_count;
  END IF;

  -- Simulate authenticated Warehouse Manager session
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_warehouse_id::text, 'role', 'authenticated')::text, true);

  -- 5d. Warehouse manager must NOT see accounting-only approval requests
  IF public.has_permission('users.manage') OR public.has_permission('department.accounting.manage') THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Warehouse manager has unauthorized permissions!';
  END IF;

  -- Simulate authenticated Admin session
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);

  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin verification failed for admin.test@nizam-erp.local';
  END IF;

  -- Reset role before ROLLBACK
  PERFORM set_config('role', 'postgres', true);
  RAISE NOTICE 'ALL SIMULATED ROLE & SECURITY TESTS PASSED.';
END $$;

ROLLBACK;
