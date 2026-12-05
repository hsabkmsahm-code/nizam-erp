import {
  CheckCircle2,
  Edit3,
  Eye,
  Info,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {
  accountingService,
  isAccountingModuleUnavailableError,
  type JournalLineInput,
} from '@/src/services/accountingService';
import type {
  AccountingSettings,
  ChartAccount,
  CostCenter,
  FiscalPeriod,
  JournalEntry,
  JournalEntryStatus,
  JournalHistoryItem,
} from '@/src/types/erp';
import {formatMoneyUnits, parseAmountToUnits, unitsToInputString} from '@/src/utils/money';

interface DraftLineRow {
  localId: string;
  accountId: string;
  costCenterId: string;
  description: string;
  debitInput: string;
  creditInput: string;
}

const STATUS_META: Record<
  JournalEntryStatus,
  {label: string; tone: 'neutral' | 'warning' | 'success' | 'error'}
> = {
  draft: {label: 'مسودة', tone: 'neutral'},
  pending_approval: {label: 'بانتظار الاعتماد', tone: 'warning'},
  approved: {label: 'معتمد (غير مرحّل)', tone: 'warning'},
  posted: {label: 'مرحّل', tone: 'success'},
  rejected: {label: 'مرفوض', tone: 'error'},
};

function makeEmptyLine(idx: number): DraftLineRow {
  return {
    localId: `line-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
    accountId: '',
    costCenterId: '',
    description: '',
    debitInput: '',
    creditInput: '',
  };
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function JournalEntriesPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [settings, setSettings] = useState<AccountingSettings | null>(null);
  const [accounts, setAccounts] = useState<ChartAccount[]>([]);
  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [costCenters, setCostCenters] = useState<CostCenter[]>([]);
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState('all');
  const [periodFilter, setPeriodFilter] = useState('all');
  const [fromDateFilter, setFromDateFilter] = useState('');
  const [toDateFilter, setToDateFilter] = useState('');

  // Create / Edit modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<JournalEntry | null>(null);
  const [entryDate, setEntryDate] = useState(todayIso());
  const [fiscalPeriodId, setFiscalPeriodId] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [description, setDescription] = useState('');
  const [lines, setLines] = useState<DraftLineRow[]>([makeEmptyLine(1), makeEmptyLine(2)]);
  const [savingDraft, setSavingDraft] = useState(false);

  // Details & Workflow modal state
  const [detailEntry, setDetailEntry] = useState<JournalEntry | null>(null);
  const [detailHistory, setDetailHistory] = useState<JournalHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  // Reject confirmation state
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  // Post confirmation state
  const [postConfirmOpen, setPostConfirmOpen] = useState(false);

  // Reverse modal state
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reversalDate, setReversalDate] = useState(todayIso());
  const [reversalPeriodId, setReversalPeriodId] = useState('');
  const [reversalReason, setReversalReason] = useState('');

  const canCreate = hasPermission('accounting.journal.create');
  const canSubmit = hasPermission('accounting.journal.submit');
  const canApprove = hasPermission('accounting.journal.approve');
  const canPost = hasPermission('accounting.journal.post');
  const canReverse = hasPermission('accounting.journal.reverse');
  const isModuleUnavailable = Boolean(error && isAccountingModuleUnavailableError(error));

  const symbol = settings?.baseCurrencySymbol || 'ر.س';
  const decimals = settings?.decimalPlaces ?? 2;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, a, p, c, j] = await Promise.all([
        accountingService.fetchSettings(isDemoMode),
        accountingService.fetchChartOfAccounts(isDemoMode),
        accountingService.fetchFiscalPeriods(isDemoMode),
        accountingService.fetchCostCenters(isDemoMode),
        accountingService.fetchJournalEntries(isDemoMode),
      ]);
      setSettings(s);
      setAccounts(a);
      setPeriods(p);
      setCostCenters(c);
      setEntries(j);
      setDetailEntry((prev) => (prev ? j.find((item) => item.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل القيود اليومية.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openPeriods = useMemo(() => periods.filter((p) => p.status === 'open'), [periods]);

  const postableAccounts = useMemo(
    () =>
      accounts
        .filter((a) => !a.isGroup && a.allowDirectPosting && a.isActive)
        .sort((a, b) => a.code.localeCompare(b.code, 'en')),
    [accounts],
  );

  const postableCostCenters = useMemo(
    () =>
      costCenters
        .filter((c) => c.isActive && c.allowPosting)
        .sort((a, b) => a.code.localeCompare(b.code, 'en')),
    [costCenters],
  );

  const findOpenPeriodForDate = useCallback(
    (dateStr: string): string => {
      const match = openPeriods.find((p) => dateStr >= p.startDate && dateStr <= p.endDate);
      return match?.id ?? openPeriods[0]?.id ?? '';
    },
    [openPeriods],
  );

  const openCreateModal = () => {
    if (openPeriods.length === 0) {
      pushToast({
        type: 'warning',
        title: 'لا توجد فترة مالية مفتوحة',
        description: 'يرجى إنشاء أو فتح فترة مالية أولاً من شاشة الفترات المالية.',
      });
      return;
    }
    if (postableAccounts.length < 2) {
      pushToast({
        type: 'warning',
        title: 'دليل الحسابات غير مكتمل',
        description: 'يجب توفر حسابين تفصيليين نشطين على الأقل لإدخال قيد مزدوج.',
      });
      return;
    }
    const today = todayIso();
    setEditingEntry(null);
    setEntryDate(today);
    setFiscalPeriodId(findOpenPeriodForDate(today));
    setReferenceNo('');
    setDescription('');
    setLines([makeEmptyLine(1), makeEmptyLine(2)]);
    setEditorOpen(true);
  };

  const openEditModal = (entry: JournalEntry) => {
    setEditingEntry(entry);
    setEntryDate(entry.entryDate);
    setFiscalPeriodId(entry.fiscalPeriodId);
    setReferenceNo(entry.referenceNo || '');
    setDescription(entry.description);
    setLines(
      entry.lines.map((l, idx) => ({
        localId: l.id || `edit-${idx}`,
        accountId: l.accountId,
        costCenterId: l.costCenterId || '',
        description: l.description || '',
        debitInput: l.debitUnits > 0 ? unitsToInputString(l.debitUnits, decimals) : '',
        creditInput: l.creditUnits > 0 ? unitsToInputString(l.creditUnits, decimals) : '',
      })),
    );
    setEditorOpen(true);
  };

  const openDetailModal = async (entry: JournalEntry) => {
    setDetailEntry(entry);
    setRejectOpen(false);
    setRejectReason('');
    setPostConfirmOpen(false);
    setReverseOpen(false);
    setHistoryLoading(true);
    try {
      const hist = await accountingService.fetchJournalEntryHistory(isDemoMode, entry.id);
      setDetailHistory(hist);
    } catch {
      setDetailHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleEntryDateChange = (nextDate: string) => {
    setEntryDate(nextDate);
    const matching = openPeriods.find((p) => nextDate >= p.startDate && nextDate <= p.endDate);
    if (matching) {
      setFiscalPeriodId(matching.id);
    }
  };

  const updateLine = (localId: string, patch: Partial<DraftLineRow>) => {
    setLines((prev) =>
      prev.map((row) => {
        if (row.localId !== localId) return row;
        const next = {...row, ...patch};
        if (patch.debitInput !== undefined && patch.debitInput.trim() !== '' && Number(patch.debitInput) > 0) {
          next.creditInput = '';
        }
        if (patch.creditInput !== undefined && patch.creditInput.trim() !== '' && Number(patch.creditInput) > 0) {
          next.debitInput = '';
        }
        return next;
      }),
    );
  };

  const draftAnalysis = useMemo(() => {
    let totalDebitUnits = 0;
    let totalCreditUnits = 0;
    let hasInvalidAmount = false;
    let validLineCount = 0;
    const parsedLines: JournalLineInput[] = [];

    for (const row of lines) {
      const d = parseAmountToUnits(row.debitInput);
      const c = parseAmountToUnits(row.creditInput);
      if (Number.isNaN(d) || Number.isNaN(c) || d < 0 || c < 0) {
        hasInvalidAmount = true;
        continue;
      }
      if (d > 0 && c > 0) {
        hasInvalidAmount = true;
        continue;
      }
      if (!row.accountId || (d === 0 && c === 0)) {
        continue;
      }
      validLineCount += 1;
      totalDebitUnits += d;
      totalCreditUnits += c;
      parsedLines.push({
        accountId: row.accountId,
        costCenterId: row.costCenterId || null,
        description: row.description.trim() || undefined,
        debitUnits: d,
        creditUnits: c,
      });
    }

    const diffUnits = totalDebitUnits - totalCreditUnits;
    const isBalanced =
      !hasInvalidAmount &&
      validLineCount >= 2 &&
      parsedLines.length === lines.length &&
      totalDebitUnits > 0 &&
      diffUnits === 0;

    return {
      totalDebitUnits,
      totalCreditUnits,
      diffUnits,
      hasInvalidAmount,
      validLineCount,
      parsedLines,
      isBalanced,
    };
  }, [lines]);

  const handleSaveDraft = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!description.trim()) {
      pushToast({type: 'warning', title: 'يرجى إدخال بيان القيد الرئيسي.'});
      return;
    }
    if (!fiscalPeriodId) {
      pushToast({type: 'warning', title: 'يرجى اختيار فترة مالية مفتوحة.'});
      return;
    }
    if (draftAnalysis.hasInvalidAmount) {
      pushToast({
        type: 'warning',
        title: 'توجد مبالغ غير صالحة',
        description: 'تأكد من عدم إدخال قيم سالبة أو إدخال مدين ودائن معاً في السطر نفسه.',
      });
      return;
    }
    if (draftAnalysis.parsedLines.length !== lines.length || draftAnalysis.validLineCount < 2) {
      pushToast({
        type: 'warning',
        title: 'أكمل جميع أسطر القيد',
        description: 'يجب أن يحتوي القيد على سطرين مكتملين على الأقل (حساب ومبلغ مدين أو دائن لكل سطر).',
      });
      return;
    }
    if (draftAnalysis.diffUnits !== 0 || draftAnalysis.totalDebitUnits <= 0) {
      pushToast({
        type: 'error',
        title: 'القيد غير متوازن',
        description: 'يجب أن يتساوى إجمالي المدين مع إجمالي الدائن وأن يكون أكبر من صفر.',
      });
      return;
    }

    setSavingDraft(true);
    try {
      const payload = {
        entryDate,
        description,
        referenceNo,
        fiscalPeriodId,
        lines: draftAnalysis.parsedLines,
      };
      if (editingEntry) {
        await accountingService.updateDraftJournalEntry(isDemoMode, editingEntry.id, payload);
        pushToast({type: 'success', title: 'تم تحديث مسودة القيد بنجاح'});
      } else {
        await accountingService.createDraftJournalEntry(isDemoMode, payload, user.fullName, user.id);
        pushToast({type: 'success', title: 'تم إنشاء مسودة القيد بنجاح'});
      }
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ القيد',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingDraft(false);
    }
  };

  const refreshDetailHistory = async (entryId: string) => {
    try {
      const hist = await accountingService.fetchJournalEntryHistory(isDemoMode, entryId);
      setDetailHistory(hist);
    } catch {
      // ignore
    }
  };

  const handleSubmitForApproval = async () => {
    if (!detailEntry) return;
    setActionBusy(true);
    try {
      await accountingService.submitJournalEntry(isDemoMode, detailEntry.id);
      pushToast({type: 'success', title: 'تم إرسال القيد للاعتماد'});
      await loadData();
      await refreshDetailHistory(detailEntry.id);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر إرسال القيد للاعتماد',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprove = async () => {
    if (!detailEntry) return;
    setActionBusy(true);
    try {
      await accountingService.approveJournalEntry(isDemoMode, detailEntry.id);
      pushToast({type: 'success', title: 'تم اعتماد القيد (جاهز للترحيل)'});
      await loadData();
      await refreshDetailHistory(detailEntry.id);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر اعتماد القيد',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailEntry) return;
    if (rejectReason.trim().length < 3) {
      pushToast({type: 'warning', title: 'يرجى إدخال سبب الرفض (3 أحرف على الأقل).'});
      return;
    }
    setActionBusy(true);
    try {
      await accountingService.rejectJournalEntry(isDemoMode, detailEntry.id, rejectReason);
      pushToast({type: 'info', title: 'تم رفض القيد وإعادته للمحاسب للتصحيح'});
      setRejectOpen(false);
      setRejectReason('');
      await loadData();
      await refreshDetailHistory(detailEntry.id);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر رفض القيد',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmPost = async () => {
    if (!detailEntry) return;
    setActionBusy(true);
    try {
      await accountingService.postJournalEntry(isDemoMode, detailEntry.id);
      pushToast({
        type: 'success',
        title: `تم ترحيل القيد ${detailEntry.entryNumber}`,
        description: 'تم تحديث الأرصدة في ميزان المراجعة والأستاذ العام ولا يمكن تعديل القيد بعد الآن.',
      });
      setPostConfirmOpen(false);
      await loadData();
      await refreshDetailHistory(detailEntry.id);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر ترحيل القيد',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleOpenReverseModal = () => {
    const today = todayIso();
    setReversalDate(today);
    setReversalPeriodId(findOpenPeriodForDate(today));
    setReversalReason('');
    setReverseOpen(true);
  };

  const handleReverseSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailEntry) return;
    if (!reversalPeriodId || reversalReason.trim().length < 5) {
      pushToast({
        type: 'warning',
        title: 'استكمل بيانات القيد العكسي',
        description: 'اختر فترة مالية مفتوحة وأدخل سبب العكس (5 أحرف على الأقل).',
      });
      return;
    }
    setActionBusy(true);
    try {
      await accountingService.reverseJournalEntry(isDemoMode, {
        entryId: detailEntry.id,
        reversalDate,
        fiscalPeriodId: reversalPeriodId,
        reason: reversalReason,
      });
      pushToast({
        type: 'success',
        title: 'تم إنشاء وترحيل القيد العكسي بنجاح',
        description: 'تم عكس الأثر المحاسبي بالكامل في السجلات.',
      });
      setReverseOpen(false);
      await loadData();
      await refreshDetailHistory(detailEntry.id);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تنفيذ القيد العكسي',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const filteredEntries = useMemo(() => {
    return entries.filter((entry) => {
      if (statusFilter !== 'all' && entry.status !== statusFilter) return false;
      if (periodFilter !== 'all' && entry.fiscalPeriodId !== periodFilter) return false;
      if (fromDateFilter && entry.entryDate < fromDateFilter) return false;
      if (toDateFilter && entry.entryDate > toDateFilter) return false;
      return true;
    });
  }, [entries, fromDateFilter, periodFilter, statusFilter, toDateFilter]);

  const columns: DataTableColumn<JournalEntry>[] = [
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
          {row.reversalOfEntryId ? (
            <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">قيد عكسي</span>
          ) : row.isReversed ? (
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">تم عكسه</span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'entryDate',
      header: 'التاريخ',
      sortable: true,
      sortValue: (row) => row.entryDate,
      render: (row) => <span className="font-mono text-xs">{row.entryDate}</span>,
    },
    {
      key: 'description',
      header: 'البيان',
      render: (row) => (
        <div className="max-w-xs">
          <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
            {row.description}
          </p>
          {row.referenceNo ? (
            <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              مرجع: {row.referenceNo}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'period',
      header: 'الفترة المالية',
      render: (row) => <span className="text-xs text-slate-600 dark:text-slate-400">{row.fiscalPeriodName || '—'}</span>,
    },
    {
      key: 'totalDebit',
      header: 'المبلغ',
      sortable: true,
      sortValue: (row) => row.totalDebitUnits,
      align: 'end',
      render: (row) => (
        <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
          {formatMoneyUnits(row.totalDebitUnits, symbol, decimals)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (row) => {
        const meta = STATUS_META[row.status];
        return <StatusLabel tone={meta.tone} label={meta.label} />;
      },
    },
    {
      key: 'createdBy',
      header: 'المعد',
      render: (row) => <span className="text-xs text-slate-600 dark:text-slate-400">{row.createdByName || '—'}</span>,
    },
    {
      key: 'actions',
      header: 'الإجراءات',
      render: (row) => {
        const canEditRow =
          canCreate &&
          (row.status === 'draft' || row.status === 'rejected') &&
          (row.createdBy === user?.id || user?.roleCode === 'admin');
        return (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void openDetailModal(row)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>عرض</span>
            </button>
            {canEditRow ? (
              <button
                type="button"
                onClick={() => openEditModal(row)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>تعديل</span>
              </button>
            ) : null}
          </div>
        );
      },
    },
  ];

  // Separation of duties check on detail view
  const isCreator = Boolean(detailEntry && user && detailEntry.createdBy === user.id);
  const canActorReview = Boolean(user && (!isCreator || user.roleCode === 'admin'));

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">القيود اليومية المزدوجة</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            دورة حياة القيد الكاملة: مسودة ← إرسال للاعتماد ← اعتماد ← ترحيل ← قيد عكسي عند التصحيح.
          </p>
        </div>

        {canCreate && !isModuleUnavailable ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Plus className="h-4 w-4" />
            <span>قيد يومي جديد</span>
          </button>
        ) : null}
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

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
            الفترة المالية
          </label>
          <select
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="all">جميع الفترات</option>
            {periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.status === 'open' ? 'مفتوحة' : 'مغلقة'})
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
            value={fromDateFilter}
            onChange={(e) => setFromDateFilter(e.target.value)}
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
              value={toDateFilter}
              onChange={(e) => setToDateFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {(periodFilter !== 'all' || fromDateFilter || toDateFilter) ? (
              <button
                type="button"
                onClick={() => {
                  setPeriodFilter('all');
                  setFromDateFilter('');
                  setToDateFilter('');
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
        rows={filteredEntries}
        columns={columns}
        rowKey={(row) => row.id}
        isLoading={loading}
        searchPlaceholder="ابحث برقم القيد أو البيان أو المرجع أو المعد..."
        searchFilter={(row, q) =>
          row.entryNumber.toLowerCase().includes(q) ||
          row.description.toLowerCase().includes(q) ||
          (row.referenceNo || '').toLowerCase().includes(q) ||
          row.createdByName.toLowerCase().includes(q)
        }
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        filterOptions={[
          {value: 'all', label: 'الكل'},
          {value: 'draft', label: 'مسودة'},
          {value: 'pending_approval', label: 'بانتظار الاعتماد'},
          {value: 'approved', label: 'معتمد'},
          {value: 'posted', label: 'مرحّل'},
          {value: 'rejected', label: 'مرفوض'},
        ]}
        emptyTitle="لا توجد قيود يومية مطابقة"
        emptyDescription="أنشئ قيداً يومياً جديداً متوازناً (مدين = دائن) أو عدّل معايير التصفية."
      />

      {/* Create / Edit Draft Modal */}
      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        maxWidthClass="max-w-5xl"
        title={editingEntry ? `تعديل القيد ${editingEntry.entryNumber}` : 'إنشاء مسودة قيد يومي مزدوج'}
        description="يتحقق النظام من توازن المدين والدائن بدقة رقمية عالية ويمنع الترحيل للحسابات التجميعية أو الفترات المغلقة."
      >
        <form onSubmit={handleSaveDraft} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاريخ القيد
              </label>
              <input
                type="date"
                dir="ltr"
                value={entryDate}
                onChange={(e) => handleEntryDateChange(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الفترة المالية (المفتوحة)
              </label>
              <select
                value={fiscalPeriodId}
                onChange={(e) => setFiscalPeriodId(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">اختر الفترة المالية</option>
                {openPeriods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.startDate} → {p.endDate})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                رقم المرجع / المستند (اختياري)
              </label>
              <input
                type="text"
                dir="ltr"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                placeholder="مثال: INV-2026-01"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              البيان العام للقيد
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              placeholder="وصف واضح للعملية المالية..."
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                أسطر القيد (بحد أدنى سطران)
              </h3>
              <button
                type="button"
                onClick={() => setLines((prev) => [...prev, makeEmptyLine(prev.length + 1)])}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة سطر</span>
              </button>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-2.5 py-2.5">#</th>
                    <th className="min-w-[210px] px-2.5 py-2.5">الحساب التفصيلي</th>
                    <th className="min-w-[160px] px-2.5 py-2.5">مركز التكلفة</th>
                    <th className="min-w-[160px] px-2.5 py-2.5">بيان السطر</th>
                    <th className="w-32 px-2.5 py-2.5">مدين</th>
                    <th className="w-32 px-2.5 py-2.5">دائن</th>
                    <th className="w-10 px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lines.map((row, idx) => (
                    <tr key={row.localId}>
                      <td className="px-2.5 py-2 font-mono text-slate-400">{idx + 1}</td>
                      <td className="px-2 py-2">
                        <select
                          value={row.accountId}
                          onChange={(e) => updateLine(row.localId, {accountId: e.target.value})}
                          required
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        >
                          <option value="">اختر حساباً...</option>
                          {postableAccounts.map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              {acc.code} — {acc.nameAr}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <select
                          value={row.costCenterId}
                          onChange={(e) => updateLine(row.localId, {costCenterId: e.target.value})}
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        >
                          <option value="">بدون مركز تكلفة</option>
                          {postableCostCenters.map((cc) => (
                            <option key={cc.id} value={cc.id}>
                              {cc.code} — {cc.nameAr}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={row.description}
                          onChange={(e) => updateLine(row.localId, {description: e.target.value})}
                          placeholder="شرح السطر..."
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          dir="ltr"
                          min="0"
                          step="0.01"
                          value={row.debitInput}
                          onChange={(e) => updateLine(row.localId, {debitInput: e.target.value})}
                          placeholder="0.00"
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          dir="ltr"
                          min="0"
                          step="0.01"
                          value={row.creditInput}
                          onChange={(e) => updateLine(row.localId, {creditInput: e.target.value})}
                          placeholder="0.00"
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </td>
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          disabled={lines.length <= 2}
                          onClick={() =>
                            setLines((prev) => prev.filter((item) => item.localId !== row.localId))
                          }
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 dark:hover:bg-red-950/30"
                          title="حذف السطر"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Live balance summary */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center gap-6">
              <div>
                <span className="text-slate-500 dark:text-slate-400">إجمالي المدين: </span>
                <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatMoneyUnits(draftAnalysis.totalDebitUnits, symbol, decimals)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">إجمالي الدائن: </span>
                <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatMoneyUnits(draftAnalysis.totalCreditUnits, symbol, decimals)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">الفرق: </span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    draftAnalysis.diffUnits === 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {formatMoneyUnits(Math.abs(draftAnalysis.diffUnits), symbol, decimals)}
                </span>
              </div>
            </div>

            <StatusLabel
              tone={draftAnalysis.isBalanced ? 'success' : 'error'}
              label={draftAnalysis.isBalanced ? 'القيد متوازن وجاهز للحفظ' : 'القيد غير متوازن أو غير مكتمل'}
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingDraft || !draftAnalysis.isBalanced}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-teal-600"
            >
              {savingDraft ? 'جارٍ الحفظ...' : editingEntry ? 'تحديث المسودة' : 'حفظ كمسودة'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Details & Workflow Modal */}
      <Modal
        isOpen={Boolean(detailEntry)}
        onClose={() => setDetailEntry(null)}
        maxWidthClass="max-w-4xl"
        title={detailEntry ? `تفاصيل القيد ${detailEntry.entryNumber}` : ''}
        description={detailEntry ? `${detailEntry.description} · الفترة: ${detailEntry.fiscalPeriodName || '—'}` : ''}
      >
        {detailEntry ? (
          <div className="space-y-5">
            <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <p className="text-slate-500 dark:text-slate-400">الحالة</p>
                <div className="mt-1">
                  <StatusLabel
                    tone={STATUS_META[detailEntry.status].tone}
                    label={STATUS_META[detailEntry.status].label}
                  />
                </div>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">تاريخ القيد</p>
                <p className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {detailEntry.entryDate}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">المرجع</p>
                <p className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {detailEntry.referenceNo || '—'}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">أعده</p>
                <p className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {detailEntry.createdByName || '—'}
                </p>
              </div>
            </div>

            {detailEntry.status === 'rejected' && detailEntry.rejectionReason ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
                <span className="font-bold">سبب الرفض: </span>
                <span>{detailEntry.rejectionReason}</span>
              </div>
            ) : null}

            {detailEntry.isReversed ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                هذا القيد تم عكسه مسبقاً بقيد عكسي مستقل ولا يمكن عكسه مرة أخرى.
              </div>
            ) : null}

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2.5">#</th>
                    <th className="px-3 py-2.5">الحساب</th>
                    <th className="px-3 py-2.5">مركز التكلفة</th>
                    <th className="px-3 py-2.5">البيان</th>
                    <th className="px-3 py-2.5 text-left">مدين</th>
                    <th className="px-3 py-2.5 text-left">دائن</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailEntry.lines.map((line) => (
                    <tr key={line.id}>
                      <td className="px-3 py-2.5 font-mono text-slate-400">{line.lineNo}</td>
                      <td className="px-3 py-2.5">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {line.accountCode}
                        </span>{' '}
                        <span className="text-slate-700 dark:text-slate-300">— {line.accountNameAr}</span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-500 dark:text-slate-400">
                        {line.costCenterNameAr || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                        {line.description || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-left font-mono font-medium tabular-nums">
                        {line.debitUnits > 0 ? formatMoneyUnits(line.debitUnits, symbol, decimals) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-left font-mono font-medium tabular-nums">
                        {line.creditUnits > 0 ? formatMoneyUnits(line.creditUnits, symbol, decimals) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50 font-bold dark:border-slate-800 dark:bg-slate-950">
                    <td colSpan={4} className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                      الإجمالي
                    </td>
                    <td className="px-3 py-2.5 text-left font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatMoneyUnits(detailEntry.totalDebitUnits, symbol, decimals)}
                    </td>
                    <td className="px-3 py-2.5 text-left font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatMoneyUnits(detailEntry.totalCreditUnits, symbol, decimals)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Workflow Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {detailEntry.status === 'pending_approval' && !canActorReview
                  ? 'لا يمكن لمُنشئ القيد اعتماد قيده بنفسه (فصل الصلاحيات).'
                  : detailEntry.status === 'posted'
                  ? 'القيد مرحّل ونهائي؛ للتصحيح المالي يُنشأ قيد عكسي.'
                  : 'تخضع جميع التحولات لصلاحيات الدور الوظيفي وسجل التدقيق.'}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canCreate &&
                (detailEntry.status === 'draft' || detailEntry.status === 'rejected') &&
                (isCreator || user?.roleCode === 'admin') ? (
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailEntry;
                      setDetailEntry(null);
                      openEditModal(target);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>تعديل المسودة</span>
                  </button>
                ) : null}

                {canSubmit &&
                (detailEntry.status === 'draft' || detailEntry.status === 'rejected') ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleSubmitForApproval()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>إرسال للاعتماد</span>
                  </button>
                ) : null}

                {canApprove && detailEntry.status === 'pending_approval' && canActorReview ? (
                  <>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleApprove()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>اعتماد القيد</span>
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => setRejectOpen((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>رفض القيد</span>
                    </button>
                  </>
                ) : null}

                {canPost && detailEntry.status === 'approved' && canActorReview ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => setPostConfirmOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>ترحيل القيد نهائياً</span>
                  </button>
                ) : null}

                {canReverse && detailEntry.status === 'posted' && !detailEntry.isReversed ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={handleOpenReverseModal}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>إنشاء قيد عكسي</span>
                  </button>
                ) : null}
              </div>
            </div>

            {/* Inline Reject Form */}
            {rejectOpen ? (
              <form
                onSubmit={handleReject}
                className="space-y-3 rounded-lg border border-red-200 bg-red-50/70 p-4 dark:border-red-900/50 dark:bg-red-950/30"
              >
                <label className="block text-xs font-semibold text-red-900 dark:text-red-200">
                  سبب رفض القيد وإعادته للمحاسب (إلزامي)
                </label>
                <textarea
                  rows={2}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  required
                  placeholder="اذكر التعديل المطلوب على القيد..."
                  className="w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-xs dark:border-red-900 dark:bg-slate-950 dark:text-slate-100"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRejectOpen(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                  >
                    تأكيد الرفض
                  </button>
                </div>
              </form>
            ) : null}

            {/* Post Finality Confirmation */}
            {postConfirmOpen ? (
              <div className="space-y-3 rounded-lg border border-teal-200 bg-teal-50/80 p-4 text-xs dark:border-teal-900/60 dark:bg-teal-950/30">
                <p className="font-bold text-teal-900 dark:text-teal-200">تأكيد الترحيل النهائي للقيد</p>
                <p className="text-teal-800 dark:text-teal-300">
                  سيؤدي الترحيل إلى اعتماد الأثر المالي في ميزان المراجعة والأستاذ العام ومنع تعديل أو حذف القيد نهائياً. للتصحيح لاحقاً يُستخدم القيد العكسي فقط.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPostConfirmOpen(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    تراجع
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleConfirmPost()}
                    className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
                  >
                    {actionBusy ? 'جارٍ الترحيل...' : 'نعم، ترحيل القيد الآن'}
                  </button>
                </div>
              </div>
            ) : null}

            {/* Reverse Form */}
            {reverseOpen ? (
              <form
                onSubmit={handleReverseSubmit}
                className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/80 p-4 dark:border-amber-900/60 dark:bg-amber-950/30"
              >
                <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                  إنشاء وترحيل قيد عكسي ذري (عكس المدين والدائن)
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      تاريخ القيد العكسي
                    </label>
                    <input
                      type="date"
                      dir="ltr"
                      value={reversalDate}
                      onChange={(e) => setReversalDate(e.target.value)}
                      required
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      الفترة المالية المفتوحة
                    </label>
                    <select
                      value={reversalPeriodId}
                      onChange={(e) => setReversalPeriodId(e.target.value)}
                      required
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="">اختر فترة مفتوحة</option>
                      {openPeriods.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    سبب القيد العكسي (إلزامي)
                  </label>
                  <input
                    type="text"
                    value={reversalReason}
                    onChange={(e) => setReversalReason(e.target.value)}
                    required
                    placeholder="مثال: تصحيح قيد ترحيل بالخطأ..."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setReverseOpen(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className="rounded-lg bg-amber-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                  >
                    {actionBusy ? 'جارٍ التنفيذ...' : 'تنفيذ القيد العكسي'}
                  </button>
                </div>
              </form>
            ) : null}

            {/* Stage Timeline */}
            <div className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                سجل مراحل القيد ({detailHistory.length})
              </h3>
              {historyLoading ? (
                <p className="text-xs text-slate-400">جارٍ تحميل سجل المراحل...</p>
              ) : detailHistory.length === 0 ? (
                <p className="text-xs text-slate-400">لا توجد سجلات مراحل إضافية.</p>
              ) : (
                <ul className="space-y-2">
                  {detailHistory.map((h) => (
                    <li
                      key={h.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/50"
                    >
                      <div>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {h.actorName}
                        </span>
                        <span className="mx-1.5 text-slate-400">·</span>
                        <span className="text-slate-700 dark:text-slate-300">
                          {STATUS_META[h.toStatus as JournalEntryStatus]?.label || h.toStatus}
                        </span>
                        {h.notes ? (
                          <span className="mr-2 text-slate-500 dark:text-slate-400">({h.notes})</span>
                        ) : null}
                      </div>
                      <span className="font-mono text-[11px] text-slate-400">
                        {new Date(h.createdAt).toLocaleString('ar-EG')}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
