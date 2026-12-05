import {RefreshCw} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {useAuth} from '@/src/contexts/AuthContext';
import {cateringService, type Phase24SharedReferences} from '@/src/services/cateringService';
import type {RptCateringConsumptionRow} from '@/src/types/erp';
import {formatMoney, formatQty} from './cateringLabels';

export function CateringReportsPage() {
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
  const [rows, setRows] = useState<RptCateringConsumptionRow[]>([]);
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
        cateringService.fetchCateringReport(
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
      setError(err instanceof Error ? err.message : 'تعذر تحميل تقرير التموين الغذائي.');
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
        planned: acc.planned + r.plannedQuantity,
        issued: acc.issued + r.issuedQuantity,
        consumed: acc.consumed + r.actualConsumedQuantity,
        wastage: acc.wastage + r.kitchenWastageQuantity,
        cost: acc.cost + (r.estimatedConsumedCost ?? 0),
      }),
      {planned: 0, issued: 0, consumed: 0, wastage: 0, cost: 0},
    );
  }, [rows]);

  const columns = useMemo<DataTableColumn<RptCateringConsumptionRow>[]>(() => {
    const base: DataTableColumn<RptCateringConsumptionRow>[] = [
      {
        key: 'item',
        header: 'الصنف الغذائي',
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
        key: 'planned',
        header: 'المخطط',
        sortable: true,
        sortValue: (r) => r.plannedQuantity,
        render: (r) => <span className="tabular-nums">{formatQty(r.plannedQuantity)}</span>,
      },
      {
        key: 'requested',
        header: 'المطلوب المعتمد',
        sortable: true,
        sortValue: (r) => r.requestedQuantity,
        render: (r) => <span className="tabular-nums">{formatQty(r.requestedQuantity)}</span>,
      },
      {
        key: 'issued',
        header: 'المصروف للمطبخ',
        sortable: true,
        sortValue: (r) => r.issuedQuantity,
        render: (r) => <span className="tabular-nums font-semibold">{formatQty(r.issuedQuantity)}</span>,
      },
      {
        key: 'consumed',
        header: 'المستهلك الفعلي',
        sortable: true,
        sortValue: (r) => r.actualConsumedQuantity,
        render: (r) => (
          <span className="tabular-nums font-semibold text-teal-700 dark:text-teal-400">
            {formatQty(r.actualConsumedQuantity)}
          </span>
        ),
      },
      {
        key: 'remaining',
        header: 'المتبقي بالمطبخ',
        render: (r) => <span className="tabular-nums">{formatQty(r.kitchenRemainingQuantity)}</span>,
      },
      {
        key: 'wastage',
        header: 'الهالك',
        render: (r) => (
          <span className="tabular-nums text-red-600 dark:text-red-400">
            {formatQty(r.kitchenWastageQuantity)}
          </span>
        ),
      },
      {
        key: 'variance',
        header: 'الانحراف (وفر / عجز)',
        render: (r) =>
          r.varianceQuantity >= 0 ? (
            <span className="tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
              +{formatQty(r.varianceQuantity)}
            </span>
          ) : (
            <span className="tabular-nums font-medium text-red-600 dark:text-red-400">
              {formatQty(r.varianceQuantity)}
            </span>
          ),
      },
    ];

    if (canSeeCost) {
      base.push(
        {
          key: 'unitCost',
          header: 'تكلفة الوحدة',
          render: (r) => <span className="tabular-nums text-xs">{formatMoney(r.latestUnitCost)}</span>,
        },
        {
          key: 'totalCost',
          header: 'التكلفة التقديرية للمستهلك',
          render: (r) => (
            <span className="tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100">
              {formatMoney(r.estimatedConsumedCost)}
            </span>
          ),
        },
      );
    }

    return base;
  }, [canSeeCost]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            تقارير التموين الغذائي والانحراف عن المقررات
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            تحليل المقارنة بين المخطط بالمقررات والمطلوب والمصروف والمستهلك الفعلي والهالك.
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
          <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">المستودع</label>
          <select
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="">كافة مستودعات التموين</option>
            {refs.warehouses
              .filter((w) => w.warehouseType === 'catering' || w.warehouseType === 'general')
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

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">إجمالي المخطط</div>
          <div className="mt-1 tabular-nums text-lg font-bold text-slate-900 dark:text-slate-100">
            {formatQty(totals.planned)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">إجمالي المصروف</div>
          <div className="mt-1 tabular-nums text-lg font-bold text-slate-900 dark:text-slate-100">
            {formatQty(totals.issued)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">المستهلك الفعلي</div>
          <div className="mt-1 tabular-nums text-lg font-bold text-teal-700 dark:text-teal-400">
            {formatQty(totals.consumed)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">إجمالي الهالك</div>
          <div className="mt-1 tabular-nums text-lg font-bold text-red-600 dark:text-red-400">
            {formatQty(totals.wastage)}
          </div>
        </div>
        {canSeeCost ? (
          <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500">التكلفة التقديرية</div>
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
