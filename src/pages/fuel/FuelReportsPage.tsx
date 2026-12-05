import {AlertTriangle, BarChart3, Fuel, Gauge, Search} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {FilterTabs} from '@/src/components/ui/FilterTabs';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {fuelService} from '@/src/services/fuelService';
import type {
  FuelConsumerType,
  FuelTankStatusRow,
  RptFuelAnomalyRow,
  RptFuelConsumerAnalyticsRow,
  RptFuelTankLedgerRow,
} from '@/src/types/erp';
import {
  FUEL_ANOMALY_KIND_META,
  FUEL_CONSUMER_TYPE_LABELS,
  FUEL_METER_TYPE_LABELS,
  formatLiters,
  formatMoney,
  formatNum,
} from './fuelLabels';

export function FuelReportsPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const canViewCosts = hasPermission('fuel.costs.view');

  const [tab, setTab] = useState<'ledger' | 'consumers' | 'anomalies'>('ledger');
  const [tanks, setTanks] = useState<FuelTankStatusRow[]>([]);
  const [tankIdFilter, setTankIdFilter] = useState('all');
  const [consumerTypeFilter, setConsumerTypeFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [ledgerRows, setLedgerRows] = useState<RptFuelTankLedgerRow[]>([]);
  const [consumerRows, setConsumerRows] = useState<RptFuelConsumerAnalyticsRow[]>([]);
  const [anomalyRows, setAnomalyRows] = useState<RptFuelAnomalyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const filters = {
        tankId: tankIdFilter,
        consumerType: consumerTypeFilter,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      };
      const [tankList, ledger, consAnalytics, anomalies] = await Promise.all([
        fuelService.fetchTanksStatus(isDemoMode),
        fuelService.fetchTankLedgerReport(isDemoMode, filters, user?.roleCode),
        fuelService.fetchConsumerAnalyticsReport(isDemoMode, filters, user?.roleCode),
        fuelService.fetchAnomaliesReport(isDemoMode, filters),
      ]);
      setTanks(tankList);
      setLedgerRows(ledger);
      setConsumerRows(consAnalytics);
      setAnomalyRows(anomalies);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل تقارير المحروقات.');
    } finally {
      setLoading(false);
    }
  }, [consumerTypeFilter, fromDate, isDemoMode, tankIdFilter, toDate, user?.roleCode]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const ledgerColumns = useMemo<DataTableColumn<RptFuelTankLedgerRow>[]>(() => {
    const cols: DataTableColumn<RptFuelTankLedgerRow>[] = [
      {
        key: 'tank',
        header: 'الخزان والصنف',
        sortable: true,
        sortValue: (r) => r.tankCode,
        render: (r) => (
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">{r.tankNameAr}</div>
            <div className="text-xs text-slate-500">
              <span className="font-mono">{r.tankCode}</span> · {r.fuelItemNameAr}
            </div>
          </div>
        ),
      },
      {
        key: 'opening',
        header: 'رصيد أول المدة',
        render: (r) => <span className="tabular-nums text-xs">{formatLiters(r.openingLiters)}</span>,
      },
      {
        key: 'inbound',
        header: 'وارد الصهاريج + تحويل وارد',
        render: (r) => (
          <div className="tabular-nums text-xs text-emerald-700 dark:text-emerald-400">
            <div>صهاريج: +{formatLiters(r.receiptsInLiters)}</div>
            {r.transfersInLiters > 0 ? <div>تحويل وارد: +{formatLiters(r.transfersInLiters)}</div> : null}
          </div>
        ),
      },
      {
        key: 'outbound',
        header: 'المنصرف + تحويل صادر',
        render: (r) => (
          <div className="tabular-nums text-xs text-amber-700 dark:text-amber-400">
            <div>صرف: -{formatLiters(r.dispensedOutLiters)}</div>
            {r.transfersOutLiters > 0 ? <div>تحويل صادر: -{formatLiters(r.transfersOutLiters)}</div> : null}
          </div>
        ),
      },
      {
        key: 'adj',
        header: 'صافي التسويات',
        render: (r) => <span className="tabular-nums text-xs">{formatLiters(r.netAdjustmentsLiters)}</span>,
      },
      {
        key: 'closing',
        header: 'الرصيد الختامي',
        sortable: true,
        sortValue: (r) => r.closingLiters,
        render: (r) => (
          <span className="tabular-nums text-xs font-bold text-slate-900 dark:text-slate-100">
            {formatLiters(r.closingLiters)}
          </span>
        ),
      },
    ];

    if (canViewCosts) {
      cols.push({
        key: 'cost',
        header: 'تكلفة الصهاريج',
        render: (r) => (
          <span className="tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100">
            {formatMoney(r.tankerReceiptsCost)}
          </span>
        ),
      });
    }
    return cols;
  }, [canViewCosts]);

  const consumerColumns = useMemo<DataTableColumn<RptFuelConsumerAnalyticsRow>[]>(() => {
    const cols: DataTableColumn<RptFuelConsumerAnalyticsRow>[] = [
      {
        key: 'cons',
        header: 'الآلية / المولد',
        sortable: true,
        sortValue: (r) => r.consumerCode,
        render: (r) => (
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">{r.consumerNameAr}</div>
            <div className="text-xs text-slate-500">
              <span className="font-mono">{r.consumerCode}</span> ·{' '}
              {FUEL_CONSUMER_TYPE_LABELS[r.consumerType]} · {r.fuelItemNameAr}
            </div>
          </div>
        ),
      },
      {
        key: 'fills',
        header: 'مرات التعبئة والكمية',
        sortable: true,
        sortValue: (r) => r.totalLitersDispensed,
        render: (r) => (
          <div className="tabular-nums text-xs">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {formatLiters(r.totalLitersDispensed)}
            </div>
            <div className="text-slate-500">{r.fillCount} عملية تعبئة</div>
          </div>
        ),
      },
      {
        key: 'meter',
        header: 'المسافة / ساعات التشغيل',
        render: (r) => (
          <div className="tabular-nums text-xs">
            <div className="font-semibold">{formatNum(r.totalMeterDelta, 1)}</div>
            <div className="text-slate-500">{FUEL_METER_TYPE_LABELS[r.meterType]}</div>
          </div>
        ),
      },
      {
        key: 'rate',
        header: 'متوسط الاستهلاك الفعلي / المتوقع',
        render: (r) => (
          <div className="tabular-nums text-xs">
            <div>
              الفعلي: <strong>{formatNum(r.avgConsumptionRate, 2)}</strong>
            </div>
            <div className="text-slate-500">المتوقع: {formatNum(r.expectedConsumptionRate, 2)}</div>
          </div>
        ),
      },
      {
        key: 'anomalies',
        header: 'حالات الشذوذ',
        render: (r) =>
          r.anomalyCount > 0 ? (
            <StatusLabel tone="error" label={`${r.anomalyCount} حالة`} />
          ) : (
            <StatusLabel tone="success" label="لا يوجد" />
          ),
      },
    ];

    if (canViewCosts) {
      cols.push({
        key: 'cost',
        header: 'التكلفة التقديرية',
        render: (r) => (
          <span className="tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100">
            {formatMoney(r.estimatedCost)}
          </span>
        ),
      });
    }
    return cols;
  }, [canViewCosts]);

  const anomalyColumns = useMemo<DataTableColumn<RptFuelAnomalyRow>[]>(
    () => [
      {
        key: 'kind',
        header: 'نوع المؤشر',
        render: (r) => (
          <StatusLabel
            tone={FUEL_ANOMALY_KIND_META[r.sourceKind].tone}
            label={FUEL_ANOMALY_KIND_META[r.sourceKind].label}
          />
        ),
      },
      {
        key: 'doc',
        header: 'المرجع والتاريخ',
        render: (r) => (
          <div className="text-xs">
            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">{r.docNumber}</div>
            <div className="text-slate-500">{r.eventDate}</div>
          </div>
        ),
      },
      {
        key: 'subject',
        header: 'الجهة / الخزان / الآلية',
        render: (r) => (
          <span className="font-medium text-slate-900 dark:text-slate-100">{r.subjectNameAr}</span>
        ),
      },
      {
        key: 'vals',
        header: 'القيمة المرصودة / المرجعية',
        render: (r) => (
          <div className="tabular-nums text-xs">
            <div>
              المرصود: <strong>{formatNum(r.metricValue, 2)}</strong>
            </div>
            <div className="text-slate-500">المرجعي: {formatNum(r.expectedValue, 2)}</div>
          </div>
        ),
      },
      {
        key: 'reason',
        header: 'السبب والتفاصيل',
        render: (r) => <span className="text-xs text-slate-600 dark:text-slate-400">{r.reasonAr}</span>,
      },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            تقارير حركة المحروقات وتحليل الاستهلاك والشذوذ
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            دفتر حركة الخزانات التفصيلي، تحليل استهلاك الآليات والمولدات، وتقرير الانحرافات وتصفير العدادات.
            {!canViewCosts ? ' (تُخفى التكاليف المالية تلقائياً حسب الصلاحية).' : ''}
          </p>
        </div>

        <FilterTabs<'ledger' | 'consumers' | 'anomalies'>
          ariaLabel="تقارير المحروقات"
          variant="bordered"
          value={tab}
          onChange={setTab}
          options={[
            {
              value: 'ledger',
              label: 'دفتر الخزانات',
              icon: <Fuel className="h-3.5 w-3.5" />,
            },
            {
              value: 'consumers',
              label: 'استهلاك الآليات',
              icon: <Gauge className="h-3.5 w-3.5" />,
            },
            {
              value: 'anomalies',
              label: `الشذوذ والفروقات (${anomalyRows.length})`,
              icon: <AlertTriangle className="h-3.5 w-3.5" />,
            },
          ]}
        />
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs sm:grid-cols-5 dark:border-slate-800 dark:bg-slate-900">
        {tab === 'ledger' ? (
          <div>
            <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">الخزان</label>
            <select
              value={tankIdFilter}
              onChange={(e) => setTankIdFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="all">جميع الخزانات</option>
              {tanks.map((t) => (
                <option key={t.tankId} value={t.tankId}>
                  {t.tankCode} — {t.tankNameAr}
                </option>
              ))}
            </select>
          </div>
        ) : tab === 'consumers' ? (
          <div>
            <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">نوع المستهلك</label>
            <select
              value={consumerTypeFilter}
              onChange={(e) => setConsumerTypeFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="all">الكل</option>
              {(Object.keys(FUEL_CONSUMER_TYPE_LABELS) as FuelConsumerType[]).map((k) => (
                <option key={k} value={k}>
                  {FUEL_CONSUMER_TYPE_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="flex items-end text-slate-500">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <BarChart3 className="h-4 w-4 text-teal-600" />
              <span>تصفية حسب الفترة الزمنية</span>
            </span>
          </div>
        )}

        <div>
          <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">من تاريخ</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">إلى تاريخ</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
        <div className="flex items-end gap-2 sm:col-span-2">
          <button
            type="button"
            onClick={() => void loadReports()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800"
          >
            <Search className="h-3.5 w-3.5" />
            <span>تحديث التقرير</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTankIdFilter('all');
              setConsumerTypeFilter('all');
              setFromDate('');
              setToDate('');
            }}
            className="rounded-lg border border-slate-200 px-3 py-2 font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            إعادة ضبط
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      ) : null}

      {tab === 'ledger' ? (
        <DataTable
          rows={ledgerRows}
          columns={ledgerColumns}
          rowKey={(r) => r.tankId}
          isLoading={loading}
          searchPlaceholder="ابحث بكود الخزان أو اسمه..."
          searchFilter={(r, q) =>
            r.tankCode.toLowerCase().includes(q) ||
            r.tankNameAr.toLowerCase().includes(q) ||
            r.fuelItemNameAr.toLowerCase().includes(q)
          }
          emptyTitle="لا توجد بيانات في دفتر الخزانات"
          emptyDescription="لا توجد خزانات أو حركات مطابقة لمعايير البحث."
        />
      ) : tab === 'consumers' ? (
        <DataTable
          rows={consumerRows}
          columns={consumerColumns}
          rowKey={(r) => r.consumerId}
          isLoading={loading}
          searchPlaceholder="ابحث بكود الآلية أو اسمها..."
          searchFilter={(r, q) =>
            r.consumerCode.toLowerCase().includes(q) ||
            r.consumerNameAr.toLowerCase().includes(q) ||
            r.fuelItemNameAr.toLowerCase().includes(q)
          }
          emptyTitle="لا توجد بيانات استهلاك للمستهلكين"
          emptyDescription="لا توجد عمليات صرف مرحلة مطابقة للفترة المحددة."
        />
      ) : (
        <DataTable
          rows={anomalyRows}
          columns={anomalyColumns}
          rowKey={(r) => `${r.sourceKind}-${r.docNumber}-${r.eventDate}-${r.subjectNameAr}-${r.metricValue ?? ''}`}
          isLoading={loading}
          searchPlaceholder="ابحث برقم المستند أو الجهة أو السبب..."
          searchFilter={(r, q) =>
            r.docNumber.toLowerCase().includes(q) ||
            r.subjectNameAr.toLowerCase().includes(q) ||
            r.reasonAr.toLowerCase().includes(q)
          }
          emptyTitle="لا توجد شذوذات أو فروقات مرصودة"
          emptyDescription="جميع معدلات الاستهلاك وقراءات الأعماق ضمن الحدود الطبيعية في الفترة المحددة."
        />
      )}
    </div>
  );
}
