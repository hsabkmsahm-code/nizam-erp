import {ArrowLeft, CheckSquare, Download, Eye, FileUp, Plus, Send} from 'lucide-react';
import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {DEPARTMENTS_CATALOG} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import type {DirectoryRecipient} from '@/src/services/erpDataService';
import {generalAdminService} from '@/src/services/generalAdminService';
import type {
  AdminCorrespondence,
  AdminDirective,
  AdminTask,
  AdminTaskPriority,
  AdminTaskStatus,
  DepartmentCode,
  OrgUnit,
  PageKey,
} from '@/src/types/erp';
import {TASK_PRIORITY_META, TASK_STATUS_META} from './adminLabels';

interface AdminTasksPageProps {
  onNavigate?: (page: PageKey, docRef?: {docId?: string}) => void;
}

export function AdminTasksPage({onNavigate}: AdminTasksPageProps = {}) {
  const {user, isDemoMode, hasPermission, canAccessPage} = useAuth();
  const {pushToast} = useToast();

  const canManage = hasPermission('general_admin.tasks.manage') || user?.roleCode === 'admin';

  const [tasks, setTasks] = useState<AdminTask[]>([]);
  const [staff, setStaff] = useState<DirectoryRecipient[]>([]);
  const [units, setUnits] = useState<OrgUnit[]>([]);
  const [directives, setDirectives] = useState<AdminDirective[]>([]);
  const [correspondence, setCorrespondence] = useState<AdminCorrespondence[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [statusFilter, setStatusFilter] = useState('all');

  // Create Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [tTitle, setTTitle] = useState('');
  const [tDesc, setTDesc] = useState('');
  const [tPriority, setTPriority] = useState<AdminTaskPriority>('normal');
  const [tDept, setTDept] = useState<DepartmentCode | ''>('warehouses');
  const [tUnitId, setTUnitId] = useState('');
  const [tAssigneeId, setTAssigneeId] = useState('');
  const [tDueDate, setTDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [tSourceDirId, setTSourceDirId] = useState('');
  const [tSourceCorrId, setTSourceCorrId] = useState('');

  // Detail & Progress Modal
  const [selected, setSelected] = useState<AdminTask | null>(null);
  const [uProgress, setUProgress] = useState(0);
  const [uStatus, setUStatus] = useState<AdminTaskStatus>('in_progress');
  const [uNotes, setUNotes] = useState('');
  const [uFile, setUFile] = useState<File | null>(null);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [taskRows, staffRows, unitRows, dirRows, corrRows] = await Promise.all([
        generalAdminService.fetchTasks(isDemoMode),
        generalAdminService.fetchDirectoryStaff(isDemoMode).catch(() => [] as DirectoryRecipient[]),
        generalAdminService.fetchOrgUnits(isDemoMode).catch(() => [] as OrgUnit[]),
        generalAdminService.fetchDirectives(isDemoMode, user.id).catch(() => [] as AdminDirective[]),
        generalAdminService.fetchCorrespondence(isDemoMode, user).catch(() => [] as AdminCorrespondence[]),
      ]);
      setTasks(taskRows);
      setStaff(staffRows);
      setUnits(unitRows);
      setDirectives(dirRows.filter((d) => d.status === 'published'));
      setCorrespondence(corrRows);
      setSelected((prev) => (prev ? taskRows.find((t) => t.id === prev.id) ?? null : null));
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تحميل المهام والتكليفات',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [isDemoMode, pushToast, user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateModal = () => {
    setTTitle('');
    setTDesc('');
    setTPriority('normal');
    setTDept('warehouses');
    setTUnitId('');
    setTAssigneeId(staff[0]?.id || '');
    const plus3 = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    setTDueDate(plus3);
    setTSourceDirId('');
    setTSourceCorrId('');
    setCreateOpen(true);
  };

  const openDetails = (task: AdminTask) => {
    setSelected(task);
    setUProgress(task.progressPercent);
    setUStatus(task.status === 'assigned' ? 'in_progress' : task.status);
    setUNotes('');
    setUFile(null);
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    try {
      await generalAdminService.createTask(isDemoMode, user, {
        title: tTitle,
        description: tDesc || null,
        priority: tPriority,
        departmentCode: tDept || null,
        orgUnitId: tUnitId || null,
        assignedToId: tAssigneeId,
        dueDate: tDueDate,
        sourceDirectiveId: tSourceDirId || null,
        sourceCorrespondenceId: tSourceCorrId || null,
      });
      pushToast({type: 'success', title: 'تم إنشاء وإسناد المهمة بنجاح'});
      setCreateOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر إنشاء المهمة',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleProgressSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !selected) return;
    setSaving(true);
    try {
      let attachmentPath: string | null = null;
      if (uFile) {
        attachmentPath = await generalAdminService.uploadAdminSubAttachment(
          isDemoMode,
          'task_update',
          selected.id,
          uFile,
        );
      }
      await generalAdminService.updateTaskProgress(isDemoMode, user, {
        taskId: selected.id,
        progressPercent: uProgress,
        status: uStatus,
        notes: uNotes,
        attachmentPath,
      });
      pushToast({type: 'success', title: 'تم تحديث حالة ونسبة إنجاز المهمة'});
      setUNotes('');
      setUFile(null);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تحديث المهمة',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadAttachment = async (path: string) => {
    try {
      const res = await generalAdminService.downloadAdminAttachment(isDemoMode, path);
      if (res.demoOnly) {
        pushToast({type: 'info', title: 'مرفق تجريبي', description: path});
      } else if (res.downloaded) {
        pushToast({type: 'success', title: 'بدأ تنزيل المرفق', description: res.filename});
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تحميل المرفق',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const todayIso = new Date().toISOString().slice(0, 10);
  const filtered = tasks.filter((t) => {
    if (statusFilter === 'overdue') {
      return ['assigned', 'in_progress', 'submitted_review'].includes(t.status) && t.dueDate < todayIso;
    }
    if (statusFilter !== 'all' && t.status !== statusFilter) return false;
    return true;
  });

  const columns: DataTableColumn<AdminTask>[] = [
    {
      key: 'taskNumber',
      header: 'المهمة والمرجع',
      sortable: true,
      sortValue: (r) => r.taskNumber,
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">
            {r.taskNumber}
          </p>
          {r.sourceDirectiveNumber ? (
            <p className="font-mono text-[11px] text-slate-500">قرار: {r.sourceDirectiveNumber}</p>
          ) : r.sourceCorrespondenceNumber ? (
            <p className="font-mono text-[11px] text-slate-500">معاملة: {r.sourceCorrespondenceNumber}</p>
          ) : (
            <p className="text-[11px] text-slate-400">تكليف مباشر</p>
          )}
        </div>
      ),
    },
    {
      key: 'title',
      header: 'العنوان والمكلف بالتنفيذ',
      render: (r) => (
        <div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{r.title}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            المكلف: {r.assignedToName}
            {r.departmentNameAr ? ` · ${r.departmentNameAr}` : ''}
            {r.orgUnitNameAr ? ` (${r.orgUnitNameAr})` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'priority',
      header: 'الأولوية والاستحقاق',
      render: (r) => {
        const isOverdue =
          ['assigned', 'in_progress', 'submitted_review'].includes(r.status) && r.dueDate < todayIso;
        return (
          <div className="space-y-1">
            <StatusLabel
              tone={TASK_PRIORITY_META[r.priority].tone}
              label={TASK_PRIORITY_META[r.priority].label}
            />
            <p
              className={`tabular-nums text-[11px] ${
                isOverdue ? 'font-semibold text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {isOverdue ? `متأخرة (${r.dueDate})` : r.dueDate}
            </p>
          </div>
        );
      },
    },
    {
      key: 'progressPercent',
      header: 'نسبة الإنجاز',
      sortable: true,
      sortValue: (r) => r.progressPercent,
      render: (r) => {
        const pct = Math.min(100, Math.max(0, r.progressPercent));
        return (
          <div className="w-28 space-y-1">
            <div className="flex items-center justify-between tabular-nums text-[11px]">
              <span className="font-semibold text-slate-800 dark:text-slate-200">{pct}%</span>
              <span className="text-slate-400">{TASK_STATUS_META[r.status].label}</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <svg
                viewBox="0 0 100 4"
                preserveAspectRatio="none"
                className={`h-full w-full ${
                  r.status === 'completed'
                    ? 'text-emerald-600'
                    : r.status === 'cancelled'
                      ? 'text-slate-400'
                      : 'text-teal-600'
                }`}
              >
                <rect x="0" y="0" width={pct} height="4" fill="currentColor" rx="2" />
              </svg>
            </div>
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'إجراء',
      align: 'end',
      render: (r) => (
        <button
          type="button"
          onClick={() => openDetails(r)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
        >
          <Eye className="h-3.5 w-3.5" />
          <span>المتابعة ({r.updates.length})</span>
        </button>
      ),
    },
  ];

  const isSelectedTerminal = Boolean(
    selected && (selected.status === 'completed' || selected.status === 'cancelled'),
  );
  const canCloseOrCancelSelected = Boolean(
    selected && user && (canManage || selected.assignedById === user.id),
  );
  const canUpdateSelected = Boolean(
    selected &&
      user &&
      !isSelectedTerminal &&
      (canCloseOrCancelSelected || selected.assignedToId === user.id),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            المهام والتكليفات الإدارية ومتابعة الإنجاز
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            تكليف الموظفين والوحدات بمهام مرتبطة بالقرارات أو المعاملات ومتابعة نسب الإنجاز ومواعيد الاستحقاق والاعتماد النهائي.
          </p>
        </div>

        {canManage ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" />
            <span>تكليف بمهمة جديدة</span>
          </button>
        ) : null}
      </div>

      <DataTable
        rows={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        isLoading={loading}
        searchPlaceholder="ابحث برقم المهمة أو العنوان أو المكلف..."
        searchFilter={(r, q) =>
          r.taskNumber.toLowerCase().includes(q) ||
          r.title.toLowerCase().includes(q) ||
          r.assignedToName.toLowerCase().includes(q) ||
          (r.departmentNameAr || '').toLowerCase().includes(q)
        }
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        filterOptions={[
          {value: 'all', label: 'جميع المهام'},
          {value: 'overdue', label: 'المهام المتأخرة فقط'},
          {value: 'assigned', label: 'مسندة'},
          {value: 'in_progress', label: 'قيد التنفيذ'},
          {value: 'submitted_review', label: 'بانتظار مراجعة الإغلاق'},
          {value: 'completed', label: 'مكتملة'},
          {value: 'cancelled', label: 'ملغاة'},
        ]}
        emptyTitle="لا توجد مهام مطابقة"
        emptyDescription="تُعرض هنا المهام الإدارية والتكليفات الصادرة عن الإدارة العامة أو المعاملات."
      />

      {/* Create Task Modal */}
      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="إنشاء وإسناد مهمة إدارية جديدة"
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold">عنوان المهمة *</label>
            <input
              type="text"
              required
              value={tTitle}
              onChange={(e) => setTTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">وصف المطلوب</label>
            <textarea
              rows={3}
              value={tDesc}
              onChange={(e) => setTDesc(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">الموظف المكلف *</label>
              <select
                required
                value={tAssigneeId}
                onChange={(e) => setTAssigneeId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} {s.departmentNameAr ? `(${s.departmentNameAr})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">تاريخ الاستحقاق *</label>
              <input
                type="date"
                required
                value={tDueDate}
                onChange={(e) => setTDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">الأولوية *</label>
              <select
                value={tPriority}
                onChange={(e) => setTPriority(e.target.value as AdminTaskPriority)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {Object.entries(TASK_PRIORITY_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">القسم المعني</label>
              <select
                value={tDept}
                onChange={(e) => setTDept(e.target.value as DepartmentCode | '')}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">— غير محدد —</option>
                {Object.values(DEPARTMENTS_CATALOG).map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.nameAr}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">الوحدة التنظيمية (اختياري)</label>
              <select
                value={tUnitId}
                onChange={(e) => setTUnitId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">— بدون وحدة محددة —</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nameAr}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">ربط بقرار / تعميم (اختياري)</label>
              <select
                value={tSourceDirId}
                onChange={(e) => setTSourceDirId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">— لا يوجد —</option>
                {directives.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.directiveNumber} — {d.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold">ربط بمعاملة إدارية (اختياري)</label>
              <select
                value={tSourceCorrId}
                onChange={(e) => setTSourceCorrId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">— لا يوجد —</option>
                {correspondence.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.correspondenceNumber} — {c.subject}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium dark:border-slate-700"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {saving ? 'جارٍ الإسناد...' : 'إنشاء وإسناد المهمة'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Task Details & Updates Modal */}
      <Modal
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `${selected.taskNumber} — ${selected.title}` : ''}
        description={
          selected
            ? `أسندها ${selected.assignedByName} إلى ${selected.assignedToName} · الاستحقاق ${selected.dueDate}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {selected ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusLabel
                tone={TASK_STATUS_META[selected.status].tone}
                label={TASK_STATUS_META[selected.status].label}
              />
              <StatusLabel
                tone={TASK_PRIORITY_META[selected.priority].tone}
                label={TASK_PRIORITY_META[selected.priority].label}
              />
              <span className="tabular-nums text-xs font-bold text-teal-700 dark:text-teal-400">
                نسبة الإنجاز: {selected.progressPercent}%
              </span>
              {onNavigate && selected.sourceDirectiveId && canAccessPage('admin_directives') ? (
                <button
                  type="button"
                  onClick={() => {
                    const targetId = selected.sourceDirectiveId!;
                    setSelected(null);
                    onNavigate('admin_directives', {docId: targetId});
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 dark:border-slate-700 dark:text-teal-400"
                >
                  <span>القرار المرجعي: {selected.sourceDirectiveNumber || 'عرض'}</span>
                  <ArrowLeft className="h-3 w-3" />
                </button>
              ) : null}
              {onNavigate && selected.sourceCorrespondenceId && canAccessPage('admin_correspondence') ? (
                <button
                  type="button"
                  onClick={() => {
                    const targetId = selected.sourceCorrespondenceId!;
                    setSelected(null);
                    onNavigate('admin_correspondence', {docId: targetId});
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 dark:border-slate-700 dark:text-teal-400"
                >
                  <span>المعاملة المرجعية: {selected.sourceCorrespondenceNumber || 'عرض'}</span>
                  <ArrowLeft className="h-3 w-3" />
                </button>
              ) : null}
            </div>

            {selected.description ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300">
                {selected.description}
              </div>
            ) : null}

            {/* Immutable Updates Log */}
            <div className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
                <CheckSquare className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                <span>سجل التحديثات والاعتماد ({selected.updates.length})</span>
              </h3>
              <div className="max-h-48 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                {selected.updates.map((upd) => (
                  <div
                    key={upd.id}
                    className="rounded-lg border border-slate-100 bg-slate-50/60 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/40"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        #{upd.updateNo} · {upd.actorName} ({upd.progressPercent}%)
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {new Date(upd.createdAt).toLocaleString('ar-SA')}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-700 dark:text-slate-300">{upd.notes}</p>
                    {upd.attachmentPath ? (
                      <button
                        type="button"
                        onClick={() => void handleDownloadAttachment(upd.attachmentPath!)}
                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:underline dark:text-teal-400"
                      >
                        <Download className="h-3 w-3" />
                        <span>تحميل مرفق التحديث</span>
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            {canUpdateSelected ? (
              <form
                onSubmit={handleProgressSubmit}
                className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-950/30"
              >
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  تحديث التقدم أو إغلاق المهمة
                </p>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold">الحالة الجديدة *</label>
                    <select
                      value={uStatus}
                      onChange={(e) => {
                        const next = e.target.value as AdminTaskStatus;
                        setUStatus(next);
                        if (next === 'submitted_review' || next === 'completed') {
                          setUProgress(100);
                        }
                      }}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="in_progress">قيد التنفيذ</option>
                      <option value="submitted_review">تسليم للمراجعة والإغلاق (100%)</option>
                      {canCloseOrCancelSelected ? (
                        <>
                          <option value="completed">اعتماد الإكمال النهائي</option>
                          <option value="cancelled">إلغاء المهمة</option>
                        </>
                      ) : null}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold">نسبة الإنجاز (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      disabled={uStatus === 'submitted_review' || uStatus === 'completed'}
                      value={uProgress}
                      onChange={(e) => setUProgress(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold">ملاحظات التنفيذ أو المراجعة *</label>
                  <textarea
                    rows={2}
                    required
                    value={uNotes}
                    onChange={(e) => setUNotes(e.target.value)}
                    placeholder="اكتب ما تم إنجازه أو نتيجة المراجعة..."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
                    <FileUp className="h-3.5 w-3.5" />
                    <span className="truncate">{uFile ? uFile.name : 'إرفاق مستند للتحديث (اختياري)'}</span>
                    <input
                      type="file"
                      className="sr-only"
                      onChange={(e) => setUFile(e.target.files?.[0] || null)}
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{saving ? 'جارٍ الحفظ...' : 'حفظ التحديث'}</span>
                  </button>
                </div>
              </form>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
