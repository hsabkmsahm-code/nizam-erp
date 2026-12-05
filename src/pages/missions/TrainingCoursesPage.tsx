import {Edit3, GraduationCap, Layers, Plus} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {FilterTabs} from '@/src/components/ui/FilterTabs';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {missionsService} from '@/src/services/missionsService';
import type {
  TrainingBatch,
  TrainingBatchStatus,
  TrainingCourse,
  TrainingCourseStatus,
} from '@/src/types/erp';

const COURSE_STATUS_META: Record<
  TrainingCourseStatus,
  {label: string; tone: 'neutral' | 'success' | 'warning' | 'error'}
> = {
  planned: {label: 'مخططة', tone: 'neutral'},
  active: {label: 'نشطة', tone: 'success'},
  completed: {label: 'مكتملة', tone: 'neutral'},
  cancelled: {label: 'ملغاة', tone: 'error'},
};

const BATCH_STATUS_META: Record<
  TrainingBatchStatus,
  {label: string; tone: 'neutral' | 'success' | 'warning' | 'error'}
> = {
  planned: {label: 'مخططة', tone: 'neutral'},
  open: {label: 'مفتوحة للتسجيل', tone: 'success'},
  in_training: {label: 'قيد التدريب', tone: 'warning'},
  closed: {label: 'مغلقة', tone: 'neutral'},
  cancelled: {label: 'ملغاة', tone: 'error'},
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function TrainingCoursesPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [activeTab, setActiveTab] = useState<'courses' | 'batches'>('courses');
  const [courses, setCourses] = useState<TrainingCourse[]>([]);
  const [batches, setBatches] = useState<TrainingBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [courseStatusFilter, setCourseStatusFilter] = useState('all');
  const [batchStatusFilter, setBatchStatusFilter] = useState('all');

  // Course modal
  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<TrainingCourse | null>(null);
  const [cCode, setCCode] = useState('');
  const [cNameAr, setCNameAr] = useState('');
  const [cDescription, setCDescription] = useState('');
  const [cStartDate, setCStartDate] = useState(todayIso());
  const [cEndDate, setCEndDate] = useState('');
  const [cStatus, setCStatus] = useState<TrainingCourseStatus>('planned');
  const [savingCourse, setSavingCourse] = useState(false);

  // Batch modal
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [editingBatch, setEditingBatch] = useState<TrainingBatch | null>(null);
  const [bCourseId, setBCourseId] = useState('');
  const [bCode, setBCode] = useState('');
  const [bNameAr, setBNameAr] = useState('');
  const [bStartDate, setBStartDate] = useState(todayIso());
  const [bEndDate, setBEndDate] = useState('');
  const [bTargetCount, setBTargetCount] = useState('30');
  const [bStatus, setBStatus] = useState<TrainingBatchStatus>('open');
  const [bNotes, setBNotes] = useState('');
  const [savingBatch, setSavingBatch] = useState(false);

  const canManageCourses = hasPermission('missions.courses.manage');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cList, bList] = await Promise.all([
        missionsService.fetchCourses(isDemoMode),
        missionsService.fetchBatches(isDemoMode),
      ]);
      setCourses(cList);
      setBatches(bList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الدورات والدفعات.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openNewCourse = () => {
    setEditingCourse(null);
    setCCode('');
    setCNameAr('');
    setCDescription('');
    setCStartDate(todayIso());
    setCEndDate('');
    setCStatus('active');
    setCourseModalOpen(true);
  };

  const openEditCourse = (c: TrainingCourse) => {
    setEditingCourse(c);
    setCCode(c.code);
    setCNameAr(c.nameAr);
    setCDescription(c.description || '');
    setCStartDate(c.startDate);
    setCEndDate(c.endDate || '');
    setCStatus(c.status);
    setCourseModalOpen(true);
  };

  const handleSaveCourse = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingCourse(true);
    try {
      await missionsService.saveCourse(
        isDemoMode,
        {
          id: editingCourse?.id,
          code: cCode,
          nameAr: cNameAr,
          description: cDescription,
          startDate: cStartDate,
          endDate: cEndDate || undefined,
          status: cStatus,
        },
        user.id,
        user.fullName,
      );
      pushToast({
        type: 'success',
        title: editingCourse ? 'تم تحديث الدورة التدريبية' : 'تم إنشاء الدورة التدريبية',
      });
      setCourseModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ الدورة',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingCourse(false);
    }
  };

  const openNewBatch = () => {
    if (courses.length === 0) {
      pushToast({type: 'warning', title: 'أضف دورة تدريبية أولاً قبل إنشاء دفعة.'});
      return;
    }
    setEditingBatch(null);
    setBCourseId(courses[0].id);
    setBCode('');
    setBNameAr('');
    setBStartDate(todayIso());
    setBEndDate('');
    setBTargetCount('30');
    setBStatus('open');
    setBNotes('');
    setBatchModalOpen(true);
  };

  const openEditBatch = (b: TrainingBatch) => {
    setEditingBatch(b);
    setBCourseId(b.courseId);
    setBCode(b.code);
    setBNameAr(b.nameAr);
    setBStartDate(b.startDate);
    setBEndDate(b.endDate || '');
    setBTargetCount(String(b.targetTraineesCount));
    setBStatus(b.status);
    setBNotes(b.notes || '');
    setBatchModalOpen(true);
  };

  const handleSaveBatch = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const targetNum = Math.max(0, Math.trunc(Number(bTargetCount) || 0));
    setSavingBatch(true);
    try {
      await missionsService.saveBatch(
        isDemoMode,
        {
          id: editingBatch?.id,
          courseId: bCourseId,
          code: bCode,
          nameAr: bNameAr,
          startDate: bStartDate,
          endDate: bEndDate || undefined,
          targetTraineesCount: targetNum,
          status: bStatus,
          notes: bNotes,
        },
        user.id,
        user.fullName,
      );
      pushToast({
        type: 'success',
        title: editingBatch ? 'تم تحديث الدفعة التدريبية' : 'تم إنشاء الدفعة التدريبية',
      });
      setBatchModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ الدفعة',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingBatch(false);
    }
  };

  const filteredCourses = useMemo(
    () => (courseStatusFilter === 'all' ? courses : courses.filter((c) => c.status === courseStatusFilter)),
    [courseStatusFilter, courses],
  );

  const filteredBatches = useMemo(
    () => (batchStatusFilter === 'all' ? batches : batches.filter((b) => b.status === batchStatusFilter)),
    [batchStatusFilter, batches],
  );

  const courseColumns: DataTableColumn<TrainingCourse>[] = [
    {
      key: 'code',
      header: 'رمز الدورة',
      sortable: true,
      sortValue: (r) => r.code,
      render: (r) => <span className="font-mono text-xs font-semibold">{r.code}</span>,
    },
    {
      key: 'nameAr',
      header: 'اسم الدورة',
      sortable: true,
      sortValue: (r) => r.nameAr,
      render: (r) => (
        <div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{r.nameAr}</p>
          {r.description ? (
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{r.description}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'dates',
      header: 'الفترة الزمنية',
      render: (r) => (
        <span className="font-mono text-xs tabular-nums">
          {r.startDate} {r.endDate ? `← ${r.endDate}` : '← مستمرة'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (r) => (
        <StatusLabel
          tone={COURSE_STATUS_META[r.status].tone}
          label={COURSE_STATUS_META[r.status].label}
        />
      ),
    },
    {
      key: 'actions',
      header: 'الإجراءات',
      render: (r) =>
        canManageCourses ? (
          <button
            type="button"
            onClick={() => openEditCourse(r)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>تعديل</span>
          </button>
        ) : (
          <span className="text-[11px] text-slate-400">عرض فقط</span>
        ),
    },
  ];

  const batchColumns: DataTableColumn<TrainingBatch>[] = [
    {
      key: 'code',
      header: 'رمز الدفعة',
      sortable: true,
      sortValue: (r) => r.code,
      render: (r) => <span className="font-mono text-xs font-semibold">{r.code}</span>,
    },
    {
      key: 'nameAr',
      header: 'الدفعة والدورة',
      sortable: true,
      sortValue: (r) => r.nameAr,
      render: (r) => (
        <div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{r.nameAr}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {r.courseCode} · {r.courseNameAr}
          </p>
        </div>
      ),
    },
    {
      key: 'counts',
      header: 'المتدربون (المسجل / المستهدف)',
      align: 'end',
      render: (r) => (
        <span className="font-mono text-xs font-semibold tabular-nums">
          {r.enrolledTraineesCount} / {r.targetTraineesCount}
        </span>
      ),
    },
    {
      key: 'dates',
      header: 'التواريخ',
      render: (r) => (
        <div className="font-mono text-xs tabular-nums">
          <p>
            {r.startDate} {r.endDate ? `← ${r.endDate}` : ''}
          </p>
          {r.closedAt ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              أُغلقت: {r.closedAt.slice(0, 10)}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (r) => (
        <StatusLabel
          tone={BATCH_STATUS_META[r.status].tone}
          label={BATCH_STATUS_META[r.status].label}
        />
      ),
    },
    {
      key: 'actions',
      header: 'الإجراءات',
      render: (r) =>
        canManageCourses ? (
          <button
            type="button"
            onClick={() => openEditBatch(r)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>تعديل</span>
          </button>
        ) : (
          <span className="text-[11px] text-slate-400">عرض فقط</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            الدورات التدريبية والدفعات
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            إدارة الدورات والدفعات ومزامنة أعداد المتدربين المسجلين آلياً مع توثيق تواريخ الإغلاق.
          </p>
        </div>

        {canManageCourses ? (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openNewCourse}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              <span>دورة جديدة</span>
            </button>
            <button
              type="button"
              onClick={openNewBatch}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <Plus className="h-4 w-4" />
              <span>دفعة جديدة</span>
            </button>
          </div>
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

      <FilterTabs<'courses' | 'batches'>
        ariaLabel="أقسام الدورات والدفعات"
        variant="underline"
        value={activeTab}
        onChange={setActiveTab}
        options={[
          {
            value: 'courses',
            label: `الدورات التدريبية (${courses.length})`,
            icon: <GraduationCap className="h-4 w-4" />,
          },
          {
            value: 'batches',
            label: `الدفعات (${batches.length})`,
            icon: <Layers className="h-4 w-4" />,
          },
        ]}
      />

      {activeTab === 'courses' ? (
        <DataTable
          rows={filteredCourses}
          columns={courseColumns}
          rowKey={(r) => r.id}
          isLoading={loading}
          searchPlaceholder="ابحث برمز الدورة أو اسمها..."
          searchFilter={(r, q) =>
            r.code.toLowerCase().includes(q) ||
            r.nameAr.toLowerCase().includes(q) ||
            (r.description || '').toLowerCase().includes(q)
          }
          filterValue={courseStatusFilter}
          onFilterChange={setCourseStatusFilter}
          filterOptions={[
            {value: 'all', label: 'الكل'},
            {value: 'planned', label: 'مخططة'},
            {value: 'active', label: 'نشطة'},
            {value: 'completed', label: 'مكتملة'},
            {value: 'cancelled', label: 'ملغاة'},
          ]}
          emptyTitle="لا توجد دورات تدريبية"
          emptyDescription="أضف دورة تدريبية لتتمكن من ربط الدفعات والمتدربين ومقررات المهمات."
        />
      ) : (
        <DataTable
          rows={filteredBatches}
          columns={batchColumns}
          rowKey={(r) => r.id}
          isLoading={loading}
          searchPlaceholder="ابحث برمز الدفعة أو اسمها أو الدورة..."
          searchFilter={(r, q) =>
            r.code.toLowerCase().includes(q) ||
            r.nameAr.toLowerCase().includes(q) ||
            r.courseNameAr.toLowerCase().includes(q)
          }
          filterValue={batchStatusFilter}
          onFilterChange={setBatchStatusFilter}
          filterOptions={[
            {value: 'all', label: 'الكل'},
            {value: 'planned', label: 'مخططة'},
            {value: 'open', label: 'مفتوحة'},
            {value: 'in_training', label: 'قيد التدريب'},
            {value: 'closed', label: 'مغلقة'},
          ]}
          emptyTitle="لا توجد دفعات تدريبية"
          emptyDescription="أضف دفعة تحت إحدى الدورات التدريبية لتسجيل المتدربين عليها."
        />
      )}

      {/* Course Modal */}
      <Modal
        isOpen={courseModalOpen}
        onClose={() => setCourseModalOpen(false)}
        title={editingCourse ? `تعديل الدورة ${editingCourse.code}` : 'إضافة دورة تدريبية جديدة'}
      >
        <form onSubmit={handleSaveCourse} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                رمز الدورة
              </label>
              <input
                type="text"
                dir="ltr"
                value={cCode}
                onChange={(e) => setCCode(e.target.value)}
                required
                placeholder="CRS-2026-01"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الحالة
              </label>
              <select
                value={cStatus}
                onChange={(e) => setCStatus(e.target.value as TrainingCourseStatus)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="planned">مخططة</option>
                <option value="active">نشطة</option>
                <option value="completed">مكتملة</option>
                <option value="cancelled">ملغاة</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              اسم الدورة بالعربية
            </label>
            <input
              type="text"
              value={cNameAr}
              onChange={(e) => setCNameAr(e.target.value)}
              required
              placeholder="مثال: دورة التأهيل التأسيسي للمستجدين"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاريخ البداية
              </label>
              <input
                type="date"
                dir="ltr"
                value={cStartDate}
                onChange={(e) => setCStartDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاريخ النهاية (اختياري)
              </label>
              <input
                type="date"
                dir="ltr"
                value={cEndDate}
                onChange={(e) => setCEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              الوصف (اختياري)
            </label>
            <textarea
              rows={2}
              value={cDescription}
              onChange={(e) => setCDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setCourseModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingCourse}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
            >
              {savingCourse ? 'جارٍ الحفظ...' : 'حفظ الدورة'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Batch Modal */}
      <Modal
        isOpen={batchModalOpen}
        onClose={() => setBatchModalOpen(false)}
        title={editingBatch ? `تعديل الدفعة ${editingBatch.code}` : 'إضافة دفعة تدريبية جديدة'}
      >
        <form onSubmit={handleSaveBatch} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              الدورة التدريبية
            </label>
            <select
              value={bCourseId}
              onChange={(e) => setBCourseId(e.target.value)}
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

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                رمز الدفعة
              </label>
              <input
                type="text"
                dir="ltr"
                value={bCode}
                onChange={(e) => setBCode(e.target.value)}
                required
                placeholder="BAT-2026-B1"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                العدد المستهدف للمتدربين
              </label>
              <input
                type="number"
                dir="ltr"
                min="0"
                step="1"
                value={bTargetCount}
                onChange={(e) => setBTargetCount(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                اسم الدفعة بالعربية
              </label>
              <input
                type="text"
                value={bNameAr}
                onChange={(e) => setBNameAr(e.target.value)}
                required
                placeholder="مثال: الدفعة السابعة والأربعون"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                حالة الدفعة
              </label>
              <select
                value={bStatus}
                onChange={(e) => setBStatus(e.target.value as TrainingBatchStatus)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="planned">مخططة</option>
                <option value="open">مفتوحة للتسجيل</option>
                <option value="in_training">قيد التدريب</option>
                <option value="closed">مغلقة</option>
                <option value="cancelled">ملغاة</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاريخ البدء
              </label>
              <input
                type="date"
                dir="ltr"
                value={bStartDate}
                onChange={(e) => setBStartDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاريخ الانتهاء المتوقع
              </label>
              <input
                type="date"
                dir="ltr"
                value={bEndDate}
                onChange={(e) => setBEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              ملاحظات إدارية (اختياري)
            </label>
            <input
              type="text"
              value={bNotes}
              onChange={(e) => setBNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setBatchModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingBatch}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
            >
              {savingBatch ? 'جارٍ الحفظ...' : 'حفظ الدفعة'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
