import {
  CheckCircle2,
  ClipboardCheck,
  Eye,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {inventoryService, type SaveStockCountLineInput} from '@/src/services/inventoryService';
import type {
  InventoryItem,
  StockCount,
  StockCountStatus,
  Warehouse,
  WarehouseStockRow,
} from '@/src/types/erp';

interface CountEntryDraftRow {
  countedInput: string;
  varianceReason: string;
  notes: string;
}

const STATUS_META: Record<
  StockCountStatus,
  {label: string; tone: 'neutral' | 'warning' | 'success' | 'error'}
> = {
  in_progress: {label: 'جاري الجرد', tone: 'neutral'},
  pending_approval: {label: 'بانتظار الاعتماد', tone: 'warning'},
  approved: {label: 'معتمد (بانتظار الترحيل)', tone: 'warning'},
  posted: {label: 'مرحّل ومسوى', tone: 'success'},
  rejected: {label: 'مرفوض للمراجعة', tone: 'error'},
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatQty(val: number): string {
  return val.toLocaleString('en-US', {maximumFractionDigits: 4});
}

export function StockCountsPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [warehouseStock, setWarehouseStock] = useState<WarehouseStockRow[]>([]);
  const [counts, setCounts] = useState<StockCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState('all');
  const [warehouseFilter, setWarehouseFilter] = useState('all');
  const [fromDateFilter, setFromDateFilter] = useState('');
  const [toDateFilter, setToDateFilter] = useState('');

  // Open New Count Modal
  const [openModalVisible, setOpenModalVisible] = useState(false);
  const [newWarehouseId, setNewWarehouseId] = useState('');
  const [countStartDate, setCountStartDate] = useState(todayIso());
  const [newNotes, setNewNotes] = useState('');
  const [scopeMode, setScopeMode] = useState<'all' | 'selected'>('all');
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [itemScopeSearch, setItemScopeSearch] = useState('');
  const [openingBusy, setOpeningBusy] = useState(false);

  // Detail & Count Entry Modal
  const [detailCount, setDetailCount] = useState<StockCount | null>(null);
  const [lineDrafts, setLineDrafts] = useState<Record<string, CountEntryDraftRow>>({});
  const [countEndDateInput, setCountEndDateInput] = useState(todayIso());
  const [detailNotesInput, setDetailNotesInput] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [postConfirmOpen, setPostConfirmOpen] = useState(false);
  const [staleSnapshotHint, setStaleSnapshotHint] = useState<string | null>(null);

  const canCreate = hasPermission('inventory.counts.create');
  const canSubmit = hasPermission('inventory.counts.submit');
  const canApprove = hasPermission('inventory.counts.approve');
  const canPost = hasPermission('inventory.counts.post');

  const initDetailDrafts = useCallback((cnt: StockCount | null) => {
    if (!cnt) {
      setLineDrafts({});
      return;
    }
    const next: Record<string, CountEntryDraftRow> = {};
    for (const line of cnt.lines) {
      next[line.id] = {
        countedInput: line.countedQuantity !== null ? String(line.countedQuantity) : '',
        varianceReason: line.varianceReason || '',
        notes: line.notes || '',
      };
    }
    setLineDrafts(next);
    setCountEndDateInput(cnt.countEndDate || todayIso());
    setDetailNotesInput(cnt.notes || '');
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [whList, itemList, stockList, cntList] = await Promise.all([
        inventoryService.fetchWarehouses(isDemoMode),
        inventoryService.fetchItems(isDemoMode),
        inventoryService.fetchWarehouseStock(isDemoMode),
        inventoryService.fetchStockCounts(isDemoMode),
      ]);
      setWarehouses(whList);
      setItems(itemList);
      setWarehouseStock(stockList);
      setCounts(cntList);
      setDetailCount((prev) => {
        if (!prev) return null;
        const fresh = cntList.find((c) => c.id === prev.id) ?? null;
        if (fresh) initDetailDrafts(fresh);
        return fresh;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل محاضر الجرد والتسوية.');
    } finally {
      setLoading(false);
    }
  }, [initDetailDrafts, isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeWarehouses = useMemo(() => warehouses.filter((w) => w.isActive), [warehouses]);
  const activeItems = useMemo(() => items.filter((i) => i.isActive), [items]);

  const warehouseStockItemsCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of warehouseStock) {
      map.set(row.warehouseId, (map.get(row.warehouseId) ?? 0) + 1);
    }
    return map;
  }, [warehouseStock]);

  const openNewCountModal = () => {
    if (activeWarehouses.length === 0) {
      pushToast({type: 'warning', title: 'لا توجد مستودعات نشطة لبدء الجرد.'});
      return;
    }
    const defaultWh = activeWarehouses[0].id;
    setNewWarehouseId(defaultWh);
    setCountStartDate(todayIso());
    setNewNotes('');
    setScopeMode((warehouseStockItemsCount.get(defaultWh) ?? 0) > 0 ? 'all' : 'selected');
    setSelectedItemIds([]);
    setItemScopeSearch('');
    setOpenModalVisible(true);
  };

  const openDetailModal = (cnt: StockCount) => {
    setDetailCount(cnt);
    initDetailDrafts(cnt);
    setRejectOpen(false);
    setRejectReason('');
    setPostConfirmOpen(false);
    setStaleSnapshotHint(null);
  };

  const filteredScopeItems = useMemo(() => {
    const q = itemScopeSearch.trim().toLowerCase();
    if (!q) return activeItems;
    return activeItems.filter(
      (i) => i.code.toLowerCase().includes(q) || i.nameAr.toLowerCase().includes(q),
    );
  }, [activeItems, itemScopeSearch]);

  const toggleItemSelection = (itemId: string) => {
    setSelectedItemIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId],
    );
  };

  const handleOpenCount = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !newWarehouseId) return;

    if (scopeMode === 'all' && (warehouseStockItemsCount.get(newWarehouseId) ?? 0) === 0) {
      pushToast({
        type: 'warning',
        title: 'المستودع المختار لا يحتوي أرصدة مسجلة بعد',
        description: 'اختر "تحديد أصناف معينة" لتحديد الأصناف المطلوب جردها يدوياً.',
      });
      return;
    }
    if (scopeMode === 'selected' && selectedItemIds.length === 0) {
      pushToast({type: 'warning', title: 'اختر صنفاً واحداً على الأقل لبدء محضر الجرد.'});
      return;
    }

    setOpeningBusy(true);
    try {
      const createdId = await inventoryService.openStockCount(
        isDemoMode,
        {
          warehouseId: newWarehouseId,
          countStartDate,
          notes: newNotes,
          itemIds: scopeMode === 'selected' ? selectedItemIds : undefined,
        },
        user.id,
        user.fullName,
      );
      pushToast({
        type: 'success',
        title: 'تم فتح محضر الجرد وتثبيت لقطة الرصيد الدفتري',
      });
      setOpenModalVisible(false);
      await loadData();
      // Auto-open the newly created count sheet
      const freshList = await inventoryService.fetchStockCounts(isDemoMode);
      const created = freshList.find((c) => c.id === createdId);
      if (created) openDetailModal(created);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر فتح محضر الجرد',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setOpeningBusy(false);
    }
  };

  const countEntryAnalysis = useMemo(() => {
    if (!detailCount) {
      return {
        canSave: false,
        canSubmit: false,
        saveError: '',
        submitError: '',
        parsedForSave: [] as SaveStockCountLineInput[],
        discrepancyCount: 0,
      };
    }

    const parsedForSave: SaveStockCountLineInput[] = [];
    let uncountedCount = 0;
    let unexplainedVarianceCount = 0;
    let discrepancyCount = 0;
    let saveError = '';

    for (const line of detailCount.lines) {
      const draft = lineDrafts[line.id] ?? {
        countedInput: line.countedQuantity !== null ? String(line.countedQuantity) : '',
        varianceReason: line.varianceReason || '',
        notes: line.notes || '',
      };

      const raw = draft.countedInput.trim();
      if (raw === '') {
        uncountedCount += 1;
        continue;
      }

      const qty = Number(raw);
      if (Number.isNaN(qty) || qty < 0) {
        saveError = `السطر ${line.lineNo} (${line.itemNameAr}): الكمية الفعلية يجب أن تكون صفراً فأكثر.`;
        break;
      }
      if (!line.allowFractional && !Number.isInteger(qty)) {
        saveError = `السطر ${line.lineNo} (${line.itemNameAr}): وحدة "${line.unitNameAr}" لا تقبل الكسور العشرية.`;
        break;
      }

      const rounded = Number(qty.toFixed(4));
      const variance = Number((rounded - line.systemQuantity).toFixed(4));
      if (variance !== 0) {
        discrepancyCount += 1;
        if (!draft.varianceReason.trim()) {
          unexplainedVarianceCount += 1;
        }
      }

      parsedForSave.push({
        lineId: line.id,
        itemId: line.itemId,
        countedQuantity: rounded,
        varianceReason: draft.varianceReason.trim() || undefined,
        notes: draft.notes.trim() || undefined,
      });
    }

    let submitError = saveError;
    if (!submitError && uncountedCount > 0) {
      submitError = `يوجد (${uncountedCount}) أصناف لم يُدخل لها الجرد الفعلي بعد.`;
    } else if (!submitError && unexplainedVarianceCount > 0) {
      submitError = `يجب توضيح سبب الفرق لجميع الأصناف التي بها عجز أو زيادة (${unexplainedVarianceCount}).`;
    }

    return {
      canSave: !saveError && parsedForSave.length > 0,
      canSubmit: !submitError && detailCount.lines.length > 0,
      saveError,
      submitError,
      parsedForSave,
      discrepancyCount,
    };
  }, [detailCount, lineDrafts]);

  const handleSaveResults = async () => {
    if (!detailCount) return;
    if (!countEntryAnalysis.canSave) {
      pushToast({
        type: 'warning',
        title: 'تعذر حفظ نتائج الجرد',
        description: countEntryAnalysis.saveError || 'أدخل كمية فعلية لصنف واحد على الأقل.',
      });
      return;
    }
    setActionBusy(true);
    try {
      await inventoryService.saveStockCountResults(
        isDemoMode,
        detailCount.id,
        countEntryAnalysis.parsedForSave,
        detailNotesInput,
      );
      pushToast({type: 'success', title: 'تم حفظ نتائج الجرد واحتساب الفروقات'});
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ نتائج الجرد',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleRefreshSnapshot = async () => {
    if (!detailCount) return;
    setActionBusy(true);
    try {
      await inventoryService.refreshStockCountSnapshot(isDemoMode, detailCount.id);
      setStaleSnapshotHint(null);
      pushToast({
        type: 'success',
        title: 'تم تحديث لقطة الرصيد الدفتري',
        description: 'تم سحب أحدث أرصدة المستودع وإعادة احتساب الفروقات.',
      });
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تحديث لقطة الأرصدة',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (!detailCount) return;
    if (!countEntryAnalysis.canSubmit) {
      pushToast({
        type: 'warning',
        title: 'أكمل محضر الجرد قبل الإرسال',
        description: countEntryAnalysis.submitError,
      });
      return;
    }
    setActionBusy(true);
    try {
      // Persist latest inputs cleanly first, then submit
      await inventoryService.saveStockCountResults(
        isDemoMode,
        detailCount.id,
        countEntryAnalysis.parsedForSave,
        detailNotesInput,
      );
      await inventoryService.submitStockCount(
        isDemoMode,
        detailCount.id,
        countEndDateInput || todayIso(),
        detailNotesInput,
      );
      pushToast({type: 'success', title: 'تم إغلاق محضر الجرد وإرساله للاعتماد'});
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر إرسال محضر الجرد للاعتماد',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprove = async () => {
    if (!detailCount || !user) return;
    setActionBusy(true);
    try {
      await inventoryService.approveStockCount(
        isDemoMode,
        detailCount.id,
        user.id,
        user.fullName,
      );
      pushToast({type: 'success', title: 'تم اعتماد محضر الجرد (جاهز لترحيل التسوية)'});
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر اعتماد محضر الجرد',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailCount || !user) return;
    if (rejectReason.trim().length < 3) {
      pushToast({type: 'warning', title: 'يرجى إدخال سبب الرفض (3 أحرف على الأقل).'});
      return;
    }
    setActionBusy(true);
    try {
      await inventoryService.rejectStockCount(isDemoMode, detailCount.id, user.id, rejectReason);
      setStaleSnapshotHint(null);
      pushToast({type: 'info', title: 'تم رفض محضر الجرد وإعادته للمراجعة وتحديث اللقطة'});
      setRejectOpen(false);
      setRejectReason('');
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر رفض محضر الجرد',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handlePost = async () => {
    if (!detailCount || !user) return;
    setActionBusy(true);
    setStaleSnapshotHint(null);
    try {
      await inventoryService.postStockCount(
        isDemoMode,
        detailCount.id,
        user.id,
        user.fullName,
      );
      pushToast({
        type: 'success',
        title: `تم ترحيل تسوية الجرد ${detailCount.countNumber}`,
        description: 'تمت تسوية فروقات المستودع وتوثيق حركات التسوية في دفتر الحركات.',
      });
      setPostConfirmOpen(false);
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر ترحيل التسوية.';
      if (msg.includes('قديمة') || msg.includes('حركات بعد بدء الجرد')) {
        setStaleSnapshotHint(
          `${msg} — لحماية الأرصدة من التسوية على بيانات قديمة: ارفض المحضر لإعادته للمراجعة ثم اضغط "تحديث لقطة الأرصدة" وأعد الإرسال والاعتماد.`,
        );
      }
      pushToast({
        type: 'error',
        title: 'تعذر ترحيل تسوية الجرد',
        description: msg,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const filteredCounts = useMemo(() => {
    return counts.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (warehouseFilter !== 'all' && c.warehouseId !== warehouseFilter) return false;
      if (fromDateFilter && c.countStartDate < fromDateFilter) return false;
      if (toDateFilter && c.countStartDate > toDateFilter) return false;
      return true;
    });
  }, [counts, fromDateFilter, statusFilter, toDateFilter, warehouseFilter]);

  const columns: DataTableColumn<StockCount>[] = [
    {
      key: 'countNumber',
      header: 'رقم المحضر',
      sortable: true,
      sortValue: (r) => r.countNumber,
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
          {r.countNumber}
        </span>
      ),
    },
    {
      key: 'countStartDate',
      header: 'فترة الجرد',
      sortable: true,
      sortValue: (r) => r.countStartDate,
      render: (r) => (
        <div className="font-mono text-xs">
          <p>{r.countStartDate}</p>
          {r.countEndDate ? (
            <p className="text-[11px] text-slate-500">حتى {r.countEndDate}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'warehouse',
      header: 'المستودع',
      render: (r) => (
        <div>
          <p className="text-xs font-medium text-slate-900 dark:text-slate-100">{r.warehouseNameAr}</p>
          <p className="font-mono text-[11px] text-slate-500">{r.warehouseCode}</p>
        </div>
      ),
    },
    {
      key: 'countedByName',
      header: 'المسؤول عن الجرد',
      render: (r) => <span className="text-xs text-slate-700 dark:text-slate-300">{r.countedByName}</span>,
    },
    {
      key: 'itemsStats',
      header: 'الأصناف / الفروقات',
      align: 'end',
      render: (r) => (
        <div className="font-mono text-xs tabular-nums">
          <p className="font-semibold text-slate-900 dark:text-slate-100">{r.totalItemsCount} صنف</p>
          <p
            className={`text-[11px] ${
              r.discrepancyItemsCount > 0
                ? 'font-semibold text-amber-700 dark:text-amber-400'
                : 'text-slate-500'
            }`}
          >
            {r.discrepancyItemsCount > 0 ? `${r.discrepancyItemsCount} بها فروقات` : 'مطابق'}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (r) => <StatusLabel tone={STATUS_META[r.status].tone} label={STATUS_META[r.status].label} />,
    },
    {
      key: 'actions',
      header: 'الإجراءات',
      render: (r) => (
        <button
          type="button"
          onClick={() => openDetailModal(r)}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Eye className="h-3.5 w-3.5" />
          <span>فتح المحضر</span>
        </button>
      ),
    },
  ];

  // Permissions & separation of duties on detailCount
  const isCountActor = Boolean(
    detailCount &&
      user &&
      (detailCount.createdBy === user.id || detailCount.countedBy === user.id),
  );
  const canEditCountLines = Boolean(
    detailCount &&
      canCreate &&
      (detailCount.status === 'in_progress' || detailCount.status === 'rejected') &&
      (isCountActor || user?.roleCode === 'admin'),
  );
  const canSubmitDetail = Boolean(
    detailCount &&
      canSubmit &&
      (detailCount.status === 'in_progress' || detailCount.status === 'rejected') &&
      (isCountActor || user?.roleCode === 'admin'),
  );
  const canApproveDetail = Boolean(
    detailCount && canApprove && detailCount.status === 'pending_approval' && !isCountActor,
  );
  const canRejectDetail = Boolean(
    detailCount &&
      canApprove &&
      (detailCount.status === 'pending_approval' || detailCount.status === 'approved'),
  );
  const canPostDetail = Boolean(detailCount && canPost && detailCount.status === 'approved');

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            الجرد الفعلي وتسوية الفروقات
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            محاضر جرد دورية مع تثبيت لقطة الرصيد الدفتري، إدخال الجرد الفعلي، توثيق أسباب الفائض أو العجز، وترحيل التسوية بعد الاعتماد.
          </p>
        </div>

        {canCreate ? (
          <button
            type="button"
            onClick={openNewCountModal}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Plus className="h-4 w-4" />
            <span>فتح محضر جرد جديد</span>
          </button>
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
            المستودع
          </label>
          <select
            value={warehouseFilter}
            onChange={(e) => setWarehouseFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="all">جميع المستودعات</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.nameAr}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
            من تاريخ بدء الجرد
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
            إلى تاريخ بدء الجرد
          </label>
          <div className="flex gap-2">
            <input
              type="date"
              dir="ltr"
              value={toDateFilter}
              onChange={(e) => setToDateFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {warehouseFilter !== 'all' || fromDateFilter || toDateFilter ? (
              <button
                type="button"
                onClick={() => {
                  setWarehouseFilter('all');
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
        rows={filteredCounts}
        columns={columns}
        rowKey={(r) => r.id}
        isLoading={loading}
        searchPlaceholder="ابحث برقم المحضر أو المستودع أو اسم الجارد..."
        searchFilter={(r, q) =>
          r.countNumber.toLowerCase().includes(q) ||
          r.warehouseNameAr.toLowerCase().includes(q) ||
          r.countedByName.toLowerCase().includes(q)
        }
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        filterOptions={[
          {value: 'all', label: 'الكل'},
          {value: 'in_progress', label: 'جاري الجرد'},
          {value: 'pending_approval', label: 'بانتظار الاعتماد'},
          {value: 'approved', label: 'معتمد'},
          {value: 'posted', label: 'مرحّل'},
          {value: 'rejected', label: 'مرفوض'},
        ]}
        emptyTitle="لا توجد محاضر جرد مسجلة"
        emptyDescription="افتح محضر جرد جديد لتثبيت لقطة الرصيد الدفتري ومطابقتها مع الجرد الفعلي في المستودع."
      />

      {/* Open New Stock Count Modal */}
      <Modal
        isOpen={openModalVisible}
        onClose={() => setOpenModalVisible(false)}
        maxWidthClass="max-w-2xl"
        title="فتح محضر جرد مخزني جديد"
        description="تُلتقط الأرصدة الدفترية الحالية لحظة فتح المحضر لمقارنتها مع الجرد الفعلي ومنع التسوية على رصيد متغير."
      >
        <form onSubmit={handleOpenCount} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                المستودع المراد جرده
              </label>
              <select
                value={newWarehouseId}
                onChange={(e) => {
                  const whId = e.target.value;
                  setNewWarehouseId(whId);
                  if ((warehouseStockItemsCount.get(whId) ?? 0) === 0) {
                    setScopeMode('selected');
                  }
                }}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">اختر المستودع...</option>
                {activeWarehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.nameAr} ({warehouseStockItemsCount.get(w.id) ?? 0} صنف)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاريخ بدء الجرد
              </label>
              <input
                type="date"
                dir="ltr"
                value={countStartDate}
                onChange={(e) => setCountStartDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              ملاحظات الجرد (اختياري)
            </label>
            <input
              type="text"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="مثال: جرد ربع سنوي للمستودع الرئيسي..."
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">نطاق الأصناف</p>
            <div className="flex flex-wrap gap-4 text-xs">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="countScope"
                  checked={scopeMode === 'all'}
                  onChange={() => setScopeMode('all')}
                  className="accent-teal-700"
                />
                <span>
                  كافة الأصناف المسجلة أرصدتها في المستودع (
                  {warehouseStockItemsCount.get(newWarehouseId) ?? 0})
                </span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="countScope"
                  checked={scopeMode === 'selected'}
                  onChange={() => setScopeMode('selected')}
                  className="accent-teal-700"
                />
                <span>تحديد أصناف معينة ({selectedItemIds.length})</span>
              </label>
            </div>

            {scopeMode === 'selected' ? (
              <div className="mt-3 space-y-2">
                <input
                  type="text"
                  value={itemScopeSearch}
                  onChange={(e) => setItemScopeSearch(e.target.value)}
                  placeholder="ابحث برمز الصنف أو اسمه..."
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-700 dark:bg-slate-900">
                  {filteredScopeItems.map((it) => {
                    const checked = selectedItemIds.includes(it.id);
                    return (
                      <label
                        key={it.id}
                        className="flex cursor-pointer items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleItemSelection(it.id)}
                            className="accent-teal-700"
                          />
                          <span className="font-mono font-semibold">{it.code}</span>
                          <span>— {it.nameAr}</span>
                        </span>
                        <span className="text-[11px] text-slate-400">{it.baseUnitNameAr}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setOpenModalVisible(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={openingBusy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              <span>{openingBusy ? 'جارٍ فتح المحضر...' : 'فتح محضر الجرد'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Detail & Count Entry Modal */}
      <Modal
        isOpen={Boolean(detailCount)}
        onClose={() => setDetailCount(null)}
        maxWidthClass="max-w-5xl"
        title={detailCount ? `محضر الجرد ${detailCount.countNumber}` : ''}
        description={
          detailCount
            ? `${detailCount.warehouseNameAr} (${detailCount.warehouseCode}) · المسؤول عن الجرد: ${detailCount.countedByName}`
            : ''
        }
      >
        {detailCount ? (
          <div className="space-y-5">
            <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-3 lg:grid-cols-5 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <p className="text-slate-500 dark:text-slate-400">الحالة</p>
                <div className="mt-1">
                  <StatusLabel
                    tone={STATUS_META[detailCount.status].tone}
                    label={STATUS_META[detailCount.status].label}
                  />
                </div>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">تاريخ البدء</p>
                <p className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {detailCount.countStartDate}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">تاريخ الانتهاء</p>
                {canEditCountLines ? (
                  <input
                    type="date"
                    dir="ltr"
                    value={countEndDateInput}
                    onChange={(e) => setCountEndDateInput(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                ) : (
                  <p className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {detailCount.countEndDate || '—'}
                  </p>
                )}
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">عدد الأصناف</p>
                <p className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {detailCount.totalItemsCount}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">أصناف بها فروقات</p>
                <p className="mt-1 font-mono font-semibold text-amber-700 dark:text-amber-400">
                  {canEditCountLines
                    ? countEntryAnalysis.discrepancyCount
                    : detailCount.discrepancyItemsCount}
                </p>
              </div>
            </div>

            {canEditCountLines ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  ملاحظات المحضر
                </label>
                <input
                  type="text"
                  value={detailNotesInput}
                  onChange={(e) => setDetailNotesInput(e.target.value)}
                  placeholder="ملاحظات عامة على الجرد..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            ) : detailCount.notes ? (
              <div className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                <span className="font-semibold">ملاحظات: </span>
                <span>{detailCount.notes}</span>
              </div>
            ) : null}

            {detailCount.status === 'rejected' && detailCount.rejectionReason ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
                <span className="font-bold">سبب الرفض: </span>
                <span>{detailCount.rejectionReason}</span>
              </div>
            ) : null}

            {staleSnapshotHint ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                <p className="font-bold">تنبيه حماية لقطة الجرد</p>
                <p className="mt-1">{staleSnapshotHint}</p>
              </div>
            ) : null}

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-2.5 py-2.5">#</th>
                    <th className="min-w-[190px] px-2.5 py-2.5">الصنف</th>
                    <th className="px-2.5 py-2.5 text-left">الرصيد الدفتري (اللقطة)</th>
                    <th className="w-32 px-2.5 py-2.5 text-left">الجرد الفعلي</th>
                    <th className="px-2.5 py-2.5 text-left">الفرق</th>
                    <th className="min-w-[180px] px-2.5 py-2.5">سبب الفرق (إلزامي عند الاختلاف)</th>
                    <th className="min-w-[130px] px-2.5 py-2.5">ملاحظات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailCount.lines.map((line) => {
                    const draft = lineDrafts[line.id] ?? {
                      countedInput:
                        line.countedQuantity !== null ? String(line.countedQuantity) : '',
                      varianceReason: line.varianceReason || '',
                      notes: line.notes || '',
                    };

                    let liveVariance: number | null = line.varianceQuantity;
                    if (canEditCountLines) {
                      if (draft.countedInput.trim() === '') {
                        liveVariance = null;
                      } else {
                        const parsed = Number(draft.countedInput);
                        liveVariance = Number.isNaN(parsed)
                          ? null
                          : Number((parsed - line.systemQuantity).toFixed(4));
                      }
                    }

                    const hasVariance = liveVariance !== null && liveVariance !== 0;

                    return (
                      <tr key={line.id}>
                        <td className="px-2.5 py-2 font-mono text-slate-400">{line.lineNo}</td>
                        <td className="px-2.5 py-2">
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {line.itemCode}
                          </span>
                          <p className="text-slate-700 dark:text-slate-300">{line.itemNameAr}</p>
                        </td>
                        <td className="px-2.5 py-2 text-left font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                          {formatQty(line.systemQuantity)} {line.unitNameAr}
                        </td>
                        <td className="px-2.5 py-2 text-left">
                          {canEditCountLines ? (
                            <input
                              type="number"
                              dir="ltr"
                              min="0"
                              step={line.allowFractional ? '0.0001' : '1'}
                              value={draft.countedInput}
                              onChange={(e) =>
                                setLineDrafts((prev) => ({
                                  ...prev,
                                  [line.id]: {...draft, countedInput: e.target.value},
                                }))
                              }
                              placeholder="أدخل الكمية"
                              className="w-28 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-left font-mono text-xs font-semibold dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                          ) : line.countedQuantity !== null ? (
                            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {formatQty(line.countedQuantity)} {line.unitNameAr}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 text-left font-mono font-bold tabular-nums">
                          {liveVariance === null ? (
                            <span className="text-slate-400">—</span>
                          ) : liveVariance > 0 ? (
                            <span dir="ltr" className="text-emerald-700 dark:text-emerald-400">
                              +{formatQty(liveVariance)}
                            </span>
                          ) : liveVariance < 0 ? (
                            <span dir="ltr" className="text-red-700 dark:text-red-400">
                              {formatQty(liveVariance)}
                            </span>
                          ) : (
                            <span className="text-slate-500">0 مطابق</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2">
                          {canEditCountLines ? (
                            <input
                              type="text"
                              value={draft.varianceReason}
                              onChange={(e) =>
                                setLineDrafts((prev) => ({
                                  ...prev,
                                  [line.id]: {...draft, varianceReason: e.target.value},
                                }))
                              }
                              placeholder={hasVariance ? 'مطلوب توضيح سبب الفرق...' : 'اختياري'}
                              className={`w-full rounded-md border px-2 py-1.5 text-xs dark:bg-slate-950 dark:text-slate-100 ${
                                hasVariance && !draft.varianceReason.trim()
                                  ? 'border-amber-400 bg-amber-50/40 dark:border-amber-700'
                                  : 'border-slate-200 bg-white dark:border-slate-700'
                              }`}
                            />
                          ) : (
                            <span className="text-slate-700 dark:text-slate-300">
                              {line.varianceReason || '—'}
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-2">
                          {canEditCountLines ? (
                            <input
                              type="text"
                              value={draft.notes}
                              onChange={(e) =>
                                setLineDrafts((prev) => ({
                                  ...prev,
                                  [line.id]: {...draft, notes: e.target.value},
                                }))
                              }
                              placeholder="ملاحظة..."
                              className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400">
                              {line.notes || '—'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {canEditCountLines && countEntryAnalysis.submitError ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                {countEntryAnalysis.submitError}
              </div>
            ) : null}

            {detailCount.status === 'pending_approval' && isCountActor ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  فصل المهام: لا يُسمح لمنشئ محضر الجرد أو المسؤول عن تنفيذه باعتماد التسوية بنفسه؛ يجب أن يعتمده مستخدم مخول آخر.
                </span>
              </div>
            ) : null}

            {/* Workflow Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {detailCount.status === 'posted'
                  ? 'تم ترحيل تسوية الجرد وتعديل أرصدة المستودع وتوثيقها في دفتر الحركات.'
                  : 'تُحفظ الفروقات وتخضع لاعتماد مستقل قبل تعديل أرصدة المستودع.'}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canEditCountLines ? (
                  <>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleRefreshSnapshot()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>تحديث لقطة الأرصدة</span>
                    </button>

                    <button
                      type="button"
                      disabled={actionBusy || !countEntryAnalysis.canSave}
                      onClick={() => void handleSaveResults()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-50 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>حفظ النتائج</span>
                    </button>
                  </>
                ) : null}

                {canSubmitDetail ? (
                  <button
                    type="button"
                    disabled={actionBusy || !countEntryAnalysis.canSubmit}
                    onClick={() => void handleSubmit()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>إغلاق وإرسال للاعتماد</span>
                  </button>
                ) : null}

                {canApproveDetail ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleApprove()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>اعتماد التسوية</span>
                  </button>
                ) : null}

                {canRejectDetail ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => setRejectOpen((p) => !p)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    <span>رفض</span>
                  </button>
                ) : null}

                {canPostDetail ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => setPostConfirmOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>ترحيل تسوية الجرد</span>
                  </button>
                ) : null}
              </div>
            </div>

            {rejectOpen ? (
              <form
                onSubmit={handleReject}
                className="space-y-3 rounded-lg border border-red-200 bg-red-50/70 p-4 dark:border-red-900/50 dark:bg-red-950/20"
              >
                <label className="block text-xs font-semibold text-red-900 dark:text-red-200">
                  سبب رفض محضر الجرد
                </label>
                <input
                  type="text"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  required
                  placeholder="أدخل سبب الرفض ليتمكن أمين المستودع من إعادة المراجعة..."
                  className="w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-xs dark:border-red-900 dark:bg-slate-950 dark:text-slate-100"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRejectOpen(false)}
                    className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className="rounded-md bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
                  >
                    تأكيد الرفض
                  </button>
                </div>
              </form>
            ) : null}

            {postConfirmOpen ? (
              <div className="space-y-3 rounded-lg border border-teal-200 bg-teal-50/70 p-4 dark:border-teal-900/50 dark:bg-teal-950/20">
                <p className="text-xs font-semibold text-teal-950 dark:text-teal-200">
                  تأكيد ترحيل تسوية فروقات الجرد
                </p>
                <p className="text-xs leading-relaxed text-teal-900 dark:text-teal-300">
                  سيتم التحقق من ثبات لقطة الأرصدة الدفترية وعدم حدوث حركات مخزنية جديدة أثناء الجرد، ثم تسجيل حركات تسوية زيادة أو عجز لتطابق الأرصدة الواقع الفعلي في ({detailCount.warehouseNameAr}).
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPostConfirmOpen(false)}
                    className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handlePost()}
                    className="rounded-md bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                  >
                    {actionBusy ? 'جارٍ الترحيل...' : 'تأكيد ترحيل التسوية'}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
