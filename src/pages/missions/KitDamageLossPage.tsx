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
  DamageLossScope,
  DamageLossType,
  InventoryItem,
  KitDamageLossReport,
  MissionDocStatus,
  Trainee,
  TraineeCustodyItem,
  Warehouse,
} from '@/src/types/erp';

interface DamageDraftLine {
  localId: string;
  custodyItemId: string;
  itemId: string;
  variantLabel: string;
  quantity: string;
  notes: string;
}

const STATUS_META: Record<
  MissionDocStatus,
  {label: string; tone: 'neutral' | 'warning' | 'success' | 'error'}
> = {
  draft: {label: 'مسودة', tone: 'neutral'},
  pending_approval: {label: 'بانتظار الاعتماد', tone: 'warning'},
  approved: {label: 'معتمد (بانتظار الترحيل)', tone: 'warning'},
  posted: {label: 'مرحّل ومثبت', tone: 'success'},
  rejected: {label: 'مرفوض', tone: 'error'},
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatQty(v: number): string {
  return v.toLocaleString('en-US', {maximumFractionDigits: 4});
}

function makeEmptyLine(idx: number): DamageDraftLine {
  return {
    localId: `dll-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    custodyItemId: '',
    itemId: '',
    variantLabel: '',
    quantity: '1',
    notes: '',
  };
}

export function KitDamageLossPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [reports, setReports] = useState<KitDamageLossReport[]>([]);
  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [custodyItems, setCustodyItems] = useState<TraineeCustodyItem[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<KitDamageLossReport | null>(null);
  const [reportDate, setReportDate] = useState(todayIso());
  const [reportType, setReportType] = useState<DamageLossType>('damage');
  const [reportScope, setReportScope] = useState<DamageLossScope>('trainee_custody');
  const [traineeId, setTraineeId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [reason, setReason] = useState('');
  const [description, setDescription] = useState('');
  const [attachmentRef, setAttachmentRef] = useState('');
  const [lines, setLines] = useState<DamageDraftLine[]>([makeEmptyLine(1)]);
  const [savingDraft, setSavingDraft] = useState(false);

  const [detailDoc, setDetailDoc] = useState<KitDamageLossReport | null>(null);
  const [decisionNotes, setDecisionNotes] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const canCreate = hasPermission('missions.damage_loss.create');
  const canSubmit = hasPermission('missions.damage_loss.submit');
  const canApprove = hasPermission('missions.damage_loss.approve');
  const canPost = hasPermission('missions.damage_loss.post');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [repList, trnList, custList, whList, itmList] = await Promise.all([
        missionsService.fetchDamageLossReports(isDemoMode),
        missionsService.fetchTrainees(isDemoMode),
        missionsService.fetchCustodyItems(isDemoMode),
        inventoryService.fetchWarehouses(isDemoMode),
        inventoryService.fetchItems(isDemoMode),
      ]);
      setReports(repList);
      setTrainees(trnList);
      setCustodyItems(custList);
      setWarehouses(whList.filter((w) => w.isActive));
      setItems(itmList.filter((i) => i.isActive));
      setDetailDoc((prev) => (prev ? repList.find((d) => d.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل محاضر التالف والمفقود.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const traineesWithCustody = useMemo(() => {
    const ids = new Set(custodyItems.filter((c) => c.remainingQuantity > 0).map((c) => c.traineeId));
    return trainees.filter((t) => ids.has(t.id));
  }, [custodyItems, trainees]);

  const traineeCustodyOptions = useMemo(
    () => custodyItems.filter((c) => c.traineeId === traineeId && c.remainingQuantity > 0),
    [custodyItems, traineeId],
  );

  const openCreateModal = () => {
    setEditingDoc(null);
    setReportDate(todayIso());
    setReportType('damage');
    const defaultScope: DamageLossScope =
      traineesWithCustody.length > 0 ? 'trainee_custody' : 'warehouse_stock';
    setReportScope(defaultScope);
    setTraineeId(traineesWithCustody[0]?.id || '');
    setWarehouseId(warehouses[0]?.id || '');
    setReason('');
    setDescription('');
    setAttachmentRef('');
    setLines([makeEmptyLine(1)]);
    setEditorOpen(true);
  };

  const openEditModal = (doc: KitDamageLossReport) => {
    setEditingDoc(doc);
    setReportDate(doc.reportDate);
    setReportType(doc.reportType);
    setReportScope(doc.reportScope);
    setTraineeId(doc.traineeId || traineesWithCustody[0]?.id || '');
    setWarehouseId(doc.warehouseId || warehouses[0]?.id || '');
    setReason(doc.reason);
    setDescription(doc.description);
    setAttachmentRef(doc.attachmentPaths.join(', '));
    setLines(
      doc.lines.map((l, idx) => ({
        localId: l.id || `edl-${idx}`,
        custodyItemId: l.custodyItemId || '',
        itemId: l.itemId,
        variantLabel: l.variantLabel || '',
        quantity: String(l.quantity),
        notes: l.notes || '',
      })),
    );
    setEditorOpen(true);
  };

  const handleSaveDraft = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!reason.trim() || !description.trim()) {
      pushToast({type: 'warning', title: 'أدخل سبب وتفاصيل الواقعة.'});
      return;
    }

    const parsedLines: {
      custodyItemId?: string;
      itemId?: string;
      variantLabel?: string;
      quantity: number;
      notes?: string;
    }[] = [];

    for (const row of lines) {
      const qty = Number(row.quantity);
      if (Number.isNaN(qty) || qty <= 0) {
        pushToast({type: 'warning', title: 'أدخل كمية موجبة صحيحة لكل بند.'});
        return;
      }
      if (reportScope === 'trainee_custody' && !row.custodyItemId) {
        pushToast({type: 'warning', title: 'اختر بند العهدة المتأثر بالتلف أو الفقد.'});
        return;
      }
      if (reportScope === 'warehouse_stock' && !row.itemId) {
        pushToast({type: 'warning', title: 'اختر الصنف المخزني المتأثر بالتلف أو الفقد.'});
        return;
      }
      parsedLines.push({
        custodyItemId: reportScope === 'trainee_custody' ? row.custodyItemId : undefined,
        itemId: reportScope === 'warehouse_stock' ? row.itemId : undefined,
        variantLabel: row.variantLabel || undefined,
        quantity: qty,
        notes: row.notes || undefined,
      });
    }

    setSavingDraft(true);
    try {
      const attachmentPaths = attachmentRef
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const payload = {
        reportDate,
        reportType,
        reportScope,
        traineeId: reportScope === 'trainee_custody' ? traineeId : undefined,
        warehouseId: reportScope === 'warehouse_stock' ? warehouseId : undefined,
        reason,
        description,
        attachmentPaths,
        lines: parsedLines,
      };
      if (editingDoc) {
        await missionsService.updateDraftDamageLossReport(isDemoMode, editingDoc.id, payload);
        pushToast({type: 'success', title: 'تم تحديث مسودة محضر التالف/المفقود'});
      } else {
        await missionsService.createDraftDamageLossReport(isDemoMode, payload, user.id, user.fullName);
        pushToast({type: 'success', title: 'تم إنشاء مسودة محضر التالف/المفقود'});
      }
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ المحضر',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingDraft(false);
    }
  };

  const runWorkflow = async (action: 'submit' | 'approve' | 'reject' | 'post', note?: string) => {
    if (!detailDoc || !user) return;
    setActionBusy(true);
    try {
      await missionsService.workflowDamageLossReport(
        isDemoMode,
        action,
        detailDoc.id,
        user.id,
        user.fullName,
        note,
      );
      pushToast({
        type: action === 'reject' ? 'info' : 'success',
        title:
          action === 'submit'
            ? 'تم إرسال المحضر للاعتماد'
            : action === 'approve'
              ? 'تم اعتماد المحضر وإثبات القرار الإداري'
              : action === 'reject'
                ? 'تم رفض المحضر'
                : `تم ترحيل محضر ${detailDoc.reportNumber}`,
      });
      setRejectOpen(false);
      setRejectReason('');
      setDecisionNotes('');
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
    () => (statusFilter === 'all' ? reports : reports.filter((r) => r.status === statusFilter)),
    [reports, statusFilter],
  );

  const columns: DataTableColumn<KitDamageLossReport>[] = [
    {
      key: 'reportNumber',
      header: 'رقم المحضر',
      sortable: true,
      sortValue: (r) => r.reportNumber,
      render: (r) => <span className="font-mono text-xs font-semibold">{r.reportNumber}</span>,
    },
    {
      key: 'reportDate',
      header: 'التاريخ',
      sortable: true,
      sortValue: (r) => r.reportDate,
      render: (r) => <span className="font-mono text-xs">{r.reportDate}</span>,
    },
    {
      key: 'typeScope',
      header: 'النوع والنطاق',
      render: (r) => (
        <div>
          <p className="text-xs font-semibold">{r.reportType === 'damage' ? 'محضر تلف' : 'محضر فقدان'}</p>
          <p className="text-[11px] text-slate-500">
            {r.reportScope === 'trainee_custody'
              ? `عهدة متدرب: ${r.traineeName || ''}`
              : `مخزون مستودع: ${r.warehouseNameAr || ''}`}
          </p>
        </div>
      ),
    },
    {
      key: 'reason',
      header: 'السبب',
      render: (r) => <span className="text-xs">{r.reason}</span>,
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
                setDecisionNotes(r.decisionNotes || '');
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
            محاضر التالف والمفقود المستقلة
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            فصل واضح بين بلاغات عهد المتدربين وبلاغات تلف المخزون مع اعتماد إداري — دون أي غرامات أو خصومات مالية تلقائية.
          </p>
        </div>

        {canCreate ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Plus className="h-4 w-4" />
            <span>محضر تالف/مفقود جديد</span>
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
        searchPlaceholder="ابحث برقم المحضر أو السبب أو المتدرب..."
        searchFilter={(r, q) =>
          r.reportNumber.toLowerCase().includes(q) ||
          r.reason.toLowerCase().includes(q) ||
          (r.traineeName || '').toLowerCase().includes(q) ||
          (r.warehouseNameAr || '').toLowerCase().includes(q)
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
        emptyTitle="لا توجد محاضر تالف ومفقود"
        emptyDescription="تُوثّق هنا حالات التلف أو الفقد في العهدة الشخصية أو مخزون المستودع بمسار اعتماد مستقل."
      />

      {/* Create / Edit Modal */}
      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        maxWidthClass="max-w-4xl"
        title={editingDoc ? `تعديل المحضر ${editingDoc.reportNumber}` : 'إنشاء محضر تالف / مفقود'}
      >
        <form onSubmit={handleSaveDraft} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاريخ الواقعة
              </label>
              <input
                type="date"
                dir="ltr"
                value={reportDate}
                onChange={(e) => setReportDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                نوع البلاغ
              </label>
              <select
                value={reportType}
                onChange={(e) => setReportType(e.target.value as DamageLossType)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="damage">تالف</option>
                <option value="loss">مفقود</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                النطاق
              </label>
              <select
                value={reportScope}
                onChange={(e) => {
                  setReportScope(e.target.value as DamageLossScope);
                  setLines([makeEmptyLine(1)]);
                }}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="trainee_custody">عهدة متدرب (تعديل العهدة فقط)</option>
                <option value="warehouse_stock">مخزون مستودع (تسوية مخزنية)</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {reportScope === 'trainee_custody' ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  المتدرب المعني
                </label>
                <select
                  value={traineeId}
                  onChange={(e) => {
                    setTraineeId(e.target.value);
                    setLines([makeEmptyLine(1)]);
                  }}
                  required
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="">اختر المتدرب...</option>
                  {traineesWithCustody.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.traineeNumber} — {t.fullName}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  المستودع المعني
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
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                السبب المختصر
              </label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
                placeholder="مثال: تلف أثناء التمرين الميداني"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تفاصيل الواقعة
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                مراجع المرفقات (اختياري، مفصولة بفاصلة)
              </label>
              <input
                type="text"
                dir="ltr"
                value={attachmentRef}
                onChange={(e) => setAttachmentRef(e.target.value)}
                placeholder="MEMO-2026-04, PHOTO-01"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">البنود المتأثرة</h3>
              <button
                type="button"
                onClick={() => setLines((prev) => [...prev, makeEmptyLine(prev.length + 1)])}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة بند</span>
              </button>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-2 py-2">
                      {reportScope === 'trainee_custody' ? 'بند العهدة' : 'الصنف المخزني'}
                    </th>
                    {reportScope === 'warehouse_stock' ? (
                      <th className="w-28 px-2 py-2">المقاس/النوع</th>
                    ) : null}
                    <th className="w-24 px-2 py-2">الكمية</th>
                    <th className="min-w-[140px] px-2 py-2">ملاحظات</th>
                    <th className="w-8 px-1 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lines.map((row) => (
                    <tr key={row.localId}>
                      <td className="px-2 py-2">
                        {reportScope === 'trainee_custody' ? (
                          <select
                            value={row.custodyItemId}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((r) =>
                                  r.localId === row.localId ? {...r, custodyItemId: e.target.value} : r,
                                ),
                              )
                            }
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
                        ) : (
                          <select
                            value={row.itemId}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((r) =>
                                  r.localId === row.localId ? {...r, itemId: e.target.value} : r,
                                ),
                              )
                            }
                            required
                            className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            <option value="">اختر الصنف...</option>
                            {items.map((it) => (
                              <option key={it.id} value={it.id}>
                                {it.code} — {it.nameAr}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      {reportScope === 'warehouse_stock' ? (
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
                            className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </td>
                      ) : null}
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          dir="ltr"
                          min="0.0001"
                          step="any"
                          value={row.quantity}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((r) =>
                                r.localId === row.localId ? {...r, quantity: e.target.value} : r,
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
                          value={row.notes}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((r) =>
                                r.localId === row.localId ? {...r, notes: e.target.value} : r,
                              ),
                            )
                          }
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
        title={detailDoc ? `محضر ${detailDoc.reportNumber}` : ''}
        description={
          detailDoc
            ? `${detailDoc.reportType === 'damage' ? 'محضر تلف' : 'محضر فقدان'} · ${
                detailDoc.reportScope === 'trainee_custody'
                  ? `عهدة ${detailDoc.traineeName || ''}`
                  : `مستودع ${detailDoc.warehouseNameAr || ''}`
              }`
            : ''
        }
      >
        {detailDoc ? (
          <div className="space-y-5">
            <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-950/60">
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
                <p className="text-slate-500">تاريخ الواقعة</p>
                <p className="mt-1 font-mono font-semibold">{detailDoc.reportDate}</p>
              </div>
              <div>
                <p className="text-slate-500">القرار الإداري</p>
                <p className="mt-1 font-semibold">{detailDoc.decisionNotes || '—'}</p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
              <p className="font-semibold text-slate-900 dark:text-slate-100">{detailDoc.reason}</p>
              <p className="mt-1 text-slate-600 dark:text-slate-400">{detailDoc.description}</p>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2">الصنف</th>
                    <th className="px-3 py-2">المقاس/النوع</th>
                    <th className="px-3 py-2">الكمية</th>
                    <th className="px-3 py-2">ملاحظات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailDoc.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2 font-semibold">
                        {l.itemCode} — {l.itemNameAr}
                      </td>
                      <td className="px-3 py-2">{l.variantLabel || '—'}</td>
                      <td className="px-3 py-2 font-mono font-bold tabular-nums">
                        {formatQty(l.quantity)} {l.unitNameAr}
                      </td>
                      <td className="px-3 py-2">{l.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {canApprove && detailDoc.status === 'pending_approval' && !isCreator ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  ملاحظات القرار الإداري عند الاعتماد (بدون غرامات مالية تلقائية)
                </label>
                <input
                  type="text"
                  value={decisionNotes}
                  onChange={(e) => setDecisionNotes(e.target.value)}
                  placeholder="مثال: إعفاء لظروف التدريب الميداني واعتماد الإتلاف..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            ) : null}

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
                  onClick={() => void runWorkflow('approve', decisionNotes)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>اعتماد المحضر</span>
                </button>
              ) : null}

              {canApprove && detailDoc.status === 'pending_approval' && isCreator ? (
                <span className="text-xs text-amber-700 dark:text-amber-400">
                  فصل المهام: لا يمكن لمعد المحضر اعتماده بنفسه.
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
                  <span>ترحيل وإغلاق المحضر</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
