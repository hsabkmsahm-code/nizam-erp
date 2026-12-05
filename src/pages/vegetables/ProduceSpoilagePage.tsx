import {CheckCircle2, Edit3, Eye, Plus, Send, ShieldCheck, Trash2, XCircle} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {cateringService, type Phase24SharedReferences} from '@/src/services/cateringService';
import type {
  ItemUnitConversion,
  ProduceKitchenDistribution,
  ProduceSpoilageCause,
  ProduceSpoilageReport,
  ProduceSpoilageScope,
} from '@/src/types/erp';
import {
  PHASE24_STATUS_META,
  PRODUCE_SPOILAGE_CAUSE_LABELS,
  PRODUCE_SPOILAGE_SCOPE_LABELS,
  formatQty,
  todayIso,
} from '@/src/pages/catering/cateringLabels';

interface DraftSpoilageLine {
  localId: string;
  distributionLineId: string;
  itemId: string;
  unitId: string;
  quantity: string;
  notes: string;
}

function makeEmptySpoilageLine(idx: number): DraftSpoilageLine {
  return {
    localId: `sp-ln-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    distributionLineId: '',
    itemId: '',
    unitId: '',
    quantity: '1',
    notes: '',
  };
}

export function ProduceSpoilagePage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [reports, setReports] = useState<ProduceSpoilageReport[]>([]);
  const [distributions, setDistributions] = useState<ProduceKitchenDistribution[]>([]);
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
  const [editingDoc, setEditingDoc] = useState<ProduceSpoilageReport | null>(null);
  const [spoilageDate, setSpoilageDate] = useState(todayIso());
  const [spoilageScope, setSpoilageScope] = useState<ProduceSpoilageScope>('warehouse_stock');
  const [warehouseId, setWarehouseId] = useState('');
  const [distributionId, setDistributionId] = useState('');
  const [spoilageCause, setSpoilageCause] = useState<ProduceSpoilageCause>('storage_spoilage');
  const [causeDetails, setCauseDetails] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftSpoilageLine[]>([makeEmptySpoilageLine(1)]);
  const [savingDraft, setSavingDraft] = useState(false);

  // Detail & Workflow
  const [detailDoc, setDetailDoc] = useState<ProduceSpoilageReport | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const canCreate = hasPermission('vegetables.spoilage.create');
  const canSubmit = hasPermission('vegetables.spoilage.submit');
  const canApprove = hasPermission('vegetables.spoilage.approve');
  const canPost = hasPermission('vegetables.spoilage.post');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [spList, distList, shared, convList] = await Promise.all([
        cateringService.fetchProduceSpoilageReports(isDemoMode),
        cateringService.fetchProduceDistributions(isDemoMode),
        cateringService.fetchSharedReferences(isDemoMode),
        cateringService.fetchUnitConversions(isDemoMode),
      ]);
      setReports(spList);
      setDistributions(distList);
      setRefs(shared);
      setConversions(convList);
      setDetailDoc((prev) => (prev ? spList.find((s) => s.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل محاضر التالف والهالك.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const produceWarehouses = useMemo(
    () =>
      refs.warehouses.filter(
        (w) => w.isActive && (w.warehouseType === 'vegetables' || w.warehouseType === 'general'),
      ),
    [refs.warehouses],
  );
  const postedDistributions = useMemo(
    () => distributions.filter((d) => d.status === 'posted'),
    [distributions],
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

  const selectedDist = useMemo(
    () => postedDistributions.find((d) => d.id === distributionId) ?? null,
    [distributionId, postedDistributions],
  );

  const openNew = () => {
    setEditingDoc(null);
    setSpoilageDate(todayIso());
    setSpoilageScope('warehouse_stock');
    setWarehouseId(produceWarehouses[0]?.id ?? '');
    setDistributionId(postedDistributions[0]?.id ?? '');
    setSpoilageCause('storage_spoilage');
    setCauseDetails('');
    setNotes('');
    setLines([makeEmptySpoilageLine(1)]);
    setEditorOpen(true);
  };

  const openEdit = (doc: ProduceSpoilageReport) => {
    setEditingDoc(doc);
    setSpoilageDate(doc.spoilageDate);
    setSpoilageScope(doc.spoilageScope);
    setWarehouseId(doc.warehouseId);
    setDistributionId(doc.distributionId ?? '');
    setSpoilageCause(doc.spoilageCause);
    setCauseDetails(doc.causeDetails);
    setNotes(doc.notes ?? '');
    setLines(
      doc.lines.map((l, idx) => ({
        localId: `sp-ed-${idx}-${l.id}`,
        distributionLineId: l.distributionLineId ?? '',
        itemId: l.itemId,
        unitId: l.unitId,
        quantity: String(l.quantity),
        notes: l.notes ?? '',
      })),
    );
    setEditorOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!causeDetails.trim()) {
      pushToast({type: 'error', title: 'يجب كتابة تفاصيل سبب التلف أو الهالك.'});
      return;
    }
    if (spoilageScope === 'warehouse_stock' && !warehouseId) {
      pushToast({type: 'error', title: 'يجب اختيار المستودع عند إتلاف رصيد مستودعي.'});
      return;
    }
    if (spoilageScope === 'kitchen_distribution' && !distributionId) {
      pushToast({type: 'error', title: 'يجب اختيار محضر التوزيع المرحّل عند تسجيل هالك المطبخ.'});
      return;
    }
    if (lines.some((l) => !l.itemId || !l.unitId || Number(l.quantity) <= 0)) {
      pushToast({type: 'error', title: 'تأكد من تحديد الصنف والوحدة والكمية (> 0) في جميع البنود.'});
      return;
    }

    setSavingDraft(true);
    try {
      await cateringService.saveProduceSpoilage(
        isDemoMode,
        {
          spoilageId: editingDoc?.id,
          spoilageDate,
          spoilageScope,
          warehouseId: spoilageScope === 'warehouse_stock' ? warehouseId : selectedDist?.warehouseId,
          distributionId: spoilageScope === 'kitchen_distribution' ? distributionId : null,
          spoilageCause,
          causeDetails,
          notes,
          lines: lines.map((l) => ({
            distributionLineId:
              spoilageScope === 'kitchen_distribution' && l.distributionLineId
                ? l.distributionLineId
                : null,
            itemId: l.itemId,
            unitId: l.unitId,
            quantity: Number(l.quantity),
            notes: l.notes,
          })),
        },
        user.id,
        user.fullName,
      );
      pushToast({type: 'success', title: 'تم حفظ مسودة محضر التالف والهالك بنجاح.'});
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر حفظ المحضر.'});
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSubmit = async (doc: ProduceSpoilageReport) => {
    setActionBusy(true);
    try {
      await cateringService.submitProduceSpoilage(isDemoMode, doc.id);
      pushToast({type: 'success', title: `تم إرسال المحضر ${doc.spoilageNumber} للاعتماد.`});
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر إرسال المحضر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprove = async (doc: ProduceSpoilageReport) => {
    if (!user) return;
    setActionBusy(true);
    try {
      await cateringService.approveProduceSpoilage(isDemoMode, doc.id, user.id, user.fullName);
      pushToast({type: 'success', title: `تم اعتماد المحضر ${doc.spoilageNumber}.`});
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
      await cateringService.rejectProduceSpoilage(isDemoMode, detailDoc.id, rejectReason);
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

  const handlePost = async (doc: ProduceSpoilageReport) => {
    setActionBusy(true);
    try {
      await cateringService.postProduceSpoilage(isDemoMode, doc.id);
      pushToast({
        type: 'success',
        title:
          doc.spoilageScope === 'warehouse_stock'
            ? `تم ترحيل المحضر ${doc.spoilageNumber} وخصم الكمية التالفة من رصيد المستودع.`
            : `تم ترحيل محضر هالك المطبخ ${doc.spoilageNumber} (دون خصم مزدوج من رصيد المستودع).`,
      });
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر ترحيل المحضر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const filtered = useMemo(
    () => (statusFilter === 'all' ? reports : reports.filter((r) => r.status === statusFilter)),
    [reports, statusFilter],
  );

  const columns = useMemo<DataTableColumn<ProduceSpoilageReport>[]>(
    () => [
      {
        key: 'num',
        header: 'رقم المحضر',
        sortable: true,
        sortValue: (r) => r.spoilageNumber,
        render: (r) => (
          <div>
            <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
              {r.spoilageNumber}
            </div>
            <div className="text-xs text-slate-500">{r.spoilageDate}</div>
          </div>
        ),
      },
      {
        key: 'scope',
        header: 'النطاق والمستودع',
        render: (r) => (
          <div className="text-xs">
            <div className="font-medium text-slate-900 dark:text-slate-100">
              {PRODUCE_SPOILAGE_SCOPE_LABELS[r.spoilageScope]}
            </div>
            <div className="text-slate-500">
              {r.warehouseNameAr}
              {r.distributionNumber ? ` • توزيع ${r.distributionNumber}` : ''}
            </div>
          </div>
        ),
      },
      {
        key: 'cause',
        header: 'سبب التلف',
        render: (r) => (
          <div className="text-xs">
            <div className="font-medium">{PRODUCE_SPOILAGE_CAUSE_LABELS[r.spoilageCause]}</div>
            <div className="max-w-xs truncate text-slate-500">{r.causeDetails}</div>
          </div>
        ),
      },
      {
        key: 'total',
        header: 'إجمالي التالف (أساسي)',
        sortable: true,
        sortValue: (r) => r.totalSpoilageBaseQuantity,
        render: (r) => (
          <span className="tabular-nums text-xs font-semibold text-red-600 dark:text-red-400">
            {formatQty(r.totalSpoilageBaseQuantity)}
          </span>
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
            <span>عرض / إجراء</span>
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
          توثيق التالف والهالك للخضار والفواكه
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          يفصل النظام بين التالف من رصيد المستودع (الذي يخصم الرصيد عند الترحيل) وهالك التوزيع في المطبخ (الذي يوثق دون خصم مزدوج).
        </p>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      ) : null}

      <DataTable
        rows={filtered}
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
        searchPlaceholder="ابحث برقم المحضر أو السبب أو المستودع..."
        searchFilter={(r, q) =>
          r.spoilageNumber.toLowerCase().includes(q) ||
          r.causeDetails.toLowerCase().includes(q) ||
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
              <span>محضر تالف وهالك جديد</span>
            </button>
          ) : null
        }
      />

      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingDoc ? `تعديل ${editingDoc.spoilageNumber}` : 'تسجيل محضر تالف وهالك'}
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">التاريخ</label>
              <input
                type="date"
                value={spoilageDate}
                onChange={(e) => setSpoilageDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">نطاق التلف</label>
              <select
                value={spoilageScope}
                onChange={(e) => setSpoilageScope(e.target.value as ProduceSpoilageScope)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="warehouse_stock">{PRODUCE_SPOILAGE_SCOPE_LABELS.warehouse_stock}</option>
                <option value="kitchen_distribution">
                  {PRODUCE_SPOILAGE_SCOPE_LABELS.kitchen_distribution}
                </option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {spoilageScope === 'warehouse_stock' ? (
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">المستودع</label>
                <select
                  value={warehouseId}
                  onChange={(e) => setWarehouseId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  required
                >
                  <option value="">اختر المستودع...</option>
                  {produceWarehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.nameAr}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                  محضر التوزيع المرحّل
                </label>
                <select
                  value={distributionId}
                  onChange={(e) => setDistributionId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  required
                >
                  <option value="">اختر محضر التوزيع...</option>
                  {postedDistributions.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.distributionNumber} — {d.targetKitchenSection} ({d.distributionDate})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">تصنيف السبب</label>
              <select
                value={spoilageCause}
                onChange={(e) => setSpoilageCause(e.target.value as ProduceSpoilageCause)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {Object.entries(PRODUCE_SPOILAGE_CAUSE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">تفاصيل السبب</label>
              <input
                type="text"
                value={causeDetails}
                onChange={(e) => setCauseDetails(e.target.value)}
                placeholder="اشرح سبب التلف أو الهالك..."
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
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
              <span className="font-semibold text-slate-900 dark:text-slate-100">الأصناف التالفة</span>
              <button
                type="button"
                onClick={() => setLines((prev) => [...prev, makeEmptySpoilageLine(prev.length + 1)])}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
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
                  {spoilageScope === 'kitchen_distribution' && selectedDist ? (
                    <div className="sm:col-span-5">
                      <select
                        value={ln.distributionLineId}
                        onChange={(e) => {
                          const dl = selectedDist.lines.find((x) => x.id === e.target.value);
                          setLines((prev) =>
                            prev.map((x) =>
                              x.localId === ln.localId
                                ? {
                                    ...x,
                                    distributionLineId: dl?.id ?? '',
                                    itemId: dl?.itemId ?? '',
                                    unitId: dl?.unitId ?? '',
                                  }
                                : x,
                            ),
                          );
                        }}
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        required
                      >
                        <option value="">اختر البند من التوزيع...</option>
                        {selectedDist.lines.map((dl) => (
                          <option key={dl.id} value={dl.id}>
                            {dl.itemNameAr} (موزع: {formatQty(dl.distributedBaseQuantity)}{' '}
                            {dl.baseUnitNameAr})
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="sm:col-span-5">
                      <select
                        value={ln.itemId}
                        onChange={(e) => {
                          const id = e.target.value;
                          const item = refs.items.find((i) => i.id === id);
                          setLines((prev) =>
                            prev.map((x) =>
                              x.localId === ln.localId
                                ? {...x, itemId: id, unitId: item?.baseUnitId ?? ''}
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
                  )}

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

                  <div className="sm:col-span-3">
                    <input
                      type="number"
                      step="0.0001"
                      min="0.0001"
                      value={ln.quantity}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((x) => (x.localId === ln.localId ? {...x, quantity: e.target.value} : x)),
                        )
                      }
                      placeholder="الكمية"
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      required
                    />
                  </div>

                  <div className="flex items-center justify-end sm:col-span-1">
                    {lines.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((x) => x.localId !== ln.localId))}
                        className="rounded-md p-1.5 text-red-600 hover:bg-red-50 dark:text-red-400"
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
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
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

      <Modal
        isOpen={Boolean(detailDoc)}
        onClose={() => setDetailDoc(null)}
        title={detailDoc ? `محضر التالف والهالك ${detailDoc.spoilageNumber}` : ''}
        maxWidthClass="max-w-3xl"
      >
        {detailDoc ? (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
              <div className="space-y-1">
                <div>
                  <strong className="text-slate-900 dark:text-slate-100">
                    {PRODUCE_SPOILAGE_SCOPE_LABELS[detailDoc.spoilageScope]}
                  </strong>
                </div>
                <div className="text-slate-500">
                  {detailDoc.warehouseNameAr} • السبب: {PRODUCE_SPOILAGE_CAUSE_LABELS[detailDoc.spoilageCause]} (
                  {detailDoc.causeDetails})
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
                    <th className="px-3 py-2">الكمية المسجلة</th>
                    <th className="px-3 py-2">المكافئ بالأساسية</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailDoc.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                        {l.itemNameAr}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatQty(l.quantity)} {l.unitNameAr}
                      </td>
                      <td className="px-3 py-2 tabular-nums font-semibold text-red-600 dark:text-red-400">
                        {formatQty(l.baseQuantity)} {l.baseUnitNameAr}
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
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
                  <span>ترحيل المحضر</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal isOpen={rejectOpen} onClose={() => setRejectOpen(false)} title="سبب رفض محضر التالف والهالك">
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
