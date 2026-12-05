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
  ProduceDailyIntake,
  ProduceQualityGrade,
} from '@/src/types/erp';
import {
  PHASE24_STATUS_META,
  PRODUCE_QUALITY_GRADE_LABELS,
  formatMoney,
  formatQty,
  todayIso,
} from '@/src/pages/catering/cateringLabels';

interface DraftIntakeLine {
  localId: string;
  itemId: string;
  unitId: string;
  qualityGrade: ProduceQualityGrade;
  receivedQuantity: string;
  acceptedQuantity: string;
  unitCost: string;
  rejectionReason: string;
  sortingNotes: string;
}

function makeEmptyIntakeLine(idx: number): DraftIntakeLine {
  return {
    localId: `int-ln-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    itemId: '',
    unitId: '',
    qualityGrade: 'excellent',
    receivedQuantity: '10',
    acceptedQuantity: '10',
    unitCost: '',
    rejectionReason: '',
    sortingNotes: '',
  };
}

export function ProduceIntakesPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();
  const canSeeCost = user?.roleCode === 'admin' || user?.roleCode === 'accountant';

  const [intakes, setIntakes] = useState<ProduceDailyIntake[]>([]);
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
  const [editingDoc, setEditingDoc] = useState<ProduceDailyIntake | null>(null);
  const [intakeDate, setIntakeDate] = useState(todayIso());
  const [warehouseId, setWarehouseId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [sourceReference, setSourceReference] = useState('');
  const [inspectorName, setInspectorName] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftIntakeLine[]>([makeEmptyIntakeLine(1)]);
  const [savingDraft, setSavingDraft] = useState(false);

  // Detail & Workflow
  const [detailDoc, setDetailDoc] = useState<ProduceDailyIntake | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const canCreate = hasPermission('vegetables.intakes.create');
  const canSubmit = hasPermission('vegetables.intakes.submit');
  const canApprove = hasPermission('vegetables.intakes.approve');
  const canPost = hasPermission('vegetables.intakes.post');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [intList, shared, convList] = await Promise.all([
        cateringService.fetchProduceIntakes(isDemoMode),
        cateringService.fetchSharedReferences(isDemoMode),
        cateringService.fetchUnitConversions(isDemoMode),
      ]);
      setIntakes(intList);
      setRefs(shared);
      setConversions(convList);
      setDetailDoc((prev) => (prev ? intList.find((i) => i.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل محاضر الاستلام والفرز اليومي.');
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
    setIntakeDate(todayIso());
    setWarehouseId(produceWarehouses[0]?.id ?? '');
    setSupplierName('');
    setSourceReference('');
    setInspectorName(user?.fullName ?? '');
    setNotes('');
    setLines([makeEmptyIntakeLine(1)]);
    setEditorOpen(true);
  };

  const openEdit = (doc: ProduceDailyIntake) => {
    setEditingDoc(doc);
    setIntakeDate(doc.intakeDate);
    setWarehouseId(doc.warehouseId);
    setSupplierName(doc.supplierName);
    setSourceReference(doc.sourceReference ?? '');
    setInspectorName(doc.inspectorName);
    setNotes(doc.notes ?? '');
    setLines(
      doc.lines.map((l, idx) => ({
        localId: `int-ed-${idx}-${l.id}`,
        itemId: l.itemId,
        unitId: l.unitId,
        qualityGrade: l.qualityGrade,
        receivedQuantity: String(l.receivedQuantity),
        acceptedQuantity: String(l.acceptedQuantity),
        unitCost: l.unitCost !== null ? String(l.unitCost) : '',
        rejectionReason: l.rejectionReason ?? '',
        sortingNotes: l.sortingNotes ?? '',
      })),
    );
    setEditorOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!warehouseId || !supplierName.trim() || !inspectorName.trim()) {
      pushToast({type: 'error', title: 'يجب اختيار المستودع وإدخال اسم المورد واسم الفاحص.'});
      return;
    }
    for (let i = 0; i < lines.length; i += 1) {
      const l = lines[i];
      const rec = Number(l.receivedQuantity);
      const acc = Number(l.acceptedQuantity);
      const rej = Math.round((rec - acc) * 10000) / 10000;
      if (!l.itemId || !l.unitId || rec <= 0 || acc < 0 || acc > rec) {
        pushToast({type: 'error', title: `تحقق من الكمية المستلمة والمقبولة في السطر ${i + 1}.`});
        return;
      }
      if (rej > 0 && !l.rejectionReason.trim()) {
        pushToast({type: 'error', title: `يجب ذكر سبب رفض الكمية المرفوضة في السطر ${i + 1}.`});
        return;
      }
    }

    setSavingDraft(true);
    try {
      await cateringService.saveProduceIntake(
        isDemoMode,
        {
          intakeId: editingDoc?.id,
          intakeDate,
          warehouseId,
          supplierName,
          sourceReference,
          inspectorName,
          notes,
          lines: lines.map((l) => {
            const rec = Number(l.receivedQuantity);
            const acc = Number(l.acceptedQuantity);
            const rej = Math.max(0, Math.round((rec - acc) * 10000) / 10000);
            return {
              itemId: l.itemId,
              unitId: l.unitId,
              qualityGrade: l.qualityGrade,
              receivedQuantity: rec,
              acceptedQuantity: acc,
              rejectedQuantity: rej,
              unitCost: canSeeCost && l.unitCost.trim() ? Number(l.unitCost) : null,
              rejectionReason: rej > 0 ? l.rejectionReason : undefined,
              sortingNotes: l.sortingNotes,
            };
          }),
        },
        user.id,
        user.fullName,
      );
      pushToast({type: 'success', title: 'تم حفظ مسودة محضر الاستلام والفرز بنجاح.'});
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر حفظ المحضر.'});
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSubmit = async (doc: ProduceDailyIntake) => {
    setActionBusy(true);
    try {
      await cateringService.submitProduceIntake(isDemoMode, doc.id);
      pushToast({type: 'success', title: `تم إرسال محضر الفرز ${doc.intakeNumber} للاعتماد.`});
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر إرسال المحضر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprove = async (doc: ProduceDailyIntake) => {
    if (!user) return;
    setActionBusy(true);
    try {
      await cateringService.approveProduceIntake(isDemoMode, doc.id, user.id, user.fullName);
      pushToast({type: 'success', title: `تم اعتماد محضر الفرز ${doc.intakeNumber}.`});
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
      await cateringService.rejectProduceIntake(isDemoMode, detailDoc.id, rejectReason);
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

  const handlePost = async (doc: ProduceDailyIntake) => {
    setActionBusy(true);
    try {
      await cateringService.postProduceIntake(isDemoMode, doc.id);
      pushToast({
        type: 'success',
        title:
          doc.totalAcceptedBaseQuantity > 0
            ? `تم ترحيل المحضر ${doc.intakeNumber} وإضافة الكمية المقبولة فقط إلى المخزون عبر سند استلام.`
            : `تم ترحيل المحضر ${doc.intakeNumber} (كمية مقبولة = 0، لم يُضف أي رصيد للمستودع).`,
      });
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر ترحيل المحضر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const filtered = useMemo(
    () => (statusFilter === 'all' ? intakes : intakes.filter((i) => i.status === statusFilter)),
    [intakes, statusFilter],
  );

  const columns = useMemo<DataTableColumn<ProduceDailyIntake>[]>(
    () => [
      {
        key: 'num',
        header: 'رقم المحضر',
        sortable: true,
        sortValue: (r) => r.intakeNumber,
        render: (r) => (
          <div>
            <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
              {r.intakeNumber}
            </div>
            <div className="text-xs text-slate-500">{r.intakeDate}</div>
          </div>
        ),
      },
      {
        key: 'supplier',
        header: 'المورد والمستودع',
        render: (r) => (
          <div className="text-xs">
            <div className="font-medium text-slate-900 dark:text-slate-100">{r.supplierName}</div>
            <div className="text-slate-500">
              {r.warehouseNameAr} • الفاحص: {r.inspectorName}
            </div>
          </div>
        ),
      },
      {
        key: 'qty',
        header: 'المقبول / المرفوض (أساسي)',
        render: (r) => (
          <div className="tabular-nums text-xs">
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              مقبول: {formatQty(r.totalAcceptedBaseQuantity)}
            </span>
            {' • '}
            <span className={r.totalRejectedBaseQuantity > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-400'}>
              مرفوض: {formatQty(r.totalRejectedBaseQuantity)}
            </span>
          </div>
        ),
      },
      {
        key: 'rcpt',
        header: 'سند الاستلام المخزني',
        render: (r) =>
          r.linkedStockReceiptNumber ? (
            <span className="font-mono text-xs font-medium text-teal-700 dark:text-teal-400">
              {r.linkedStockReceiptNumber}
            </span>
          ) : (
            <span className="text-xs text-slate-400">—</span>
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
          الاستلام اليومي وفحص الجودة والفرز للخضار والفواكه
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          تُفرز الكميات المستلمة إلى مقبولة ومرفوضة مع توثيق سبب الرفض. عند الترحيل، تدخل الكمية المقبولة فقط إلى رصيد المستودع.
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
        searchPlaceholder="ابحث برقم المحضر أو المورد أو الفاحص..."
        searchFilter={(r, q) =>
          r.intakeNumber.toLowerCase().includes(q) ||
          r.supplierName.toLowerCase().includes(q) ||
          r.inspectorName.toLowerCase().includes(q)
        }
        toolbarExtra={
          canCreate ? (
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>محضر استلام وفرز جديد</span>
            </button>
          ) : null
        }
      />

      {/* Modal: Create / Edit Intake */}
      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingDoc ? `تعديل ${editingDoc.intakeNumber}` : 'تسجيل استلام وفرز يومي'}
        maxWidthClass="max-w-5xl"
      >
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">التاريخ</label>
              <input
                type="date"
                value={intakeDate}
                onChange={(e) => setIntakeDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">المستودع / الثلاجة</label>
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
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">اسم المورد</label>
              <input
                type="text"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">اسم الفاحص</label>
              <input
                type="text"
                value={inspectorName}
                onChange={(e) => setInspectorName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">رقم إشعار التوريد</label>
              <input
                type="text"
                value={sourceReference}
                onChange={(e) => setSourceReference(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">ملاحظات عامة</label>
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
              <span className="font-semibold text-slate-900 dark:text-slate-100">بنود الفرز والاستلام</span>
              <button
                type="button"
                onClick={() => setLines((prev) => [...prev, makeEmptyIntakeLine(prev.length + 1)])}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة صنف</span>
              </button>
            </div>

            {lines.map((ln) => {
              const allowedUnits = getUnitsForItem(ln.itemId);
              const rec = Number(ln.receivedQuantity) || 0;
              const acc = Number(ln.acceptedQuantity) || 0;
              const rej = Math.max(0, Math.round((rec - acc) * 10000) / 10000);
              return (
                <div
                  key={ln.localId}
                  className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-3">
                      <label className="mb-1 block text-slate-500">الصنف</label>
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
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-slate-500">الوحدة</label>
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
                      <label className="mb-1 block text-slate-500">درجة الجودة</label>
                      <select
                        value={ln.qualityGrade}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((x) =>
                              x.localId === ln.localId
                                ? {...x, qualityGrade: e.target.value as ProduceQualityGrade}
                                : x,
                            ),
                          )
                        }
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        {Object.entries(PRODUCE_QUALITY_GRADE_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-1">
                      <label className="mb-1 block text-slate-500">المستلم</label>
                      <input
                        type="number"
                        step="0.0001"
                        min="0.0001"
                        value={ln.receivedQuantity}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((x) =>
                              x.localId === ln.localId ? {...x, receivedQuantity: e.target.value} : x,
                            ),
                          )
                        }
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        required
                      />
                    </div>
                    <div className="sm:col-span-1">
                      <label className="mb-1 block text-slate-500">المقبول</label>
                      <input
                        type="number"
                        step="0.0001"
                        min="0"
                        value={ln.acceptedQuantity}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((x) =>
                              x.localId === ln.localId ? {...x, acceptedQuantity: e.target.value} : x,
                            ),
                          )
                        }
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        required
                      />
                    </div>
                    <div className="sm:col-span-1">
                      <label className="mb-1 block text-slate-500">المرفوض</label>
                      <div className="rounded-md border border-slate-200 bg-slate-100 px-2 py-1.5 tabular-nums font-semibold text-red-600 dark:border-slate-700 dark:bg-slate-900 dark:text-red-400">
                        {formatQty(rej)}
                      </div>
                    </div>
                    {canSeeCost ? (
                      <div className="sm:col-span-1">
                        <label className="mb-1 block text-slate-500">سعر الأساسي</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={ln.unitCost}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x) =>
                                x.localId === ln.localId ? {...x, unitCost: e.target.value} : x,
                              ),
                            )
                          }
                          placeholder="اختياري"
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                    ) : null}
                    <div className="flex items-end justify-end sm:col-span-1">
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
                  {rej > 0 ? (
                    <input
                      type="text"
                      value={ln.rejectionReason}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((x) =>
                            x.localId === ln.localId ? {...x, rejectionReason: e.target.value} : x,
                          ),
                        )
                      }
                      placeholder="سبب الرفض (إلزامي عند وجود كمية مرفوضة)..."
                      className="w-full rounded-md border border-red-200 bg-white px-2.5 py-1.5 text-slate-900 dark:border-red-900/50 dark:bg-slate-900 dark:text-slate-100"
                      required
                    />
                  ) : null}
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

      {/* Modal: Detail & Workflow */}
      <Modal
        isOpen={Boolean(detailDoc)}
        onClose={() => setDetailDoc(null)}
        title={detailDoc ? `محضر الاستلام والفرز ${detailDoc.intakeNumber}` : ''}
        maxWidthClass="max-w-4xl"
      >
        {detailDoc ? (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
              <div className="space-y-1">
                <div>
                  <span className="text-slate-500">المورد:</span>{' '}
                  <strong className="text-slate-900 dark:text-slate-100">{detailDoc.supplierName}</strong>
                  {' • '}
                  <span className="text-slate-500">المستودع:</span>{' '}
                  <strong className="text-slate-900 dark:text-slate-100">{detailDoc.warehouseNameAr}</strong>
                </div>
                <div className="text-slate-500">
                  التاريخ: {detailDoc.intakeDate} • الفاحص: {detailDoc.inspectorName}
                  {detailDoc.linkedStockReceiptNumber
                    ? ` • سند الاستلام المخزني: ${detailDoc.linkedStockReceiptNumber}`
                    : ''}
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
                    <th className="px-3 py-2">الجودة</th>
                    <th className="px-3 py-2">المستلم</th>
                    <th className="px-3 py-2">المقبول (يدخل المخزن)</th>
                    <th className="px-3 py-2">المرفوض</th>
                    <th className="px-3 py-2">سبب الرفض</th>
                    {canSeeCost ? <th className="px-3 py-2">تكلفة المقبول</th> : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailDoc.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                        {l.itemNameAr}
                      </td>
                      <td className="px-3 py-2">{PRODUCE_QUALITY_GRADE_LABELS[l.qualityGrade]}</td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatQty(l.receivedQuantity)} {l.unitNameAr} ({formatQty(l.receivedBaseQuantity)}{' '}
                        {l.baseUnitNameAr})
                      </td>
                      <td className="px-3 py-2 tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatQty(l.acceptedBaseQuantity)} {l.baseUnitNameAr}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-red-600 dark:text-red-400">
                        {formatQty(l.rejectedBaseQuantity)} {l.baseUnitNameAr}
                      </td>
                      <td className="px-3 py-2 text-slate-500">{l.rejectionReason || '—'}</td>
                      {canSeeCost ? (
                        <td className="px-3 py-2 tabular-nums">{formatMoney(l.acceptedLineTotal)}</td>
                      ) : null}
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
                    <span>اعتماد الفرز</span>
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
                  <span>ترحيل وإدخال المقبول للمخزن</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal isOpen={rejectOpen} onClose={() => setRejectOpen(false)} title="سبب رفض محضر الفرز">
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
