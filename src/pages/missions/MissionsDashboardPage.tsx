import {
  AlertTriangle,
  ArrowLeftRight,
  ClipboardCheck,
  GraduationCap,
  PackageCheck,
  RotateCcw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {missionsService} from '@/src/services/missionsService';
import type {
  KitDamageLossReport,
  PageKey,
  Trainee,
  TraineeCustodyItem,
  TraineeKitDelivery,
  TraineeKitExchange,
  TraineeKitReturn,
  TrainingBatch,
  TrainingCourse,
} from '@/src/types/erp';

interface MissionsDashboardPageProps {
  onNavigate: (page: PageKey) => void;
}

function formatQty(v: number): string {
  return v.toLocaleString('en-US', {maximumFractionDigits: 4});
}

export function MissionsDashboardPage({onNavigate}: MissionsDashboardPageProps) {
  const {isDemoMode, canAccessPage} = useAuth();

  const [courses, setCourses] = useState<TrainingCourse[]>([]);
  const [batches, setBatches] = useState<TrainingBatch[]>([]);
  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [custodyItems, setCustodyItems] = useState<TraineeCustodyItem[]>([]);
  const [deliveries, setDeliveries] = useState<TraineeKitDelivery[]>([]);
  const [exchanges, setExchanges] = useState<TraineeKitExchange[]>([]);
  const [returnsList, setReturnsList] = useState<TraineeKitReturn[]>([]);
  const [damageReports, setDamageReports] = useState<KitDamageLossReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [c, b, t, cust, del, exc, ret, dl] = await Promise.all([
        missionsService.fetchCourses(isDemoMode),
        missionsService.fetchBatches(isDemoMode),
        missionsService.fetchTrainees(isDemoMode),
        missionsService.fetchCustodyItems(isDemoMode),
        missionsService.fetchKitDeliveries(isDemoMode),
        missionsService.fetchKitExchanges(isDemoMode),
        missionsService.fetchKitReturns(isDemoMode),
        missionsService.fetchDamageLossReports(isDemoMode),
      ]);
      setCourses(c);
      setBatches(b);
      setTrainees(t);
      setCustodyItems(cust);
      setDeliveries(del);
      setExchanges(exc);
      setReturnsList(ret);
      setDamageReports(dl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل مؤشرات المهمات والتجهيزات.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const metrics = useMemo(() => {
    const activeCourses = courses.filter((c) => c.status === 'active').length;
    const openBatches = batches.filter((b) => b.status === 'open' || b.status === 'in_training').length;
    const activeTrainees = trainees.filter((t) => t.statusCode === 'active').length;
    const pendingClearanceTrainees = trainees.filter(
      (t) =>
        !t.custodyClosed &&
        custodyItems.some(
          (ci) =>
            ci.traineeId === t.id &&
            ci.custodyKind === 'returnable' &&
            ci.remainingQuantity > 0 &&
            !(ci.clearanceStatus === 'not_returned' && ci.nonReturnReason),
        ),
    ).length;

    const openReturnableQty = custodyItems
      .filter((c) => c.custodyKind === 'returnable' && c.remainingQuantity > 0)
      .reduce((s, c) => s + c.remainingQuantity, 0);

    const pendingWorkflowDocs =
      deliveries.filter((d) => d.status === 'pending_approval' || d.status === 'approved').length +
      exchanges.filter((e) => e.status === 'pending_approval' || e.status === 'approved').length +
      returnsList.filter((r) => r.status === 'pending_approval' || r.status === 'approved').length +
      damageReports.filter((d) => d.status === 'pending_approval' || d.status === 'approved').length;

    const postedDamageCount = damageReports.filter((r) => r.status === 'posted').length;
    return {
      activeCourses,
      openBatches,
      activeTrainees,
      pendingClearanceTrainees,
      openReturnableQty,
      pendingWorkflowDocs,
      postedDamageCount,
    };
  }, [batches, courses, custodyItems, damageReports, deliveries, exchanges, returnsList, trainees]);

  const quickNavLinks: {key: PageKey; label: string; desc: string}[] = [
    {
      key: 'missions_courses',
      label: 'الدورات والدفعات',
      desc: 'إدارة الدورات التدريبية والدفعات وأعداد الملتحقين.',
    },
    {
      key: 'missions_trainees',
      label: 'سجل المتدربين والعهد',
      desc: 'بطاقة العهدة الشخصية الحالية والتاريخية وإغلاق العهدة.',
    },
    {
      key: 'missions_catalog',
      label: 'دليل المهمات والخطط',
      desc: 'ربط أصناف التجهيزات وخطط الاستحقاق ومقارنة الرصيد.',
    },
    {
      key: 'missions_deliveries',
      label: 'التسليم الشخصي',
      desc: 'صرف المهمات للمتدربين ربطاً بسندات الصرف المرحلة.',
    },
    {
      key: 'missions_exchanges',
      label: 'استبدال المهمات',
      desc: 'استبدال المقاسات أو القطع التالفة بصورة مزدوجة.',
    },
    {
      key: 'missions_returns',
      label: 'الاسترجاع وإخلاء العهدة',
      desc: 'توثيق المرتجعات عند التخرج والانسحاب وإعادة الصالح.',
    },
    {
      key: 'missions_damage_loss',
      label: 'التالف والمفقود',
      desc: 'محاضر التلف والفقد في العهدة أو المستودع.',
    },
    {
      key: 'missions_reports',
      label: 'التقارير الشاملة',
      desc: '10 تقارير تصفية للعهد والمخطط والمقاسات والمرتجعات.',
    },
  ];

  const recentDeliveries = deliveries.slice(0, 5);
  const recentBatches = batches.slice(0, 5);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            إدارة المهمات والتجهيزات العسكرية والشخصية
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            متابعة تجهيزات المتدربين والدورات ربطاً بسندات الصرف المخزني المعتمدة دون خصم مزدوج أو خصومات مالية تلقائية.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canAccessPage('missions_deliveries') ? (
            <button
              type="button"
              onClick={() => onNavigate('missions_deliveries')}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <PackageCheck className="h-4 w-4" />
              <span>التسليم الشخصي</span>
            </button>
          ) : null}
          {canAccessPage('missions_reports') ? (
            <button
              type="button"
              onClick={() => onNavigate('missions_reports')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ClipboardCheck className="h-4 w-4" />
              <span>تقارير المهمات</span>
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>الدورات والدفعات النشطة</span>
            <GraduationCap className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {loading ? '—' : `${metrics.activeCourses} / ${metrics.openBatches}`}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            دورات نشطة · دفعات مفتوحة أو قيد التدريب
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>المتدربون النشطون وعهد معلقة</span>
            <Users className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {loading ? '—' : metrics.activeTrainees}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            متدربون بعهد قابلة للاسترجاع مفتوحة: {loading ? '—' : metrics.pendingClearanceTrainees}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>إجمالي العهد المسترجعة القائمة</span>
            <ShieldCheck className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {loading ? '—' : formatQty(metrics.openReturnableQty)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            قطع مستردة بعهدة المتدربين قيد المتابعة
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>سندات قيد الاعتماد / الترحيل</span>
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {loading ? '—' : metrics.pendingWorkflowDocs}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            محاضر التالف والمفقود المرحلة: {loading ? '—' : metrics.postedDamageCount}
          </p>
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
          بوابات العمليات في وحدة المهمات والتجهيزات
        </h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {quickNavLinks
            .filter((item) => canAccessPage(item.key))
            .map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => onNavigate(item.key)}
                className="flex flex-col items-start rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-right transition-colors hover:border-teal-300 hover:bg-teal-50/50 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-teal-800 dark:hover:bg-teal-950/30"
              >
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100">{item.label}</span>
                <span className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                  {item.desc}
                </span>
              </button>
            ))}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              الدفعات التدريبية الحالية
            </h2>
            {canAccessPage('missions_courses') ? (
              <button
                type="button"
                onClick={() => onNavigate('missions_courses')}
                className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
              >
                عرض الكل
              </button>
            ) : null}
          </div>
          {recentBatches.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد دفعات مسجلة حالياً.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentBatches.map((b) => (
                <div key={b.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                      {b.nameAr}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {b.courseNameAr} · مسجل {b.enrolledTraineesCount} من {b.targetTraineesCount}
                    </p>
                  </div>
                  <StatusLabel
                    tone={
                      b.status === 'closed'
                        ? 'neutral'
                        : b.status === 'cancelled'
                          ? 'error'
                          : 'success'
                    }
                    label={
                      b.status === 'planned'
                        ? 'مخططة'
                        : b.status === 'open'
                          ? 'مفتوحة'
                          : b.status === 'in_training'
                            ? 'قيد التدريب'
                            : b.status === 'closed'
                              ? 'مغلقة'
                              : 'ملغاة'
                    }
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              أحدث محاضر التسليم الشخصي للمتدربين
            </h2>
            {canAccessPage('missions_deliveries') ? (
              <button
                type="button"
                onClick={() => onNavigate('missions_deliveries')}
                className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
              >
                عرض الكل
              </button>
            ) : null}
          </div>
          {recentDeliveries.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد عمليات تسليم مسجلة حالياً.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentDeliveries.map((d) => (
                <div key={d.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                      <span className="font-mono">{d.deliveryNumber}</span> · {d.traineeName}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {d.deliveryDate} · مرجع الصرف {d.stockIssueNumber} · {formatQty(d.totalDeliveredQuantity)} قطعة
                    </p>
                  </div>
                  <StatusLabel
                    tone={
                      d.status === 'posted'
                        ? 'success'
                        : d.status === 'rejected'
                          ? 'error'
                          : d.status === 'draft'
                            ? 'neutral'
                            : 'warning'
                    }
                    label={
                      d.status === 'posted'
                        ? 'مرحّل'
                        : d.status === 'approved'
                          ? 'معتمد'
                          : d.status === 'pending_approval'
                            ? 'بانتظار الاعتماد'
                            : d.status === 'rejected'
                              ? 'مرفوض'
                              : 'مسودة'
                    }
                  />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
        <div className="flex items-center gap-2">
          <ArrowLeftRight className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          <span>
            ملخص الحركات المسجلة: {deliveries.length} تسليم · {exchanges.length} استبدال ·{' '}
            {returnsList.length} استرجاع · {damageReports.length} محضر تالف/مفقود
          </span>
        </div>
        <div className="flex items-center gap-3">
          {canAccessPage('missions_returns') ? (
            <button
              type="button"
              onClick={() => onNavigate('missions_returns')}
              className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline dark:text-teal-400"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>محاضر الاسترجاع</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
