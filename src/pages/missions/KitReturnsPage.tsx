import {CheckCircle2, Edit3, Eye, Plus, Send, ShieldCheck, Trash2, XCircle} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {inventoryService} from '@/src/services/inventoryService';
import {missionsService} from '@/src/services/missionsService';
import type {
  MissionDocStatus,
  ReturnOutcomeType,
  ReturnPieceCondition,
  ReturnTriggerType,
  Trainee,
  TraineeCustodyItem,
  TraineeKitReturn,
  Warehouse,
} from '@/src/types/erp';

interface ReturnDraftLine {
  localId: string;
  custodyItemId: string;
  returnedQuantity: string;
  returnOutcome: ReturnOutcomeType;
  pieceCondition: ReturnPieceCondition;
  nonReturnReason: string;
  notes: string;
}

const STATUS_META: Record<
  MissionDocStatus,
  {label: string; tone: 'neutral' | 'warning' | 'success' | 'error'}
> = {
  draft: {label: 'مسودة', tone: 'neutral'},
  pending_approval: {label: 'بانتظار الاعتماد', tone: 'warning'},
  approved: {label: 'معتمد (بانتظار الترحيل)', tone: 'warning'},
  posted: {label: 'مرحّل ومسترجع', tone: 'success'},
  rejected: {label: 'مرفوض', tone: 'error'},
};

const TRIGGER_LABELS: Record<ReturnTriggerType, string> = {
  graduation: 'تخرج من الدورة',
  withdrawal: 'انسحاب / فصل',
  transfer: 'نقل لوحدة أخرى',
  administrative: 'تسوية إدارية',
};

const OUTCOME_LABELS: Record<ReturnOutcomeType, string> = {
  fully_returned: 'مسترد بالكامل',
  partial_return: 'مسترد جزئياً',
  not_returned: 'غير مسترد (مبرر)',
  consumable_exempt: 'مستهلك معفى',
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatQty(v: number): string {
  return v.toLocaleString('en-US', {maximumFractionDigits: 4});
}

function makeEmptyLine(idx: number): ReturnDraftLine {
  return {
    localId: `rtl-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    custodyItemId: '',
    returnedQuantity: '1',
    returnOutcome: 'fully_returned',
    pieceCondition: 'reusable',
    nonReturnReason: '',
    notes: '',
  };
}

export function KitReturnsPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [returnsList, setReturnsList] = useState<TraineeKitReturn[]>([]);
  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [custodyItems, setCustodyItems] = useState<TraineeCustodyItem[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<TraineeKitReturn | null>(null);
  const [traineeId, setTraineeId] = useState('');
  const [returnDate, setReturnDate] = useState(todayIso());
  const [warehouseId, setWarehouseId] = useState('');
  const [returnTrigger, setReturnTrigger] = useState<ReturnTriggerType>('graduation');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<ReturnDraftLine[]>([makeEmptyLine(1)]);
  const [savingDraft, setSavingDraft] = useState(false);

  const [detailDoc, setDetailDoc] = useState<TraineeKitReturn | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const canCreate = hasPermission('missions.returns.create');
  const canSubmit = hasPermission('missions.returns.submit');
  const canApprove = hasPermission('missions.returns.approve');
  const canPost = hasPermission('missions.returns.post');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [retList, trnList, custList, whList] = await Promise.all([
        missionsService.fetchKitReturns(isDemoMode),
        missionsService.fetchTrainees(isDemoMode),
        missionsService.fetchCustodyItems(isDemoMode),
        inventoryService.fetchWarehouses(isDemoMode),
      ]);
      setReturnsList(retList);
      setTrainees(trnList);
      setCustodyItems(custList);
      setWarehouses(whList.filter((w) => w.isActive));
      setDetailDoc((prev) => (prev ? retList.find((d) => d.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل محاضر الاسترجاع.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const traineesWithOpenCustody = useMemo(() => {
    const ids = new Set(custodyItems.filter((c) => c.remainingQuantity > 0).map((c) => c.traineeId));
    return trainees.filter((t) => !t.custodyClosed && ids.has(t.id));
  }, [custodyItems, trainees]);

  const traineeCustodyOptions = useMemo(
    () => custodyItems.filter((c) => c.traineeId === traineeId && c.remainingQuantity > 0),
    [custodyItems, traineeId],
  );

  const fillAllOpenCustodyLines = (targetTraineeId: string) => {
    const open = custodyItems.filter((c) => c.traineeId === targetTraineeId && c.remainingQuantity > 0);
    if (open.length === 0) {
      setLines([makeEmptyLine(1)]);
      return;
    }
    setLines(
      open.map((c, idx) => ({
        localId: `auto-rt-${c.id}-${idx}`,
        custodyItemId: c.id,
        returnedQuantity: c.custodyKind === 'consumable' ? '0' : String(c.remainingQuantity),
        returnOutcome: c.custodyKind === 'consumable' ? 'consumable_exempt' : 'fully_returned',
        pieceCondition: 'reusable',
        nonReturnReason: '',
        notes: '',
      })),
    );
  };

  const openCreateModal = () => {
    if (traineesWithOpenCustody.length === 0 || warehouses.length === 0) {
      pushToast({type: 'warning', title: 'لا توجد عهد مفتوحة للاسترجاع حالياً.'});
      return;
    }
    const first = traineesWithOpenCustody[0];
    setEditingDoc(null);
    setTraineeId(first.id);
    setReturnDate(todayIso());
    setWarehouseId(warehouses[0].id);
    setReturnTrigger('graduation');
    setNotes('');
    fillAllOpenCustodyLines(first.id);
    setEditorOpen(true);
  };

  const openEditModal = (doc: TraineeKitReturn) => {
    setEditingDoc(doc);
    setTraineeId(doc.traineeId);
    setReturnDate(doc.returnDate);
    setWarehouseId(doc.warehouseId);
    setReturnTrigger(doc.returnTrigger);
    setNotes(doc.notes || '');
    setLines(
      doc.lines.map((l, idx) => ({
        localId: l.id || `ert-${idx}`,
        custodyItemId: l.custodyItemId,
        returnedQuantity: String(l.returnedQuantity),
        returnOutcome: l.returnOutcome,
        pieceCondition: l.pieceCondition || 'reusable',
        nonReturnReason: l.nonReturnReason || '',
        notes: l.notes || '',
      })),
    );
    setEditorOpen(true);
  };

  const handleSaveDraft = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const parsedLines: {
      custodyItemId: string;
      returnedQuantity: number;
      returnOutcome: ReturnOutcomeType;
      pieceCondition?: ReturnPieceCondition;
      nonReturnReason?: string;
      notes?: string;
    }[] = [];

    for (const row of lines) {
      const qty = Number(row.returnedQuantity);
      if (!row.custodyItemId || Number.isNaN(qty) || qty < 0) {
        pushToast({type: 'warning', title: 'تحقق من اختيار بنود العهدة وإدخال كمية صحيحة.'});
        return;
      }
      if (row.returnOutcome === 'not_returned' && !row.nonReturnReason.trim()) {
        pushToast({
          type: 'warning',
          title: 'مبرر عدم الإرجاع مطلوب',
          description: 'عند اختيار "غير مسترد" يجب توثيق السبب الإداري.',
        });
        return;
      }
      parsedLines.push({
        custodyItemId: row.custodyItemId,
        returnedQuantity: qty,
        returnOutcome: row.returnOutcome,
        pieceCondition: qty > 0 ? row.pieceCondition : undefined,
        nonReturnReason: row.nonReturnReason || undefined,
        notes: row.notes || undefined,
      });
    }

    setSavingDraft(true);
    try {
      const payload = {
        traineeId,
        returnDate,
        warehouseId,
        returnTrigger,
        notes,
        lines: parsedLines,
      };
      if (editingDoc) {
        await missionsService.updateDraftKitReturn(isDemoMode, editingDoc.id, payload);
        pushToast({type: 'success', title: 'تم تحديث مسودة محضر الاسترجاع'});
      } else {
        await missionsService.createDraftKitReturn(isDemoMode, payload, user.id, user.fullName);
        pushToast({type: 'success', title: 'تم إنشاء مسودة محضر الاسترجاع'});
      }
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ محضر الاسترجاع',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingDraft(false);
    }
  };

  const runWorkflow = async (action: 'submit' | 'approve' | 'reject' | 'post', reason?: string) => {
    if (!detailDoc || !user) return;
    setActionBusy(true);
    try {
      await missionsService.workflowKitReturn(
        isDemoMode,
        action,
        detailDoc.id,
        user.id,
        user.fullName,
        reason,
      );
      pushToast({
        type: action === 'reject' ? 'info' : 'success',
        title:
          action === 'submit'
            ? 'تم إرسال محضر الاسترجاع للاعتماد'
            : action === 'approve'
              ? 'تم اعتماد محضر الاسترجاع'
              : action === 'reject'
                ? 'تم رفض المحضر'
                : `تم ترحيل محضر الاسترجاع ${detailDoc.returnNumber}`,
      });
      setRejectOpen(false);
      setRejectReason('');
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تنفيذ الإجراء',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const filteredRows = useMemo(
    () => (statusFilter === 'all' ? returnsList : returnsList.filter((r) => r.status === statusFilter)),
    [returnsList, statusFilter],
  );

  const columns: DataTableColumn<TraineeKitReturn>[] = [
    {
      key: 'returnNumber',
      header: 'رقم المحضر',
      sortable: true,
      sortValue: (r) => r.returnNumber,
      render: (r) => <span className="font-mono text-xs font-semibold">{r.returnNumber}</span>,
    },
    {
      key: 'returnDate',
      header: 'التاريخ',
      sortable: true,
      sortValue: (r) => r.returnDate,
      render: (r) => <span className="font-mono text-xs">{r.returnDate}</span>,
    },
    {
      key: 'trainee',
      header: 'المتدرب',
      render: (r) => (
        <div>
          <p className="text-xs font-semibold">{r.traineeName}</p>
          <p className="text-[11px] text-slate-500">
            {r.traineeNumber} · {TRIGGER_LABELS[r.returnTrigger]}
          </p>
        </div>
      ),
    },
    {
      key: 'warehouse',
      header: 'المستودع المستلم',
      render: (r) => <span className="text-xs">{r.warehouseNameAr}</span>,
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
              onClick={() => {
                setDetailDoc(r);
                setRejectOpen(false);
                setRejectReason('');
              }}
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

  const isCreator = Boolean(detailDoc && user && detailDoc.createdBy === user.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            استرجاع المهمات وإخلاء العهدة
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            إرجاع المهمات عند التخرج أو الانسحاب؛ تعود القطع الصالحة لرصيد المستودع ويُلزم توثيق المبرر لعدم الإرجاع.
          </p>
        </div>

        {canCreate ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Plus className="h-4 w-4" />
            <span>محضر استرجاع جديد</span>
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

      <DataTable
        rows={filteredRows}
        columns={columns}
        rowKey={(r) => r.id}
        isLoading={loading}
        searchPlaceholder="ابحث برقم المحضر أو اسم المتدرب..."
        searchFilter={(r, q) =>
          r.returnNumber.toLowerCase().includes(q) ||
          r.traineeName.toLowerCase().includes(q) ||
          r.traineeNumber.toLowerCase().includes(q)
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
        emptyTitle="لا توجد محاضر استرجاع"
        emptyDescription="وثّق استرجاع تجهيزات المتدرب عند التخرج أو الانسحاب تمهيداً لإغلاق عهدته."
      />

      {/* Create / Edit Modal */}
      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        maxWidthClass="max-w-5xl"
        title={editingDoc ? `تعديل محضر الاسترجاع ${editingDoc.returnNumber}` : 'إنشاء مسودة محضر استرجاع وإخلاء'}
      >
        <form onSubmit={handleSaveDraft} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                المتدرب
              </label>
              <select
                value={traineeId}
                disabled={Boolean(editingDoc)}
                onChange={(e) => {
                  setTraineeId(e.target.value);
                  fillAllOpenCustodyLines(e.target.value);
                }}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-70 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {traineesWithOpenCustody.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.traineeNumber} — {t.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاريخ الاسترجاع
              </label>
              <input
                type="date"
                dir="ltr"
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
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
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                سبب الإجراء
              </label>
              <select
                value={returnTrigger}
                onChange={(e) => setReturnTrigger(e.target.value as ReturnTriggerType)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="graduation">تخرج من الدورة</option>
                <option value="withdrawal">انسحاب / فصل</option>
                <option value="transfer">نقل لوحدة أخرى</option>
                <option value="administrative">تسوية إدارية</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">بنود الاسترجاع</h3>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => fillAllOpenCustodyLines(traineeId)}
                  className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                >
                  جلب كل العهد المفتوحة
                </button>
                <button
                  type="button"
                  onClick={() => setLines((prev) => [...prev, makeEmptyLine(prev.length + 1)])}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>إضافة بند</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-2 py-2">بند العهدة</th>
                    <th className="w-32 px-2 py-2">النتيجة</th>
                    <th className="w-24 px-2 py-2">المرتجع</th>
                    <th className="w-32 px-2 py-2">حالة القطعة</th>
                    <th className="min-w-[150px] px-2 py-2">مبرر عدم الإرجاع / ملاحظة</th>
                    <th className="w-8 px-1 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lines.map((row) => (
                    <tr key={row.localId}>
                      <td className="px-2 py-2">
                        <select
                          value={row.custodyItemId}
                          onChange={(e) => {
                            const cust = traineeCustodyOptions.find((c) => c.id === e.target.value);
                            setLines((prev) =>
                              prev.map((r) =>
                                r.localId === row.localId
                                  ? {
                                      ...r,
                                      custodyItemId: e.target.value,
                                      returnedQuantity: cust ? String(cust.remainingQuantity) : r.returnedQuantity,
                                    }
                                  : r,
                              ),
                            );
                          }}
                          required
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        >
                          <option value="">اختر بند العهدة...</option>
                          {traineeCustodyOptions.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.itemNameAr} {c.variantLabel ? `(${c.variantLabel})` : ''} — متبقي{' '}
                              {formatQty(c.remainingQuantity)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <select
                          value={row.returnOutcome}
                          onChange={(e) => {
                            const nextOutcome = e.target.value as ReturnOutcomeType;
                            setLines((prev) =>
                              prev.map((r) =>
                                r.localId === row.localId
                                  ? {
                                      ...r,
                                      returnOutcome: nextOutcome,
                                      returnedQuantity:
                                        nextOutcome === 'not_returned' || nextOutcome === 'consumable_exempt'
                                          ? '0'
                                          : r.returnedQuantity,
                                    }
                                  : r,
                              ),
                            );
                          }}
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        >
                          <option value="fully_returned">مسترد بالكامل</option>
                          <option value="partial_return">مسترد جزئياً</option>
                          <option value="not_returned">غير مسترد (بمبرر)</option>
                          <option value="consumable_exempt">مستهلك معفى</option>
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          dir="ltr"
                          min="0"
                          step="any"
                          value={row.returnedQuantity}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((r) =>
                                r.localId === row.localId ? {...r, returnedQuantity: e.target.value} : r,
                              ),
                            )
                          }
                          required
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <select
                          value={row.pieceCondition}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((r) =>
                                r.localId === row.localId
                                  ? {...r, pieceCondition: e.target.value as ReturnPieceCondition}
                                  : r,
                              ),
                            )
                          }
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        >
                          <option value="reusable">صالحة للمخزون</option>
                          <option value="damaged">تالفة (لا تعاد)</option>
                          <option value="unusable">غير صالحة</option>
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={row.nonReturnReason}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((r) =>
                                r.localId === row.localId ? {...r, nonReturnReason: e.target.value} : r,
                              ),
                            )
                          }
                          required={row.returnOutcome === 'not_returned'}
                          placeholder={row.returnOutcome === 'not_returned' ? 'سبب عدم الإرجاع...' : 'اختياري'}
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </td>
                      <td className="px-1 py-2 text-center">
                        <button
                          type="button"
                          disabled={lines.length <= 1}
                          onClick={() =>
                            setLines((prev) => prev.filter((r) => r.localId !== row.localId))
                          }
                          className="rounded p-1 text-slate-400 hover:text-red-600 disabled:opacity-30"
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
              disabled={savingDraft}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
            >
              {savingDraft ? 'جارٍ الحفظ...' : editingDoc ? 'تحديث المسودة' : 'حفظ كمسودة'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Detail Modal */}
      <Modal
        isOpen={Boolean(detailDoc)}
        onClose={() => setDetailDoc(null)}
        maxWidthClass="max-w-4xl"
        title={detailDoc ? `محضر استرجاع مهمة ${detailDoc.returnNumber}` : ''}
        description={
          detailDoc ? `${detailDoc.traineeName} (${detailDoc.traineeNumber}) · ${TRIGGER_LABELS[detailDoc.returnTrigger]}` : ''
        }
      >
        {detailDoc ? (
          <div className="space-y-5">
            <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <p className="text-slate-500">الحالة</p>
                <div className="mt-1">
                  <StatusLabel
                    tone={STATUS_META[detailDoc.status].tone}
                    label={STATUS_META[detailDoc.status].label}
                  />
                </div>
              </div>
              <div>
                <p className="text-slate-500">تاريخ الاسترجاع</p>
                <p className="mt-1 font-mono font-semibold">{detailDoc.returnDate}</p>
              </div>
              <div>
                <p className="text-slate-500">المستودع المستلم</p>
                <p className="mt-1 font-semibold">{detailDoc.warehouseNameAr}</p>
              </div>
              <div>
                <p className="text-slate-500">المسؤول</p>
                <p className="mt-1 font-semibold">{detailDoc.createdByName}</p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2">الصنف</th>
                    <th className="px-3 py-2">النتيجة</th>
                    <th className="px-3 py-2">الكمية المرتجعة</th>
                    <th className="px-3 py-2">الحالة</th>
                    <th className="px-3 py-2">المبرر / الملاحظات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailDoc.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2 font-semibold">
                        {l.itemCode} — {l.itemNameAr} {l.variantLabel ? `(${l.variantLabel})` : ''}
                      </td>
                      <td className="px-3 py-2">{OUTCOME_LABELS[l.returnOutcome]}</td>
                      <td className="px-3 py-2 font-mono font-bold tabular-nums">
                        {formatQty(l.returnedQuantity)} {l.unitNameAr}
                      </td>
                      <td className="px-3 py-2">
                        {l.pieceCondition === 'reusable'
                          ? 'صالحة للمخزون'
                          : l.pieceCondition === 'damaged'
                            ? 'تالفة'
                            : l.pieceCondition === 'unusable'
                              ? 'غير صالحة'
                              : '—'}
                      </td>
                      <td className="px-3 py-2">{l.nonReturnReason || l.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {rejectOpen ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runWorkflow('reject', rejectReason);
                }}
                className="space-y-3 rounded-lg border border-red-200 bg-red-50/70 p-4 dark:border-red-900/50 dark:bg-red-950/30"
              >
                <label className="block text-xs font-semibold text-red-900 dark:text-red-200">
                  سبب الرفض
                </label>
                <input
                  type="text"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  required
                  className="w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-xs dark:border-red-800 dark:bg-slate-900"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRejectOpen(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    تأكيد الرفض
                  </button>
                </div>
              </form>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              {canSubmit &&
              (detailDoc.status === 'draft' || detailDoc.status === 'rejected') &&
              (isCreator || user?.roleCode === 'admin') ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void runWorkflow('submit')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>إرسال للاعتماد</span>
                </button>
              ) : null}

              {canApprove && detailDoc.status === 'pending_approval' && !isCreator ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void runWorkflow('approve')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>اعتماد الاسترجاع</span>
                </button>
              ) : null}

              {canApprove && detailDoc.status === 'pending_approval' && isCreator ? (
                <span className="text-xs text-amber-700 dark:text-amber-400">
                  فصل المهام: لا يمكن لمنشئ المحضر اعتماده بنفسه.
                </span>
              ) : null}

              {canApprove && (detailDoc.status === 'pending_approval' || detailDoc.status === 'approved') ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => setRejectOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  <span>رفض</span>
                </button>
              ) : null}

              {canPost && detailDoc.status === 'approved' ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void runWorkflow('post')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>ترحيل وتحديث العهدة والمخزون</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
