import {Building2, Edit3, Plus, Settings2, ShieldAlert, UserCheck, XCircle} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {FilterTabs} from '@/src/components/ui/FilterTabs';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {DEPARTMENTS_CATALOG} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import type {DirectoryRecipient} from '@/src/services/erpDataService';
import {generalAdminService} from '@/src/services/generalAdminService';
import type {
  AdminDelegation,
  CampAdminSettings,
  DepartmentCode,
  OrgAssignmentRole,
  OrgUnit,
  OrgUnitType,
  PermissionCatalogItem,
  UserOrgAssignment,
} from '@/src/types/erp';
import {
  DELEGATION_STATUS_META,
  NEVER_DELEGABLE_PERMISSIONS,
  ORG_ASSIGNMENT_ROLE_LABELS,
  ORG_UNIT_TYPE_LABELS,
} from './adminLabels';

type TabKey = 'units' | 'assignments' | 'delegations' | 'settings';

export function AdminOrgStructurePage() {
  const {user, isDemoMode, hasPermission, refreshPermissions} = useAuth();
  const {pushToast} = useToast();

  const canManageOrg = hasPermission('general_admin.org.manage') || user?.roleCode === 'admin';
  const canViewDelegations =
    hasPermission('general_admin.delegations.view') ||
    hasPermission('general_admin.delegations.manage') ||
    user?.roleCode === 'admin';
  const canManageDelegations =
    hasPermission('general_admin.delegations.manage') || user?.roleCode === 'admin';

  const [tab, setTab] = useState<TabKey>('units');
  const [unitsViewMode, setUnitsViewMode] = useState<'table' | 'tree'>('table');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [units, setUnits] = useState<OrgUnit[]>([]);
  const [assignments, setAssignments] = useState<UserOrgAssignment[]>([]);
  const [includeInactiveAssignments, setIncludeInactiveAssignments] = useState(true);
  const [delegations, setDelegations] = useState<AdminDelegation[]>([]);
  const [staff, setStaff] = useState<DirectoryRecipient[]>([]);
  const [permCatalog, setPermCatalog] = useState<PermissionCatalogItem[]>([]);
  const [settings, setSettings] = useState<CampAdminSettings | null>(null);

  // Unit Modal
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<OrgUnit | null>(null);
  const [uCode, setUCode] = useState('');
  const [uName, setUName] = useState('');
  const [uDept, setUDept] = useState<DepartmentCode>('general_admin');
  const [uType, setUType] = useState<OrgUnitType>('section');
  const [uParentId, setUParentId] = useState('');
  const [uHeadId, setUHeadId] = useState('');
  const [uDesc, setUDesc] = useState('');
  const [uSort, setUSort] = useState(1);
  const [uActive, setUActive] = useState(true);

  // Assignment Modal
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [editingAssignment, setEditingAssignment] = useState<UserOrgAssignment | null>(null);
  const [aProfileId, setAProfileId] = useState('');
  const [aDept, setADept] = useState<DepartmentCode>('general_admin');
  const [aUnitId, setAUnitId] = useState('');
  const [aRole, setARole] = useState<OrgAssignmentRole>('member');
  const [aTitle, setATitle] = useState('');
  const [aPrimary, setAPrimary] = useState(true);
  const [aActive, setAActive] = useState(true);
  const [aStartsAt, setAStartsAt] = useState(new Date().toISOString().slice(0, 10));
  const [aEndsAt, setAEndsAt] = useState('');
  const [aNotes, setANotes] = useState('');

  // Delegation Modal
  const [delModalOpen, setDelModalOpen] = useState(false);
  const [dDelegatorId, setDDelegatorId] = useState('');
  const [dDelegateId, setDDelegateId] = useState('');
  const [dPermCode, setDPermCode] = useState('general_admin.directives.approve');
  const [dDeptCode, setDDeptCode] = useState<string>('');
  const [dUnitId, setDUnitId] = useState('');
  const [dReason, setDReason] = useState('');
  const [dStartsAt, setDStartsAt] = useState('');
  const [dEndsAt, setDEndsAt] = useState('');

  // Revoke Modal
  const [revokeTarget, setRevokeTarget] = useState<AdminDelegation | null>(null);
  const [revokeReason, setRevokeReason] = useState('');

  // Settings form
  const [sCampName, setSCampName] = useState('');
  const [sCampCode, setSCampCode] = useState('');
  const [sCommanderTitle, setSCommanderTitle] = useState('');
  const [sSlaHours, setSSlaHours] = useState(48);
  const [sTaskAlertDays, setSTaskAlertDays] = useState(3);
  const [sAckDefault, setSAckDefault] = useState(true);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [unitRows, assignRows, staffRows, settingsRow, delRows, perms] = await Promise.all([
        generalAdminService.fetchOrgUnits(isDemoMode),
        generalAdminService.fetchUserOrgAssignments(isDemoMode, includeInactiveAssignments),
        generalAdminService.fetchDirectoryStaff(isDemoMode),
        generalAdminService.fetchCampSettings(isDemoMode).catch(() => null),
        canViewDelegations ? generalAdminService.fetchDelegations(isDemoMode) : Promise.resolve([]),
        canViewDelegations || canManageDelegations
          ? generalAdminService.fetchPermissionCatalog(isDemoMode)
          : Promise.resolve([]),
      ]);
      setUnits(unitRows);
      setAssignments(assignRows);
      setStaff(staffRows);
      setDelegations(delRows);
      setPermCatalog(perms.filter((p) => !NEVER_DELEGABLE_PERMISSIONS.has(p.code)));
      if (settingsRow) {
        setSettings(settingsRow);
        setSCampName(settingsRow.campNameAr);
        setSCampCode(settingsRow.campCode);
        setSCommanderTitle(settingsRow.commanderTitleAr);
        setSSlaHours(settingsRow.approvalSlaHours);
        setSTaskAlertDays(settingsRow.taskOverdueAlertDays);
        setSAckDefault(settingsRow.requireDirectiveAckDefault);
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تحميل بيانات الهيكل التنظيمي',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [canManageDelegations, canViewDelegations, includeInactiveAssignments, isDemoMode, pushToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openUnitCreate = () => {
    setEditingUnit(null);
    setUCode('');
    setUName('');
    setUDept('general_admin');
    setUType('section');
    setUParentId('');
    setUHeadId('');
    setUDesc('');
    setUSort(units.length + 1);
    setUActive(true);
    setUnitModalOpen(true);
  };

  const openUnitEdit = (row: OrgUnit) => {
    setEditingUnit(row);
    setUCode(row.code);
    setUName(row.nameAr);
    setUDept(row.departmentCode);
    setUType(row.unitType);
    setUParentId(row.parentId || '');
    setUHeadId(row.headProfileId || '');
    setUDesc(row.descriptionAr || '');
    setUSort(row.sortOrder);
    setUActive(row.isActive);
    setUnitModalOpen(true);
  };

  const handleSaveUnit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await generalAdminService.saveOrgUnit(isDemoMode, {
        id: editingUnit?.id || null,
        code: uCode,
        nameAr: uName,
        departmentCode: uDept,
        parentId: uParentId || null,
        unitType: uType,
        headProfileId: uHeadId || null,
        descriptionAr: uDesc,
        sortOrder: uSort,
        isActive: uActive,
      });
      pushToast({type: 'success', title: 'تم حفظ الوحدة التنظيمية بنجاح'});
      setUnitModalOpen(false);
      await loadAll();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'فشل حفظ الوحدة',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const openAssignCreate = () => {
    setEditingAssignment(null);
    setAProfileId(staff[0]?.id || '');
    setADept('general_admin');
    setAUnitId('');
    setARole('member');
    setATitle('');
    setAPrimary(false);
    setAActive(true);
    setAStartsAt(new Date().toISOString().slice(0, 10));
    setAEndsAt('');
    setANotes('');
    setAssignModalOpen(true);
  };

  const openAssignEdit = (row: UserOrgAssignment) => {
    setEditingAssignment(row);
    setAProfileId(row.profileId);
    setADept(row.departmentCode);
    setAUnitId(row.orgUnitId || '');
    setARole(row.assignmentRole);
    setATitle(row.titleAr || '');
    setAPrimary(row.isPrimary);
    setAActive(row.isActive);
    setAStartsAt(row.startsAt);
    setAEndsAt(row.endsAt || '');
    setANotes(row.notes || '');
    setAssignModalOpen(true);
  };

  const handleSaveAssignment = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await generalAdminService.saveUserOrgAssignment(isDemoMode, {
        assignmentId: editingAssignment?.id || null,
        profileId: aProfileId,
        departmentCode: aDept,
        orgUnitId: aUnitId || null,
        assignmentRole: aRole,
        titleAr: aTitle,
        isPrimary: aPrimary,
        isActive: aActive,
        startsAt: aStartsAt,
        endsAt: aEndsAt || null,
        notes: aNotes,
      });
      pushToast({
        type: 'success',
        title: 'تم حفظ التعيين التنظيمي',
        description: aPrimary && aActive ? 'تمت مزامنة القسم الأساسي للموظف تلقائياً.' : undefined,
      });
      if (aProfileId === user?.id) {
        await refreshPermissions();
      }
      setAssignModalOpen(false);
      await loadAll();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ التعيين',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const openDelegationCreate = () => {
    const now = new Date();
    const inSevenDays = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    setDDelegatorId(user?.id || '');
    setDDelegateId(staff.find((s) => s.id !== user?.id)?.id || '');
    setDPermCode(permCatalog[0]?.code || 'general_admin.directives.approve');
    setDDeptCode('');
    setDUnitId('');
    setDReason('');
    setDStartsAt(now.toISOString().slice(0, 16));
    setDEndsAt(inSevenDays.toISOString().slice(0, 16));
    setDelModalOpen(true);
  };

  const handleCreateDelegation = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    try {
      await generalAdminService.createDelegation(isDemoMode, user, {
        delegatorId: dDelegatorId || user.id,
        delegateId: dDelegateId,
        permissionCode: dPermCode,
        departmentCode: (dDeptCode as DepartmentCode) || null,
        orgUnitId: dUnitId || null,
        reason: dReason,
        startsAt: new Date(dStartsAt).toISOString(),
        endsAt: new Date(dEndsAt).toISOString(),
      });
      pushToast({type: 'success', title: 'تم اعتماد وتسجيل الإنابة المؤقتة'});
      if (dDelegateId === user.id) {
        await refreshPermissions();
      }
      setDelModalOpen(false);
      await loadAll();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر إنشاء الإنابة',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeDelegation = async (e: FormEvent) => {
    e.preventDefault();
    if (!revokeTarget) return;
    setSaving(true);
    try {
      await generalAdminService.revokeDelegation(isDemoMode, revokeTarget.id, revokeReason);
      pushToast({type: 'success', title: 'تم إلغاء الإنابة وتحديث السجل'});
      if (revokeTarget.delegateId === user?.id) {
        await refreshPermissions();
      }
      setRevokeTarget(null);
      setRevokeReason('');
      await loadAll();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر إلغاء الإنابة',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await generalAdminService.saveCampSettings(isDemoMode, {
        campNameAr: sCampName,
        campCode: sCampCode,
        commanderTitleAr: sCommanderTitle,
        approvalSlaHours: sSlaHours,
        taskOverdueAlertDays: sTaskAlertDays,
        requireDirectiveAckDefault: sAckDefault,
      });
      setSettings(updated);
      pushToast({type: 'success', title: 'تم تحديث إعدادات المعسكر ومهل المتابعة القياسية'});
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ الإعدادات',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const filteredUnitsForAssignDept = useMemo(
    () => units.filter((u) => u.isActive && u.departmentCode === aDept),
    [aDept, units],
  );

  const filteredUnitsForDelegation = useMemo(
    () => units.filter((u) => u.isActive && (!dDeptCode || u.departmentCode === dDeptCode)),
    [dDeptCode, units],
  );

  const permNameByCode = useMemo(
    () => new Map(permCatalog.map((p) => [p.code, p.nameAr])),
    [permCatalog],
  );

  const unitAssignmentCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of assignments) {
      if (a.isActive && a.orgUnitId) {
        counts.set(a.orgUnitId, (counts.get(a.orgUnitId) || 0) + 1);
      }
    }
    return counts;
  }, [assignments]);

  const unitTreeByDepartment = useMemo(() => {
    const byDept = new Map<DepartmentCode, OrgUnit[]>();
    for (const u of units) {
      const list = byDept.get(u.departmentCode) || [];
      list.push(u);
      byDept.set(u.departmentCode, list);
    }
    return Array.from(byDept.entries()).map(([deptCode, deptUnits]) => {
      const sorted = [...deptUnits].sort(
        (a, b) => a.sortOrder - b.sortOrder || a.nameAr.localeCompare(b.nameAr, 'ar'),
      );
      const ids = new Set(sorted.map((u) => u.id));
      const childrenMap = new Map<string, OrgUnit[]>();
      const roots: OrgUnit[] = [];
      for (const u of sorted) {
        if (u.parentId && ids.has(u.parentId)) {
          const children = childrenMap.get(u.parentId) || [];
          children.push(u);
          childrenMap.set(u.parentId, children);
        } else {
          roots.push(u);
        }
      }
      const flattened: {unit: OrgUnit; depth: number}[] = [];
      const visited = new Set<string>();
      const walk = (node: OrgUnit, depth: number) => {
        if (visited.has(node.id)) return;
        visited.add(node.id);
        flattened.push({unit: node, depth});
        for (const child of childrenMap.get(node.id) || []) {
          walk(child, depth + 1);
        }
      };
      for (const root of roots) {
        walk(root, 0);
      }
      return {
        departmentCode: deptCode,
        departmentNameAr: DEPARTMENTS_CATALOG[deptCode]?.nameAr || deptCode,
        nodes: flattened,
      };
    });
  }, [units]);

  const unitColumns: DataTableColumn<OrgUnit>[] = [
    {
      key: 'code',
      header: 'الرمز والنوع',
      sortable: true,
      sortValue: (r) => r.code,
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">{r.code}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {ORG_UNIT_TYPE_LABELS[r.unitType]}
          </p>
        </div>
      ),
    },
    {
      key: 'nameAr',
      header: 'الوحدة الإدارية',
      sortable: true,
      sortValue: (r) => r.nameAr,
      render: (r) => (
        <div>
          <p className="font-semibold text-slate-900 dark:text-slate-100">{r.nameAr}</p>
          {r.parentNameAr ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">تابعة لـ: {r.parentNameAr}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'departmentCode',
      header: 'القسم الرئيسي',
      render: (r) => <span className="text-xs">{r.departmentNameAr}</span>,
    },
    {
      key: 'headNameAr',
      header: 'المسؤول / الرئيس',
      render: (r) => <span className="text-xs">{r.headNameAr || 'غير معين'}</span>,
    },
    {
      key: 'isActive',
      header: 'الحالة',
      render: (r) => (
        <StatusLabel tone={r.isActive ? 'success' : 'error'} label={r.isActive ? 'نشطة' : 'موقوفة'} />
      ),
    },
    {
      key: 'actions',
      header: 'إجراء',
      align: 'end',
      render: (r) =>
        canManageOrg ? (
          <button
            type="button"
            onClick={() => openUnitEdit(r)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>تعديل</span>
          </button>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
  ];

  const assignmentColumns: DataTableColumn<UserOrgAssignment>[] = [
    {
      key: 'profileName',
      header: 'الموظف',
      sortable: true,
      sortValue: (r) => r.profileName,
      render: (r) => (
        <div>
          <p className="font-semibold text-slate-900 dark:text-slate-100">{r.profileName}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{r.titleAr || '—'}</p>
        </div>
      ),
    },
    {
      key: 'departmentNameAr',
      header: 'القسم والوحدة',
      render: (r) => (
        <div>
          <p className="text-xs font-medium text-slate-800 dark:text-slate-200">{r.departmentNameAr}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {r.orgUnitNameAr || 'على مستوى القسم'}
          </p>
        </div>
      ),
    },
    {
      key: 'assignmentRole',
      header: 'الدور والنوع',
      render: (r) => (
        <div className="space-y-1">
          <p className="text-xs">{ORG_ASSIGNMENT_ROLE_LABELS[r.assignmentRole]}</p>
          <StatusLabel
            tone={r.isPrimary ? 'success' : 'neutral'}
            label={r.isPrimary ? 'تعيين أساسي' : 'تكليف إضافي'}
          />
        </div>
      ),
    },
    {
      key: 'startsAt',
      header: 'الفترة',
      render: (r) => (
        <span className="font-mono text-xs text-slate-600 dark:text-slate-400">
          {r.startsAt} → {r.endsAt || 'مستمر'}
        </span>
      ),
    },
    {
      key: 'isActive',
      header: 'الحالة',
      render: (r) => (
        <StatusLabel
          tone={r.isActive ? 'success' : 'neutral'}
          label={r.isActive ? 'نشط' : 'منتهي / مؤرشف'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'إجراء',
      align: 'end',
      render: (r) =>
        canManageOrg ? (
          <button
            type="button"
            onClick={() => openAssignEdit(r)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>تعديل / إنهاء</span>
          </button>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
  ];

  const delegationColumns: DataTableColumn<AdminDelegation>[] = [
    {
      key: 'delegationNumber',
      header: 'رقم الإنابة',
      sortable: true,
      sortValue: (r) => r.delegationNumber,
      render: (r) => <span className="font-mono text-xs font-semibold">{r.delegationNumber}</span>,
    },
    {
      key: 'delegatorName',
      header: 'المفوِّض → المفوَّض إليه',
      render: (r) => (
        <div className="text-xs">
          <span className="font-semibold text-slate-900 dark:text-slate-100">{r.delegatorName}</span>
          <span className="mx-1.5 text-slate-400">←</span>
          <span className="font-semibold text-teal-700 dark:text-teal-400">{r.delegateName}</span>
        </div>
      ),
    },
    {
      key: 'permissionCode',
      header: 'الصلاحية والنطاق',
      render: (r) => (
        <div>
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            {permNameByCode.get(r.permissionCode) || r.permissionCode}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {r.departmentNameAr || 'كافة الأقسام'}
            {r.orgUnitNameAr ? ` · ${r.orgUnitNameAr}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'endsAt',
      header: 'النافذة الزمنية',
      render: (r) => (
        <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
          {new Date(r.startsAt).toLocaleDateString('ar-SA')} —{' '}
          {new Date(r.endsAt).toLocaleDateString('ar-SA')}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'السريان الفعلي',
      render: (r) => {
        if (r.status === 'active' && !r.isEffectiveNow) {
          return <StatusLabel tone="neutral" label="منتهية المدة زمنياً" />;
        }
        const meta = DELEGATION_STATUS_META[r.status];
        return <StatusLabel tone={meta.tone} label={meta.label} />;
      },
    },
    {
      key: 'actions',
      header: 'إجراء',
      align: 'end',
      render: (r) =>
        canManageDelegations && r.status === 'active' ? (
          <button
            type="button"
            onClick={() => {
              setRevokeTarget(r);
              setRevokeReason('');
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/30"
          >
            <XCircle className="h-3.5 w-3.5" />
            <span>إلغاء</span>
          </button>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            الهيكل التنظيمي والتعيينات والإنابات
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            إدارة الشعب واللجان الفرعية، تعيينات الموظفين الأساسية والإضافية، والإنابات الزمنية المحكومة بصلاحيات النظام المعتمدة.
          </p>
        </div>

        <FilterTabs<TabKey>
          ariaLabel="أقسام الهيكل التنظيمي"
          value={tab}
          onChange={setTab}
          options={[
            {value: 'units', label: 'الوحدات التنظيمية'},
            {value: 'assignments', label: 'التعيينات الوظيفية'},
            ...(canViewDelegations ? [{value: 'delegations' as const, label: 'الإنابات المؤقتة'}] : []),
            {value: 'settings', label: 'إعدادات المعسكر ومهل الاعتماد'},
          ]}
        />
      </div>

      {tab === 'units' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <FilterTabs<'table' | 'tree'>
              ariaLabel="طريقة عرض الوحدات التنظيمية"
              value={unitsViewMode}
              onChange={setUnitsViewMode}
              options={[
                {value: 'table', label: 'عرض جدولي'},
                {value: 'tree', label: 'العرض الهرمي'},
              ]}
            />

            {canManageOrg ? (
              <button
                type="button"
                onClick={openUnitCreate}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Plus className="h-4 w-4" />
                <span>إضافة وحدة تنظيمية</span>
              </button>
            ) : null}
          </div>

          {unitsViewMode === 'table' ? (
            <DataTable
              rows={units}
              columns={unitColumns}
              rowKey={(r) => r.id}
              isLoading={loading}
              searchPlaceholder="ابحث برمز الوحدة أو اسمها..."
              searchFilter={(r, q) =>
                r.code.toLowerCase().includes(q) ||
                r.nameAr.toLowerCase().includes(q) ||
                r.departmentNameAr.toLowerCase().includes(q)
              }
            />
          ) : (
            <div className="space-y-4">
              {loading ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                  جارٍ تحميل الهيكل التنظيمي...
                </div>
              ) : unitTreeByDepartment.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                  لا توجد وحدات تنظيمية مسجلة حالياً.
                </div>
              ) : (
                unitTreeByDepartment.map((group) => (
                  <div
                    key={group.departmentCode}
                    className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <Building2 className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {group.departmentNameAr}
                        </h3>
                      </div>
                      <span className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                        {group.nodes.length} وحدة
                      </span>
                    </div>

                    <div className="space-y-2">
                      {group.nodes.map(({unit, depth}) => {
                        const assignedCount = unitAssignmentCounts.get(unit.id) || 0;
                        return (
                          <div
                            key={unit.id}
                            className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/50 ${
                              depth === 1 ? 'ms-6' : depth >= 2 ? 'ms-12' : ''
                            }`}
                          >
                            <div className="space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">
                                  {unit.code}
                                </span>
                                <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                  {unit.nameAr}
                                </span>
                                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                  ({ORG_UNIT_TYPE_LABELS[unit.unitType]})
                                </span>
                                <StatusLabel
                                  tone={unit.isActive ? 'success' : 'error'}
                                  label={unit.isActive ? 'نشطة' : 'موقوفة'}
                                />
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                الرئيس: {unit.headNameAr || 'غير معين'} · الموظفون المعينون:{' '}
                                <span className="tabular-nums font-semibold">{assignedCount}</span>
                              </p>
                            </div>

                            {canManageOrg ? (
                              <button
                                type="button"
                                onClick={() => openUnitEdit(unit)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                <span>تعديل</span>
                              </button>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      ) : null}

      {tab === 'assignments' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={includeInactiveAssignments}
                onChange={(e) => setIncludeInactiveAssignments(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              <span>إظهار السجل التاريخي للتعيينات المنتهية</span>
            </label>
            {canManageOrg ? (
              <button
                type="button"
                onClick={openAssignCreate}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <UserCheck className="h-4 w-4" />
                <span>إضافة تعيين تنظيمي</span>
              </button>
            ) : null}
          </div>
          <DataTable
            rows={assignments}
            columns={assignmentColumns}
            rowKey={(r) => r.id}
            isLoading={loading}
            searchPlaceholder="ابحث باسم الموظف أو القسم أو المسمى..."
            searchFilter={(r, q) =>
              r.profileName.toLowerCase().includes(q) ||
              r.departmentNameAr.toLowerCase().includes(q) ||
              (r.orgUnitNameAr || '').toLowerCase().includes(q)
            }
          />
        </div>
      ) : null}

      {tab === 'delegations' && canViewDelegations ? (
        <div className="space-y-4">
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 sm:flex-row sm:items-center dark:border-amber-900/50 dark:bg-amber-950/30">
            <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <p>
                الصلاحيات الحساسة (إدارة المستخدمين، إعدادات النظام، وإدارة الصلاحيات والإنابات والهيكل) محظورة برمجياً من التفويض، كما يتوقف سريان أي إنابة تلقائياً عند انتهاء تاريخها حتى لو بقيت مسجلة كنشطة.
              </p>
            </div>
            {canManageDelegations ? (
              <button
                type="button"
                onClick={openDelegationCreate}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Plus className="h-4 w-4" />
                <span>إنشاء إنابة مؤقتة</span>
              </button>
            ) : null}
          </div>
          <DataTable
            rows={delegations}
            columns={delegationColumns}
            rowKey={(r) => r.id}
            isLoading={loading}
            searchPlaceholder="ابحث برقم الإنابة أو الموظف أو الصلاحية..."
            searchFilter={(r, q) =>
              r.delegationNumber.toLowerCase().includes(q) ||
              r.delegatorName.toLowerCase().includes(q) ||
              r.delegateName.toLowerCase().includes(q) ||
              r.permissionCode.toLowerCase().includes(q)
            }
          />
        </div>
      ) : null}

      {tab === 'settings' ? (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="mb-4 flex items-center gap-2">
            <Settings2 className="h-5 w-5 text-teal-700 dark:text-teal-400" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                الإعدادات التشغيلية للمعسكر ومهل المتابعة
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                تحدد هذه القيم معيار تأخر الاعتمادات في لوحة القيادة وتنبيهات المهام المتأخرة.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                اسم المعسكر / المركز *
              </label>
              <input
                type="text"
                required
                disabled={!canManageOrg}
                value={sCampName}
                onChange={(e) => setSCampName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                رمز المعسكر *
              </label>
              <input
                type="text"
                dir="ltr"
                required
                disabled={!canManageOrg}
                value={sCampCode}
                onChange={(e) => setSCampCode(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                المسمى القيادي المعتمد *
              </label>
              <input
                type="text"
                required
                disabled={!canManageOrg}
                value={sCommanderTitle}
                onChange={(e) => setSCommanderTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  مهلة الاعتماد القياسية (ساعة)
                </label>
                <input
                  type="number"
                  min={1}
                  max={720}
                  disabled={!canManageOrg}
                  value={sSlaHours}
                  onChange={(e) => setSSlaHours(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  تنبيه تأخر المهام (يوم)
                </label>
                <input
                  type="number"
                  min={0}
                  max={90}
                  disabled={!canManageOrg}
                  value={sTaskAlertDays}
                  onChange={(e) => setSTaskAlertDays(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                disabled={!canManageOrg}
                checked={sAckDefault}
                onChange={(e) => setSAckDefault(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              <span>إلزام الإقرار بالاطلاع افتراضياً للقرارات والتعاميم الجديدة</span>
            </label>

            {canManageOrg ? (
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {saving ? 'جارٍ الحفظ...' : 'حفظ الإعدادات'}
              </button>
            ) : (
              <span className="text-xs text-slate-400">
                آخر تحديث: {settings ? new Date(settings.updatedAt).toLocaleDateString('ar-SA') : '—'}
              </span>
            )}
          </div>
        </form>
      ) : null}

      {/* Modal: Unit Create / Edit */}
      <Modal
        isOpen={unitModalOpen}
        onClose={() => setUnitModalOpen(false)}
        title={editingUnit ? `تعديل الوحدة (${editingUnit.code})` : 'إضافة وحدة تنظيمية جديدة'}
      >
        <form onSubmit={handleSaveUnit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">الرمز *</label>
              <input
                type="text"
                dir="ltr"
                required
                value={uCode}
                onChange={(e) => setUCode(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-left text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">اسم الوحدة *</label>
              <input
                type="text"
                required
                value={uName}
                onChange={(e) => setUName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">القسم الرئيسي *</label>
              <select
                value={uDept}
                onChange={(e) => setUDept(e.target.value as DepartmentCode)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                {Object.values(DEPARTMENTS_CATALOG).map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">النوع *</label>
              <select
                value={uType}
                onChange={(e) => setUType(e.target.value as OrgUnitType)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                {Object.entries(ORG_UNIT_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">الوحدة الأب</label>
              <select
                value={uParentId}
                onChange={(e) => setUParentId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">بدون (وحدة رئيسية)</option>
                {units
                  .filter((u) => u.departmentCode === uDept && u.id !== editingUnit?.id)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nameAr}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">رئيس الوحدة</label>
              <select
                value={uHeadId}
                onChange={(e) => setUHeadId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">غير محدد</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">الوصف</label>
            <textarea
              rows={2}
              value={uDesc}
              onChange={(e) => setUDesc(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div className="flex items-center justify-between">
            <label className="inline-flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={uActive}
                onChange={(e) => setUActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              <span>الوحدة نشطة</span>
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setUnitModalOpen(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium dark:border-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {saving ? 'جارٍ الحفظ...' : 'حفظ الوحدة'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Modal: User Org Assignment */}
      <Modal
        isOpen={assignModalOpen}
        onClose={() => setAssignModalOpen(false)}
        title={editingAssignment ? 'تعديل / إنهاء تعيين تنظيمي' : 'إضافة تعيين تنظيمي لموظف'}
        description="التعيين الأساسي النشط يحدّث القسم المرتبط في بطاقة الموظف تلقائياً مع حفظ السجل التاريخي."
      >
        <form onSubmit={handleSaveAssignment} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">الموظف *</label>
              <select
                value={aProfileId}
                disabled={Boolean(editingAssignment)}
                onChange={(e) => setAProfileId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950"
              >
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">القسم *</label>
              <select
                value={aDept}
                onChange={(e) => {
                  setADept(e.target.value as DepartmentCode);
                  setAUnitId('');
                }}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                {Object.values(DEPARTMENTS_CATALOG).map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">الوحدة الفرعية</label>
              <select
                value={aUnitId}
                onChange={(e) => setAUnitId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">على مستوى القسم كاملاً</option>
                {filteredUnitsForAssignDept.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">الدور في الوحدة *</label>
              <select
                value={aRole}
                onChange={(e) => setARole(e.target.value as OrgAssignmentRole)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                {Object.entries(ORG_ASSIGNMENT_ROLE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">المسمى في هذا التكليف</label>
              <input
                type="text"
                value={aTitle}
                onChange={(e) => setATitle(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold">من تاريخ *</label>
                <input
                  type="date"
                  required
                  value={aStartsAt}
                  onChange={(e) => setAStartsAt(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">إلى تاريخ</label>
                <input
                  type="date"
                  value={aEndsAt}
                  onChange={(e) => setAEndsAt(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <label className="inline-flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={aPrimary}
                disabled={!aActive}
                onChange={(e) => setAPrimary(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              <span>تعيين أساسي</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={aActive}
                onChange={(e) => {
                  const next = e.target.checked;
                  setAActive(next);
                  if (!next) setAPrimary(false);
                }}
                className="h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              <span>التعيين نشط</span>
            </label>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setAssignModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium dark:border-slate-700"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {saving ? 'جارٍ الحفظ...' : 'حفظ التعيين'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Create Delegation */}
      <Modal
        isOpen={delModalOpen}
        onClose={() => setDelModalOpen(false)}
        title="إنشاء إنابة صلاحية مؤقتة"
        description="تُمنح ضمن نافذة زمنية ونطاق محدد دون السماح بتفويض الصلاحيات الحساسة أو التكليف الذاتي."
      >
        <form onSubmit={handleCreateDelegation} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">المفوِّض (صاحب الصلاحية المباشرة) *</label>
              <select
                value={dDelegatorId}
                onChange={(e) => setDDelegatorId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">المفوَّض إليه (النائب) *</label>
              <select
                value={dDelegateId}
                onChange={(e) => setDDelegateId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                {staff
                  .filter((s) => s.id !== dDelegatorId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName}
                    </option>
                  ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold">الصلاحية المطلوب تفويضها *</label>
              <select
                value={dPermCode}
                onChange={(e) => setDPermCode(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {permCatalog.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">نطاق القسم (اختياري)</label>
              <select
                value={dDeptCode}
                onChange={(e) => {
                  setDDeptCode(e.target.value);
                  setDUnitId('');
                }}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">على مستوى المعسكر</option>
                {Object.values(DEPARTMENTS_CATALOG).map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">نطاق الوحدة التنظيمية (اختياري)</label>
              <select
                value={dUnitId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setDUnitId(nextId);
                  if (nextId && !dDeptCode) {
                    const matched = units.find((u) => u.id === nextId);
                    if (matched) setDDeptCode(matched.departmentCode);
                  }
                }}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">كافة الوحدات ضمن النطاق</option>
                {filteredUnitsForDelegation.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nameAr} ({u.departmentNameAr})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">بداية السريان *</label>
              <input
                type="datetime-local"
                required
                value={dStartsAt}
                onChange={(e) => setDStartsAt(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">نهاية السريان *</label>
              <input
                type="datetime-local"
                required
                value={dEndsAt}
                onChange={(e) => setDEndsAt(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">سبب ومبرر الإنابة *</label>
            <textarea
              rows={2}
              required
              value={dReason}
              onChange={(e) => setDReason(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setDelModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium dark:border-slate-700"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {saving ? 'جارٍ الاعتماد...' : 'اعتماد الإنابة'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Revoke Delegation */}
      <Modal
        isOpen={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        title={`إلغاء الإنابة (${revokeTarget?.delegationNumber || ''})`}
      >
        <form onSubmit={handleRevokeDelegation} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold">سبب الإلغاء *</label>
            <textarea
              rows={3}
              required
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRevokeTarget(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium dark:border-slate-700"
            >
              تراجع
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              تأكيد الإلغاء الفوري
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
