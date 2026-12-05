-- Nizam ERP - Migration 0005: Explicit Least-Privilege Schema, Table, Sequence & Function Grants
-- Idempotent migration: safe to re-execute cleanly in Supabase SQL Editor.
-- Contains ONLY GRANT / REVOKE statements (does not recreate tables, functions, triggers, or RLS policies).

BEGIN;

-- 1. Schema Usage (allow authenticated users and backend service_role to resolve public objects)
GRANT USAGE ON SCHEMA public TO authenticated, service_role;

-- 2. Lock down anon and PUBLIC on all ERP tables and sequences
REVOKE ALL ON TABLE
  public.roles,
  public.permissions,
  public.role_permissions,
  public.departments,
  public.profiles,
  public.user_permissions,
  public.audit_logs,
  public.notifications,
  public.messages,
  public.approval_requests
FROM PUBLIC, anon;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon;

-- 3. Backend service_role grants (used strictly on Express server for /api/health, auth verification, and /api/admin/*)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.roles,
  public.permissions,
  public.role_permissions,
  public.departments,
  public.profiles,
  public.user_permissions,
  public.notifications,
  public.messages,
  public.approval_requests
TO service_role;

-- audit_logs remains append-only even at privilege level
GRANT SELECT, INSERT ON TABLE public.audit_logs TO service_role;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs FROM service_role;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- 4. Authenticated user grants (aligned strictly with existing RLS policies in 0002_rls_and_security.sql)
-- Reference & RBAC tables (read by active users; write controlled by is_admin() RLS policies)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.roles,
  public.permissions,
  public.role_permissions,
  public.departments,
  public.profiles,
  public.user_permissions
TO authenticated;

-- Operational & communication tables (no DELETE policy exists in RLS)
GRANT SELECT, INSERT, UPDATE ON TABLE
  public.notifications,
  public.messages,
  public.approval_requests
TO authenticated;
REVOKE DELETE, TRUNCATE ON TABLE
  public.notifications,
  public.messages,
  public.approval_requests
FROM authenticated;

-- audit_logs is strictly append-only (SELECT for admins via RLS; INSERT for active users via actor trigger)
GRANT SELECT, INSERT ON TABLE public.audit_logs TO authenticated;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs FROM authenticated;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- 5. Function execution grants (explicitly exclude PUBLIC and anon)
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_permission(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_active_directory() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_permission(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_active_directory() TO authenticated;

COMMIT;
