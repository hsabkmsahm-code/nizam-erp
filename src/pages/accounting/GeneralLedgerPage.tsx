import {Download, Info, RotateCcw} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {useAuth} from '@/src/contexts/AuthContext';
import {accountingService, isAccountingModuleUnavailableError} from '@/src/services/accountingService';
import type {
  AccountingSettings,
  ChartAccount,
  CostCenter,
  FiscalPeriod,
  GeneralLedgerRow,
} from '@/src/types/erp';
import {formatMoneyUnits, unitsToInputString} from '@/src/utils/money';

export function GeneralLedgerPage() {
  const {isDemoMode} = useAuth();

  const [settings, setSettings] = useState<AccountingSettings | null>(null);
  const [accounts, setAccounts] = useState<ChartAccount[]>([]);
  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [costCenters, setCostCenters] = useState<CostCenter[]>([]);
  const [rows, setRows] = useState<GeneralLedgerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [accountId, setAccountId] = useState('');
  const [costCenterId, setCostCenterId] = useState('');
  const [fiscalPeriodId, setFiscalPeriodId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const isModuleUnavailable = Boolean(error && isAccountingModuleUnavailableError(error));
  const symbol = settings?.baseCurrencySymbol || 'ر.س';
  const decimals = settings?.decimalPlaces ?? 2;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, a, p, c, gl] = await Promise.all([
        accountingService.fetchSettings(isDemoMode),
        accountingService.fetchChartOfAccounts(isDemoMode),
        accountingService.fetchFiscalPeriods(isDemoMode),
        accountingService.fetchCostCenters(isDemoMode),
        accountingService.fetchGeneralLedger(isDemoMode, {
          accountId: accountId || undefined,
          costCenterId: costCenterId || undefined,
          fiscalPeriodId: fiscalPeriodId || undefined,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
        }),
      ]);
      setSettings(s);
      setAccounts(a.filter((acc) => !acc.isGroup));
      setPeriods(p);
      setCostCenters(c);
      setRows(gl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل دفتر الأستاذ العام.');
    } finally {
      setLoading(false);
    }
  }, [accountId, costCenterId, fiscalPeriodId, fromDate, isDemoMode, toDate]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const totals = useMemo(() => {
    let debit = 0;
    let credit = 0;
    for (const r of rows) {
      debit += r.debitUnits;
      credit += r.creditUnits;
    }
    return {debit, credit};
  }, [rows]);

  const handleExportCsv = () => {
    const header = ['التاريخ', 'رقم القيد', 'المرجع', 'رمز الحساب', 'اسم الحساب', 'مركز التكلفة', 'البيان', 'مدين', 'دائن'];
    const csvRows = rows.map((r) => [
      r.entryDate,
      r.entryNumber,
      r.referenceNo || '',
      r.accountCode,
      r.accountNameAr,
      r.costCenterNameAr || '',
      r.lineDescription || r.entryDescription,
      unitsToInputString(r.debitUnits, decimals),
      unitsToInputString(r.creditUnits, decimals),
    ]);
    const csv = [header, ...csvRows]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([`\uFEFF${csv}`], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `general-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const columns: DataTableColumn<GeneralLedgerRow>[] = [
    {
      key: 'entryDate',
      header: 'التاريخ',
      sortable: true,
      sortValue: (row) => row.entryDate,
      render: (row) => <span className="font-mono text-xs">{row.entryDate}</span>,
    },
    {
      key: 'entryNumber',
      header: 'رقم القيد',
      sortable: true,
      sortValue: (row) => row.entryNumber,
      render: (row) => (
        <div className="flex flex-col">
          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
            {row.entryNumber}
          </span>
          {row.referenceNo ? (
            <span className="font-mono text-[11px] text-slate-400">{row.referenceNo}</span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'account',
      header: 'الحساب',
      sortable: true,
      sortValue: (row) => row.accountCode,
      render: (row) => (
        <span className="text-xs">
          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
            {row.accountCode}
          </span>{' '}
          <span className="text-slate-600 dark:text-slate-300">— {row.accountNameAr}</span>
        </span>
      ),
    },
    {
      key: 'costCenter',
      header: 'مركز التكلفة',
      render: (row) => (
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {row.costCenterNameAr || '—'}
        </span>
      ),
    },
    {
      key: 'description',
      header: 'البيان',
      render: (row) => (
        <span className="text-xs text-slate-700 dark:text-slate-300">
          {row.lineDescription || row.entryDescription}
        </span>
      ),
    },
    {
      key: 'debit',
      header: 'مدين',
      align: 'end',
      sortable: true,
      sortValue: (row) => row.debitUnits,
      render: (row) => (
        <span className="font-mono text-xs font-medium tabular-nums">
          {row.debitUnits > 0 ? formatMoneyUnits(row.debitUnits, symbol, decimals) : '—'}
        </span>
      ),
    },
    {
      key: 'credit',
      header: 'دائن',
      align: 'end',
      sortable: true,
      sortValue: (row) => row.creditUnits,
      render: (row) => (
        <span className="font-mono text-xs font-medium tabular-nums">
          {row.creditUnits > 0 ? formatMoneyUnits(row.creditUnits, symbol, decimals) : '—'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">دفتر الأستاذ العام</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            سجل الحركات التفصيلية المستخرج حصرياً من القيود اليومية المرحلة حسب الحساب والفترة ومركز التكلفة.
          </p>
        </div>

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

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
            الحساب التفصيلي
          </label>
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="">جميع الحسابات</option>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.code} — {acc.nameAr}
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
            <option value="">جميع المراكز</option>
            {costCenters.map((cc) => (
              <option key={cc.id} value={cc.id}>
                {cc.code} — {cc.nameAr}
              </option>
            ))}
          </select>
        </div>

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
            {(accountId || costCenterId || fiscalPeriodId || fromDate || toDate) ? (
              <button
                type="button"
                onClick={() => {
                  setAccountId('');
                  setCostCenterId('');
                  setFiscalPeriodId('');
                  setFromDate('');
                  setToDate('');
                }}
                className="inline-flex shrink-0 items-center rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                title="مسح الفلاتر"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">عدد الحركات المرحلة</p>
          <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {rows.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي المدين</p>
          <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoneyUnits(totals.debit, symbol, decimals)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي الدائن</p>
          <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoneyUnits(totals.credit, symbol, decimals)}
          </p>
        </div>
      </div>

      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(row) => row.lineId}
        isLoading={loading}
        searchPlaceholder="ابحث برقم القيد أو البيان أو الحساب أو المرجع..."
        searchFilter={(row, q) =>
          row.entryNumber.toLowerCase().includes(q) ||
          row.accountCode.toLowerCase().includes(q) ||
          row.accountNameAr.toLowerCase().includes(q) ||
          row.entryDescription.toLowerCase().includes(q) ||
          (row.lineDescription || '').toLowerCase().includes(q) ||
          (row.referenceNo || '').toLowerCase().includes(q)
        }
        emptyTitle="لا توجد حركات مرحلة في دفتر الأستاذ"
        emptyDescription="تظهر أسطر دفتر الأستاذ العام هنا فور ترحيل القيود اليومية المعتمدة."
      />
    </div>
  );
}
