import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckSquare,
  Clock,
  FileBarChart2,
  MailCheck,
  ScrollText,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {DEPARTMENTS_CATALOG} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {generalAdminService} from '@/src/services/generalAdminService';
import type {
  AdminExecutiveOverview,
  DepartmentCode,
  PageKey,
  UnifiedPendingApproval,
} from '@/src/types/erp';

interface AdminExecutiveDashboardPageProps {
  onNavigate: (page: PageKey, docRef?: {docId?: string}) => void;
}

const ACTIVE_DEPARTMENTS: DepartmentCode[] = [
  'general_admin',
  'warehouses',
  'missions',
  'catering',
  'vegetables',
  'fuel',
  'accounting',
];

export function AdminExecutiveDashboardPage({onNavigate}: AdminExecutiveDashboardPageProps) {
  const {isDemoMode, canAccessPage} = useAuth();

  const [overview, setOverview] = useState<AdminExecutiveOverview | null>(null);
  const [queue, setQueue] = useState<UnifiedPendingApproval[]>([]);
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, items] = await Promise.all([
        generalAdminService.fetchExecutiveOverview(isDemoMode),
        generalAdminService.fetchUnifiedPendingApprovals(
          isDemoMode,
          deptFilter === 'all' ? null : (deptFilter as DepartmentCode),
          onlyOverdue,
        ),
      ]);
      setOverview(ov);
      setQueue(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل لوحة القيادة الإدارية.');
    } finally {
      setLoading(false);
    }
  }, [deptFilter, isDemoMode, onlyOverdue]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const columns: DataTableColumn<UnifiedPendingApproval>[] = [
    {
      key: 'docNumber',
      header: 'رقم المستند',
      sortable: true,
      sortValue: (row) => row.docNumber,
      render: (row) => (
        <div>
          <p className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">
            {row.docNumber}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{row.docTypeAr}</p>
        </div>
      ),
    },
    {
      key: 'departmentCode',
      header: 'القسم',
      sortable: true,
      sortValue: (row) => row.departmentNameAr,
      render: (row) => (
        <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
          {row.departmentNameAr}
        </span>
      ),
    },
    {
      key: 'title',
      header: 'الموضوع / البيان',
      render: (row) => (
        <div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{row.title}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">بواسطة: {row.createdByName}</p>
        </div>
      ),
    },
    {
      key: 'hoursPending',
      header: 'زمن الانتظار',
      sortable: true,
      sortValue: (row) => row.hoursPending,
      render: (row) => (
        <div className="space-y-1">
          <StatusLabel
            tone={row.isOverdue ? 'error' : 'warning'}
            label={
              row.isOverdue
                ? `متأخر (${row.hoursPending} س / حد ${row.slaHours} س)`
                : `${row.hoursPending} س (${row.status === 'approved' ? 'بانتظار الترحيل' : 'بانتظار الاعتماد'})`
            }
          />
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'الانتقال',
      align: 'end',
      render: (row) =>
        canAccessPage(row.targetPageKey) ? (
          <button
            type="button"
            onClick={() => onNavigate(row.targetPageKey, {docId: row.docId})}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-teal-950/50"
          >
            <span>فتح المستند</span>
            <ArrowLeft className="h-3 w-3" />
          </button>
        ) : (
          <span className="text-[11px] text-slate-400">للقراءة فقط</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            لوحة القيادة التنفيذية — الإدارة العامة
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            متابعة موحدة للاعتمادات المعلقة ومؤشرات التأخر، القرارات والتعاميم، المراسلات، والمهام الإدارية عبر الأقسام النشطة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canAccessPage('admin_org_structure') ? (
            <button
              type="button"
              onClick={() => onNavigate('admin_org_structure')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Building2 className="h-3.5 w-3.5" />
              <span>الهيكل والإنابات</span>
            </button>
          ) : null}
          {canAccessPage('admin_directives') ? (
            <button
              type="button"
              onClick={() => onNavigate('admin_directives')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <ScrollText className="h-3.5 w-3.5" />
              <span>القرارات والتعاميم</span>
            </button>
          ) : null}
          {canAccessPage('admin_reports') ? (
            <button
              type="button"
              onClick={() => onNavigate('admin_reports')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <FileBarChart2 className="h-3.5 w-3.5" />
              <span>تقارير الأداء</span>
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>الاعتمادات المعلقة الموحدة</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {overview?.pendingApprovalsCount ?? 0}
          </p>
          <p className="mt-1 tabular-nums text-xs text-slate-500 dark:text-slate-400">
            متأخرة عن المهلة: {overview?.overdueApprovalsCount ?? 0} مستند
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>القرارات والتعاميم السارية</span>
            <ScrollText className="h-4 w-4 text-teal-600" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {overview?.publishedDirectivesCount ?? 0}
          </p>
          <p className="mt-1 tabular-nums text-xs text-slate-500 dark:text-slate-400">
            إنابات نشطة حالياً: {overview?.activeDelegationsCount ?? 0}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>المراسلات والمعاملات المفتوحة</span>
            <MailCheck className="h-4 w-4 text-teal-600" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {overview?.openCorrespondenceCount ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            قيد المراجعة أو بانتظار الإغلاق
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>المهام المفتوحة والطاقم</span>
            <CheckSquare
              className={`h-4 w-4 ${(overview?.overdueTasksCount ?? 0) > 0 ? 'text-red-600' : 'text-emerald-600'}`}
            />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {overview?.openTasksCount ?? 0}
          </p>
          <p className="mt-1 tabular-nums text-xs text-slate-500 dark:text-slate-400">
            متأخرة: {overview?.overdueTasksCount ?? 0} · موظفون: {overview?.activeUsersCount ?? 0} · وحدات:{' '}
            {overview?.activeOrgUnitsCount ?? 0}
          </p>
        </div>
      </div>

      <section className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              طابور الاعتمادات والترحيل الموحد
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              يجمع المستندات المعلقة عبر المخازن، المهمات، التموين، الخضار، المحروقات، والقرارات الإدارية دون تكرار.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              aria-label="تصفية حسب القسم"
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="all">جميع الأقسام</option>
              {ACTIVE_DEPARTMENTS.map((code) => (
                <option key={code} value={code}>
                  {DEPARTMENTS_CATALOG[code]?.nameAr}
                </option>
              ))}
            </select>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={onlyOverdue}
                onChange={(e) => setOnlyOverdue(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>المتأخر عن المهلة فقط</span>
            </label>
          </div>
        </div>

        <DataTable
          rows={queue}
          columns={columns}
          rowKey={(row) => `${row.docType}-${row.docId}`}
          isLoading={loading}
          searchPlaceholder="ابحث برقم المستند أو الموضوع أو المنشئ..."
          searchFilter={(row, q) =>
            row.docNumber.toLowerCase().includes(q) ||
            row.title.toLowerCase().includes(q) ||
            row.createdByName.toLowerCase().includes(q) ||
            row.docTypeAr.toLowerCase().includes(q)
          }
          emptyTitle="لا توجد مستندات بانتظار الاعتماد"
          emptyDescription="جميع المستندات في النطاق المحدد معتمدة ومرحّلة ولا يوجد تأخير."
        />
      </section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {canAccessPage('admin_correspondence') ? (
          <button
            type="button"
            onClick={() => onNavigate('admin_correspondence')}
            className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-right transition-colors hover:border-teal-300 hover:bg-teal-50/40 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-teal-800"
          >
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">المراسلات والمعاملات</p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                قيد المعاملات والإحالات والردود الرسمية وسجل المتابعة.
              </p>
            </div>
            <MailCheck className="h-5 w-5 text-teal-700 dark:text-teal-400" />
          </button>
        ) : null}

        {canAccessPage('admin_tasks') ? (
          <button
            type="button"
            onClick={() => onNavigate('admin_tasks')}
            className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-right transition-colors hover:border-teal-300 hover:bg-teal-50/40 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-teal-800"
          >
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">المهام والتكليفات</p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                إسناد المهام ومتابعة نسب الإنجاز وتاريخ الاستحقاق.
              </p>
            </div>
            <CheckSquare className="h-5 w-5 text-teal-700 dark:text-teal-400" />
          </button>
        ) : null}

        {canAccessPage('users') ? (
          <button
            type="button"
            onClick={() => onNavigate('users')}
            className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-right transition-colors hover:border-teal-300 hover:bg-teal-50/40 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-teal-800"
          >
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                المستخدمون والصلاحيات الفردية
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                إدارة الحسابات والاستثناءات الفردية فوق الدور الوظيفي.
              </p>
            </div>
            <div className="flex items-center gap-1 text-teal-700 dark:text-teal-400">
              <Users className="h-4 w-4" />
              <ShieldCheck className="h-4 w-4" />
            </div>
          </button>
        ) : null}
      </div>
    </div>
  );
}
