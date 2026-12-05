import 'dotenv/config';
import express, {type NextFunction, type Request, type Response} from 'express';
import path from 'path';
import {fileURLToPath} from 'url';
import {createClient, type SupabaseClient} from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim();
const SUPABASE_PUBLISHABLE_KEY = (process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
const SUPABASE_SECRET_KEY = (process.env.SUPABASE_SECRET_KEY || '').trim();

const hasUrl = Boolean(SUPABASE_URL);
const hasPublishableKey = Boolean(SUPABASE_PUBLISHABLE_KEY);
const hasSecretKey = Boolean(SUPABASE_SECRET_KEY);

const isSupabasePublicConfigured = Boolean(hasUrl && hasPublishableKey);
const isSupabaseAdminReady = Boolean(hasUrl && hasPublishableKey && hasSecretKey);

const supabaseAdmin: SupabaseClient | null =
  hasUrl && hasSecretKey
    ? createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
        auth: {autoRefreshToken: false, persistSession: false},
      })
    : null;

const supabaseAuthVerifier: SupabaseClient | null =
  hasUrl && hasPublishableKey
    ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: {autoRefreshToken: false, persistSession: false},
      })
    : null;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VALID_ROLES = new Set(['admin', 'accountant', 'warehouse_manager']);
const VALID_DEPARTMENTS = new Set([
  'general_admin',
  'accounting',
  'warehouses',
  'missions',
  'catering',
  'housing',
  'vegetables',
  'fuel',
]);
const ALLOWED_CLIENT_AUDIT_ACTIONS = new Set([
  'ui.page_view',
  'report.export',
  'auth.login_success',
  'auth.logout',
]);

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const apiRateBuckets = new Map<string, RateLimitBucket>();

function apiRateLimiter(req: Request, res: Response, next: NextFunction): void {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const windowMs = 60_000;
  const maxRequests = 120;

  const existing = apiRateBuckets.get(ip);
  if (!existing || now > existing.resetAt) {
    apiRateBuckets.set(ip, {count: 1, resetAt: now + windowMs});
    next();
    return;
  }

  existing.count += 1;
  if (existing.count > maxRequests) {
    res.status(429).json({error: 'تم تجاوز الحد المسموح للطلبات. يرجى المحاولة بعد قليل.'});
    return;
  }
  next();
}

interface AuthenticatedUser {
  id: string;
  email: string;
  roleCode: 'admin' | 'accountant' | 'warehouse_manager';
  fullName: string;
  isActive: boolean;
}

interface AuthenticatedRequest extends Request {
  authUser?: AuthenticatedUser;
}

async function requireAuthenticatedUser(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (!supabaseAdmin || !supabaseAuthVerifier) {
    res.status(503).json({
      error: 'خدمة المصادقة وقاعدة البيانات غير مهيأة بالكامل على الخادم.',
    });
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({error: 'مطلوب رمز مصادقة صالح في الترويسة.'});
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({error: 'رمز المصادقة فارغ.'});
    return;
  }

  try {
    const {data: userData, error: userError} = await supabaseAuthVerifier.auth.getUser(token);
    if (userError || !userData.user) {
      res.status(401).json({error: 'جلسة الدخول غير صالحة أو منتهية.'});
      return;
    }

    const {data: profile, error: profileError} = await supabaseAdmin
      .from('profiles')
      .select('id, email, full_name, role_code, is_active')
      .eq('id', userData.user.id)
      .maybeSingle();

    if (profileError || !profile) {
      res.status(403).json({error: 'لم يتم العثور على ملف تعريف مفعل لهذا الحساب.'});
      return;
    }

    if (!profile.is_active) {
      res.status(403).json({error: 'هذا الحساب موقوف حالياً. تواصل مع الإدارة العامة.'});
      return;
    }

    if (!VALID_ROLES.has(String(profile.role_code))) {
      res.status(403).json({error: 'الدور المسجل لهذا الحساب غير معترف به.'});
      return;
    }

    req.authUser = {
      id: profile.id,
      email: profile.email,
      roleCode: profile.role_code as AuthenticatedUser['roleCode'],
      fullName: profile.full_name,
      isActive: profile.is_active,
    };

    next();
  } catch {
    res.status(500).json({error: 'تعذر التحقق من صلاحية الجلسة.'});
  }
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.roleCode !== 'admin') {
    res.status(403).json({error: 'هذه العملية مقتصرة على مدير النظام فقط.'});
    return;
  }
  next();
}

async function writeServerAuditLog(params: {
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  departmentCode?: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
}): Promise<void> {
  if (!supabaseAdmin) return;
  const {error} = await supabaseAdmin.from('audit_logs').insert({
    actor_id: params.actorId,
    actor_name: params.actorName,
    actor_role: params.actorRole,
    action: params.action,
    entity_type: params.entityType,
    entity_id: params.entityId ?? null,
    department_code: params.departmentCode ?? null,
    details: params.details ?? {},
    ip_address: params.ipAddress ?? null,
  });

  if (error) {
    console.error('Failed to persist server audit log:', error.message);
  }
}

async function syncPrimaryOrgAssignment(
  profileId: string,
  departmentId: string | null,
  actorId: string,
): Promise<void> {
  if (!supabaseAdmin) return;
  const todayIso = new Date().toISOString().slice(0, 10);

  const {error: closeErr} = await supabaseAdmin
    .from('user_org_assignments')
    .update({is_primary: false, is_active: false, ends_at: todayIso})
    .eq('profile_id', profileId)
    .eq('is_primary', true)
    .eq('is_active', true);

  if (closeErr) {
    if (closeErr.code === '42P01' || closeErr.message?.includes('user_org_assignments')) {
      return;
    }
    console.error('Failed to close prior primary org assignment:', closeErr.message);
    return;
  }

  if (departmentId) {
    const {error: insertErr} = await supabaseAdmin.from('user_org_assignments').insert({
      profile_id: profileId,
      department_id: departmentId,
      assignment_role: 'member',
      is_primary: true,
      is_active: true,
      starts_at: todayIso,
      assigned_by: actorId,
    });
    if (insertErr) {
      console.error('Failed to sync new primary org assignment:', insertErr.message);
    }
  }
}

async function createAppServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  app.use('/api', apiRateLimiter);
  app.use(express.json({limit: '256kb'}));

  // Public runtime config for browser Supabase client (NEVER includes SUPABASE_SECRET_KEY)
  app.get('/api/public-config', (_req: Request, res: Response) => {
    const anyConfigured = hasUrl || hasPublishableKey || hasSecretKey;
    if (!isSupabasePublicConfigured) {
      res.json({
        configured: false,
        partiallyConfigured: anyConfigured,
        projectUrl: null,
        publishableKey: null,
      });
      return;
    }

    res.json({
      configured: true,
      partiallyConfigured: false,
      projectUrl: SUPABASE_URL,
      publishableKey: SUPABASE_PUBLISHABLE_KEY,
    });
  });

  // Safe connectivity & table verification endpoint (no keys, secrets, or sensitive data)
  app.get('/api/health', async (_req: Request, res: Response) => {
    let dbConnected = false;
    let authAdminReady = false;
    let rolesReadable = false;
    let rolesCount = 0;
    let departmentsReadable = false;
    let departmentsCount = 0;
    let dbError: string | null = null;

    if (supabaseAdmin) {
      try {
        const [rolesRes, deptsRes, authAdminRes] = await Promise.all([
          supabaseAdmin.from('roles').select('id', {count: 'exact', head: false}),
          supabaseAdmin.from('departments').select('id', {count: 'exact', head: false}),
          supabaseAdmin.auth.admin.listUsers({page: 1, perPage: 1}),
        ]);

        authAdminReady = !authAdminRes.error;

        if (!rolesRes.error) {
          rolesReadable = true;
          rolesCount = rolesRes.data?.length ?? 0;
        }
        if (!deptsRes.error) {
          departmentsReadable = true;
          departmentsCount = deptsRes.data?.length ?? 0;
        }

        dbConnected = rolesReadable && departmentsReadable;
        if (!dbConnected) {
          const rawError =
            rolesRes.error?.message ||
            deptsRes.error?.message ||
            authAdminRes.error?.message ||
            'تعذر قراءة جداول قاعدة البيانات الأساسية.';

          if (authAdminReady && rawError.toLowerCase().includes('permission denied')) {
            dbError =
              'خدمة المصادقة جاهزة، لكن قاعدة البيانات ترفض قراءة الجداول الأساسية؛ يرجى مراجعة صلاحيات الوصول.';
          } else {
            dbError = 'تعذر قراءة بيانات التحقق الأساسية من قاعدة البيانات.';
          }
        }
      } catch {
        dbConnected = false;
        dbError = 'فشل الاتصال بخدمة قاعدة البيانات.';
      }
    } else if (hasUrl || hasPublishableKey || hasSecretKey) {
      dbError = 'إعدادات الاتصال بقاعدة البيانات على الخادم غير مكتملة.';
    } else {
      dbError = 'لم يتم ضبط إعدادات الاتصال بقاعدة البيانات.';
    }

    res.json({
      ok: true,
      service: 'nizam-erp-server',
      supabaseClientConfigured: isSupabasePublicConfigured,
      supabaseAdminConfigured: isSupabaseAdminReady,
      env: {
        hasSupabaseUrl: hasUrl,
        hasPublishableKey,
        hasSecretKey,
      },
      database: {
        connected: dbConnected,
        authAdminReady,
        rolesReadable,
        rolesCount,
        departmentsReadable,
        departmentsCount,
        error: dbError,
      },
    });
  });

  app.get(
    '/api/admin/users',
    requireAuthenticatedUser,
    requireAdmin,
    async (_req: AuthenticatedRequest, res: Response) => {
      if (!supabaseAdmin) {
        res.status(503).json({error: 'خدمة الإدارة غير مفعلة.'});
        return;
      }

      const {data, error} = await supabaseAdmin
        .from('profiles')
        .select(
          'id, email, full_name, phone, job_title, role_id, role_code, department_id, is_active, created_at, updated_at, departments(id, code, name_ar), roles(id, code, name_ar)',
        )
        .order('created_at', {ascending: false});

      if (error) {
        res.status(500).json({error: 'تعذر جلب قائمة المستخدمين.'});
        return;
      }

      res.json({users: data ?? []});
    },
  );

  app.post(
    '/api/admin/users',
    requireAuthenticatedUser,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!supabaseAdmin || !req.authUser) {
        res.status(503).json({error: 'خدمة الإدارة غير مفعلة.'});
        return;
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
      const jobTitle = typeof body.jobTitle === 'string' ? body.jobTitle.trim() : '';
      const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
      const roleCode = typeof body.roleCode === 'string' ? body.roleCode.trim() : '';
      const departmentCode = typeof body.departmentCode === 'string' ? body.departmentCode.trim() : '';

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({error: 'يرجى إدخال بريد إلكتروني صحيح.'});
        return;
      }
      if (password.length < 8 || password.length > 128) {
        res.status(400).json({error: 'يجب أن تتراوح كلمة المرور المبدئية بين 8 و 128 حرفاً.'});
        return;
      }
      if (!fullName || fullName.length > 120) {
        res.status(400).json({error: 'يرجى إدخال الاسم الكامل للموظف (بحد أقصى 120 حرفاً).'});
        return;
      }
      if (!VALID_ROLES.has(roleCode)) {
        res.status(400).json({error: 'الدور الوظيفي المحدد غير صالح.'});
        return;
      }
      if (departmentCode && !VALID_DEPARTMENTS.has(departmentCode)) {
        res.status(400).json({error: 'رمز القسم المحدد غير صالح.'});
        return;
      }

      const {data: roleRow, error: roleError} = await supabaseAdmin
        .from('roles')
        .select('id, code')
        .eq('code', roleCode)
        .single();

      if (roleError || !roleRow) {
        res.status(400).json({error: 'تعذر العثور على الدور المطلوب في قاعدة البيانات.'});
        return;
      }

      let departmentId: string | null = null;
      if (departmentCode) {
        const {data: deptRow, error: deptError} = await supabaseAdmin
          .from('departments')
          .select('id')
          .eq('code', departmentCode)
          .maybeSingle();
        if (deptError || !deptRow) {
          res.status(400).json({error: 'تعذر العثور على القسم المطلوب في قاعدة البيانات.'});
          return;
        }
        departmentId = deptRow.id;
      }

      const {data: createdAuth, error: authCreateError} = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {full_name: fullName},
      });

      if (authCreateError || !createdAuth.user) {
        res.status(400).json({error: authCreateError?.message || 'فشل إنشاء حساب المصادقة للمستخدم.'});
        return;
      }

      const {data: insertedProfile, error: profileInsertError} = await supabaseAdmin
        .from('profiles')
        .insert({
          id: createdAuth.user.id,
          email,
          full_name: fullName,
          phone: phone || null,
          job_title: jobTitle || null,
          role_id: roleRow.id,
          role_code: roleRow.code,
          department_id: departmentId,
          is_active: true,
          created_by: req.authUser.id,
        })
        .select(
          'id, email, full_name, phone, job_title, role_id, role_code, department_id, is_active, created_at, updated_at, departments(id, code, name_ar), roles(id, code, name_ar)',
        )
        .single();

      if (profileInsertError) {
        await supabaseAdmin.auth.admin.deleteUser(createdAuth.user.id);
        res.status(500).json({error: 'تم إنشاء حساب الدخول لكن تعذر حفظ ملف الموظف. تم التراجع عن العملية.'});
        return;
      }

      if (departmentId) {
        await syncPrimaryOrgAssignment(createdAuth.user.id, departmentId, req.authUser.id);
      }

      await writeServerAuditLog({
        actorId: req.authUser.id,
        actorName: req.authUser.fullName,
        actorRole: req.authUser.roleCode,
        action: 'user.create',
        entityType: 'profiles',
        entityId: createdAuth.user.id,
        departmentCode: departmentCode || 'general_admin',
        details: {email, roleCode, fullName},
        ipAddress: req.ip || null,
      });

      res.status(201).json({user: insertedProfile});
    },
  );

  app.patch(
    '/api/admin/users/:id',
    requireAuthenticatedUser,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!supabaseAdmin || !req.authUser) {
        res.status(503).json({error: 'خدمة الإدارة غير مفعلة.'});
        return;
      }

      const targetUserId = req.params.id;
      if (!targetUserId || !UUID_REGEX.test(targetUserId)) {
        res.status(400).json({error: 'معرف المستخدم غير صالح.'});
        return;
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const updates: Record<string, unknown> = {};

      if (typeof body.fullName === 'string') {
        const trimmedName = body.fullName.trim();
        if (!trimmedName || trimmedName.length > 120) {
          res.status(400).json({error: 'الاسم الكامل غير صالح.'});
          return;
        }
        updates.full_name = trimmedName;
      }
      if (typeof body.jobTitle === 'string') {
        updates.job_title = body.jobTitle.trim().slice(0, 100) || null;
      }
      if (typeof body.phone === 'string') {
        updates.phone = body.phone.trim().slice(0, 32) || null;
      }
      if (typeof body.isActive === 'boolean') {
        if (targetUserId === req.authUser.id && body.isActive === false) {
          res.status(400).json({error: 'لا يمكنك تعطيل حسابك الإداري الحالي.'});
          return;
        }
        updates.is_active = body.isActive;
      }
      if (typeof body.roleCode === 'string') {
        const nextRole = body.roleCode.trim();
        if (!VALID_ROLES.has(nextRole)) {
          res.status(400).json({error: 'الدور الوظيفي غير صالح.'});
          return;
        }
        if (targetUserId === req.authUser.id && nextRole !== 'admin') {
          res.status(400).json({error: 'لا يمكنك تخفيض صلاحيات حسابك الإداري الحالي.'});
          return;
        }
        const {data: roleRow} = await supabaseAdmin
          .from('roles')
          .select('id, code')
          .eq('code', nextRole)
          .single();
        if (!roleRow) {
          res.status(400).json({error: 'الدور غير موجود.'});
          return;
        }
        updates.role_id = roleRow.id;
        updates.role_code = roleRow.code;
      }
      if (typeof body.departmentCode === 'string') {
        const deptCode = body.departmentCode.trim();
        if (deptCode === '') {
          updates.department_id = null;
        } else {
          if (!VALID_DEPARTMENTS.has(deptCode)) {
            res.status(400).json({error: 'رمز القسم غير صالح.'});
            return;
          }
          const {data: deptRow} = await supabaseAdmin
            .from('departments')
            .select('id')
            .eq('code', deptCode)
            .maybeSingle();
          if (!deptRow) {
            res.status(400).json({error: 'القسم غير موجود في قاعدة البيانات.'});
            return;
          }
          updates.department_id = deptRow.id;
        }
      }

      if (Object.keys(updates).length === 0) {
        res.status(400).json({error: 'لا توجد حقول صالحة للتحديث.'});
        return;
      }

      const {data: updatedUser, error: updateError} = await supabaseAdmin
        .from('profiles')
        .update(updates)
        .eq('id', targetUserId)
        .select(
          'id, email, full_name, phone, job_title, role_id, role_code, department_id, is_active, created_at, updated_at, departments(id, code, name_ar), roles(id, code, name_ar)',
        )
        .maybeSingle();

      if (updateError) {
        res.status(500).json({error: 'تعذر تحديث بيانات المستخدم.'});
        return;
      }
      if (!updatedUser) {
        res.status(404).json({error: 'لم يتم العثور على المستخدم المطلوب.'});
        return;
      }

      if ('department_id' in updates) {
        await syncPrimaryOrgAssignment(
          targetUserId,
          (updates.department_id as string | null) ?? null,
          req.authUser.id,
        );
      }

      await writeServerAuditLog({
        actorId: req.authUser.id,
        actorName: req.authUser.fullName,
        actorRole: req.authUser.roleCode,
        action: 'user.update',
        entityType: 'profiles',
        entityId: targetUserId,
        departmentCode: 'general_admin',
        details: {updatedFields: Object.keys(updates)},
        ipAddress: req.ip || null,
      });

      res.json({user: updatedUser});
    },
  );

  app.post('/api/audit', requireAuthenticatedUser, async (req: AuthenticatedRequest, res: Response) => {
    if (!supabaseAdmin || !req.authUser) {
      res.status(503).json({error: 'خدمة التدقيق غير مهيأة.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const action = typeof body.action === 'string' ? body.action.trim() : '';
    const entityType = typeof body.entityType === 'string' ? body.entityType.trim() : '';
    const entityIdRaw = typeof body.entityId === 'string' ? body.entityId.trim() : '';
    const departmentCodeRaw = typeof body.departmentCode === 'string' ? body.departmentCode.trim() : '';
    const details =
      body.details && typeof body.details === 'object' && !Array.isArray(body.details)
        ? (body.details as Record<string, unknown>)
        : {};

    if (!action || !entityType || entityType.length > 64) {
      res.status(400).json({error: 'حقول الحدث والكيان مطلوبة وبصيغة صالحة.'});
      return;
    }

    if (!ALLOWED_CLIENT_AUDIT_ACTIONS.has(action)) {
      res.status(403).json({error: 'نوع الحدث المرسل غير مسموح تسجيله من الواجهة الأمامية.'});
      return;
    }

    if (entityIdRaw && !UUID_REGEX.test(entityIdRaw)) {
      res.status(400).json({error: 'معرف السجل غير صالح.'});
      return;
    }

    if (departmentCodeRaw && !VALID_DEPARTMENTS.has(departmentCodeRaw)) {
      res.status(400).json({error: 'رمز القسم غير صالح.'});
      return;
    }

    await writeServerAuditLog({
      actorId: req.authUser.id,
      actorName: req.authUser.fullName,
      actorRole: req.authUser.roleCode,
      action,
      entityType,
      entityId: entityIdRaw || null,
      departmentCode: departmentCodeRaw || null,
      details,
      ipAddress: req.ip || null,
    });

    res.status(201).json({ok: true});
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({error: 'صيغة JSON المرسلة غير صالحة.'});
      return;
    }
    if (req.path.startsWith('/api/')) {
      res.status(500).json({error: 'حدث خطأ غير متوقع في الخادم.'});
      return;
    }
    next(err);
  });

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Nizam ERP server listening on http://0.0.0.0:${PORT}`);
  });
}

createAppServer().catch((err) => {
  console.error('Failed to start Nizam ERP server:', err);
  process.exit(1);
});
