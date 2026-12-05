import {ROLE_LABELS} from '@/src/config/navigation';
import {getSupabaseClient, getSupabaseInitState} from '@/src/lib/supabaseClient';
import {
  DEMO_APPROVAL_REQUESTS,
  DEMO_AUDIT_LOGS,
  DEMO_DASHBOARD_SNAPSHOT,
  DEMO_MESSAGES,
  DEMO_NOTIFICATIONS,
  DEMO_USERS,
} from '@/src/services/demoData';
import type {
  ApprovalRequestItem,
  AuditLogEntry,
  DashboardSnapshot,
  DepartmentCode,
  MessageItem,
  NotificationItem,
  RoleCode,
  UserProfile,
} from '@/src/types/erp';

export interface CreateUserInput {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  jobTitle?: string;
  roleCode: RoleCode;
  departmentCode?: DepartmentCode | '';
}

export interface UpdateUserInput {
  fullName?: string;
  phone?: string;
  jobTitle?: string;
  roleCode?: RoleCode;
  departmentCode?: DepartmentCode | '';
  isActive?: boolean;
}

export interface SendMessageInput {
  recipientId: string;
  subject: string;
  body: string;
  departmentCode?: DepartmentCode | null;
}

export interface DirectoryRecipient {
  id: string;
  fullName: string;
  jobTitle: string | null;
  roleCode: RoleCode;
  roleNameAr: string;
  departmentCode: DepartmentCode | null;
  departmentNameAr: string | null;
}

export interface ServerHealthStatus {
  ok: boolean;
  supabaseClientConfigured: boolean;
  supabaseAdminConfigured: boolean;
  env: {
    hasSupabaseUrl: boolean;
    hasPublishableKey: boolean;
    hasSecretKey: boolean;
  };
  database: {
    connected: boolean;
    authAdminReady?: boolean;
    rolesReadable: boolean;
    rolesCount: number;
    departmentsReadable: boolean;
    departmentsCount: number;
    error: string | null;
  };
}

function requireLiveClient() {
  const client = getSupabaseClient();
  if (!client) {
    const state = getSupabaseInitState();
    throw new Error(state.errorMessage || 'اتصال النظام بقاعدة البيانات غير مهيأ حالياً.');
  }
  return client;
}

async function getAccessToken(): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const {data} = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

function mapProfileRow(row: Record<string, unknown>): UserProfile {
  const roleCode = (row.role_code as RoleCode) || 'warehouse_manager';
  const dept = row.departments as {code?: string; name_ar?: string} | null | undefined;
  const roleObj = row.roles as {name_ar?: string} | null | undefined;
  return {
    id: String(row.id),
    email: String(row.email || ''),
    fullName: String(row.full_name || ''),
    phone: row.phone ? String(row.phone) : null,
    jobTitle: row.job_title ? String(row.job_title) : null,
    roleCode,
    roleNameAr: roleObj?.name_ar || ROLE_LABELS[roleCode],
    departmentCode: (dept?.code as DepartmentCode | undefined) ?? null,
    departmentNameAr: dept?.name_ar ?? null,
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

export const erpDataService = {
  async fetchServerHealth(): Promise<ServerHealthStatus> {
    try {
      const response = await fetch('/api/health', {cache: 'no-store'});
      if (!response.ok) {
        return {
          ok: false,
          supabaseClientConfigured: false,
          supabaseAdminConfigured: false,
          env: {hasSupabaseUrl: false, hasPublishableKey: false, hasSecretKey: false},
          database: {
            connected: false,
            rolesReadable: false,
            rolesCount: 0,
            departmentsReadable: false,
            departmentsCount: 0,
            error: `تعذر فحص حالة الخادم (HTTP ${response.status}).`,
          },
        };
      }
      return (await response.json()) as ServerHealthStatus;
    } catch {
      return {
        ok: false,
        supabaseClientConfigured: false,
        supabaseAdminConfigured: false,
        env: {hasSupabaseUrl: false, hasPublishableKey: false, hasSecretKey: false},
        database: {
          connected: false,
          rolesReadable: false,
          rolesCount: 0,
          departmentsReadable: false,
          departmentsCount: 0,
          error: 'فشل الوصول إلى خدمة فحص الاتصال على الخادم.',
        },
      };
    }
  },

  async fetchDashboardSnapshot(isDemoMode: boolean, currentUserId: string): Promise<DashboardSnapshot> {
    if (isDemoMode) {
      return DEMO_DASHBOARD_SNAPSHOT;
    }
    const supabase = requireLiveClient();

    const [approvalsRes, notificationsRes, auditsRes, itemsCountRes, lowAlertsRes, fuelTanksRes] =
      await Promise.all([
        supabase
          .from('approval_requests')
          .select(
            'id, request_number, department_code, request_type, title, amount, status, created_at, profiles!approval_requests_requested_by_fkey(full_name)',
          )
          .order('created_at', {ascending: false})
          .limit(6),
        supabase
          .from('notifications')
          .select('*')
          .eq('recipient_id', currentUserId)
          .order('created_at', {ascending: false})
          .limit(5),
        supabase.from('audit_logs').select('*').order('created_at', {ascending: false}).limit(5),
        supabase.from('items').select('id', {count: 'exact', head: true}).eq('is_active', true),
        supabase.rpc('get_low_stock_alerts', {p_warehouse_id: null}),
        supabase.rpc('get_fuel_tank_status_and_alerts'),
      ]);

    if (approvalsRes.error) {
      throw new Error(`تعذر قراءة سجل الطلبات: ${approvalsRes.error.message}`);
    }
    if (notificationsRes.error) {
      throw new Error(`تعذر قراءة الإشعارات: ${notificationsRes.error.message}`);
    }

    const approvals: ApprovalRequestItem[] = (approvalsRes.data ?? []).map((row: Record<string, unknown>) => {
      const requester = row.profiles as {full_name?: string} | null | undefined;
      return {
        id: String(row.id),
        requestNumber: String(row.request_number),
        departmentCode: row.department_code as DepartmentCode,
        requestType: String(row.request_type),
        title: String(row.title),
        amount: row.amount !== null && row.amount !== undefined ? Number(row.amount) : null,
        status: row.status as ApprovalRequestItem['status'],
        requestedByName: requester?.full_name || 'موظف النظام',
        createdAt: String(row.created_at),
      };
    });

    const notifications: NotificationItem[] = (notificationsRes.data ?? []).map((row: Record<string, unknown>) => ({
      id: String(row.id),
      recipientId: String(row.recipient_id),
      title: String(row.title),
      body: String(row.body),
      category: (row.category as NotificationItem['category']) || 'system',
      severity: (row.severity as NotificationItem['severity']) || 'info',
      departmentCode: (row.department_code as DepartmentCode | null) ?? null,
      linkPath: (row.link_path as NotificationItem['linkPath']) ?? null,
      isRead: Boolean(row.is_read),
      readAt: row.read_at ? String(row.read_at) : null,
      createdAt: String(row.created_at),
    }));

    const audits: AuditLogEntry[] = auditsRes.error
      ? []
      : (auditsRes.data ?? []).map((row: Record<string, unknown>) => ({
          id: String(row.id),
          actorId: row.actor_id ? String(row.actor_id) : null,
          actorName: String(row.actor_name || 'النظام'),
          actorRole: (row.actor_role as RoleCode) || 'admin',
          action: String(row.action),
          entityType: String(row.entity_type),
          entityId: row.entity_id ? String(row.entity_id) : null,
          departmentCode: (row.department_code as DepartmentCode | null) ?? null,
          details: (row.details as Record<string, unknown>) || {},
          ipAddress: row.ip_address ? String(row.ip_address) : null,
          createdAt: String(row.created_at),
        }));

    const pendingCount = approvals.filter((a) => a.status === 'pending').length;
    const totalItemsCount = !itemsCountRes.error && itemsCountRes.count !== null ? itemsCountRes.count : null;
    const lowStockAlertsCount =
      !lowAlertsRes.error && Array.isArray(lowAlertsRes.data) ? lowAlertsRes.data.length : null;

    let fuelStatusLabel = 'وحدة المحروقات غير مفعلة بعد';
    let fuelLevelPercent: number | null = null;
    if (!fuelTanksRes.error && Array.isArray(fuelTanksRes.data)) {
      const activeTanks = (fuelTanksRes.data as Record<string, unknown>[]).filter((t) => Boolean(t.is_active));
      if (activeTanks.length === 0) {
        fuelStatusLabel = 'لا توجد خزانات وقود مهيأة بعد';
      } else {
        const totalCap = activeTanks.reduce((s, t) => s + Number(t.capacity_liters || 0), 0);
        const totalCur = activeTanks.reduce((s, t) => s + Number(t.current_liters || 0), 0);
        const alertCount = activeTanks.filter((t) => String(t.alert_status) !== 'healthy').length;
        const pct = totalCap > 0 ? Math.round((totalCur / totalCap) * 100) : 0;
        fuelLevelPercent = pct;
        fuelStatusLabel =
          alertCount > 0
            ? `${pct}% متاح (${totalCur.toLocaleString('en-US')} لتر) · ${alertCount} تنبيه`
            : `${pct}% متاح (${totalCur.toLocaleString('en-US')} لتر)`;
      }
    }

    return {
      dataSource: 'supabase_live',
      sourceNote:
        'متصل بقاعدة البيانات الفعلية. مؤشرات المخازن والمحروقات محدثة مباشرة.',
      totalExpenses: null,
      totalRevenues: null,
      treasuryBalance: null,
      pendingRequestsCount: pendingCount,
      totalItemsCount,
      lowStockAlertsCount,
      fuelStatusLabel,
      fuelLevelPercent,
      monthlySeries: [],
      recentApprovals: approvals,
      recentNotifications: notifications,
      recentAudits: audits,
    };
  },

  async fetchUsers(isDemoMode: boolean): Promise<UserProfile[]> {
    if (isDemoMode) {
      return [...DEMO_USERS];
    }
    requireLiveClient();

    const token = await getAccessToken();
    if (!token) {
      throw new Error('يلزم وجود جلسة مصادقة صالحة للوصول إلى قائمة المستخدمين.');
    }

    const response = await fetch('/api/admin/users', {
      headers: {Authorization: `Bearer ${token}`},
    });
    const payload = (await response.json()) as {users?: Record<string, unknown>[]; error?: string};

    if (!response.ok) {
      throw new Error(payload.error || 'غير مصرح لك بعرض قائمة المستخدمين.');
    }

    return (payload.users ?? []).map(mapProfileRow);
  },

  async fetchMessageDirectory(isDemoMode: boolean): Promise<DirectoryRecipient[]> {
    if (isDemoMode) {
      return DEMO_USERS.filter((u) => u.isActive).map((u) => ({
        id: u.id,
        fullName: u.fullName,
        jobTitle: u.jobTitle,
        roleCode: u.roleCode,
        roleNameAr: u.roleNameAr,
        departmentCode: u.departmentCode,
        departmentNameAr: u.departmentNameAr,
      }));
    }
    const supabase = requireLiveClient();

    const {data, error} = await supabase.rpc('list_active_directory');
    if (error) {
      throw new Error(error.message);
    }

    return (data ?? []).map((row: Record<string, unknown>) => ({
      id: String(row.id),
      fullName: String(row.full_name),
      jobTitle: row.job_title ? String(row.job_title) : null,
      roleCode: row.role_code as RoleCode,
      roleNameAr: String(row.role_name_ar || ROLE_LABELS[row.role_code as RoleCode] || ''),
      departmentCode: (row.department_code as DepartmentCode | null) ?? null,
      departmentNameAr: row.department_name_ar ? String(row.department_name_ar) : null,
    }));
  },

  async createUser(isDemoMode: boolean, input: CreateUserInput): Promise<UserProfile> {
    if (isDemoMode) {
      const created: UserProfile = {
        id: `demo-user-${Date.now()}`,
        email: input.email.trim().toLowerCase(),
        fullName: input.fullName.trim(),
        phone: input.phone?.trim() || null,
        jobTitle: input.jobTitle?.trim() || null,
        roleCode: input.roleCode,
        roleNameAr: ROLE_LABELS[input.roleCode],
        departmentCode: input.departmentCode || null,
        departmentNameAr: null,
        avatarUrl: null,
        isActive: true,
        createdAt: new Date().toISOString(),
      };
      DEMO_USERS.unshift(created);
      return created;
    }
    requireLiveClient();

    const token = await getAccessToken();
    if (!token) {
      throw new Error('الجلسة غير صالحة لإنشاء المستخدم.');
    }

    const response = await fetch('/api/admin/users', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(input),
    });

    const payload = (await response.json()) as {user?: Record<string, unknown>; error?: string};
    if (!response.ok || !payload.user) {
      throw new Error(payload.error || 'تعذر إنشاء المستخدم.');
    }

    return mapProfileRow(payload.user);
  },

  async updateUser(isDemoMode: boolean, userId: string, input: UpdateUserInput): Promise<UserProfile> {
    if (isDemoMode) {
      const idx = DEMO_USERS.findIndex((u) => u.id === userId);
      if (idx === -1) {
        throw new Error('المستخدم غير موجود.');
      }
      const current = DEMO_USERS[idx];
      const nextRole = input.roleCode ?? current.roleCode;
      const updated: UserProfile = {
        ...current,
        fullName: input.fullName ?? current.fullName,
        phone: input.phone !== undefined ? input.phone : current.phone,
        jobTitle: input.jobTitle !== undefined ? input.jobTitle : current.jobTitle,
        roleCode: nextRole,
        roleNameAr: ROLE_LABELS[nextRole],
        departmentCode: input.departmentCode !== undefined ? input.departmentCode || null : current.departmentCode,
        isActive: input.isActive !== undefined ? input.isActive : current.isActive,
      };
      DEMO_USERS[idx] = updated;
      return updated;
    }
    requireLiveClient();

    const token = await getAccessToken();
    if (!token) {
      throw new Error('الجلسة غير صالحة لتعديل المستخدم.');
    }

    const response = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(input),
    });

    const payload = (await response.json()) as {user?: Record<string, unknown>; error?: string};
    if (!response.ok || !payload.user) {
      throw new Error(payload.error || 'تعذر تحديث بيانات المستخدم.');
    }

    return mapProfileRow(payload.user);
  },

  async fetchAuditLogs(
    isDemoMode: boolean,
    filters?: {
      dateFrom?: string;
      dateTo?: string;
      departmentCode?: string;
      roleCode?: string;
      actionPrefix?: string;
      search?: string;
      limit?: number;
    },
  ): Promise<AuditLogEntry[]> {
    if (isDemoMode) {
      return DEMO_AUDIT_LOGS.filter((row) => {
        if (filters?.departmentCode && row.departmentCode !== filters.departmentCode) return false;
        if (filters?.roleCode && row.actorRole !== filters.roleCode) return false;
        if (filters?.actionPrefix && !row.action.toLowerCase().startsWith(filters.actionPrefix.toLowerCase())) {
          return false;
        }
        if (filters?.dateFrom && row.createdAt.slice(0, 10) < filters.dateFrom) return false;
        if (filters?.dateTo && row.createdAt.slice(0, 10) > filters.dateTo) return false;
        if (filters?.search) {
          const q = filters.search.trim().toLowerCase();
          if (
            q &&
            !row.actorName.toLowerCase().includes(q) &&
            !row.action.toLowerCase().includes(q) &&
            !row.entityType.toLowerCase().includes(q)
          ) {
            return false;
          }
        }
        return true;
      });
    }
    const supabase = requireLiveClient();

    const {data: rpcData, error: rpcError} = await supabase.rpc('search_audit_logs', {
      p_date_from: filters?.dateFrom || null,
      p_date_to: filters?.dateTo || null,
      p_department_code: filters?.departmentCode || null,
      p_role_code: filters?.roleCode || null,
      p_action_prefix: filters?.actionPrefix || null,
      p_search: filters?.search || null,
      p_limit: filters?.limit ?? 200,
    });

    if (!rpcError && Array.isArray(rpcData)) {
      return (rpcData as Record<string, unknown>[]).map((row) => ({
        id: String(row.id),
        actorId: row.actor_id ? String(row.actor_id) : null,
        actorName: String(row.actor_name || 'النظام'),
        actorRole: (row.actor_role as RoleCode) || 'admin',
        action: String(row.action),
        entityType: String(row.entity_type),
        entityId: row.entity_id ? String(row.entity_id) : null,
        departmentCode: (row.department_code as DepartmentCode | null) ?? null,
        details: (row.details as Record<string, unknown>) || {},
        ipAddress: row.ip_address ? String(row.ip_address) : null,
        createdAt: String(row.created_at),
      }));
    }

    const {data, error} = await supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', {ascending: false})
      .limit(100);

    if (error) {
      throw new Error(error.message);
    }

    return (data ?? []).map((row: Record<string, unknown>) => ({
      id: String(row.id),
      actorId: row.actor_id ? String(row.actor_id) : null,
      actorName: String(row.actor_name || 'النظام'),
      actorRole: (row.actor_role as RoleCode) || 'admin',
      action: String(row.action),
      entityType: String(row.entity_type),
      entityId: row.entity_id ? String(row.entity_id) : null,
      departmentCode: (row.department_code as DepartmentCode | null) ?? null,
      details: (row.details as Record<string, unknown>) || {},
      ipAddress: row.ip_address ? String(row.ip_address) : null,
      createdAt: String(row.created_at),
    }));
  },

  async fetchNotifications(isDemoMode: boolean, userId: string): Promise<NotificationItem[]> {
    if (isDemoMode) {
      return [...DEMO_NOTIFICATIONS];
    }
    const supabase = requireLiveClient();

    const {data, error} = await supabase
      .from('notifications')
      .select('*')
      .eq('recipient_id', userId)
      .order('created_at', {ascending: false});

    if (error) {
      throw new Error(error.message);
    }

    return (data ?? []).map((row: Record<string, unknown>) => ({
      id: String(row.id),
      recipientId: String(row.recipient_id),
      title: String(row.title),
      body: String(row.body),
      category: (row.category as NotificationItem['category']) || 'system',
      severity: (row.severity as NotificationItem['severity']) || 'info',
      departmentCode: (row.department_code as DepartmentCode | null) ?? null,
      linkPath: (row.link_path as NotificationItem['linkPath']) ?? null,
      isRead: Boolean(row.is_read),
      readAt: row.read_at ? String(row.read_at) : null,
      createdAt: String(row.created_at),
    }));
  },

  async markNotificationRead(isDemoMode: boolean, notificationId: string): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_NOTIFICATIONS.find((n) => n.id === notificationId);
      if (target) {
        target.isRead = true;
        target.readAt = new Date().toISOString();
      }
      return;
    }
    const supabase = requireLiveClient();

    const {error} = await supabase
      .from('notifications')
      .update({is_read: true, read_at: new Date().toISOString()})
      .eq('id', notificationId);

    if (error) {
      throw new Error(error.message);
    }
  },

  async markAllNotificationsRead(isDemoMode: boolean): Promise<number> {
    if (isDemoMode) {
      const nowIso = new Date().toISOString();
      let count = 0;
      for (const n of DEMO_NOTIFICATIONS) {
        if (!n.isRead) {
          n.isRead = true;
          n.readAt = nowIso;
          count += 1;
        }
      }
      return count;
    }
    const supabase = requireLiveClient();

    const {data, error} = await supabase.rpc('mark_all_notifications_read');
    if (error) {
      throw new Error(error.message);
    }
    return Number(data ?? 0);
  },

  async fetchMessages(isDemoMode: boolean, userId: string): Promise<MessageItem[]> {
    if (isDemoMode) {
      return [...DEMO_MESSAGES];
    }
    const supabase = requireLiveClient();

    const {data, error} = await supabase
      .from('messages')
      .select(
        'id, sender_id, recipient_id, subject, body, department_code, attachment_path, is_read, read_at, created_at, sender:profiles!messages_sender_id_fkey(full_name, role_code), recipient:profiles!messages_recipient_id_fkey(full_name)',
      )
      .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
      .order('created_at', {ascending: false});

    if (error) {
      throw new Error(error.message);
    }

    return (data ?? []).map((row: Record<string, unknown>) => {
      const sender = row.sender as {full_name?: string; role_code?: RoleCode} | null | undefined;
      const recipient = row.recipient as {full_name?: string} | null | undefined;
      return {
        id: String(row.id),
        senderId: String(row.sender_id),
        senderName: sender?.full_name || 'موظف',
        senderRole: sender?.role_code || 'admin',
        recipientId: String(row.recipient_id),
        recipientName: recipient?.full_name || 'موظف',
        subject: String(row.subject),
        body: String(row.body),
        departmentCode: (row.department_code as DepartmentCode | null) ?? null,
        attachmentPath: row.attachment_path ? String(row.attachment_path) : null,
        isRead: Boolean(row.is_read),
        readAt: row.read_at ? String(row.read_at) : null,
        createdAt: String(row.created_at),
      };
    });
  },

  async markMessageRead(isDemoMode: boolean, messageId: string): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_MESSAGES.find((m) => m.id === messageId);
      if (target) {
        target.isRead = true;
        target.readAt = new Date().toISOString();
      }
      return;
    }
    const supabase = requireLiveClient();

    const {error} = await supabase
      .from('messages')
      .update({is_read: true, read_at: new Date().toISOString()})
      .eq('id', messageId);

    if (error) {
      throw new Error(error.message);
    }
  },

  async sendMessage(
    isDemoMode: boolean,
    sender: UserProfile,
    input: SendMessageInput,
  ): Promise<MessageItem> {
    if (isDemoMode) {
      const recipient = DEMO_USERS.find((u) => u.id === input.recipientId) ?? DEMO_USERS[0];
      const msg: MessageItem = {
        id: `demo-msg-${Date.now()}`,
        senderId: sender.id,
        senderName: sender.fullName,
        senderRole: sender.roleCode,
        recipientId: recipient.id,
        recipientName: recipient.fullName,
        subject: input.subject.trim(),
        body: input.body.trim(),
        departmentCode: input.departmentCode ?? null,
        attachmentPath: null,
        isRead: false,
        readAt: null,
        createdAt: new Date().toISOString(),
      };
      DEMO_MESSAGES.unshift(msg);
      return msg;
    }
    const supabase = requireLiveClient();

    const {data, error} = await supabase
      .from('messages')
      .insert({
        sender_id: sender.id,
        recipient_id: input.recipientId,
        subject: input.subject.trim(),
        body: input.body.trim(),
        department_code: input.departmentCode ?? null,
      })
      .select(
        'id, sender_id, recipient_id, subject, body, department_code, attachment_path, is_read, read_at, created_at, recipient:profiles!messages_recipient_id_fkey(full_name)',
      )
      .single();

    if (error || !data) {
      throw new Error(error?.message || 'تعذر إرسال الرسالة.');
    }

    const recipient = (data as Record<string, unknown>).recipient as {full_name?: string} | null | undefined;
    return {
      id: String(data.id),
      senderId: sender.id,
      senderName: sender.fullName,
      senderRole: sender.roleCode,
      recipientId: String(data.recipient_id),
      recipientName: recipient?.full_name || 'مستلم',
      subject: String(data.subject),
      body: String(data.body),
      departmentCode: (data.department_code as DepartmentCode | null) ?? null,
      attachmentPath: data.attachment_path ? String(data.attachment_path) : null,
      isRead: Boolean(data.is_read),
      readAt: null,
      createdAt: String(data.created_at),
    };
  },

  async fetchApprovals(isDemoMode: boolean): Promise<ApprovalRequestItem[]> {
    if (isDemoMode) {
      return [...DEMO_APPROVAL_REQUESTS];
    }
    const supabase = requireLiveClient();

    const {data, error} = await supabase
      .from('approval_requests')
      .select(
        'id, request_number, department_code, request_type, title, amount, status, created_at, profiles!approval_requests_requested_by_fkey(full_name)',
      )
      .order('created_at', {ascending: false});

    if (error) {
      throw new Error(error.message);
    }

    return (data ?? []).map((row: Record<string, unknown>) => {
      const requester = row.profiles as {full_name?: string} | null | undefined;
      return {
        id: String(row.id),
        requestNumber: String(row.request_number),
        departmentCode: row.department_code as DepartmentCode,
        requestType: String(row.request_type),
        title: String(row.title),
        amount: row.amount !== null && row.amount !== undefined ? Number(row.amount) : null,
        status: row.status as ApprovalRequestItem['status'],
        requestedByName: requester?.full_name || 'موظف',
        createdAt: String(row.created_at),
      };
    });
  },
};
