import {CheckCircle2, Edit3, Eye, Plus, Send, ShieldCheck, XCircle} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {cateringService, type Phase24SharedReferences} from '@/src/services/cateringService';
import type {
  CateringConsumptionLog,
  CateringMealPlan,
  CateringSupplyRequest,
  MealType,
  UnallocatedCateringIssueLine,
} from '@/src/types/erp';
import {MEAL_TYPE_LABELS, PHASE24_STATUS_META, formatQty, todayIso} from './cateringLabels';

interface DraftConsLine {
  stockIssueLineId: string;
  itemNameAr: string;
  itemCode: string;
  unitNameAr: string;
  maxAvailable: number;
  plannedBaseQuantity: string;
  actualConsumedQuantity: string;
  remainingBaseQuantity: string;
  wastageBaseQuantity: string;
  notes: string;
}

export function CateringConsumptionPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [logs, setLogs] = useState<CateringConsumptionLog[]>([]);
  const [unallocatedLines, setUnallocatedLines] = useState<UnallocatedCateringIssueLine[]>([]);
  const [requests, setRequests] = useState<CateringSupplyRequest[]>([]);
  const [plans, setPlans] = useState<CateringMealPlan[]>([]);
  const [refs, setRefs] = useState<Phase24SharedReferences>({
    warehouses: [],
    items: [],
    units: [],
    courses: [],
    batches: [],
    warehouseStock: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');

  // Create / Edit Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<CateringConsumptionLog | null>(null);
  const [consumptionDate, setConsumptionDate] = useState(todayIso());
  const [mealType, setMealType] = useState<MealType>('all_day');
  const [stockIssueId, setStockIssueId] = useState('');
  const [supplyRequestId, setSupplyRequestId] = useState('');
  const [mealPlanId, setMealPlanId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [traineesFedCount, setTraineesFedCount] = useState('40');
  const [supervisorName, setSupervisorName] = useState('');
  const [notes, setNotes] = useState('');
  const [draftLines, setDraftLines] = useState<DraftConsLine[]>([]);
  const [savingDraft, setSavingDraft] = useState(false);

  // Detail & Workflow
  const [detailDoc, setDetailDoc] = useState<CateringConsumptionLog | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const canCreate = hasPermission('catering.consumption.create');
  const canSubmit = hasPermission('catering.consumption.submit');
  const canApprove = hasPermission('catering.consumption.approve');
  const canPost = hasPermission('catering.consumption.post');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [logList, unalloc, reqList, planList, shared] = await Promise.all([
        cateringService.fetchConsumptionLogs(isDemoMode),
        cateringService.fetchUnallocatedCateringIssues(isDemoMode),
        cateringService.fetchSupplyRequests(isDemoMode),
        cateringService.fetchMealPlans(isDemoMode),
        cateringService.fetchSharedReferences(isDemoMode),
      ]);
      setLogs(logList);
      setUnallocatedLines(unalloc);
      setRequests(reqList);
      setPlans(planList);
      setRefs(shared);
      setDetailDoc((prev) => (prev ? logList.find((c) => c.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل محاضر الاستهلاك الفعلي.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Group available posted issues from unallocated lines
  const availableIssues = useMemo(() => {
    const map = new Map<
      string,
      {
        stockIssueId: string;
        issueNumber: string;
        issueDate: string;
        warehouseNameAr: string;
        lines: UnallocatedCateringIssueLine[];
      }
    >();
    for (const l of unallocatedLines) {
      const cur = map.get(l.stockIssueId);
      if (cur) {
        cur.lines.push(l);
      } else {
        map.set(l.stockIssueId, {
          stockIssueId: l.stockIssueId,
          issueNumber: l.issueNumber,
          issueDate: l.issueDate,
          warehouseNameAr: l.warehouseNameAr,
          lines: [l],
        });
      }
    }
    return Array.from(map.values());
  }, [unallocatedLines]);

  const populateLinesForIssue = useCallback(
    (issueId: string) => {
      const grp = availableIssues.find((g) => g.stockIssueId === issueId);
      if (!grp) {
        setDraftLines([]);
        return;
      }
      setDraftLines(
        grp.lines.map((l) => ({
          stockIssueLineId: l.stockIssueLineId,
          itemNameAr: l.itemNameAr,
          itemCode: l.itemCode,
          unitNameAr: l.unitNameAr,
          maxAvailable: l.remainingToAllocate,
          plannedBaseQuantity: String(l.remainingToAllocate),
          actualConsumedQuantity: String(l.remainingToAllocate),
          remainingBaseQuantity: '0',
          wastageBaseQuantity: '0',
          notes: '',
        })),
      );
    },
    [availableIssues],
  );

  const openNew = () => {
    setEditingDoc(null);
    setConsumptionDate(todayIso());
    setMealType('all_day');
    const firstIssId = availableIssues[0]?.stockIssueId ?? '';
    setStockIssueId(firstIssId);
    setSupplyRequestId('');
    setMealPlanId('');
    setCourseId('');
    setBatchId('');
    setTraineesFedCount('40');
    setSupervisorName(user?.fullName ?? '');
    setNotes('');
    if (firstIssId) populateLinesForIssue(firstIssId);
    else setDraftLines([]);
    setEditorOpen(true);
  };

  const openEdit = (doc: CateringConsumptionLog) => {
    setEditingDoc(doc);
    setConsumptionDate(doc.consumptionDate);
    setMealType(doc.mealType);
    setStockIssueId(doc.stockIssueId);
    setSupplyRequestId(doc.supplyRequestId ?? '');
    setMealPlanId(doc.mealPlanId ?? '');
    setCourseId(doc.courseId ?? '');
    setBatchId(doc.batchId ?? '');
    setTraineesFedCount(String(doc.traineesFedCount));
    setSupervisorName(doc.kitchenSupervisorName);
    setNotes(doc.notes ?? '');
    setDraftLines(
      doc.lines.map((l) => ({
        stockIssueLineId: l.stockIssueLineId,
        itemNameAr: l.itemNameAr,
        itemCode: l.itemCode,
        unitNameAr: l.unitNameAr,
        maxAvailable: l.issuedBaseQuantity,
        plannedBaseQuantity: l.plannedBaseQuantity !== null ? String(l.plannedBaseQuantity) : '',
        actualConsumedQuantity: String(l.actualConsumedQuantity),
        remainingBaseQuantity: String(l.remainingBaseQuantity),
        wastageBaseQuantity: String(l.wastageBaseQuantity),
        notes: l.notes ?? '',
      })),
    );
    setEditorOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !stockIssueId || draftLines.length === 0) {
      pushToast({type: 'error', title: 'يجب اختيار سند صرف مخزني مرحّل يحتوي على بنود غير مخصصة.'});
      return;
    }
    if (!supervisorName.trim()) {
      pushToast({type: 'error', title: 'يجب إدخال اسم مشرف المطبخ.'});
      return;
    }

    for (const l of draftLines) {
      const c = Number(l.actualConsumedQuantity) || 0;
      const r = Number(l.remainingBaseQuantity) || 0;
      const w = Number(l.wastageBaseQuantity) || 0;
      if (c < 0 || r < 0 || w < 0 || c + r + w <= 0) {
        pushToast({type: 'error', title: `تأكد من صحة الكميات للصنف (${l.itemNameAr}).`});
        return;
      }
      if (c + r + w > l.maxAvailable + 0.0001) {
        pushToast({
          type: 'error',
          title: `مجموع المستهلك والمتبقي والهالك للصنف (${l.itemNameAr}) يتجاوز الرصيد المتاح من سند الصرف (${formatQty(l.maxAvailable)}).`,
        });
        return;
      }
    }

    setSavingDraft(true);
    try {
      await cateringService.saveConsumptionLog(
        isDemoMode,
        {
          consumptionId: editingDoc?.id,
          consumptionDate,
          mealType,
          stockIssueId,
          supplyRequestId: supplyRequestId || null,
          mealPlanId: mealPlanId || null,
          courseId: courseId || null,
          batchId: batchId || null,
          traineesFedCount: Number(traineesFedCount) || 1,
          kitchenSupervisorName: supervisorName,
          notes,
          lines: draftLines.map((l) => ({
            stockIssueLineId: l.stockIssueLineId,
            plannedBaseQuantity: l.plannedBaseQuantity.trim() ? Number(l.plannedBaseQuantity) : null,
            actualConsumedQuantity: Number(l.actualConsumedQuantity) || 0,
            remainingBaseQuantity: Number(l.remainingBaseQuantity) || 0,
            wastageBaseQuantity: Number(l.wastageBaseQuantity) || 0,
            notes: l.notes,
          })),
        },
        user.id,
        user.fullName,
      );
      pushToast({type: 'success', title: 'تم حفظ محضر الاستهلاك الفعلي بنجاح.'});
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر حفظ محضر الاستهلاك.'});
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSubmit = async (doc: CateringConsumptionLog) => {
    setActionBusy(true);
    try {
      await cateringService.submitConsumptionLog(isDemoMode, doc.id);
      pushToast({type: 'success', title: `تم إرسال المحضر ${doc.consumptionNumber} للاعتماد.`});
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر إرسال المحضر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprove = async (doc: CateringConsumptionLog) => {
    if (!user) return;
    setActionBusy(true);
    try {
      await cateringService.approveConsumptionLog(isDemoMode, doc.id, user.id, user.fullName);
      pushToast({type: 'success', title: `تم اعتماد المحضر ${doc.consumptionNumber}.`});
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر اعتماد المحضر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailDoc) return;
    setActionBusy(true);
    try {
      await cateringService.rejectConsumptionLog(isDemoMode, detailDoc.id, rejectReason);
      pushToast({type: 'success', title: 'تم رفض المحضر مع توثيق السبب.'});
      setRejectOpen(false);
      setRejectReason('');
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر رفض المحضر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const handlePost = async (doc: CateringConsumptionLog) => {
    setActionBusy(true);
    try {
      await cateringService.postConsumptionLog(isDemoMode, doc.id);
      pushToast({
        type: 'success',
        title: `تم ترحيل محضر الاستهلاك ${doc.consumptionNumber} (بدون خصم مزدوج للمخزون).`,
      });
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر ترحيل المحضر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const filteredLogs = useMemo(
    () => (statusFilter === 'all' ? logs : logs.filter((c) => c.status === statusFilter)),
    [logs, statusFilter],
  );

  const columns = useMemo<DataTableColumn<CateringConsumptionLog>[]>(
    () => [
      {
        key: 'num',
        header: 'رقم المحضر',
        sortable: true,
        sortValue: (r) => r.consumptionNumber,
        render: (r) => (
          <div>
            <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
              {r.consumptionNumber}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">{r.consumptionDate}</div>
          </div>
        ),
      },
      {
        key: 'issue',
        header: 'سند الصرف والمستودع',
        render: (r) => (
          <div>
            <div className="font-mono text-xs font-medium text-teal-700 dark:text-teal-400">
              {r.stockIssueNumber}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {r.warehouseNameAr} • {MEAL_TYPE_LABELS[r.mealType]}
            </div>
          </div>
        ),
      },
      {
        key: 'supervisor',
        header: 'المشرف والمستفيدون',
        render: (r) => (
          <div className="text-xs">
            <div className="font-medium text-slate-900 dark:text-slate-100">{r.kitchenSupervisorName}</div>
            <div className="text-slate-500 dark:text-slate-400">{r.traineesFedCount} متدرب</div>
          </div>
        ),
      },
      {
        key: 'totals',
        header: 'المستهلك / المتبقي',
        render: (r) => (
          <div className="tabular-nums text-xs">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              مستهلك: {formatQty(r.totalConsumedBaseQuantity)}
            </div>
            <div className="text-slate-500 dark:text-slate-400">
              متبقي بالمطبخ: {formatQty(r.totalRemainingBaseQuantity)}
            </div>
          </div>
        ),
      },
      {
        key: 'status',
        header: 'الحالة',
        render: (r) => (
          <StatusLabel
            tone={PHASE24_STATUS_META[r.status].tone}
            label={PHASE24_STATUS_META[r.status].label}
          />
        ),
      },
      {
        key: 'actions',
        header: 'إجراءات',
        align: 'end',
        render: (r) => (
          <button
            type="button"
            onClick={() => setDetailDoc(r)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>تفاصيل / إجراء</span>
          </button>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          الاستهلاك الفعلي للمطبخ والرصيد المتبقي
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          يُسجل الاستهلاك الفعلي والمتبقي والهالك مرتبطاً بسند صرف مخزني مرحّل لحساب الفروقات دون خصم مزدوج للمخزون.
        </p>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      ) : null}

      <DataTable
        rows={filteredLogs}
        columns={columns}
        rowKey={(r) => r.id}
        isLoading={loading}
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
        searchPlaceholder="ابحث برقم المحضر أو سند الصرف أو المشرف..."
        searchFilter={(r, q) =>
          r.consumptionNumber.toLowerCase().includes(q) ||
          r.stockIssueNumber.toLowerCase().includes(q) ||
          r.kitchenSupervisorName.toLowerCase().includes(q)
        }
        toolbarExtra={
          canCreate ? (
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>محضر استهلاك فعلي</span>
            </button>
          ) : null
        }
      />

      {/* Modal: Create / Edit */}
      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingDoc ? `تعديل ${editingDoc.consumptionNumber}` : 'تسجيل استهلاك مطبخ فعلي'}
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                سند الصرف المخزني المرحّل
              </label>
              {editingDoc ? (
                <input
                  type="text"
                  disabled
                  value={`${editingDoc.stockIssueNumber} (${editingDoc.warehouseNameAr})`}
                  className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                />
              ) : (
                <select
                  value={stockIssueId}
                  onChange={(e) => {
                    setStockIssueId(e.target.value);
                    populateLinesForIssue(e.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  required
                >
                  <option value="">اختر سند صرف مرحّل...</option>
                  {availableIssues.map((iss) => (
                    <option key={iss.stockIssueId} value={iss.stockIssueId}>
                      {iss.issueNumber} — {iss.warehouseNameAr} ({iss.issueDate})
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">التاريخ</label>
              <input
                type="date"
                value={consumptionDate}
                onChange={(e) => setConsumptionDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الوجبة</label>
              <select
                value={mealType}
                onChange={(e) => setMealType(e.target.value as MealType)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {Object.entries(MEAL_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                مشرف المطبخ
              </label>
              <input
                type="text"
                value={supervisorName}
                onChange={(e) => setSupervisorName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                عدد المتدربين المستفيدين
              </label>
              <input
                type="number"
                min={1}
                value={traineesFedCount}
                onChange={(e) => setTraineesFedCount(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                طلب التموين المرتبط (اختياري)
              </label>
              <select
                value={supplyRequestId}
                onChange={(e) => setSupplyRequestId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">غير محدد</option>
                {requests.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.requestNumber}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                المقرر الغذائي (اختياري)
              </label>
              <select
                value={mealPlanId}
                onChange={(e) => setMealPlanId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">غير محدد</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الدورة (اختياري)</label>
              <select
                value={courseId}
                onChange={(e) => setCourseId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">عام</option>
                {refs.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الدفعة (اختياري)</label>
              <select
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">غير محدد</option>
                {refs.batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">ملاحظات</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          {draftLines.length === 0 ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              لا توجد سندات صرف غذائية مرحّلة متاحة لتسجيل الاستهلاك عليها حالياً.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2">الصنف (المصروف المتاح)</th>
                    <th className="px-3 py-2">المخطط</th>
                    <th className="px-3 py-2">المستهلك فعلياً</th>
                    <th className="px-3 py-2">المتبقي بالمطبخ</th>
                    <th className="px-3 py-2">الهالك</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {draftLines.map((ln) => (
                    <tr key={ln.stockIssueLineId}>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{ln.itemNameAr}</div>
                        <div className="tabular-nums text-slate-500">
                          المتاح: {formatQty(ln.maxAvailable)} {ln.unitNameAr}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          step="0.0001"
                          min="0"
                          value={ln.plannedBaseQuantity}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev.map((x) =>
                                x.stockIssueLineId === ln.stockIssueLineId
                                  ? {...x, plannedBaseQuantity: e.target.value}
                                  : x,
                              ),
                            )
                          }
                          className="w-24 rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          step="0.0001"
                          min="0"
                          value={ln.actualConsumedQuantity}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev.map((x) =>
                                x.stockIssueLineId === ln.stockIssueLineId
                                  ? {...x, actualConsumedQuantity: e.target.value}
                                  : x,
                              ),
                            )
                          }
                          className="w-24 rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          required
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          step="0.0001"
                          min="0"
                          value={ln.remainingBaseQuantity}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev.map((x) =>
                                x.stockIssueLineId === ln.stockIssueLineId
                                  ? {...x, remainingBaseQuantity: e.target.value}
                                  : x,
                              ),
                            )
                          }
                          className="w-24 rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          required
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          step="0.0001"
                          min="0"
                          value={ln.wastageBaseQuantity}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev.map((x) =>
                                x.stockIssueLineId === ln.stockIssueLineId
                                  ? {...x, wastageBaseQuantity: e.target.value}
                                  : x,
                              ),
                            )
                          }
                          className="w-24 rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          required
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingDraft || draftLines.length === 0}
              className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {savingDraft ? 'جارٍ الحفظ...' : 'حفظ المسودة'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Detail & Workflow */}
      <Modal
        isOpen={Boolean(detailDoc)}
        onClose={() => setDetailDoc(null)}
        title={detailDoc ? `محضر الاستهلاك ${detailDoc.consumptionNumber}` : ''}
        maxWidthClass="max-w-4xl"
      >
        {detailDoc ? (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
              <div className="space-y-1">
                <div>
                  <span className="text-slate-500">سند الصرف:</span>{' '}
                  <strong className="font-mono text-slate-900 dark:text-slate-100">
                    {detailDoc.stockIssueNumber}
                  </strong>
                  {' • '}
                  <span className="text-slate-500">المشرف:</span>{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {detailDoc.kitchenSupervisorName}
                  </strong>
                </div>
                <div className="text-slate-500">
                  التاريخ: {detailDoc.consumptionDate} • {MEAL_TYPE_LABELS[detailDoc.mealType]} •{' '}
                  {detailDoc.traineesFedCount} متدرب
                </div>
              </div>
              <StatusLabel
                tone={PHASE24_STATUS_META[detailDoc.status].tone}
                label={PHASE24_STATUS_META[detailDoc.status].label}
              />
            </div>

            {detailDoc.rejectionReason ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                <strong>سبب الرفض:</strong> {detailDoc.rejectionReason}
              </div>
            ) : null}

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2">الصنف</th>
                    <th className="px-3 py-2">المصروف</th>
                    <th className="px-3 py-2">المخطط</th>
                    <th className="px-3 py-2">المستهلك فعلياً</th>
                    <th className="px-3 py-2">المتبقي</th>
                    <th className="px-3 py-2">الهالك</th>
                    <th className="px-3 py-2">الفرق عن المقرر</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailDoc.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                        {l.itemNameAr}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatQty(l.issuedBaseQuantity)} {l.unitNameAr}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {l.plannedBaseQuantity !== null ? formatQty(l.plannedBaseQuantity) : '—'}
                      </td>
                      <td className="px-3 py-2 tabular-nums font-semibold">
                        {formatQty(l.actualConsumedBaseQuantity)} {l.unitNameAr}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{formatQty(l.remainingBaseQuantity)}</td>
                      <td className="px-3 py-2 tabular-nums text-red-600 dark:text-red-400">
                        {formatQty(l.wastageBaseQuantity)}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {l.planVarianceBaseQuantity >= 0 ? (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            وفر +{formatQty(l.planVarianceBaseQuantity)}
                          </span>
                        ) : (
                          <span className="text-red-600 dark:text-red-400">
                            تجاوز {formatQty(l.planVarianceBaseQuantity)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              {(detailDoc.status === 'draft' || detailDoc.status === 'rejected') && canCreate ? (
                <button
                  type="button"
                  onClick={() => {
                    const t = detailDoc;
                    setDetailDoc(null);
                    openEdit(t);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>تعديل المسودة</span>
                </button>
              ) : null}

              {(detailDoc.status === 'draft' || detailDoc.status === 'rejected') && canSubmit ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleSubmit(detailDoc)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>إرسال للاعتماد</span>
                </button>
              ) : null}

              {detailDoc.status === 'pending_approval' && canApprove ? (
                <>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => setRejectOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/50 dark:text-red-400"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    <span>رفض</span>
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy || detailDoc.createdBy === user?.id}
                    onClick={() => void handleApprove(detailDoc)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>اعتماد</span>
                  </button>
                </>
              ) : null}

              {detailDoc.status === 'approved' && canPost ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handlePost(detailDoc)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>ترحيل محضر الاستهلاك</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal isOpen={rejectOpen} onClose={() => setRejectOpen(false)} title="سبب رفض محضر الاستهلاك">
        <form onSubmit={handleReject} className="space-y-4 text-xs">
          <textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="اذكر سبب الرفض..."
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            required
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={actionBusy}
              className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              تأكيد الرفض
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
