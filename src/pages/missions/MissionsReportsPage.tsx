import {FileSpreadsheet, Search} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {inventoryService} from '@/src/services/inventoryService';
import {missionsService, type MissionsReportFilters} from '@/src/services/missionsService';
import type {
  InventoryItem,
  RptBatchPlannedVsActualRow,
  RptKitDamageLossRow,
  RptKitExchangeRow,
  RptKitReturnRow,
  RptSizesRequiredVsAvailableRow,
  RptTraineeCustodyRow,
  Trainee,
  TraineeCustodyLedgerEntry,
  TraineeKitDelivery,
  TrainingBatch,
  TrainingCourse,
} from '@/src/types/erp';

type ReportKey =
  | 'custody_summary'
  | 'deliveries'
  | 'planned_vs_actual'
  | 'sizes_vs_stock'
  | 'exchanges'
  | 'returns'
  | 'non_returned'
  | 'damage_loss'
  | 'pending_clearance'
  | 'trainee_history';

const REPORT_TABS: {key: ReportKey; label: string}[] = [
  {key: 'custody_summary', label: '1. عهد المتدربين'},
  {key: 'deliveries', label: '2. تسليمات المهمات'},
  {key: 'planned_vs_actual', label: '3. المخطط مقابل المصروف'},
  {key: 'sizes_vs_stock', label: '4. المقاسات مقابل المخزون'},
  {key: 'exchanges', label: '5. الاستبدالات'},
  {key: 'returns', label: '6. المرتجعات والإخلاء'},
  {key: 'non_returned', label: '7. غير المرتجع ومبرراته'},
  {key: 'damage_loss', label: '8. التالف والمفقود'},
  {key: 'pending_clearance', label: '9. العهد المفتوحة للإخلاء'},
  {key: 'trainee_history', label: '10. السجل التاريخي لمتدرب'},
];

function formatQty(v: number): string {
  return v.toLocaleString('en-US', {maximumFractionDigits: 4});
}

export function MissionsReportsPage() {
  const {user, isDemoMode} = useAuth();
  const canSeeFinancialCosts = user?.roleCode === 'admin' || user?.roleCode === 'accountant';

  const [activeReport, setActiveReport] = useState<ReportKey>('custody_summary');
  const [courses, setCourses] = useState<TrainingCourse[]>([]);
  const [batches, setBatches] = useState<TrainingBatch[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [trainees, setTrainees] = useState<Trainee[]>([]);

  const [courseId, setCourseId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [itemId, setItemId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedTraineeId, setSelectedTraineeId] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [custodyRows, setCustodyRows] = useState<RptTraineeCustodyRow[]>([]);
  const [deliveriesRows, setDeliveriesRows] = useState<TraineeKitDelivery[]>([]);
  const [plannedRows, setPlannedRows] = useState<RptBatchPlannedVsActualRow[]>([]);
  const [sizesRows, setSizesRows] = useState<RptSizesRequiredVsAvailableRow[]>([]);
  const [exchangesRows, setExchangesRows] = useState<RptKitExchangeRow[]>([]);
  const [returnsRows, setReturnsRows] = useState<RptKitReturnRow[]>([]);
  const [damageRows, setDamageRows] = useState<RptKitDamageLossRow[]>([]);
  const [pendingRows, setPendingRows] = useState<RptTraineeCustodyRow[]>([]);
  const [historyRows, setHistoryRows] = useState<TraineeCustodyLedgerEntry[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([
      missionsService.fetchCourses(isDemoMode),
      missionsService.fetchBatches(isDemoMode),
      inventoryService.fetchItems(isDemoMode),
      missionsService.fetchTrainees(isDemoMode),
    ])
      .then(([c, b, itms, trns]) => {
        if (!active) return;
        setCourses(c);
        setBatches(b);
        setItems(itms);
        setTrainees(trns);
        if (trns.length > 0 && !selectedTraineeId) {
          setSelectedTraineeId(trns[0].id);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [isDemoMode, selectedTraineeId]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    const filters: MissionsReportFilters = {
      courseId: courseId || undefined,
      batchId: batchId || undefined,
      itemId: itemId || undefined,
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
    };

    try {
      if (activeReport === 'custody_summary') {
        setCustodyRows(await missionsService.fetchRptCustodySummary(isDemoMode, filters));
      } else if (activeReport === 'deliveries') {
        const all = await missionsService.fetchKitDeliveries(isDemoMode);
        setDeliveriesRows(
          all.filter(
            (d) =>
              (!courseId || d.courseId === courseId) &&
              (!batchId || d.batchId === batchId) &&
              (!fromDate || d.deliveryDate >= fromDate) &&
              (!toDate || d.deliveryDate <= toDate) &&
              (!itemId || d.lines.some((l) => l.itemId === itemId)),
          ),
        );
      } else if (activeReport === 'planned_vs_actual') {
        setPlannedRows(await missionsService.fetchRptBatchPlannedVsActual(isDemoMode, filters));
      } else if (activeReport === 'sizes_vs_stock') {
        setSizesRows(await missionsService.fetchRptSizesRequiredVsAvailable(isDemoMode, filters));
      } else if (activeReport === 'exchanges') {
        setExchangesRows(await missionsService.fetchRptKitExchanges(isDemoMode, filters));
      } else if (activeReport === 'returns' || activeReport === 'non_returned') {
        setReturnsRows(await missionsService.fetchRptKitReturns(isDemoMode, filters));
      } else if (activeReport === 'damage_loss') {
        setDamageRows(await missionsService.fetchRptDamageLoss(isDemoMode, filters));
      } else if (activeReport === 'pending_clearance') {
        setPendingRows(
          await missionsService.fetchRptCustodySummary(isDemoMode, {
            ...filters,
            onlyPendingClearance: true,
          }),
        );
      } else if (activeReport === 'trainee_history') {
        if (selectedTraineeId) {
          setHistoryRows(await missionsService.getTraineeCustodyHistory(isDemoMode, selectedTraineeId));
        } else {
          setHistoryRows([]);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل التقرير.');
    } finally {
      setLoading(false);
    }
  }, [activeReport, batchId, courseId, fromDate, isDemoMode, itemId, selectedTraineeId, toDate]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const nonReturnedRows = useMemo(
    () => returnsRows.filter((r) => r.returnOutcome === 'not_returned'),
    [returnsRows],
  );

  const filteredBatches = useMemo(
    () => (courseId ? batches.filter((b) => b.courseId === courseId) : batches),
    [batches, courseId],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            مركز تقارير المهمات والتجهيزات والعهد (10 تقارير)
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            تقارير تشغيلية وإدارية قابلة للتصفية بالدورة والدفعة والصنف والفترة الزمنية.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <FileSpreadsheet className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          <span>بيانات محدثة مباشرة من دفتر العهد والحركات</span>
        </div>
      </div>

      {/* Report Selector Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        {REPORT_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveReport(tab.key)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeReport === tab.key
                ? 'bg-teal-700 text-white dark:bg-teal-600'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-5 dark:border-slate-800 dark:bg-slate-900">
        {activeReport === 'trainee_history' ? (
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              اختر المتدرب لعرض سجله التاريخي
            </label>
            <select
              value={selectedTraineeId}
              onChange={(e) => setSelectedTraineeId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {trainees.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.traineeNumber} — {t.fullName} ({t.batchNameAr})
                </option>
              ))}
            </select>
          </div>
        ) : (
          <>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                الدورة
              </label>
              <select
                value={courseId}
                onChange={(e) => {
                  setCourseId(e.target.value);
                  setBatchId('');
                }}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">جميع الدورات</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                الدفعة
              </label>
              <select
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">جميع الدفعات</option>
                {filteredBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                الصنف
              </label>
              <select
                value={itemId}
                onChange={(e) => setItemId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">جميع الأصناف</option>
                {items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.code} — {it.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                من تاريخ
              </label>
              <input
                type="date"
                dir="ltr"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                إلى تاريخ
              </label>
              <div className="flex gap-2">
                <input
                  type="date"
                  dir="ltr"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => void loadReport()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Search className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      {/* Report Body */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {loading ? (
          <p className="py-12 text-center text-xs text-slate-500">جارٍ استخراج بيانات التقرير...</p>
        ) : activeReport === 'custody_summary' || activeReport === 'pending_clearance' ? (
          <ReportCustodyTable rows={activeReport === 'pending_clearance' ? pendingRows : custodyRows} />
        ) : activeReport === 'deliveries' ? (
          <table className="w-full border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <th className="px-3 py-2.5">رقم المحضر</th>
                <th className="px-3 py-2.5">التاريخ</th>
                <th className="px-3 py-2.5">المتدرب</th>
                <th className="px-3 py-2.5">الدفعة</th>
                <th className="px-3 py-2.5">سند الصرف</th>
                <th className="px-3 py-2.5">إجمالي المسلم</th>
                <th className="px-3 py-2.5">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {deliveriesRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    لا توجد تسليمات مطابقة.
                  </td>
                </tr>
              ) : (
                deliveriesRows.map((d) => (
                  <tr key={d.id}>
                    <td className="px-3 py-2.5 font-mono font-semibold">{d.deliveryNumber}</td>
                    <td className="px-3 py-2.5 font-mono">{d.deliveryDate}</td>
                    <td className="px-3 py-2.5">
                      {d.traineeNumber} · {d.traineeName}
                    </td>
                    <td className="px-3 py-2.5">{d.batchNameAr}</td>
                    <td className="px-3 py-2.5 font-mono">{d.stockIssueNumber}</td>
                    <td className="px-3 py-2.5 font-mono font-bold tabular-nums">
                      {formatQty(d.totalDeliveredQuantity)}
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusLabel
                        tone={d.status === 'posted' ? 'success' : d.status === 'rejected' ? 'error' : 'warning'}
                        label={d.status === 'posted' ? 'مرحّل' : d.status}
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        ) : activeReport === 'planned_vs_actual' ? (
          <table className="w-full border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <th className="px-3 py-2.5">الدفعة والدورة</th>
                <th className="px-3 py-2.5">الصنف</th>
                <th className="px-3 py-2.5">المتدربون</th>
                <th className="px-3 py-2.5">المقرر/متدرب</th>
                <th className="px-3 py-2.5">الإجمالي المخطط</th>
                <th className="px-3 py-2.5">المصروف الفعلي</th>
                <th className="px-3 py-2.5">الفرق</th>
                {canSeeFinancialCosts ? <th className="px-3 py-2.5">التكلفة التقديرية</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {plannedRows.length === 0 ? (
                <tr>
                  <td colSpan={canSeeFinancialCosts ? 8 : 7} className="py-8 text-center text-slate-500">
                    لا توجد بيانات خطط مطابقة.
                  </td>
                </tr>
              ) : (
                plannedRows.map((r, i) => (
                  <tr key={`${r.batchId}-${r.itemId}-${i}`}>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold">{r.batchNameAr}</p>
                      <p className="text-[11px] text-slate-500">{r.courseNameAr}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      {r.itemCode} — {r.itemNameAr}
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{r.traineesCount}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{formatQty(r.plannedPerTrainee)}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{formatQty(r.totalPlannedQuantity)}</td>
                    <td className="px-3 py-2.5 font-mono font-semibold tabular-nums">
                      {formatQty(r.actualDeliveredQuantity)} {r.unitNameAr}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-bold tabular-nums">
                      {r.varianceQuantity >= 0
                        ? `+${formatQty(r.varianceQuantity)}`
                        : formatQty(r.varianceQuantity)}
                    </td>
                    {canSeeFinancialCosts ? (
                      <td className="px-3 py-2.5 font-mono tabular-nums">
                        {r.estimatedTotalCost !== null ? formatQty(r.estimatedTotalCost) : '—'}
                      </td>
                    ) : null}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        ) : activeReport === 'sizes_vs_stock' ? (
          <table className="w-full border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <th className="px-3 py-2.5">الصنف</th>
                <th className="px-3 py-2.5">المقاس / النوع</th>
                <th className="px-3 py-2.5">المخطط للدفعات</th>
                <th className="px-3 py-2.5">المسلّم فعلياً</th>
                <th className="px-3 py-2.5">الرصيد المتاح بالمستودعات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {sizesRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    لا توجد بيانات مقاسات مطابقة.
                  </td>
                </tr>
              ) : (
                sizesRows.map((r, i) => (
                  <tr key={`${r.itemId}-${r.variantLabel}-${i}`}>
                    <td className="px-3 py-2.5 font-semibold">
                      {r.itemCode} — {r.itemNameAr}
                    </td>
                    <td className="px-3 py-2.5">{r.variantLabel}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{formatQty(r.plannedQuantity)}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{formatQty(r.deliveredQuantity)}</td>
                    <td className="px-3 py-2.5 font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatQty(r.warehouseTotalStock)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        ) : activeReport === 'exchanges' ? (
          <table className="w-full border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <th className="px-3 py-2.5">رقم المحضر</th>
                <th className="px-3 py-2.5">التاريخ</th>
                <th className="px-3 py-2.5">المتدرب</th>
                <th className="px-3 py-2.5">القطعة المعادة</th>
                <th className="px-3 py-2.5">حالتها</th>
                <th className="px-3 py-2.5">القطعة البديلة</th>
                <th className="px-3 py-2.5">الكمية</th>
                <th className="px-3 py-2.5">السبب</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {exchangesRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    لا توجد استبدالات مطابقة.
                  </td>
                </tr>
              ) : (
                exchangesRows.map((r, i) => (
                  <tr key={`${r.exchangeId}-${i}`}>
                    <td className="px-3 py-2.5 font-mono font-semibold">{r.exchangeNumber}</td>
                    <td className="px-3 py-2.5 font-mono">{r.exchangeDate}</td>
                    <td className="px-3 py-2.5">
                      {r.traineeNumber} · {r.traineeName}
                    </td>
                    <td className="px-3 py-2.5">
                      {r.returnedItemNameAr} {r.oldVariantLabel ? `(${r.oldVariantLabel})` : ''}
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusLabel
                        tone={r.returnedCondition === 'reusable' ? 'success' : 'error'}
                        label={r.returnedCondition === 'reusable' ? 'صالح لإعادة المخزون' : 'تالف'}
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      {r.replacementItemNameAr}{' '}
                      {r.replacementVariantLabel ? `(${r.replacementVariantLabel})` : ''}
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{formatQty(r.quantity)}</td>
                    <td className="px-3 py-2.5">{r.exchangeReason}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        ) : activeReport === 'returns' || activeReport === 'non_returned' ? (
          <table className="w-full border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <th className="px-3 py-2.5">رقم المحضر</th>
                <th className="px-3 py-2.5">التاريخ</th>
                <th className="px-3 py-2.5">المتدرب</th>
                <th className="px-3 py-2.5">الصنف</th>
                <th className="px-3 py-2.5">المرتجع</th>
                <th className="px-3 py-2.5">المتبقي</th>
                <th className="px-3 py-2.5">النتيجة</th>
                <th className="px-3 py-2.5">مبرر عدم الإرجاع / الملاحظات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(activeReport === 'non_returned' ? nonReturnedRows : returnsRows).length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    لا توجد سجلات مطابقة.
                  </td>
                </tr>
              ) : (
                (activeReport === 'non_returned' ? nonReturnedRows : returnsRows).map((r, i) => (
                  <tr key={`${r.returnId}-${i}`}>
                    <td className="px-3 py-2.5 font-mono font-semibold">{r.returnNumber}</td>
                    <td className="px-3 py-2.5 font-mono">{r.returnDate}</td>
                    <td className="px-3 py-2.5">
                      {r.traineeNumber} · {r.traineeName}
                    </td>
                    <td className="px-3 py-2.5">
                      {r.itemCode} — {r.itemNameAr}
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{formatQty(r.returnedQuantity)}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">
                      {formatQty(r.remainingAfterQuantity)}
                    </td>
                    <td className="px-3 py-2.5">{r.returnOutcome}</td>
                    <td className="px-3 py-2.5">{r.nonReturnReason || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        ) : activeReport === 'damage_loss' ? (
          <table className="w-full border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <th className="px-3 py-2.5">رقم المحضر</th>
                <th className="px-3 py-2.5">التاريخ</th>
                <th className="px-3 py-2.5">النوع والنطاق</th>
                <th className="px-3 py-2.5">المتدرب / المستودع</th>
                <th className="px-3 py-2.5">الصنف</th>
                <th className="px-3 py-2.5">الكمية</th>
                <th className="px-3 py-2.5">السبب والقرار الإداري</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {damageRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    لا توجد محاضر تالف أو مفقود مطابقة.
                  </td>
                </tr>
              ) : (
                damageRows.map((r, i) => (
                  <tr key={`${r.reportId}-${i}`}>
                    <td className="px-3 py-2.5 font-mono font-semibold">{r.reportNumber}</td>
                    <td className="px-3 py-2.5 font-mono">{r.reportDate}</td>
                    <td className="px-3 py-2.5">
                      {r.reportType === 'damage' ? 'تالف' : 'مفقود'} ·{' '}
                      {r.reportScope === 'trainee_custody' ? 'عهدة متدرب' : 'مخزون مستودع'}
                    </td>
                    <td className="px-3 py-2.5">
                      {r.traineeName ? `${r.traineeNumber} · ${r.traineeName}` : r.warehouseNameAr || '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      {r.itemCode} — {r.itemNameAr}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-bold tabular-nums">{formatQty(r.quantity)}</td>
                    <td className="px-3 py-2.5">
                      {r.reason}
                      {r.decisionNotes ? ` (${r.decisionNotes})` : ''}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <th className="px-3 py-2.5">رقم القيد</th>
                <th className="px-3 py-2.5">التاريخ</th>
                <th className="px-3 py-2.5">النوع</th>
                <th className="px-3 py-2.5">المرجع</th>
                <th className="px-3 py-2.5">الصنف</th>
                <th className="px-3 py-2.5">التغير بالعهدة</th>
                <th className="px-3 py-2.5">ملاحظات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {historyRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    لا توجد حركات مسجلة لهذا المتدرب.
                  </td>
                </tr>
              ) : (
                historyRows.map((h) => (
                  <tr key={h.ledgerId}>
                    <td className="px-3 py-2.5 font-mono">{h.entryNumber}</td>
                    <td className="px-3 py-2.5 font-mono">{h.eventDate}</td>
                    <td className="px-3 py-2.5">{h.eventType}</td>
                    <td className="px-3 py-2.5 font-mono">{h.documentNumber}</td>
                    <td className="px-3 py-2.5">
                      {h.itemCode} — {h.itemNameAr} {h.variantLabel ? `(${h.variantLabel})` : ''}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-bold tabular-nums">
                      {h.signedCustodyDelta >= 0 ? `+${formatQty(h.signedCustodyDelta)}` : formatQty(h.signedCustodyDelta)}{' '}
                      {h.unitNameAr}
                    </td>
                    <td className="px-3 py-2.5">{h.notes || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function ReportCustodyTable({rows}: {rows: RptTraineeCustodyRow[]}) {
  return (
    <table className="w-full border-collapse text-right text-xs">
      <thead>
        <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
          <th className="px-3 py-2.5">المتدرب</th>
          <th className="px-3 py-2.5">الدورة والدفعة</th>
          <th className="px-3 py-2.5">الصنف والمقاس</th>
          <th className="px-3 py-2.5">الطبيعة</th>
          <th className="px-3 py-2.5">المسلم</th>
          <th className="px-3 py-2.5">المرتجع</th>
          <th className="px-3 py-2.5">تالف/مفقود</th>
          <th className="px-3 py-2.5">المتبقي</th>
          <th className="px-3 py-2.5">حالة الإخلاء</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {rows.length === 0 ? (
          <tr>
            <td colSpan={9} className="py-8 text-center text-slate-500">
              لا توجد بيانات مطابقة لمعايير التصفية.
            </td>
          </tr>
        ) : (
          rows.map((r, i) => (
            <tr key={`${r.traineeId}-${r.itemId}-${i}`}>
              <td className="px-3 py-2.5">
                <p className="font-semibold">{r.traineeName}</p>
                <p className="font-mono text-[11px] text-slate-500">{r.traineeNumber}</p>
              </td>
              <td className="px-3 py-2.5">
                <p>{r.batchNameAr}</p>
                <p className="text-[11px] text-slate-500">{r.courseNameAr}</p>
              </td>
              <td className="px-3 py-2.5">
                {r.itemCode} — {r.itemNameAr} {r.variantLabel ? `(${r.variantLabel})` : ''}
              </td>
              <td className="px-3 py-2.5">{r.custodyKind === 'returnable' ? 'مستردة' : 'مستهلكة'}</td>
              <td className="px-3 py-2.5 font-mono tabular-nums">{formatQty(r.originalQuantity)}</td>
              <td className="px-3 py-2.5 font-mono tabular-nums">{formatQty(r.returnedQuantity)}</td>
              <td className="px-3 py-2.5 font-mono tabular-nums">
                {formatQty(r.damagedQuantity)} / {formatQty(r.lostQuantity)}
              </td>
              <td className="px-3 py-2.5 font-mono font-bold tabular-nums">{formatQty(r.remainingQuantity)}</td>
              <td className="px-3 py-2.5">
                <StatusLabel
                  tone={r.custodyClosed || r.remainingQuantity === 0 ? 'success' : 'warning'}
                  label={r.custodyClosed ? 'مغلق' : r.clearanceStatus}
                />
              </td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}
