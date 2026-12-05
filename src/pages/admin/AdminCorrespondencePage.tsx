import {
  Download,
  Eye,
  FileUp,
  MailCheck,
  Plus,
  Send,
  ShieldAlert,
} from 'lucide-react';
import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {FilterTabs} from '@/src/components/ui/FilterTabs';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {DEPARTMENTS_CATALOG} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import type {DirectoryRecipient} from '@/src/services/erpDataService';
import {generalAdminService} from '@/src/services/generalAdminService';
import type {
  AdminCorrespondence,
  CorrespondenceActionType,
  CorrespondenceDirection,
  CorrespondencePriority,
  DepartmentCode,
} from '@/src/types/erp';
import {
  CORRESPONDENCE_ACTION_LABELS,
  CORRESPONDENCE_DIRECTION_LABELS,
  CORRESPONDENCE_PRIORITY_META,
  CORRESPONDENCE_STATUS_META,
} from './adminLabels';

interface AdminCorrespondencePageProps {
  initialDocId?: string | null;
  onClearInitialDoc?: () => void;
}

export function AdminCorrespondencePage({
  initialDocId,
  onClearInitialDoc,
}: AdminCorrespondencePageProps = {}) {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const canManage =
    hasPermission('general_admin.correspondence.manage') || user?.roleCode === 'admin';

  const [items, setItems] = useState<AdminCorrespondence[]>([]);
  const [staff, setStaff] = useState<DirectoryRecipient[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [statusFilter, setStatusFilter] = useState('all');
  const [directionFilter, setDirectionFilter] = useState<'all' | CorrespondenceDirection>('all');

  // Create Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [cDate, setCDate] = useState(new Date().toISOString().slice(0, 10));
  const [cDirection, setCDirection] = useState<CorrespondenceDirection>('internal');
  const [cPriority, setCPriority] = useState<CorrespondencePriority>('normal');
  const [cSubject, setCSubject] = useState('');
  const [cBody, setCBody] = useState('');
  const [cExternalParty, setCExternalParty] = useState('');
  const [cRefNo, setCRefNo] = useState('');
  const [cOrigDept, setCOrigDept] = useState<DepartmentCode>('general_admin');
  const [cCurDept, setCCurDept] = useState<DepartmentCode>('warehouses');
  const [cAssigneeId, setCAssigneeId] = useState('');
  const [cDueDate, setCDueDate] = useState('');
  const [cFile, setCFile] = useState<File | null>(null);

  // Detail & Action Modal
  const [selected, setSelected] = useState<AdminCorrespondence | null>(null);
  const [actType, setActType] = useState<Exclude<CorrespondenceActionType, 'create'>>('note');
  const [actToDept, setActToDept] = useState<DepartmentCode>('warehouses');
  const [actToUserId, setActToUserId] = useState('');
  const [actComment, setActComment] = useState('');

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [corrRows, staffRows] = await Promise.all([
        generalAdminService.fetchCorrespondence(isDemoMode, user),
        generalAdminService.fetchDirectoryStaff(isDemoMode).catch(() => [] as DirectoryRecipient[]),
      ]);
      setItems(corrRows);
      setStaff(staffRows);
      setSelected((prev) => (prev ? corrRows.find((c) => c.id === prev.id) ?? null : null));
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تحميل سجل المراسلات',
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
    setCDate(new Date().toISOString().slice(0, 10));
    setCDirection('internal');
    setCPriority('normal');
    setCSubject('');
    setCBody('');
    setCExternalParty('');
    setCRefNo('');
    setCOrigDept(user?.departmentCode || 'general_admin');
    setCCurDept('warehouses');
    setCAssigneeId('');
    setCDueDate('');
    setCFile(null);
    setCreateOpen(true);
  };

  const openDetails = useCallback((row: AdminCorrespondence) => {
    setSelected(row);
    const isClosed = row.status === 'closed' || row.status === 'archived';
    setActType(isClosed ? 'reopen' : 'note');
    setActToDept(row.currentDepartmentCode || 'general_admin');
    setActToUserId(row.currentAssigneeId || '');
    setActComment('');
  }, []);

  useEffect(() => {
    if (!initialDocId || loading) return;
    const match = items.find((c) => c.id === initialDocId);
    if (match) {
      openDetails(match);
      onClearInitialDoc?.();
    }
  }, [initialDocId, items, loading, onClearInitialDoc, openDetails]);

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    try {
      const created = await generalAdminService.createCorrespondence(isDemoMode, user, {
        correspondenceDate: cDate,
        direction: cDirection,
        priority: cPriority,
        subject: cSubject,
        body: cBody,
        externalParty: cDirection === 'internal' ? null : cExternalParty || null,
        referenceNo: cRefNo || null,
        originDepartmentCode: cOrigDept,
        currentDepartmentCode: cCurDept,
        currentAssigneeId: cAssigneeId || null,
        dueDate: cDueDate || null,
      });

      if (cFile) {
        await generalAdminService.uploadAdminDocumentAttachment(
          isDemoMode,
          'correspondence',
          created.id,
          cFile,
        );
      }

      pushToast({type: 'success', title: 'تم قيد المعاملة الإدارية بنجاح'});
      setCreateOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر قيد المعاملة',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleActionSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !selected) return;
    setSaving(true);
    try {
      await generalAdminService.actOnCorrespondence(isDemoMode, user, {
        correspondenceId: selected.id,
        actionType: actType,
        toDepartmentCode: actType === 'refer' ? actToDept : null,
        toUserId: actType === 'refer' ? actToUserId || null : null,
        comment: actComment,
        attachmentPath: null,
      });

      pushToast({
        type: 'success',
        title: `تم تنفيذ الإجراء (${CORRESPONDENCE_ACTION_LABELS[actType]}) بنجاح`,
      });
      setActComment('');
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تنفيذ الإجراء على المعاملة',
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

  const filtered = items.filter((row) => {
    if (statusFilter !== 'all' && row.status !== statusFilter) return false;
    if (directionFilter !== 'all' && row.direction !== directionFilter) return false;
    return true;
  });

  const columns: DataTableColumn<AdminCorrespondence>[] = [
    {
      key: 'correspondenceNumber',
      header: 'رقم المعاملة والتاريخ',
      sortable: true,
      sortValue: (r) => r.correspondenceNumber,
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">
            {r.correspondenceNumber}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {CORRESPONDENCE_DIRECTION_LABELS[r.direction]} · {r.correspondenceDate}
          </p>
        </div>
      ),
    },
    {
      key: 'subject',
      header: 'الموضوع والجهة',
      render: (r) => (
        <div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{r.subject}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {r.currentDepartmentNameAr ? `القسم الحالي: ${r.currentDepartmentNameAr}` : 'الإدارة العامة'}
            {r.currentAssigneeName ? ` · المحال إليه: ${r.currentAssigneeName}` : ''}
            {r.externalParty ? ` · ${r.externalParty}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'priority',
      header: 'الأولوية / السرية',
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <StatusLabel
            tone={CORRESPONDENCE_PRIORITY_META[r.priority].tone}
            label={CORRESPONDENCE_PRIORITY_META[r.priority].label}
          />
        </div>
      ),
    },
    {
      key: 'status',
      header: 'الحالة والاستحقاق',
      render: (r) => {
        const isOverdue =
          r.dueDate &&
          ['open', 'in_review', 'replied'].includes(r.status) &&
          r.dueDate < new Date().toISOString().slice(0, 10);
        return (
          <div className="space-y-1">
            <StatusLabel
              tone={CORRESPONDENCE_STATUS_META[r.status].tone}
              label={CORRESPONDENCE_STATUS_META[r.status].label}
            />
            {r.dueDate ? (
              <p
                className={`tabular-nums text-[11px] ${
                  isOverdue ? 'font-semibold text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {isOverdue ? `متأخرة (${r.dueDate})` : `استحقاق: ${r.dueDate}`}
              </p>
            ) : null}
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
          <span>سجل الإحالات ({r.actions.length})</span>
        </button>
      ),
    },
  ];

  const isClosedSelected = Boolean(
    selected && (selected.status === 'closed' || selected.status === 'archived'),
  );
  const canReopenSelected = Boolean(canManage || user?.roleCode === 'admin');
  const canActOnSelected = Boolean(
    selected &&
      user &&
      (canManage ||
        user.roleCode === 'admin' ||
        selected.createdBy === user.id ||
        selected.currentAssigneeId === user.id) &&
      (!isClosedSelected || canReopenSelected),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            المراسلات والمعاملات الإدارية
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            قيد المعاملات الواردة والصادرة والداخلية وتوثيق الإحالات والردود الرسمية في مسار غير قابل للتعديل مع عزل السرية.
          </p>
        </div>

        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
          <FilterTabs
            ariaLabel="تصفية اتجاه المعاملات"
            value={directionFilter}
            onChange={(v) => setDirectionFilter(v)}
            options={[
              {value: 'all', label: 'الكل'},
              {value: 'internal', label: 'داخلي'},
              {value: 'incoming', label: 'وارد'},
              {value: 'outgoing', label: 'صادر'},
            ]}
          />

          {canManage ? (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" />
              <span>قيد معاملة جديدة</span>
            </button>
          ) : null}
        </div>
      </div>

      <DataTable
        rows={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        isLoading={loading}
        searchPlaceholder="ابحث برقم المعاملة أو الموضوع أو الجهة..."
        searchFilter={(r, q) =>
          r.correspondenceNumber.toLowerCase().includes(q) ||
          r.subject.toLowerCase().includes(q) ||
          (r.externalParty || '').toLowerCase().includes(q) ||
          (r.referenceNo || '').toLowerCase().includes(q)
        }
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        filterOptions={[
          {value: 'all', label: 'جميع الحالات'},
          {value: 'open', label: 'مفتوحة'},
          {value: 'in_review', label: 'محالة للمراجعة'},
          {value: 'replied', label: 'تم الرد'},
          {value: 'closed', label: 'مغلقة'},
          {value: 'archived', label: 'مؤرشفة'},
        ]}
        emptyTitle="لا توجد معاملات مطابقة"
        emptyDescription="يمكن للقيادة والإدارة المخولة قيد معاملات واردة أو صادرة أو إحالتها بين الأقسام."
      />

      {/* Create Correspondence Modal */}
      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="قيد معاملة / مراسلة إدارية جديدة"
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">الاتجاه *</label>
              <select
                value={cDirection}
                onChange={(e) => setCDirection(e.target.value as CorrespondenceDirection)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {Object.entries(CORRESPONDENCE_DIRECTION_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">الأولوية والسرية *</label>
              <select
                value={cPriority}
                onChange={(e) => setCPriority(e.target.value as CorrespondencePriority)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {Object.entries(CORRESPONDENCE_PRIORITY_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">تاريخ المعاملة *</label>
              <input
                type="date"
                required
                value={cDate}
                onChange={(e) => setCDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          {cPriority === 'confidential' ? (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>
                معاملة سرية: تقتصر رؤيتها على منشئ المعاملة والمحال إليهم ضمن سجل الإحالات والمدير العام فقط.
              </span>
            </div>
          ) : null}

          <div>
            <label className="mb-1 block text-xs font-semibold">موضوع المعاملة *</label>
            <input
              type="text"
              required
              value={cSubject}
              onChange={(e) => setCSubject(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">المضمون والشرح *</label>
            <textarea
              rows={4}
              required
              value={cBody}
              onChange={(e) => setCBody(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {cDirection !== 'internal' ? (
              <div>
                <label className="mb-1 block text-xs font-semibold">الجهة الخارجية</label>
                <input
                  type="text"
                  value={cExternalParty}
                  onChange={(e) => setCExternalParty(e.target.value)}
                  placeholder="اسم الجهة المرسلة أو المستلمة"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-semibold">القسم المنشئ</label>
                <select
                  value={cOrigDept}
                  onChange={(e) => setCOrigDept(e.target.value as DepartmentCode)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {Object.values(DEPARTMENTS_CATALOG).map((d) => (
                    <option key={d.code} value={d.code}>
                      {d.nameAr}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold">رقم مرجعي (اختياري)</label>
              <input
                type="text"
                value={cRefNo}
                onChange={(e) => setCRefNo(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">الإحالة المبدئية إلى قسم</label>
              <select
                value={cCurDept}
                onChange={(e) => setCCurDept(e.target.value as DepartmentCode)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {Object.values(DEPARTMENTS_CATALOG).map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.nameAr}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">تعيين موظف متابع (اختياري)</label>
              <select
                value={cAssigneeId}
                onChange={(e) => setCAssigneeId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">— على مستوى القسم —</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">تاريخ الاستحقاق (اختياري)</label>
              <input
                type="date"
                value={cDueDate}
                onChange={(e) => setCDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">مرفق المعاملة (اختياري)</label>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300">
                <FileUp className="h-3.5 w-3.5" />
                <span className="truncate">{cFile ? cFile.name : 'اختيار ملف مرفق'}</span>
                <input
                  type="file"
                  className="sr-only"
                  onChange={(e) => setCFile(e.target.files?.[0] || null)}
                />
              </label>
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
              {saving ? 'جارٍ القيد...' : 'قيد وحفظ المعاملة'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Correspondence Detail + Timeline + Actions Modal */}
      <Modal
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `${selected.correspondenceNumber} — ${selected.subject}` : ''}
        description={
          selected
            ? `${CORRESPONDENCE_DIRECTION_LABELS[selected.direction]} · بتاريخ ${selected.correspondenceDate} · أنشأها ${selected.createdByName}`
            : undefined
        }
        maxWidthClass="max-w-3xl"
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusLabel
                tone={CORRESPONDENCE_STATUS_META[selected.status].tone}
                label={CORRESPONDENCE_STATUS_META[selected.status].label}
              />
              <StatusLabel
                tone={CORRESPONDENCE_PRIORITY_META[selected.priority].tone}
                label={CORRESPONDENCE_PRIORITY_META[selected.priority].label}
              />
              {selected.referenceNo ? (
                <span className="font-mono text-xs text-slate-500">مرجع: {selected.referenceNo}</span>
              ) : null}
              {selected.attachmentPath ? (
                <button
                  type="button"
                  onClick={() => void handleDownloadAttachment(selected.attachmentPath!)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-slate-50 dark:border-slate-700 dark:text-teal-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>تحميل المرفق</span>
                </button>
              ) : null}
            </div>

            <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-950/50">
              <div>
                <p className="text-slate-500">القسم الحالي</p>
                <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                  {selected.currentDepartmentNameAr || 'غير محدد'}
                </p>
              </div>
              <div>
                <p className="text-slate-500">المحال إليه</p>
                <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                  {selected.currentAssigneeName || 'متابعة القسم'}
                </p>
              </div>
              <div>
                <p className="text-slate-500">الجهة الخارجية / الاستحقاق</p>
                <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                  {selected.externalParty || (selected.dueDate ? `استحقاق ${selected.dueDate}` : '—')}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 text-sm leading-relaxed text-slate-800 dark:border-slate-800 dark:text-slate-200">
              <p className="whitespace-pre-line">{selected.body}</p>
            </div>

            {/* Immutable Actions Timeline */}
            <div className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
                <MailCheck className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                <span>المسار الزمني للإحالات والردود ({selected.actions.length}) — غير قابل للتعديل</span>
              </h3>

              <div className="max-h-56 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                {selected.actions.map((act) => (
                  <div
                    key={act.id}
                    className="rounded-lg border border-slate-100 bg-slate-50/60 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/40"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-teal-700 dark:text-teal-400">
                          #{act.actionNo}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {CORRESPONDENCE_ACTION_LABELS[act.actionType]}
                        </span>
                        <span className="text-slate-500">· {act.actorName}</span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400">
                        {new Date(act.createdAt).toLocaleString('ar-SA')}
                      </span>
                    </div>
                    {act.toDepartmentCode || act.toUserName ? (
                      <p className="mt-1 text-[11px] text-teal-700 dark:text-teal-400">
                        إلى: {act.toDepartmentCode ? DEPARTMENTS_CATALOG[act.toDepartmentCode]?.nameAr : ''}
                        {act.toUserName ? ` (${act.toUserName})` : ''}
                      </p>
                    ) : null}
                    <p className="mt-1.5 text-slate-700 dark:text-slate-300">{act.comment}</p>
                    {act.attachmentPath ? (
                      <button
                        type="button"
                        onClick={() => void handleDownloadAttachment(act.attachmentPath!)}
                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:underline dark:text-teal-400"
                      >
                        <Download className="h-3 w-3" />
                        <span>مرفق الإجراء</span>
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            {/* Record New Action */}
            {canActOnSelected ? (
              <form
                onSubmit={handleActionSubmit}
                className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-950/30"
              >
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  تسجيل إجراء جديد على المعاملة
                </p>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold">نوع الإجراء *</label>
                    <select
                      value={actType}
                      onChange={(e) =>
                        setActType(e.target.value as Exclude<CorrespondenceActionType, 'create'>)
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      {!isClosedSelected ? (
                        <>
                          <option value="note">ملاحظة متابعة</option>
                          <option value="refer">إحالة لقسم / موظف</option>
                          <option value="reply">تسجيل رد رسمي</option>
                          <option value="close">إغلاق المعاملة</option>
                        </>
                      ) : (
                        <option value="reopen">إعادة فتح المعاملة</option>
                      )}
                    </select>
                  </div>

                  {actType === 'refer' && !isClosedSelected ? (
                    <>
                      <div>
                        <label className="mb-1 block text-xs font-semibold">القسم المحال إليه *</label>
                        <select
                          value={actToDept}
                          onChange={(e) => setActToDept(e.target.value as DepartmentCode)}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                        >
                          {Object.values(DEPARTMENTS_CATALOG).map((d) => (
                            <option key={d.code} value={d.code}>
                              {d.nameAr}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold">الموظف المختص (اختياري)</label>
                        <select
                          value={actToUserId}
                          onChange={(e) => setActToUserId(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value="">— متابعة القسم —</option>
                          {staff.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.fullName}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  ) : null}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold">الشرح / نص الرد *</label>
                  <textarea
                    rows={2}
                    required
                    value={actComment}
                    onChange={(e) => setActComment(e.target.value)}
                    placeholder="اكتب توجيه الإحالة أو نص الرد الرسمي أو مبرر الإغلاق..."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    تُسجل الإحالات والردود نصياً حفاظاً على المرفق الرئيسي للمعاملة.
                  </p>

                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{saving ? 'جارٍ التنفيذ...' : 'تسجيل الإجراء'}</span>
                  </button>
                </div>
              </form>
            ) : isClosedSelected ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                المعاملة مغلقة، وإعادة فتحها مقتصرة على مسؤولي إدارة المراسلات.
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
