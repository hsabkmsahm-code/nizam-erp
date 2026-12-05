import {
  AlertTriangle,
  ArrowLeft,
  ChefHat,
  ClipboardList,
  FileBarChart2,
  FileText,
  Package,
  UtensilsCrossed,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {cateringService} from '@/src/services/cateringService';
import type {
  CateringConsumptionLog,
  CateringItemConfig,
  CateringMealPlan,
  CateringSupplyRequest,
  PageKey,
  WarehouseStockRow,
} from '@/src/types/erp';
import {
  FOOD_GROUP_LABELS,
  PHASE24_STATUS_META,
  REQUEST_STATUS_META,
  STORAGE_TYPE_LABELS,
  formatQty,
} from './cateringLabels';

interface CateringDashboardPageProps {
  onNavigate: (page: PageKey) => void;
}

export function CateringDashboardPage({onNavigate}: CateringDashboardPageProps) {
  const {isDemoMode, canAccessPage} = useAuth();

  const [configs, setConfigs] = useState<CateringItemConfig[]>([]);
  const [mealPlans, setMealPlans] = useState<CateringMealPlan[]>([]);
  const [requests, setRequests] = useState<CateringSupplyRequest[]>([]);
  const [consumptionLogs, setConsumptionLogs] = useState<CateringConsumptionLog[]>([]);
  const [warehouseStock, setWarehouseStock] = useState<WarehouseStockRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [refs, cfgList, planList, reqList, consList] = await Promise.all([
        cateringService.fetchSharedReferences(isDemoMode),
        cateringService.fetchItemConfigs(isDemoMode, 'catering'),
        cateringService.fetchMealPlans(isDemoMode),
        cateringService.fetchSupplyRequests(isDemoMode),
        cateringService.fetchConsumptionLogs(isDemoMode),
      ]);
      setWarehouseStock(refs.warehouseStock);
      setConfigs(cfgList);
      setMealPlans(planList);
      setRequests(reqList);
      setConsumptionLogs(consList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات التموين الغذائي.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const cateringItemIds = useMemo(() => new Set(configs.map((c) => c.itemId)), [configs]);
  const configByItemId = useMemo(() => new Map(configs.map((c) => [c.itemId, c])), [configs]);

  const cateringStockRows = useMemo(
    () =>
      warehouseStock.filter(
        (s) => s.warehouseType === 'catering' || cateringItemIds.has(s.itemId),
      ),
    [cateringItemIds, warehouseStock],
  );

  const stats = useMemo(() => {
    const activePlans = mealPlans.filter((p) => p.status === 'active').length;
    const pendingRequests = requests.filter((r) => r.status === 'pending_approval').length;
    const approvedAwaitingIssue = requests.filter(
      (r) => r.status === 'approved' && !r.linkedStockIssueId,
    ).length;
    const postedConsumptions = consumptionLogs.filter((c) => c.status === 'posted').length;
    const lowStockCount = cateringStockRows.filter((s) => s.isLowStock).length;
    return {
      configuredItems: configs.filter((c) => c.isActive).length,
      activePlans,
      pendingRequests,
      approvedAwaitingIssue,
      postedConsumptions,
      lowStockCount,
    };
  }, [cateringStockRows, configs, consumptionLogs, mealPlans, requests]);

  const stockColumns = useMemo<DataTableColumn<WarehouseStockRow>[]>(
    () => [
      {
        key: 'warehouse',
        header: 'المستودع',
        sortable: true,
        sortValue: (r) => r.warehouseNameAr,
        render: (r) => <span className="font-medium text-slate-900 dark:text-slate-100">{r.warehouseNameAr}</span>,
      },
      {
        key: 'item',
        header: 'الصنف الغذائي',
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
        sortable: true,
        sortValue: (r) => r.minStockLevel,
        render: (r) => (
          <span className="tabular-nums text-xs text-slate-600 dark:text-slate-400">
            {formatQty(r.minStockLevel)} {r.unitNameAr}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'حالة الرصيد',
        render: (r) =>
          r.isLowStock ? (
            <StatusLabel tone="warning" label="منخفض — يحتاج تموين" />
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
            إدارة التموين الغذائي للمعسكر
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            متابعة الأصناف الغذائية، المقررات اليومية والأسبوعية، طلبات التموين، والاستهلاك الفعلي للمطبخ.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canAccessPage('catering_catalog_plans') ? (
            <button
              type="button"
              onClick={() => onNavigate('catering_catalog_plans')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ClipboardList className="h-3.5 w-3.5" />
              <span>المقررات وحاسبة الاحتياجات</span>
            </button>
          ) : null}
          {canAccessPage('catering_requests') ? (
            <button
              type="button"
              onClick={() => onNavigate('catering_requests')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>طلبات التموين الغذائي</span>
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
            <span>الأصناف الغذائية المفعلة</span>
            <Package className="h-4 w-4 text-teal-600" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {stats.configuredItems}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            المقررات النشطة: {stats.activePlans}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>طلبات بانتظار الاعتماد</span>
            <FileText className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {stats.pendingRequests}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            معتمدة بانتظار سند الصرف: {stats.approvedAwaitingIssue}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>محاضر الاستهلاك المرحلة</span>
            <ChefHat className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {stats.postedConsumptions}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            إجمالي السجلات: {consumptionLogs.length}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>تنبيهات نقص المخزون</span>
            <UtensilsCrossed className="h-4 w-4 text-red-600" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {stats.lowStockCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            من أصل {cateringStockRows.length} رصيد صنف/مستودع
          </p>
        </div>
      </div>

      <DataTable
        rows={cateringStockRows}
        columns={stockColumns}
        rowKey={(r) => r.id}
        isLoading={loading}
        searchPlaceholder="ابحث بالكود أو اسم الصنف أو المستودع..."
        searchFilter={(r, q) =>
          r.itemCode.toLowerCase().includes(q) ||
          r.itemNameAr.toLowerCase().includes(q) ||
          r.warehouseNameAr.toLowerCase().includes(q)
        }
        emptyTitle="لا توجد أرصدة أصناف غذائية"
        emptyDescription="تأكد من تعريف الأصناف الغذائية ووجود مستودع تموين غذائي أو استلام مخزني مرحل."
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              أحدث طلبات التموين الغذائي
            </h2>
            {canAccessPage('catering_requests') ? (
              <button
                type="button"
                onClick={() => onNavigate('catering_requests')}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
              >
                <span>عرض الكل</span>
                <ArrowLeft className="h-3 w-3" />
              </button>
            ) : null}
          </div>
          {requests.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد طلبات تموين مسجلة بعد.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {requests.slice(0, 5).map((req) => (
                <div key={req.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                  <div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {req.requestNumber}
                    </div>
                    <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                      {req.beneficiaryName} • {req.warehouseNameAr} ({req.traineesCount} متدرب)
                    </div>
                  </div>
                  <StatusLabel
                    tone={REQUEST_STATUS_META[req.status].tone}
                    label={REQUEST_STATUS_META[req.status].label}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              أحدث محاضر الاستهلاك الفعلي للمطبخ
            </h2>
            <div className="flex items-center gap-3">
              {canAccessPage('catering_consumption') ? (
                <button
                  type="button"
                  onClick={() => onNavigate('catering_consumption')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
                >
                  <span>الاستهلاك</span>
                  <ArrowLeft className="h-3 w-3" />
                </button>
              ) : null}
              {canAccessPage('catering_reports') ? (
                <button
                  type="button"
                  onClick={() => onNavigate('catering_reports')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:underline dark:text-slate-400"
                >
                  <FileBarChart2 className="h-3.5 w-3.5" />
                  <span>التقارير</span>
                </button>
              ) : null}
            </div>
          </div>
          {consumptionLogs.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد محاضر استهلاك مسجلة بعد.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {consumptionLogs.slice(0, 5).map((log) => (
                <div key={log.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                  <div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {log.consumptionNumber}
                    </div>
                    <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                      {log.consumptionDate} • سند صرف {log.stockIssueNumber} • {log.traineesFedCount} متدرب
                    </div>
                  </div>
                  <StatusLabel
                    tone={PHASE24_STATUS_META[log.status].tone}
                    label={PHASE24_STATUS_META[log.status].label}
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
