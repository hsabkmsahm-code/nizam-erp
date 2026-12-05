import {Download, Lock, RefreshCw} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {inventoryService} from '@/src/services/inventoryService';
import type {InventoryItem, StockMovement, StockMovementType, Warehouse} from '@/src/types/erp';

const MOVEMENT_TYPE_LABELS: Record<StockMovementType, string> = {
  receipt_in: 'استلام وارد',
  issue_out: 'صرف مخزني',
  transfer_in: 'تحويل وارد',
  transfer_out: 'تحويل صادر',
  adjustment_in: 'تسوية زيادة',
  adjustment_out: 'تسوية عجز',
  return_in: 'مرتجع وارد',
};

function formatQty(val: number): string {
  return val.toLocaleString('en-US', {maximumFractionDigits: 4});
}

function formatCost(val: number | null): string {
  if (val === null) return 'غير مسعّر';
  return `${val.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 4})} ر.س`;
}

export function StockMovementsPage() {
  const {isDemoMode} = useAuth();
  const {pushToast} = useToast();

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [itemFilter, setItemFilter] = useState('');
  const [movementTypeFilter, setMovementTypeFilter] = useState<StockMovementType | ''>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [whList, itemList, movList] = await Promise.all([
        inventoryService.fetchWarehouses(isDemoMode),
        inventoryService.fetchItems(isDemoMode),
        inventoryService.fetchStockMovements(isDemoMode, {
          warehouseId: warehouseFilter || undefined,
          itemId: itemFilter || undefined,
          movementType: movementTypeFilter || undefined,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
        }),
      ]);
      setWarehouses(whList);
      setItems(itemList);
      setMovements(movList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل دفتر الحركات المخزنية.');
    } finally {
      setLoading(false);
    }
  }, [fromDate, isDemoMode, itemFilter, movementTypeFilter, toDate, warehouseFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleExportCsv = () => {
    try {
      const header = [
        'رقم الحركة',
        'التاريخ',
        'نوع الحركة',
        'رقم المستند',
        'المستودع',
        'رمز الصنف',
        'اسم الصنف',
        'الرصيد قبل الحركة',
        'الكمية',
        'الوحدة',
        'الرصيد بعد الحركة',
        'سعر الوحدة',
        'إجمالي التكلفة',
        'المنفذ',
      ];
      const lines = [
        header.join(','),
        ...movements.map((m) =>
          [
            m.movementNumber,
            m.movementDate,
            `"${MOVEMENT_TYPE_LABELS[m.movementType]}"`,
            m.documentNumber,
            `"${m.warehouseNameAr.replace(/"/g, '""')}"`,
            m.itemCode,
            `"${m.itemNameAr.replace(/"/g, '""')}"`,
            m.balanceBefore ?? '',
            m.signedQuantity,
            `"${m.unitNameAr}"`,
            m.balanceAfter,
            m.unitCost ?? '',
            m.totalCost ?? '',
            `"${m.createdByName.replace(/"/g, '""')}"`,
          ].join(','),
        ),
      ];
      const blob = new Blob([`\uFEFF${lines.join('\n')}`], {type: 'text/csv;charset=utf-8;'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nizam-stock-movements-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast({type: 'success', title: 'تم تصدير دفتر الحركات بصيغة CSV'});
    } catch {
      pushToast({type: 'error', title: 'تعذر تصدير الملف'});
    }
  };

  const columns: DataTableColumn<StockMovement>[] = [
    {
      key: 'movementNumber',
      header: 'رقم الحركة',
      sortable: true,
      sortValue: (r) => r.movementNumber,
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
          {r.movementNumber}
        </span>
      ),
    },
    {
      key: 'movementDate',
      header: 'التاريخ',
      sortable: true,
      sortValue: (r) => r.movementDate,
      render: (r) => <span className="font-mono text-xs">{r.movementDate}</span>,
    },
    {
      key: 'type',
      header: 'نوع الحركة والمستند',
      render: (r) => (
        <div>
          <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
            {MOVEMENT_TYPE_LABELS[r.movementType]}
          </p>
          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{r.documentNumber}</p>
        </div>
      ),
    },
    {
      key: 'warehouse',
      header: 'المستودع',
      render: (r) => (
        <div>
          <p className="text-xs font-medium text-slate-800 dark:text-slate-200">{r.warehouseNameAr}</p>
          <p className="font-mono text-[11px] text-slate-500">{r.warehouseCode}</p>
        </div>
      ),
    },
    {
      key: 'item',
      header: 'الصنف',
      render: (r) => (
        <div>
          <p className="text-xs font-medium text-slate-900 dark:text-slate-100">{r.itemNameAr}</p>
          <p className="font-mono text-[11px] text-slate-500">{r.itemCode}</p>
        </div>
      ),
    },
    {
      key: 'balanceBefore',
      header: 'الرصيد السابق',
      align: 'end',
      render: (r) => (
        <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
          {r.balanceBefore !== null ? `${formatQty(r.balanceBefore)} ${r.unitNameAr}` : '—'}
        </span>
      ),
    },
    {
      key: 'quantity',
      header: 'التغير في الكمية',
      align: 'end',
      render: (r) => (
        <span
          dir="ltr"
          className={`font-mono text-xs font-bold tabular-nums ${
            r.signedQuantity > 0
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-red-700 dark:text-red-400'
          }`}
        >
          {r.signedQuantity > 0 ? `+${formatQty(r.signedQuantity)}` : formatQty(r.signedQuantity)} {r.unitNameAr}
        </span>
      ),
    },
    {
      key: 'balanceAfter',
      header: 'الرصيد اللاحق',
      align: 'end',
      render: (r) => (
        <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
          {formatQty(r.balanceAfter)} {r.unitNameAr}
        </span>
      ),
    },
    {
      key: 'totalCost',
      header: 'التكلفة',
      align: 'end',
      render: (r) => (
        <span
          className={`font-mono text-xs tabular-nums ${
            r.totalCost === null
              ? 'text-slate-400 dark:text-slate-500'
              : 'text-slate-800 dark:text-slate-200'
          }`}
        >
          {formatCost(r.totalCost)}
        </span>
      ),
    },
    {
      key: 'actor',
      header: 'المنفذ',
      render: (r) => <span className="text-xs text-slate-600 dark:text-slate-400">{r.createdByName || '—'}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Lock className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            <span>سجل تاريخي ثابت غير قابل للتعديل أو الحذف</span>
          </div>
          <h1 className="mt-1 text-lg font-bold text-slate-900 dark:text-slate-100">
            دفتر الحركات المخزنية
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
          <button
            type="button"
            disabled={movements.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
          >
            <Download className="h-3.5 w-3.5" />
            <span>تصدير CSV</span>
          </button>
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

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
            المستودع
          </label>
          <select
            value={warehouseFilter}
            onChange={(e) => setWarehouseFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="">جميع المستودعات</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.nameAr}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
            نوع الحركة
          </label>
          <select
            value={movementTypeFilter}
            onChange={(e) => setMovementTypeFilter(e.target.value as StockMovementType | '')}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="">جميع الحركات</option>
            {(Object.keys(MOVEMENT_TYPE_LABELS) as StockMovementType[]).map((mt) => (
              <option key={mt} value={mt}>
                {MOVEMENT_TYPE_LABELS[mt]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
            الصنف
          </label>
          <select
            value={itemFilter}
            onChange={(e) => setItemFilter(e.target.value)}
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
            {(warehouseFilter || movementTypeFilter || itemFilter || fromDate || toDate) ? (
              <button
                type="button"
                onClick={() => {
                  setWarehouseFilter('');
                  setMovementTypeFilter('');
                  setItemFilter('');
                  setFromDate('');
                  setToDate('');
                }}
                className="shrink-0 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                مسح
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <DataTable
        rows={movements}
        columns={columns}
        rowKey={(r) => r.id}
        isLoading={loading}
        searchPlaceholder="ابحث برقم الحركة أو المستند أو الصنف أو المستودع..."
        searchFilter={(r, q) =>
          r.movementNumber.toLowerCase().includes(q) ||
          r.documentNumber.toLowerCase().includes(q) ||
          r.itemCode.toLowerCase().includes(q) ||
          r.itemNameAr.toLowerCase().includes(q) ||
          r.warehouseNameAr.toLowerCase().includes(q) ||
          r.createdByName.toLowerCase().includes(q)
        }
        emptyTitle="لا توجد حركات مخزنية مسجلة"
        emptyDescription="تُنشأ الحركات المخزنية تلقائياً وبشكل غير قابل للتعديل عند ترحيل سندات الاستلام والصرف والتحويل وتسويات الجرد المعتمدة."
      />
    </div>
  );
}
