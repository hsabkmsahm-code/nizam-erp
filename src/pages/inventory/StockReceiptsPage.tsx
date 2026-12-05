import {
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
import {inventoryService, type StockReceiptLineInput} from '@/src/services/inventoryService';
import type {
  InventoryItem,
  StockReceipt,
  StockReceiptStatus,
  Warehouse,
} from '@/src/types/erp';

interface DraftReceiptLineRow {
  localId: string;
  itemId: string;
  quantityInput: string;
  unitCostInput: string;
  variantLabel: string;
  notes: string;
}

const STATUS_META: Record<
  StockReceiptStatus,
  {label: string; tone: 'neutral' | 'warning' | 'success' | 'error'}
> = {
  draft: {label: 'مسودة', tone: 'neutral'},
  pending_approval: {label: 'بانتظار الاعتماد', tone: 'warning'},
  approved: {label: 'معتمد (بانتظار الترحيل)', tone: 'warning'},
  posted: {label: 'مرحّل للمخزون', tone: 'success'},
  rejected: {label: 'مرفوض', tone: 'error'},
};

function makeEmptyLine(idx: number): DraftReceiptLineRow {
  return {
    localId: `rcv-line-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    itemId: '',
    quantityInput: '',
    unitCostInput: '',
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

function formatCost(val: number | null): string {
  if (val === null) return 'غير مسعّر';
  return `${val.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 4})} ر.س`;
}

export function StockReceiptsPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [receipts, setReceipts] = useState<StockReceipt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // List Filters
  const [statusFilter, setStatusFilter] = useState('all');
  const [warehouseFilter, setWarehouseFilter] = useState('all');
  const [fromDateFilter, setFromDateFilter] = useState('');
  const [toDateFilter, setToDateFilter] = useState('');

  // Create / Edit Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingReceipt, setEditingReceipt] = useState<StockReceipt | null>(null);
  const [receiptDate, setReceiptDate] = useState(todayIso());
  const [warehouseId, setWarehouseId] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [sourceReference, setSourceReference] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftReceiptLineRow[]>([makeEmptyLine(1)]);
  const [savingDraft, setSavingDraft] = useState(false);

  // Detail & Workflow Modal
  const [detailReceipt, setDetailReceipt] = useState<StockReceipt | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [postConfirmOpen, setPostConfirmOpen] = useState(false);

  const canCreate = hasPermission('inventory.receipts.create');
  const canSubmit = hasPermission('inventory.receipts.submit');
  const canApprove = hasPermission('inventory.receipts.approve');
  const canPost = hasPermission('inventory.receipts.post');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [whList, itemList, rcvList] = await Promise.all([
        inventoryService.fetchWarehouses(isDemoMode),
        inventoryService.fetchItems(isDemoMode),
        inventoryService.fetchStockReceipts(isDemoMode),
      ]);
      setWarehouses(whList);
      setItems(itemList);
      setReceipts(rcvList);
      setDetailReceipt((prev) => (prev ? rcvList.find((r) => r.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل سندات الاستلام المخزني.');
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

  const openCreateModal = () => {
    if (activeWarehouses.length === 0) {
      pushToast({
        type: 'warning',
        title: 'لا توجد مستودعات نشطة',
        description: 'أضف مستودعاً نشطاً أولاً من شاشة المستودعات ودليل الأصناف.',
      });
      return;
    }
    if (activeItems.length === 0) {
      pushToast({
        type: 'warning',
        title: 'دليل الأصناف فارغ',
        description: 'أضف صنفاً واحداً نشطاً على الأقل قبل إنشاء سند استلام.',
      });
      return;
    }

    setEditingReceipt(null);
    setReceiptDate(todayIso());
    setWarehouseId(activeWarehouses[0].id);
    setSourceName('');
    setSourceReference('');
    setNotes('');
    setLines([makeEmptyLine(1)]);
    setEditorOpen(true);
  };

  const openEditModal = (rcv: StockReceipt) => {
    setEditingReceipt(rcv);
    setReceiptDate(rcv.receiptDate);
    setWarehouseId(rcv.warehouseId);
    setSourceName(rcv.sourceName);
    setSourceReference(rcv.sourceReference || '');
    setNotes(rcv.notes || '');
    setLines(
      rcv.lines.map((l, idx) => ({
        localId: l.id || `edit-rcv-${idx}`,
        itemId: l.itemId,
        quantityInput: String(l.quantity),
        unitCostInput: l.unitCost !== null ? String(l.unitCost) : '',
        variantLabel: l.variantLabel || '',
        notes: l.notes || '',
      })),
    );
    setEditorOpen(true);
  };

  const openDetailModal = (rcv: StockReceipt) => {
    setDetailReceipt(rcv);
    setRejectOpen(false);
    setRejectReason('');
    setPostConfirmOpen(false);
  };

  const updateLine = (localId: string, patch: Partial<DraftReceiptLineRow>) => {
    setLines((prev) => prev.map((row) => (row.localId === localId ? {...row, ...patch} : row)));
  };

  const draftAnalysis = useMemo(() => {
    let totalQuantity = 0;
    let totalCost = 0;
    let hasPricedLine = false;
    const errors: string[] = [];
    const parsedLines: StockReceiptLineInput[] = [];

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

      const rawCost = row.unitCostInput.trim();
      let unitCost: number | null = null;
      if (rawCost !== '') {
        const parsedCost = Number(rawCost);
        if (Number.isNaN(parsedCost) || parsedCost < 0) {
          errors.push(`السطر ${lineNo} (${item.nameAr}): سعر الوحدة يجب أن يكون صفراً أو موجباً أو يُترك فارغاً.`);
          continue;
        }
        unitCost = Number(parsedCost.toFixed(4));
        hasPricedLine = true;
        totalCost += Number((qty * unitCost).toFixed(4));
      }

      totalQuantity += qty;
      parsedLines.push({
        itemId: item.id,
        unitId: item.baseUnitId,
        quantity: Number(qty.toFixed(4)),
        unitCost,
        variantLabel: row.variantLabel.trim() || undefined,
        notes: row.notes.trim() || undefined,
      });
    }

    return {
      totalQuantity: Number(totalQuantity.toFixed(4)),
      totalCost: hasPricedLine ? Number(totalCost.toFixed(4)) : null,
      errors,
      parsedLines,
      isValid: errors.length === 0 && parsedLines.length >= 1 && parsedLines.length === lines.length,
    };
  }, [itemById, lines]);

  const handleSaveDraft = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!warehouseId) {
      pushToast({type: 'warning', title: 'يرجى تحديد المستودع المستلم.'});
      return;
    }
    if (!sourceName.trim()) {
      pushToast({type: 'warning', title: 'يرجى إدخال اسم مصدر التوريد أو المورد.'});
      return;
    }
    if (!draftAnalysis.isValid) {
      pushToast({
        type: 'warning',
        title: 'تحقق من أسطر السند',
        description: draftAnalysis.errors[0] || 'أكمل جميع الأسطر بصورة صحيحة.',
      });
      return;
    }

    setSavingDraft(true);
    try {
      const payload = {
        receiptDate,
        warehouseId,
        sourceName,
        sourceReference,
        notes,
        lines: draftAnalysis.parsedLines,
      };
      if (editingReceipt) {
        await inventoryService.updateDraftStockReceipt(isDemoMode, editingReceipt.id, payload);
        pushToast({type: 'success', title: 'تم تحديث مسودة سند الاستلام المخزني'});
      } else {
        await inventoryService.createDraftStockReceipt(
          isDemoMode,
          payload,
          user.id,
          user.fullName,
        );
        pushToast({type: 'success', title: 'تم إنشاء مسودة سند الاستلام المخزني'});
      }
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ سند الاستلام',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSubmit = async () => {
    if (!detailReceipt) return;
    setActionBusy(true);
    try {
      await inventoryService.submitStockReceipt(isDemoMode, detailReceipt.id);
      pushToast({type: 'success', title: 'تم إرسال سند الاستلام للاعتماد'});
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر إرسال السند للاعتماد',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprove = async () => {
    if (!detailReceipt || !user) return;
    setActionBusy(true);
    try {
      await inventoryService.approveStockReceipt(isDemoMode, detailReceipt.id, user.id);
      pushToast({type: 'success', title: 'تم اعتماد سند الاستلام (جاهز للترحيل للمخزون)'});
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر اعتماد السند',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailReceipt) return;
    if (rejectReason.trim().length < 3) {
      pushToast({type: 'warning', title: 'يرجى توضيح سبب الرفض (3 أحرف على الأقل).'});
      return;
    }
    setActionBusy(true);
    try {
      await inventoryService.rejectStockReceipt(isDemoMode, detailReceipt.id, rejectReason);
      pushToast({type: 'info', title: 'تم رفض السند وإعادته للمراجعة'});
      setRejectOpen(false);
      setRejectReason('');
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر رفض السند',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handlePost = async () => {
    if (!detailReceipt || !user) return;
    setActionBusy(true);
    try {
      await inventoryService.postStockReceipt(
        isDemoMode,
        detailReceipt.id,
        user.id,
        user.fullName,
      );
      pushToast({
        type: 'success',
        title: `تم ترحيل السند ${detailReceipt.receiptNumber} للمخزون`,
        description: 'تمت إضافة الكميات ذرياً إلى أرصدة المستودع وتوثيقها في دفتر الحركات.',
      });
      setPostConfirmOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر ترحيل السند للمخزون',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const filteredReceipts = useMemo(() => {
    return receipts.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (warehouseFilter !== 'all' && r.warehouseId !== warehouseFilter) return false;
      if (fromDateFilter && r.receiptDate < fromDateFilter) return false;
      if (toDateFilter && r.receiptDate > toDateFilter) return false;
      return true;
    });
  }, [fromDateFilter, receipts, statusFilter, toDateFilter, warehouseFilter]);

  const columns: DataTableColumn<StockReceipt>[] = [
    {
      key: 'receiptNumber',
      header: 'رقم السند',
      sortable: true,
      sortValue: (r) => r.receiptNumber,
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
          {r.receiptNumber}
        </span>
      ),
    },
    {
      key: 'receiptDate',
      header: 'تاريخ الاستلام',
      sortable: true,
      sortValue: (r) => r.receiptDate,
      render: (r) => <span className="font-mono text-xs">{r.receiptDate}</span>,
    },
    {
      key: 'warehouse',
      header: 'المستودع',
      render: (r) => (
        <div>
          <p className="text-xs font-medium text-slate-900 dark:text-slate-100">{r.warehouseNameAr}</p>
          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{r.warehouseCode}</p>
        </div>
      ),
    },
    {
      key: 'sourceName',
      header: 'مصدر التوريد / المورد',
      render: (r) => (
        <div className="max-w-xs">
          <p className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">{r.sourceName}</p>
          {r.sourceReference ? (
            <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              مرجع: {r.sourceReference}
            </p>
          ) : null}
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
      key: 'totalCost',
      header: 'التكلفة (اختياري)',
      align: 'end',
      render: (r) => (
        <span
          className={`font-mono text-xs tabular-nums ${
            r.totalCost === null
              ? 'text-slate-400 dark:text-slate-500'
              : 'font-semibold text-slate-900 dark:text-slate-100'
          }`}
        >
          {formatCost(r.totalCost)}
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

  // Separation of duties checks on detailReceipt
  const isCreator = Boolean(detailReceipt && user && detailReceipt.createdBy === user.id);
  const canEditDetail = Boolean(
    detailReceipt &&
      canCreate &&
      (detailReceipt.status === 'draft' || detailReceipt.status === 'rejected') &&
      (isCreator || user?.roleCode === 'admin'),
  );
  const canSubmitDetail = Boolean(
    detailReceipt &&
      canSubmit &&
      (detailReceipt.status === 'draft' || detailReceipt.status === 'rejected') &&
      (isCreator || user?.roleCode === 'admin'),
  );
  // Strict separation of duties: creator CANNOT self-approve
  const canApproveDetail = Boolean(
    detailReceipt && canApprove && detailReceipt.status === 'pending_approval' && !isCreator,
  );
  const canRejectDetail = Boolean(
    detailReceipt &&
      canApprove &&
      (detailReceipt.status === 'pending_approval' || detailReceipt.status === 'approved'),
  );
  const canPostDetail = Boolean(detailReceipt && canPost && detailReceipt.status === 'approved');

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            سندات الاستلام المخزني (الوارد)
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            وثيقة استلام عينية تزيد أرصدة المستودع عند الترحيل بعد الاعتماد — مستقلة تماماً عن سندات القبض والصرف المالي.
          </p>
        </div>

        {canCreate ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Plus className="h-4 w-4" />
            <span>سند استلام جديد</span>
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
        rows={filteredReceipts}
        columns={columns}
        rowKey={(r) => r.id}
        isLoading={loading}
        searchPlaceholder="ابحث برقم السند أو المورد أو المرجع أو المستودع..."
        searchFilter={(r, q) =>
          r.receiptNumber.toLowerCase().includes(q) ||
          r.sourceName.toLowerCase().includes(q) ||
          (r.sourceReference || '').toLowerCase().includes(q) ||
          r.warehouseNameAr.toLowerCase().includes(q) ||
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
        emptyTitle="لا توجد سندات استلام مخزني"
        emptyDescription="أنشئ مسودة سند استلام جديد لتوثيق استلام المواد إلى المستودع عبر مسار الاعتماد والترحيل."
      />

      {/* Create / Edit Draft Receipt Modal */}
      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        maxWidthClass="max-w-5xl"
        title={
          editingReceipt
            ? `تعديل سند الاستلام ${editingReceipt.receiptNumber}`
            : 'إنشاء مسودة سند استلام مخزني'
        }
        description="سعر الوحدة اختياري: اتركه فارغاً عند الاستلام بدون تسعير ولا تضع صفراً وهمياً."
      >
        <form onSubmit={handleSaveDraft} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاريخ الاستلام
              </label>
              <input
                type="date"
                dir="ltr"
                value={receiptDate}
                onChange={(e) => setReceiptDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                المستودع المستلم
              </label>
              <select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">اختر المستودع...</option>
                {activeWarehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.nameAr}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                مصدر التوريد / المورد
              </label>
              <input
                type="text"
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
                required
                placeholder="مثال: الإمداد المركزي / مورد..."
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                رقم المرجع / مذكرة التسليم (اختياري)
              </label>
              <input
                type="text"
                dir="ltr"
                value={sourceReference}
                onChange={(e) => setSourceReference(e.target.value)}
                placeholder="DN-2026-01"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              ملاحظات عامة (اختياري)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="ملاحظات حول حالة الاستلام أو التخزين..."
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                أصناف سند الاستلام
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
                    <th className="w-24 px-2.5 py-2.5">الوحدة</th>
                    <th className="min-w-[140px] px-2.5 py-2.5">المقاس / النوع</th>
                    <th className="w-28 px-2.5 py-2.5">الكمية</th>
                    <th className="w-32 px-2.5 py-2.5">سعر الوحدة (اختياري)</th>
                    <th className="min-w-[140px] px-2.5 py-2.5">ملاحظات</th>
                    <th className="w-10 px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lines.map((row, idx) => {
                    const selectedItem = itemById.get(row.itemId);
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
                        <td className="px-2.5 py-2 text-slate-600 dark:text-slate-400">
                          {selectedItem ? (
                            <span>
                              {selectedItem.baseUnitNameAr}
                              <span className="block text-[10px] text-slate-400">
                                {selectedItem.allowFractional ? 'يقبل كسور' : 'صحيح فقط'}
                              </span>
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="text"
                            value={row.variantLabel}
                            onChange={(e) => updateLine(row.localId, {variantLabel: e.target.value})}
                            placeholder={needsVariant ? 'مثال: مقاس 42 / صحراوي' : 'اختياري'}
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
                            type="number"
                            dir="ltr"
                            min="0"
                            step="0.0001"
                            value={row.unitCostInput}
                            onChange={(e) => updateLine(row.localId, {unitCostInput: e.target.value})}
                            placeholder="غير مسعّر"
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

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center gap-6">
              <div>
                <span className="text-slate-500 dark:text-slate-400">إجمالي الكميات: </span>
                <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatQty(draftAnalysis.totalQuantity)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">التكلفة الإجمالية: </span>
                <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatCost(draftAnalysis.totalCost)}
                </span>
              </div>
            </div>

            {draftAnalysis.errors.length > 0 ? (
              <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                {draftAnalysis.errors[0]}
              </span>
            ) : (
              <StatusLabel tone="success" label="بيانات السند جاهزة للحفظ" />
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
              {savingDraft ? 'جارٍ الحفظ...' : editingReceipt ? 'تحديث المسودة' : 'حفظ كمسودة'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Details & Workflow Modal */}
      <Modal
        isOpen={Boolean(detailReceipt)}
        onClose={() => setDetailReceipt(null)}
        maxWidthClass="max-w-4xl"
        title={detailReceipt ? `سند الاستلام المخزني ${detailReceipt.receiptNumber}` : ''}
        description={
          detailReceipt
            ? `${detailReceipt.warehouseNameAr} · المصدر: ${detailReceipt.sourceName}`
            : ''
        }
      >
        {detailReceipt ? (
          <div className="space-y-5">
            <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <p className="text-slate-500 dark:text-slate-400">الحالة</p>
                <div className="mt-1">
                  <StatusLabel
                    tone={STATUS_META[detailReceipt.status].tone}
                    label={STATUS_META[detailReceipt.status].label}
                  />
                </div>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">تاريخ الاستلام</p>
                <p className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {detailReceipt.receiptDate}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">مرجع التوريد</p>
                <p className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {detailReceipt.sourceReference || '—'}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">منشئ السند</p>
                <p className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {detailReceipt.createdByName || '—'}
                </p>
              </div>
            </div>

            {detailReceipt.notes ? (
              <div className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                <span className="font-semibold">ملاحظات: </span>
                <span>{detailReceipt.notes}</span>
              </div>
            ) : null}

            {detailReceipt.status === 'rejected' && detailReceipt.rejectionReason ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
                <span className="font-bold">سبب الرفض: </span>
                <span>{detailReceipt.rejectionReason}</span>
              </div>
            ) : null}

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2.5">#</th>
                    <th className="px-3 py-2.5">الصنف</th>
                    <th className="px-3 py-2.5">المقاس / النوع</th>
                    <th className="px-3 py-2.5 text-left">الكمية</th>
                    <th className="px-3 py-2.5 text-left">سعر الوحدة</th>
                    <th className="px-3 py-2.5 text-left">الإجمالي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailReceipt.lines.map((line) => (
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
                      <td className="px-3 py-2.5 text-left font-mono font-semibold tabular-nums">
                        {formatQty(line.quantity)} {line.unitNameAr}
                      </td>
                      <td className="px-3 py-2.5 text-left font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {formatCost(line.unitCost)}
                      </td>
                      <td className="px-3 py-2.5 text-left font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatCost(line.lineTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50 font-bold dark:border-slate-800 dark:bg-slate-950">
                    <td colSpan={3} className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                      الإجمالي
                    </td>
                    <td className="px-3 py-2.5 text-left font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatQty(detailReceipt.totalQuantity)}
                    </td>
                    <td className="px-3 py-2.5" />
                    <td className="px-3 py-2.5 text-left font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatCost(detailReceipt.totalCost)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {detailReceipt.status === 'pending_approval' && isCreator ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  فصل المهام: لا يُسمح لمنشئ سند الاستلام باعتماد سنده بنفسه؛ يجب أن يعتمده مستخدم مخول آخر.
                </span>
              </div>
            ) : null}

            {/* Workflow Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {detailReceipt.status === 'posted'
                  ? 'السند مرحّل للمخزون وموثق في دفتر الحركات ولا يمكن تعديله أو حذفه.'
                  : 'يخضع اعتماد وترحيل سند الاستلام لفصل المهام وصلاحيات الدور الوظيفي.'}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canEditDetail ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => {
                      const target = detailReceipt;
                      setDetailReceipt(null);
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
                    <span>اعتماد السند</span>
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
                    <span>ترحيل للمخزون</span>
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
                  سبب رفض سند الاستلام
                </label>
                <input
                  type="text"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  required
                  placeholder="أدخل سبب الرفض ليتمكن أمين المستودع من التعديل..."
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
                  تأكيد الترحيل النهائي إلى المخزون
                </p>
                <p className="text-xs leading-relaxed text-teal-900 dark:text-teal-300">
                  سيتم إضافة الكميات الواردة ذرياً إلى أرصدة المستودع ({detailReceipt.warehouseNameAr}) وتسجيلها في دفتر الحركات المخزنية غير القابل للتعديل. لا يمكن التراجع أو تعديل السند بعد الترحيل.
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
                    {actionBusy ? 'جارٍ الترحيل...' : 'تأكيد الترحيل للمخزون'}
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
