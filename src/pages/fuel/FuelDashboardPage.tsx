import {
  AlertTriangle,
  ArrowLeft,
  Droplets,
  FileBarChart2,
  Fuel,
  Gauge,
  Ruler,
  ShieldAlert,
  Truck,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {fuelService} from '@/src/services/fuelService';
import type {
  FuelDispensingOrder,
  FuelTankDipLog,
  FuelTankStatusRow,
  FuelTankerReceipt,
  FuelWorkflowReadiness,
  PageKey,
} from '@/src/types/erp';
import {
  FUEL_DISPENSE_MODE_LABELS,
  FUEL_DOC_STATUS_META,
  FUEL_TANK_ALERT_META,
  FUEL_TANK_KIND_LABELS,
  formatLiters,
  formatNum,
} from './fuelLabels';

interface FuelDashboardPageProps {
  onNavigate: (page: PageKey) => void;
}

export function FuelDashboardPage({onNavigate}: FuelDashboardPageProps) {
  const {user, isDemoMode, canAccessPage} = useAuth();

  const [tanks, setTanks] = useState<FuelTankStatusRow[]>([]);
  const [receipts, setReceipts] = useState<FuelTankerReceipt[]>([]);
  const [orders, setOrders] = useState<FuelDispensingOrder[]>([]);
  const [dipLogs, setDipLogs] = useState<FuelTankDipLog[]>([]);
  const [readiness, setReadiness] = useState<FuelWorkflowReadiness | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tankList, recList, ordList, dipList, wf] = await Promise.all([
        fuelService.fetchTanksStatus(isDemoMode),
        fuelService.fetchTankerReceipts(isDemoMode, user?.roleCode),
        fuelService.fetchDispensingOrders(isDemoMode),
        fuelService.fetchDipLogs(isDemoMode),
        fuelService.fetchWorkflowReadiness(isDemoMode, user?.roleCode),
      ]);
      setTanks(tankList);
      setReceipts(recList);
      setOrders(ordList);
      setDipLogs(dipList);
      setReadiness(wf);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل لوحة المحروقات.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode, user?.roleCode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const stats = useMemo(() => {
    const activeTanks = tanks.filter((t) => t.isActive);
    const totalCapacity = activeTanks.reduce((s, t) => s + t.capacityLiters, 0);
    const totalCurrent = activeTanks.reduce((s, t) => s + t.currentLiters, 0);
    const overallPct = totalCapacity > 0 ? Math.round((totalCurrent / totalCapacity) * 100) : 0;
    const alertTanks = activeTanks.filter((t) => t.alertStatus !== 'healthy').length;
    const pendingTankers = receipts.filter((r) => r.status === 'pending_approval').length;
    const pendingOrders = orders.filter((o) => o.status === 'pending_approval').length;
    const anomalyLines = orders
      .filter((o) => o.status === 'posted')
      .reduce((s, o) => s + o.lines.filter((l) => l.isAnomalous).length, 0);
    const openDipVariances = dipLogs.filter(
      (d) => Math.abs(d.varianceLiters) > 0.01 && !d.linkedStockCountId,
    ).length;

    return {
      activeCount: activeTanks.length,
      totalCapacity,
      totalCurrent,
      overallPct,
      alertTanks,
      pendingApprovals: pendingTankers + pendingOrders,
      pendingTankers,
      pendingOrders,
      anomalyLines,
      openDipVariances,
    };
  }, [dipLogs, orders, receipts, tanks]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            لوحة إدارة المحروقات والوقود
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            متابعة سعات ومخزون الخزانات، احتياطي الأمان، وارد الصهاريج، صرف الآليات والمولدات، وقراءات الأعماق الفعلية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canAccessPage('fuel_tanks_consumers') ? (
            <button
              type="button"
              onClick={() => onNavigate('fuel_tanks_consumers')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Gauge className="h-3.5 w-3.5" />
              <span>الخزانات والمستهلكون</span>
            </button>
          ) : null}
          {canAccessPage('fuel_tanker_receipts') ? (
            <button
              type="button"
              onClick={() => onNavigate('fuel_tanker_receipts')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Truck className="h-3.5 w-3.5" />
              <span>استلام الصهاريج</span>
            </button>
          ) : null}
          {canAccessPage('fuel_dispensing') ? (
            <button
              type="button"
              onClick={() => onNavigate('fuel_dispensing')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Droplets className="h-3.5 w-3.5" />
              <span>صرف المحروقات</span>
            </button>
          ) : null}
        </div>
      </div>

      {!isDemoMode && readiness && !readiness.otherApproversExist ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">تنبيه ضوابط فصل المهام</p>
            <p className="mt-0.5 leading-relaxed">
              لا يوجد حالياً مستخدم آخر بصلاحية المدير العام لاعتماد وترحيل المستندات التي تنشئها بنفسك. يفرض النظام عدم إمكانية اعتماد أو ترحيل أي محضر صهريج أو أمر صرف من قِبل منشئه.
            </p>
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>إجمالي رصيد الوقود المتاح</span>
            <Fuel className="h-4 w-4 text-teal-600" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {formatLiters(stats.totalCurrent)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            نسبة الامتلاء {stats.overallPct}% من {formatLiters(stats.totalCapacity)} ({stats.activeCount} خزان نشط)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>خزانات في حالة تنبيه</span>
            <AlertTriangle
              className={`h-4 w-4 ${stats.alertTanks > 0 ? 'text-amber-600' : 'text-emerald-600'}`}
            />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {stats.alertTanks}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            تحتاج متابعة إعادة التعبئة أو مراجعة احتياطي الأمان
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>مستندات بانتظار الاعتماد</span>
            <Truck className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {stats.pendingApprovals}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            صهاريج: {stats.pendingTankers} • أوامر صرف: {stats.pendingOrders}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>مؤشرات شذوذ وفروقات</span>
            <Ruler className="h-4 w-4 text-red-600" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {stats.anomalyLines + stats.openDipVariances}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            شذوذ استهلاك: {stats.anomalyLines} • فروقات قياس مفتوحة: {stats.openDipVariances}
          </p>
        </div>
      </div>

      {/* Live Tank Gauges */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            مراقبة خزانات المحروقات ومستويات الأمان
          </h2>
          {canAccessPage('fuel_dip_logs') ? (
            <button
              type="button"
              onClick={() => onNavigate('fuel_dip_logs')}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
            >
              <Ruler className="h-3.5 w-3.5" />
              <span>سجل القياسات الفعلية</span>
            </button>
          ) : null}
        </div>

        {loading ? (
          <div className="grid gap-4 md:grid-cols-2">
            {[1, 2].map((idx) => (
              <div
                key={idx}
                className="h-44 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
              />
            ))}
          </div>
        ) : tanks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            لا توجد خزانات وقود مهيأة بعد. ابدأ بتعريف خزان مرتبط بمستودع من نوع محروقات وصنف وقود بوحدة اللتر.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {tanks.map((tank) => {
              const alertMeta = FUEL_TANK_ALERT_META[tank.alertStatus];
              const pct = Math.min(Math.max(tank.fillPercent, 0), 100);
              const barColorClass =
                tank.alertStatus === 'healthy'
                  ? 'text-teal-600 dark:text-teal-500'
                  : tank.alertStatus === 'warning'
                    ? 'text-amber-500'
                    : 'text-red-600';

              return (
                <div
                  key={tank.tankId}
                  className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">
                          {tank.tankCode}
                        </span>
                        <span className="text-xs text-slate-400">·</span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {FUEL_TANK_KIND_LABELS[tank.tankKind]}
                        </span>
                      </div>
                      <h3 className="mt-1 text-sm font-bold text-slate-900 dark:text-slate-100">
                        {tank.tankNameAr}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {tank.fuelItemNameAr} ({tank.warehouseCode})
                      </p>
                    </div>
                    <StatusLabel tone={alertMeta.tone} label={alertMeta.label} />
                  </div>

                  <div className="mt-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatLiters(tank.currentLiters)} / {formatLiters(tank.capacityLiters)}
                      </span>
                      <span className="tabular-nums font-bold text-slate-700 dark:text-slate-300">
                        {formatNum(pct, 1)}%
                      </span>
                    </div>
                    <div className="overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <svg
                        viewBox="0 0 100 4"
                        preserveAspectRatio="none"
                        className={`block h-2.5 w-full ${barColorClass}`}
                        aria-label={`نسبة امتلاء ${tank.tankNameAr}`}
                      >
                        <rect x="0" y="0" width={pct} height="4" fill="currentColor" rx="2" />
                      </svg>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-[11px] dark:border-slate-800">
                    <div>
                      <span className="block text-slate-400">احتياطي الأمان</span>
                      <span className="font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                        {formatLiters(tank.safetyReserveLiters)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-slate-400">القابل للصرف الآمن</span>
                      <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatLiters(tank.usableLitersAboveReserve)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-slate-400">عداد المضخة الحالي</span>
                      <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                        {formatNum(tank.pumpMeterReading, 2)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent Tanker Receipts & Dispensing Orders */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              أحدث محاضر استلام الصهاريج
            </h2>
            {canAccessPage('fuel_tanker_receipts') ? (
              <button
                type="button"
                onClick={() => onNavigate('fuel_tanker_receipts')}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
              >
                <span>عرض الكل</span>
                <ArrowLeft className="h-3 w-3" />
              </button>
            ) : null}
          </div>
          {receipts.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد محاضر استلام صهاريج مسجلة بعد.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {receipts.slice(0, 5).map((rec) => (
                <div key={rec.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                  <div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {rec.receiptNumber}
                    </div>
                    <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                      {rec.tankNameAr} · {formatLiters(rec.quantityLiters)} · {rec.supplierName}
                    </div>
                  </div>
                  <StatusLabel
                    tone={FUEL_DOC_STATUS_META[rec.status].tone}
                    label={FUEL_DOC_STATUS_META[rec.status].label}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              أحدث أوامر صرف المحروقات
            </h2>
            <div className="flex items-center gap-3">
              {canAccessPage('fuel_dispensing') ? (
                <button
                  type="button"
                  onClick={() => onNavigate('fuel_dispensing')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
                >
                  <span>الصرف</span>
                  <ArrowLeft className="h-3 w-3" />
                </button>
              ) : null}
              {canAccessPage('fuel_reports') ? (
                <button
                  type="button"
                  onClick={() => onNavigate('fuel_reports')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:underline dark:text-slate-400"
                >
                  <FileBarChart2 className="h-3.5 w-3.5" />
                  <span>التقارير</span>
                </button>
              ) : null}
            </div>
          </div>
          {orders.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد أوامر صرف محروقات مسجلة بعد.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {orders.slice(0, 5).map((ord) => (
                <div key={ord.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                  <div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {ord.orderNumber}
                    </div>
                    <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                      {ord.tankNameAr} · {formatLiters(ord.totalLiters)} ·{' '}
                      {FUEL_DISPENSE_MODE_LABELS[ord.dispenseMode]}
                    </div>
                  </div>
                  <StatusLabel
                    tone={FUEL_DOC_STATUS_META[ord.status].tone}
                    label={FUEL_DOC_STATUS_META[ord.status].label}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
