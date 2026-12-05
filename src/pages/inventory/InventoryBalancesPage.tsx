import {AlertTriangle, Lock, Package, RefreshCw, Warehouse as WarehouseIcon} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {inventoryService} from '@/src/services/inventoryService';
import type {LowStockAlert, PageKey, Warehouse, WarehouseStockRow} from '@/src/types/erp';

interface InventoryBalancesPageProps {
  onNavigate?: (page: PageKey) => void;
}

const WAREHOUSE_TYPE_LABELS: Record<Warehouse['warehouseType'], string> = {
  general: 'عام / مركزي',
  catering: 'تموين وإعاشة',
  missions: 'مهمات وتجهيزات',
  vegetables: 'خضار وطازج',
  fuel: 'محروقات',
  maintenance: 'صيانة وإسكان',
};

function formatQty(val: number): string {
  return val.toLocaleString('en-US', {maximumFractionDigits: 4});
}

export function InventoryBalancesPage({onNavigate}: InventoryBalancesPageProps) {
  const {isDemoMode, canAccessPage} = useAuth();

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [stockRows, setStockRows] = useState<WarehouseStockRow[]>([]);
  const [alerts, setAlerts] = useState<LowStockAlert[]>([]);
  const [itemsCount, setItemsCount] = useState<number>(0);

  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>('');
  const [alertFilter, setAlertFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [whList, stockList, alertList, itemList] = await Promise.all([
        inventoryService.fetchWarehouses(isDemoMode),
        inventoryService.fetchWarehouseStock(isDemoMode, selectedWarehouseId || undefined),
        inventoryService.fetchLowStockAlerts(isDemoMode, selectedWarehouseId || undefined),
        inventoryService.fetchItems(isDemoMode),
      ]);
      setWarehouses(whList);
      setStockRows(stockList);
      setAlerts(alertList);
      setItemsCount(itemList.filter((i) => i.isActive).length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل أرصدة المخازن والتنبيهات.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode, selectedWarehouseId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredStock = useMemo(() => {
    if (alertFilter === 'low') return stockRows.filter((r) => r.isLowStock);
    if (alertFilter === 'normal') return stockRows.filter((r) => !r.isLowStock);
    return stockRows;
  }, [alertFilter, stockRows]);

  const columns: DataTableColumn<WarehouseStockRow>[] = [
    {
      key: 'itemCode',
      header: 'رمز الصنف',
      sortable: true,
      sortValue: (row) => row.itemCode,
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
          {row.itemCode}
        </span>
      ),
    },
    {
      key: 'itemName',
      header: 'اسم الصنف',
      sortable: true,
      sortValue: (row) => row.itemNameAr,
      render: (row) => (
        <div>
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{row.itemNameAr}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{row.categoryNameAr || '—'}</p>
        </div>
      ),
    },
    {
      key: 'warehouse',
      header: 'المستودع',
      sortable: true,
      sortValue: (row) => row.warehouseNameAr,
      render: (row) => (
        <div>
          <p className="text-xs font-medium text-slate-800 dark:text-slate-200">{row.warehouseNameAr}</p>
          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {row.warehouseCode} · {WAREHOUSE_TYPE_LABELS[row.warehouseType]}
          </p>
        </div>
      ),
    },
    {
      key: 'quantityOnHand',
      header: 'الرصيد المتاح',
      sortable: true,
      sortValue: (row) => row.quantityOnHand,
      align: 'end',
      render: (row) => (
        <span className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
          {formatQty(row.quantityOnHand)} <span className="text-xs font-normal text-slate-500">{row.unitNameAr}</span>
        </span>
      ),
    },
    {
      key: 'minStockLevel',
      header: 'الحد الأدنى',
      sortable: true,
      sortValue: (row) => row.minStockLevel,
      align: 'end',
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
          {row.minStockLevel > 0 ? formatQty(row.minStockLevel) : 'غير محدد'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'حالة الرصيد',
      render: (row) =>
        row.isLowStock ? (
          <StatusLabel tone="warning" label="دون الحد الأدنى" />
        ) : (
          <StatusLabel tone="success" label="متوفر" />
        ),
    },
  ];

  const activeWarehousesCount = warehouses.filter((w) => w.isActive).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Lock className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            <span>أرصدة للقراءة فقط — تتحدث ذرياً عند ترحيل سندات الاستلام المعتمدة</span>
          </div>
          <h1 className="mt-1 text-lg font-bold text-slate-900 dark:text-slate-100">
            أرصدة المخازن والتنبيهات
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>تحديث</span>
          </button>
          {onNavigate && canAccessPage('stock_receipts') ? (
            <button
              type="button"
              onClick={() => onNavigate('stock_receipts')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <span>سندات الاستلام المخزني</span>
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

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="ملخص المخزون">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>المستودعات النشطة</span>
            <WarehouseIcon className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          </div>
          <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {activeWarehousesCount}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>الأصناف النشطة بالدليل</span>
            <Package className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          </div>
          <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {itemsCount}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>سجلات الأرصدة الحالية</span>
            <Lock className="h-4 w-4 text-slate-400" />
          </div>
          <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {stockRows.length}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>تنبيهات الحد الأدنى</span>
            <AlertTriangle
              className={`h-4 w-4 ${alerts.length > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600'}`}
            />
          </div>
          <p
            className={`mt-3 font-mono text-2xl font-bold tabular-nums ${
              alerts.length > 0
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {alerts.length}
          </p>
        </div>
      </section>

      {alerts.length > 0 ? (
        <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-5 dark:border-amber-900/50 dark:bg-amber-950/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" />
              <h2 className="text-sm font-bold text-amber-950 dark:text-amber-200">
                تنبيهات نقص المخزون (الرصيد عند الحد الأدنى أو دونه)
              </h2>
            </div>
            <span className="tabular-nums text-xs font-semibold text-amber-800 dark:text-amber-300">
              {alerts.length} أصناف بحاجة للتوريد
            </span>
          </div>

          <div className="mt-3 overflow-x-auto rounded-lg border border-amber-200 bg-white dark:border-amber-900/40 dark:bg-slate-900">
            <table className="w-full border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-amber-100 bg-amber-50/50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  <th className="px-3 py-2.5">المستودع</th>
                  <th className="px-3 py-2.5">رمز الصنف</th>
                  <th className="px-3 py-2.5">الصنف</th>
                  <th className="px-3 py-2.5 text-left">الرصيد الحالي</th>
                  <th className="px-3 py-2.5 text-left">الحد الأدنى</th>
                  <th className="px-3 py-2.5 text-left">العجز المطلوب</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {alerts.map((al) => (
                  <tr key={`${al.warehouseId}-${al.itemId}`}>
                    <td className="px-3 py-2.5 font-medium text-slate-800 dark:text-slate-200">
                      {al.warehouseNameAr}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-slate-400">
                      {al.itemCode}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                      {al.itemNameAr}
                    </td>
                    <td className="px-3 py-2.5 text-left font-mono font-bold tabular-nums text-amber-700 dark:text-amber-400">
                      {formatQty(al.quantityOnHand)} {al.unitNameAr}
                    </td>
                    <td className="px-3 py-2.5 text-left font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {formatQty(al.minStockLevel)} {al.unitNameAr}
                    </td>
                    <td className="px-3 py-2.5 text-left font-mono font-bold tabular-nums text-red-700 dark:text-red-400">
                      {formatQty(al.shortageQuantity)} {al.unitNameAr}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <DataTable
        rows={filteredStock}
        columns={columns}
        rowKey={(row) => row.id}
        isLoading={loading}
        searchPlaceholder="ابحث برمز الصنف أو اسمه أو المستودع..."
        searchFilter={(row, q) =>
          row.itemCode.toLowerCase().includes(q) ||
          row.itemNameAr.toLowerCase().includes(q) ||
          row.warehouseNameAr.toLowerCase().includes(q) ||
          row.categoryNameAr.toLowerCase().includes(q)
        }
        filterValue={alertFilter}
        onFilterChange={setAlertFilter}
        filterOptions={[
          {value: 'all', label: 'كل الأرصدة'},
          {value: 'low', label: 'دون الحد الأدنى'},
          {value: 'normal', label: 'رصيد طبيعي'},
        ]}
        toolbarExtra={
          <select
            value={selectedWarehouseId}
            onChange={(e) => setSelectedWarehouseId(e.target.value)}
            aria-label="تصفية حسب المستودع"
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="">جميع المستودعات</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.nameAr}
              </option>
            ))}
          </select>
        }
        emptyTitle="لا توجد أرصدة مخزنية مسجلة"
        emptyDescription="تظهر أرصدة الأصناف في المستودعات تلقائياً فور اعتماد وترحيل أول سند استلام مخزني."
      />
    </div>
  );
}
