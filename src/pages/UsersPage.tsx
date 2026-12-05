import {Edit3, KeyRound, Plus, Shield} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {DEPARTMENTS_CATALOG, ROLE_LABELS, ROLES_CATALOG} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {ORG_ASSIGNMENT_ROLE_LABELS} from '@/src/pages/admin/adminLabels';
import {erpDataService} from '@/src/services/erpDataService';
import {generalAdminService} from '@/src/services/generalAdminService';
import type {
  DepartmentCode,
  PageKey,
  RoleCode,
  UserOrgAssignment,
  UserPermissionOverrideRow,
  UserProfile,
} from '@/src/types/erp';

interface UsersPageProps {
  onNavigate?: (page: PageKey) => void;
}

const PERM_MODULE_LABELS: Record<string, string> = {
  dashboard: 'لوحة التحكم',
  general_admin: 'الإدارة العامة',
  inventory: 'المخازن',
  missions: 'المهمات والتجهيزات',
  catering: 'التموين الغذائي',
  vegetables: 'الخضار والفواكه',
  fuel: 'المحروقات',
  accounting: 'الحسابات',
  users: 'إدارة المستخدمين',
  audit: 'سجل العمليات',
  reports: 'التقارير',
  settings: 'الإعدادات',
  approvals: 'الاعتمادات',
  department: 'بوابات الأقسام',
  housing: 'الإسكان',
};

export function UsersPage({onNavigate}: UsersPageProps = {}) {
  const {user: currentUser, isDemoMode, hasPermission, canAccessPage, refreshPermissions} = useAuth();
  const {pushToast} = useToast();
  const canManagePerms =
    hasPermission('general_admin.permissions.manage') || currentUser?.roleCode === 'admin';

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [orgAssignments, setOrgAssignments] = useState<UserOrgAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState<string>('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [saving, setSaving] = useState(false);

  const [formFullName, setFormFullName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formJobTitle, setFormJobTitle] = useState('');
  const [formRoleCode, setFormRoleCode] = useState<RoleCode>('accountant');
  const [formDeptCode, setFormDeptCode] = useState<DepartmentCode | ''>('accounting');
  const [formIsActive, setFormIsActive] = useState(true);

  const [permModalUser, setPermModalUser] = useState<UserProfile | null>(null);
  const [permRows, setPermRows] = useState<UserPermissionOverrideRow[]>([]);
  const [userAssignments, setUserAssignments] = useState<UserOrgAssignment[]>([]);
  const [permLoading, setPermLoading] = useState(false);
  const [permModuleFilter, setPermModuleFilter] = useState('all');
  const [permSearch, setPermSearch] = useState('');
  const [savingPermCode, setSavingPermCode] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const [list, activeAssignments] = await Promise.all([
        erpDataService.fetchUsers(isDemoMode),
        generalAdminService
          .fetchUserOrgAssignments(isDemoMode, false)
          .catch(() => [] as UserOrgAssignment[]),
      ]);
      setUsers(list);
      setOrgAssignments(activeAssignments);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تحميل المستخدمين',
        description: err instanceof Error ? err.message : 'تحقق من صلاحيات الاتصال بالخادم.',
      });
    } finally {
      setLoading(false);
    }
  }, [isDemoMode, pushToast]);

  const assignmentsByUserId = useMemo(() => {
    const map = new Map<string, UserOrgAssignment[]>();
    for (const a of orgAssignments) {
      if (!a.isActive) continue;
      const list = map.get(a.profileId) || [];
      list.push(a);
      map.set(a.profileId, list);
    }
    return map;
  }, [orgAssignments]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const openCreateModal = () => {
    setFormFullName('');
    setFormEmail('');
    setFormPassword('');
    setFormPhone('');
    setFormJobTitle('');
    setFormRoleCode('accountant');
    setFormDeptCode('accounting');
    setFormIsActive(true);
    setCreateOpen(true);
  };

  const openEditModal = (target: UserProfile) => {
    setFormFullName(target.fullName);
    setFormEmail(target.email);
    setFormPhone(target.phone || '');
    setFormJobTitle(target.jobTitle || '');
    setFormRoleCode(target.roleCode);
    setFormDeptCode(target.departmentCode || '');
    setFormIsActive(target.isActive);
    setEditingUser(target);
  };

  const openPermModal = async (target: UserProfile) => {
    setPermModalUser(target);
    setPermModuleFilter('all');
    setPermSearch('');
    setPermLoading(true);
    try {
      const [overrides, allAssignments] = await Promise.all([
        generalAdminService.fetchUserPermissionOverrides(isDemoMode, target),
        generalAdminService.fetchUserOrgAssignments(isDemoMode, true).catch(() => [] as UserOrgAssignment[]),
      ]);
      setPermRows(overrides);
      setUserAssignments(allAssignments.filter((a) => a.profileId === target.id));
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تحميل الصلاحيات والتعيينات',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setPermLoading(false);
    }
  };

  const handleOverrideChange = async (
    permissionCode: string,
    mode: 'grant' | 'deny' | 'reset',
  ) => {
    if (!permModalUser) return;
    setSavingPermCode(permissionCode);
    try {
      await generalAdminService.saveUserPermissionOverride(
        isDemoMode,
        permModalUser.id,
        permissionCode,
        mode,
      );
      const updated = await generalAdminService.fetchUserPermissionOverrides(
        isDemoMode,
        permModalUser,
      );
      setPermRows(updated);
      const isSelf = permModalUser.id === currentUser?.id;
      if (isSelf) {
        await refreshPermissions();
      }
      pushToast({
        type: 'success',
        title: isSelf
          ? 'تم تحديث الصلاحية وتفعيلها في جلستك الحالية فوراً'
          : 'تم تحديث الصلاحية الاستثنائية للمستخدم',
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تحديث الصلاحية',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingPermCode(null);
    }
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!formFullName.trim() || !formEmail.trim() || formPassword.length < 8) {
      pushToast({
        type: 'warning',
        title: 'بيانات غير مكتملة',
        description: 'يرجى إدخال الاسم والبريد الإلكتروني وكلمة مرور لا تقل عن 8 أحرف.',
      });
      return;
    }

    setSaving(true);
    try {
      await erpDataService.createUser(isDemoMode, {
        fullName: formFullName,
        email: formEmail,
        password: formPassword,
        phone: formPhone,
        jobTitle: formJobTitle,
        roleCode: formRoleCode,
        departmentCode: formDeptCode,
      });
      pushToast({
        type: 'success',
        title: 'تم إنشاء حساب الموظف بنجاح',
        description: isDemoMode
          ? 'تمت الإضافة في جلسة المعاينة التجريبية.'
          : 'تم تسجيل الحساب وربطه بصلاحيات الدور في قاعدة البيانات.',
      });
      setCreateOpen(false);
      await loadUsers();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'فشل إنشاء المستخدم',
        description: err instanceof Error ? err.message : 'حدث خطأ أثناء الحفظ.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;

    setSaving(true);
    try {
      await erpDataService.updateUser(isDemoMode, editingUser.id, {
        fullName: formFullName,
        phone: formPhone,
        jobTitle: formJobTitle,
        roleCode: formRoleCode,
        departmentCode: formDeptCode,
        isActive: formIsActive,
      });
      pushToast({
        type: 'success',
        title: 'تم تحديث بيانات المستخدم',
      });
      if (editingUser.id === currentUser?.id) {
        await refreshPermissions();
      }
      setEditingUser(null);
      await loadUsers();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تحديث المستخدم',
        description: err instanceof Error ? err.message : 'حدث خطأ غير متوقع.',
      });
    } finally {
      setSaving(false);
    }
  };

  const filteredUsers = roleFilter === 'all' ? users : users.filter((u) => u.roleCode === roleFilter);

  const columns: DataTableColumn<UserProfile>[] = [
    {
      key: 'fullName',
      header: 'الموظف',
      sortable: true,
      sortValue: (row) => row.fullName,
      render: (row) => (
        <div>
          <p className="font-semibold text-slate-900 dark:text-slate-100">{row.fullName}</p>
          <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{row.email}</p>
        </div>
      ),
    },
    {
      key: 'roleCode',
      header: 'الدور والصلاحية',
      sortable: true,
      sortValue: (row) => row.roleCode,
      render: (row) => (
        <div>
          <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
            {ROLE_LABELS[row.roleCode]}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{row.jobTitle || '—'}</p>
        </div>
      ),
    },
    {
      key: 'departmentCode',
      header: 'القسم والتعيين التنظيمي',
      render: (row) => {
        const userAssigns = assignmentsByUserId.get(row.id) || [];
        const primary = userAssigns.find((a) => a.isPrimary) || userAssigns[0] || null;
        const extrasCount = primary ? userAssigns.filter((a) => a.id !== primary.id).length : 0;
        return (
          <div className="space-y-0.5">
            <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
              {row.departmentCode ? DEPARTMENTS_CATALOG[row.departmentCode]?.nameAr : 'غير محدد'}
            </p>
            {primary ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {primary.orgUnitNameAr || 'على مستوى القسم'} ·{' '}
                {ORG_ASSIGNMENT_ROLE_LABELS[primary.assignmentRole]}
                {extrasCount > 0 ? ` (+${extrasCount} تكليف إضافي)` : ''}
              </p>
            ) : (
              <p className="text-[11px] text-slate-400">دون وحدة فرعية مسجلة</p>
            )}
          </div>
        );
      },
    },
    {
      key: 'isActive',
      header: 'الحالة',
      render: (row) => (
        <StatusLabel tone={row.isActive ? 'success' : 'error'} label={row.isActive ? 'نشط' : 'موقوف'} />
      ),
    },
    {
      key: 'actions',
      header: 'إجراء',
      align: 'end',
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          {canManagePerms ? (
            <button
              type="button"
              onClick={() => void openPermModal(row)}
              className="inline-flex items-center gap-1 rounded-lg border border-teal-200 px-2.5 py-1.5 text-xs font-medium text-teal-800 transition-colors hover:bg-teal-50 dark:border-teal-800 dark:text-teal-300 dark:hover:bg-teal-950/50"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>الصلاحيات والتعيين</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => openEditModal(row)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>تعديل</span>
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">إدارة المستخدمين والصلاحيات</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            التسجيل العام معطّل. يتم إنشاء الحسابات وتعديل الأدوار من قِبل المدير العام فقط مع التحقق على الخادم وقاعدة البيانات.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
        >
          <Plus className="h-4 w-4" />
          <span>إضافة مستخدم جديد</span>
        </button>
      </div>

      <DataTable
        rows={filteredUsers}
        columns={columns}
        rowKey={(row) => row.id}
        isLoading={loading}
        searchPlaceholder="ابحث بالاسم أو البريد أو المسمى الوظيفي..."
        searchFilter={(row, q) =>
          row.fullName.toLowerCase().includes(q) ||
          row.email.toLowerCase().includes(q) ||
          (row.jobTitle || '').toLowerCase().includes(q)
        }
        filterValue={roleFilter}
        onFilterChange={setRoleFilter}
        filterOptions={[
          {value: 'all', label: 'جميع الأدوار'},
          {value: 'admin', label: 'المدير العام'},
          {value: 'accountant', label: 'مسؤول الحسابات'},
          {value: 'warehouse_manager', label: 'مسؤول المخازن'},
        ]}
        emptyTitle="لا يوجد مستخدمون مطابقون"
        emptyDescription="أضف أول موظف في النظام عبر زر إضافة مستخدم جديد."
      />

      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center gap-2">
          <Shield className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              مصفوفة الأدوار والصلاحيات الأساسية
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              تُفرض هذه الصلاحيات عبر ضوابط الحماية في قاعدة البيانات مع منع تعديل الصلاحيات الذاتية.
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {(['admin', 'accountant', 'warehouse_manager'] as RoleCode[]).map((roleCode) => {
            const roleDef = ROLES_CATALOG[roleCode];
            return (
              <div
                key={roleCode}
                className="rounded-lg border border-slate-200 p-4 dark:border-slate-800"
              >
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{roleDef.nameAr}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {roleDef.descriptionAr}
                </p>
                <p className="mt-3 tabular-nums text-xs font-semibold text-teal-700 dark:text-teal-400">
                  عدد الصلاحيات المرتبطة: {roleDef.permissions.length}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="إنشاء حساب موظف جديد"
        description="يتم إنشاء حساب المصادقة وتعيين الدور من جهة الخادم حصراً."
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الاسم الكامل *
              </label>
              <input
                type="text"
                required
                value={formFullName}
                onChange={(e) => setFormFullName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                البريد الإلكتروني *
              </label>
              <input
                type="email"
                dir="ltr"
                required
                value={formEmail}
                onChange={(e) => setFormEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-sm focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                كلمة المرور المبدئية (8 أحرف فأكثر) *
              </label>
              <input
                type="password"
                dir="ltr"
                required
                minLength={8}
                value={formPassword}
                onChange={(e) => setFormPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-sm focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                المسمى الوظيفي
              </label>
              <input
                type="text"
                value={formJobTitle}
                onChange={(e) => setFormJobTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الدور الوظيفي *
              </label>
              <select
                value={formRoleCode}
                onChange={(e) => setFormRoleCode(e.target.value as RoleCode)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="admin">المدير العام</option>
                <option value="accountant">مسؤول الحسابات</option>
                <option value="warehouse_manager">مسؤول المخازن</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                القسم
              </label>
              <select
                value={formDeptCode}
                onChange={(e) => setFormDeptCode(e.target.value as DepartmentCode | '')}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">بدون قسم محدد</option>
                {Object.values(DEPARTMENTS_CATALOG).map((dept) => (
                  <option key={dept.code} value={dept.code}>
                    {dept.nameAr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
            >
              {saving ? 'جارٍ الإنشاء...' : 'حفظ وإنشاء الحساب'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title="تعديل بيانات وصلاحيات المستخدم"
        description={editingUser?.email}
      >
        <form onSubmit={handleEditSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الاسم الكامل *
              </label>
              <input
                type="text"
                required
                value={formFullName}
                onChange={(e) => setFormFullName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                رقم الجوال
              </label>
              <input
                type="text"
                dir="ltr"
                value={formPhone}
                onChange={(e) => setFormPhone(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-sm focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                المسمى الوظيفي
              </label>
              <input
                type="text"
                value={formJobTitle}
                onChange={(e) => setFormJobTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الدور الوظيفي
              </label>
              <select
                value={formRoleCode}
                disabled={editingUser?.id === currentUser?.id}
                onChange={(e) => setFormRoleCode(e.target.value as RoleCode)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="admin">المدير العام</option>
                <option value="accountant">مسؤول الحسابات</option>
                <option value="warehouse_manager">مسؤول المخازن</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                القسم
              </label>
              <select
                value={formDeptCode}
                onChange={(e) => setFormDeptCode(e.target.value as DepartmentCode | '')}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">بدون قسم محدد</option>
                {Object.values(DEPARTMENTS_CATALOG).map((dept) => (
                  <option key={dept.code} value={dept.code}>
                    {dept.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={formIsActive}
                  disabled={editingUser?.id === currentUser?.id}
                  onChange={(e) => setFormIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>الحساب نشط ومسموح له بالدخول</span>
              </label>
            </div>
          </div>

          {editingUser ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  التعيينات التنظيمية النشطة ({(assignmentsByUserId.get(editingUser.id) || []).length})
                </span>
                {onNavigate && canAccessPage('admin_org_structure') ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingUser(null);
                      onNavigate('admin_org_structure');
                    }}
                    className="font-semibold text-teal-700 hover:underline dark:text-teal-400"
                  >
                    إدارة التعيينات والوحدات
                  </button>
                ) : null}
              </div>
              {(assignmentsByUserId.get(editingUser.id) || []).length > 0 ? (
                <ul className="mt-1.5 space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                  {(assignmentsByUserId.get(editingUser.id) || []).map((a) => (
                    <li key={a.id}>
                      {a.departmentNameAr}
                      {a.orgUnitNameAr ? ` · ${a.orgUnitNameAr}` : ''} ({ORG_ASSIGNMENT_ROLE_LABELS[a.assignmentRole]}
                      {a.isPrimary ? ' — أساسي' : ''})
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-[11px] text-slate-500">
                  لا توجد تعيينات فرعية نشطة لهذا الموظف.
                </p>
              )}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setEditingUser(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
            >
              {saving ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(permModalUser)}
        onClose={() => setPermModalUser(null)}
        title={permModalUser ? `الصلاحيات والتعيين التنظيمي — ${permModalUser.fullName}` : ''}
        description={
          permModalUser
            ? `الدور الأساسي: ${ROLE_LABELS[permModalUser.roleCode]} · القسم الأساسي: ${
                permModalUser.departmentCode
                  ? DEPARTMENTS_CATALOG[permModalUser.departmentCode]?.nameAr
                  : 'غير محدد'
              }`
            : undefined
        }
        maxWidthClass="max-w-3xl"
      >
        {permModalUser ? (
          <div className="space-y-5">
            <section className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  سجل التعيينات التنظيمية في الأقسام والوحدات ({userAssignments.length})
                </h3>
                {onNavigate && canAccessPage('admin_org_structure') ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPermModalUser(null);
                      onNavigate('admin_org_structure');
                    }}
                    className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
                  >
                    تعديل التعيينات في الهيكل التنظيمي
                  </button>
                ) : null}
              </div>
              {userAssignments.length === 0 ? (
                <p className="rounded-lg border border-slate-200 p-3 text-xs text-slate-500 dark:border-slate-800">
                  لا توجد تعيينات فرعية مسجلة؛ يعتمد النظام على القسم الأساسي المسجل في الملف الوظيفي.
                </p>
              ) : (
                <div className="max-h-36 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
                  {userAssignments.map((a) => (
                    <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <div>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {a.departmentNameAr}
                          {a.orgUnitNameAr ? ` · ${a.orgUnitNameAr}` : ''}
                        </span>
                        <span className="mr-2 text-slate-500">
                          ({ORG_ASSIGNMENT_ROLE_LABELS[a.assignmentRole]}
                          {a.titleAr ? ` — ${a.titleAr}` : ''})
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {a.isPrimary ? <StatusLabel tone="warning" label="أساسي" /> : null}
                        <StatusLabel
                          tone={a.isActive ? 'success' : 'neutral'}
                          label={a.isActive ? 'نشط' : 'منتهي'}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    الاستثناءات الفردية للصلاحيات
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    يمكن منح أو حجب صلاحية محددة بشكل استثنائي مع أولوية على صلاحيات الدور الافتراضية.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={permSearch}
                    onChange={(e) => setPermSearch(e.target.value)}
                    placeholder="بحث باسم الصلاحية..."
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <select
                    value={permModuleFilter}
                    onChange={(e) => setPermModuleFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="all">جميع الوحدات</option>
                    {Array.from(new Set(permRows.map((p) => p.module)))
                      .sort()
                      .map((mod) => (
                        <option key={mod} value={mod}>
                          {PERM_MODULE_LABELS[mod] || mod}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {permLoading ? (
                <div className="space-y-2">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
                  ))}
                </div>
              ) : (
                <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {permRows
                    .filter((p) => {
                      if (permModuleFilter !== 'all' && p.module !== permModuleFilter) return false;
                      if (permSearch.trim()) {
                        const q = permSearch.trim().toLowerCase();
                        return (
                          p.permissionCode.toLowerCase().includes(q) ||
                          p.nameAr.toLowerCase().includes(q)
                        );
                      }
                      return true;
                    })
                    .map((p) => (
                      <div
                        key={p.permissionCode}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {p.nameAr}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {PERM_MODULE_LABELS[p.module] || p.module} · افتراضي للدور:{' '}
                            {p.roleDefault ? 'نعم' : 'لا'} · الفعلي:{' '}
                            <span
                              className={
                                p.effective
                                  ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                  : 'font-semibold text-slate-500'
                              }
                            >
                              {p.effective ? 'مسموح' : 'محجوب'}
                            </span>
                          </p>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={savingPermCode === p.permissionCode}
                            onClick={() => void handleOverrideChange(p.permissionCode, 'reset')}
                            className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                              p.overrideState === 'default'
                                ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                                : 'border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                            }`}
                          >
                            الافتراضي للدور
                          </button>
                          <button
                            type="button"
                            disabled={savingPermCode === p.permissionCode}
                            onClick={() => void handleOverrideChange(p.permissionCode, 'grant')}
                            className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                              p.overrideState === 'grant'
                                ? 'bg-emerald-700 text-white'
                                : 'border border-slate-200 text-emerald-700 dark:border-slate-700 dark:text-emerald-400'
                            }`}
                          >
                            منح
                          </button>
                          <button
                            type="button"
                            disabled={savingPermCode === p.permissionCode}
                            onClick={() => void handleOverrideChange(p.permissionCode, 'deny')}
                            className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                              p.overrideState === 'deny'
                                ? 'bg-red-600 text-white'
                                : 'border border-slate-200 text-red-700 dark:border-slate-700 dark:text-red-400'
                            }`}
                          >
                            منع
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </section>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
