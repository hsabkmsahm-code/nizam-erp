import {BarChart3, Download, RefreshCw} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {generalAdminService} from '@/src/services/generalAdminService';
import type {RptDepartmentPerformanceRow, RptDirectiveComplianceRow} from '@/src/types/erp';
import {
  DIRECTIVE_PRIORITY_META,
  DIRECTIVE_STATUS_META,
  DIRECTIVE_TYPE_LABELS,
  downloadCsvFile,
} from './adminLabels';

export function AdminPerformanceReportsPage() {
  const {isDemoMode} = useAuth();
  const {pushToast} = useToast();

  const [dateFrom, setDateFrom] = useState(
    new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  );
  const [dateTo, setDateTo] = useState(new Date().toISOString().slice(0, 10));
  const [deptRows, setDeptRows] = useState<RptDepartmentPerformanceRow[]>([]);
  const [complianceRows, setComplianceRows] = useState<RptDirectiveComplianceRow[]>([]);
  const [loading, setLoading] = useState(true);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const [perf, comp] = await Promise.all([
        generalAdminService.fetchDepartmentPerformance(isDemoMode, dateFrom, dateTo),
        generalAdminService.fetchDirectiveComplianceReport(isDemoMode),
      ]);
      setDeptRows(perf);
      setComplianceRows(comp);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تحميل تقارير الأداء والامتثال',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, isDemoMode, pushToast]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const exportDeptPerformanceCsv = () => {
    downloadCsvFile(
      `nizam-department-performance-${dateFrom}_to_${dateTo}.csv`,
      [
        'القسم',
        'الموظفون النشطون',
        'مستندات منشأة',
        'مستندات معتمدة',
        'مستندات مرحلة',
        'مستندات مرفوضة',
        'معلقات متجاوزة للمهلة',
        'متوسط زمن الاعتماد (ساعة)',
        'مهام مكتملة',
        'مهام متأخرة',
        'مراسلات مفتوحة',
        'مراسلات مغلقة',
      ],
      deptRows.map((r) => [
        r.departmentNameAr,
        r.activeUsersCount,
        r.createdDocsCount,
        r.approvedDocsCount,
        r.postedDocsCount,
        r.rejectedDocsCount,
        r.overduePendingDocsCount,
        r.avgApprovalHours ?? '',
        r.tasksCompletedCount,
        r.tasksOverdueCount,
        r.correspondenceOpenCount,
        r.correspondenceClosedCount,
      ]),
    );
    pushToast({type: 'success', title: 'تم تصدير تقرير أداء الأقسام (CSV)'});
  };

  const exportComplianceCsv = () => {
    downloadCsvFile(
      `nizam-directive-compliance-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'رقم القرار',
        'العنوان',
        'النوع',
        'الأولوية',
        'الحالة',
        'المستهدفون',
        'قرؤوه',
        'أقروا بالالتزام',
        'نسبة الامتثال %',
      ],
      complianceRows.map((r) => [
        r.directiveNumber,
        r.title,
        DIRECTIVE_TYPE_LABELS[r.directiveType],
        DIRECTIVE_PRIORITY_META[r.priority].label,
        DIRECTIVE_STATUS_META[r.status].label,
        r.targetedUsersCount,
        r.readCount,
        r.acknowledgedCount,
        r.compliancePercent,
      ]),
    );
    pushToast({type: 'success', title: 'تم تصدير تقرير الامتثال للقرارات (CSV)'});
  };

  const deptColumns: DataTableColumn<RptDepartmentPerformanceRow>[] = [
    {
      key: 'departmentNameAr',
      header: 'القسم',
      sortable: true,
      sortValue: (r) => r.departmentNameAr,
      render: (r) => (
        <div>
          <p className="text-xs font-bold text-slate-900 dark:text-slate-100">{r.departmentNameAr}</p>
          <p className="text-[11px] text-slate-400">
            {r.activeUsersCount} موظف نشط
          </p>
        </div>
      ),
    },
    {
      key: 'createdDocsCount',
      header: 'المستندات (منشأ / مرحل / مرفوض)',
      render: (r) => (
        <span className="tabular-nums text-xs">
          {r.createdDocsCount} / <span className="font-semibold text-emerald-700 dark:text-emerald-400">{r.postedDocsCount}</span> /{' '}
          <span className="text-red-600 dark:text-red-400">{r.rejectedDocsCount}</span>
        </span>
      ),
    },
    {
      key: 'overduePendingDocsCount',
      header: 'المعلقات المتأخرة / متوسط الاعتماد',
      render: (r) => (
        <div className="tabular-nums text-xs">
          <span
            className={
              r.overduePendingDocsCount > 0
                ? 'font-bold text-red-600 dark:text-red-400'
                : 'text-slate-600 dark:text-slate-300'
            }
          >
            {r.overduePendingDocsCount} متأخر
          </span>
          <p className="text-[11px] text-slate-400">
            {r.avgApprovalHours !== null ? `${r.avgApprovalHours} ساعة` : '—'}
          </p>
        </div>
      ),
    },
    {
      key: 'tasksCompletedCount',
      header: 'المهام (مكتملة / متأخرة)',
      render: (r) => (
        <span className="tabular-nums text-xs">
          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
            {r.tasksCompletedCount}
          </span>{' '}
          /{' '}
          <span className={r.tasksOverdueCount > 0 ? 'font-bold text-red-600 dark:text-red-400' : 'text-slate-500'}>
            {r.tasksOverdueCount}
          </span>
        </span>
      ),
    },
    {
      key: 'correspondenceOpenCount',
      header: 'المراسلات (مفتوحة / مغلقة)',
      render: (r) => (
        <span className="tabular-nums text-xs">
          {r.correspondenceOpenCount} / {r.correspondenceClosedCount}
        </span>
      ),
    },
  ];

  const complianceColumns: DataTableColumn<RptDirectiveComplianceRow>[] = [
    {
      key: 'directiveNumber',
      header: 'القرار / التعميم',
      sortable: true,
      sortValue: (r) => r.directiveNumber,
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">
            {r.directiveNumber}
          </p>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{r.title}</p>
        </div>
      ),
    },
    {
      key: 'priority',
      header: 'النوع والأولوية',
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-slate-600 dark:text-slate-300">
            {DIRECTIVE_TYPE_LABELS[r.directiveType]}
          </span>
          <StatusLabel
            tone={DIRECTIVE_PRIORITY_META[r.priority].tone}
            label={DIRECTIVE_PRIORITY_META[r.priority].label}
          />
        </div>
      ),
    },
    {
      key: 'targetedUsersCount',
      header: 'المستهدفون / القراءة / الإقرار',
      render: (r) => (
        <span className="tabular-nums text-xs">
          {r.targetedUsersCount} مستهدف · {r.readCount} قرأ ·{' '}
          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
            {r.acknowledgedCount} أقر
          </span>
        </span>
      ),
    },
    {
      key: 'compliancePercent',
      header: 'نسبة الامتثال',
      sortable: true,
      sortValue: (r) => r.compliancePercent,
      render: (r) => {
        const pct = Math.min(100, Math.max(0, r.compliancePercent));
        return (
          <div className="w-32 space-y-1">
            <div className="flex items-center justify-between tabular-nums text-xs">
              <span className="font-bold text-slate-900 dark:text-slate-100">{pct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <svg
                viewBox="0 0 100 4"
                preserveAspectRatio="none"
                className={`h-full w-full ${pct >= 80 ? 'text-emerald-600' : pct >= 40 ? 'text-amber-500' : 'text-red-500'}`}
              >
                <rect x="0" y="0" width={pct} height="4" fill="currentColor" rx="2" />
              </svg>
            </div>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 lg:flex-row lg:items-center dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start gap-2.5">
          <BarChart3 className="mt-0.5 h-5 w-5 text-teal-700 dark:text-teal-400" />
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              تقارير أداء الأقسام والامتثال الإداري
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              مؤشرات الأداء الفعلية المستخلصة من السندات المخزنية والمهمات والتموين والخضار والمحروقات والمهام والمراسلات.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="من تاريخ"
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
          <span className="text-xs text-slate-400">إلى</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="إلى تاريخ"
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="button"
            onClick={() => void loadReports()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>تطبيق</span>
          </button>
        </div>
      </div>

      {/* Report 1: Department Performance */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              أداء الأقسام الثمانية وكفاءة الاعتماد والمهام
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              تُحسب الحالات المتأخرة وفق المهلة القياسية المعتمدة في إعدادات المعسكر.
            </p>
          </div>
          <button
            type="button"
            onClick={exportDeptPerformanceCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            <span>تصدير CSV</span>
          </button>
        </div>

        <DataTable
          rows={deptRows}
          columns={deptColumns}
          rowKey={(r) => r.departmentCode}
          isLoading={loading}
          searchPlaceholder="تصفية حسب اسم القسم..."
          searchFilter={(r, q) =>
            r.departmentNameAr.toLowerCase().includes(q) || r.departmentCode.toLowerCase().includes(q)
          }
        />
      </section>

      {/* Report 2: Directive Compliance */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              الامتثال والإقرار بالاطلاع على القرارات والتعاميم
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              نسبة القراءة والإقرار الموثق لكل قرار منشور مقارنة بالمستهدفين الفعليين.
            </p>
          </div>
          <button
            type="button"
            onClick={exportComplianceCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            <span>تصدير CSV</span>
          </button>
        </div>

        <DataTable
          rows={complianceRows}
          columns={complianceColumns}
          rowKey={(r) => r.directiveId}
          isLoading={loading}
          searchPlaceholder="ابحث برقم القرار أو العنوان..."
          searchFilter={(r, q) =>
            r.directiveNumber.toLowerCase().includes(q) || r.title.toLowerCase().includes(q)
          }
        />
      </section>
    </div>
  );
}
