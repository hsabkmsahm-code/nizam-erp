# Security Summary

**Reviewed Files**: 9 (`0001_initial_schema.sql`, `0002_rls_and_security.sql`, `0003_seed_roles_departments.sql`, `server.ts`, `AuthContext.tsx`, `LoginPage.tsx`, `supabaseClient.ts`, `erpDataService.ts`, and UI consumer pages)
**Issues Resolved**: 8

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Message & Notification Tampering | `supabase/migrations/0002_rls_and_security.sql` | 248–280 | Recipients could update `subject`, `body`, `sender_id`, or `title` on received records via direct PostgREST `UPDATE`. | High | Fixed | Added `enforce_notification_update_security()` and `enforce_message_update_security()` `BEFORE UPDATE` triggers locking all fields except `is_read` and `read_at`. |
| Audit Log Actor Spoofing | `supabase/migrations/0002_rls_and_security.sql` | 233–237 | Authenticated callers inserting directly into `audit_logs` could supply forged `actor_name`, `actor_role`, or `created_at` values. | High | Fixed | Added `enforce_audit_log_actor()` `BEFORE INSERT` trigger overwriting `actor_id`, `actor_name`, `actor_role`, and `created_at` from verified `auth.uid()` and `profiles`. |
| Inactive User Permission Bypass | `supabase/migrations/0002_rls_and_security.sql` | 34–59 | `has_permission()` evaluated `user_permissions` without checking whether the profile's `is_active` flag was still `true`. | Medium | Fixed | Added an active-profile gate at the top of `has_permission()` returning `false` immediately for inactive accounts. |
| Broad Profile PII & Storage Read | `supabase/migrations/0002_rls_and_security.sql` | 188–328 | Any authenticated user could read `email`/`phone` from `profiles` and read any object inside `erp-documents`. | Medium | Fixed | Restricted `profiles` `SELECT` to `id = auth.uid() OR is_admin()`, added safe `list_active_directory()` RPC for messaging recipients, and scoped Storage `SELECT`/`INSERT` by owner UID and department role folders. |
| Server Input Validation & Audit Allowlist | `server.ts` | 292–418 | Missing UUID validation on `/api/admin/users/:id` and `/api/audit`, silent ignore of invalid `departmentCode`, and unrestricted action names on `/api/audit`. | Medium | Fixed | Enforced UUID regex checks, strict department allowlist `400` responses, client audit action allowlist, rate limiting, security headers, and JSON parse error handling. |
| Client Permission & Demo Guard | `src/contexts/AuthContext.tsx` | 48–236 | Permission query failures fell back to static client arrays, and `enterDemoPreview` lacked an environment guard against configured Supabase. | Medium | Fixed | Removed silent fallback to `ROLES_CATALOG` in live mode, removed hardcoded admin shortcut in `hasPermission`, deduplicated session sync, and blocked demo entry when Supabase is configured. |
| Profile Query Fallback on 403 | `src/services/erpDataService.ts` | 190–210 | `fetchUsers()` fell back to direct `supabase.from('profiles')` when `/api/admin/users` rejected a non-admin caller. | Low | Fixed | Removed fallback so `/api/admin/users` errors propagate directly; added `fetchMessageDirectory()` using `list_active_directory()`. |
| Department FK Integrity | `supabase/migrations/0001_initial_schema.sql` | 94–122 | `department_code` in `audit_logs`, `notifications`, and `messages` lacked foreign key references to `departments(code)`. | Low | Fixed | Added `REFERENCES public.departments(code) ON DELETE SET NULL` to all three columns. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Service Role Key Isolation | `server.ts`, `src/lib/supabaseClient.ts` | `SUPABASE_SERVICE_ROLE_KEY` is read strictly from server `process.env`, never prefixed with `VITE_`, and never exposed to client bundles. |
| Privilege Escalation Prevention | `supabase/migrations/0002_rls_and_security.sql` | `enforce_profile_security()` trigger and RLS `WITH CHECK` policies block non-admins from changing `role_id`, `role_code`, `is_active`, `email`, or `department_id`. |
| Immutable Audit Trail | `supabase/migrations/0002_rls_and_security.sql` | `prevent_audit_log_mutation()` trigger blocks all `UPDATE` and `DELETE` operations at the database engine level, reinforced by omitting `UPDATE`/`DELETE` RLS policies. |
| Admin Endpoint Authorization | `server.ts` | `/api/admin/users` routes verify Bearer JWT via `supabaseAuthVerifier.auth.getUser(token)` and check `profiles.role_code === 'admin'` and `is_active === true` from PostgreSQL. |

## PoC Verification

### 1. Unauthorized Admin API Access & Role Escalation Attempt

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing / Bypassed Authorization Check |
| Impact | High |
| Affected File | `server.ts:42-109` and `supabase/migrations/0002_rls_and_security.sql:79-115` |
| Test Scenario | Unauthenticated or non-admin request to `POST /api/admin/users` or direct PostgREST `UPDATE profiles SET role_code = 'admin'` |

#### How It Was Fixed
Admin endpoints verify the JWT and query `profiles` from PostgreSQL on the server (`requireAuthenticatedUser` + `requireAdmin`), while PostgreSQL `BEFORE UPDATE` trigger `enforce_profile_security()` blocks any non-admin column change on protected fields.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request hits `POST /api/admin/users` without `Authorization: Bearer` header or with a non-admin token | Enters `requireAuthenticatedUser` (`server.ts:42`) |
| 2 | Missing header returns `401`; non-admin `role_code` fails `requireAdmin` (`server.ts:104`) | Returns `401` / `403` JSON error |
| 3 | If attempted directly via Supabase PostgREST `UPDATE profiles`, `trg_enforce_profile_security` runs (`0002_rls_and_security.sql:113`) | Raises SQL exception blocking update |

#### Conclusion
**Fix Verified** - Neither the Express API nor direct database queries permit unauthorized user creation or self-privilege escalation.

### 2. Audit Log Spoofing & Message Content Tampering

#### Summary
| Field | Value |
|---|---|
| Issue Type | Client-Controlled Identity & Unauthorized Field Modification |
| Impact | High |
| Affected File | `server.ts:384-418` and `supabase/migrations/0002_rls_and_security.sql:120-218` |
| Test Scenario | Submitting `POST /api/audit` with `action: "user.create"` or `UPDATE messages SET body = 'forged'` as recipient |

#### How It Was Fixed
`server.ts` restricts client audit events to `ALLOWED_CLIENT_AUDIT_ACTIONS`, while `trg_enforce_audit_log_actor` and `trg_enforce_message_update_security` lock actor identity and message content in PostgreSQL.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Authenticated user posts `action: "user.create"` to `POST /api/audit` | Enters `/api/audit` handler (`server.ts:384`) |
| 2 | `ALLOWED_CLIENT_AUDIT_ACTIONS.has(action)` evaluates `false` | Returns `403` Forbidden |
| 3 | Recipient attempts `UPDATE messages SET body = 'x'` via Supabase client | `trg_enforce_message_update_security` raises exception |

#### Conclusion
**Fix Verified** - Privileged audit actions and message contents cannot be spoofed or altered by non-admin callers.
