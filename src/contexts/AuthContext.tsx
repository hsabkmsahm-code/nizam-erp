import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {NAVIGATION_ITEMS, ROLE_LABELS, ROLES_CATALOG} from '@/src/config/navigation';
import {
  getSupabaseClient,
  initializeSupabaseClient,
  resetSupabaseInitForRetry,
  type SupabaseClientStatus,
} from '@/src/lib/supabaseClient';
import {NEVER_DELEGABLE_PERMISSIONS} from '@/src/pages/admin/adminLabels';
import {DEMO_USERS, getDemoProfileForRole} from '@/src/services/demoData';
import {
  DEMO_ADMIN_DELEGATIONS,
  DEMO_USER_PERMISSION_OVERRIDES,
} from '@/src/services/generalAdminDemoData';
import type {DepartmentCode, PageKey, RoleCode, UserProfile} from '@/src/types/erp';

export interface AuthDebugInfo {
  code?: string | null;
  status?: number | null;
  message?: string | null;
}

interface AuthContextValue {
  user: UserProfile | null;
  isLoading: boolean;
  isDemoMode: boolean;
  isDemoAllowed: boolean;
  isSupabaseReady: boolean;
  supabaseStatus: SupabaseClientStatus;
  configError: string | null;
  authError: string | null;
  authDebugInfo: AuthDebugInfo | null;
  permissions: string[];
  signInWithSupabase: (email: string, password: string) => Promise<void>;
  retryConnection: () => Promise<void>;
  enterDemoPreview: (roleCode: RoleCode) => void;
  switchDemoRole: (roleCode: RoleCode) => void;
  signOut: () => Promise<void>;
  refreshPermissions: () => Promise<void>;
  hasPermission: (permissionCode: string) => boolean;
  canAccessPage: (pageKey: PageKey) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function hasDemoDirectPermission(targetUser: UserProfile, permissionCode: string): boolean {
  if (!targetUser.isActive) return false;
  const overrides = DEMO_USER_PERMISSION_OVERRIDES[targetUser.id];
  if (overrides && permissionCode in overrides) {
    return overrides[permissionCode] === 'grant';
  }
  return ROLES_CATALOG[targetUser.roleCode]?.permissions.includes(permissionCode) ?? false;
}

function computeDemoEffectivePermissions(targetUser: UserProfile): string[] {
  if (!targetUser.isActive) return [];

  const permSet = new Set<string>(ROLES_CATALOG[targetUser.roleCode]?.permissions ?? []);
  const overrides = DEMO_USER_PERMISSION_OVERRIDES[targetUser.id] || {};

  for (const [code, mode] of Object.entries(overrides)) {
    if (mode === 'grant') {
      permSet.add(code);
    } else if (mode === 'deny') {
      permSet.delete(code);
    }
  }

  const nowMs = Date.now();
  for (const del of DEMO_ADMIN_DELEGATIONS) {
    if (del.delegateId !== targetUser.id || del.delegatorId === targetUser.id) continue;
    if (del.status !== 'active') continue;
    const startMs = new Date(del.startsAt).getTime();
    const endMs = new Date(del.endsAt).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || nowMs < startMs || nowMs > endMs) {
      continue;
    }
    if (NEVER_DELEGABLE_PERMISSIONS.has(del.permissionCode)) continue;
    if (overrides[del.permissionCode] === 'deny') continue;

    const delegator = DEMO_USERS.find((u) => u.id === del.delegatorId);
    if (!delegator || !hasDemoDirectPermission(delegator, del.permissionCode)) continue;

    permSet.add(del.permissionCode);
  }

  return Array.from(permSet);
}

async function loadSupabaseProfile(userId: string): Promise<{profile: UserProfile; permissions: string[]}> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('تعذر تهيئة الاتصال بقاعدة البيانات.');
  }

  const {data: profileRow, error: profileError} = await client
    .from('profiles')
    .select(
      'id, email, full_name, phone, job_title, role_id, role_code, avatar_url, is_active, created_at, departments(code, name_ar), roles(name_ar)',
    )
    .eq('id', userId)
    .single();

  if (profileError || !profileRow) {
    throw new Error('تعذر تحميل ملف الموظف من قاعدة البيانات. يرجى التواصل مع مدير النظام.');
  }

  if (!profileRow.is_active) {
    await client.auth.signOut();
    throw new Error('هذا الحساب موقوف حالياً. تواصل مع مدير النظام.');
  }

  const roleCode = profileRow.role_code as RoleCode;
  if (!['admin', 'accountant', 'warehouse_manager'].includes(roleCode)) {
    await client.auth.signOut();
    throw new Error('الدور الوظيفي المسجل للحساب غير صالح.');
  }

  const dept = profileRow.departments as {code?: string; name_ar?: string} | null | undefined;
  const roleObj = profileRow.roles as {name_ar?: string} | null | undefined;

  const permSet = new Set<string>();
  const {data: rpcPerms, error: rpcPermsErr} = await client.rpc('get_my_effective_permissions');

  if (!rpcPermsErr && Array.isArray(rpcPerms)) {
    for (const row of rpcPerms as {permission_code?: string}[]) {
      if (row.permission_code) permSet.add(row.permission_code);
    }
  } else {
    const [rolePermsRes, overridePermsRes] = await Promise.all([
      client.from('role_permissions').select('permissions(code)').eq('role_id', profileRow.role_id),
      client.from('user_permissions').select('granted, permissions(code)').eq('user_id', userId),
    ]);

    if (rolePermsRes.error) {
      throw new Error('تعذر التحقق من صلاحيات الدور من قاعدة البيانات.');
    }
    if (overridePermsRes.error) {
      throw new Error('تعذر التحقق من الصلاحيات المخصصة للمستخدم.');
    }

    for (const item of rolePermsRes.data ?? []) {
      const p = (item as Record<string, unknown>).permissions as {code?: string} | null | undefined;
      if (p?.code) permSet.add(p.code);
    }

    for (const ov of overridePermsRes.data ?? []) {
      const p = (ov as Record<string, unknown>).permissions as {code?: string} | null | undefined;
      if (p?.code) {
        if ((ov as Record<string, unknown>).granted) {
          permSet.add(p.code);
        } else {
          permSet.delete(p.code);
        }
      }
    }
  }

  const profile: UserProfile = {
    id: String(profileRow.id),
    email: String(profileRow.email),
    fullName: String(profileRow.full_name),
    phone: profileRow.phone ? String(profileRow.phone) : null,
    jobTitle: profileRow.job_title ? String(profileRow.job_title) : null,
    roleCode,
    roleNameAr: roleObj?.name_ar || ROLE_LABELS[roleCode],
    departmentCode: (dept?.code as DepartmentCode | undefined) ?? null,
    departmentNameAr: dept?.name_ar ?? null,
    avatarUrl: profileRow.avatar_url ? String(profileRow.avatar_url) : null,
    isActive: Boolean(profileRow.is_active),
    createdAt: String(profileRow.created_at),
  };

  return {profile, permissions: Array.from(permSet)};
}

export function AuthProvider({children}: {children: ReactNode}) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [supabaseStatus, setSupabaseStatus] = useState<SupabaseClientStatus>('loading');
  const [configError, setConfigError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isDemoMode, setIsDemoMode] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authDebugInfo, setAuthDebugInfo] = useState<AuthDebugInfo | null>(null);

  const loadedUserIdRef = useRef<string | null>(null);
  const manualSignOutRef = useRef<boolean>(false);
  const subscriptionRef = useRef<{unsubscribe: () => void} | null>(null);

  const bootstrapAuth = useCallback(async () => {
    setIsLoading(true);
    setConfigError(null);

    const init = await initializeSupabaseClient();
    setSupabaseStatus(init.status);
    setConfigError(init.errorMessage);

    if (init.status !== 'ready' || !init.client) {
      setUser(null);
      setPermissions([]);
      setIsDemoMode(false);
      loadedUserIdRef.current = null;
      setIsLoading(false);
      return;
    }

    const client = init.client;

    const syncSession = async (sessionUserId: string | null, forceReload = false) => {
      if (!sessionUserId) {
        const hadActiveUser = Boolean(loadedUserIdRef.current);
        loadedUserIdRef.current = null;
        setUser(null);
        setPermissions([]);
        setIsDemoMode(false);
        if (hadActiveUser && !manualSignOutRef.current) {
          setAuthError('انتهت صلاحية جلسة الدخول. يرجى تسجيل الدخول مرة أخرى.');
        }
        manualSignOutRef.current = false;
        return;
      }

      if (!forceReload && loadedUserIdRef.current === sessionUserId) {
        return;
      }

      try {
        const loaded = await loadSupabaseProfile(sessionUserId);
        loadedUserIdRef.current = loaded.profile.id;
        setUser(loaded.profile);
        setPermissions(loaded.permissions);
        setIsDemoMode(false);
        setAuthError(null);
      } catch (err) {
        loadedUserIdRef.current = null;
        setUser(null);
        setPermissions([]);
        setAuthError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الحساب والصلاحيات.');
      }
    };

    try {
      const {data, error} = await client.auth.getSession();
      if (error) {
        setAuthError('تعذر استعادة جلسة الدخول الحالية. يرجى تسجيل الدخول مجدداً.');
      } else {
        await syncSession(data.session?.user?.id ?? null, true);
      }
    } catch {
      setAuthError('حدث خطأ أثناء الاتصال بخدمة المصادقة.');
    }

    if (subscriptionRef.current) {
      subscriptionRef.current.unsubscribe();
    }

    const {
      data: {subscription},
    } = client.auth.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_OUT' || !session?.user) {
        await syncSession(null);
        return;
      }
      const shouldForce = event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED';
      await syncSession(session.user.id, shouldForce);
    });

    subscriptionRef.current = subscription;
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void bootstrapAuth();
    return () => {
      if (subscriptionRef.current) {
        subscriptionRef.current.unsubscribe();
        subscriptionRef.current = null;
      }
    };
  }, [bootstrapAuth]);

  const retryConnection = useCallback(async () => {
    resetSupabaseInitForRetry();
    await bootstrapAuth();
  }, [bootstrapAuth]);

  const signInWithSupabase = useCallback(
    async (email: string, password: string) => {
      setAuthError(null);
      setAuthDebugInfo(null);
      const client = getSupabaseClient();
      if (supabaseStatus !== 'ready' || !client) {
        throw new Error(
          configError ||
            'اتصال النظام بقاعدة البيانات غير جاهز حالياً. تحقق من إعدادات الاتصال قبل تسجيل الدخول.',
        );
      }

      const normalizedEmail = email.trim().toLowerCase();
      if (!normalizedEmail || /\s/.test(normalizedEmail)) {
        const validationMsg = 'البريد الإلكتروني غير صالح أو يحتوي على مسافات غير مسموح بها.';
        setAuthError(validationMsg);
        throw new Error(validationMsg);
      }

      setIsLoading(true);
      try {
        const {data, error} = await client.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });

        if (error || !data.user) {
          let userMessage = 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
          if (error?.code === 'email_provider_disabled') {
            userMessage = 'مزود تسجيل الدخول بالبريد الإلكتروني معطل في إعدادات المصادقة.';
          } else if (error?.code === 'email_not_confirmed') {
            userMessage = 'البريد الإلكتروني لهذا الحساب غير مؤكد بعد.';
          } else if (error?.status === 429) {
            userMessage = 'تم تجاوز عدد محاولات الدخول المسموح بها مؤقتاً. حاول لاحقاً.';
          } else if (error?.status && error.status >= 500) {
            userMessage = 'حدث خطأ في خادم المصادقة أثناء التحقق من الدخول.';
          }

          throw new Error(userMessage);
        }

        const loaded = await loadSupabaseProfile(data.user.id);
        loadedUserIdRef.current = loaded.profile.id;
        setUser(loaded.profile);
        setPermissions(loaded.permissions);
        setIsDemoMode(false);
        setAuthDebugInfo(null);

        const token = data.session?.access_token;
        if (token) {
          void fetch('/api/audit', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              action: 'auth.login_success',
              entityType: 'auth',
              departmentCode: loaded.profile.departmentCode,
              details: {method: 'password'},
            }),
          }).catch(() => undefined);
        }
      } catch (err) {
        loadedUserIdRef.current = null;
        setAuthDebugInfo(null);
        const msg = err instanceof Error ? err.message : 'تعذر تسجيل الدخول.';
        setAuthError(msg);
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    [configError, supabaseStatus],
  );

  const isDemoAllowed = supabaseStatus === 'unconfigured';

  const enterDemoPreview = useCallback(
    (roleCode: RoleCode) => {
      if (supabaseStatus !== 'unconfigured') {
        return;
      }
      setAuthError(null);
      const demoUser = getDemoProfileForRole(roleCode);
      setUser({...demoUser});
      setPermissions(computeDemoEffectivePermissions(demoUser));
      setIsDemoMode(true);
    },
    [supabaseStatus],
  );

  const switchDemoRole = useCallback(
    (roleCode: RoleCode) => {
      if (!isDemoMode || supabaseStatus !== 'unconfigured') return;
      const demoUser = getDemoProfileForRole(roleCode);
      setUser({...demoUser});
      setPermissions(computeDemoEffectivePermissions(demoUser));
    },
    [isDemoMode, supabaseStatus],
  );

  const refreshPermissions = useCallback(async () => {
    if (!user) return;

    if (isDemoMode) {
      const latestDemo =
        DEMO_USERS.find((u) => u.id === user.id) ?? getDemoProfileForRole(user.roleCode);
      setUser({...latestDemo});
      setPermissions(computeDemoEffectivePermissions(latestDemo));
      return;
    }

    try {
      const loaded = await loadSupabaseProfile(user.id);
      loadedUserIdRef.current = loaded.profile.id;
      setUser(loaded.profile);
      setPermissions(loaded.permissions);
    } catch {
      const client = getSupabaseClient();
      if (client) {
        const {data} = await client.auth.getSession();
        if (!data.session) {
          loadedUserIdRef.current = null;
          setUser(null);
          setPermissions([]);
        }
      }
    }
  }, [isDemoMode, user]);

  const signOut = useCallback(async () => {
    manualSignOutRef.current = true;
    loadedUserIdRef.current = null;
    const client = getSupabaseClient();
    if (client && !isDemoMode) {
      try {
        const {data} = await client.auth.getSession();
        const token = data.session?.access_token;
        if (token) {
          await fetch('/api/audit', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              action: 'auth.logout',
              entityType: 'auth',
            }),
          }).catch(() => undefined);
        }
      } finally {
        await client.auth.signOut();
      }
    }
    setUser(null);
    setPermissions([]);
    setIsDemoMode(false);
    setAuthError(null);
    setAuthDebugInfo(null);
  }, [isDemoMode]);

  const hasPermission = useCallback(
    (permissionCode: string) => {
      if (!user) return false;
      return permissions.includes(permissionCode);
    },
    [permissions, user],
  );

  const canAccessPage = useCallback(
    (pageKey: PageKey) => {
      if (!user) return false;
      const navItem = NAVIGATION_ITEMS.find((item) => item.key === pageKey);
      if (!navItem?.requiredPermission) return true;
      return hasPermission(navItem.requiredPermission);
    },
    [hasPermission, user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isDemoMode,
      isDemoAllowed,
      isSupabaseReady: supabaseStatus === 'ready',
      supabaseStatus,
      configError,
      authError,
      authDebugInfo: null,
      permissions,
      signInWithSupabase,
      retryConnection,
      enterDemoPreview,
      switchDemoRole,
      signOut,
      refreshPermissions,
      hasPermission,
      canAccessPage,
    }),
    [
      authDebugInfo,
      authError,
      canAccessPage,
      configError,
      enterDemoPreview,
      hasPermission,
      isDemoAllowed,
      isDemoMode,
      isLoading,
      permissions,
      refreshPermissions,
      retryConnection,
      signInWithSupabase,
      signOut,
      supabaseStatus,
      switchDemoRole,
      user,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
