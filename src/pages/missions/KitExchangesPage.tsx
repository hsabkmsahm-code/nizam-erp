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
  ExchangeReturnCondition,
  MissionDocStatus,
  MissionKitItemConfig,
  Trainee,
  TraineeCustodyItem,
  TraineeKitExchange,
  Warehouse,
} from '@/src/types/erp';

interface ExchangeDraftLine {
  localId: string;
  custodyItemId: string;
  returnedCondition: ExchangeReturnCondition;
  exchangeReason: string;
  replacementItemId: string;
  replacementVariantLabel: string;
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
  posted: {label: 'مرحّل ومستبدل', tone: 'success'},
  rejected: {label: 'مرفوض', tone: 'error'},
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatQty(v: number): string {
  return v.toLocaleString('en-US', {maximumFractionDigits: 4});
}

function makeEmptyLine(idx: number): ExchangeDraftLine {
  return {
    localId: `exl-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    custodyItemId: '',
    returnedCondition: 'reusable',
    exchangeReason: '',
    replacementItemId: '',
    replacementVariantLabel: '',
    quantity: '1',
    notes: '',
  };
}

export function KitExchangesPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [exchanges, setExchanges] = useState<TraineeKitExchange[]>([]);
  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [custodyItems, setCustodyItems] = useState<TraineeCustodyItem[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [kitItems, setKitItems] = useState<MissionKitItemConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<TraineeKitExchange | null>(null);
  const [traineeId, setTraineeId] = useState('');
  const [exchangeDate, setExchangeDate] = useState(todayIso());
  const [warehouseId, setWarehouseId] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<ExchangeDraftLine[]>([makeEmptyLine(1)]);
  const [savingDraft, setSavingDraft] = useState(false);

  const [detailDoc, setDetailDoc] = useState<TraineeKitExchange | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const canCreate = hasPermission('missions.exchanges.create');
  const canSubmit = hasPermission('missions.exchanges.submit');
  const canApprove = hasPermission('missions.exchanges.approve');
  const canPost = hasPermission('missions.exchanges.post');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [exList, trnList, custList, whList, kiList] = await Promise.all([
        missionsService.fetchKitExchanges(isDemoMode),
        missionsService.fetchTrainees(isDemoMode),
        missionsService.fetchCustodyItems(isDemoMode),
        inventoryService.fetchWarehouses(isDemoMode),
        missionsService.fetchKitItemConfigs(isDemoMode),
      ]);
      setExchanges(exList);
      setTrainees(trnList);
      setCustodyItems(custList);
      setWarehouses(whList.filter((w) => w.isActive));
      setKitItems(kiList.filter((k) => k.isActive));
      setDetailDoc((prev) => (prev ? exList.find((d) => d.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل محاضر استبدال المهمات.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const traineesWithOpenCustody = useMemo(() => {
    const idsWithCustody = new Set(
      custodyItems.filter((c) => c.remainingQuantity > 0).map((c) => c.traineeId),
    );
    return trainees.filter((t) => !t.custodyClosed && idsWithCustody.has(t.id));
  }, [custodyItems, trainees]);

  const traineeCustodyOptions = useMemo(
    () => custodyItems.filter((c) => c.traineeId === traineeId && c.remainingQuantity > 0),
    [custodyItems, traineeId],
  );

  const openCreateModal = () => {
    if (traineesWithOpenCustody.length === 0 || warehouses.length === 0) {
      pushToast({
        type: 'warning',
        title: 'لا توجد عهد مفتوحة للاستبدال',
        description: 'يتطلب الاستبدال وجود متدرب بعهدة مفتوحة ومستودع نشط.',
      });
      return;
    }
    setEditingDoc(null);
    setTraineeId(traineesWithOpenCustody[0].id);
    setExchangeDate(todayIso());
    setWarehouseId(warehouses[0].id);
    setNotes('');
    setLines([makeEmptyLine(1)]);
    setEditorOpen(true);
  };

  const openEditModal = (doc: TraineeKitExchange) => {
    setEditingDoc(doc);
    setTraineeId(doc.traineeId);
    setExchangeDate(doc.exchangeDate);
    setWarehouseId(doc.warehouseId);
    setNotes(doc.notes || '');
    setLines(
      doc.lines.map((l, idx) => ({
        localId: l.id || `eex-${idx}`,
        custodyItemId: l.custodyItemId,
        returnedCondition: l.returnedCondition,
        exchangeReason: l.exchangeReason,
        replacementItemId: l.replacementItemId,
        replacementVariantLabel: l.replacementVariantLabel || '',
        quantity: String(l.quantity),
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
      returnedCondition: ExchangeReturnCondition;
      exchangeReason: string;
      replacementItemId?: string;
      replacementVariantLabel?: string;
      quantity: number;
      notes?: string;
    }[] = [];

    for (const row of lines) {
      const qty = Number(row.quantity);
      if (!row.custodyItemId || !row.exchangeReason.trim() || Number.isNaN(qty) || qty <= 0) {
        pushToast({
          type: 'warning',
          title: 'أكمل بنود الاستبدال',
          description: 'حدد بند العهدة وسبب الاستبدال وكمية موجبة صحيحة.',
        });
        return;
      }
      parsedLines.push({
        custodyItemId: row.custodyItemId,
        returnedCondition: row.returnedCondition,
        exchangeReason: row.exchangeReason,
        replacementItemId: row.replacementItemId || undefined,
        replacementVariantLabel: row.replacementVariantLabel || undefined,
        quantity: qty,
        notes: row.notes,
      });
    }

    setSavingDraft(true);
    try {
      const payload = {
        traineeId,
        exchangeDate,
        warehouseId,
        notes,
        lines: parsedLines,
      };
      if (editingDoc) {
        await missionsService.updateDraftKitExchange(isDemoMode, editingDoc.id, payload);
        pushToast({type: 'success', title: 'تم تحديث مسودة محضر الاستبدال'});
      } else {
        await missionsService.createDraftKitExchange(isDemoMode, payload, user.id, user.fullName);
        pushToast({type: 'success', title: 'تم إنشاء مسودة محضر الاستبدال'});
      }
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ محضر الاستبدال',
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
      await missionsService.workflowKitExchange(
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
            ? 'تم إرسال محضر الاستبدال للاعتماد'
            : action === 'approve'
              ? 'تم اعتماد محضر الاستبدال'
              : action === 'reject'
                ? 'تم رفض المحضر'
                : `تم ترحيل محضر الاستبدال ${detailDoc.exchangeNumber}`,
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
    () => (statusFilter === 'all' ? exchanges : exchanges.filter((e) => e.status === statusFilter)),
    [exchanges, statusFilter],
  );

  const columns: DataTableColumn<TraineeKitExchange>[] = [
    {
      key: 'exchangeNumber',
      header: 'رقم المحضر',
      sortable: true,
      sortValue: (r) => r.exchangeNumber,
      render: (r) => <span className="font-mono text-xs font-semibold">{r.exchangeNumber}</span>,
    },
    {
      key: 'exchangeDate',
      header: 'التاريخ',
      sortable: true,
      sortValue: (r) => r.exchangeDate,
      render: (r) => <span className="font-mono text-xs">{r.exchangeDate}</span>,
    },
    {
      key: 'trainee',
      header: 'المتدرب',
      render: (r) => (
        <div>
          <p className="text-xs font-semibold">{r.traineeName}</p>
          <p className="text-[11px] text-slate-500">
            {r.traineeNumber} · {r.batchNameAr}
          </p>
        </div>
      ),
    },
    {
      key: 'warehouse',
      header: 'المستودع',
      render: (r) => <span className="text-xs">{r.warehouseNameAr}</span>,
    },
    {
      key: 'linesCount',
      header: 'البنود',
      align: 'end',
      render: (r) => <span className="font-mono text-xs font-semibold">{r.lines.length}</span>,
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
            استبدال المهمات والتجهيزات (تبديل المقاس أو التالف)
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            القطعة المعادة بحالة «صالحة» تعود للمستودع، بينما القطعة «التالفة» لا تعود للمخزون ويُصرف البديل في حركة مزدوجة متزامنة.
          </p>
        </div>

        {canCreate ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Plus className="h-4 w-4" />
            <span>محضر استبدال جديد</span>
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
          r.exchangeNumber.toLowerCase().includes(q) ||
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
        emptyTitle="لا توجد محاضر استبدال"
        emptyDescription="أنشئ محضر استبدال لتبديل مقاس غير مناسب أو قطعة تالفة من عهدة المتدرب."
      />

      {/* Create / Edit Modal */}
      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        maxWidthClass="max-w-5xl"
        title={editingDoc ? `تعديل محضر الاستبدال ${editingDoc.exchangeNumber}` : 'إنشاء مسودة محضر استبدال'}
      >
        <form onSubmit={handleSaveDraft} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                المتدرب
              </label>
              <select
                value={traineeId}
                disabled={Boolean(editingDoc)}
                onChange={(e) => {
                  setTraineeId(e.target.value);
                  setLines([makeEmptyLine(1)]);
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
                تاريخ الاستبدال
              </label>
              <input
                type="date"
                dir="ltr"
                value={exchangeDate}
                onChange={(e) => setExchangeDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                المستودع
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
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">بنود الاستبدال</h3>
              <button
                type="button"
                onClick={() => setLines((prev) => [...prev, makeEmptyLine(prev.length + 1)])}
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
                    <th className="px-2 py-2">بند العهدة المعاد</th>
                    <th className="w-32 px-2 py-2">حالة المعاد</th>
                    <th className="min-w-[150px] px-2 py-2">سبب الاستبدال</th>
                    <th className="min-w-[150px] px-2 py-2">الصنف البديل</th>
                    <th className="w-28 px-2 py-2">المقاس الجديد</th>
                    <th className="w-20 px-2 py-2">الكمية</th>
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
                                      replacementItemId: cust?.itemId || r.replacementItemId,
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
                          value={row.returnedCondition}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((r) =>
                                r.localId === row.localId
                                  ? {...r, returnedCondition: e.target.value as ExchangeReturnCondition}
                                  : r,
                              ),
                            )
                          }
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        >
                          <option value="reusable">صالح للمخزون</option>
                          <option value="damaged">تالف (لا يعود)</option>
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={row.exchangeReason}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((r) =>
                                r.localId === row.localId ? {...r, exchangeReason: e.target.value} : r,
                              ),
                            )
                          }
                          required
                          placeholder="تبديل مقاس / تلف..."
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <select
                          value={row.replacementItemId}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((r) =>
                                r.localId === row.localId ? {...r, replacementItemId: e.target.value} : r,
                              ),
                            )
                          }
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        >
                          <option value="">نفس الصنف</option>
                          {kitItems.map((ki) => (
                            <option key={ki.itemId} value={ki.itemId}>
                              {ki.itemCode} — {ki.itemNameAr}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={row.replacementVariantLabel}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((r) =>
                                r.localId === row.localId
                                  ? {...r, replacementVariantLabel: e.target.value}
                                  : r,
                              ),
                            )
                          }
                          placeholder="مقاس 43 / XL"
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </td>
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
        title={detailDoc ? `محضر استبدال مهمة ${detailDoc.exchangeNumber}` : ''}
        description={
          detailDoc ? `${detailDoc.traineeName} (${detailDoc.traineeNumber}) · ${detailDoc.warehouseNameAr}` : ''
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
                <p className="text-slate-500">التاريخ</p>
                <p className="mt-1 font-mono font-semibold">{detailDoc.exchangeDate}</p>
              </div>
              <div>
                <p className="text-slate-500">المسؤول</p>
                <p className="mt-1 font-semibold">{detailDoc.createdByName}</p>
              </div>
              <div>
                <p className="text-slate-500">المعتمد</p>
                <p className="mt-1 font-semibold">{detailDoc.approvedByName || '—'}</p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2">القطعة المعادة</th>
                    <th className="px-3 py-2">حالتها</th>
                    <th className="px-3 py-2">البديل الجديد</th>
                    <th className="px-3 py-2">الكمية</th>
                    <th className="px-3 py-2">السبب</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailDoc.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2">
                        {l.returnedItemNameAr} {l.oldVariantLabel ? `(${l.oldVariantLabel})` : ''}
                      </td>
                      <td className="px-3 py-2">
                        <StatusLabel
                          tone={l.returnedCondition === 'reusable' ? 'success' : 'error'}
                          label={l.returnedCondition === 'reusable' ? 'صالحة (تعاد للمخزون)' : 'تالفة'}
                        />
                      </td>
                      <td className="px-3 py-2">
                        {l.replacementItemNameAr}{' '}
                        {l.replacementVariantLabel ? `(${l.replacementVariantLabel})` : ''}
                      </td>
                      <td className="px-3 py-2 font-mono font-bold tabular-nums">{formatQty(l.quantity)}</td>
                      <td className="px-3 py-2">{l.exchangeReason}</td>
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
                  <span>اعتماد الاستبدال</span>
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
                  <span>ترحيل وتحديث المخزون والعهدة</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
