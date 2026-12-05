import {ArrowLeftRight, CheckSquare, Layers, Mail} from 'lucide-react';
import {useEffect, useState} from 'react';
import {PageIcon} from '@/src/components/layout/ErpIcons';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {DEPARTMENTS_CATALOG} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {erpDataService} from '@/src/services/erpDataService';
import type {ApprovalRequestItem, DepartmentCode, PageKey} from '@/src/types/erp';

interface DepartmentWorkspacePageProps {
  departmentCode: DepartmentCode;
  onNavigate: (page: PageKey) => void;
}

export function DepartmentWorkspacePage({
  departmentCode,
  onNavigate,
}: DepartmentWorkspacePageProps) {
  const {isDemoMode, canAccessPage} = useAuth();
  const department = DEPARTMENTS_CATALOG[departmentCode];

  const [requests, setRequests] = useState<ApprovalRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    erpDataService
      .fetchApprovals(isDemoMode)
      .then((all) => {
        if (!active) return;
        setRequests(all.filter((item) => item.departmentCode === departmentCode));
      })
      .catch((err) => {
        if (active) {
          setRequests([]);
          setError(err instanceof Error ? err.message : 'تعذر تحميل طلبات القسم.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [departmentCode, isDemoMode]);

  const filteredRequests =
    statusFilter === 'all' ? requests : requests.filter((r) => r.status === statusFilter);

  const columns: DataTableColumn<ApprovalRequestItem>[] = [
    {
      key: 'requestNumber',
      header: 'رقم الطلب',
      sortable: true,
      sortValue: (row) => row.requestNumber,
      render: (row) => <span className="font-mono text-xs">{row.requestNumber}</span>,
    },
    {
      key: 'title',
      header: 'موضوع الطلب',
      sortable: true,
      sortValue: (row) => row.title,
      render: (row) => <span className="font-medium text-slate-900 dark:text-slate-100">{row.title}</span>,
    },
    {
      key: 'requestType',
      header: 'النوع',
      render: (row) => <span className="text-xs text-slate-600 dark:text-slate-400">{row.requestType}</span>,
    },
    {
      key: 'amount',
      header: 'القيمة التقديرية',
      sortable: true,
      sortValue: (row) => row.amount ?? 0,
      render: (row) => (
        <span className="tabular-nums text-xs">
          {row.amount !== null ? `${row.amount.toLocaleString('en-US')} ر.س` : '—'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (row) => (
        <StatusLabel
          tone={row.status === 'approved' ? 'success' : row.status === 'rejected' ? 'error' : 'warning'}
          label={row.status === 'approved' ? 'معتمد' : row.status === 'rejected' ? 'مرفوض' : 'معلق'}
        />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-teal-400">
            <PageIcon pageKey={department.pageKey} className="h-6 w-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>ملف القسم التشغيلي</span>
            </div>
            <h1 className="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100">
              قسم {department.nameAr}
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
              {department.descriptionAr}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('messages')}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Mail className="h-3.5 w-3.5" />
            <span>مراسلة القسم</span>
          </button>
          {canAccessPage('reports') ? (
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <span>التقارير المرتبطة</span>
            </button>
          ) : null}
        </div>
      </div>

      {departmentCode === 'general_admin' ? (
        <section
          aria-label="وحدات الإدارة العامة"
          className="rounded-xl border border-teal-200/80 bg-teal-50/50 p-4 dark:border-teal-900/50 dark:bg-teal-950/20"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                وحدات الإدارة العامة والحوكمة التنفيذية
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                وصول مباشر إلى مركز القيادة الموحد، الهيكل التنظيمي والإنابات، القرارات والتعاميم، المراسلات، المهام، تقارير الأداء، والمستخدمين.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                {key: 'admin_dashboard', label: 'مركز القيادة والاعتمادات'},
                {key: 'admin_org_structure', label: 'الهيكل والتعيينات والإنابات'},
                {key: 'admin_directives', label: 'القرارات والتعاميم'},
                {key: 'admin_correspondence', label: 'المراسلات والمعاملات'},
                {key: 'admin_tasks', label: 'المهام والتكليفات'},
                {key: 'admin_reports', label: 'تقارير الأداء والامتثال'},
                {key: 'users', label: 'المستخدمون والصلاحيات'},
                {key: 'audit_logs', label: 'سجل التدقيق'},
              ] as {key: PageKey; label: string}[]
            )
              .filter((action) => canAccessPage(action.key))
              .map((action) => (
                <button
                  key={action.key}
                  type="button"
                  onClick={() => onNavigate(action.key)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-teal-700 dark:hover:bg-teal-950/60 dark:hover:text-teal-300"
                >
                  <PageIcon pageKey={action.key} className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                  <span>{action.label}</span>
                </button>
              ))}
          </div>
        </section>
      ) : null}

      {departmentCode === 'warehouses' ? (
        <section
          aria-label="وحدات المخازن والعمليات المخزنية"
          className="rounded-xl border border-teal-200/80 bg-teal-50/50 p-4 dark:border-teal-900/50 dark:bg-teal-950/20"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                وحدات إدارة المخازن والعمليات المخزنية
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                وصول مباشر إلى أرصدة المستودعات، دليل الأصناف، الاستلام، الصرف، التحويل، الجرد، ودفتر الحركات.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                {key: 'inventory_balances', label: 'أرصدة المخازن والتنبيهات'},
                {key: 'inventory_catalog', label: 'المستودعات والأصناف'},
                {key: 'stock_receipts', label: 'سندات الاستلام المخزني'},
                {key: 'stock_issues', label: 'سندات الصرف المخزني'},
                {key: 'stock_transfers', label: 'التحويل بين المستودعات'},
                {key: 'stock_counts', label: 'الجرد وتسوية الفروقات'},
                {key: 'stock_movements', label: 'دفتر الحركات المخزنية'},
              ] as {key: PageKey; label: string}[]
            )
              .filter((action) => canAccessPage(action.key))
              .map((action) => (
                <button
                  key={action.key}
                  type="button"
                  onClick={() => onNavigate(action.key)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-teal-700 dark:hover:bg-teal-950/60 dark:hover:text-teal-300"
                >
                  <PageIcon pageKey={action.key} className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                  <span>{action.label}</span>
                </button>
              ))}
          </div>
        </section>
      ) : null}

      {departmentCode === 'missions' ? (
        <section
          aria-label="وحدات المهمات والتجهيزات"
          className="rounded-xl border border-teal-200/80 bg-teal-50/50 p-4 dark:border-teal-900/50 dark:bg-teal-950/20"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                وحدات المهمات والتجهيزات العسكرية وعهد المتدربين
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                وصول مباشر إلى الدورات والدفعات، بطاقات العهد، الخطط، التسليم الشخصي، الاستبدال، الاسترجاع، التالف والمفقود، والتقارير.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                {key: 'missions_dashboard', label: 'لوحة المهمات والعهد'},
                {key: 'missions_courses', label: 'الدورات والدفعات'},
                {key: 'missions_trainees', label: 'المتدربون والعهد الشخصية'},
                {key: 'missions_catalog', label: 'دليل المهمات والخطط'},
                {key: 'missions_deliveries', label: 'التسليم الشخصي'},
                {key: 'missions_exchanges', label: 'استبدال المهمات'},
                {key: 'missions_returns', label: 'الاسترجاع وإخلاء العهدة'},
                {key: 'missions_damage_loss', label: 'التالف والمفقود'},
                {key: 'missions_reports', label: 'تقارير المهمات والعهد'},
              ] as {key: PageKey; label: string}[]
            )
              .filter((action) => canAccessPage(action.key))
              .map((action) => (
                <button
                  key={action.key}
                  type="button"
                  onClick={() => onNavigate(action.key)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-teal-700 dark:hover:bg-teal-950/60 dark:hover:text-teal-300"
                >
                  <PageIcon pageKey={action.key} className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                  <span>{action.label}</span>
                </button>
              ))}
          </div>
        </section>
      ) : null}

      {departmentCode === 'catering' ? (
        <section
          aria-label="وحدات التموين الغذائي"
          className="rounded-xl border border-teal-200/80 bg-teal-50/50 p-4 dark:border-teal-900/50 dark:bg-teal-950/20"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                وحدات إدارة التموين الغذائي والإعاشة
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                وصول مباشر إلى الأصناف الغذائية وتحويل الوحدات، المقررات وحاسبة الاحتياجات، طلبات التموين، الاستهلاك الفعلي للمطبخ، والتقارير.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                {key: 'catering_dashboard', label: 'لوحة التموين الغذائي'},
                {key: 'catering_catalog_plans', label: 'الأصناف والمقررات والاحتياجات'},
                {key: 'catering_requests', label: 'طلبات التموين والتجهيز'},
                {key: 'catering_consumption', label: 'الاستهلاك الفعلي للمطبخ'},
                {key: 'catering_reports', label: 'تقارير التموين الغذائي'},
              ] as {key: PageKey; label: string}[]
            )
              .filter((action) => canAccessPage(action.key))
              .map((action) => (
                <button
                  key={action.key}
                  type="button"
                  onClick={() => onNavigate(action.key)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-teal-700 dark:hover:bg-teal-950/60 dark:hover:text-teal-300"
                >
                  <PageIcon pageKey={action.key} className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                  <span>{action.label}</span>
                </button>
              ))}
          </div>
        </section>
      ) : null}

      {departmentCode === 'vegetables' ? (
        <section
          aria-label="وحدات الخضار والفواكه"
          className="rounded-xl border border-teal-200/80 bg-teal-50/50 p-4 dark:border-teal-900/50 dark:bg-teal-950/20"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                وحدات إدارة الخضار والفواكه الطازجة
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                وصول مباشر إلى الاستلام اليومي والفرز، التوزيع للمطبخ، محاضر التالف والهالك، وتقارير الخضار والفواكه.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                {key: 'vegetables_dashboard', label: 'لوحة الخضار والفواكه'},
                {key: 'vegetables_intakes', label: 'الاستلام اليومي والفرز'},
                {key: 'vegetables_distributions', label: 'توزيع الخضار للمطبخ'},
                {key: 'vegetables_spoilage', label: 'التالف والهالك'},
                {key: 'vegetables_reports', label: 'تقارير الخضار والفواكه'},
              ] as {key: PageKey; label: string}[]
            )
              .filter((action) => canAccessPage(action.key))
              .map((action) => (
                <button
                  key={action.key}
                  type="button"
                  onClick={() => onNavigate(action.key)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-teal-700 dark:hover:bg-teal-950/60 dark:hover:text-teal-300"
                >
                  <PageIcon pageKey={action.key} className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                  <span>{action.label}</span>
                </button>
              ))}
          </div>
        </section>
      ) : null}

      {departmentCode === 'fuel' ? (
        <section
          aria-label="وحدات إدارة المحروقات"
          className="rounded-xl border border-teal-200/80 bg-teal-50/50 p-4 dark:border-teal-900/50 dark:bg-teal-950/20"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                وحدات إدارة المحروقات والخزانات والآليات
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                وصول مباشر إلى لوحة المحروقات، الخزانات والآليات والمولدات، استلام الصهاريج، أوامر الصرف والعدادات، قياسات الأعماق، والتقارير.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                {key: 'fuel_dashboard', label: 'لوحة المحروقات'},
                {key: 'fuel_tanks_consumers', label: 'الخزانات والآليات والمولدات'},
                {key: 'fuel_tanker_receipts', label: 'استلام الصهاريج'},
                {key: 'fuel_dispensing', label: 'صرف المحروقات'},
                {key: 'fuel_dip_logs', label: 'قياسات الأعماق والتسوية'},
                {key: 'fuel_reports', label: 'تقارير المحروقات'},
              ] as {key: PageKey; label: string}[]
            )
              .filter((action) => canAccessPage(action.key))
              .map((action) => (
                <button
                  key={action.key}
                  type="button"
                  onClick={() => onNavigate(action.key)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-teal-700 dark:hover:bg-teal-950/60 dark:hover:text-teal-300"
                >
                  <PageIcon pageKey={action.key} className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                  <span>{action.label}</span>
                </button>
              ))}
          </div>
        </section>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2 text-xs font-semibold text-teal-700 dark:text-teal-400">
            <Layers className="h-4 w-4" />
            <span>النطاق التشغيلي الأساسي</span>
          </div>
          <p className="mt-2.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            {department.phase1Scope}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <ArrowLeftRight className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <span>التكامل المالي الموحد</span>
          </div>
          <p className="mt-2.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            {department.linkedAccountingFlow}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <CheckSquare className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <span>المهام والخدمات المرتبطة</span>
          </div>
          <ul className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {department.phase2PlannedFeatures.map((feat) => (
              <li key={feat}>• {feat}</li>
            ))}
          </ul>
        </div>
      </div>

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            سجل طلبات واعتمادات قسم {department.nameAr}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isDemoMode
              ? 'بيانات توضيحية تجريبية للمعاينة فقط — ستظهر هنا العمليات التشغيلية الفعلية عند تفعيل الربط الكامل.'
              : 'مرتبطة بسجل طلبات الاعتماد الموحد في قاعدة البيانات.'}
          </p>
        </div>

        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </div>
        ) : null}

        <DataTable
          rows={filteredRequests}
          columns={columns}
          rowKey={(row) => row.id}
          isLoading={loading}
          searchPlaceholder="ابحث برقم الطلب أو البيان..."
          searchFilter={(row, q) =>
            row.requestNumber.toLowerCase().includes(q) ||
            row.title.toLowerCase().includes(q) ||
            row.requestType.toLowerCase().includes(q)
          }
          filterValue={statusFilter}
          onFilterChange={setStatusFilter}
          filterOptions={[
            {value: 'all', label: 'الكل'},
            {value: 'pending', label: 'معلق'},
            {value: 'approved', label: 'معتمد'},
            {value: 'rejected', label: 'مرفوض'},
          ]}
          emptyTitle={`لا توجد طلبات مسجلة حالياً في قسم ${department.nameAr}`}
          emptyDescription="تظهر هنا طلبات الاعتماد والسندات المرتبطة بهذا القسم فور تسجيلها."
        />
      </section>
    </div>
  );
}
