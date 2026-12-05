import {
  Archive,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileUp,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {DEPARTMENTS_CATALOG, ROLE_LABELS} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import type {DirectoryRecipient} from '@/src/services/erpDataService';
import {generalAdminService} from '@/src/services/generalAdminService';
import type {
  AdminDirective,
  AdminDirectiveAcknowledgment,
  AdminDirectivePriority,
  AdminDirectiveTarget,
  AdminDirectiveTargetType,
  AdminDirectiveType,
  DepartmentCode,
  DirectiveReadinessResult,
  OrgUnit,
  RoleCode,
} from '@/src/types/erp';
import {
  DIRECTIVE_PRIORITY_META,
  DIRECTIVE_STATUS_META,
  DIRECTIVE_TYPE_LABELS,
} from './adminLabels';

interface AdminDirectivesPageProps {
  initialDocId?: string | null;
  onClearInitialDoc?: () => void;
}

const DEFAULT_ALL_TARGET: AdminDirectiveTarget = {
  targetType: 'all',
  departmentCode: null,
  orgUnitId: null,
  roleCode: null,
  userId: null,
};

export function AdminDirectivesPage({
  initialDocId,
  onClearInitialDoc,
}: AdminDirectivesPageProps = {}) {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const canCreate = hasPermission('general_admin.directives.create') || user?.roleCode === 'admin';
  const canApprove = hasPermission('general_admin.directives.approve') || user?.roleCode === 'admin';

  const [directives, setDirectives] = useState<AdminDirective[]>([]);
  const [units, setUnits] = useState<OrgUnit[]>([]);
  const [staff, setStaff] = useState<DirectoryRecipient[]>([]);
  const [readiness, setReadiness] = useState<DirectiveReadinessResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');

  // Draft Editor Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDir, setEditingDir] = useState<AdminDirective | null>(null);
  const [fDate, setFDate] = useState(new Date().toISOString().slice(0, 10));
  const [fType, setFType] = useState<AdminDirectiveType>('directive');
  const [fPriority, setFPriority] = useState<AdminDirectivePriority>('normal');
  const [fTitle, setFTitle] = useState('');
  const [fSummary, setFSummary] = useState('');
  const [fBody, setFBody] = useState('');
  const [fIssuingDept, setFIssuingDept] = useState<DepartmentCode>('general_admin');
  const [fReqAck, setFReqAck] = useState(true);
  const [fEffFrom, setFEffFrom] = useState(new Date().toISOString().slice(0, 10));
  const [fEffTo, setFEffTo] = useState('');
  const [defaultReqAck, setDefaultReqAck] = useState(true);
  const [fTargetType, setFTargetType] = useState<AdminDirectiveTargetType>('all');
  const [fTargetDept, setFTargetDept] = useState<DepartmentCode>('warehouses');
  const [fTargetUnitId, setFTargetUnitId] = useState('');
  const [fTargetRole, setFTargetRole] = useState<RoleCode>('warehouse_manager');
  const [fTargetUserId, setFTargetUserId] = useState('');
  const [fTargets, setFTargets] = useState<AdminDirectiveTarget[]>([DEFAULT_ALL_TARGET]);
  const [fFile, setFFile] = useState<File | null>(null);

  // Detail & Compliance Modal
  const [selected, setSelected] = useState<AdminDirective | null>(null);
  const [acksList, setAcksList] = useState<AdminDirectiveAcknowledgment[]>([]);
  const [ackNotes, setAckNotes] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [dirRows, unitRows, staffRows, readyRes, campSettings] = await Promise.all([
        generalAdminService.fetchDirectives(isDemoMode, user.id),
        generalAdminService.fetchOrgUnits(isDemoMode).catch(() => [] as OrgUnit[]),
        generalAdminService.fetchDirectoryStaff(isDemoMode).catch(() => [] as DirectoryRecipient[]),
        canCreate
          ? generalAdminService.checkDirectiveApprovalReadiness(isDemoMode, user.id)
          : Promise.resolve(null),
        generalAdminService.fetchCampSettings(isDemoMode).catch(() => null),
      ]);
      setDirectives(dirRows);
      setUnits(unitRows);
      setStaff(staffRows);
      setReadiness(readyRes);
      if (campSettings) {
        setDefaultReqAck(campSettings.requireDirectiveAckDefault);
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تحميل القرارات والتعاميم',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [canCreate, isDemoMode, pushToast, user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const buildCurrentTarget = (): AdminDirectiveTarget => {
    const unit = units.find((u) => u.id === fTargetUnitId);
    const person = staff.find((s) => s.id === fTargetUserId);
    return {
      targetType: fTargetType,
      departmentCode: fTargetType === 'department' ? fTargetDept : null,
      departmentNameAr:
        fTargetType === 'department' ? DEPARTMENTS_CATALOG[fTargetDept]?.nameAr || fTargetDept : null,
      orgUnitId: fTargetType === 'org_unit' ? fTargetUnitId || null : null,
      orgUnitNameAr: fTargetType === 'org_unit' ? unit?.nameAr || null : null,
      roleCode: fTargetType === 'role' ? fTargetRole : null,
      userId: fTargetType === 'user' ? fTargetUserId || null : null,
      userName: fTargetType === 'user' ? person?.fullName || null : null,
    };
  };

  const formatTargetLabel = (t: AdminDirectiveTarget): string => {
    if (t.targetType === 'all') return 'جميع منسوبي المعسكر';
    if (t.targetType === 'department') {
      return `قسم ${t.departmentNameAr || (t.departmentCode ? DEPARTMENTS_CATALOG[t.departmentCode]?.nameAr : '') || ''}`;
    }
    if (t.targetType === 'org_unit') {
      const unitName = t.orgUnitNameAr || units.find((u) => u.id === t.orgUnitId)?.nameAr || '';
      return `وحدة ${unitName}`;
    }
    if (t.targetType === 'role') {
      return `دور ${ROLE_LABELS[t.roleCode || 'admin']}`;
    }
    return t.userName || staff.find((s) => s.id === t.userId)?.fullName || 'موظف محدد';
  };

  const handleAddTarget = () => {
    const candidate = buildCurrentTarget();
    if (candidate.targetType === 'org_unit' && !candidate.orgUnitId) return;
    if (candidate.targetType === 'user' && !candidate.userId) return;
    if (candidate.targetType === 'all') {
      setFTargets([DEFAULT_ALL_TARGET]);
      return;
    }
    setFTargets((prev) => {
      const withoutAll = prev.filter((item) => item.targetType !== 'all');
      const exists = withoutAll.some(
        (item) =>
          item.targetType === candidate.targetType &&
          (item.departmentCode || null) === (candidate.departmentCode || null) &&
          (item.orgUnitId || null) === (candidate.orgUnitId || null) &&
          (item.roleCode || null) === (candidate.roleCode || null) &&
          (item.userId || null) === (candidate.userId || null),
      );
      return exists ? withoutAll : [...withoutAll, candidate];
    });
  };

  const handleRemoveTarget = (idx: number) => {
    setFTargets((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      return next.length > 0 ? next : [DEFAULT_ALL_TARGET];
    });
  };

  const openCreate = () => {
    setEditingDir(null);
    setFDate(new Date().toISOString().slice(0, 10));
    setFType('directive');
    setFPriority('normal');
    setFTitle('');
    setFSummary('');
    setFBody('');
    setFIssuingDept('general_admin');
    setFReqAck(defaultReqAck);
    setFEffFrom(new Date().toISOString().slice(0, 10));
    setFEffTo('');
    setFTargetType('all');
    setFTargetDept('warehouses');
    setFTargetUnitId(units[0]?.id || '');
    setFTargetRole('warehouse_manager');
    setFTargetUserId(staff[0]?.id || '');
    setFTargets([DEFAULT_ALL_TARGET]);
    setFFile(null);
    setEditorOpen(true);
  };

  const openEdit = (row: AdminDirective) => {
    setEditingDir(row);
    setFDate(row.directiveDate);
    setFType(row.directiveType);
    setFPriority(row.priority);
    setFTitle(row.title);
    setFSummary(row.summary || '');
    setFBody(row.body);
    setFIssuingDept(row.issuingDepartmentCode);
    setFReqAck(row.requiresAcknowledgment);
    setFEffFrom(row.effectiveFrom);
    setFEffTo(row.effectiveTo || '');
    const t0 = row.targets[0];
    setFTargetType(t0?.targetType || 'all');
    if (t0?.departmentCode) setFTargetDept(t0.departmentCode);
    if (t0?.orgUnitId) setFTargetUnitId(t0.orgUnitId);
    if (t0?.roleCode) setFTargetRole(t0.roleCode);
    if (t0?.userId) setFTargetUserId(t0.userId);
    setFTargets(row.targets.length > 0 ? [...row.targets] : [DEFAULT_ALL_TARGET]);
    setFFile(null);
    setEditorOpen(true);
  };

  const handleSaveDraft = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    try {
      const targets: AdminDirectiveTarget[] =
        fTargets.length === 1 && fTargets[0].targetType === 'all' && fTargetType !== 'all'
          ? [buildCurrentTarget()]
          : fTargets.length > 0
            ? fTargets
            : [buildCurrentTarget()];
      const saved = await generalAdminService.saveDraftDirective(isDemoMode, user, {
        id: editingDir?.id,
        directiveDate: fDate,
        directiveType: fType,
        priority: fPriority,
        title: fTitle,
        summary: fSummary,
        body: fBody,
        issuingDepartmentCode: fIssuingDept,
        requiresAcknowledgment: fReqAck,
        effectiveFrom: fEffFrom,
        effectiveTo: fEffTo || null,
        attachmentPath: editingDir?.attachmentPath || null,
        targets,
      });

      if (fFile) {
        await generalAdminService.uploadAdminDocumentAttachment(isDemoMode, 'directive', saved.id, fFile);
      }

      pushToast({type: 'success', title: 'تم حفظ مسودة القرار بنجاح'});
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ القرار',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const openDetails = useCallback(
    async (row: AdminDirective) => {
      setSelected(row);
      setAckNotes('');
      setAcksList([]);
      if (user && ['published', 'archived'].includes(row.status)) {
        try {
          await generalAdminService.markDirectiveRead(isDemoMode, user, row.id);
          if (canApprove || hasPermission('general_admin.reports.view')) {
            const list = await generalAdminService.fetchDirectiveAcknowledgments(isDemoMode, row.id);
            setAcksList(list);
          }
          await loadData();
        } catch {
          // ignore mark read failure for non-targets
        }
      }
    },
    [canApprove, hasPermission, isDemoMode, loadData, user],
  );

  useEffect(() => {
    if (!initialDocId || loading) return;
    const match = directives.find((d) => d.id === initialDocId);
    if (match) {
      void openDetails(match);
      onClearInitialDoc?.();
    }
  }, [directives, initialDocId, loading, onClearInitialDoc, openDetails]);

  const runAction = async (fn: () => Promise<void>, successTitle: string) => {
    setSaving(true);
    try {
      await fn();
      pushToast({type: 'success', title: successTitle});
      setSelected(null);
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

  const filtered =
    statusFilter === 'all' ? directives : directives.filter((d) => d.status === statusFilter);

  const columns: DataTableColumn<AdminDirective>[] = [
    {
      key: 'directiveNumber',
      header: 'الرقم والنوع',
      sortable: true,
      sortValue: (r) => r.directiveNumber,
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">
            {r.directiveNumber}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {DIRECTIVE_TYPE_LABELS[r.directiveType]} · {r.directiveDate}
          </p>
        </div>
      ),
    },
    {
      key: 'title',
      header: 'العنوان والمستهدفون',
      render: (r) => (
        <div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{r.title}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {r.targets.map((t) =>
              t.targetType === 'all'
                ? 'جميع منسوبي المعسكر'
                : t.targetType === 'department'
                  ? `قسم ${t.departmentNameAr || t.departmentCode}`
                  : t.targetType === 'org_unit'
                    ? `وحدة ${t.orgUnitNameAr || ''}`
                    : t.targetType === 'role'
                      ? `دور ${ROLE_LABELS[t.roleCode || 'admin']}`
                      : t.userName || 'موظف محدد',
            ).join('، ')}
          </p>
        </div>
      ),
    },
    {
      key: 'priority',
      header: 'الأولوية',
      render: (r) => (
        <StatusLabel
          tone={DIRECTIVE_PRIORITY_META[r.priority].tone}
          label={DIRECTIVE_PRIORITY_META[r.priority].label}
        />
      ),
    },
    {
      key: 'status',
      header: 'الحالة والاعتماد',
      render: (r) => (
        <div className="space-y-1">
          <StatusLabel
            tone={DIRECTIVE_STATUS_META[r.status].tone}
            label={DIRECTIVE_STATUS_META[r.status].label}
          />
          {r.status === 'published' && r.requiresAcknowledgment ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {r.myAck?.acknowledgedAt ? 'تم إقرارك بالاطلاع' : 'بانتظار إقرارك'}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'إجراء',
      align: 'end',
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => void openDetails(r)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>عرض</span>
          </button>
          {canCreate &&
          ['draft', 'rejected'].includes(r.status) &&
          (r.createdBy === user?.id || user?.roleCode === 'admin') ? (
            <button
              type="button"
              onClick={() => openEdit(r)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <Edit3 className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      ),
    },
  ];

  const isSelectedCreator = Boolean(
    user && selected && (selected.createdBy === user.id || selected.submittedBy === user.id),
  );
  const canEditOrDeleteSelected = Boolean(
    canCreate &&
      selected &&
      (selected.createdBy === user?.id || user?.roleCode === 'admin'),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            القرارات والتوجيهات والتعاميم الإدارية
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            إصدار واعتماد ونشر القرارات والتعاميم مع فرض فصل المهام الصارم وتوثيق الإقرار بالاطلاع غير القابل للتعديل.
          </p>
        </div>

        {canCreate ? (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" />
            <span>مسودة قرار / تعميم</span>
          </button>
        ) : null}
      </div>

      {canCreate && readiness && !readiness.isReady ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">تنبيه فصل المهام قبل الإرسال للاعتماد</p>
            <p className="mt-0.5">{readiness.messageAr}</p>
          </div>
        </div>
      ) : null}

      <DataTable
        rows={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        isLoading={loading}
        searchPlaceholder="ابحث برقم القرار أو العنوان..."
        searchFilter={(r, q) =>
          r.directiveNumber.toLowerCase().includes(q) || r.title.toLowerCase().includes(q)
        }
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        filterOptions={[
          {value: 'all', label: 'الكل'},
          {value: 'draft', label: 'مسودة'},
          {value: 'pending_approval', label: 'بانتظار الاعتماد'},
          {value: 'approved', label: 'معتمد'},
          {value: 'published', label: 'منشور'},
          {value: 'archived', label: 'مؤرشف'},
        ]}
      />

      {/* Editor Modal */}
      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingDir ? `تعديل مسودة (${editingDir.directiveNumber})` : 'إعداد قرار / تعميم جديد'}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveDraft} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">النوع *</label>
              <select
                value={fType}
                onChange={(e) => setFType(e.target.value as AdminDirectiveType)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {Object.entries(DIRECTIVE_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">الأولوية *</label>
              <select
                value={fPriority}
                onChange={(e) => setFPriority(e.target.value as AdminDirectivePriority)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {Object.entries(DIRECTIVE_PRIORITY_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">تاريخ القرار *</label>
              <input
                type="date"
                required
                value={fDate}
                onChange={(e) => setFDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">عنوان القرار / التعميم *</label>
            <input
              type="text"
              required
              value={fTitle}
              onChange={(e) => setFTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">ملخص تنفيذي</label>
            <input
              type="text"
              value={fSummary}
              onChange={(e) => setFSummary(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">نص القرار الكامل *</label>
            <textarea
              rows={4}
              required
              value={fBody}
              onChange={(e) => setFBody(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold">الفئة المستهدفة *</label>
                <select
                  value={fTargetType}
                  onChange={(e) => setFTargetType(e.target.value as AdminDirectiveTargetType)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="all">جميع منسوبي المعسكر</option>
                  <option value="department">قسم محدد</option>
                  <option value="org_unit">وحدة تنظيمية محددة</option>
                  <option value="role">دور وظيفي محدد</option>
                  <option value="user">موظف محدد</option>
                </select>
              </div>

              {fTargetType === 'department' ? (
                <div>
                  <label className="mb-1 block text-xs font-semibold">القسم المستهدف</label>
                  <select
                    value={fTargetDept}
                    onChange={(e) => setFTargetDept(e.target.value as DepartmentCode)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    {Object.values(DEPARTMENTS_CATALOG).map((d) => (
                      <option key={d.code} value={d.code}>
                        {d.nameAr}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              {fTargetType === 'org_unit' ? (
                <div>
                  <label className="mb-1 block text-xs font-semibold">الوحدة المستهدفة</label>
                  <select
                    value={fTargetUnitId}
                    onChange={(e) => setFTargetUnitId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.nameAr}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              {fTargetType === 'role' ? (
                <div>
                  <label className="mb-1 block text-xs font-semibold">الدور الوظيفي</label>
                  <select
                    value={fTargetRole}
                    onChange={(e) => setFTargetRole(e.target.value as RoleCode)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="admin">المدير العام</option>
                    <option value="accountant">مسؤول الحسابات</option>
                    <option value="warehouse_manager">مسؤول المخازن</option>
                  </select>
                </div>
              ) : null}

              {fTargetType === 'user' ? (
                <div>
                  <label className="mb-1 block text-xs font-semibold">الموظف المستهدف</label>
                  <select
                    value={fTargetUserId}
                    onChange={(e) => setFTargetUserId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    {staff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {fTargets.map((t, idx) => (
                  <span
                    key={`${t.targetType}-${t.departmentCode || ''}-${t.orgUnitId || ''}-${t.roleCode || ''}-${t.userId || ''}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <span>{formatTargetLabel(t)}</span>
                    {fTargets.length > 1 || t.targetType !== 'all' ? (
                      <button
                        type="button"
                        onClick={() => handleRemoveTarget(idx)}
                        className="text-slate-400 hover:text-red-600"
                        aria-label="حذف الفئة المستهدفة"
                      >
                        ×
                      </button>
                    ) : null}
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={handleAddTarget}
                className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-50 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-400"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة للقائمة</span>
              </button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">سارٍ من تاريخ</label>
              <input
                type="date"
                required
                value={fEffFrom}
                onChange={(e) => setFEffFrom(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">ينتهي في (اختياري)</label>
              <input
                type="date"
                value={fEffTo}
                onChange={(e) => setFEffTo(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">مرفق PDF / صورة</label>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300">
                <FileUp className="h-3.5 w-3.5" />
                <span className="truncate">{fFile ? fFile.name : 'اختيار ملف مرفق'}</span>
                <input
                  type="file"
                  className="sr-only"
                  onChange={(e) => setFFile(e.target.files?.[0] || null)}
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <label className="inline-flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={fReqAck}
                onChange={(e) => setFReqAck(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              <span>يتطلب إقراراً رسمياً بالاطلاع من المستهدفين</span>
            </label>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium dark:border-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {saving ? 'جارٍ الحفظ...' : 'حفظ كمسودة'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Details & Lifecycle Modal */}
      <Modal
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `${selected.directiveNumber} — ${selected.title}` : ''}
        description={
          selected
            ? `${DIRECTIVE_TYPE_LABELS[selected.directiveType]} · بتاريخ ${selected.directiveDate} · أعده ${selected.createdByName}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {selected ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusLabel
                tone={DIRECTIVE_STATUS_META[selected.status].tone}
                label={DIRECTIVE_STATUS_META[selected.status].label}
              />
              <StatusLabel
                tone={DIRECTIVE_PRIORITY_META[selected.priority].tone}
                label={DIRECTIVE_PRIORITY_META[selected.priority].label}
              />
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

            {selected.rejectionReason ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                سبب الرفض: {selected.rejectionReason}
              </div>
            ) : null}

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-200">
              {selected.summary ? (
                <p className="mb-2 font-semibold text-slate-900 dark:text-slate-100">{selected.summary}</p>
              ) : null}
              <p className="whitespace-pre-line">{selected.body}</p>
            </div>

            {/* Workflow Controls */}
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
              {canEditOrDeleteSelected && ['draft', 'rejected'].includes(selected.status) ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    void runAction(
                      () => generalAdminService.submitDirective(isDemoMode, user!, selected.id),
                      'تم إرسال القرار للاعتماد',
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>إرسال للاعتماد</span>
                </button>
              ) : null}

              {canEditOrDeleteSelected && selected.status === 'draft' ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    void runAction(
                      () => generalAdminService.deleteDraftDirective(isDemoMode, selected.id),
                      'تم حذف المسودة',
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>حذف المسودة</span>
                </button>
              ) : null}

              {canApprove && selected.status === 'pending_approval' ? (
                isSelectedCreator ? (
                  <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                    فصل المهام: لا يمكنك اعتماد أو رفض قرار أعددته بنفسك.
                  </span>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        void runAction(
                          () => generalAdminService.approveDirective(isDemoMode, user!, selected.id),
                          'تم اعتماد القرار بنجاح',
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>اعتماد القرار</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setRejectOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900/50 dark:text-red-400"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>رفض وإعادة</span>
                    </button>
                  </>
                )
              ) : null}

              {canApprove && selected.status === 'approved' ? (
                isSelectedCreator ? (
                  <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                    فصل المهام: يتطلب النشر مستخدماً مستقلاً عن منشئ القرار.
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void runAction(
                        () => generalAdminService.publishDirective(isDemoMode, user!, selected.id),
                        'تم نشر وتعميم القرار للمستهدفين',
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>نشر وتعميم القرار</span>
                  </button>
                )
              ) : null}

              {canApprove && selected.status === 'published' ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    void runAction(
                      () => generalAdminService.archiveDirective(isDemoMode, selected.id),
                      'تمت أرشفة القرار',
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium dark:border-slate-700"
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>أرشفة</span>
                </button>
              ) : null}
            </div>

            {/* Acknowledgment Action */}
            {selected.status === 'published' && selected.requiresAcknowledgment ? (
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                {selected.myAck?.acknowledgedAt ? (
                  <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    تم توثيق إقرارك بالاطلاع بتاريخ{' '}
                    {new Date(selected.myAck.acknowledgedAt).toLocaleString('ar-SA')} (سجل موثق غير قابل للتعديل).
                  </p>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      توثيق الإقرار بالاطلاع والالتزام
                    </p>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        placeholder="ملاحظة اختيارية..."
                        value={ackNotes}
                        onChange={(e) => setAckNotes(e.target.value)}
                        className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void runAction(
                            () =>
                              generalAdminService.acknowledgeDirective(
                                isDemoMode,
                                user!,
                                selected.id,
                                ackNotes,
                              ),
                            'تم تسجيل إقرارك بالاطلاع بنجاح',
                          )
                        }
                        className="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                      >
                        أقر بالاطلاع والالتزام
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            {/* Compliance list for approvers */}
            {acksList.length > 0 ? (
              <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  سجل القراءة والإقرار ({acksList.length})
                </p>
                <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
                  {acksList.map((a) => (
                    <div key={a.id} className="flex items-center justify-between px-3 py-2">
                      <div>
                        <span className="font-semibold">{a.userName}</span>
                        {a.ackNotes ? (
                          <p className="text-[11px] text-slate-500">{a.ackNotes}</p>
                        ) : null}
                      </div>
                      <StatusLabel
                        tone={a.acknowledgedAt ? 'success' : 'neutral'}
                        label={a.acknowledgedAt ? 'أقر بالاطلاع' : 'قرأ فقط'}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Reject Reason Modal */}
      <Modal
        isOpen={rejectOpen}
        onClose={() => setRejectOpen(false)}
        title="رفض القرار وإعادته للتعديل"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!selected || !user) return;
            void runAction(
              () => generalAdminService.rejectDirective(isDemoMode, user, selected.id, rejectReason),
              'تم رفض القرار وإعادته للمنشئ',
            );
          }}
          className="space-y-4"
        >
          <div>
            <label className="mb-1 block text-xs font-semibold">سبب الرفض *</label>
            <textarea
              rows={3}
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium dark:border-slate-700"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
            >
              تأكيد الرفض
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
