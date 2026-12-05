import {CheckCircle2, Edit3, Eye, Plus, Send, ShieldCheck, Trash2, XCircle} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {missionsService} from '@/src/services/missionsService';
import type {
  KitConditionGrade,
  MissionDocStatus,
  Trainee,
  TraineeKitDelivery,
  UnallocatedMissionIssueLine,
} from '@/src/types/erp';

interface DeliveryDraftLine {
  localId: string;
  stockIssueLineId: string;
  plannedQuantity: string;
  deliveredQuantity: string;
  variantLabel: string;
  deliveryCondition: KitConditionGrade;
  notes: string;
}

const STATUS_META: Record<
  MissionDocStatus,
  {label: string; tone: 'neutral' | 'warning' | 'success' | 'error'}
> = {
  draft: {label: 'مسودة', tone: 'neutral'},
  pending_approval: {label: 'بانتظار الاعتماد', tone: 'warning'},
  approved: {label: 'معتمد (بانتظار الترحيل)', tone: 'warning'},
  posted: {label: 'مرحّل ومسلّم', tone: 'success'},
  rejected: {label: 'مرفوض', tone: 'error'},
};

const CONDITION_LABELS: Record<KitConditionGrade, string> = {
  new: 'جديد',
  used_good: 'مستعمل بحالة جيدة',
  used_fair: 'مستعمل مقبول',
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatQty(v: number): string {
  return v.toLocaleString('en-US', {maximumFractionDigits: 4});
}

function makeEmptyDeliveryLine(idx: number): DeliveryDraftLine {
  return {
    localId: `dl-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    stockIssueLineId: '',
    plannedQuantity: '1',
    deliveredQuantity: '1',
    variantLabel: '',
    deliveryCondition: 'new',
    notes: '',
  };
}

export function KitDeliveriesPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [deliveries, setDeliveries] = useState<TraineeKitDelivery[]>([]);
  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [unallocatedLines, setUnallocatedLines] = useState<UnallocatedMissionIssueLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');

  // Create / Edit Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<TraineeKitDelivery | null>(null);
  const [traineeId, setTraineeId] = useState('');
  const [deliveryDate, setDeliveryDate] = useState(todayIso());
  const [stockIssueId, setStockIssueId] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DeliveryDraftLine[]>([makeEmptyDeliveryLine(1)]);
  const [savingDraft, setSavingDraft] = useState(false);

  // Detail & Workflow Modal
  const [detailDoc, setDetailDoc] = useState<TraineeKitDelivery | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const canCreate = hasPermission('missions.deliveries.create');
  const canSubmit = hasPermission('missions.deliveries.submit');
  const canApprove = hasPermission('missions.deliveries.approve');
  const canPost = hasPermission('missions.deliveries.post');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [delList, trnList, unallocList] = await Promise.all([
        missionsService.fetchKitDeliveries(isDemoMode),
        missionsService.fetchTrainees(isDemoMode),
        missionsService.fetchUnallocatedIssueLines(isDemoMode),
      ]);
      setDeliveries(delList);
      setTrainees(trnList);
      setUnallocatedLines(unallocList);
      setDetailDoc((prev) => (prev ? delList.find((d) => d.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل محاضر التسليم الشخصي.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openTrainees = useMemo(() => trainees.filter((t) => !t.custodyClosed), [trainees]);

  const postedIssues = useMemo(() => {
    const map = new Map<
      string,
      {stockIssueId: string; issueNumber: string; issueDate: string; warehouseNameAr: string}
    >();
    for (const l of unallocatedLines) {
      if (!map.has(l.stockIssueId)) {
        map.set(l.stockIssueId, {
          stockIssueId: l.stockIssueId,
          issueNumber: l.issueNumber,
          issueDate: l.issueDate,
          warehouseNameAr: l.warehouseNameAr,
        });
      }
    }
    return Array.from(map.values());
  }, [unallocatedLines]);

  const linesForSelectedIssue = useMemo(
    () => unallocatedLines.filter((l) => l.stockIssueId === stockIssueId),
    [stockIssueId, unallocatedLines],
  );

  const issueLineById = useMemo(
    () => new Map(unallocatedLines.map((l) => [l.stockIssueLineId, l])),
    [unallocatedLines],
  );

  const openCreateModal = () => {
    if (openTrainees.length === 0) {
      pushToast({type: 'warning', title: 'لا يوجد متدربون متاحون بعهدة مفتوحة.'});
      return;
    }
    if (postedIssues.length === 0) {
      pushToast({
        type: 'warning',
        title: 'لا توجد سندات صرف مخزني مرحلة متاحة للتوزيع',
        description: 'يجب ترحيل سند صرف مخزني يحتوي أصناف مهمات أولاً لتوزيعها دون خصم مزدوج.',
      });
      return;
    }
    const firstTrainee = openTrainees[0];
    setEditingDoc(null);
    setTraineeId(firstTrainee.id);
    setDeliveryDate(todayIso());
    setStockIssueId(postedIssues[0].stockIssueId);
    setRecipientName(firstTrainee.fullName);
    setNotes('');
    setLines([makeEmptyDeliveryLine(1)]);
    setEditorOpen(true);
  };

  const openEditModal = (doc: TraineeKitDelivery) => {
    setEditingDoc(doc);
    setTraineeId(doc.traineeId);
    setDeliveryDate(doc.deliveryDate);
    setStockIssueId(doc.stockIssueId);
    setRecipientName(doc.recipientName);
    setNotes(doc.notes || '');
    setLines(
      doc.lines.map((l, idx) => ({
        localId: l.id || `edl-${idx}`,
        stockIssueLineId: l.stockIssueLineId,
        plannedQuantity: String(l.plannedQuantity),
        deliveredQuantity: String(l.deliveredQuantity),
        variantLabel: l.variantLabel || '',
        deliveryCondition: l.deliveryCondition,
        notes: l.notes || '',
      })),
    );
    setEditorOpen(true);
  };

  const handleSaveDraft = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!traineeId || !stockIssueId || !recipientName.trim()) {
      pushToast({type: 'warning', title: 'أكمل المتدرب وسند الصرف المرجعي واسم المستلم.'});
      return;
    }

    const parsedLines: {
      stockIssueLineId: string;
      plannedQuantity: number;
      deliveredQuantity: number;
      variantLabel?: string;
      deliveryCondition?: KitConditionGrade;
      notes?: string;
    }[] = [];

    for (const row of lines) {
      const planned = Number(row.plannedQuantity);
      const delivered = Number(row.deliveredQuantity);
      if (!row.stockIssueLineId || Number.isNaN(delivered) || delivered <= 0 || Number.isNaN(planned) || planned < 0) {
        pushToast({type: 'warning', title: 'تحقق من اختيار بنود سند الصرف وإدخال كميات صحيحة.'});
        return;
      }
      parsedLines.push({
        stockIssueLineId: row.stockIssueLineId,
        plannedQuantity: planned,
        deliveredQuantity: delivered,
        variantLabel: row.variantLabel,
        deliveryCondition: row.deliveryCondition,
        notes: row.notes,
      });
    }

    setSavingDraft(true);
    try {
      const payload = {
        traineeId,
        deliveryDate,
        stockIssueId,
        recipientName,
        notes,
        lines: parsedLines,
      };
      if (editingDoc) {
        await missionsService.updateDraftKitDelivery(isDemoMode, editingDoc.id, payload);
        pushToast({type: 'success', title: 'تم تحديث مسودة محضر التسليم'});
      } else {
        await missionsService.createDraftKitDelivery(isDemoMode, payload, user.id, user.fullName);
        pushToast({type: 'success', title: 'تم إنشاء مسودة محضر التسليم الشخصي'});
      }
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ محضر التسليم',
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
      await missionsService.workflowKitDelivery(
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
            ? 'تم إرسال المحضر للاعتماد'
            : action === 'approve'
              ? 'تم اعتماد محضر التسليم'
              : action === 'reject'
                ? 'تم رفض المحضر'
                : `تم ترحيل محضر التسليم ${detailDoc.deliveryNumber} وتحديث عهدة المتدرب`,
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
    () => (statusFilter === 'all' ? deliveries : deliveries.filter((d) => d.status === statusFilter)),
    [deliveries, statusFilter],
  );

  const columns: DataTableColumn<TraineeKitDelivery>[] = [
    {
      key: 'deliveryNumber',
      header: 'رقم المحضر',
      sortable: true,
      sortValue: (r) => r.deliveryNumber,
      render: (r) => <span className="font-mono text-xs font-semibold">{r.deliveryNumber}</span>,
    },
    {
      key: 'deliveryDate',
      header: 'التاريخ',
      sortable: true,
      sortValue: (r) => r.deliveryDate,
      render: (r) => <span className="font-mono text-xs">{r.deliveryDate}</span>,
    },
    {
      key: 'trainee',
      header: 'المتدرب والدفعة',
      render: (r) => (
        <div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {r.traineeName}
          </p>
          <p className="text-[11px] text-slate-500">
            {r.traineeNumber} · {r.batchNameAr}
          </p>
        </div>
      ),
    },
    {
      key: 'issueRef',
      header: 'سند الصرف المرجعي',
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold">{r.stockIssueNumber}</p>
          <p className="text-[11px] text-slate-500">{r.warehouseNameAr}</p>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'المسلم',
      align: 'end',
      render: (r) => (
        <span className="font-mono text-xs font-semibold tabular-nums">
          {formatQty(r.totalDeliveredQuantity)}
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
            التسليم الشخصي للمهمات والتجهيزات
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            توزيع المهمات على المتدربين استناداً حصرياً إلى سندات الصرف المخزني المرحلة (دون خصم مزدوج من المستودع).
          </p>
        </div>

        {canCreate ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Plus className="h-4 w-4" />
            <span>محضر تسليم جديد</span>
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
        searchPlaceholder="ابحث برقم المحضر أو المتدرب أو سند الصرف..."
        searchFilter={(r, q) =>
          r.deliveryNumber.toLowerCase().includes(q) ||
          r.traineeName.toLowerCase().includes(q) ||
          r.traineeNumber.toLowerCase().includes(q) ||
          r.stockIssueNumber.toLowerCase().includes(q)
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
        emptyTitle="لا توجد محاضر تسليم شخصي"
        emptyDescription="اربط محضر التسليم بسند صرف مخزني مرحل لتسجيل العهدة في ذمة المتدرب."
      />

      {/* Create / Edit Modal */}
      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        maxWidthClass="max-w-5xl"
        title={editingDoc ? `تعديل محضر التسليم ${editingDoc.deliveryNumber}` : 'إنشاء مسودة محضر تسليم شخصي'}
        description="تُخصم الكميات الموزعة من الرصيد غير الموزع في سند الصرف المخزني المختار فقط."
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
                  const id = e.target.value;
                  setTraineeId(id);
                  const found = openTrainees.find((t) => t.id === id);
                  if (found) setRecipientName(found.fullName);
                }}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-70 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {openTrainees.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.traineeNumber} — {t.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاريخ التسليم
              </label>
              <input
                type="date"
                dir="ltr"
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                سند الصرف المرجعي المرحّل
              </label>
              <select
                value={stockIssueId}
                onChange={(e) => {
                  setStockIssueId(e.target.value);
                  setLines([makeEmptyDeliveryLine(1)]);
                }}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {postedIssues.map((iss) => (
                  <option key={iss.stockIssueId} value={iss.stockIssueId}>
                    {iss.issueNumber} ({iss.warehouseNameAr})
                  </option>
                ))}
              </select>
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
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                بنود المهمات الموزعة من سند الصرف
              </h3>
              <button
                type="button"
                onClick={() => setLines((prev) => [...prev, makeEmptyDeliveryLine(prev.length + 1)])}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة بند</span>
              </button>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-2.5 py-2">#</th>
                    <th className="min-w-[210px] px-2.5 py-2">بند سند الصرف</th>
                    <th className="w-24 px-2.5 py-2">المتاح للتوزيع</th>
                    <th className="w-24 px-2.5 py-2">المخطط</th>
                    <th className="w-24 px-2.5 py-2">المسلّم</th>
                    <th className="w-28 px-2.5 py-2">المقاس/النوع</th>
                    <th className="w-32 px-2.5 py-2">الحالة</th>
                    <th className="w-10 px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lines.map((row, idx) => {
                    const sil = issueLineById.get(row.stockIssueLineId);
                    return (
                      <tr key={row.localId}>
                        <td className="px-2.5 py-2 font-mono text-slate-400">{idx + 1}</td>
                        <td className="px-2 py-2">
                          <select
                            value={row.stockIssueLineId}
                            onChange={(e) => {
                              const selected = issueLineById.get(e.target.value);
                              setLines((prev) =>
                                prev.map((r) =>
                                  r.localId === row.localId
                                    ? {
                                        ...r,
                                        stockIssueLineId: e.target.value,
                                        variantLabel: selected?.variantLabel || r.variantLabel,
                                      }
                                    : r,
                                ),
                              );
                            }}
                            required
                            className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            <option value="">اختر البند...</option>
                            {linesForSelectedIssue.map((sl) => (
                              <option key={sl.stockIssueLineId} value={sl.stockIssueLineId}>
                                {sl.itemCode} — {sl.itemNameAr}{' '}
                                {sl.variantLabel ? `(${sl.variantLabel})` : ''}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2.5 py-2 font-mono tabular-nums">
                          {sil ? `${formatQty(sil.remainingToAllocate)} ${sil.unitNameAr}` : '—'}
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            dir="ltr"
                            min="0"
                            step="any"
                            value={row.plannedQuantity}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((r) =>
                                  r.localId === row.localId ? {...r, plannedQuantity: e.target.value} : r,
                                ),
                              )
                            }
                            className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            dir="ltr"
                            min="0.0001"
                            step="any"
                            value={row.deliveredQuantity}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((r) =>
                                  r.localId === row.localId ? {...r, deliveredQuantity: e.target.value} : r,
                                ),
                              )
                            }
                            required
                            className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="text"
                            value={row.variantLabel}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((r) =>
                                  r.localId === row.localId ? {...r, variantLabel: e.target.value} : r,
                                ),
                              )
                            }
                            placeholder="مثال: L / 42"
                            className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <select
                            value={row.deliveryCondition}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((r) =>
                                  r.localId === row.localId
                                    ? {...r, deliveryCondition: e.target.value as KitConditionGrade}
                                    : r,
                                ),
                              )
                            }
                            className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            <option value="new">جديد</option>
                            <option value="used_good">مستعمل جيد</option>
                            <option value="used_fair">مستعمل مقبول</option>
                          </select>
                        </td>
                        <td className="px-2 py-2 text-center">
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
                    );
                  })}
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

      {/* Detail & Workflow Modal */}
      <Modal
        isOpen={Boolean(detailDoc)}
        onClose={() => setDetailDoc(null)}
        maxWidthClass="max-w-4xl"
        title={detailDoc ? `محضر تسليم مهمات ${detailDoc.deliveryNumber}` : ''}
        description={
          detailDoc
            ? `${detailDoc.traineeName} (${detailDoc.traineeNumber}) · سند الصرف: ${detailDoc.stockIssueNumber}`
            : ''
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
                <p className="text-slate-500">تاريخ التسليم</p>
                <p className="mt-1 font-mono font-semibold">{detailDoc.deliveryDate}</p>
              </div>
              <div>
                <p className="text-slate-500">المستلم</p>
                <p className="mt-1 font-semibold">{detailDoc.recipientName}</p>
              </div>
              <div>
                <p className="text-slate-500">المسؤول المنشئ</p>
                <p className="mt-1 font-semibold">{detailDoc.createdByName}</p>
              </div>
            </div>

            {detailDoc.rejectionReason ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                سبب الرفض: {detailDoc.rejectionReason}
              </div>
            ) : null}

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">الصنف</th>
                    <th className="px-3 py-2">الطبيعة</th>
                    <th className="px-3 py-2">المقاس/النوع</th>
                    <th className="px-3 py-2">الحالة</th>
                    <th className="px-3 py-2">المخطط</th>
                    <th className="px-3 py-2">المسلّم</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailDoc.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2 font-mono">{l.lineNo}</td>
                      <td className="px-3 py-2 font-semibold">
                        {l.itemCode} — {l.itemNameAr}
                      </td>
                      <td className="px-3 py-2">{l.custodyKind === 'returnable' ? 'مستردة' : 'مستهلكة'}</td>
                      <td className="px-3 py-2">{l.variantLabel || '—'}</td>
                      <td className="px-3 py-2">{CONDITION_LABELS[l.deliveryCondition]}</td>
                      <td className="px-3 py-2 font-mono tabular-nums">{formatQty(l.plannedQuantity)}</td>
                      <td className="px-3 py-2 font-mono font-bold tabular-nums">
                        {formatQty(l.deliveredQuantity)} {l.unitNameAr}
                      </td>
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
                  سبب الرفض (مطلوب)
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
                  <span>اعتماد المحضر</span>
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400"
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
                  <span>ترحيل وإثبات العهدة</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
