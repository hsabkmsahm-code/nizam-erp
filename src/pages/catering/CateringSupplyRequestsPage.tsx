import {
  CheckCircle2,
  Edit3,
  Eye,
  FileOutput,
  Plus,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {cateringService, type Phase24SharedReferences} from '@/src/services/cateringService';
import type {
  CateringMealPlan,
  CateringSupplyRequest,
  ItemUnitConversion,
} from '@/src/types/erp';
import {REQUEST_STATUS_META, formatQty, todayIso} from './cateringLabels';

interface DraftReqLine {
  localId: string;
  itemId: string;
  unitId: string;
  requestedQuantity: string;
  plannedBaseQuantity: string;
  notes: string;
}

function makeEmptyReqLine(idx: number): DraftReqLine {
  return {
    localId: `req-ln-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    itemId: '',
    unitId: '',
    requestedQuantity: '1',
    plannedBaseQuantity: '',
    notes: '',
  };
}

export function CateringSupplyRequestsPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [requests, setRequests] = useState<CateringSupplyRequest[]>([]);
  const [mealPlans, setMealPlans] = useState<CateringMealPlan[]>([]);
  const [conversions, setConversions] = useState<ItemUnitConversion[]>([]);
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
  const [editingDoc, setEditingDoc] = useState<CateringSupplyRequest | null>(null);
  const [requestDate, setRequestDate] = useState(todayIso());
  const [periodFrom, setPeriodFrom] = useState(todayIso());
  const [periodTo, setPeriodTo] = useState(todayIso());
  const [warehouseId, setWarehouseId] = useState('');
  const [mealPlanId, setMealPlanId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [traineesCount, setTraineesCount] = useState('40');
  const [beneficiaryName, setBeneficiaryName] = useState('المطبخ المركزي بالمعسكر');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftReqLine[]>([makeEmptyReqLine(1)]);
  const [savingDraft, setSavingDraft] = useState(false);

  // Detail & Workflow Modals
  const [detailDoc, setDetailDoc] = useState<CateringSupplyRequest | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [issueGenOpen, setIssueGenOpen] = useState(false);
  const [issueDate, setIssueDate] = useState(todayIso());
  const [issueRecipient, setIssueRecipient] = useState('');
  const [issueNotes, setIssueNotes] = useState('');

  const canCreate = hasPermission('catering.requests.create');
  const canSubmit = hasPermission('catering.requests.submit');
  const canApprove = hasPermission('catering.requests.approve');
  const canIssueDraft = hasPermission('catering.requests.issue_draft');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [reqList, shared, planList, convList] = await Promise.all([
        cateringService.fetchSupplyRequests(isDemoMode),
        cateringService.fetchSharedReferences(isDemoMode),
        cateringService.fetchMealPlans(isDemoMode),
        cateringService.fetchUnitConversions(isDemoMode),
      ]);
      setRequests(reqList);
      setRefs(shared);
      setMealPlans(planList);
      setConversions(convList);
      setDetailDoc((prev) => (prev ? reqList.find((r) => r.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل طلبات التموين الغذائي.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const cateringWarehouses = useMemo(
    () =>
      refs.warehouses.filter(
        (w) => w.isActive && (w.warehouseType === 'catering' || w.warehouseType === 'general'),
      ),
    [refs.warehouses],
  );
  const activeItems = useMemo(() => refs.items.filter((i) => i.isActive), [refs.items]);
  const activeUnits = useMemo(() => refs.units.filter((u) => u.isActive), [refs.units]);

  const getUnitsForItem = useCallback(
    (itemId: string) => {
      const item = refs.items.find((i) => i.id === itemId);
      if (!item) return activeUnits;
      const set = new Set(
        conversions.filter((c) => c.itemId === itemId && c.isActive).map((c) => c.fromUnitId),
      );
      set.add(item.baseUnitId);
      return activeUnits.filter((u) => set.has(u.id));
    },
    [activeUnits, conversions, refs.items],
  );

  const openNew = () => {
    setEditingDoc(null);
    setRequestDate(todayIso());
    setPeriodFrom(todayIso());
    setPeriodTo(todayIso());
    setWarehouseId(cateringWarehouses[0]?.id ?? '');
    setMealPlanId('');
    setCourseId('');
    setBatchId('');
    setTraineesCount('40');
    setBeneficiaryName('المطبخ المركزي بالمعسكر');
    setNotes('');
    setLines([makeEmptyReqLine(1)]);
    setEditorOpen(true);
  };

  const openEdit = (doc: CateringSupplyRequest) => {
    setEditingDoc(doc);
    setRequestDate(doc.requestDate);
    setPeriodFrom(doc.periodFrom);
    setPeriodTo(doc.periodTo);
    setWarehouseId(doc.warehouseId);
    setMealPlanId(doc.mealPlanId ?? '');
    setCourseId(doc.courseId ?? '');
    setBatchId(doc.batchId ?? '');
    setTraineesCount(String(doc.traineesCount));
    setBeneficiaryName(doc.beneficiaryName);
    setNotes(doc.notes ?? '');
    setLines(
      doc.lines.map((l, idx) => ({
        localId: `req-ed-${idx}-${l.id}`,
        itemId: l.itemId,
        unitId: l.unitId,
        requestedQuantity: String(l.requestedQuantity),
        plannedBaseQuantity: l.plannedBaseQuantity !== null ? String(l.plannedBaseQuantity) : '',
        notes: l.notes ?? '',
      })),
    );
    setEditorOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!warehouseId || !beneficiaryName.trim()) {
      pushToast({type: 'error', title: 'يجب اختيار المستودع وتحديد الجهة المستفيدة.'});
      return;
    }
    if (lines.some((l) => !l.itemId || !l.unitId || Number(l.requestedQuantity) <= 0)) {
      pushToast({type: 'error', title: 'يرجى تحديد الصنف والوحدة والكمية (> 0) لجميع البنود.'});
      return;
    }
    setSavingDraft(true);
    try {
      await cateringService.saveSupplyRequest(
        isDemoMode,
        {
          requestId: editingDoc?.id,
          requestDate,
          periodFrom,
          periodTo,
          warehouseId,
          mealPlanId: mealPlanId || null,
          courseId: courseId || null,
          batchId: batchId || null,
          traineesCount: Number(traineesCount) || 1,
          beneficiaryName,
          notes,
          lines: lines.map((l) => ({
            itemId: l.itemId,
            unitId: l.unitId,
            requestedQuantity: Number(l.requestedQuantity),
            plannedBaseQuantity: l.plannedBaseQuantity.trim() ? Number(l.plannedBaseQuantity) : null,
            notes: l.notes,
          })),
        },
        user.id,
        user.fullName,
      );
      pushToast({type: 'success', title: 'تم حفظ مسودة طلب التموين بنجاح.'});
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر حفظ طلب التموين.'});
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSubmit = async (doc: CateringSupplyRequest) => {
    setActionBusy(true);
    try {
      await cateringService.submitSupplyRequest(isDemoMode, doc.id);
      pushToast({type: 'success', title: `تم إرسال الطلب ${doc.requestNumber} للاعتماد.`});
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر إرسال الطلب.'});
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprove = async (doc: CateringSupplyRequest) => {
    if (!user) return;
    setActionBusy(true);
    try {
      await cateringService.approveSupplyRequest(isDemoMode, doc.id, user.id, user.fullName);
      pushToast({
        type: 'success',
        title: `تم اعتماد الطلب ${doc.requestNumber}. يمكنك الآن توليد مسودة سند الصرف.`,
      });
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر اعتماد الطلب.'});
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailDoc) return;
    setActionBusy(true);
    try {
      await cateringService.rejectSupplyRequest(isDemoMode, detailDoc.id, rejectReason);
      pushToast({type: 'success', title: 'تم رفض طلب التموين مع توثيق السبب.'});
      setRejectOpen(false);
      setRejectReason('');
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر رفض الطلب.'});
    } finally {
      setActionBusy(false);
    }
  };

  const handleGenerateIssue = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailDoc) return;
    setActionBusy(true);
    try {
      await cateringService.generateStockIssueForRequest(
        isDemoMode,
        detailDoc.id,
        issueDate,
        issueRecipient || detailDoc.beneficiaryName,
        issueNotes,
      );
      pushToast({
        type: 'success',
        title:
          'تم إنشاء مسودة سند صرف مخزني مرتبطة بالطلب دون خصم الرصيد حتى يتم اعتماده وترحيله من المستودعات.',
      });
      setIssueGenOpen(false);
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر توليد سند الصرف.'});
    } finally {
      setActionBusy(false);
    }
  };

  const filteredRequests = useMemo(
    () =>
      statusFilter === 'all' ? requests : requests.filter((r) => r.status === statusFilter),
    [requests, statusFilter],
  );

  const columns = useMemo<DataTableColumn<CateringSupplyRequest>[]>(
    () => [
      {
        key: 'requestNumber',
        header: 'رقم الطلب',
        sortable: true,
        sortValue: (r) => r.requestNumber,
        render: (r) => (
          <div>
            <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
              {r.requestNumber}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">{r.requestDate}</div>
          </div>
        ),
      },
      {
        key: 'beneficiary',
        header: 'الجهة المستفيدة والمستودع',
        render: (r) => (
          <div>
            <div className="font-medium text-slate-900 dark:text-slate-100">{r.beneficiaryName}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {r.warehouseNameAr} • {r.traineesCount} متدرب
            </div>
          </div>
        ),
      },
      {
        key: 'period',
        header: 'فترة التغطية',
        render: (r) => (
          <span className="tabular-nums text-xs text-slate-600 dark:text-slate-400">
            {r.periodFrom} ← {r.periodTo}
          </span>
        ),
      },
      {
        key: 'total',
        header: 'إجمالي الكمية الأساسية',
        sortable: true,
        sortValue: (r) => r.totalRequestedBaseQuantity,
        render: (r) => (
          <span className="tabular-nums text-xs font-semibold">
            {formatQty(r.totalRequestedBaseQuantity)}
          </span>
        ),
      },
      {
        key: 'issue',
        header: 'سند الصرف المرتبط',
        render: (r) =>
          r.linkedStockIssueNumber ? (
            <div className="text-xs">
              <div className="font-mono font-medium text-teal-700 dark:text-teal-400">
                {r.linkedStockIssueNumber}
              </div>
              <div className="text-slate-500 dark:text-slate-400">
                {r.linkedStockIssueStatus === 'posted' ? 'مرحّل ومخصوم' : 'قيد الإجراء بالمستودع'}
              </div>
            </div>
          ) : (
            <span className="text-xs text-slate-400">لم يصدر بعد</span>
          ),
      },
      {
        key: 'status',
        header: 'الحالة',
        render: (r) => (
          <StatusLabel
            tone={REQUEST_STATUS_META[r.status].tone}
            label={REQUEST_STATUS_META[r.status].label}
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
            <span>عرض / إجراء</span>
          </button>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            طلبات التموين الغذائي للمطبخ
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            طلب التموين يُنشأ ويُعتمد أولاً ثم يُولَّد عنه سند صرف مخزني بحالة مسودة لضمان عدم الخصم التلقائي دون اعتماد المستودع.
          </p>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      ) : null}

      <DataTable
        rows={filteredRequests}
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
          {value: 'rejected', label: 'مرفوض'},
        ]}
        searchPlaceholder="ابحث برقم الطلب أو المستودع أو الجهة المستفيدة..."
        searchFilter={(r, q) =>
          r.requestNumber.toLowerCase().includes(q) ||
          r.beneficiaryName.toLowerCase().includes(q) ||
          r.warehouseNameAr.toLowerCase().includes(q)
        }
        toolbarExtra={
          canCreate ? (
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>طلب تموين جديد</span>
            </button>
          ) : null
        }
      />

      {/* Modal: Create / Edit Request */}
      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingDoc ? `تعديل الطلب ${editingDoc.requestNumber}` : 'إنشاء مسودة طلب تموين غذائي'}
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">تاريخ الطلب</label>
              <input
                type="date"
                value={requestDate}
                onChange={(e) => setRequestDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الفترة من</label>
              <input
                type="date"
                value={periodFrom}
                onChange={(e) => setPeriodFrom(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الفترة إلى</label>
              <input
                type="date"
                value={periodTo}
                onChange={(e) => setPeriodTo(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">عدد المتدربين</label>
              <input
                type="number"
                min={1}
                value={traineesCount}
                onChange={(e) => setTraineesCount(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                المستودع المصدر
              </label>
              <select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              >
                <option value="">اختر المستودع...</option>
                {cateringWarehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                الجهة المستفيدة (المطبخ)
              </label>
              <input
                type="text"
                value={beneficiaryName}
                onChange={(e) => setBeneficiaryName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                المقرر المرجعي (اختياري)
              </label>
              <select
                value={mealPlanId}
                onChange={(e) => setMealPlanId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">طلب يدوي مباشر</option>
                {mealPlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.planNumber} — {p.title}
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

          <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 dark:text-slate-100">الأصناف المطلوبة</span>
              <button
                type="button"
                onClick={() => setLines((prev) => [...prev, makeEmptyReqLine(prev.length + 1)])}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة صنف</span>
              </button>
            </div>

            {lines.map((ln) => {
              const allowedUnits = getUnitsForItem(ln.itemId);
              return (
                <div
                  key={ln.localId}
                  className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="sm:col-span-4">
                    <select
                      value={ln.itemId}
                      onChange={(e) => {
                        const newItemId = e.target.value;
                        const item = refs.items.find((i) => i.id === newItemId);
                        setLines((prev) =>
                          prev.map((x) =>
                            x.localId === ln.localId
                              ? {...x, itemId: newItemId, unitId: item?.baseUnitId ?? ''}
                              : x,
                          ),
                        );
                      }}
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      required
                    >
                      <option value="">اختر الصنف...</option>
                      {activeItems.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.nameAr}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <select
                      value={ln.unitId}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((x) => (x.localId === ln.localId ? {...x, unitId: e.target.value} : x)),
                        )
                      }
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      required
                    >
                      <option value="">الوحدة...</option>
                      {allowedUnits.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.nameAr}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <input
                      type="number"
                      step="0.0001"
                      min="0.0001"
                      value={ln.requestedQuantity}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((x) =>
                            x.localId === ln.localId ? {...x, requestedQuantity: e.target.value} : x,
                          ),
                        )
                      }
                      placeholder="الكمية"
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      required
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <input
                      type="number"
                      step="0.0001"
                      min="0"
                      value={ln.plannedBaseQuantity}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((x) =>
                            x.localId === ln.localId
                              ? {...x, plannedBaseQuantity: e.target.value}
                              : x,
                          ),
                        )
                      }
                      placeholder="المخطط (أساسي)"
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="flex items-center justify-end sm:col-span-1">
                    {lines.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((x) => x.localId !== ln.localId))}
                        className="rounded-md p-1.5 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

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
              disabled={savingDraft}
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
        title={detailDoc ? `تفاصيل طلب التموين ${detailDoc.requestNumber}` : ''}
        maxWidthClass="max-w-3xl"
      >
        {detailDoc ? (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
              <div className="space-y-1">
                <div>
                  <span className="text-slate-500">المستودع:</span>{' '}
                  <strong className="text-slate-900 dark:text-slate-100">{detailDoc.warehouseNameAr}</strong>
                  {' • '}
                  <span className="text-slate-500">الجهة:</span>{' '}
                  <strong className="text-slate-900 dark:text-slate-100">{detailDoc.beneficiaryName}</strong>
                </div>
                <div className="text-slate-500">
                  المنشئ: {detailDoc.createdByName}
                  {detailDoc.approvedByName ? ` • المعتمد: ${detailDoc.approvedByName}` : ''}
                </div>
              </div>
              <StatusLabel
                tone={REQUEST_STATUS_META[detailDoc.status].tone}
                label={REQUEST_STATUS_META[detailDoc.status].label}
              />
            </div>

            {detailDoc.rejectionReason ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                <strong>سبب الرفض:</strong> {detailDoc.rejectionReason}
              </div>
            ) : null}

            {detailDoc.linkedStockIssueNumber ? (
              <div className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-teal-800 dark:border-teal-900/50 dark:bg-teal-950/30 dark:text-teal-300">
                مرتبط بسند الصرف المخزني رقم:{' '}
                <strong className="font-mono">{detailDoc.linkedStockIssueNumber}</strong> (الحالة:{' '}
                {detailDoc.linkedStockIssueStatus})
              </div>
            ) : null}

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2">الصنف</th>
                    <th className="px-3 py-2">الكمية المطلوبة</th>
                    <th className="px-3 py-2">المعادل بالأساسية</th>
                    <th className="px-3 py-2">المخطط بالمقرر</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailDoc.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                        {l.itemNameAr} <span className="font-mono text-slate-400">({l.itemCode})</span>
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatQty(l.requestedQuantity)} {l.unitNameAr}
                      </td>
                      <td className="px-3 py-2 tabular-nums font-semibold">
                        {formatQty(l.requestedBaseQuantity)} {l.baseUnitNameAr}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-slate-500">
                        {l.plannedBaseQuantity !== null
                          ? `${formatQty(l.plannedBaseQuantity)} ${l.baseUnitNameAr}`
                          : '—'}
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
                    const target = detailDoc;
                    setDetailDoc(null);
                    openEdit(target);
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
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/30"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    <span>رفض</span>
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy || detailDoc.createdBy === user?.id}
                    title={
                      detailDoc.createdBy === user?.id
                        ? 'فصل المهام: لا يمكن لمنشئ الطلب اعتماده بنفسه'
                        : undefined
                    }
                    onClick={() => void handleApprove(detailDoc)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>اعتماد الطلب</span>
                  </button>
                </>
              ) : null}

              {detailDoc.status === 'approved' && !detailDoc.linkedStockIssueId && canIssueDraft ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => {
                    setIssueDate(todayIso());
                    setIssueRecipient(detailDoc.beneficiaryName);
                    setIssueNotes('');
                    setIssueGenOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <FileOutput className="h-3.5 w-3.5" />
                  <span>إنشاء مسودة سند صرف مخزني</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Modal: Reject Reason */}
      <Modal isOpen={rejectOpen} onClose={() => setRejectOpen(false)} title="سبب رفض طلب التموين">
        <form onSubmit={handleReject} className="space-y-4 text-xs">
          <textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="اذكر سبب الرفض بوضوح ليتمكن مقدم الطلب من تعديله..."
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            required
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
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

      {/* Modal: Generate Draft Stock Issue */}
      <Modal
        isOpen={issueGenOpen}
        onClose={() => setIssueGenOpen(false)}
        title="توليد مسودة سند صرف مخزني للطلب"
      >
        <form onSubmit={handleGenerateIssue} className="space-y-4 text-xs">
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            تنبيه: سيتم إنشاء سند الصرف بحالة <strong>مسودة</strong> في إدارة المستودعات، ولن يتم خصم الأرصدة المخزنية إلا بعد مراجعته واعتماده وترحيله من المستودعات.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">تاريخ الصرف</label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">اسم المستلم</label>
              <input
                type="text"
                value={issueRecipient}
                onChange={(e) => setIssueRecipient(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">ملاحظات الصرف</label>
            <input
              type="text"
              value={issueNotes}
              onChange={(e) => setIssueNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIssueGenOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={actionBusy}
              className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {actionBusy ? 'جارٍ التوليد...' : 'توليد المسودة'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
