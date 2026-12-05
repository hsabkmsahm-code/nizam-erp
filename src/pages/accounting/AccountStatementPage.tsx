import {Download, Info, RotateCcw} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {useAuth} from '@/src/contexts/AuthContext';
import {accountingService, isAccountingModuleUnavailableError} from '@/src/services/accountingService';
import type {
  AccountStatementMovement,
  AccountStatementReport,
  AccountingSettings,
  ChartAccount,
  CostCenter,
  FiscalPeriod,
} from '@/src/types/erp';
import {formatMoneyUnits, unitsToInputString} from '@/src/utils/money';

export function AccountStatementPage() {
  const {isDemoMode} = useAuth();

  const [settings, setSettings] = useState<AccountingSettings | null>(null);
  const [accounts, setAccounts] = useState<ChartAccount[]>([]);
  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [costCenters, setCostCenters] = useState<CostCenter[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [fiscalPeriodId, setFiscalPeriodId] = useState('');
  const [costCenterId, setCostCenterId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [report, setReport] = useState<AccountStatementReport | null>(null);
  const [loadingInit, setLoadingInit] = useState(true);
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isModuleUnavailable = Boolean(error && isAccountingModuleUnavailableError(error));
  const symbol = settings?.baseCurrencySymbol || 'ر.س';
  const decimals = settings?.decimalPlaces ?? 2;

  const loadMetadata = useCallback(async () => {
    setLoadingInit(true);
    setError(null);
    try {
      const [s, a, p, c] = await Promise.all([
        accountingService.fetchSettings(isDemoMode),
        accountingService.fetchChartOfAccounts(isDemoMode),
        accountingService.fetchFiscalPeriods(isDemoMode),
        accountingService.fetchCostCenters(isDemoMode),
      ]);
      setSettings(s);
      const detailAccounts = a
        .filter((acc) => !acc.isGroup)
        .sort((x, y) => x.code.localeCompare(y.code, 'en'));
      setAccounts(detailAccounts);
      setPeriods(p);
      setCostCenters(c);
      setSelectedAccountId((prev) => prev || detailAccounts[0]?.id || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات كشف الحساب.');
    } finally {
      setLoadingInit(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadMetadata();
  }, [loadMetadata]);

  const loadStatement = useCallback(async () => {
    if (!selectedAccountId) {
      setReport(null);
      return;
    }
    setLoadingReport(true);
    setError(null);
    try {
      const res = await accountingService.fetchAccountStatement(isDemoMode, selectedAccountId, {
        fiscalPeriodId: fiscalPeriodId || undefined,
        costCenterId: costCenterId || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      });
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل كشف الحساب.');
    } finally {
      setLoadingReport(false);
    }
  }, [costCenterId, fiscalPeriodId, fromDate, isDemoMode, selectedAccountId, toDate]);

  useEffect(() => {
    void loadStatement();
  }, [loadStatement]);

  const handleExportCsv = () => {
    if (!report) return;
    const header = ['التاريخ', 'رقم القيد', 'المرجع', 'مركز التكلفة', 'البيان', 'مدين', 'دائن', 'الرصيد التراكمي'];
    const csvRows = [
      ['', '', '', '', 'رصيد أول المدة', '0.00', '0.00', unitsToInputString(report.openingBalanceUnits, decimals)],
      ...report.movements.map((m) => [
        m.entryDate,
        m.entryNumber,
        m.referenceNo || '',
        m.costCenterNameAr || '',
        m.lineDescription || m.entryDescription,
        unitsToInputString(m.debitUnits, decimals),
        unitsToInputString(m.creditUnits, decimals),
        unitsToInputString(m.runningBalanceUnits, decimals),
      ]),
    ];
    const csv = [header, ...csvRows]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([`\uFEFF${csv}`], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `statement-${report.account.code}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const columns: DataTableColumn<AccountStatementMovement>[] = [
    {
      key: 'entryDate',
      header: 'التاريخ',
      render: (row) => <span className="font-mono text-xs">{row.entryDate}</span>,
    },
    {
      key: 'entryNumber',
      header: 'رقم القيد',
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
      render: (row) => (
        <span className="font-mono text-xs tabular-nums">
          {row.debitUnits > 0 ? formatMoneyUnits(row.debitUnits, symbol, decimals) : '—'}
        </span>
      ),
    },
    {
      key: 'credit',
      header: 'دائن',
      align: 'end',
      render: (row) => (
        <span className="font-mono text-xs tabular-nums">
          {row.creditUnits > 0 ? formatMoneyUnits(row.creditUnits, symbol, decimals) : '—'}
        </span>
      ),
    },
    {
      key: 'runningBalance',
      header: 'الرصيد التراكمي',
      align: 'end',
      render: (row) => (
        <span className="font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100">
          {formatMoneyUnits(row.runningBalanceUnits, symbol, decimals)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">كشف الحساب التفصيلي</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            حركة الحساب المرحلة زمنياً مع رصيد أول المدة والرصيد التراكمي والختامي حسب طبيعة الحساب.
          </p>
        </div>

        <button
          type="button"
          disabled={!report || report.movements.length === 0}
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
            الحساب
          </label>
          <select
            value={selectedAccountId}
            onChange={(e) => setSelectedAccountId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            {accounts.length === 0 ? (
              <option value="">لا توجد حسابات تفصيلية</option>
            ) : (
              accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.code} — {acc.nameAr}
                </option>
              ))
            )}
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
                className="inline-flex shrink-0 items-center rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                title="مسح الفلاتر"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {report ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs text-slate-500 dark:text-slate-400">رصيد أول المدة</p>
            <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {formatMoneyUnits(report.openingBalanceUnits, symbol, decimals)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي المدين (خلال الفترة)</p>
            <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {formatMoneyUnits(report.totalDebitUnits, symbol, decimals)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي الدائن (خلال الفترة)</p>
            <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {formatMoneyUnits(report.totalCreditUnits, symbol, decimals)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              الرصيد الختامي ({report.account.normalBalance === 'debit' ? 'طبيعة مدين' : 'طبيعة دائن'})
            </p>
            <p className="mt-1 font-mono text-base font-bold tabular-nums text-teal-700 dark:text-teal-400">
              {formatMoneyUnits(report.closingBalanceUnits, symbol, decimals)}
            </p>
          </div>
        </div>
      ) : null}

      <DataTable
        rows={report?.movements ?? []}
        columns={columns}
        rowKey={(row) => row.lineId}
        isLoading={loadingInit || loadingReport}
        searchPlaceholder="ابحث برقم القيد أو البيان أو المرجع..."
        searchFilter={(row, q) =>
          row.entryNumber.toLowerCase().includes(q) ||
          row.entryDescription.toLowerCase().includes(q) ||
          (row.lineDescription || '').toLowerCase().includes(q) ||
          (row.referenceNo || '').toLowerCase().includes(q)
        }
        emptyTitle={
          accounts.length === 0
            ? 'لا توجد حسابات تفصيلية في الدليل'
            : 'لا توجد حركات مرحلة لهذا الحساب'
        }
        emptyDescription={
          accounts.length === 0
            ? 'أنشئ حسابات تفصيلية في دليل الحسابات أولاً لعرض كشف الحساب.'
            : 'لم يتم ترحيل أي قيود يومية على هذا الحساب ضمن النطاق المحدد.'
        }
      />
    </div>
  );
}
