import {ArrowUpLeft, BarChart3, Download, FileSpreadsheet} from 'lucide-react';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {downloadCsvFile} from '@/src/pages/admin/adminLabels';
import {erpDataService} from '@/src/services/erpDataService';
import type {PageKey} from '@/src/types/erp';

interface ReportCatalogItem {
  code: string;
  title: string;
  department: string;
  statusLabel: string;
  description: string;
  pageKey?: PageKey;
}

const REPORT_CATALOG: ReportCatalogItem[] = [
  {
    code: 'GA-PERF',
    title: 'تقارير أداء الأقسام والامتثال للقرارات',
    department: 'الإدارة العامة',
    statusLabel: 'مفعّل — الإدارة العامة',
    description:
      'قياس كفاءة الاعتمادات، المعلقات المتجاوزة للمهلة القياسية، المهام المنجزة والمتأخرة، ونسب الإقرار بالقرارات.',
    pageKey: 'admin_reports',
  },
  {
    code: 'INV-BAL',
    title: 'تقرير أرصدة المخازن والتنبيهات',
    department: 'المخازن',
    statusLabel: 'مفعّل — المخازن',
    description:
      'جرد كميات الأصناف الفعلي، حالات الانخفاض دون الحد الأدنى، ودفتر الحركات المخزنية.',
    pageKey: 'inventory_balances',
  },
  {
    code: 'MSN-CST',
    title: 'تقارير المهمات والعهد الشخصية',
    department: 'المهمات والتجهيزات',
    statusLabel: 'مفعّل — المهمات والتجهيزات',
    description:
      'عهد المتدربين الحالية، المخطط مقابل المنصرف، المقاسات، الاستبدالات، المرتجعات، والتالف والمفقود.',
    pageKey: 'missions_reports',
  },
  {
    code: 'CAT-CON',
    title: 'تقارير التموين الغذائي والتكاليف',
    department: 'التموين',
    statusLabel: 'مفعّل — التموين الغذائي',
    description:
      'مقارنة المقررات بالمطلوب والمنصرف والاستهلاك الفعلي للمطبخ وتحليل العجز والفائض والتكاليف.',
    pageKey: 'catering_reports',
  },
  {
    code: 'VEG-OPS',
    title: 'تقارير الخضار والفواكه الطازجة',
    department: 'الخضار',
    statusLabel: 'مفعّل — الخضار والفواكه',
    description:
      'حصر الاستلام والفرز والمرفوض والتوزيع للمطبخ ومحاضر التالف والهالك والأرصدة المتبقية.',
    pageKey: 'vegetables_reports',
  },
  {
    code: 'FUEL-ANL',
    title: 'تقارير المحروقات والتحليلات',
    department: 'المحروقات',
    statusLabel: 'مفعّل — المحروقات',
    description:
      'دفتر حركة الخزانات، استهلاك الآليات والمولدات، مؤشرات الشذوذ والفروقات وتصفير العدادات.',
    pageKey: 'fuel_reports',
  },
  {
    code: 'ACC-TB',
    title: 'ميزان المراجعة ودفتر الأستاذ',
    department: 'الحسابات',
    statusLabel: 'تقارير الحسابات',
    description: 'الأرصدة وحركات الحسابات المستخرجة حصراً من القيود اليومية المرحلة.',
    pageKey: 'trial_balance',
  },
  {
    code: 'APP-QUEUE',
    title: 'سجل طلبات الاعتماد العام',
    department: 'الإدارة العامة',
    statusLabel: 'متاح للتصدير (CSV)',
    description: 'تصدير فوري لقائمة طلبات الاعتماد المسجلة في النظام.',
  },
];

export function ReportsPage({onNavigate}: {onNavigate?: (page: PageKey) => void}) {
  const {isDemoMode, canAccessPage} = useAuth();
  const {pushToast} = useToast();

  const handleExportApprovalsCsv = async () => {
    try {
      const rows = await erpDataService.fetchApprovals(isDemoMode);
      downloadCsvFile(
        `nizam-erp-approvals-${new Date().toISOString().slice(0, 10)}.csv`,
        ['رقم الطلب', 'القسم', 'النوع', 'العنوان', 'القيمة', 'الحالة', 'التاريخ'],
        rows.map((r) => [
          r.requestNumber,
          r.departmentCode,
          r.requestType,
          r.title,
          r.amount ?? '',
          r.status,
          r.createdAt,
        ]),
      );
      pushToast({type: 'success', title: 'تم تصدير ملف التقرير بصيغة CSV'});
    } catch {
      pushToast({type: 'error', title: 'تعذر تصدير التقرير'});
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <BarChart3 className="h-5 w-5 text-teal-700 dark:text-teal-400" />
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">مركز التقارير التحليلية الموحد</h1>
        </div>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          بوابة الوصول السريع إلى التقارير التشغيلية والمخزنية والإدارية المفعّلة عبر أقسام النظام.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {REPORT_CATALOG.map((rep) => {
          const canOpenPage = Boolean(rep.pageKey && onNavigate && canAccessPage(rep.pageKey));
          return (
            <div
              key={rep.code}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div>
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono">{rep.code}</span>
                  <span>{rep.department}</span>
                </div>
                <h2 className="mt-2 flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                  <FileSpreadsheet className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                  <span>{rep.title}</span>
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {rep.description}
                </p>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {rep.statusLabel}
                </span>
                {rep.code === 'APP-QUEUE' ? (
                  <button
                    type="button"
                    onClick={() => void handleExportApprovalsCsv()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>تصدير CSV</span>
                  </button>
                ) : canOpenPage ? (
                  <button
                    type="button"
                    onClick={() => onNavigate?.(rep.pageKey!)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300"
                  >
                    <span>فتح التقرير</span>
                    <ArrowUpLeft className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
