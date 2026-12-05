import {
  ArrowLeft,
  BookOpen,
  CalendarRange,
  CheckCircle2,
  Clock,
  Coins,
  FileSpreadsheet,
  FileText,
  FolderTree,
  Info,
  Layers,
  Scale,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {accountingService, isAccountingModuleUnavailableError} from '@/src/services/accountingService';
import type {
  AccountingSettings,
  ChartAccount,
  FiscalPeriod,
  JournalEntry,
  PageKey,
} from '@/src/types/erp';
import {formatMoneyUnits} from '@/src/utils/money';

interface AccountingDashboardPageProps {
  onNavigate: (page: PageKey) => void;
}

export function AccountingDashboardPage({onNavigate}: AccountingDashboardPageProps) {
  const {isDemoMode, hasPermission, canAccessPage} = useAuth();
  const {pushToast} = useToast();

  const [settings, setSettings] = useState<AccountingSettings | null>(null);
  const [accounts, setAccounts] = useState<ChartAccount[]>([]);
  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [currencyModalOpen, setCurrencyModalOpen] = useState(false);
  const [currCode, setCurrCode] = useState('SAR');
  const [currName, setCurrName] = useState('ريال سعودي');
  const [currSymbol, setCurrSymbol] = useState('ر.س');
  const [currDecimals, setCurrDecimals] = useState(2);
  const [reviewNote, setReviewNote] = useState('');
  const [savingCurrency, setSavingCurrency] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, a, p, j] = await Promise.all([
        accountingService.fetchSettings(isDemoMode),
        accountingService.fetchChartOfAccounts(isDemoMode),
        accountingService.fetchFiscalPeriods(isDemoMode),
        accountingService.fetchJournalEntries(isDemoMode),
      ]);
      setSettings(s);
      setAccounts(a);
      setPeriods(p);
      setEntries(j);
      setCurrCode(s.baseCurrencyCode);
      setCurrName(s.baseCurrencyNameAr);
      setCurrSymbol(s.baseCurrencySymbol);
      setCurrDecimals(s.decimalPlaces);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل لوحة الحسابات.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const postedEntries = useMemo(() => entries.filter((e) => e.status === 'posted'), [entries]);
  const pendingEntries = useMemo(() => entries.filter((e) => e.status === 'pending_approval'), [entries]);
  const openPeriods = useMemo(() => periods.filter((p) => p.status === 'open'), [periods]);

  const typeTotals = useMemo(() => {
    const totals = {asset: 0, liability: 0, equity: 0, revenue: 0, expense: 0};
    for (const acc of accounts) {
      if (acc.isGroup) continue;
      totals[acc.accountType] += acc.postedBalanceUnits;
    }
    return totals;
  }, [accounts]);

  const canManageCurrency = hasPermission('accounting.settings.manage');
  const isModuleUnavailable = Boolean(error && isAccountingModuleUnavailableError(error));
  const hasPosted = postedEntries.length > 0;
  const symbol = settings?.baseCurrencySymbol || 'ر.س';
  const decimals = settings?.decimalPlaces ?? 2;

  const handleSaveCurrency = async (e: FormEvent) => {
    e.preventDefault();
    if (!currCode.trim() || !currName.trim() || !currSymbol.trim()) {
      pushToast({type: 'warning', title: 'يرجى استكمال جميع بيانات العملة الأساسية.'});
      return;
    }
    if (hasPosted && reviewNote.trim().length < 10) {
      pushToast({
        type: 'warning',
        title: 'مذكرة المراجعة المالية مطلوبة',
        description: 'توجد قيود مرحلة؛ يجب إدخال مذكرة مراجعة لا تقل عن 10 أحرف.',
      });
      return;
    }
    setSavingCurrency(true);
    try {
      await accountingService.updateBaseCurrency(isDemoMode, {
        code: currCode,
        nameAr: currName,
        symbol: currSymbol,
        decimalPlaces: currDecimals,
        reviewNote,
      });
      pushToast({type: 'success', title: 'تم تحديث إعدادات العملة الأساسية بنجاح'});
      setCurrencyModalOpen(false);
      setReviewNote('');
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تحديث العملة الأساسية',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingCurrency(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
            />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>النظام المحاسبي المتكامل</span>
            <span aria-hidden="true">·</span>
            <StatusLabel
              tone={isDemoMode ? 'warning' : 'success'}
              label={isDemoMode ? 'وضع المعاينة التجريبي' : 'قاعدة بيانات حية'}
            />
          </div>
          <h1 className="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100">لوحة الحسابات</h1>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            متابعة شجرة الحسابات، الفترات المالية، دورة القيود المزدوجة، والتقارير المستخرجة من القيود المرحلة فقط.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageCurrency && !isModuleUnavailable ? (
            <button
              type="button"
              onClick={() => setCurrencyModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Coins className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <span>
                {settings
                  ? `العملة: ${settings.baseCurrencyCode} (${settings.baseCurrencySymbol})`
                  : 'إعداد العملة الأساسية'}
              </span>
            </button>
          ) : null}
          {canAccessPage('journal_entries') ? (
            <button
              type="button"
              onClick={() => onNavigate('journal_entries')}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <FileText className="h-4 w-4" />
              <span>إدارة القيود اليومية</span>
            </button>
          ) : null}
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

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>حسابات الدليل</span>
            <FolderTree className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {accounts.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {accounts.filter((a) => !a.isGroup && a.isActive).length} حساباً تفصيلياً نشطاً
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>الفترات المالية المفتوحة</span>
            <CalendarRange className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {openPeriods.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            من أصل {periods.length} فترة مسجلة
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>بانتظار الاعتماد</span>
            <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {pendingEntries.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            و {entries.filter((e) => e.status === 'approved').length} معتمد بانتظار الترحيل
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>القيود المرحلة</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {postedEntries.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            المصدر الوحيد للتقارير والأرصدة
          </p>
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              ملخص الأرصدة المرحلة حسب التصنيف المحاسبي
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              يُحتسب حصرياً من القيود ذات الحالة (مرحّل) — لا تظهر المسودات أو القيود غير المعتمدة.
            </p>
          </div>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {settings
              ? `العملة الأساسية: ${settings.baseCurrencyNameAr} (${settings.baseCurrencyCode})`
              : 'العملة الأساسية: غير محددة بعد'}
          </span>
        </div>

        {!hasPosted ? (
          <div className="py-10 text-center">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              لا توجد حركات مالية مرحلة حتى الآن
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              تظهر مجاميع الأصول والالتزامات وحقوق الملكية والإيرادات والمصروفات فور اعتماد وترحيل أول قيد يومي.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {(
              [
                {key: 'asset', label: 'الأصول'},
                {key: 'liability', label: 'الالتزامات'},
                {key: 'equity', label: 'حقوق الملكية'},
                {key: 'revenue', label: 'الإيرادات'},
                {key: 'expense', label: 'المصروفات'},
              ] as const
            ).map((item) => (
              <div
                key={item.key}
                className="rounded-lg border border-slate-100 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{item.label}</p>
                <p className="mt-2 tabular-nums text-base font-bold text-slate-900 dark:text-slate-100">
                  {formatMoneyUnits(typeTotals[item.key], symbol, decimals)}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {(
          [
            {key: 'chart_of_accounts', title: 'دليل الحسابات', desc: 'إدارة الشجرة والحسابات التفصيلية والتجميعية', icon: FolderTree},
            {key: 'journal_entries', title: 'القيود اليومية', desc: 'إنشاء ومراجعة وترحيل وعكس القيود المزدوجة', icon: FileText},
            {key: 'fiscal_periods', title: 'الفترات المالية', desc: 'إعداد السنوات المالية وإغلاق الفترات', icon: CalendarRange},
            {key: 'cost_centers', title: 'مراكز التكلفة', desc: 'توزيع المصروفات والإيرادات على الأقسام الثمانية', icon: Layers},
            {key: 'trial_balance', title: 'ميزان المراجعة', desc: 'مجاميع وأرصدة المدين والدائن المرحلة', icon: Scale},
            {key: 'general_ledger', title: 'دفتر الأستاذ العام', desc: 'حركات القيود المرحلة بالتاريخ ومركز التكلفة', icon: BookOpen},
            {key: 'account_statement', title: 'كشف الحساب', desc: 'حركة تفصيلية مع رصيد أول المدة والتراكمي', icon: FileSpreadsheet},
          ] as const
        )
          .filter((card) => canAccessPage(card.key))
          .map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.key}
                type="button"
                onClick={() => onNavigate(card.key)}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-right transition-colors hover:border-teal-600 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-teal-500"
              >
                <div>
                  <Icon className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                  <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-slate-100">{card.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {card.desc}
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400">
                  <span>فتح الشاشة</span>
                  <ArrowLeft className="h-3.5 w-3.5" />
                </span>
              </button>
            );
          })}
      </section>

      <Modal
        isOpen={currencyModalOpen}
        onClose={() => setCurrencyModalOpen(false)}
        title="إعدادات العملة الأساسية للنظام"
        description="تُستخدم العملة الأساسية في كافة القيود والتقارير المحاسبية، مع جاهزية البنية لتعدد العملات مستقبلاً."
      >
        <form onSubmit={handleSaveCurrency} className="space-y-4">
          {hasPosted ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
              تنبيه: توجد قيود مرحلة في النظام. يتطلب تعديل العملة الأساسية إدخال مذكرة مراجعة مالية معتمدة وتُسجّل في سجل التدقيق.
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                رمز العملة (ISO)
              </label>
              <input
                type="text"
                dir="ltr"
                maxLength={10}
                value={currCode}
                onChange={(e) => setCurrCode(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm uppercase dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                رمز العرض المختصر
              </label>
              <input
                type="text"
                maxLength={8}
                value={currSymbol}
                onChange={(e) => setCurrSymbol(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                اسم العملة بالعربية
              </label>
              <input
                type="text"
                value={currName}
                onChange={(e) => setCurrName(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                عدد المنازل العشرية
              </label>
              <select
                value={currDecimals}
                onChange={(e) => setCurrDecimals(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value={0}>0 (بدون كسور)</option>
                <option value={2}>2 (مثل 100.00)</option>
                <option value={3}>3 (مثل 100.000)</option>
                <option value={4}>4 (مثل 100.0000)</option>
              </select>
            </div>
          </div>

          {hasPosted ? (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                مذكرة المراجعة المالية لتغيير العملة (إلزامي)
              </label>
              <textarea
                rows={3}
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                placeholder="اذكر مبررات تغيير العملة الأساسية بعد وجود حركات مرحلة..."
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          ) : null}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setCurrencyModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingCurrency}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
            >
              {savingCurrency ? 'جارٍ الحفظ...' : 'حفظ إعدادات العملة'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
