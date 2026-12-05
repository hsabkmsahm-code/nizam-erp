import {
  AlertTriangle,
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
import {DEPARTMENTS_CATALOG} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {
  inventoryService,
  type ApproveIssueLineInput,
  type StockIssueLineInput,
} from '@/src/services/inventoryService';
import type {
  DepartmentCode,
  InventoryItem,
  StockIssue,
  StockIssueStatus,
  Warehouse,
  WarehouseStockRow,
} from '@/src/types/erp';

interface DraftIssueLineRow {
  localId: string;
  itemId: string;
  requestedQuantityInput: string;
  variantLabel: string;
  notes: string;
}

const STATUS_META: Record<
  StockIssueStatus,
  {label: string; tone: 'neutral' | 'warning' | 'success' | 'error'}
> = {
  draft: {label: 'مسودة', tone: 'neutral'},
  pending_approval: {label: 'بانتظار الاعتماد', tone: 'warning'},
  approved: {label: 'معتمد (بانتظار الترحيل)', tone: 'warning'},
  posted: {label: 'مرحّل ومصروف', tone: 'success'},
  rejected: {label: 'مرفوض', tone: 'error'},
};

const DEPARTMENT_OPTIONS = Object.values(DEPARTMENTS_CATALOG);

function makeEmptyLine(idx: number): DraftIssueLineRow {
  return {
    localId: `iss-line-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    itemId: '',
    requestedQuantityInput: '',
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

export function StockIssuesPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [warehouseStock, setWarehouseStock] = useState<WarehouseStockRow[]>([]);
  const [issues, setIssues] = useState<StockIssue[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // List Filters
  const [statusFilter, setStatusFilter] = useState('all');
  const [warehouseFilter, setWarehouseFilter] = useState('all');
  const [fromDateFilter, setFromDateFilter] = useState('');
  const [toDateFilter, setToDateFilter] = useState('');

  // Create / Edit Draft Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingIssue, setEditingIssue] = useState<StockIssue | null>(null);
  const [issueDate, setIssueDate] = useState(todayIso());
  const [warehouseId, setWarehouseId] = useState('');
  const [departmentCode, setDepartmentCode] = useState<DepartmentCode | ''>('');
  const [beneficiaryName, setBeneficiaryName] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [issueReason, setIssueReason] = useState('');
  const [referenceRequestNo, setReferenceRequestNo] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftIssueLineRow[]>([makeEmptyLine(1)]);
  const [savingDraft, setSavingDraft] = useState(false);

  // Detail & Workflow Modal
  const [detailIssue, setDetailIssue] = useState<StockIssue | null>(null);
  const [approvedQtyInputs, setApprovedQtyInputs] = useState<Record<string, string>>({});
  const [actionBusy, setActionBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [postConfirmOpen, setPostConfirmOpen] = useState(false);

  const canCreate = hasPermission('inventory.issues.create');
  const canSubmit = hasPermission('inventory.issues.submit');
  const canApprove = hasPermission('inventory.issues.approve');
  const canPost = hasPermission('inventory.issues.post');

  const initApprovalInputs = useCallback((issue: StockIssue | null) => {
    if (!issue) {
      setApprovedQtyInputs({});
      return;
    }
    const next: Record<string, string> = {};
    for (const line of issue.lines) {
      const val = line.approvedQuantity ?? line.requestedQuantity;
      next[line.id] = String(val);
    }
    setApprovedQtyInputs(next);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [whList, itemList, stockList, issList] = await Promise.all([
        inventoryService.fetchWarehouses(isDemoMode),
        inventoryService.fetchItems(isDemoMode),
        inventoryService.fetchWarehouseStock(isDemoMode),
        inventoryService.fetchStockIssues(isDemoMode),
      ]);
      setWarehouses(whList);
      setItems(itemList);
      setWarehouseStock(stockList);
      setIssues(issList);
      setDetailIssue((prev) => {
        if (!prev) return null;
        const fresh = issList.find((i) => i.id === prev.id) ?? null;
        if (fresh) initApprovalInputs(fresh);
        return fresh;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل سندات الصرف المخزني.');
    } finally {
      setLoading(false);
    }
  }, [initApprovalInputs, isDemoMode]);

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
        description: 'أضف صنفاً نشطاً واحداً على الأقل قبل إنشاء سند صرف.',
      });
      return;
    }

    setEditingIssue(null);
    setIssueDate(todayIso());
    setWarehouseId(activeWarehouses[0].id);
    setDepartmentCode('');
    setBeneficiaryName('');
    setRecipientName('');
    setIssueReason('');
    setReferenceRequestNo('');
    setNotes('');
    setLines([makeEmptyLine(1)]);
    setEditorOpen(true);
  };

  const openEditModal = (iss: StockIssue) => {
    setEditingIssue(iss);
    setIssueDate(iss.issueDate);
    setWarehouseId(iss.warehouseId);
    setDepartmentCode(iss.departmentCode || '');
    setBeneficiaryName(iss.beneficiaryName);
    setRecipientName(iss.recipientName);
    setIssueReason(iss.issueReason);
    setReferenceRequestNo(iss.referenceRequestNo || '');
    setNotes(iss.notes || '');
    setLines(
      iss.lines.map((l, idx) => ({
        localId: l.id || `edit-iss-${idx}`,
        itemId: l.itemId,
        requestedQuantityInput: String(l.requestedQuantity),
        variantLabel: l.variantLabel || '',
        notes: l.notes || '',
      })),
    );
    setEditorOpen(true);
  };

  const openDetailModal = (iss: StockIssue) => {
    setDetailIssue(iss);
    initApprovalInputs(iss);
    setRejectOpen(false);
    setRejectReason('');
    setPostConfirmOpen(false);
  };

  const updateLine = (localId: string, patch: Partial<DraftIssueLineRow>) => {
    setLines((prev) => prev.map((row) => (row.localId === localId ? {...row, ...patch} : row)));
  };

  const draftAnalysis = useMemo(() => {
    let totalRequested = 0;
    const errors: string[] = [];
    const warnings: string[] = [];
    const parsedLines: StockIssueLineInput[] = [];
    const requestedPerItem = new Map<string, number>();

    for (let idx = 0; idx < lines.length; idx++) {
      const row = lines[idx];
      const lineNo = idx + 1;
      const item = itemById.get(row.itemId);
      if (!item) {
        errors.push(`السطر ${lineNo}: اختر الصنف.`);
        continue;
      }

      const qty = Number(row.requestedQuantityInput);
      if (!row.requestedQuantityInput.trim() || Number.isNaN(qty) || qty <= 0) {
        errors.push(`السطر ${lineNo} (${item.nameAr}): أدخل كمية مطلوبة أكبر من صفر.`);
        continue;
      }

      if (!item.allowFractional && !Number.isInteger(qty)) {
        errors.push(`السطر ${lineNo} (${item.nameAr}): وحدة "${item.baseUnitNameAr}" لا تقبل الكسور العشرية.`);
        continue;
      }

      const roundedQty = Number(qty.toFixed(4));
      totalRequested += roundedQty;
      requestedPerItem.set(item.id, Number(((requestedPerItem.get(item.id) ?? 0) + roundedQty).toFixed(4)));

      parsedLines.push({
        itemId: item.id,
        unitId: item.baseUnitId,
        requestedQuantity: roundedQty,
        variantLabel: row.variantLabel.trim() || undefined,
        notes: row.notes.trim() || undefined,
      });
    }

    if (warehouseId) {
      for (const [itmId, reqTotal] of requestedPerItem.entries()) {
        const avail = getAvailableQty(warehouseId, itmId);
        if (reqTotal > avail) {
          const item = itemById.get(itmId);
          warnings.push(
            `الكمية المطلوبة من "${item?.nameAr || itmId}" (${formatQty(reqTotal)}) تتجاوز الرصيد المتاح حالياً (${formatQty(avail)}) — سيتعذر الترحيل ما لم يتوفر الرصيد.`,
          );
        }
      }
    }

    return {
      totalRequested: Number(totalRequested.toFixed(4)),
      errors,
      warnings,
      parsedLines,
      isValid: errors.length === 0 && parsedLines.length >= 1 && parsedLines.length === lines.length,
    };
  }, [getAvailableQty, itemById, lines, warehouseId]);

  const approvalAnalysis = useMemo(() => {
    if (!detailIssue) {
      return {isValid: false, error: '', totalApproved: 0, payload: [] as ApproveIssueLineInput[]};
    }
    let totalApproved = 0;
    const payload: ApproveIssueLineInput[] = [];

    for (const line of detailIssue.lines) {
      const raw = (approvedQtyInputs[line.id] ?? String(line.requestedQuantity)).trim();
      const qty = Number(raw);
      if (raw === '' || Number.isNaN(qty) || qty < 0) {
        return {
          isValid: false,
          error: `السطر ${line.lineNo} (${line.itemNameAr}): أدخل كمية معتمدة صحيحة (صفر فأكثر).`,
          totalApproved: 0,
          payload: [],
        };
      }
      if (qty > line.requestedQuantity) {
        return {
          isValid: false,
          error: `السطر ${line.lineNo} (${line.itemNameAr}): الكمية المعتمدة (${formatQty(qty)}) لا يمكن أن تتجاوز المطلوبة (${formatQty(line.requestedQuantity)}).`,
          totalApproved: 0,
          payload: [],
        };
      }
      if (!line.allowFractional && !Number.isInteger(qty)) {
        return {
          isValid: false,
          error: `السطر ${line.lineNo} (${line.itemNameAr}): وحدة "${line.unitNameAr}" لا تقبل الكسور العشرية.`,
          totalApproved: 0,
          payload: [],
        };
      }
      const rounded = Number(qty.toFixed(4));
      totalApproved += rounded;
      payload.push({lineId: line.id, approvedQuantity: rounded});
    }

    if (totalApproved <= 0) {
      return {
        isValid: false,
        error: 'يجب اعتماد كمية موجبة واحدة على الأقل في سند الصرف.',
        totalApproved: 0,
        payload: [],
      };
    }

    return {
      isValid: true,
      error: '',
      totalApproved: Number(totalApproved.toFixed(4)),
      payload,
    };
  }, [approvedQtyInputs, detailIssue]);

  const handleSaveDraft = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!warehouseId) {
      pushToast({type: 'warning', title: 'يرجى تحديد المستودع المصدر للصرف.'});
      return;
    }
    if (!beneficiaryName.trim() || !recipientName.trim() || !issueReason.trim()) {
      pushToast({
        type: 'warning',
        title: 'بيانات الجهة والمستلم والسبب مطلوبة',
        description: 'أكمل اسم الجهة المستفيدة واسم المستلم الفعلي وسبب الصرف.',
      });
      return;
    }
    if (!draftAnalysis.isValid) {
      pushToast({
        type: 'warning',
        title: 'تحقق من أسطر الصرف',
        description: draftAnalysis.errors[0] || 'أكمل جميع الأسطر بصورة صحيحة.',
      });
      return;
    }

    setSavingDraft(true);
    try {
      const payload = {
        issueDate,
        warehouseId,
        departmentCode,
        beneficiaryName,
        recipientName,
        issueReason,
        referenceRequestNo,
        notes,
        lines: draftAnalysis.parsedLines,
      };
      if (editingIssue) {
        await inventoryService.updateDraftStockIssue(isDemoMode, editingIssue.id, payload);
        pushToast({type: 'success', title: 'تم تحديث مسودة سند الصرف المخزني'});
      } else {
        await inventoryService.createDraftStockIssue(
          isDemoMode,
          payload,
          user.id,
          user.fullName,
        );
        pushToast({type: 'success', title: 'تم إنشاء مسودة سند الصرف المخزني'});
      }
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ سند الصرف',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSubmit = async () => {
    if (!detailIssue) return;
    setActionBusy(true);
    try {
      await inventoryService.submitStockIssue(isDemoMode, detailIssue.id);
      pushToast({type: 'success', title: 'تم إرسال سند الصرف للاعتماد'});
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
    if (!detailIssue || !user) return;
    if (!approvalAnalysis.isValid) {
      pushToast({type: 'warning', title: 'تحقق من الكميات المعتمدة', description: approvalAnalysis.error});
      return;
    }
    setActionBusy(true);
    try {
      await inventoryService.approveStockIssue(
        isDemoMode,
        detailIssue.id,
        user.id,
        user.fullName,
        approvalAnalysis.payload,
      );
      pushToast({
        type: 'success',
        title: 'تم اعتماد سند الصرف المخزني',
        description: `إجمالي الكميات المعتمدة: ${formatQty(approvalAnalysis.totalApproved)} — جاهز للترحيل والخصم من المخزون.`,
      });
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر اعتماد سند الصرف',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailIssue || !user) return;
    if (rejectReason.trim().length < 3) {
      pushToast({type: 'warning', title: 'يرجى إدخال سبب الرفض (3 أحرف على الأقل).'});
      return;
    }
    setActionBusy(true);
    try {
      await inventoryService.rejectStockIssue(isDemoMode, detailIssue.id, user.id, rejectReason);
      pushToast({type: 'info', title: 'تم رفض سند الصرف وإعادته للمراجعة'});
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
    if (!detailIssue || !user) return;
    setActionBusy(true);
    try {
      await inventoryService.postStockIssue(
        isDemoMode,
        detailIssue.id,
        user.id,
        user.fullName,
      );
      pushToast({
        type: 'success',
        title: `تم ترحيل سند الصرف ${detailIssue.issueNumber}`,
        description: 'تم خصم الكميات المعتمدة ذرياً من أرصدة المستودع وتوثيقها في دفتر الحركات.',
      });
      setPostConfirmOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر ترحيل سند الصرف',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const filteredIssues = useMemo(() => {
    return issues.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (warehouseFilter !== 'all' && r.warehouseId !== warehouseFilter) return false;
      if (fromDateFilter && r.issueDate < fromDateFilter) return false;
      if (toDateFilter && r.issueDate > toDateFilter) return false;
      return true;
    });
  }, [fromDateFilter, issues, statusFilter, toDateFilter, warehouseFilter]);

  const columns: DataTableColumn<StockIssue>[] = [
    {
      key: 'issueNumber',
      header: 'رقم السند',
      sortable: true,
      sortValue: (r) => r.issueNumber,
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
          {r.issueNumber}
        </span>
      ),
    },
    {
      key: 'issueDate',
      header: 'تاريخ الصرف',
      sortable: true,
      sortValue: (r) => r.issueDate,
      render: (r) => <span className="font-mono text-xs">{r.issueDate}</span>,
    },
    {
      key: 'warehouse',
      header: 'المستودع المصدر',
      render: (r) => (
        <div>
          <p className="text-xs font-medium text-slate-900 dark:text-slate-100">{r.warehouseNameAr}</p>
          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{r.warehouseCode}</p>
        </div>
      ),
    },
    {
      key: 'beneficiary',
      header: 'الجهة المستفيدة والمستلم',
      render: (r) => (
        <div className="max-w-xs">
          <p className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
            {r.beneficiaryName}
          </p>
          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
            المستلم: {r.recipientName}
            {r.departmentNameAr ? ` · ${r.departmentNameAr}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'quantities',
      header: 'المطلوب / المعتمد',
      align: 'end',
      render: (r) => (
        <div className="font-mono text-xs tabular-nums">
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            {formatQty(r.totalRequestedQuantity)}
          </p>
          {r.totalApprovedQuantity !== null ? (
            <p className="text-[11px] text-teal-700 dark:text-teal-400">
              معتمد: {formatQty(r.totalApprovedQuantity)}
            </p>
          ) : null}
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

  // Separation of duties checks on detailIssue
  const isCreator = Boolean(detailIssue && user && detailIssue.createdBy === user.id);
  const canEditDetail = Boolean(
    detailIssue &&
      canCreate &&
      (detailIssue.status === 'draft' || detailIssue.status === 'rejected') &&
      (isCreator || user?.roleCode === 'admin'),
  );
  const canSubmitDetail = Boolean(
    detailIssue &&
      canSubmit &&
      (detailIssue.status === 'draft' || detailIssue.status === 'rejected') &&
      (isCreator || user?.roleCode === 'admin'),
  );
  const canApproveDetail = Boolean(
    detailIssue && canApprove && detailIssue.status === 'pending_approval' && !isCreator,
  );
  const canRejectDetail = Boolean(
    detailIssue &&
      canApprove &&
      (detailIssue.status === 'pending_approval' || detailIssue.status === 'approved'),
  );
  const canPostDetail = Boolean(detailIssue && canPost && detailIssue.status === 'approved');

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            سندات الصرف المخزني (الصادر)
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            صرف المواد والتموين إلى أقسام المعسكر والجهات المستفيدة مع الاعتماد الجزئي أو الكلي ومنع الصرف بالسالب عند الترحيل.
          </p>
        </div>

        {canCreate ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Plus className="h-4 w-4" />
            <span>سند صرف جديد</span>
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
            المستودع المصدر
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
        rows={filteredIssues}
        columns={columns}
        rowKey={(r) => r.id}
        isLoading={loading}
        searchPlaceholder="ابحث برقم السند أو الجهة المستفيدة أو المستلم أو السبب..."
        searchFilter={(r, q) =>
          r.issueNumber.toLowerCase().includes(q) ||
          r.beneficiaryName.toLowerCase().includes(q) ||
          r.recipientName.toLowerCase().includes(q) ||
          r.issueReason.toLowerCase().includes(q) ||
          (r.referenceRequestNo || '').toLowerCase().includes(q) ||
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
        emptyTitle="لا توجد سندات صرف مخزني"
        emptyDescription="أنشئ مسودة سند صرف لتوثيق صرف المواد للوحدات والأقسام المستفيدة عبر مسار الاعتماد والترحيل."
      />

      {/* Create / Edit Draft Modal */}
      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        maxWidthClass="max-w-5xl"
        title={
          editingIssue
            ? `تعديل سند الصرف ${editingIssue.issueNumber}`
            : 'إنشاء مسودة سند صرف مخزني'
        }
        description="تُظهر الأسطر الرصيد المتاح حالياً في المستودع المختار لمساعدتك في تحديد الكميات المطلوبة."
      >
        <form onSubmit={handleSaveDraft} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاريخ الصرف
              </label>
              <input
                type="date"
                dir="ltr"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                المستودع المصدر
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
                القسم المرتبط (اختياري)
              </label>
              <select
                value={departmentCode}
                onChange={(e) => setDepartmentCode(e.target.value as DepartmentCode | '')}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">غير محدد / جهة خارجية بالمعسكر</option>
                {DEPARTMENT_OPTIONS.map((dept) => (
                  <option key={dept.code} value={dept.code}>
                    {dept.nameAr}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الجهة المستفيدة
              </label>
              <input
                type="text"
                value={beneficiaryName}
                onChange={(e) => setBeneficiaryName(e.target.value)}
                required
                placeholder="مثال: سرية التدريب الثانية / المطبخ المركزي"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                اسم المستلم الفعلي
              </label>
              <input
                type="text"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                required
                placeholder="الاسم الكامل لمستلم المواد..."
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                رقم طلب الإمداد المرجعي (اختياري)
              </label>
              <input
                type="text"
                dir="ltr"
                value={referenceRequestNo}
                onChange={(e) => setReferenceRequestNo(e.target.value)}
                placeholder="REQ-2026-014"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                سبب / غرض الصرف
              </label>
              <input
                type="text"
                value={issueReason}
                onChange={(e) => setIssueReason(e.target.value)}
                required
                placeholder="مثال: تموين وجبات الدورة التدريبية / صيانة مولدات"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                ملاحظات عامة (اختياري)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="ملاحظات إضافية..."
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                الأصناف المطلوب صرفها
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
                    <th className="w-28 px-2.5 py-2.5">الرصيد المتاح</th>
                    <th className="min-w-[130px] px-2.5 py-2.5">المقاس / النوع</th>
                    <th className="w-32 px-2.5 py-2.5">الكمية المطلوبة</th>
                    <th className="min-w-[140px] px-2.5 py-2.5">ملاحظات</th>
                    <th className="w-10 px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lines.map((row, idx) => {
                    const selectedItem = itemById.get(row.itemId);
                    const avail = getAvailableQty(warehouseId, row.itemId);
                    const qtyNum = Number(row.requestedQuantityInput);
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
                            value={row.requestedQuantityInput}
                            onChange={(e) =>
                              updateLine(row.localId, {requestedQuantityInput: e.target.value})
                            }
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
              <span className="text-slate-500 dark:text-slate-400">إجمالي الكميات المطلوبة: </span>
              <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {formatQty(draftAnalysis.totalRequested)}
              </span>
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
              {savingDraft ? 'جارٍ الحفظ...' : editingIssue ? 'تحديث المسودة' : 'حفظ كمسودة'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Detail & Workflow Modal */}
      <Modal
        isOpen={Boolean(detailIssue)}
        onClose={() => setDetailIssue(null)}
        maxWidthClass="max-w-5xl"
        title={detailIssue ? `سند الصرف المخزني ${detailIssue.issueNumber}` : ''}
        description={
          detailIssue
            ? `${detailIssue.warehouseNameAr} · الجهة المستفيدة: ${detailIssue.beneficiaryName}`
            : ''
        }
      >
        {detailIssue ? (
          <div className="space-y-5">
            <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-3 lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <p className="text-slate-500 dark:text-slate-400">الحالة</p>
                <div className="mt-1">
                  <StatusLabel
                    tone={STATUS_META[detailIssue.status].tone}
                    label={STATUS_META[detailIssue.status].label}
                  />
                </div>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">تاريخ الصرف</p>
                <p className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {detailIssue.issueDate}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">المستلم الفعلي</p>
                <p className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {detailIssue.recipientName}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">القسم / المرجع</p>
                <p className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {detailIssue.departmentNameAr || 'غير مرتبط بقسم'}
                  {detailIssue.referenceRequestNo ? ` (${detailIssue.referenceRequestNo})` : ''}
                </p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-slate-500 dark:text-slate-400">سبب الصرف</p>
                <p className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {detailIssue.issueReason}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">منشئ السند</p>
                <p className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {detailIssue.createdByName || '—'}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">المعتمد</p>
                <p className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {detailIssue.approvedByName || '—'}
                </p>
              </div>
            </div>

            {detailIssue.notes ? (
              <div className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                <span className="font-semibold">ملاحظات: </span>
                <span>{detailIssue.notes}</span>
              </div>
            ) : null}

            {detailIssue.status === 'rejected' && detailIssue.rejectionReason ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
                <span className="font-bold">سبب الرفض: </span>
                <span>{detailIssue.rejectionReason}</span>
              </div>
            ) : null}

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2.5">#</th>
                    <th className="px-3 py-2.5">الصنف</th>
                    <th className="px-3 py-2.5">المقاس / النوع</th>
                    <th className="px-3 py-2.5 text-left">الرصيد المتاح</th>
                    <th className="px-3 py-2.5 text-left">الكمية المطلوبة</th>
                    <th className="px-3 py-2.5 text-left">الكمية المعتمدة</th>
                    <th className="px-3 py-2.5 text-left">المصروف فعلاً</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailIssue.lines.map((line) => {
                    const liveAvail = getAvailableQty(detailIssue.warehouseId, line.itemId);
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
                        <td className="px-3 py-2.5 text-left font-mono font-semibold tabular-nums">
                          {formatQty(line.requestedQuantity)} {line.unitNameAr}
                        </td>
                        <td className="px-3 py-2.5 text-left font-mono tabular-nums">
                          {canApproveDetail ? (
                            <input
                              type="number"
                              dir="ltr"
                              min="0"
                              max={line.requestedQuantity}
                              step={line.allowFractional ? '0.0001' : '1'}
                              value={approvedQtyInputs[line.id] ?? String(line.requestedQuantity)}
                              onChange={(e) =>
                                setApprovedQtyInputs((prev) => ({
                                  ...prev,
                                  [line.id]: e.target.value,
                                }))
                              }
                              className="w-24 rounded-md border border-teal-300 bg-white px-2 py-1 text-left font-mono text-xs font-semibold text-slate-900 dark:border-teal-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                          ) : line.approvedQuantity !== null ? (
                            <span className="font-semibold text-teal-700 dark:text-teal-400">
                              {formatQty(line.approvedQuantity)} {line.unitNameAr}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-left font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {detailIssue.status === 'posted'
                            ? `${formatQty(line.issuedQuantity)} ${line.unitNameAr}`
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50 font-bold dark:border-slate-800 dark:bg-slate-950">
                    <td colSpan={4} className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                      الإجمالي
                    </td>
                    <td className="px-3 py-2.5 text-left font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatQty(detailIssue.totalRequestedQuantity)}
                    </td>
                    <td className="px-3 py-2.5 text-left font-mono tabular-nums text-teal-700 dark:text-teal-400">
                      {canApproveDetail
                        ? formatQty(approvalAnalysis.totalApproved)
                        : detailIssue.totalApprovedQuantity !== null
                          ? formatQty(detailIssue.totalApprovedQuantity)
                          : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-left font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {detailIssue.status === 'posted' ? formatQty(detailIssue.totalIssuedQuantity) : '—'}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {canApproveDetail && !approvalAnalysis.isValid ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                {approvalAnalysis.error}
              </div>
            ) : null}

            {detailIssue.status === 'pending_approval' && isCreator ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  فصل المهام: لا يُسمح لمنشئ سند الصرف باعتماده بنفسه؛ يجب أن يعتمده مستخدم مخول آخر.
                </span>
              </div>
            ) : null}

            {/* Workflow Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {detailIssue.status === 'posted'
                  ? 'تم صرف المواد وخصمها من رصيد المستودع وتوثيقها في دفتر الحركات المخزنية.'
                  : canApproveDetail
                    ? 'يمكنك تعديل الكميات المعتمدة جزئياً (أو اعتماد المطلوب بالكامل) قبل الضغط على اعتماد.'
                    : 'يخضع اعتماد وترحيل سند الصرف لفصل المهام والتحقق الذري من توفر الرصيد.'}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canEditDetail ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => {
                      const target = detailIssue;
                      setDetailIssue(null);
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
                    disabled={actionBusy || !approvalAnalysis.isValid}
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
                    <span>ترحيل الصرف للمخزون</span>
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
                  سبب رفض سند الصرف
                </label>
                <input
                  type="text"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  required
                  placeholder="أدخل سبب الرفض ليتمكن منشئ السند من التعديل..."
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
                  تأكيد الترحيل النهائي لسند الصرف
                </p>
                <p className="text-xs leading-relaxed text-teal-900 dark:text-teal-300">
                  سيتم التحقق ذرياً من توفر جميع الكميات المعتمدة في المستودع ({detailIssue.warehouseNameAr}) ثم خصمها وتسجيل حركات الصرف في دفتر الحركات المخزنية. في حال نقص رصيد أي صنف، ستُلغى العملية بالكامل ولن يُصرف بالسالب.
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
                    {actionBusy ? 'جارٍ الترحيل...' : 'تأكيد الصرف والترحيل'}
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
