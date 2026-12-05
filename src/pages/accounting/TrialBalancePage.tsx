import {Download, Info, RotateCcw} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {accountingService, isAccountingModuleUnavailableError} from '@/src/services/accountingService';
import type {
  AccountingSettings,
  AccountType,
  CostCenter,
  FiscalPeriod,
  TrialBalanceRow,
} from '@/src/types/erp';
import {formatMoneyUnits, unitsToInputString} from '@/src/utils/money';

const TYPE_LABELS: Record<AccountType, string> = {
  asset: 'أصول',
  liability: 'التزامات',
  equity: 'حقوق ملكية',
  revenue: 'إيرادات',
  expense: 'مصروفات',
};

export function TrialBalancePage() {
  const {isDemoMode} = useAuth();

  const [settings, setSettings] = useState<AccountingSettings | null>(null);
  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [costCenters, setCostCenters] = useState<CostCenter[]>([]);
  const [rows, setRows] = useState<TrialBalanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [fiscalPeriodId, setFiscalPeriodId] = useState('');
  const [costCenterId, setCostCenterId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const isModuleUnavailable = Boolean(error && isAccountingModuleUnavailableError(error));
  const symbol = settings?.baseCurrencySymbol || 'ر.س';
  const decimals = settings?.decimalPlaces ?? 2;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, p, c, tb] = await Promise.all([
        accountingService.fetchSettings(isDemoMode),
        accountingService.fetchFiscalPeriods(isDemoMode),
        accountingService.fetchCostCenters(isDemoMode),
        accountingService.fetchTrialBalance(isDemoMode, {
          fiscalPeriodId: fiscalPeriodId || undefined,
          costCenterId: costCenterId || undefined,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
        }),
      ]);
      setSettings(s);
      setPeriods(p);
      setCostCenters(c);
      setRows(tb);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل ميزان المراجعة.');
    } finally {
      setLoading(false);
    }
  }, [costCenterId, fiscalPeriodId, fromDate, isDemoMode, toDate]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const totals = useMemo(() => {
    let totalDebitUnits = 0;
    let totalCreditUnits = 0;
    let netDebitUnits = 0;
    let netCreditUnits = 0;
    for (const r of rows) {
      totalDebitUnits += r.totalDebitUnits;
      totalCreditUnits += r.totalCreditUnits;
      netDebitUnits += r.netDebitUnits;
      netCreditUnits += r.netCreditUnits;
    }
    const isBalanced = totalDebitUnits === totalCreditUnits && netDebitUnits === netCreditUnits;
    return {totalDebitUnits, totalCreditUnits, netDebitUnits, netCreditUnits, isBalanced};
  }, [rows]);

  const handleExportCsv = () => {
    const header = [
      'رمز الحساب',
      'اسم الحساب',
      'التصنيف',
      'مجموع المدين',
      'مجموع الدائن',
      'رصيد مدين',
      'رصيد دائن',
    ];
    const csvRows = rows.map((r) => [
      r.code,
      r.nameAr,
      TYPE_LABELS[r.accountType],
      unitsToInputString(r.totalDebitUnits, decimals),
      unitsToInputString(r.totalCreditUnits, decimals),
      unitsToInputString(r.netDebitUnits, decimals),
      unitsToInputString(r.netCreditUnits, decimals),
    ]);
    csvRows.push([
      '',
      'الإجمالي',
      '',
      unitsToInputString(totals.totalDebitUnits, decimals),
      unitsToInputString(totals.totalCreditUnits, decimals),
      unitsToInputString(totals.netDebitUnits, decimals),
      unitsToInputString(totals.netCreditUnits, decimals),
    ]);
    const csv = [header, ...csvRows]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([`\uFEFF${csv}`], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `trial-balance-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const columns: DataTableColumn<TrialBalanceRow>[] = [
    {
      key: 'code',
      header: 'الرمز',
      sortable: true,
      sortValue: (row) => row.code,
      render: (row) => <span className="font-mono text-xs font-semibold">{row.code}</span>,
    },
    {
      key: 'nameAr',
      header: 'اسم الحساب',
      sortable: true,
      sortValue: (row) => row.nameAr,
      render: (row) => <span className="font-medium text-slate-900 dark:text-slate-100">{row.nameAr}</span>,
    },
    {
      key: 'accountType',
      header: 'التصنيف',
      render: (row) => <span className="text-xs text-slate-500 dark:text-slate-400">{TYPE_LABELS[row.accountType]}</span>,
    },
    {
      key: 'totalDebit',
      header: 'مجموع المدين',
      align: 'end',
      sortable: true,
      sortValue: (row) => row.totalDebitUnits,
      render: (row) => (
        <span className="font-mono text-xs tabular-nums">
          {formatMoneyUnits(row.totalDebitUnits, symbol, decimals)}
        </span>
      ),
    },
    {
      key: 'totalCredit',
      header: 'مجموع الدائن',
      align: 'end',
      sortable: true,
      sortValue: (row) => row.totalCreditUnits,
      render: (row) => (
        <span className="font-mono text-xs tabular-nums">
          {formatMoneyUnits(row.totalCreditUnits, symbol, decimals)}
        </span>
      ),
    },
    {
      key: 'netDebit',
      header: 'رصيد مدين',
      align: 'end',
      render: (row) => (
        <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
          {row.netDebitUnits > 0 ? formatMoneyUnits(row.netDebitUnits, symbol, decimals) : '—'}
        </span>
      ),
    },
    {
      key: 'netCredit',
      header: 'رصيد دائن',
      align: 'end',
      render: (row) => (
        <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
          {row.netCreditUnits > 0 ? formatMoneyUnits(row.netCreditUnits, symbol, decimals) : '—'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">ميزان المراجعة</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            يُستخرج حصرياً من القيود اليومية المرحلة فقط ولا يشمل المسودات أو القيود قيد المراجعة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isModuleUnavailable ? (
            <StatusLabel
              tone={totals.isBalanced ? 'success' : 'error'}
              label={totals.isBalanced ? 'ميزان المراجعة متوازن' : 'يوجد عدم توازن'}
            />
          ) : null}
          <button
            type="button"
            disabled={rows.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span>تصدير CSV</span>
          </button>
        </div>
      </div>

      {error ? (
        isModuleUnavailable ? (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3.5 text-xs text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
            <div>
              <p className="font-semibold">وحدة الحسابات غير مفعلة حالياً</p>
              <p className="mt-0.5 leading-relaxed text-amber-900/90 dark:text-amber-200/90">{error}</p>
            </div>
          </div>
        ) : (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </div>
        )
      ) : null}

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
            الفترة المالية
          </label>
          <select
            value={fiscalPeriodId}
            onChange={(e) => setFiscalPeriodId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="">جميع الفترات</option>
            {periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
            مركز التكلفة
          </label>
          <select
            value={costCenterId}
            onChange={(e) => setCostCenterId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="">جميع مراكز التكلفة</option>
            {costCenters.map((cc) => (
              <option key={cc.id} value={cc.id}>
                {cc.code} — {cc.nameAr}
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
            {(fiscalPeriodId || costCenterId || fromDate || toDate) ? (
              <button
                type="button"
                onClick={() => {
                  setFiscalPeriodId('');
                  setCostCenterId('');
                  setFromDate('');
                  setToDate('');
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                title="إعادة تعيين الفلاتر"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">مجموع الحركة المدينة</p>
          <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoneyUnits(totals.totalDebitUnits, symbol, decimals)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">مجموع الحركة الدائنة</p>
          <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoneyUnits(totals.totalCreditUnits, symbol, decimals)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي الأرصدة المدينة</p>
          <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoneyUnits(totals.netDebitUnits, symbol, decimals)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي الأرصدة الدائنة</p>
          <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoneyUnits(totals.netCreditUnits, symbol, decimals)}
          </p>
        </div>
      </div>

      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(row) => row.accountId}
        isLoading={loading}
        searchPlaceholder="ابحث برمز الحساب أو اسمه..."
        searchFilter={(row, q) =>
          row.code.toLowerCase().includes(q) || row.nameAr.toLowerCase().includes(q)
        }
        emptyTitle="لا توجد حركات مرحلة في ميزان المراجعة"
        emptyDescription="تظهر أرصدة الحسابات في ميزان المراجعة بعد اعتماد وترحيل القيود اليومية ضمن معايير التصفية المختارة."
      />
    </div>
  );
}
