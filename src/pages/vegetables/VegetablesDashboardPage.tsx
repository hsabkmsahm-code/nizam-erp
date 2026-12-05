import {
  AlertTriangle,
  ArrowLeft,
  ClipboardCheck,
  FileBarChart2,
  PackageCheck,
  Sprout,
  Trash2,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {cateringService} from '@/src/services/cateringService';
import type {
  CateringItemConfig,
  PageKey,
  ProduceDailyIntake,
  ProduceKitchenDistribution,
  ProduceSpoilageReport,
  WarehouseStockRow,
} from '@/src/types/erp';
import {
  FOOD_GROUP_LABELS,
  PHASE24_STATUS_META,
  PRODUCE_SPOILAGE_CAUSE_LABELS,
  STORAGE_TYPE_LABELS,
  formatQty,
} from '@/src/pages/catering/cateringLabels';

interface VegetablesDashboardPageProps {
  onNavigate: (page: PageKey) => void;
}

export function VegetablesDashboardPage({onNavigate}: VegetablesDashboardPageProps) {
  const {isDemoMode, canAccessPage} = useAuth();

  const [configs, setConfigs] = useState<CateringItemConfig[]>([]);
  const [intakes, setIntakes] = useState<ProduceDailyIntake[]>([]);
  const [distributions, setDistributions] = useState<ProduceKitchenDistribution[]>([]);
  const [spoilageReports, setSpoilageReports] = useState<ProduceSpoilageReport[]>([]);
  const [warehouseStock, setWarehouseStock] = useState<WarehouseStockRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [refs, cfgList, intList, distList, spList] = await Promise.all([
        cateringService.fetchSharedReferences(isDemoMode),
        cateringService.fetchItemConfigs(isDemoMode, 'vegetables'),
        cateringService.fetchProduceIntakes(isDemoMode),
        cateringService.fetchProduceDistributions(isDemoMode),
        cateringService.fetchProduceSpoilageReports(isDemoMode),
      ]);
      setWarehouseStock(refs.warehouseStock);
      setConfigs(cfgList);
      setIntakes(intList);
      setDistributions(distList);
      setSpoilageReports(spList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الخضار والفواكه.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const produceItemIds = useMemo(() => new Set(configs.map((c) => c.itemId)), [configs]);
  const configByItemId = useMemo(() => new Map(configs.map((c) => [c.itemId, c])), [configs]);

  const produceStockRows = useMemo(
    () =>
      warehouseStock.filter(
        (s) => s.warehouseType === 'vegetables' || produceItemIds.has(s.itemId),
      ),
    [produceItemIds, warehouseStock],
  );

  const stats = useMemo(() => {
    const postedIntakes = intakes.filter((i) => i.status === 'posted');
    const acceptedTotal = postedIntakes.reduce((a, b) => a + b.totalAcceptedBaseQuantity, 0);
    const rejectedTotal = postedIntakes.reduce((a, b) => a + b.totalRejectedBaseQuantity, 0);
    const postedDists = distributions.filter((d) => d.status === 'posted').length;
    const postedSpoilage = spoilageReports
      .filter((s) => s.status === 'posted')
      .reduce((a, b) => a + b.totalSpoilageBaseQuantity, 0);
    const lowStockCount = produceStockRows.filter((s) => s.isLowStock).length;
    return {
      acceptedTotal,
      rejectedTotal,
      postedDists,
      postedSpoilage,
      lowStockCount,
      totalBalance: produceStockRows.reduce((a, b) => a + b.quantityOnHand, 0),
    };
  }, [distributions, intakes, produceStockRows, spoilageReports]);

  const stockColumns = useMemo<DataTableColumn<WarehouseStockRow>[]>(
    () => [
      {
        key: 'warehouse',
        header: 'المستودع / الثلاجة',
        sortable: true,
        sortValue: (r) => r.warehouseNameAr,
        render: (r) => <span className="font-medium text-slate-900 dark:text-slate-100">{r.warehouseNameAr}</span>,
      },
      {
        key: 'item',
        header: 'الصنف',
        sortable: true,
        sortValue: (r) => r.itemNameAr,
        render: (r) => {
          const cfg = configByItemId.get(r.itemId);
          return (
            <div>
              <div className="font-medium text-slate-900 dark:text-slate-100">{r.itemNameAr}</div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono">{r.itemCode}</span>
                {cfg ? ` • ${FOOD_GROUP_LABELS[cfg.foodGroup]} • ${STORAGE_TYPE_LABELS[cfg.storageType]}` : ''}
              </div>
            </div>
          );
        },
      },
      {
        key: 'qty',
        header: 'الرصيد المتاح',
        sortable: true,
        sortValue: (r) => r.quantityOnHand,
        render: (r) => (
          <span className="tabular-nums font-semibold text-slate-900 dark:text-slate-100">
            {formatQty(r.quantityOnHand)} {r.unitNameAr}
          </span>
        ),
      },
      {
        key: 'min',
        header: 'حد الطلب الأدنى',
        render: (r) => (
          <span className="tabular-nums text-xs text-slate-600 dark:text-slate-400">
            {formatQty(r.minStockLevel)} {r.unitNameAr}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'الحالة',
        render: (r) =>
          r.isLowStock ? (
            <StatusLabel tone="warning" label="منخفض" />
          ) : (
            <StatusLabel tone="success" label="متوفر" />
          ),
      },
    ],
    [configByItemId],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            إدارة الخضار والفواكه الطازجة
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            الاستلام والفرز اليومي، التوزيع على أقسام المطبخ، وتوثيق التالف والهالك وتقارير الحركة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canAccessPage('vegetables_intakes') ? (
            <button
              type="button"
              onClick={() => onNavigate('vegetables_intakes')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              <span>الاستلام والفرز اليومي</span>
            </button>
          ) : null}
          {canAccessPage('vegetables_distributions') ? (
            <button
              type="button"
              onClick={() => onNavigate('vegetables_distributions')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <PackageCheck className="h-3.5 w-3.5" />
              <span>التوزيع على المطبخ</span>
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>إجمالي الرصيد المتاح</span>
            <Sprout className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {formatQty(stats.totalBalance)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            تنبيهات النقص: {stats.lowStockCount}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>الوارد المقبول مقابل المرفوض</span>
            <ClipboardCheck className="h-4 w-4 text-teal-600" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {formatQty(stats.acceptedTotal)}
          </p>
          <p className="mt-1 tabular-nums text-xs text-red-600 dark:text-red-400">
            مرفوض عند الفرز: {formatQty(stats.rejectedTotal)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>محاضر التوزيع المرحلة</span>
            <PackageCheck className="h-4 w-4 text-teal-600" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {stats.postedDists}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            إجمالي السجلات: {distributions.length}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>التالف والهالك المرحّل</span>
            <Trash2 className="h-4 w-4 text-red-600" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-red-600 dark:text-red-400">
            {formatQty(stats.postedSpoilage)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            عدد المحاضر: {spoilageReports.length}
          </p>
        </div>
      </div>

      <DataTable
        rows={produceStockRows}
        columns={stockColumns}
        rowKey={(r) => r.id}
        isLoading={loading}
        searchPlaceholder="ابحث في أرصدة الخضار والفواكه..."
        searchFilter={(r, q) =>
          r.itemCode.toLowerCase().includes(q) ||
          r.itemNameAr.toLowerCase().includes(q) ||
          r.warehouseNameAr.toLowerCase().includes(q)
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              أحدث محاضر الاستلام والفرز
            </h2>
            {canAccessPage('vegetables_intakes') ? (
              <button
                type="button"
                onClick={() => onNavigate('vegetables_intakes')}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
              >
                <span>عرض الكل</span>
                <ArrowLeft className="h-3 w-3" />
              </button>
            ) : null}
          </div>
          {intakes.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">لا توجد محاضر استلام وفرز بعد.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {intakes.slice(0, 5).map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                  <div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {item.intakeNumber}
                    </div>
                    <div className="mt-0.5 text-slate-500">
                      {item.supplierName} • مقبول: {formatQty(item.totalAcceptedBaseQuantity)} / مرفوض:{' '}
                      {formatQty(item.totalRejectedBaseQuantity)}
                    </div>
                  </div>
                  <StatusLabel
                    tone={PHASE24_STATUS_META[item.status].tone}
                    label={PHASE24_STATUS_META[item.status].label}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              أحدث محاضر التالف والهالك
            </h2>
            <div className="flex items-center gap-3">
              {canAccessPage('vegetables_spoilage') ? (
                <button
                  type="button"
                  onClick={() => onNavigate('vegetables_spoilage')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
                >
                  <span>التالف والهالك</span>
                  <ArrowLeft className="h-3 w-3" />
                </button>
              ) : null}
              {canAccessPage('vegetables_reports') ? (
                <button
                  type="button"
                  onClick={() => onNavigate('vegetables_reports')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:underline dark:text-slate-400"
                >
                  <FileBarChart2 className="h-3.5 w-3.5" />
                  <span>التقارير</span>
                </button>
              ) : null}
            </div>
          </div>
          {spoilageReports.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">لا توجد محاضر تالف وهالك بعد.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {spoilageReports.slice(0, 5).map((sp) => (
                <div key={sp.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                  <div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {sp.spoilageNumber}
                    </div>
                    <div className="mt-0.5 text-slate-500">
                      {PRODUCE_SPOILAGE_CAUSE_LABELS[sp.spoilageCause]} • الكمية:{' '}
                      {formatQty(sp.totalSpoilageBaseQuantity)}
                    </div>
                  </div>
                  <StatusLabel
                    tone={PHASE24_STATUS_META[sp.status].tone}
                    label={PHASE24_STATUS_META[sp.status].label}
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
