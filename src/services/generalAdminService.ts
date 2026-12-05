import {DEPARTMENTS_CATALOG, ROLES_CATALOG} from '@/src/config/navigation';
import {getSupabaseClient, getSupabaseInitState} from '@/src/lib/supabaseClient';
import {DEMO_USERS} from '@/src/services/demoData';
import {erpDataService, type DirectoryRecipient} from '@/src/services/erpDataService';
import {
  DEMO_ADMIN_CORRESPONDENCE,
  DEMO_ADMIN_DELEGATIONS,
  DEMO_ADMIN_DIRECTIVES,
  DEMO_ADMIN_TASKS,
  DEMO_CAMP_ADMIN_SETTINGS,
  DEMO_DEPT_PERFORMANCE,
  DEMO_DIRECTIVE_ACKNOWLEDGMENTS,
  DEMO_DIRECTIVE_COMPLIANCE,
  DEMO_ORG_UNITS,
  DEMO_UNIFIED_APPROVALS,
  DEMO_USER_ORG_ASSIGNMENTS,
  DEMO_USER_PERMISSION_OVERRIDES,
} from '@/src/services/generalAdminDemoData';
import type {
  AdminCorrespondence,
  AdminCorrespondenceAction,
  AdminDelegation,
  AdminDirective,
  AdminDirectiveAcknowledgment,
  AdminDirectivePriority,
  AdminDirectiveStatus,
  AdminDirectiveTarget,
  AdminDirectiveType,
  AdminExecutiveOverview,
  AdminTask,
  AdminTaskPriority,
  AdminTaskStatus,
  AdminTaskUpdate,
  CampAdminSettings,
  CorrespondenceActionType,
  CorrespondenceDirection,
  CorrespondencePriority,
  CorrespondenceStatus,
  DepartmentCode,
  DirectiveReadinessResult,
  OrgAssignmentRole,
  OrgUnit,
  OrgUnitType,
  PageKey,
  PermissionCatalogItem,
  RoleCode,
  RptDepartmentPerformanceRow,
  RptDirectiveComplianceRow,
  UnifiedPendingApproval,
  UserOrgAssignment,
  UserPermissionOverrideRow,
  UserProfile,
} from '@/src/types/erp';

const NEVER_DELEGABLE_PERMS = new Set([
  'users.manage',
  'settings.manage',
  'general_admin.permissions.manage',
  'general_admin.delegations.manage',
  'general_admin.org.manage',
]);

function requireLiveClient() {
  const client = getSupabaseClient();
  if (!client) {
    const state = getSupabaseInitState();
    throw new Error(state.errorMessage || 'اتصال النظام بقاعدة البيانات غير مهيأ حالياً.');
  }
  return client;
}

function mapDeptName(code: string | null | undefined): string {
  if (!code) return '';
  return DEPARTMENTS_CATALOG[code as DepartmentCode]?.nameAr || code;
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_');
}

const demoUploadedAttachmentFiles = new Map<string, {file: File; filename: string}>();

function extractDisplayFilename(storagePath: string): string {
  const rawName = storagePath.split('/').pop() || 'attachment';
  return rawName.replace(/^\d{10,}_/, '') || rawName;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(blobUrl);
  }, 5000);
}

export interface SaveOrgUnitInput {
  id?: string | null;
  code: string;
  nameAr: string;
  departmentCode: DepartmentCode;
  parentId?: string | null;
  unitType: OrgUnitType;
  headProfileId?: string | null;
  descriptionAr?: string | null;
  sortOrder: number;
  isActive: boolean;
}

export interface SaveUserOrgAssignmentInput {
  assignmentId?: string | null;
  profileId: string;
  departmentCode: DepartmentCode;
  orgUnitId?: string | null;
  assignmentRole: OrgAssignmentRole;
  titleAr?: string | null;
  isPrimary: boolean;
  isActive: boolean;
  startsAt: string;
  endsAt?: string | null;
  notes?: string | null;
}

export interface CreateDelegationInput {
  delegatorId?: string | null;
  delegateId: string;
  permissionCode: string;
  departmentCode?: DepartmentCode | null;
  orgUnitId?: string | null;
  reason: string;
  startsAt: string;
  endsAt: string;
}

export interface SaveDirectiveInput {
  id?: string;
  directiveDate: string;
  directiveType: AdminDirectiveType;
  priority: AdminDirectivePriority;
  title: string;
  summary?: string | null;
  body: string;
  issuingDepartmentCode: DepartmentCode;
  requiresAcknowledgment: boolean;
  effectiveFrom: string;
  effectiveTo?: string | null;
  attachmentPath?: string | null;
  targets: AdminDirectiveTarget[];
}

export interface CreateCorrespondenceInput {
  correspondenceDate: string;
  direction: CorrespondenceDirection;
  priority: CorrespondencePriority;
  subject: string;
  body: string;
  externalParty?: string | null;
  referenceNo?: string | null;
  originDepartmentCode?: DepartmentCode | null;
  currentDepartmentCode?: DepartmentCode | null;
  currentAssigneeId?: string | null;
  dueDate?: string | null;
  attachmentPath?: string | null;
}

export interface ActCorrespondenceInput {
  correspondenceId: string;
  actionType: Exclude<CorrespondenceActionType, 'create'>;
  toDepartmentCode?: DepartmentCode | null;
  toUserId?: string | null;
  comment: string;
  attachmentPath?: string | null;
}

export interface CreateAdminTaskInput {
  title: string;
  description?: string | null;
  priority: AdminTaskPriority;
  sourceDirectiveId?: string | null;
  sourceCorrespondenceId?: string | null;
  departmentCode?: DepartmentCode | null;
  orgUnitId?: string | null;
  assignedToId: string;
  dueDate: string;
}

export interface UpdateAdminTaskInput {
  taskId: string;
  progressPercent: number;
  status: AdminTaskStatus;
  notes: string;
  attachmentPath?: string | null;
}

export const generalAdminService = {
  async fetchDirectoryStaff(isDemoMode: boolean): Promise<DirectoryRecipient[]> {
    return erpDataService.fetchMessageDirectory(isDemoMode);
  },

  async fetchCampSettings(isDemoMode: boolean): Promise<CampAdminSettings> {
    if (isDemoMode) {
      return {...DEMO_CAMP_ADMIN_SETTINGS};
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('get_camp_admin_settings');
    if (error || !data) {
      throw new Error(error?.message || 'تعذر تحميل إعدادات الإدارة العامة.');
    }
    const row = data as Record<string, unknown>;
    return {
      id: String(row.id),
      campNameAr: String(row.camp_name_ar || ''),
      campCode: String(row.camp_code || ''),
      commanderTitleAr: String(row.commander_title_ar || ''),
      approvalSlaHours: Number(row.approval_sla_hours ?? 48),
      taskOverdueAlertDays: Number(row.task_overdue_alert_days ?? 3),
      requireDirectiveAckDefault: Boolean(row.require_directive_ack_default),
      updatedAt: String(row.updated_at || new Date().toISOString()),
    };
  },

  async saveCampSettings(
    isDemoMode: boolean,
    input: Omit<CampAdminSettings, 'id' | 'updatedAt'>,
  ): Promise<CampAdminSettings> {
    if (isDemoMode) {
      DEMO_CAMP_ADMIN_SETTINGS.campNameAr = input.campNameAr.trim();
      DEMO_CAMP_ADMIN_SETTINGS.campCode = input.campCode.trim();
      DEMO_CAMP_ADMIN_SETTINGS.commanderTitleAr = input.commanderTitleAr.trim();
      DEMO_CAMP_ADMIN_SETTINGS.approvalSlaHours = input.approvalSlaHours;
      DEMO_CAMP_ADMIN_SETTINGS.taskOverdueAlertDays = input.taskOverdueAlertDays;
      DEMO_CAMP_ADMIN_SETTINGS.requireDirectiveAckDefault = input.requireDirectiveAckDefault;
      DEMO_CAMP_ADMIN_SETTINGS.updatedAt = new Date().toISOString();
      return {...DEMO_CAMP_ADMIN_SETTINGS};
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('save_camp_admin_settings', {
      p_camp_name_ar: input.campNameAr,
      p_camp_code: input.campCode,
      p_commander_title_ar: input.commanderTitleAr,
      p_approval_sla_hours: input.approvalSlaHours,
      p_task_overdue_alert_days: input.taskOverdueAlertDays,
      p_require_directive_ack_default: input.requireDirectiveAckDefault,
    });
    if (error || !data) {
      throw new Error(error?.message || 'تعذر حفظ إعدادات المعسكر.');
    }
    const row = data as Record<string, unknown>;
    return {
      id: String(row.id),
      campNameAr: String(row.camp_name_ar),
      campCode: String(row.camp_code),
      commanderTitleAr: String(row.commander_title_ar),
      approvalSlaHours: Number(row.approval_sla_hours),
      taskOverdueAlertDays: Number(row.task_overdue_alert_days),
      requireDirectiveAckDefault: Boolean(row.require_directive_ack_default),
      updatedAt: String(row.updated_at),
    };
  },

  async fetchOrgUnits(isDemoMode: boolean): Promise<OrgUnit[]> {
    if (isDemoMode) {
      return [...DEMO_ORG_UNITS].sort((a, b) => a.sortOrder - b.sortOrder);
    }
    const supabase = requireLiveClient();
    const [unitsRes, deptsRes, staff] = await Promise.all([
      supabase.from('org_units').select('*').order('sort_order', {ascending: true}).order('name_ar'),
      supabase.from('departments').select('id, code, name_ar'),
      erpDataService.fetchMessageDirectory(false).catch(() => [] as DirectoryRecipient[]),
    ]);
    if (unitsRes.error) {
      throw new Error(unitsRes.error.message);
    }

    const deptById = new Map<string, {code: DepartmentCode; nameAr: string}>();
    for (const d of (deptsRes.data ?? []) as Record<string, unknown>[]) {
      deptById.set(String(d.id), {
        code: d.code as DepartmentCode,
        nameAr: String(d.name_ar),
      });
    }
    const staffById = new Map(staff.map((s) => [s.id, s.fullName]));
    const rawUnits = (unitsRes.data ?? []) as Record<string, unknown>[];
    const unitNameById = new Map(rawUnits.map((u) => [String(u.id), String(u.name_ar)]));

    return rawUnits.map((row) => {
      const dept = deptById.get(String(row.department_id));
      const parentId = row.parent_id ? String(row.parent_id) : null;
      const headId = row.head_profile_id ? String(row.head_profile_id) : null;
      return {
        id: String(row.id),
        code: String(row.code),
        nameAr: String(row.name_ar),
        departmentId: String(row.department_id),
        departmentCode: dept?.code ?? 'general_admin',
        departmentNameAr: dept?.nameAr ?? 'غير محدد',
        parentId,
        parentNameAr: parentId ? unitNameById.get(parentId) ?? null : null,
        unitType: (row.unit_type as OrgUnitType) || 'section',
        headProfileId: headId,
        headNameAr: headId ? staffById.get(headId) ?? null : null,
        descriptionAr: row.description_ar ? String(row.description_ar) : null,
        sortOrder: Number(row.sort_order ?? 0),
        isActive: Boolean(row.is_active),
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      };
    });
  },

  async saveOrgUnit(isDemoMode: boolean, input: SaveOrgUnitInput): Promise<OrgUnit> {
    if (isDemoMode) {
      const staff = DEMO_USERS.find((u) => u.id === input.headProfileId);
      const parent = DEMO_ORG_UNITS.find((u) => u.id === input.parentId);
      const deptName = mapDeptName(input.departmentCode);
      if (input.id) {
        const idx = DEMO_ORG_UNITS.findIndex((u) => u.id === input.id);
        if (idx === -1) throw new Error('الوحدة الإدارية غير موجودة.');
        const updated: OrgUnit = {
          ...DEMO_ORG_UNITS[idx],
          code: input.code.trim().toUpperCase(),
          nameAr: input.nameAr.trim(),
          departmentCode: input.departmentCode,
          departmentNameAr: deptName,
          parentId: input.parentId || null,
          parentNameAr: parent?.nameAr || null,
          unitType: input.unitType,
          headProfileId: input.headProfileId || null,
          headNameAr: staff?.fullName || null,
          descriptionAr: input.descriptionAr?.trim() || null,
          sortOrder: input.sortOrder,
          isActive: input.isActive,
          updatedAt: new Date().toISOString(),
        };
        DEMO_ORG_UNITS[idx] = updated;
        return updated;
      }
      const created: OrgUnit = {
        id: `demo-unit-${Date.now()}`,
        code: input.code.trim().toUpperCase(),
        nameAr: input.nameAr.trim(),
        departmentId: `dept-${input.departmentCode}`,
        departmentCode: input.departmentCode,
        departmentNameAr: deptName,
        parentId: input.parentId || null,
        parentNameAr: parent?.nameAr || null,
        unitType: input.unitType,
        headProfileId: input.headProfileId || null,
        headNameAr: staff?.fullName || null,
        descriptionAr: input.descriptionAr?.trim() || null,
        sortOrder: input.sortOrder,
        isActive: input.isActive,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      DEMO_ORG_UNITS.push(created);
      return created;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('save_org_unit', {
      p_id: input.id || null,
      p_code: input.code,
      p_name_ar: input.nameAr,
      p_department_code: input.departmentCode,
      p_parent_id: input.parentId || null,
      p_unit_type: input.unitType,
      p_head_profile_id: input.headProfileId || null,
      p_description_ar: input.descriptionAr || null,
      p_sort_order: input.sortOrder,
      p_is_active: input.isActive,
    });
    if (error) {
      throw new Error(error.message);
    }
    const refreshed = await this.fetchOrgUnits(false);
    const match = input.id
      ? refreshed.find((u) => u.id === input.id)
      : refreshed.find((u) => u.code === input.code.trim().toUpperCase());
    if (!match) throw new Error('تم الحفظ لكن تعذر قراءة الوحدة المحدثة.');
    return match;
  },

  async fetchUserOrgAssignments(isDemoMode: boolean, includeHistory = true): Promise<UserOrgAssignment[]> {
    if (isDemoMode) {
      return includeHistory
        ? [...DEMO_USER_ORG_ASSIGNMENTS]
        : DEMO_USER_ORG_ASSIGNMENTS.filter((a) => a.isActive);
    }
    const supabase = requireLiveClient();
    let query = supabase
      .from('user_org_assignments')
      .select('*')
      .order('is_active', {ascending: false})
      .order('is_primary', {ascending: false})
      .order('created_at', {ascending: false});

    if (!includeHistory) {
      query = query.eq('is_active', true);
    }

    const [assignRes, deptsRes, unitsRes, staff] = await Promise.all([
      query,
      supabase.from('departments').select('id, code, name_ar'),
      supabase.from('org_units').select('id, name_ar'),
      erpDataService.fetchMessageDirectory(false).catch(() => [] as DirectoryRecipient[]),
    ]);

    if (assignRes.error) {
      throw new Error(assignRes.error.message);
    }

    const deptById = new Map(
      ((deptsRes.data ?? []) as Record<string, unknown>[]).map((d) => [
        String(d.id),
        {code: d.code as DepartmentCode, nameAr: String(d.name_ar)},
      ]),
    );
    const unitById = new Map(
      ((unitsRes.data ?? []) as Record<string, unknown>[]).map((u) => [String(u.id), String(u.name_ar)]),
    );
    const staffById = new Map(staff.map((s) => [s.id, s]));

    return ((assignRes.data ?? []) as Record<string, unknown>[]).map((row) => {
      const dept = deptById.get(String(row.department_id));
      const profileId = String(row.profile_id);
      const prof = staffById.get(profileId);
      const orgUnitId = row.org_unit_id ? String(row.org_unit_id) : null;
      return {
        id: String(row.id),
        profileId,
        profileName: prof?.fullName || 'موظف',
        profileEmail: '',
        departmentId: String(row.department_id),
        departmentCode: dept?.code ?? 'general_admin',
        departmentNameAr: dept?.nameAr ?? 'غير محدد',
        orgUnitId,
        orgUnitNameAr: orgUnitId ? unitById.get(orgUnitId) ?? null : null,
        assignmentRole: (row.assignment_role as OrgAssignmentRole) || 'member',
        titleAr: row.title_ar ? String(row.title_ar) : null,
        isPrimary: Boolean(row.is_primary),
        isActive: Boolean(row.is_active),
        startsAt: String(row.starts_at),
        endsAt: row.ends_at ? String(row.ends_at) : null,
        notes: row.notes ? String(row.notes) : null,
        createdAt: String(row.created_at),
      };
    });
  },

  async saveUserOrgAssignment(
    isDemoMode: boolean,
    input: SaveUserOrgAssignmentInput,
  ): Promise<UserOrgAssignment> {
    if (isDemoMode) {
      const staff = DEMO_USERS.find((u) => u.id === input.profileId);
      if (!staff) throw new Error('المستخدم غير موجود.');
      const unit = DEMO_ORG_UNITS.find((u) => u.id === input.orgUnitId);
      const deptName = mapDeptName(input.departmentCode);

      if (input.isPrimary && input.isActive) {
        for (const a of DEMO_USER_ORG_ASSIGNMENTS) {
          if (a.profileId === input.profileId && a.isPrimary && a.isActive && a.id !== input.assignmentId) {
            a.isPrimary = false;
            a.isActive = false;
            a.endsAt = a.endsAt || new Date().toISOString().slice(0, 10);
          }
        }
        staff.departmentCode = input.departmentCode;
        staff.departmentNameAr = deptName;
      }

      if (input.assignmentId) {
        const idx = DEMO_USER_ORG_ASSIGNMENTS.findIndex((a) => a.id === input.assignmentId);
        if (idx === -1) throw new Error('التعيين غير موجود.');
        const updated: UserOrgAssignment = {
          ...DEMO_USER_ORG_ASSIGNMENTS[idx],
          departmentCode: input.departmentCode,
          departmentNameAr: deptName,
          orgUnitId: input.orgUnitId || null,
          orgUnitNameAr: unit?.nameAr || null,
          assignmentRole: input.assignmentRole,
          titleAr: input.titleAr?.trim() || null,
          isPrimary: input.isActive ? input.isPrimary : false,
          isActive: input.isActive,
          startsAt: input.startsAt,
          endsAt: input.endsAt || null,
          notes: input.notes?.trim() || null,
        };
        DEMO_USER_ORG_ASSIGNMENTS[idx] = updated;
        return updated;
      }

      const created: UserOrgAssignment = {
        id: `demo-assign-${Date.now()}`,
        profileId: input.profileId,
        profileName: staff.fullName,
        profileEmail: staff.email,
        departmentId: `dept-${input.departmentCode}`,
        departmentCode: input.departmentCode,
        departmentNameAr: deptName,
        orgUnitId: input.orgUnitId || null,
        orgUnitNameAr: unit?.nameAr || null,
        assignmentRole: input.assignmentRole,
        titleAr: input.titleAr?.trim() || null,
        isPrimary: input.isActive ? input.isPrimary : false,
        isActive: input.isActive,
        startsAt: input.startsAt,
        endsAt: input.endsAt || null,
        notes: input.notes?.trim() || null,
        createdAt: new Date().toISOString(),
      };
      DEMO_USER_ORG_ASSIGNMENTS.unshift(created);
      return created;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('save_user_org_assignment', {
      p_assignment_id: input.assignmentId || null,
      p_profile_id: input.profileId,
      p_department_code: input.departmentCode,
      p_org_unit_id: input.orgUnitId || null,
      p_assignment_role: input.assignmentRole,
      p_title_ar: input.titleAr || null,
      p_is_primary: input.isPrimary,
      p_is_active: input.isActive,
      p_starts_at: input.startsAt,
      p_ends_at: input.endsAt || null,
      p_notes: input.notes || null,
    });
    if (error || !data) {
      throw new Error(error?.message || 'تعذر حفظ التعيين التنظيمي.');
    }
    const list = await this.fetchUserOrgAssignments(false, true);
    const savedId = String((data as Record<string, unknown>).id);
    return list.find((a) => a.id === savedId) ?? list[0];
  },

  async fetchPermissionCatalog(isDemoMode: boolean): Promise<PermissionCatalogItem[]> {
    if (isDemoMode) {
      const codes = new Set<string>();
      for (const r of Object.values(ROLES_CATALOG)) {
        for (const c of r.permissions) codes.add(c);
      }
      return Array.from(codes)
        .sort()
        .map((code) => ({
          id: code,
          code,
          module: code.split('.')[0] || 'general',
          nameAr: code,
          descriptionAr: null,
        }));
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('permissions')
      .select('id, code, module, name_ar, description_ar')
      .order('module')
      .order('code');
    if (error) {
      throw new Error(error.message);
    }
    return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id),
      code: String(row.code),
      module: String(row.module || 'general'),
      nameAr: String(row.name_ar || row.code),
      descriptionAr: row.description_ar ? String(row.description_ar) : null,
    }));
  },

  async fetchUserPermissionOverrides(
    isDemoMode: boolean,
    targetUser: UserProfile,
  ): Promise<UserPermissionOverrideRow[]> {
    const roleDefaultPerms = new Set(ROLES_CATALOG[targetUser.roleCode]?.permissions || []);

    if (isDemoMode) {
      const catalog = await this.fetchPermissionCatalog(true);
      const userOverrides = DEMO_USER_PERMISSION_OVERRIDES[targetUser.id] || {};
      return catalog.map((p) => {
        const roleDefault = roleDefaultPerms.has(p.code);
        const overrideState = userOverrides[p.code] ?? 'default';
        const effective =
          overrideState === 'grant' ? true : overrideState === 'deny' ? false : roleDefault;
        return {
          permissionId: p.id,
          permissionCode: p.code,
          module: p.module,
          nameAr: p.nameAr,
          roleDefault,
          overrideState,
          effective,
        };
      });
    }

    const supabase = requireLiveClient();
    const [catalog, roleRes, userOvRes] = await Promise.all([
      this.fetchPermissionCatalog(false),
      supabase
        .from('roles')
        .select('id, role_permissions(permission_id)')
        .eq('code', targetUser.roleCode)
        .single(),
      supabase.from('user_permissions').select('permission_id, granted').eq('user_id', targetUser.id),
    ]);

    if (roleRes.error) {
      throw new Error(roleRes.error.message);
    }
    if (userOvRes.error) {
      throw new Error(userOvRes.error.message);
    }

    const rolePermIds = new Set<string>();
    const rpRows = (roleRes.data?.role_permissions ?? []) as {permission_id: string}[];
    for (const rp of rpRows) {
      rolePermIds.add(String(rp.permission_id));
    }

    const ovByPermId = new Map<string, boolean>();
    for (const ov of (userOvRes.data ?? []) as {permission_id: string; granted: boolean}[]) {
      ovByPermId.set(String(ov.permission_id), Boolean(ov.granted));
    }

    return catalog.map((p) => {
      const roleDefault = rolePermIds.has(p.id);
      const hasOv = ovByPermId.has(p.id);
      const overrideState: UserPermissionOverrideRow['overrideState'] = hasOv
        ? ovByPermId.get(p.id)
          ? 'grant'
          : 'deny'
        : 'default';
      const effective =
        overrideState === 'grant' ? true : overrideState === 'deny' ? false : roleDefault;
      return {
        permissionId: p.id,
        permissionCode: p.code,
        module: p.module,
        nameAr: p.nameAr,
        roleDefault,
        overrideState,
        effective,
      };
    });
  },

  async saveUserPermissionOverride(
    isDemoMode: boolean,
    userId: string,
    permissionCode: string,
    mode: 'grant' | 'deny' | 'reset',
  ): Promise<void> {
    if (isDemoMode) {
      if (!DEMO_USER_PERMISSION_OVERRIDES[userId]) {
        DEMO_USER_PERMISSION_OVERRIDES[userId] = {};
      }
      if (mode === 'reset') {
        delete DEMO_USER_PERMISSION_OVERRIDES[userId][permissionCode];
      } else {
        DEMO_USER_PERMISSION_OVERRIDES[userId][permissionCode] = mode;
      }
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('manage_user_permission_override', {
      p_user_id: userId,
      p_permission_code: permissionCode,
      p_mode: mode,
    });
    if (error) {
      throw new Error(error.message);
    }
  },

  async fetchDelegations(isDemoMode: boolean): Promise<AdminDelegation[]> {
    if (isDemoMode) {
      const now = Date.now();
      return DEMO_ADMIN_DELEGATIONS.map((d) => {
        const withinWindow =
          d.status === 'active' &&
          now >= new Date(d.startsAt).getTime() &&
          now <= new Date(d.endsAt).getTime();
        return {
          ...d,
          isEffectiveNow: withinWindow,
        };
      });
    }

    const supabase = requireLiveClient();
    const [delRes, perms, unitsRes, staff] = await Promise.all([
      supabase.from('admin_delegations').select('*').order('created_at', {ascending: false}),
      this.fetchPermissionCatalog(false),
      supabase.from('org_units').select('id, name_ar'),
      erpDataService.fetchMessageDirectory(false).catch(() => [] as DirectoryRecipient[]),
    ]);

    if (delRes.error) {
      throw new Error(delRes.error.message);
    }

    const permByCode = new Map(perms.map((p) => [p.code, p.nameAr]));
    const unitById = new Map(
      ((unitsRes.data ?? []) as Record<string, unknown>[]).map((u) => [String(u.id), String(u.name_ar)]),
    );
    const staffById = new Map(staff.map((s) => [s.id, s.fullName]));
    const nowMs = Date.now();

    return ((delRes.data ?? []) as Record<string, unknown>[]).map((row) => {
      const startsAt = String(row.starts_at);
      const endsAt = String(row.ends_at);
      const status = row.status as AdminDelegation['status'];
      const permCode = String(row.permission_code);
      const deptCode = row.department_code ? (String(row.department_code) as DepartmentCode) : null;
      const orgUnitId = row.org_unit_id ? String(row.org_unit_id) : null;
      const isEffectiveNow =
        status === 'active' &&
        nowMs >= new Date(startsAt).getTime() &&
        nowMs <= new Date(endsAt).getTime();

      return {
        id: String(row.id),
        delegationNumber: String(row.delegation_number),
        delegatorId: String(row.delegator_id),
        delegatorName: staffById.get(String(row.delegator_id)) || 'مفوض',
        delegateId: String(row.delegate_id),
        delegateName: staffById.get(String(row.delegate_id)) || 'مكلف',
        permissionId: String(row.permission_id),
        permissionCode: permCode,
        permissionNameAr: permByCode.get(permCode) || permCode,
        departmentCode: deptCode,
        departmentNameAr: deptCode ? mapDeptName(deptCode) : null,
        orgUnitId,
        orgUnitNameAr: orgUnitId ? unitById.get(orgUnitId) ?? null : null,
        reason: String(row.reason),
        startsAt,
        endsAt,
        status,
        isEffectiveNow,
        revokeReason: row.revoke_reason ? String(row.revoke_reason) : null,
        revokedAt: row.revoked_at ? String(row.revoked_at) : null,
        createdAt: String(row.created_at),
      };
    });
  },

  async createDelegation(
    isDemoMode: boolean,
    currentUser: UserProfile,
    input: CreateDelegationInput,
  ): Promise<AdminDelegation> {
    if (NEVER_DELEGABLE_PERMS.has(input.permissionCode)) {
      throw new Error(`الصلاحية (${input.permissionCode}) حساسة ولا يجوز تفويضها عبر الإنابات المؤقتة.`);
    }
    const delegatorId = input.delegatorId || currentUser.id;
    if (delegatorId === input.delegateId) {
      throw new Error('لا يجوز للمستخدم تفويض الصلاحيات لنفسه.');
    }

    if (isDemoMode) {
      const delegator = DEMO_USERS.find((u) => u.id === delegatorId) ?? currentUser;
      const delegate = DEMO_USERS.find((u) => u.id === input.delegateId);
      if (!delegate) throw new Error('الموظف المفوض إليه غير موجود.');
      const unit = DEMO_ORG_UNITS.find((u) => u.id === input.orgUnitId);
      const created: AdminDelegation = {
        id: `demo-del-${Date.now()}`,
        delegationNumber: `DEL-2026-${String(DEMO_ADMIN_DELEGATIONS.length + 1).padStart(4, '0')}`,
        delegatorId: delegator.id,
        delegatorName: delegator.fullName,
        delegateId: delegate.id,
        delegateName: delegate.fullName,
        permissionId: input.permissionCode,
        permissionCode: input.permissionCode,
        permissionNameAr: input.permissionCode,
        departmentCode: input.departmentCode || null,
        departmentNameAr: input.departmentCode ? mapDeptName(input.departmentCode) : null,
        orgUnitId: input.orgUnitId || null,
        orgUnitNameAr: unit?.nameAr || null,
        reason: input.reason.trim(),
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        status: 'active',
        isEffectiveNow:
          Date.now() >= new Date(input.startsAt).getTime() &&
          Date.now() <= new Date(input.endsAt).getTime(),
        revokeReason: null,
        revokedAt: null,
        createdAt: new Date().toISOString(),
      };
      DEMO_ADMIN_DELEGATIONS.unshift(created);
      return created;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('create_admin_delegation', {
      p_delegator_id: delegatorId,
      p_delegate_id: input.delegateId,
      p_permission_code: input.permissionCode,
      p_department_code: input.departmentCode || null,
      p_org_unit_id: input.orgUnitId || null,
      p_reason: input.reason,
      p_starts_at: input.startsAt,
      p_ends_at: input.endsAt,
    });
    if (error || !data) {
      throw new Error(error?.message || 'تعذر إنشاء الإنابة المؤقتة.');
    }
    const list = await this.fetchDelegations(false);
    const id = String((data as Record<string, unknown>).id);
    return list.find((d) => d.id === id) ?? list[0];
  },

  async revokeDelegation(
    isDemoMode: boolean,
    delegationId: string,
    revokeReason: string,
  ): Promise<void> {
    if (!revokeReason.trim()) {
      throw new Error('يجب توضيح سبب إلغاء الإنابة.');
    }
    if (isDemoMode) {
      const target = DEMO_ADMIN_DELEGATIONS.find((d) => d.id === delegationId);
      if (!target || target.status !== 'active') {
        throw new Error('الإنابة غير نشطة أو غير موجودة.');
      }
      target.status = 'revoked';
      target.isEffectiveNow = false;
      target.revokeReason = revokeReason.trim();
      target.revokedAt = new Date().toISOString();
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('revoke_admin_delegation', {
      p_delegation_id: delegationId,
      p_revoke_reason: revokeReason,
    });
    if (error) {
      throw new Error(error.message);
    }
  },

  async checkDirectiveApprovalReadiness(
    isDemoMode: boolean,
    creatorId: string,
  ): Promise<DirectiveReadinessResult> {
    if (isDemoMode) {
      const otherCount = DEMO_USERS.filter((u) => {
        if (!u.isActive || u.id === creatorId) return false;
        const roleHas = ROLES_CATALOG[u.roleCode].permissions.includes(
          'general_admin.directives.approve',
        );
        const delHas = DEMO_ADMIN_DELEGATIONS.some(
          (d) =>
            d.delegateId === u.id &&
            d.permissionCode === 'general_admin.directives.approve' &&
            d.status === 'active' &&
            Date.now() <= new Date(d.endsAt).getTime(),
        );
        return roleHas || delHas;
      }).length;
      return {
        otherApproversCount: otherCount,
        isReady: otherCount > 0,
        messageAr:
          otherCount > 0
            ? `يوجد معتمد مستقل مؤهل (${otherCount}) لاستكمال دورة الاعتماد.`
            : 'لا يوجد مستخدم آخر نشط يملك صلاحية اعتماد القرارات.',
      };
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('check_admin_directive_approval_readiness', {
      p_creator_id: creatorId,
      p_submitter_id: creatorId,
    });
    if (error || !Array.isArray(data) || data.length === 0) {
      return {
        otherApproversCount: 0,
        isReady: false,
        messageAr: error?.message || 'تعذر التحقق من جاهزية المعتمد المستقل.',
      };
    }
    const row = data[0] as Record<string, unknown>;
    return {
      otherApproversCount: Number(row.other_approvers_count ?? 0),
      isReady: Boolean(row.is_ready),
      messageAr: String(row.message_ar || ''),
    };
  },

  async fetchDirectives(isDemoMode: boolean, currentUserId: string): Promise<AdminDirective[]> {
    if (isDemoMode) {
      return DEMO_ADMIN_DIRECTIVES.map((d) => ({
        ...d,
        myAck:
          (DEMO_DIRECTIVE_ACKNOWLEDGMENTS[d.id] || []).find((a) => a.userId === currentUserId) ??
          null,
      }));
    }

    const supabase = requireLiveClient();
    const [dirRes, targetsRes, acksRes, unitsRes, staff] = await Promise.all([
      supabase.from('admin_directives').select('*').order('created_at', {ascending: false}),
      supabase.from('admin_directive_targets').select('*'),
      supabase.from('admin_directive_acknowledgments').select('*').eq('user_id', currentUserId),
      supabase.from('org_units').select('id, name_ar'),
      erpDataService.fetchMessageDirectory(false).catch(() => [] as DirectoryRecipient[]),
    ]);

    if (dirRes.error) {
      throw new Error(dirRes.error.message);
    }

    const unitById = new Map(
      ((unitsRes.data ?? []) as Record<string, unknown>[]).map((u) => [String(u.id), String(u.name_ar)]),
    );
    const staffById = new Map(staff.map((s) => [s.id, s]));

    const targetsByDir = new Map<string, AdminDirectiveTarget[]>();
    for (const t of (targetsRes.data ?? []) as Record<string, unknown>[]) {
      const dirId = String(t.directive_id);
      const deptCode = t.department_code ? (String(t.department_code) as DepartmentCode) : null;
      const orgUnitId = t.org_unit_id ? String(t.org_unit_id) : null;
      const userId = t.user_id ? String(t.user_id) : null;
      const list = targetsByDir.get(dirId) ?? [];
      list.push({
        id: String(t.id),
        directiveId: dirId,
        targetType: t.target_type as AdminDirectiveTarget['targetType'],
        departmentCode: deptCode,
        departmentNameAr: deptCode ? mapDeptName(deptCode) : null,
        orgUnitId,
        orgUnitNameAr: orgUnitId ? unitById.get(orgUnitId) ?? null : null,
        roleCode: t.role_code ? (String(t.role_code) as RoleCode) : null,
        userId,
        userName: userId ? staffById.get(userId)?.fullName ?? null : null,
      });
      targetsByDir.set(dirId, list);
    }

    const myAckByDir = new Map<string, AdminDirectiveAcknowledgment>();
    for (const a of (acksRes.data ?? []) as Record<string, unknown>[]) {
      const uid = String(a.user_id);
      const prof = staffById.get(uid);
      myAckByDir.set(String(a.directive_id), {
        id: String(a.id),
        directiveId: String(a.directive_id),
        userId: uid,
        userName: prof?.fullName || 'مستخدم',
        departmentNameAr: prof?.departmentNameAr || null,
        readAt: a.read_at ? String(a.read_at) : null,
        acknowledgedAt: a.acknowledged_at ? String(a.acknowledged_at) : null,
        ackNotes: a.ack_notes ? String(a.ack_notes) : null,
      });
    }

    return ((dirRes.data ?? []) as Record<string, unknown>[]).map((row) => {
      const id = String(row.id);
      const issuingCode = (String(row.issuing_department_code || 'general_admin') as DepartmentCode);
      return {
        id,
        directiveNumber: String(row.directive_number),
        directiveDate: String(row.directive_date),
        directiveType: row.directive_type as AdminDirectiveType,
        priority: row.priority as AdminDirectivePriority,
        title: String(row.title),
        summary: row.summary ? String(row.summary) : null,
        body: String(row.body),
        issuingDepartmentCode: issuingCode,
        issuingDepartmentNameAr: mapDeptName(issuingCode),
        requiresAcknowledgment: Boolean(row.requires_acknowledgment),
        effectiveFrom: String(row.effective_from),
        effectiveTo: row.effective_to ? String(row.effective_to) : null,
        attachmentPath: row.attachment_path ? String(row.attachment_path) : null,
        status: row.status as AdminDirectiveStatus,
        createdBy: String(row.created_by),
        createdByName: String(row.created_by_name),
        submittedBy: row.submitted_by ? String(row.submitted_by) : null,
        submittedAt: row.submitted_at ? String(row.submitted_at) : null,
        approvedBy: row.approved_by ? String(row.approved_by) : null,
        approvedByName: row.approved_by_name ? String(row.approved_by_name) : null,
        approvedAt: row.approved_at ? String(row.approved_at) : null,
        publishedBy: row.published_by ? String(row.published_by) : null,
        publishedAt: row.published_at ? String(row.published_at) : null,
        rejectedBy: row.rejected_by ? String(row.rejected_by) : null,
        rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
        archivedAt: row.archived_at ? String(row.archived_at) : null,
        createdAt: String(row.created_at),
        targets: targetsByDir.get(id) ?? [],
        myAck: myAckByDir.get(id) ?? null,
      };
    });
  },

  async saveDraftDirective(
    isDemoMode: boolean,
    currentUser: UserProfile,
    input: SaveDirectiveInput,
  ): Promise<AdminDirective> {
    if (isDemoMode) {
      const normalizedTargets = input.targets.length
        ? input.targets
        : [{targetType: 'all' as const, departmentCode: null, orgUnitId: null, roleCode: null, userId: null}];

      if (input.id) {
        const idx = DEMO_ADMIN_DIRECTIVES.findIndex((d) => d.id === input.id);
        if (idx === -1) throw new Error('القرار غير موجود.');
        const cur = DEMO_ADMIN_DIRECTIVES[idx];
        if (!['draft', 'rejected'].includes(cur.status)) {
          throw new Error('لا يمكن تعديل قرار غير مسودة أو مرفوض.');
        }
        const updated: AdminDirective = {
          ...cur,
          directiveDate: input.directiveDate,
          directiveType: input.directiveType,
          priority: input.priority,
          title: input.title.trim(),
          summary: input.summary?.trim() || null,
          body: input.body.trim(),
          issuingDepartmentCode: input.issuingDepartmentCode,
          issuingDepartmentNameAr: mapDeptName(input.issuingDepartmentCode),
          requiresAcknowledgment: input.requiresAcknowledgment,
          effectiveFrom: input.effectiveFrom,
          effectiveTo: input.effectiveTo || null,
          attachmentPath: input.attachmentPath ?? cur.attachmentPath,
          status: 'draft',
          rejectionReason: null,
          targets: normalizedTargets,
        };
        DEMO_ADMIN_DIRECTIVES[idx] = updated;
        return updated;
      }

      const created: AdminDirective = {
        id: `demo-dir-${Date.now()}`,
        directiveNumber: `DIR-2026-${String(DEMO_ADMIN_DIRECTIVES.length + 1).padStart(4, '0')}`,
        directiveDate: input.directiveDate,
        directiveType: input.directiveType,
        priority: input.priority,
        title: input.title.trim(),
        summary: input.summary?.trim() || null,
        body: input.body.trim(),
        issuingDepartmentCode: input.issuingDepartmentCode,
        issuingDepartmentNameAr: mapDeptName(input.issuingDepartmentCode),
        requiresAcknowledgment: input.requiresAcknowledgment,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo || null,
        attachmentPath: input.attachmentPath || null,
        status: 'draft',
        createdBy: currentUser.id,
        createdByName: currentUser.fullName,
        submittedBy: null,
        submittedAt: null,
        approvedBy: null,
        approvedByName: null,
        approvedAt: null,
        publishedBy: null,
        publishedAt: null,
        rejectedBy: null,
        rejectionReason: null,
        archivedAt: null,
        createdAt: new Date().toISOString(),
        targets: normalizedTargets,
        myAck: null,
      };
      DEMO_ADMIN_DIRECTIVES.unshift(created);
      return created;
    }

    const supabase = requireLiveClient();
    const jsonTargets = input.targets.map((t) => ({
      target_type: t.targetType,
      department_code: t.targetType === 'department' ? t.departmentCode : null,
      org_unit_id: t.targetType === 'org_unit' ? t.orgUnitId : null,
      role_code: t.targetType === 'role' ? t.roleCode : null,
      user_id: t.targetType === 'user' ? t.userId : null,
    }));

    const rpcName = input.id ? 'update_draft_admin_directive' : 'create_draft_admin_directive';
    const params: Record<string, unknown> = {
      p_directive_date: input.directiveDate,
      p_directive_type: input.directiveType,
      p_priority: input.priority,
      p_title: input.title,
      p_summary: input.summary || null,
      p_body: input.body,
      p_issuing_department_code: input.issuingDepartmentCode,
      p_requires_acknowledgment: input.requiresAcknowledgment,
      p_effective_from: input.effectiveFrom,
      p_effective_to: input.effectiveTo || null,
      p_attachment_path: input.attachmentPath || null,
      p_targets: jsonTargets,
    };
    if (input.id) params.p_id = input.id;

    const {data, error} = await supabase.rpc(rpcName, params);
    if (error || !data) {
      throw new Error(error?.message || 'تعذر حفظ مسودة القرار.');
    }
    const list = await this.fetchDirectives(false, currentUser.id);
    const savedId = String((data as Record<string, unknown>).id);
    return list.find((d) => d.id === savedId) ?? list[0];
  },

  async deleteDraftDirective(isDemoMode: boolean, directiveId: string): Promise<void> {
    if (isDemoMode) {
      const idx = DEMO_ADMIN_DIRECTIVES.findIndex((d) => d.id === directiveId);
      if (idx === -1) return;
      if (DEMO_ADMIN_DIRECTIVES[idx].status !== 'draft') {
        throw new Error('يمكن حذف المسودات فقط.');
      }
      DEMO_ADMIN_DIRECTIVES.splice(idx, 1);
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.from('admin_directives').delete().eq('id', directiveId);
    if (error) {
      throw new Error(error.message);
    }
  },

  async submitDirective(isDemoMode: boolean, currentUser: UserProfile, id: string): Promise<void> {
    if (isDemoMode) {
      const readiness = await this.checkDirectiveApprovalReadiness(true, currentUser.id);
      if (!readiness.isReady) throw new Error(readiness.messageAr);
      const dir = DEMO_ADMIN_DIRECTIVES.find((d) => d.id === id);
      if (!dir) throw new Error('القرار غير موجود.');
      if (!['draft', 'rejected'].includes(dir.status)) throw new Error('حالة القرار لا تسمح بالإرسال.');
      dir.status = 'pending_approval';
      dir.submittedBy = currentUser.id;
      dir.submittedAt = new Date().toISOString();
      dir.rejectionReason = null;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('submit_admin_directive', {p_id: id, p_notes: null});
    if (error) throw new Error(error.message);
  },

  async approveDirective(isDemoMode: boolean, currentUser: UserProfile, id: string): Promise<void> {
    if (isDemoMode) {
      const dir = DEMO_ADMIN_DIRECTIVES.find((d) => d.id === id);
      if (!dir) throw new Error('القرار غير موجود.');
      if (dir.createdBy === currentUser.id || dir.submittedBy === currentUser.id) {
        throw new Error('فصل المهام: لا يجوز لمنشئ القرار أو مرسله اعتماده ذاتياً.');
      }
      if (dir.status !== 'pending_approval') throw new Error('القرار ليس بانتظار الاعتماد.');
      dir.status = 'approved';
      dir.approvedBy = currentUser.id;
      dir.approvedByName = currentUser.fullName;
      dir.approvedAt = new Date().toISOString();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('approve_admin_directive', {p_id: id, p_notes: null});
    if (error) throw new Error(error.message);
  },

  async rejectDirective(
    isDemoMode: boolean,
    currentUser: UserProfile,
    id: string,
    reason: string,
  ): Promise<void> {
    if (!reason.trim()) throw new Error('يجب كتابة سبب الرفض.');
    if (isDemoMode) {
      const dir = DEMO_ADMIN_DIRECTIVES.find((d) => d.id === id);
      if (!dir) throw new Error('القرار غير موجود.');
      if (dir.createdBy === currentUser.id || dir.submittedBy === currentUser.id) {
        throw new Error('فصل المهام: لا يجوز لمنشئ القرار أو مرسله رفضه ذاتياً.');
      }
      dir.status = 'rejected';
      dir.rejectedBy = currentUser.id;
      dir.rejectionReason = reason.trim();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('reject_admin_directive', {p_id: id, p_reason: reason});
    if (error) throw new Error(error.message);
  },

  async publishDirective(isDemoMode: boolean, currentUser: UserProfile, id: string): Promise<void> {
    if (isDemoMode) {
      const dir = DEMO_ADMIN_DIRECTIVES.find((d) => d.id === id);
      if (!dir) throw new Error('القرار غير موجود.');
      if (dir.createdBy === currentUser.id || dir.submittedBy === currentUser.id) {
        throw new Error('فصل المهام: لا يجوز لمنشئ القرار نشره ذاتياً.');
      }
      if (dir.status !== 'approved') throw new Error('يجب اعتماد القرار قبل نشره.');
      dir.status = 'published';
      dir.publishedBy = currentUser.id;
      dir.publishedAt = new Date().toISOString();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('publish_admin_directive', {p_id: id});
    if (error) throw new Error(error.message);
  },

  async archiveDirective(isDemoMode: boolean, id: string): Promise<void> {
    if (isDemoMode) {
      const dir = DEMO_ADMIN_DIRECTIVES.find((d) => d.id === id);
      if (!dir || dir.status !== 'published') throw new Error('يمكن أرشفة القرارات المنشورة فقط.');
      dir.status = 'archived';
      dir.archivedAt = new Date().toISOString();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('archive_admin_directive', {p_id: id});
    if (error) throw new Error(error.message);
  },

  async markDirectiveRead(isDemoMode: boolean, currentUser: UserProfile, directiveId: string): Promise<void> {
    if (isDemoMode) {
      if (!DEMO_DIRECTIVE_ACKNOWLEDGMENTS[directiveId]) {
        DEMO_DIRECTIVE_ACKNOWLEDGMENTS[directiveId] = [];
      }
      const list = DEMO_DIRECTIVE_ACKNOWLEDGMENTS[directiveId];
      const existing = list.find((a) => a.userId === currentUser.id);
      if (!existing) {
        list.push({
          id: `demo-ack-${Date.now()}`,
          directiveId,
          userId: currentUser.id,
          userName: currentUser.fullName,
          departmentNameAr: currentUser.departmentNameAr,
          readAt: new Date().toISOString(),
          acknowledgedAt: null,
          ackNotes: null,
        });
      }
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('mark_admin_directive_read', {p_directive_id: directiveId});
    if (error) throw new Error(error.message);
  },

  async acknowledgeDirective(
    isDemoMode: boolean,
    currentUser: UserProfile,
    directiveId: string,
    ackNotes?: string,
  ): Promise<void> {
    if (isDemoMode) {
      if (!DEMO_DIRECTIVE_ACKNOWLEDGMENTS[directiveId]) {
        DEMO_DIRECTIVE_ACKNOWLEDGMENTS[directiveId] = [];
      }
      const list = DEMO_DIRECTIVE_ACKNOWLEDGMENTS[directiveId];
      const existing = list.find((a) => a.userId === currentUser.id);
      if (existing?.acknowledgedAt) {
        throw new Error('تم توثيق إقرارك بالاطلاع مسبقاً ولا يمكن تعديله.');
      }
      if (existing) {
        existing.readAt = existing.readAt || new Date().toISOString();
        existing.acknowledgedAt = new Date().toISOString();
        existing.ackNotes = ackNotes?.trim() || existing.ackNotes;
      } else {
        list.push({
          id: `demo-ack-${Date.now()}`,
          directiveId,
          userId: currentUser.id,
          userName: currentUser.fullName,
          departmentNameAr: currentUser.departmentNameAr,
          readAt: new Date().toISOString(),
          acknowledgedAt: new Date().toISOString(),
          ackNotes: ackNotes?.trim() || null,
        });
      }
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('acknowledge_admin_directive', {
      p_directive_id: directiveId,
      p_ack_notes: ackNotes || null,
    });
    if (error) throw new Error(error.message);
  },

  async fetchDirectiveAcknowledgments(
    isDemoMode: boolean,
    directiveId: string,
  ): Promise<AdminDirectiveAcknowledgment[]> {
    if (isDemoMode) {
      return [...(DEMO_DIRECTIVE_ACKNOWLEDGMENTS[directiveId] || [])];
    }
    const supabase = requireLiveClient();
    const [acksRes, staff] = await Promise.all([
      supabase
        .from('admin_directive_acknowledgments')
        .select('*')
        .eq('directive_id', directiveId)
        .order('acknowledged_at', {ascending: false}),
      erpDataService.fetchMessageDirectory(false).catch(() => [] as DirectoryRecipient[]),
    ]);
    if (acksRes.error) throw new Error(acksRes.error.message);
    const staffById = new Map(staff.map((s) => [s.id, s]));
    return ((acksRes.data ?? []) as Record<string, unknown>[]).map((row) => {
      const uid = String(row.user_id);
      const prof = staffById.get(uid);
      return {
        id: String(row.id),
        directiveId: String(row.directive_id),
        userId: uid,
        userName: prof?.fullName || 'مستخدم',
        departmentNameAr: prof?.departmentNameAr || null,
        readAt: row.read_at ? String(row.read_at) : null,
        acknowledgedAt: row.acknowledged_at ? String(row.acknowledged_at) : null,
        ackNotes: row.ack_notes ? String(row.ack_notes) : null,
      };
    });
  },

  async fetchCorrespondence(isDemoMode: boolean, currentUser?: UserProfile): Promise<AdminCorrespondence[]> {
    if (isDemoMode) {
      return DEMO_ADMIN_CORRESPONDENCE.filter((c) => {
        if (!currentUser || currentUser.roleCode === 'admin') return true;
        if (c.priority === 'confidential') {
          return (
            c.createdBy === currentUser.id ||
            c.currentAssigneeId === currentUser.id ||
            c.actions.some(
              (a) =>
                a.actorId === currentUser.id ||
                a.fromUserId === currentUser.id ||
                a.toUserId === currentUser.id,
            )
          );
        }
        return true;
      });
    }

    const supabase = requireLiveClient();
    const [corrRes, actionsRes, staff] = await Promise.all([
      supabase.from('admin_correspondence').select('*').order('created_at', {ascending: false}),
      supabase
        .from('admin_correspondence_actions')
        .select('*')
        .order('action_no', {ascending: true}),
      erpDataService.fetchMessageDirectory(false).catch(() => [] as DirectoryRecipient[]),
    ]);

    if (corrRes.error) throw new Error(corrRes.error.message);
    const staffById = new Map(staff.map((s) => [s.id, s.fullName]));

    const actionsByCorr = new Map<string, AdminCorrespondenceAction[]>();
    for (const a of (actionsRes.data ?? []) as Record<string, unknown>[]) {
      const cid = String(a.correspondence_id);
      const list = actionsByCorr.get(cid) ?? [];
      const fromUid = a.from_user_id ? String(a.from_user_id) : null;
      const toUid = a.to_user_id ? String(a.to_user_id) : null;
      list.push({
        id: String(a.id),
        correspondenceId: cid,
        actionNo: Number(a.action_no),
        actionType: a.action_type as CorrespondenceActionType,
        fromDepartmentCode: a.from_department_code ? (String(a.from_department_code) as DepartmentCode) : null,
        toDepartmentCode: a.to_department_code ? (String(a.to_department_code) as DepartmentCode) : null,
        fromUserId: fromUid,
        fromUserName: fromUid ? staffById.get(fromUid) ?? null : null,
        toUserId: toUid,
        toUserName: toUid ? staffById.get(toUid) ?? null : null,
        comment: String(a.comment),
        attachmentPath: a.attachment_path ? String(a.attachment_path) : null,
        actorId: String(a.actor_id),
        actorName: String(a.actor_name),
        createdAt: String(a.created_at),
      });
      actionsByCorr.set(cid, list);
    }

    return ((corrRes.data ?? []) as Record<string, unknown>[]).map((row) => {
      const id = String(row.id);
      const origDept = row.origin_department_code ? (String(row.origin_department_code) as DepartmentCode) : null;
      const curDept = row.current_department_code ? (String(row.current_department_code) as DepartmentCode) : null;
      const assigneeId = row.current_assignee_id ? String(row.current_assignee_id) : null;
      return {
        id,
        correspondenceNumber: String(row.correspondence_number),
        correspondenceDate: String(row.correspondence_date),
        direction: row.direction as CorrespondenceDirection,
        priority: row.priority as CorrespondencePriority,
        subject: String(row.subject),
        body: String(row.body),
        externalParty: row.external_party ? String(row.external_party) : null,
        referenceNo: row.reference_no ? String(row.reference_no) : null,
        originDepartmentCode: origDept,
        originDepartmentNameAr: origDept ? mapDeptName(origDept) : null,
        currentDepartmentCode: curDept,
        currentDepartmentNameAr: curDept ? mapDeptName(curDept) : null,
        currentAssigneeId: assigneeId,
        currentAssigneeName: assigneeId ? staffById.get(assigneeId) ?? null : null,
        dueDate: row.due_date ? String(row.due_date) : null,
        attachmentPath: row.attachment_path ? String(row.attachment_path) : null,
        status: row.status as CorrespondenceStatus,
        createdBy: String(row.created_by),
        createdByName: String(row.created_by_name),
        closedAt: row.closed_at ? String(row.closed_at) : null,
        createdAt: String(row.created_at),
        actions: actionsByCorr.get(id) ?? [],
      };
    });
  },

  async createCorrespondence(
    isDemoMode: boolean,
    currentUser: UserProfile,
    input: CreateCorrespondenceInput,
  ): Promise<AdminCorrespondence> {
    if (isDemoMode) {
      const assignee = DEMO_USERS.find((u) => u.id === input.currentAssigneeId);
      const origDept = input.originDepartmentCode || currentUser.departmentCode || 'general_admin';
      const curDept = input.currentDepartmentCode || origDept;
      const newId = `demo-corr-${Date.now()}`;
      const num = `COR-2026-${String(DEMO_ADMIN_CORRESPONDENCE.length + 1).padStart(4, '0')}`;
      const created: AdminCorrespondence = {
        id: newId,
        correspondenceNumber: num,
        correspondenceDate: input.correspondenceDate,
        direction: input.direction,
        priority: input.priority,
        subject: input.subject.trim(),
        body: input.body.trim(),
        externalParty: input.externalParty?.trim() || null,
        referenceNo: input.referenceNo?.trim() || null,
        originDepartmentCode: origDept,
        originDepartmentNameAr: mapDeptName(origDept),
        currentDepartmentCode: curDept,
        currentDepartmentNameAr: mapDeptName(curDept),
        currentAssigneeId: input.currentAssigneeId || null,
        currentAssigneeName: assignee?.fullName || null,
        dueDate: input.dueDate || null,
        attachmentPath: input.attachmentPath || null,
        status: input.currentAssigneeId ? 'in_review' : 'open',
        createdBy: currentUser.id,
        createdByName: currentUser.fullName,
        closedAt: null,
        createdAt: new Date().toISOString(),
        actions: [
          {
            id: `demo-act-${Date.now()}`,
            correspondenceId: newId,
            actionNo: 1,
            actionType: 'create',
            fromDepartmentCode: origDept,
            toDepartmentCode: curDept,
            fromUserId: currentUser.id,
            fromUserName: currentUser.fullName,
            toUserId: input.currentAssigneeId || null,
            toUserName: assignee?.fullName || null,
            comment: `قيد وإنشاء المعاملة الإدارية: ${input.subject.trim()}`,
            attachmentPath: input.attachmentPath || null,
            actorId: currentUser.id,
            actorName: currentUser.fullName,
            createdAt: new Date().toISOString(),
          },
        ],
      };
      DEMO_ADMIN_CORRESPONDENCE.unshift(created);
      return created;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('create_admin_correspondence', {
      p_correspondence_date: input.correspondenceDate,
      p_direction: input.direction,
      p_priority: input.priority,
      p_subject: input.subject,
      p_body: input.body,
      p_external_party: input.externalParty || null,
      p_reference_no: input.referenceNo || null,
      p_origin_department_code: input.originDepartmentCode || 'general_admin',
      p_current_department_code: input.currentDepartmentCode || null,
      p_current_assignee_id: input.currentAssigneeId || null,
      p_due_date: input.dueDate || null,
      p_attachment_path: input.attachmentPath || null,
    });
    if (error || !data) throw new Error(error?.message || 'تعذر إنشاء المعاملة.');
    const list = await this.fetchCorrespondence(false, currentUser);
    const id = String((data as Record<string, unknown>).id);
    return list.find((c) => c.id === id) ?? list[0];
  },

  async actOnCorrespondence(
    isDemoMode: boolean,
    currentUser: UserProfile,
    input: ActCorrespondenceInput,
  ): Promise<void> {
    if (!input.comment.trim()) throw new Error('يجب كتابة شرح للإجراء.');

    if (isDemoMode) {
      const corr = DEMO_ADMIN_CORRESPONDENCE.find((c) => c.id === input.correspondenceId);
      if (!corr) throw new Error('المعاملة غير موجودة.');
      const nextDept =
        input.actionType === 'refer' && input.toDepartmentCode
          ? input.toDepartmentCode
          : corr.currentDepartmentCode;
      const toUser = DEMO_USERS.find((u) => u.id === input.toUserId);
      const nextNo = (corr.actions[corr.actions.length - 1]?.actionNo ?? 0) + 1;

      corr.actions.push({
        id: `demo-act-${Date.now()}`,
        correspondenceId: corr.id,
        actionNo: nextNo,
        actionType: input.actionType,
        fromDepartmentCode: corr.currentDepartmentCode,
        toDepartmentCode: nextDept,
        fromUserId: currentUser.id,
        fromUserName: currentUser.fullName,
        toUserId: input.actionType === 'refer' ? input.toUserId || null : null,
        toUserName: input.actionType === 'refer' ? toUser?.fullName || null : null,
        comment: input.comment.trim(),
        attachmentPath: input.attachmentPath || null,
        actorId: currentUser.id,
        actorName: currentUser.fullName,
        createdAt: new Date().toISOString(),
      });

      corr.currentDepartmentCode = nextDept;
      corr.currentDepartmentNameAr = nextDept ? mapDeptName(nextDept) : null;
      if (input.actionType === 'refer') {
        corr.currentAssigneeId = input.toUserId || null;
        corr.currentAssigneeName = toUser?.fullName || null;
        corr.status = 'in_review';
      } else if (input.actionType === 'reply') {
        corr.status = 'replied';
      } else if (input.actionType === 'close') {
        corr.status = 'closed';
        corr.closedAt = new Date().toISOString();
      } else if (input.actionType === 'reopen') {
        corr.status = 'open';
        corr.closedAt = null;
      }
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('act_on_admin_correspondence', {
      p_correspondence_id: input.correspondenceId,
      p_action_type: input.actionType,
      p_to_department_code: input.toDepartmentCode || null,
      p_to_user_id: input.toUserId || null,
      p_comment: input.comment,
      p_attachment_path: input.attachmentPath || null,
    });
    if (error) throw new Error(error.message);
  },

  async fetchTasks(isDemoMode: boolean): Promise<AdminTask[]> {
    if (isDemoMode) {
      return [...DEMO_ADMIN_TASKS];
    }
    const supabase = requireLiveClient();
    const [tasksRes, updatesRes, unitsRes, dirsRes, corrRes, staff] = await Promise.all([
      supabase.from('admin_tasks').select('*').order('due_date', {ascending: true}),
      supabase.from('admin_task_updates').select('*').order('update_no', {ascending: true}),
      supabase.from('org_units').select('id, name_ar'),
      supabase.from('admin_directives').select('id, directive_number'),
      supabase.from('admin_correspondence').select('id, correspondence_number'),
      erpDataService.fetchMessageDirectory(false).catch(() => [] as DirectoryRecipient[]),
    ]);

    if (tasksRes.error) throw new Error(tasksRes.error.message);

    const unitById = new Map(
      ((unitsRes.data ?? []) as Record<string, unknown>[]).map((u) => [String(u.id), String(u.name_ar)]),
    );
    const dirById = new Map(
      ((dirsRes.data ?? []) as Record<string, unknown>[]).map((d) => [
        String(d.id),
        String(d.directive_number),
      ]),
    );
    const corrById = new Map(
      ((corrRes.data ?? []) as Record<string, unknown>[]).map((c) => [
        String(c.id),
        String(c.correspondence_number),
      ]),
    );
    const staffById = new Map(staff.map((s) => [s.id, s.fullName]));

    const updatesByTask = new Map<string, AdminTaskUpdate[]>();
    for (const u of (updatesRes.data ?? []) as Record<string, unknown>[]) {
      const tid = String(u.task_id);
      const list = updatesByTask.get(tid) ?? [];
      list.push({
        id: String(u.id),
        taskId: tid,
        updateNo: Number(u.update_no),
        updateType: u.update_type as AdminTaskUpdate['updateType'],
        progressPercent: Number(u.progress_percent),
        fromStatus: u.from_status ? (String(u.from_status) as AdminTaskStatus) : null,
        toStatus: u.to_status ? (String(u.to_status) as AdminTaskStatus) : null,
        notes: String(u.notes),
        attachmentPath: u.attachment_path ? String(u.attachment_path) : null,
        actorId: String(u.actor_id),
        actorName: String(u.actor_name),
        createdAt: String(u.created_at),
      });
      updatesByTask.set(tid, list);
    }

    return ((tasksRes.data ?? []) as Record<string, unknown>[]).map((row) => {
      const id = String(row.id);
      const deptCode = row.department_code ? (String(row.department_code) as DepartmentCode) : null;
      const orgUnitId = row.org_unit_id ? String(row.org_unit_id) : null;
      const dirId = row.source_directive_id ? String(row.source_directive_id) : null;
      const corrId = row.source_correspondence_id ? String(row.source_correspondence_id) : null;
      const toId = String(row.assigned_to_id);
      const byId = String(row.assigned_by_id);

      return {
        id,
        taskNumber: String(row.task_number),
        title: String(row.title),
        description: row.description ? String(row.description) : null,
        priority: row.priority as AdminTaskPriority,
        sourceDirectiveId: dirId,
        sourceDirectiveNumber: dirId ? dirById.get(dirId) ?? null : null,
        sourceCorrespondenceId: corrId,
        sourceCorrespondenceNumber: corrId ? corrById.get(corrId) ?? null : null,
        departmentCode: deptCode,
        departmentNameAr: deptCode ? mapDeptName(deptCode) : null,
        orgUnitId,
        orgUnitNameAr: orgUnitId ? unitById.get(orgUnitId) ?? null : null,
        assignedToId: toId,
        assignedToName: staffById.get(toId) || 'موظف',
        assignedById: byId,
        assignedByName: staffById.get(byId) || 'مسند المهمة',
        dueDate: String(row.due_date),
        progressPercent: Number(row.progress_percent),
        status: row.status as AdminTaskStatus,
        completionNotes: row.completion_notes ? String(row.completion_notes) : null,
        completedAt: row.completed_at ? String(row.completed_at) : null,
        reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
        createdAt: String(row.created_at),
        updates: updatesByTask.get(id) ?? [],
      };
    });
  },

  async createTask(
    isDemoMode: boolean,
    currentUser: UserProfile,
    input: CreateAdminTaskInput,
  ): Promise<AdminTask> {
    if (isDemoMode) {
      const assignee = DEMO_USERS.find((u) => u.id === input.assignedToId);
      if (!assignee) throw new Error('الموظف المكلف غير موجود.');
      const unit = DEMO_ORG_UNITS.find((u) => u.id === input.orgUnitId);
      const dir = DEMO_ADMIN_DIRECTIVES.find((d) => d.id === input.sourceDirectiveId);
      const corr = DEMO_ADMIN_CORRESPONDENCE.find((c) => c.id === input.sourceCorrespondenceId);
      const newId = `demo-task-${Date.now()}`;
      const created: AdminTask = {
        id: newId,
        taskNumber: `TSK-2026-${String(DEMO_ADMIN_TASKS.length + 1).padStart(4, '0')}`,
        title: input.title.trim(),
        description: input.description?.trim() || null,
        priority: input.priority,
        sourceDirectiveId: input.sourceDirectiveId || null,
        sourceDirectiveNumber: dir?.directiveNumber || null,
        sourceCorrespondenceId: input.sourceCorrespondenceId || null,
        sourceCorrespondenceNumber: corr?.correspondenceNumber || null,
        departmentCode: input.departmentCode || null,
        departmentNameAr: input.departmentCode ? mapDeptName(input.departmentCode) : null,
        orgUnitId: input.orgUnitId || null,
        orgUnitNameAr: unit?.nameAr || null,
        assignedToId: assignee.id,
        assignedToName: assignee.fullName,
        assignedById: currentUser.id,
        assignedByName: currentUser.fullName,
        dueDate: input.dueDate,
        progressPercent: 0,
        status: 'assigned',
        completionNotes: null,
        completedAt: null,
        reviewedAt: null,
        createdAt: new Date().toISOString(),
        updates: [
          {
            id: `demo-upd-${Date.now()}`,
            taskId: newId,
            updateNo: 1,
            updateType: 'status_change',
            progressPercent: 0,
            fromStatus: null,
            toStatus: 'assigned',
            notes: `إنشاء وإسناد المهمة: ${input.title.trim()}`,
            attachmentPath: null,
            actorId: currentUser.id,
            actorName: currentUser.fullName,
            createdAt: new Date().toISOString(),
          },
        ],
      };
      DEMO_ADMIN_TASKS.unshift(created);
      return created;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('create_admin_task', {
      p_title: input.title,
      p_description: input.description || null,
      p_priority: input.priority,
      p_source_directive_id: input.sourceDirectiveId || null,
      p_source_correspondence_id: input.sourceCorrespondenceId || null,
      p_department_code: input.departmentCode || null,
      p_org_unit_id: input.orgUnitId || null,
      p_assigned_to_id: input.assignedToId,
      p_due_date: input.dueDate,
    });
    if (error || !data) throw new Error(error?.message || 'تعذر إنشاء المهمة.');
    const list = await this.fetchTasks(false);
    const id = String((data as Record<string, unknown>).id);
    return list.find((t) => t.id === id) ?? list[0];
  },

  async updateTaskProgress(
    isDemoMode: boolean,
    currentUser: UserProfile,
    input: UpdateAdminTaskInput,
  ): Promise<void> {
    if (!input.notes.trim()) throw new Error('يجب كتابة ملاحظة أو وصف للتحديث.');

    if (isDemoMode) {
      const task = DEMO_ADMIN_TASKS.find((t) => t.id === input.taskId);
      if (!task) throw new Error('المهمة غير موجودة.');
      if (['completed', 'cancelled'].includes(task.status)) {
        throw new Error('لا يمكن تعديل مهمة مكتملة أو ملغاة.');
      }
      const nextProgress =
        input.status === 'submitted_review' || input.status === 'completed'
          ? 100
          : input.progressPercent;
      const nextNo = (task.updates[task.updates.length - 1]?.updateNo ?? 0) + 1;
      task.updates.push({
        id: `demo-upd-${Date.now()}`,
        taskId: task.id,
        updateNo: nextNo,
        updateType: ['completed', 'cancelled'].includes(input.status)
          ? 'review'
          : input.status !== task.status
            ? 'status_change'
            : 'progress',
        progressPercent: nextProgress,
        fromStatus: task.status,
        toStatus: input.status,
        notes: input.notes.trim(),
        attachmentPath: input.attachmentPath || null,
        actorId: currentUser.id,
        actorName: currentUser.fullName,
        createdAt: new Date().toISOString(),
      });
      task.status = input.status;
      task.progressPercent = nextProgress;
      if (input.status === 'completed') {
        task.completedAt = new Date().toISOString();
        task.completionNotes = input.notes.trim();
      }
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('update_admin_task_progress', {
      p_task_id: input.taskId,
      p_progress_percent: input.progressPercent,
      p_status: input.status,
      p_notes: input.notes,
      p_attachment_path: input.attachmentPath || null,
    });
    if (error) throw new Error(error.message);
  },

  async uploadAdminDocumentAttachment(
    isDemoMode: boolean,
    entityType: 'directive' | 'correspondence',
    entityId: string,
    file: File,
  ): Promise<string> {
    const folder = entityType === 'directive' ? 'directives' : 'correspondence';
    const path = `departments/general_admin/${folder}/${entityId}/${Date.now()}_${sanitizeFilename(file.name)}`;

    if (isDemoMode) {
      demoUploadedAttachmentFiles.set(path, {file, filename: file.name});
      return path;
    }

    const supabase = requireLiveClient();
    const {error: uploadErr} = await supabase.storage
      .from('erp-documents')
      .upload(path, file, {upsert: false});
    if (uploadErr) {
      throw new Error(`تعذر رفع المرفق إلى حاوية المستندات: ${uploadErr.message}`);
    }

    const {error: linkErr} = await supabase.rpc('set_admin_document_attachment', {
      p_entity_type: entityType,
      p_entity_id: entityId,
      p_attachment_path: path,
    });
    if (linkErr) {
      throw new Error(linkErr.message);
    }

    return path;
  },

  async uploadAdminSubAttachment(
    isDemoMode: boolean,
    entityType: 'correspondence_action' | 'task_update',
    entityId: string,
    file: File,
  ): Promise<string> {
    const folder = entityType === 'correspondence_action' ? 'correspondence' : 'tasks';
    const subFolder = entityType === 'correspondence_action' ? 'actions' : 'updates';
    const path = `departments/general_admin/${folder}/${entityId}/${subFolder}/${Date.now()}_${sanitizeFilename(file.name)}`;

    if (isDemoMode) {
      demoUploadedAttachmentFiles.set(path, {file, filename: file.name});
      return path;
    }

    const supabase = requireLiveClient();
    const {error: uploadErr} = await supabase.storage
      .from('erp-documents')
      .upload(path, file, {upsert: false});
    if (uploadErr) {
      if (/row-level security|policy|unauthorized|403/i.test(uploadErr.message)) {
        throw new Error(
          entityType === 'correspondence_action'
            ? 'لا تملك صلاحية رفع مرفقات على إجراءات المعاملات الإدارية.'
            : 'لا تملك صلاحية رفع مرفقات على تحديثات هذه المهمة.',
        );
      }
      throw new Error(`تعذر رفع المرفق الفرعي: ${uploadErr.message}`);
    }

    // لا تستدعي set_admin_document_attachment هنا حتى لا يُستبدل المرفق الرئيسي للمستند
    return path;
  },

  async downloadAdminAttachment(
    isDemoMode: boolean,
    path: string,
  ): Promise<{downloaded: boolean; filename: string; demoOnly?: boolean}> {
    if (!path) {
      throw new Error('مسار المرفق غير متوفر.');
    }
    const filename = extractDisplayFilename(path);

    if (isDemoMode) {
      const demoFile = demoUploadedAttachmentFiles.get(path);
      if (demoFile) {
        triggerBlobDownload(demoFile.file, demoFile.filename);
        return {downloaded: true, filename: demoFile.filename};
      }
      return {downloaded: false, filename, demoOnly: true};
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.storage.from('erp-documents').download(path);
    if (error || !data) {
      throw new Error(error?.message || 'تعذر تنزيل المرفق أو لا تملك صلاحية الوصول إليه.');
    }

    triggerBlobDownload(data, filename);
    return {downloaded: true, filename};
  },

  async getSignedAttachmentUrl(isDemoMode: boolean, path: string): Promise<string | null> {
    if (isDemoMode || !path) return null;
    const supabase = requireLiveClient();
    const {data, error} = await supabase.storage.from('erp-documents').createSignedUrl(path, 120);
    if (error || !data?.signedUrl) {
      throw new Error(error?.message || 'تعذر إنشاء رابط آمن لتحميل المرفق.');
    }
    return data.signedUrl;
  },

  async fetchExecutiveOverview(isDemoMode: boolean): Promise<AdminExecutiveOverview> {
    if (isDemoMode) {
      return {
        pendingApprovalsCount: DEMO_UNIFIED_APPROVALS.length,
        overdueApprovalsCount: DEMO_UNIFIED_APPROVALS.filter((a) => a.isOverdue).length,
        activeUsersCount: DEMO_USERS.filter((u) => u.isActive).length,
        activeOrgUnitsCount: DEMO_ORG_UNITS.filter((u) => u.isActive).length,
        activeDelegationsCount: DEMO_ADMIN_DELEGATIONS.filter(
          (d) => d.status === 'active' && Date.now() <= new Date(d.endsAt).getTime(),
        ).length,
        publishedDirectivesCount: DEMO_ADMIN_DIRECTIVES.filter((d) => d.status === 'published').length,
        openCorrespondenceCount: DEMO_ADMIN_CORRESPONDENCE.filter((c) =>
          ['open', 'in_review', 'replied'].includes(c.status),
        ).length,
        openTasksCount: DEMO_ADMIN_TASKS.filter((t) =>
          ['assigned', 'in_progress', 'submitted_review'].includes(t.status),
        ).length,
        overdueTasksCount: DEMO_ADMIN_TASKS.filter(
          (t) =>
            ['assigned', 'in_progress', 'submitted_review'].includes(t.status) &&
            t.dueDate < new Date().toISOString().slice(0, 10),
        ).length,
      };
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('get_admin_executive_overview');
    if (error || !data) {
      throw new Error(error?.message || 'تعذر تحميل مؤشرات الإدارة العامة.');
    }
    const obj = data as Record<string, unknown>;
    return {
      pendingApprovalsCount: Number(obj.pending_approvals_count ?? 0),
      overdueApprovalsCount: Number(obj.overdue_approvals_count ?? 0),
      activeUsersCount: Number(obj.active_users_count ?? 0),
      activeOrgUnitsCount: Number(obj.active_org_units_count ?? 0),
      activeDelegationsCount: Number(obj.active_delegations_count ?? 0),
      publishedDirectivesCount: Number(obj.published_directives_count ?? 0),
      openCorrespondenceCount: Number(obj.open_correspondence_count ?? 0),
      openTasksCount: Number(obj.open_tasks_count ?? 0),
      overdueTasksCount: Number(obj.overdue_tasks_count ?? 0),
    };
  },

  async fetchUnifiedPendingApprovals(
    isDemoMode: boolean,
    departmentCode?: DepartmentCode | null,
    onlyOverdue = false,
  ): Promise<UnifiedPendingApproval[]> {
    if (isDemoMode) {
      return DEMO_UNIFIED_APPROVALS.filter((row) => {
        if (departmentCode && row.departmentCode !== departmentCode) return false;
        if (onlyOverdue && !row.isOverdue) return false;
        return true;
      });
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('get_unified_pending_approvals', {
      p_department_code: departmentCode || null,
      p_only_overdue: onlyOverdue,
    });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
      docId: String(row.doc_id),
      docType: String(row.doc_type),
      docTypeAr: String(row.doc_type_ar),
      docNumber: String(row.doc_number),
      departmentCode: row.department_code as DepartmentCode,
      departmentNameAr: String(row.department_name_ar),
      title: String(row.title),
      status: String(row.status),
      createdByName: String(row.created_by_name),
      submittedAt: String(row.submitted_at),
      createdAt: String(row.created_at),
      hoursPending: Number(row.hours_pending ?? 0),
      slaHours: Number(row.sla_hours ?? 48),
      isOverdue: Boolean(row.is_overdue),
      targetPageKey: (row.target_page_key as PageKey) || 'dashboard',
    }));
  },

  async fetchDepartmentPerformance(
    isDemoMode: boolean,
    dateFrom?: string,
    dateTo?: string,
  ): Promise<RptDepartmentPerformanceRow[]> {
    if (isDemoMode) {
      return [...DEMO_DEPT_PERFORMANCE];
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('rpt_department_performance', {
      p_date_from: dateFrom || null,
      p_date_to: dateTo || null,
    });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
      departmentCode: row.department_code as DepartmentCode,
      departmentNameAr: String(row.department_name_ar),
      activeUsersCount: Number(row.active_users_count ?? 0),
      createdDocsCount: Number(row.created_docs_count ?? 0),
      approvedDocsCount: Number(row.approved_docs_count ?? 0),
      postedDocsCount: Number(row.posted_docs_count ?? 0),
      rejectedDocsCount: Number(row.rejected_docs_count ?? 0),
      overduePendingDocsCount: Number(row.overdue_pending_docs_count ?? 0),
      avgApprovalHours:
        row.avg_approval_hours !== null && row.avg_approval_hours !== undefined
          ? Number(row.avg_approval_hours)
          : null,
      tasksCompletedCount: Number(row.tasks_completed_count ?? 0),
      tasksOverdueCount: Number(row.tasks_overdue_count ?? 0),
      correspondenceOpenCount: Number(row.correspondence_open_count ?? 0),
      correspondenceClosedCount: Number(row.correspondence_closed_count ?? 0),
    }));
  },

  async fetchDirectiveComplianceReport(isDemoMode: boolean): Promise<RptDirectiveComplianceRow[]> {
    if (isDemoMode) {
      return [...DEMO_DIRECTIVE_COMPLIANCE];
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('rpt_directive_compliance');
    if (error) throw new Error(error.message);
    return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
      directiveId: String(row.directive_id),
      directiveNumber: String(row.directive_number),
      title: String(row.title),
      directiveType: row.directive_type as AdminDirectiveType,
      priority: row.priority as AdminDirectivePriority,
      status: row.status as AdminDirectiveStatus,
      requiresAcknowledgment: Boolean(row.requires_acknowledgment),
      publishedAt: row.published_at ? String(row.published_at) : null,
      targetedUsersCount: Number(row.targeted_users_count ?? 0),
      readCount: Number(row.read_count ?? 0),
      acknowledgedCount: Number(row.acknowledged_count ?? 0),
      compliancePercent: Number(row.compliance_percent ?? 0),
    }));
  },
};
