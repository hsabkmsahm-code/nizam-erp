import {RefreshCw} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {useAuth} from '@/src/contexts/AuthContext';
import {cateringService, type Phase24SharedReferences} from '@/src/services/cateringService';
import type {RptProduceOperationsRow} from '@/src/types/erp';
import {formatMoney, formatQty} from '@/src/pages/catering/cateringLabels';

export function ProduceReportsPage() {
  const {user, isDemoMode} = useAuth();
  const canSeeCost = user?.roleCode === 'admin' || user?.roleCode === 'accountant';

  const [refs, setRefs] = useState<Phase24SharedReferences>({
    warehouses: [],
    items: [],
    units: [],
    courses: [],
    batches: [],
    warehouseStock: [],
  });
  const [rows, setRows] = useState<RptProduceOperationsRow[]>([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [itemId, setItemId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const [shared, rpt] = await Promise.all([
        cateringService.fetchSharedReferences(isDemoMode),
        cateringService.fetchProduceReport(
          isDemoMode,
          {
            warehouseId: warehouseId || undefined,
            itemId: itemId || undefined,
            fromDate: fromDate || undefined,
            toDate: toDate || undefined,
          },
          user.roleCode,
        ),
      ]);
      setRefs(shared);
      setRows(rpt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل تقارير الخضار والفواكه.');
    } finally {
      setLoading(false);
    }
  }, [fromDate, isDemoMode, itemId, toDate, user, warehouseId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const totals = useMemo(() => {
    return rows.reduce(
      (acc, r) => ({
        accepted: acc.accepted + r.acceptedQuantity,
        rejected: acc.rejected + r.rejectedQuantity,
        distributed: acc.distributed + r.distributedQuantity,
        spoilage: acc.spoilage + r.warehouseSpoilageQuantity + r.kitchenWastageQuantity,
        balance: acc.balance + r.currentWarehouseBalance,
        cost: acc.cost + (r.acceptedTotalCost ?? 0),
      }),
      {accepted: 0, rejected: 0, distributed: 0, spoilage: 0, balance: 0, cost: 0},
    );
  }, [rows]);

  const columns = useMemo<DataTableColumn<RptProduceOperationsRow>[]>(() => {
    const base: DataTableColumn<RptProduceOperationsRow>[] = [
      {
        key: 'item',
        header: 'الصنف',
        sortable: true,
        sortValue: (r) => r.itemNameAr,
        render: (r) => (
          <div>
            <div className="font-medium text-slate-900 dark:text-slate-100">{r.itemNameAr}</div>
            <div className="font-mono text-xs text-slate-500">
              {r.itemCode} • {r.baseUnitNameAr}
            </div>
          </div>
        ),
      },
      {
        key: 'received',
        header: 'المستلم الكلي',
        render: (r) => <span className="tabular-nums">{formatQty(r.receivedQuantity)}</span>,
      },
      {
        key: 'accepted',
        header: 'المقبول',
        sortable: true,
        sortValue: (r) => r.acceptedQuantity,
        render: (r) => (
          <span className="tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
            {formatQty(r.acceptedQuantity)}
          </span>
        ),
      },
      {
        key: 'rejected',
        header: 'المرفوض',
        render: (r) => (
          <span className="tabular-nums text-red-600 dark:text-red-400">
            {formatQty(r.rejectedQuantity)}
          </span>
        ),
      },
      {
        key: 'distributed',
        header: 'الموزع للمطبخ',
        render: (r) => <span className="tabular-nums">{formatQty(r.distributedQuantity)}</span>,
      },
      {
        key: 'consumed',
        header: 'المستهلك',
        render: (r) => <span className="tabular-nums">{formatQty(r.consumedQuantity)}</span>,
      },
      {
        key: 'whSpoil',
        header: 'تلف المستودع',
        render: (r) => (
          <span className="tabular-nums text-red-600 dark:text-red-400">
            {formatQty(r.warehouseSpoilageQuantity)}
          </span>
        ),
      },
      {
        key: 'kitSpoil',
        header: 'هالك المطبخ',
        render: (r) => (
          <span className="tabular-nums text-amber-700 dark:text-amber-400">
            {formatQty(r.kitchenWastageQuantity)}
          </span>
        ),
      },
      {
        key: 'balance',
        header: 'الرصيد المتاح حالياً',
        sortable: true,
        sortValue: (r) => r.currentWarehouseBalance,
        render: (r) => (
          <span className="tabular-nums font-semibold text-slate-900 dark:text-slate-100">
            {formatQty(r.currentWarehouseBalance)}
          </span>
        ),
      },
    ];

    if (canSeeCost) {
      base.push({
        key: 'cost',
        header: 'تكلفة المقبول',
        render: (r) => (
          <span className="tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100">
            {formatMoney(r.acceptedTotalCost)}
          </span>
        ),
      });
    }

    return base;
  }, [canSeeCost]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            تقارير الخضار والفواكه (الوارد والفرز والتوزيع والتالف)
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            ملخص شامل لحركة الخضار والفواكه منذ الاستلام والفرز وحتى التوزيع والهالك والرصيد المتبقي.
            {!canSeeCost ? ' (التكاليف المالية مخفية وفق صلاحيات مدير المستودعات).' : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>تحديث التقرير</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">المستودع / الثلاجة</label>
          <select
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="">كافة مستودعات الخضار</option>
            {refs.warehouses
              .filter((w) => w.warehouseType === 'vegetables' || w.warehouseType === 'general')
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {w.nameAr}
                </option>
              ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الصنف</label>
          <select
            value={itemId}
            onChange={(e) => setItemId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="">كافة الأصناف</option>
            {refs.items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.nameAr}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">من تاريخ</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">إلى تاريخ</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-6">
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">المقبول</div>
          <div className="mt-1 tabular-nums text-lg font-bold text-emerald-700 dark:text-emerald-400">
            {formatQty(totals.accepted)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">المرفوض</div>
          <div className="mt-1 tabular-nums text-lg font-bold text-red-600 dark:text-red-400">
            {formatQty(totals.rejected)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">الموزع للمطبخ</div>
          <div className="mt-1 tabular-nums text-lg font-bold text-slate-900 dark:text-slate-100">
            {formatQty(totals.distributed)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">إجمالي التالف والهالك</div>
          <div className="mt-1 tabular-nums text-lg font-bold text-red-600 dark:text-red-400">
            {formatQty(totals.spoilage)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">الرصيد المتاح</div>
          <div className="mt-1 tabular-nums text-lg font-bold text-slate-900 dark:text-slate-100">
            {formatQty(totals.balance)}
          </div>
        </div>
        {canSeeCost ? (
          <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500">تكلفة المقبول</div>
            <div className="mt-1 tabular-nums text-lg font-bold text-slate-900 dark:text-slate-100">
              {formatMoney(totals.cost)}
            </div>
          </div>
        ) : null}
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      ) : null}

      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.itemId}
        isLoading={loading}
        searchPlaceholder="ابحث بالكود أو اسم الصنف..."
        searchFilter={(r, q) =>
          r.itemCode.toLowerCase().includes(q) || r.itemNameAr.toLowerCase().includes(q)
        }
      />
    </div>
  );
}
