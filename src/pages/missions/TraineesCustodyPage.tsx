import {CheckCircle2, Edit3, Eye, Lock, Plus} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {FilterTabs} from '@/src/components/ui/FilterTabs';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {missionsService} from '@/src/services/missionsService';
import type {
  CustodyClearanceStatus,
  Trainee,
  TraineeCustodyItem,
  TraineeCustodyLedgerEntry,
  TraineeStatusOption,
  TrainingBatch,
  TrainingCourse,
} from '@/src/types/erp';

const CLEARANCE_LABELS: Record<
  CustodyClearanceStatus,
  {label: string; tone: 'neutral' | 'success' | 'warning' | 'error'}
> = {
  open: {label: 'في العهدة', tone: 'warning'},
  partial_return: {label: 'مسترد جزئياً', tone: 'warning'},
  fully_returned: {label: 'مسترد بالكامل', tone: 'success'},
  not_returned: {label: 'غير مسترد (بمبرر)', tone: 'error'},
  consumable_exempt: {label: 'مستهلك (معفى)', tone: 'neutral'},
  closed: {label: 'مغلق نهائياً', tone: 'success'},
};

const LEDGER_EVENT_LABELS: Record<TraineeCustodyLedgerEntry['eventType'], string> = {
  delivery: 'تسليم شخصي',
  exchange_return: 'إرجاع ضمن استبدال',
  exchange_issue: 'استبدال بقطعة جديدة',
  return: 'استرجاع وإخلاء',
  damage: 'تلف موثق',
  loss: 'فقدان موثق',
  non_return_recorded: 'تسجيل مبرر عدم الإرجاع',
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatQty(v: number): string {
  return v.toLocaleString('en-US', {maximumFractionDigits: 4});
}

export function TraineesCustodyPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [courses, setCourses] = useState<TrainingCourse[]>([]);
  const [batches, setBatches] = useState<TrainingBatch[]>([]);
  const [statuses, setStatuses] = useState<TraineeStatusOption[]>([]);
  const [custodyItems, setCustodyItems] = useState<TraineeCustodyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState('all');
  const [batchFilter, setBatchFilter] = useState('all');

  // Create / Edit Trainee Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTrainee, setEditingTrainee] = useState<Trainee | null>(null);
  const [traineeNumber, setTraineeNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [courseId, setCourseId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [enrollmentDate, setEnrollmentDate] = useState(todayIso());
  const [statusCode, setStatusCode] = useState('active');
  const [adminNotes, setAdminNotes] = useState('');
  const [savingTrainee, setSavingTrainee] = useState(false);

  // Custody Card Modal
  const [selectedTrainee, setSelectedTrainee] = useState<Trainee | null>(null);
  const [cardTab, setCardTab] = useState<'positions' | 'history'>('positions');
  const [historyRows, setHistoryRows] = useState<TraineeCustodyLedgerEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [closureNotes, setClosureNotes] = useState('');
  const [closingCustody, setClosingCustody] = useState(false);

  const canManageTrainees = hasPermission('missions.trainees.manage');
  const canCloseCustody = hasPermission('missions.custody.close');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tList, cList, bList, stList, custList] = await Promise.all([
        missionsService.fetchTrainees(isDemoMode),
        missionsService.fetchCourses(isDemoMode),
        missionsService.fetchBatches(isDemoMode),
        missionsService.fetchTraineeStatuses(isDemoMode),
        missionsService.fetchCustodyItems(isDemoMode),
      ]);
      setTrainees(tList);
      setCourses(cList);
      setBatches(bList);
      setStatuses(stList);
      setCustodyItems(custList);
      setSelectedTrainee((prev) => (prev ? tList.find((t) => t.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل سجل المتدربين.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const batchesForSelectedCourse = useMemo(
    () => batches.filter((b) => !courseId || b.courseId === courseId),
    [batches, courseId],
  );

  const openCreateTrainee = () => {
    if (courses.length === 0 || batches.length === 0) {
      pushToast({
        type: 'warning',
        title: 'أضف دورة ودفعة أولاً',
        description: 'يتطلب تسجيل المتدرب وجود دورة ودفعة تدريبية.',
      });
      return;
    }
    const firstCourse = courses[0];
    const matchingBatch = batches.find((b) => b.courseId === firstCourse.id) ?? batches[0];
    setEditingTrainee(null);
    setTraineeNumber('');
    setFullName('');
    setCourseId(matchingBatch.courseId);
    setBatchId(matchingBatch.id);
    setEnrollmentDate(todayIso());
    setStatusCode(statuses[0]?.code || 'active');
    setAdminNotes('');
    setEditorOpen(true);
  };

  const openEditTrainee = (t: Trainee) => {
    setEditingTrainee(t);
    setTraineeNumber(t.traineeNumber);
    setFullName(t.fullName);
    setCourseId(t.courseId);
    setBatchId(t.batchId);
    setEnrollmentDate(t.enrollmentDate);
    setStatusCode(t.statusCode);
    setAdminNotes(t.adminNotes || '');
    setEditorOpen(true);
  };

  const handleSaveTrainee = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingTrainee(true);
    try {
      await missionsService.saveTrainee(
        isDemoMode,
        {
          id: editingTrainee?.id,
          traineeNumber,
          fullName,
          courseId,
          batchId,
          enrollmentDate,
          statusCode,
          adminNotes,
        },
        user.id,
        user.fullName,
      );
      pushToast({
        type: 'success',
        title: editingTrainee ? 'تم تحديث بيانات المتدرب' : 'تم تسجيل المتدرب بنجاح',
      });
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ بيانات المتدرب',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingTrainee(false);
    }
  };

  const openCustodyCard = async (t: Trainee) => {
    setSelectedTrainee(t);
    setCardTab('positions');
    setClosureNotes('');
    setLoadingHistory(true);
    try {
      const history = await missionsService.getTraineeCustodyHistory(isDemoMode, t.id);
      setHistoryRows(history);
    } catch (err) {
      setHistoryRows([]);
      pushToast({
        type: 'error',
        title: 'تعذر تحميل السجل التاريخي للعهدة',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleCloseCustody = async () => {
    if (!selectedTrainee) return;
    setClosingCustody(true);
    try {
      await missionsService.closeTraineeCustody(isDemoMode, selectedTrainee.id, closureNotes);
      pushToast({
        type: 'success',
        title: `تم إغلاق عهدة المتدرب ${selectedTrainee.fullName}`,
        description: 'تم الاحتفاظ بالسجل التاريخي الكامل للعهدة للأرشفة والمراجعة.',
      });
      setClosureNotes('');
      await loadData();
      const history = await missionsService.getTraineeCustodyHistory(isDemoMode, selectedTrainee.id);
      setHistoryRows(history);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر إغلاق العهدة',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setClosingCustody(false);
    }
  };

  const selectedTraineeCustody = useMemo(
    () => (selectedTrainee ? custodyItems.filter((c) => c.traineeId === selectedTrainee.id) : []),
    [custodyItems, selectedTrainee],
  );

  const unresolvedReturnableCount = useMemo(
    () =>
      selectedTraineeCustody.filter(
        (c) =>
          c.custodyKind === 'returnable' &&
          c.remainingQuantity > 0 &&
          !(c.clearanceStatus === 'not_returned' && c.nonReturnReason),
      ).length,
    [selectedTraineeCustody],
  );

  const custodySummaryByTrainee = useMemo(() => {
    const map = new Map<string, {openReturnable: number; totalRows: number}>();
    for (const c of custodyItems) {
      const cur = map.get(c.traineeId) ?? {openReturnable: 0, totalRows: 0};
      cur.totalRows += 1;
      if (c.custodyKind === 'returnable' && c.remainingQuantity > 0) {
        cur.openReturnable += c.remainingQuantity;
      }
      map.set(c.traineeId, cur);
    }
    return map;
  }, [custodyItems]);

  const filteredTrainees = useMemo(
    () =>
      trainees.filter((t) => {
        if (statusFilter !== 'all' && t.statusCode !== statusFilter) return false;
        if (batchFilter !== 'all' && t.batchId !== batchFilter) return false;
        return true;
      }),
    [batchFilter, statusFilter, trainees],
  );

  const columns: DataTableColumn<Trainee>[] = [
    {
      key: 'traineeNumber',
      header: 'الرقم التدريبي',
      sortable: true,
      sortValue: (r) => r.traineeNumber,
      render: (r) => <span className="font-mono text-xs font-semibold">{r.traineeNumber}</span>,
    },
    {
      key: 'fullName',
      header: 'اسم المتدرب',
      sortable: true,
      sortValue: (r) => r.fullName,
      render: (r) => (
        <div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{r.fullName}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            تاريخ الالتحاق: <span className="font-mono">{r.enrollmentDate}</span>
          </p>
        </div>
      ),
    },
    {
      key: 'batch',
      header: 'الدورة والدفعة',
      render: (r) => (
        <div>
          <p className="text-xs font-medium text-slate-800 dark:text-slate-200">{r.batchNameAr}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{r.courseNameAr}</p>
        </div>
      ),
    },
    {
      key: 'custody',
      header: 'العهدة القائمة',
      align: 'end',
      render: (r) => {
        const stats = custodySummaryByTrainee.get(r.id) ?? {openReturnable: 0, totalRows: 0};
        return (
          <div className="font-mono text-xs tabular-nums">
            <p className="font-semibold text-slate-900 dark:text-slate-100">
              {formatQty(stats.openReturnable)} مسترجعة مفتوحة
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{stats.totalRows} بنود مسجلة</p>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'حالة المتدرب / العهدة',
      render: (r) => (
        <div className="flex flex-col gap-1">
          <StatusLabel
            tone={
              r.statusCode === 'active'
                ? 'success'
                : r.statusCode === 'withdrawn' || r.statusCode === 'suspended'
                  ? 'error'
                  : 'neutral'
            }
            label={r.statusNameAr}
          />
          {r.custodyClosed ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              <Lock className="h-3 w-3" />
              <span>العهدة مغلقة</span>
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'الإجراءات',
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void openCustodyCard(r)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>بطاقة العهدة</span>
          </button>
          {canManageTrainees ? (
            <button
              type="button"
              onClick={() => openEditTrainee(r)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>تعديل</span>
            </button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            سجل المتدربين وبطاقات العهد الشخصية
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            بيانات إدارية وتموينية للمتدربين مع بطاقة عهدة كاملة تبقى محفوظة بعد التخرج أو الانسحاب.
          </p>
        </div>

        {canManageTrainees ? (
          <button
            type="button"
            onClick={openCreateTrainee}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Plus className="h-4 w-4" />
            <span>متدرب جديد</span>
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

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
            الدفعة التدريبية
          </label>
          <select
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="all">جميع الدفعات</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} — {b.nameAr}
              </option>
            ))}
          </select>
        </div>
      </div>

      <DataTable
        rows={filteredTrainees}
        columns={columns}
        rowKey={(r) => r.id}
        isLoading={loading}
        searchPlaceholder="ابحث بالرقم التدريبي أو اسم المتدرب أو الدفعة..."
        searchFilter={(r, q) =>
          r.traineeNumber.toLowerCase().includes(q) ||
          r.fullName.toLowerCase().includes(q) ||
          r.batchNameAr.toLowerCase().includes(q) ||
          r.courseNameAr.toLowerCase().includes(q)
        }
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        filterOptions={[
          {value: 'all', label: 'الكل'},
          ...statuses.map((s) => ({value: s.code, label: s.nameAr})),
        ]}
        emptyTitle="لا يوجد متدربون مسجلون"
        emptyDescription="أضف المتدربين وربطهم بالدورات والدفعات للبدء بتوثيق تسليم المهمات."
      />

      {/* Add / Edit Trainee Modal */}
      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingTrainee ? `تعديل بيانات ${editingTrainee.fullName}` : 'تسجيل متدرب جديد'}
        description="تقتصر البيانات على المعلومات الإدارية اللازمة لإدارة الإمداد والعهد الشخصية."
      >
        <form onSubmit={handleSaveTrainee} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الرقم التدريبي
              </label>
              <input
                type="text"
                dir="ltr"
                value={traineeNumber}
                onChange={(e) => setTraineeNumber(e.target.value)}
                required
                placeholder="TRN-47-001"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الاسم الكامل
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الدورة التدريبية
              </label>
              <select
                value={courseId}
                onChange={(e) => {
                  const nextCourseId = e.target.value;
                  setCourseId(nextCourseId);
                  const firstBatch = batches.find((b) => b.courseId === nextCourseId);
                  if (firstBatch) setBatchId(firstBatch.id);
                }}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الدفعة
              </label>
              <select
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {batchesForSelectedCourse.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.nameAr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاريخ الالتحاق
              </label>
              <input
                type="date"
                dir="ltr"
                value={enrollmentDate}
                onChange={(e) => setEnrollmentDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الحالة
              </label>
              <select
                value={statusCode}
                onChange={(e) => setStatusCode(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {statuses.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.nameAr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              ملاحظات إدارية (اختياري)
            </label>
            <input
              type="text"
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
              placeholder="مثال: مقاس البدلة M / الحذاء 42"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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
              disabled={savingTrainee}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
            >
              {savingTrainee ? 'جارٍ الحفظ...' : 'حفظ البيانات'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Trainee Custody Card Modal */}
      <Modal
        isOpen={Boolean(selectedTrainee)}
        onClose={() => setSelectedTrainee(null)}
        maxWidthClass="max-w-5xl"
        title={selectedTrainee ? `بطاقة العهدة الشخصية: ${selectedTrainee.fullName}` : ''}
        description={
          selectedTrainee
            ? `${selectedTrainee.traineeNumber} · ${selectedTrainee.courseNameAr} · ${selectedTrainee.batchNameAr}`
            : ''
        }
      >
        {selectedTrainee ? (
          <div className="space-y-5">
            <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <p className="text-slate-500 dark:text-slate-400">الحالة التدريبية</p>
                <p className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {selectedTrainee.statusNameAr}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">حالة إخلاء العهدة</p>
                <div className="mt-1">
                  <StatusLabel
                    tone={selectedTrainee.custodyClosed ? 'success' : 'warning'}
                    label={selectedTrainee.custodyClosed ? 'مغلقة نهائياً' : 'مفتوحة'}
                  />
                </div>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">بنود مسترجعة قيد الذمة</p>
                <p className="mt-1 font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {unresolvedReturnableCount}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">تاريخ الإغلاق</p>
                <p className="mt-1 font-mono text-slate-900 dark:text-slate-100">
                  {selectedTrainee.custodyClosedAt ? selectedTrainee.custodyClosedAt.slice(0, 10) : '—'}
                </p>
              </div>
            </div>

            <FilterTabs<'positions' | 'history'>
              ariaLabel="تفاصيل عهدة المتدرب"
              variant="underline"
              value={cardTab}
              onChange={setCardTab}
              options={[
                {value: 'positions', label: `أرصدة العهدة الحالية (${selectedTraineeCustody.length})`},
                {value: 'history', label: `السجل التاريخي غير القابل للتعديل (${historyRows.length})`},
              ]}
            />

            {cardTab === 'positions' ? (
              selectedTraineeCustody.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  لم تُسلم أي مهمات لهذا المتدرب حتى الآن.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                        <th className="px-3 py-2.5">الصنف</th>
                        <th className="px-3 py-2.5">المقاس / النوع</th>
                        <th className="px-3 py-2.5">التصنيف</th>
                        <th className="px-3 py-2.5">المسلم</th>
                        <th className="px-3 py-2.5">المرتجع</th>
                        <th className="px-3 py-2.5">المستبدل</th>
                        <th className="px-3 py-2.5">التالف / المفقود</th>
                        <th className="px-3 py-2.5">المتبقي</th>
                        <th className="px-3 py-2.5">الإخلاء</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {selectedTraineeCustody.map((c) => (
                        <tr key={c.id}>
                          <td className="px-3 py-2.5">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {c.itemNameAr}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500">{c.itemCode}</p>
                          </td>
                          <td className="px-3 py-2.5">{c.variantLabel || '—'}</td>
                          <td className="px-3 py-2.5">
                            {c.custodyKind === 'returnable' ? 'مستردة' : 'مستهلكة'}
                          </td>
                          <td className="px-3 py-2.5 font-mono tabular-nums">{formatQty(c.originalQuantity)}</td>
                          <td className="px-3 py-2.5 font-mono tabular-nums">{formatQty(c.returnedQuantity)}</td>
                          <td className="px-3 py-2.5 font-mono tabular-nums">
                            {formatQty(c.exchangedOutQuantity)}
                          </td>
                          <td className="px-3 py-2.5 font-mono tabular-nums">
                            {formatQty(c.damagedQuantity)} / {formatQty(c.lostQuantity)}
                          </td>
                          <td className="px-3 py-2.5 font-mono font-bold tabular-nums">
                            {formatQty(c.remainingQuantity)} {c.unitNameAr}
                          </td>
                          <td className="px-3 py-2.5">
                            <StatusLabel
                              tone={CLEARANCE_LABELS[c.clearanceStatus].tone}
                              label={CLEARANCE_LABELS[c.clearanceStatus].label}
                            />
                            {c.nonReturnReason ? (
                              <p className="mt-0.5 text-[11px] text-slate-500">{c.nonReturnReason}</p>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : loadingHistory ? (
              <p className="py-8 text-center text-xs text-slate-500">جارٍ تحميل السجل التاريخي...</p>
            ) : historyRows.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">لا توجد حركات تاريخية مسجلة.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-right text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      <th className="px-3 py-2.5">رقم القيد</th>
                      <th className="px-3 py-2.5">التاريخ</th>
                      <th className="px-3 py-2.5">الحدث</th>
                      <th className="px-3 py-2.5">المرجع</th>
                      <th className="px-3 py-2.5">الصنف</th>
                      <th className="px-3 py-2.5">الكمية / الأثر</th>
                      <th className="px-3 py-2.5">المسؤول</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {historyRows.map((h) => (
                      <tr key={h.ledgerId}>
                        <td className="px-3 py-2.5 font-mono text-[11px]">{h.entryNumber}</td>
                        <td className="px-3 py-2.5 font-mono">{h.eventDate}</td>
                        <td className="px-3 py-2.5 font-semibold">
                          {LEDGER_EVENT_LABELS[h.eventType]}
                        </td>
                        <td className="px-3 py-2.5 font-mono">{h.documentNumber}</td>
                        <td className="px-3 py-2.5">
                          {h.itemNameAr} {h.variantLabel ? `(${h.variantLabel})` : ''}
                        </td>
                        <td className="px-3 py-2.5 font-mono font-semibold tabular-nums">
                          {h.signedCustodyDelta >= 0 ? `+${formatQty(h.signedCustodyDelta)}` : formatQty(h.signedCustodyDelta)}{' '}
                          {h.unitNameAr}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">
                          {h.createdByName}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!selectedTrainee.custodyClosed && canCloseCustody ? (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      إغلاق عهدة المتدرب وإصدار براءة الذمة المخزنية
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {unresolvedReturnableCount > 0
                        ? `لا يمكن الإغلاق حالياً لوجود (${unresolvedReturnableCount}) بنود مستردة لم تُصفَّ عبر محاضر الاسترجاع أو عدم الإرجاع المبرر.`
                        : 'جميع البنود المستردة مصفّاة وجاهزة لإغلاق العهدة نهائياً.'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={closureNotes}
                    onChange={(e) => setClosureNotes(e.target.value)}
                    placeholder="ملاحظات إغلاق العهدة (اختياري)..."
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={closingCustody || unresolvedReturnableCount > 0}
                    onClick={() => void handleCloseCustody()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-teal-600"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{closingCustody ? 'جارٍ الإغلاق...' : 'إغلاق العهدة نهائياً'}</span>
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
