import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Edit3,
  Eye,
  Plus,
  Send,
  ShieldAlert,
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
import {inventoryService, type StockTransferLineInput} from '@/src/services/inventoryService';
import type {
  InventoryItem,
  StockTransfer,
  StockTransferStatus,
  Warehouse,
  WarehouseStockRow,
} from '@/src/types/erp';

interface DraftTransferLineRow {
  localId: string;
  itemId: string;
  quantityInput: string;
  variantLabel: string;
  notes: string;
}

const STATUS_META: Record<
  StockTransferStatus,
  {label: string; tone: 'neutral' | 'warning' | 'success' | 'error'}
> = {
  draft: {label: 'مسودة', tone: 'neutral'},
  pending_approval: {label: 'بانتظار الاعتماد', tone: 'warning'},
  approved: {label: 'معتمد (بانتظار الترحيل)', tone: 'warning'},
  posted: {label: 'مرحّل ومنقول', tone: 'success'},
  rejected: {label: 'مرفوض', tone: 'error'},
};

function makeEmptyLine(idx: number): DraftTransferLineRow {
  return {
    localId: `trf-line-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    itemId: '',
    quantityInput: '',
    variantLabel: '',
    notes: '',
  };
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatQty(val: number): string {
  return val.toLocaleString('en-US', {maximumFractionDigits: 4});
}

export function StockTransfersPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [warehouseStock, setWarehouseStock] = useState<WarehouseStockRow[]>([]);
  const [transfers, setTransfers] = useState<StockTransfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // List Filters
  const [statusFilter, setStatusFilter] = useState('all');
  const [fromWarehouseFilter, setFromWarehouseFilter] = useState('all');
  const [toWarehouseFilter, setToWarehouseFilter] = useState('all');
  const [fromDateFilter, setFromDateFilter] = useState('');
  const [toDateFilter, setToDateFilter] = useState('');

  // Create / Edit Draft Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTransfer, setEditingTransfer] = useState<StockTransfer | null>(null);
  const [transferDate, setTransferDate] = useState(todayIso());
  const [fromWarehouseId, setFromWarehouseId] = useState('');
  const [toWarehouseId, setToWarehouseId] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftTransferLineRow[]>([makeEmptyLine(1)]);
  const [savingDraft, setSavingDraft] = useState(false);

  // Detail & Workflow Modal
  const [detailTransfer, setDetailTransfer] = useState<StockTransfer | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [postConfirmOpen, setPostConfirmOpen] = useState(false);

  const canCreate = hasPermission('inventory.transfers.create');
  const canSubmit = hasPermission('inventory.transfers.submit');
  const canApprove = hasPermission('inventory.transfers.approve');
  const canPost = hasPermission('inventory.transfers.post');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [whList, itemList, stockList, trfList] = await Promise.all([
        inventoryService.fetchWarehouses(isDemoMode),
        inventoryService.fetchItems(isDemoMode),
        inventoryService.fetchWarehouseStock(isDemoMode),
        inventoryService.fetchStockTransfers(isDemoMode),
      ]);
      setWarehouses(whList);
      setItems(itemList);
      setWarehouseStock(stockList);
      setTransfers(trfList);
      setDetailTransfer((prev) => (prev ? trfList.find((t) => t.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل أوامر التحويل بين المستودعات.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeWarehouses = useMemo(() => warehouses.filter((w) => w.isActive), [warehouses]);
  const activeItems = useMemo(() => items.filter((i) => i.isActive), [items]);
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const stockLookup = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of warehouseStock) {
      map.set(`${row.warehouseId}:${row.itemId}`, row.quantityOnHand);
    }
    return map;
  }, [warehouseStock]);

  const getAvailableQty = useCallback(
    (whId: string, itmId: string): number => {
      if (!whId || !itmId) return 0;
      return stockLookup.get(`${whId}:${itmId}`) ?? 0;
    },
    [stockLookup],
  );

  const openCreateModal = () => {
    if (activeWarehouses.length < 2) {
      pushToast({
        type: 'warning',
        title: 'يلزم مستودعان نشطان على الأقل',
        description: 'أضف مستودعاً ثانياً من شاشة المستودعات ودليل الأصناف لإجراء التحويل بين المستودعات.',
      });
      return;
    }
    if (activeItems.length === 0) {
      pushToast({
        type: 'warning',
        title: 'دليل الأصناف فارغ',
        description: 'أضف صنفاً نشطاً واحداً على الأقل قبل إنشاء أمر تحويل.',
      });
      return;
    }

    setEditingTransfer(null);
    setTransferDate(todayIso());
    setFromWarehouseId(activeWarehouses[0].id);
    setToWarehouseId(activeWarehouses[1].id);
    setNotes('');
    setLines([makeEmptyLine(1)]);
    setEditorOpen(true);
  };

  const openEditModal = (trf: StockTransfer) => {
    setEditingTransfer(trf);
    setTransferDate(trf.transferDate);
    setFromWarehouseId(trf.fromWarehouseId);
    setToWarehouseId(trf.toWarehouseId);
    setNotes(trf.notes || '');
    setLines(
      trf.lines.map((l, idx) => ({
        localId: l.id || `edit-trf-${idx}`,
        itemId: l.itemId,
        quantityInput: String(l.quantity),
        variantLabel: l.variantLabel || '',
        notes: l.notes || '',
      })),
    );
    setEditorOpen(true);
  };

  const openDetailModal = (trf: StockTransfer) => {
    setDetailTransfer(trf);
    setRejectOpen(false);
    setRejectReason('');
    setPostConfirmOpen(false);
  };

  const updateLine = (localId: string, patch: Partial<DraftTransferLineRow>) => {
    setLines((prev) => prev.map((row) => (row.localId === localId ? {...row, ...patch} : row)));
  };

  const draftAnalysis = useMemo(() => {
    let totalQuantity = 0;
    const errors: string[] = [];
    const warnings: string[] = [];
    const parsedLines: StockTransferLineInput[] = [];
    const qtyPerItem = new Map<string, number>();

    if (fromWarehouseId && toWarehouseId && fromWarehouseId === toWarehouseId) {
      errors.push('لا يمكن التحويل من المستودع إلى المستودع نفسه.');
    }

    for (let idx = 0; idx < lines.length; idx++) {
      const row = lines[idx];
      const lineNo = idx + 1;
      const item = itemById.get(row.itemId);
      if (!item) {
        errors.push(`السطر ${lineNo}: اختر الصنف.`);
        continue;
      }

      const qty = Number(row.quantityInput);
      if (!row.quantityInput.trim() || Number.isNaN(qty) || qty <= 0) {
        errors.push(`السطر ${lineNo} (${item.nameAr}): أدخل كمية موجبة أكبر من صفر.`);
        continue;
      }

      if (!item.allowFractional && !Number.isInteger(qty)) {
        errors.push(`السطر ${lineNo} (${item.nameAr}): وحدة "${item.baseUnitNameAr}" لا تقبل الكسور العشرية.`);
        continue;
      }

      const roundedQty = Number(qty.toFixed(4));
      totalQuantity += roundedQty;
      qtyPerItem.set(item.id, Number(((qtyPerItem.get(item.id) ?? 0) + roundedQty).toFixed(4)));

      parsedLines.push({
        itemId: item.id,
        unitId: item.baseUnitId,
        quantity: roundedQty,
        variantLabel: row.variantLabel.trim() || undefined,
        notes: row.notes.trim() || undefined,
      });
    }

    if (fromWarehouseId) {
      for (const [itmId, reqTotal] of qtyPerItem.entries()) {
        const avail = getAvailableQty(fromWarehouseId, itmId);
        if (reqTotal > avail) {
          const item = itemById.get(itmId);
          warnings.push(
            `الكمية المطلوب تحويلها من "${item?.nameAr || itmId}" (${formatQty(reqTotal)}) تتجاوز المتاح في المستودع المصدر (${formatQty(avail)}).`,
          );
        }
      }
    }

    return {
      totalQuantity: Number(totalQuantity.toFixed(4)),
      errors,
      warnings,
      parsedLines,
      isValid:
        errors.length === 0 &&
        Boolean(fromWarehouseId) &&
        Boolean(toWarehouseId) &&
        fromWarehouseId !== toWarehouseId &&
        parsedLines.length >= 1 &&
        parsedLines.length === lines.length,
    };
  }, [fromWarehouseId, getAvailableQty, itemById, lines, toWarehouseId]);

  const handleSaveDraft = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!fromWarehouseId || !toWarehouseId || fromWarehouseId === toWarehouseId) {
      pushToast({type: 'warning', title: 'حدد مستودعاً مصدراً ووجهةً مختلفين.'});
      return;
    }
    if (!draftAnalysis.isValid) {
      pushToast({
        type: 'warning',
        title: 'تحقق من بيانات التحويل',
        description: draftAnalysis.errors[0] || 'أكمل جميع الأسطر بصورة صحيحة.',
      });
      return;
    }

    setSavingDraft(true);
    try {
      const payload = {
        transferDate,
        fromWarehouseId,
        toWarehouseId,
        notes,
        lines: draftAnalysis.parsedLines,
      };
      if (editingTransfer) {
        await inventoryService.updateDraftStockTransfer(isDemoMode, editingTransfer.id, payload);
        pushToast({type: 'success', title: 'تم تحديث مسودة أمر التحويل'});
      } else {
        await inventoryService.createDraftStockTransfer(
          isDemoMode,
          payload,
          user.id,
          user.fullName,
        );
        pushToast({type: 'success', title: 'تم إنشاء مسودة أمر التحويل بين المستودعات'});
      }
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ أمر التحويل',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSubmit = async () => {
    if (!detailTransfer) return;
    setActionBusy(true);
    try {
      await inventoryService.submitStockTransfer(isDemoMode, detailTransfer.id);
      pushToast({type: 'success', title: 'تم إرسال أمر التحويل للاعتماد'});
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر إرسال أمر التحويل للاعتماد',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprove = async () => {
    if (!detailTransfer || !user) return;
    setActionBusy(true);
    try {
      await inventoryService.approveStockTransfer(
        isDemoMode,
        detailTransfer.id,
        user.id,
        user.fullName,
      );
      pushToast({type: 'success', title: 'تم اعتماد أمر التحويل (جاهز للترحيل)'});
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر اعتماد أمر التحويل',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailTransfer || !user) return;
    if (rejectReason.trim().length < 3) {
      pushToast({type: 'warning', title: 'يرجى توضيح سبب الرفض (3 أحرف على الأقل).'});
      return;
    }
    setActionBusy(true);
    try {
      await inventoryService.rejectStockTransfer(isDemoMode, detailTransfer.id, user.id, rejectReason);
      pushToast({type: 'info', title: 'تم رفض أمر التحويل وإعادته للمراجعة'});
      setRejectOpen(false);
      setRejectReason('');
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر رفض أمر التحويل',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handlePost = async () => {
    if (!detailTransfer || !user) return;
    setActionBusy(true);
    try {
      await inventoryService.postStockTransfer(
        isDemoMode,
        detailTransfer.id,
        user.id,
        user.fullName,
      );
      pushToast({
        type: 'success',
        title: `تم ترحيل أمر التحويل ${detailTransfer.transferNumber}`,
        description: 'تم خصم الكميات من المستودع المصدر وإضافتها للمستودع الوجهة في حركة ذرية واحدة.',
      });
      setPostConfirmOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر ترحيل أمر التحويل',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const filteredTransfers = useMemo(() => {
    return transfers.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (fromWarehouseFilter !== 'all' && t.fromWarehouseId !== fromWarehouseFilter) return false;
      if (toWarehouseFilter !== 'all' && t.toWarehouseId !== toWarehouseFilter) return false;
      if (fromDateFilter && t.transferDate < fromDateFilter) return false;
      if (toDateFilter && t.transferDate > toDateFilter) return false;
      return true;
    });
  }, [fromDateFilter, fromWarehouseFilter, statusFilter, toDateFilter, toWarehouseFilter, transfers]);

  const columns: DataTableColumn<StockTransfer>[] = [
    {
      key: 'transferNumber',
      header: 'رقم التحويل',
      sortable: true,
      sortValue: (r) => r.transferNumber,
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
          {r.transferNumber}
        </span>
      ),
    },
    {
      key: 'transferDate',
      header: 'تاريخ التحويل',
      sortable: true,
      sortValue: (r) => r.transferDate,
      render: (r) => <span className="font-mono text-xs">{r.transferDate}</span>,
    },
    {
      key: 'fromWarehouse',
      header: 'من مستودع',
      render: (r) => (
        <div>
          <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
            {r.fromWarehouseNameAr}
          </p>
          <p className="font-mono text-[11px] text-slate-500">{r.fromWarehouseCode}</p>
        </div>
      ),
    },
    {
      key: 'toWarehouse',
      header: 'إلى مستودع',
      render: (r) => (
        <div>
          <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
            {r.toWarehouseNameAr}
          </p>
          <p className="font-mono text-[11px] text-slate-500">{r.toWarehouseCode}</p>
        </div>
      ),
    },
    {
      key: 'totalQuantity',
      header: 'إجمالي الكمية',
      align: 'end',
      render: (r) => (
        <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
          {formatQty(r.totalQuantity)}
        </span>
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
      render: (r) => {
        const canEditRow =
          canCreate &&
          (r.status === 'draft' || r.status === 'rejected') &&
          (r.createdBy === user?.id || user?.roleCode === 'admin');
        return (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => openDetailModal(r)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>عرض</span>
            </button>
            {canEditRow ? (
              <button
                type="button"
                onClick={() => openEditModal(r)}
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

  // Separation of duties checks on detailTransfer
  const isCreator = Boolean(detailTransfer && user && detailTransfer.createdBy === user.id);
  const canEditDetail = Boolean(
    detailTransfer &&
      canCreate &&
      (detailTransfer.status === 'draft' || detailTransfer.status === 'rejected') &&
      (isCreator || user?.roleCode === 'admin'),
  );
  const canSubmitDetail = Boolean(
    detailTransfer &&
      canSubmit &&
      (detailTransfer.status === 'draft' || detailTransfer.status === 'rejected') &&
      (isCreator || user?.roleCode === 'admin'),
  );
  const canApproveDetail = Boolean(
    detailTransfer && canApprove && detailTransfer.status === 'pending_approval' && !isCreator,
  );
  const canRejectDetail = Boolean(
    detailTransfer &&
      canApprove &&
      (detailTransfer.status === 'pending_approval' || detailTransfer.status === 'approved'),
  );
  const canPostDetail = Boolean(detailTransfer && canPost && detailTransfer.status === 'approved');

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            التحويل بين المستودعات
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            نقل المواد بين المستودع الرئيسي والمستودعات الفرعية عبر حركة مزدوجة ذرية (صادر من المصدر + وارد للوجهة) دون فقدان أي كمية.
          </p>
        </div>

        {canCreate ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Plus className="h-4 w-4" />
            <span>أمر تحويل جديد</span>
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

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
            من مستودع
          </label>
          <select
            value={fromWarehouseFilter}
            onChange={(e) => setFromWarehouseFilter(e.target.value)}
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
            إلى مستودع
          </label>
          <select
            value={toWarehouseFilter}
            onChange={(e) => setToWarehouseFilter(e.target.value)}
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
            {fromWarehouseFilter !== 'all' ||
            toWarehouseFilter !== 'all' ||
            fromDateFilter ||
            toDateFilter ? (
              <button
                type="button"
                onClick={() => {
                  setFromWarehouseFilter('all');
                  setToWarehouseFilter('all');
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
        rows={filteredTransfers}
        columns={columns}
        rowKey={(r) => r.id}
        isLoading={loading}
        searchPlaceholder="ابحث برقم التحويل أو المستودع المصدر أو الوجهة..."
        searchFilter={(r, q) =>
          r.transferNumber.toLowerCase().includes(q) ||
          r.fromWarehouseNameAr.toLowerCase().includes(q) ||
          r.toWarehouseNameAr.toLowerCase().includes(q) ||
          r.createdByName.toLowerCase().includes(q)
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
        emptyTitle="لا توجد أوامر تحويل بين المستودعات"
        emptyDescription="أنشئ مسودة أمر تحويل لنقل المواد بين المستودعات المعتمدة داخل المعسكر."
      />

      {/* Create / Edit Draft Modal */}
      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        maxWidthClass="max-w-5xl"
        title={
          editingTransfer
            ? `تعديل أمر التحويل ${editingTransfer.transferNumber}`
            : 'إنشاء مسودة أمر تحويل بين المستودعات'
        }
        description="يجب اختيار مستودع مصدر ومستودع وجهة مختلفين، وتُعرض الأرصدة المتوفرة في المستودع المصدر مباشرة."
      >
        <form onSubmit={handleSaveDraft} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاريخ التحويل
              </label>
              <input
                type="date"
                dir="ltr"
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                من مستودع (المصدر)
              </label>
              <select
                value={fromWarehouseId}
                onChange={(e) => {
                  const nextFrom = e.target.value;
                  setFromWarehouseId(nextFrom);
                  if (nextFrom === toWarehouseId) {
                    const alt = activeWarehouses.find((w) => w.id !== nextFrom);
                    setToWarehouseId(alt?.id || '');
                  }
                }}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">اختر المستودع المصدر...</option>
                {activeWarehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.nameAr}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                إلى مستودع (الوجهة)
              </label>
              <select
                value={toWarehouseId}
                onChange={(e) => setToWarehouseId(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">اختر المستودع الوجهة...</option>
                {activeWarehouses
                  .filter((w) => w.id !== fromWarehouseId)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.nameAr}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              ملاحظات التحويل (اختياري)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مثال: تزويد المستودع الفرعي باحتياج الأسبوع..."
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                الأصناف المنقولة
              </h3>
              <button
                type="button"
                onClick={() => setLines((prev) => [...prev, makeEmptyLine(prev.length + 1)])}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة صنف</span>
              </button>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-2.5 py-2.5">#</th>
                    <th className="min-w-[210px] px-2.5 py-2.5">الصنف</th>
                    <th className="w-28 px-2.5 py-2.5">المتاح بالمصدر</th>
                    <th className="min-w-[130px] px-2.5 py-2.5">المقاس / النوع</th>
                    <th className="w-32 px-2.5 py-2.5">الكمية المحولة</th>
                    <th className="min-w-[140px] px-2.5 py-2.5">ملاحظات</th>
                    <th className="w-10 px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lines.map((row, idx) => {
                    const selectedItem = itemById.get(row.itemId);
                    const avail = getAvailableQty(fromWarehouseId, row.itemId);
                    const qtyNum = Number(row.quantityInput);
                    const exceedsAvail = Boolean(
                      selectedItem && !Number.isNaN(qtyNum) && qtyNum > avail,
                    );
                    const needsVariant = Boolean(selectedItem?.hasSize || selectedItem?.hasVariant);

                    return (
                      <tr key={row.localId}>
                        <td className="px-2.5 py-2 font-mono text-slate-400">{idx + 1}</td>
                        <td className="px-2 py-2">
                          <select
                            value={row.itemId}
                            onChange={(e) => updateLine(row.localId, {itemId: e.target.value})}
                            required
                            className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            <option value="">اختر صنفاً...</option>
                            {activeItems.map((it) => (
                              <option key={it.id} value={it.id}>
                                {it.code} — {it.nameAr}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2.5 py-2">
                          {selectedItem ? (
                            <div className="font-mono tabular-nums">
                              <span
                                className={`font-semibold ${
                                  avail <= 0
                                    ? 'text-red-700 dark:text-red-400'
                                    : exceedsAvail
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {formatQty(avail)}
                              </span>{' '}
                              <span className="text-[11px] text-slate-500">
                                {selectedItem.baseUnitNameAr}
                              </span>
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="text"
                            value={row.variantLabel}
                            onChange={(e) => updateLine(row.localId, {variantLabel: e.target.value})}
                            placeholder={needsVariant ? 'مثال: مقاس 42' : 'اختياري'}
                            className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            dir="ltr"
                            min={selectedItem?.allowFractional ? '0.0001' : '1'}
                            step={selectedItem?.allowFractional ? '0.0001' : '1'}
                            value={row.quantityInput}
                            onChange={(e) => updateLine(row.localId, {quantityInput: e.target.value})}
                            required
                            placeholder="0"
                            className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="text"
                            value={row.notes}
                            onChange={(e) => updateLine(row.localId, {notes: e.target.value})}
                            placeholder="ملاحظة..."
                            className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </td>
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            disabled={lines.length <= 1}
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
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {draftAnalysis.warnings.length > 0 ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-1">
                {draftAnalysis.warnings.map((w, idx) => (
                  <p key={idx}>{w}</p>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
            <div>
              <span className="text-slate-500 dark:text-slate-400">إجمالي الكميات المحولة: </span>
              <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {formatQty(draftAnalysis.totalQuantity)}
              </span>
            </div>

            {draftAnalysis.errors.length > 0 ? (
              <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                {draftAnalysis.errors[0]}
              </span>
            ) : (
              <StatusLabel tone="success" label="بيانات التحويل جاهزة للحفظ" />
            )}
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
              disabled={savingDraft || !draftAnalysis.isValid}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-teal-600"
            >
              {savingDraft ? 'جارٍ الحفظ...' : editingTransfer ? 'تحديث المسودة' : 'حفظ كمسودة'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Detail & Workflow Modal */}
      <Modal
        isOpen={Boolean(detailTransfer)}
        onClose={() => setDetailTransfer(null)}
        maxWidthClass="max-w-4xl"
        title={detailTransfer ? `أمر التحويل ${detailTransfer.transferNumber}` : ''}
        description={
          detailTransfer
            ? `من: ${detailTransfer.fromWarehouseNameAr} ← إلى: ${detailTransfer.toWarehouseNameAr}`
            : ''
        }
      >
        {detailTransfer ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <p className="text-slate-500 dark:text-slate-400">المستودع المصدر</p>
                <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                  {detailTransfer.fromWarehouseNameAr}{' '}
                  <span className="font-mono text-[11px] text-slate-500">
                    ({detailTransfer.fromWarehouseCode})
                  </span>
                </p>
              </div>
              <ArrowLeft className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
              <div>
                <p className="text-slate-500 dark:text-slate-400">المستودع الوجهة</p>
                <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                  {detailTransfer.toWarehouseNameAr}{' '}
                  <span className="font-mono text-[11px] text-slate-500">
                    ({detailTransfer.toWarehouseCode})
                  </span>
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">الحالة</p>
                <div className="mt-0.5">
                  <StatusLabel
                    tone={STATUS_META[detailTransfer.status].tone}
                    label={STATUS_META[detailTransfer.status].label}
                  />
                </div>
              </div>
            </div>

            <div className="grid gap-3 rounded-lg border border-slate-200 bg-white p-3.5 text-xs sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <p className="text-slate-500 dark:text-slate-400">تاريخ التحويل</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {detailTransfer.transferDate}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">منشئ الأمر</p>
                <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                  {detailTransfer.createdByName || '—'}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">المعتمد</p>
                <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                  {detailTransfer.approvedByName || '—'}
                </p>
              </div>
            </div>

            {detailTransfer.notes ? (
              <div className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                <span className="font-semibold">ملاحظات: </span>
                <span>{detailTransfer.notes}</span>
              </div>
            ) : null}

            {detailTransfer.status === 'rejected' && detailTransfer.rejectionReason ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
                <span className="font-bold">سبب الرفض: </span>
                <span>{detailTransfer.rejectionReason}</span>
              </div>
            ) : null}

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2.5">#</th>
                    <th className="px-3 py-2.5">الصنف</th>
                    <th className="px-3 py-2.5">المقاس / النوع</th>
                    <th className="px-3 py-2.5 text-left">المتاح بالمصدر حالياً</th>
                    <th className="px-3 py-2.5 text-left">الكمية المحولة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailTransfer.lines.map((line) => {
                    const liveAvail = getAvailableQty(detailTransfer.fromWarehouseId, line.itemId);
                    return (
                      <tr key={line.id}>
                        <td className="px-3 py-2.5 font-mono text-slate-400">{line.lineNo}</td>
                        <td className="px-3 py-2.5">
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {line.itemCode}
                          </span>{' '}
                          <span className="text-slate-700 dark:text-slate-300">— {line.itemNameAr}</span>
                          {line.notes ? (
                            <p className="mt-0.5 text-[11px] text-slate-500">{line.notes}</p>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">
                          {line.variantLabel || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-left font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {formatQty(liveAvail)} {line.unitNameAr}
                        </td>
                        <td className="px-3 py-2.5 text-left font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatQty(line.quantity)} {line.unitNameAr}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50 font-bold dark:border-slate-800 dark:bg-slate-950">
                    <td colSpan={4} className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                      إجمالي الكمية المنقولة
                    </td>
                    <td className="px-3 py-2.5 text-left font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatQty(detailTransfer.totalQuantity)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {detailTransfer.status === 'pending_approval' && isCreator ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  فصل المهام: لا يُسمح لمنشئ أمر التحويل باعتماده بنفسه؛ يجب أن يعتمده مستخدم مخول آخر.
                </span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {detailTransfer.status === 'posted'
                  ? 'تم تنفيذ التحويل ذرياً وتسجيل حركتي الصادر والوارد في دفتر الحركات المخزنية.'
                  : 'يخضع اعتماد وترحيل التحويل لفصل المهام والتحقق من الرصيد المصدر.'}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canEditDetail ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => {
                      const target = detailTransfer;
                      setDetailTransfer(null);
                      openEditModal(target);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>تعديل</span>
                  </button>
                ) : null}

                {canSubmitDetail ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleSubmit()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>إرسال للاعتماد</span>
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
                    <span>اعتماد التحويل</span>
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
                    <span>ترحيل التحويل</span>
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
                  سبب رفض أمر التحويل
                </label>
                <input
                  type="text"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  required
                  placeholder="أدخل سبب الرفض ليتمكن منشئ الأمر من التعديل..."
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
                  تأكيد الترحيل الذري للتحويل بين المستودعات
                </p>
                <p className="text-xs leading-relaxed text-teal-900 dark:text-teal-300">
                  سيتم خصم الكميات من ({detailTransfer.fromWarehouseNameAr}) بحركة تحويل صادر وإضافتها فوراً إلى ({detailTransfer.toWarehouseNameAr}) بحركة تحويل وارد في معاملة واحدة غير قابلة للتجزئة.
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
                    {actionBusy ? 'جارٍ الترحيل...' : 'تأكيد تنفيذ التحويل'}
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
