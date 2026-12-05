import {Download, Lock, RefreshCw} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {DEPARTMENTS_CATALOG, ROLE_LABELS} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {downloadCsvFile} from '@/src/pages/admin/adminLabels';
import {erpDataService} from '@/src/services/erpDataService';
import type {AuditLogEntry, DepartmentCode} from '@/src/types/erp';

const AUDIT_ENTITY_LABELS: Record<string, string> = {
  auth: 'جلسة الدخول',
  profiles: 'ملف موظف',
  user_permissions: 'صلاحية فردية',
  approval_requests: 'طلب اعتماد',
  admin_directives: 'قرار أو تعميم',
  admin_correspondence: 'معاملة إدارية',
  admin_tasks: 'مهمة إدارية',
  admin_delegations: 'إنابة صلاحية',
  org_units: 'وحدة تنظيمية',
  user_org_assignments: 'تعيين تنظيمي',
  stock_receipts: 'سند استلام مخزني',
  stock_issues: 'سند صرف مخزني',
  stock_transfers: 'تحويل مخزني',
  stock_counts: 'جرد وتسوية',
  fuel_dispense: 'صرف محروقات',
  fuel_tanker_receipts: 'استلام صهريج',
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
  'auth.login_success': 'تسجيل دخول ناجح',
  'auth.logout': 'تسجيل خروج',
  'user.create': 'إنشاء حساب مستخدم',
  'user.update': 'تحديث بيانات مستخدم',
  'user_permission.override': 'تعديل صلاحية فردية',
  'admin.directive.publish': 'نشر قرار أو تعميم',
  'admin.directive.create': 'إنشاء قرار أو تعميم',
  'admin.correspondence.create': 'قيد معاملة إدارية',
  'admin.task.create': 'إسناد مهمة إدارية',
  'admin.delegation.create': 'إنشاء إنابة مؤقتة',
  'admin.delegation.revoke': 'إلغاء إنابة مؤقتة',
};

function formatAuditActionLabel(action: string): string {
  if (AUDIT_ACTION_LABELS[action]) return AUDIT_ACTION_LABELS[action];
  if (action.startsWith('admin.')) return 'إجراء إدارة عامة';
  if (action.startsWith('stock.')) return 'عملية مخزنية';
  if (action.startsWith('fuel.')) return 'عملية محروقات';
  if (action.startsWith('missions.')) return 'عملية مهمات وعهد';
  if (action.startsWith('catering.')) return 'عملية تموين غذائي';
  if (action.startsWith('vegetables.')) return 'عملية خضار وفواكه';
  if (action.startsWith('accounting.')) return 'عملية محاسبية';
  return action;
}

function formatAuditEntityLabel(entityType: string): string {
  return AUDIT_ENTITY_LABELS[entityType] || entityType;
}

export function AuditLogsPage() {
  const {isDemoMode} = useAuth();
  const {pushToast} = useToast();
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [deptFilter, setDeptFilter] = useState<DepartmentCode | ''>('');
  const [actionPrefix, setActionPrefix] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedSearch(searchQuery.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await erpDataService.fetchAuditLogs(isDemoMode, {
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        departmentCode: deptFilter || undefined,
        roleCode: roleFilter === 'all' ? undefined : roleFilter,
        actionPrefix: actionPrefix.trim() || undefined,
        search: appliedSearch || undefined,
        limit: 250,
      });
      setLogs(rows);
    } catch (err) {
      setLogs([]);
      setError(err instanceof Error ? err.message : 'تعذر تحميل سجل العمليات.');
    } finally {
      setLoading(false);
    }
  }, [actionPrefix, appliedSearch, dateFrom, dateTo, deptFilter, isDemoMode, roleFilter]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const filtered = roleFilter === 'all' ? logs : logs.filter((l) => l.actorRole === roleFilter);

  const handleExportCsv = () => {
    downloadCsvFile(
      `nizam-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`,
      ['التاريخ والوقت', 'المنفذ', 'الدور', 'العملية', 'الكيان', 'القسم', 'التفاصيل'],
      filtered.map((row) => [
        new Date(row.createdAt).toISOString(),
        row.actorName,
        row.actorRole,
        row.action,
        row.entityType,
        row.departmentCode ? DEPARTMENTS_CATALOG[row.departmentCode]?.nameAr || row.departmentCode : '',
        JSON.stringify(row.details),
      ]),
    );
    pushToast({type: 'success', title: 'تم تصدير سجل العمليات والتدقيق (CSV)'});
  };

  const columns: DataTableColumn<AuditLogEntry>[] = [
    {
      key: 'createdAt',
      header: 'التاريخ والوقت',
      sortable: true,
      sortValue: (row) => new Date(row.createdAt).getTime(),
      render: (row) => (
        <span className="font-mono text-xs text-slate-600 dark:text-slate-400">
          {new Date(row.createdAt).toLocaleString('ar-SA')}
        </span>
      ),
    },
    {
      key: 'actorName',
      header: 'المنفذ',
      sortable: true,
      sortValue: (row) => row.actorName,
      render: (row) => (
        <div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{row.actorName}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {row.actorRole === 'system' ? 'النظام' : ROLE_LABELS[row.actorRole]}
          </p>
        </div>
      ),
    },
    {
      key: 'action',
      header: 'العملية',
      sortable: true,
      sortValue: (row) => row.action,
      render: (row) => (
        <span className="text-xs font-medium text-teal-700 dark:text-teal-400">
          {formatAuditActionLabel(row.action)}
        </span>
      ),
    },
    {
      key: 'entityType',
      header: 'السجل / القسم',
      render: (row) => (
        <span className="text-xs text-slate-700 dark:text-slate-300">
          {formatAuditEntityLabel(row.entityType)}
          {row.departmentCode ? ` · ${DEPARTMENTS_CATALOG[row.departmentCode]?.nameAr || row.departmentCode}` : ''}
        </span>
      ),
    },
    {
      key: 'details',
      header: 'التفاصيل',
      render: (row) => (
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          {Object.keys(row.details).length > 0 ? 'مرفق تفاصيل العملية' : '—'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">سجل العمليات والتدقيق</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            توثيق زمني لجميع عمليات إنشاء المستخدمين وتعديل الصلاحيات والأنشطة الحساسة في الأقسام كافة.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
            <Lock className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <span>سجل محمي ضد التعديل والحذف</span>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            <span>تصدير CSV</span>
          </button>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = searchQuery.trim();
          if (trimmed !== appliedSearch) {
            setAppliedSearch(trimmed);
          } else {
            void loadLogs();
          }
        }}
        className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">من تاريخ</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">إلى تاريخ</label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">القسم</label>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value as DepartmentCode | '')}
            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">جميع الأقسام</option>
            {Object.values(DEPARTMENTS_CATALOG).map((d) => (
              <option key={d.code} value={d.code}>
                {d.nameAr}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">تصنيف العملية</label>
          <input
            type="text"
            placeholder="مثال: بحث بنوع العملية..."
            value={actionPrefix}
            onChange={(e) => setActionPrefix(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">بحث نصي</label>
          <input
            type="search"
            placeholder="المنفذ أو نوع العملية..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
        <div className="flex items-end gap-2">
          <button
            type="submit"
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>تحديث</span>
          </button>
        </div>
      </form>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          تعذر الوصول إلى سجل العمليات: {error}
        </div>
      ) : null}

      <DataTable
        rows={filtered}
        columns={columns}
        rowKey={(row) => row.id}
        isLoading={loading}
        filterValue={roleFilter}
        onFilterChange={setRoleFilter}
        filterOptions={[
          {value: 'all', label: 'الكل'},
          {value: 'admin', label: 'المدير العام'},
          {value: 'accountant', label: 'مسؤول الحسابات'},
          {value: 'warehouse_manager', label: 'مسؤول المخازن'},
        ]}
        emptyTitle="لا توجد سجلات تدقيق مطابقة"
        emptyDescription="تُسجّل الأحداث الأمنية والتشغيلية تلقائياً عند تنفيذ العمليات عبر النظام."
      />
    </div>
  );
}
