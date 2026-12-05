import {
  Banknote,
  CheckCircle2,
  Edit3,
  Eye,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {fuelService} from '@/src/services/fuelService';
import type {FuelTankStatusRow, FuelTankerReceipt} from '@/src/types/erp';
import {FUEL_DOC_STATUS_META, formatLiters, formatMoney, formatNum, todayIso} from './fuelLabels';

export function FuelTankerReceiptsPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const canCreate = hasPermission('fuel.tanker_receipts.create');
  const canSubmit = hasPermission('fuel.tanker_receipts.submit');
  const canApprove = hasPermission('fuel.tanker_receipts.approve');
  const canPost = hasPermission('fuel.tanker_receipts.post');
  const canViewCosts = hasPermission('fuel.costs.view');
  const canManageCosts = hasPermission('fuel.costs.manage');

  const [receipts, setReceipts] = useState<FuelTankerReceipt[]>([]);
  const [tanks, setTanks] = useState<FuelTankStatusRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');

  // Draft Editor
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<FuelTankerReceipt | null>(null);
  const [receiptDate, setReceiptDate] = useState(todayIso());
  const [fuelTankId, setFuelTankId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [tankerPlateNo, setTankerPlateNo] = useState('');
  const [driverName, setDriverName] = useState('');
  const [sealNumber, setSealNumber] = useState('');
  const [deliveryNoteNo, setDeliveryNoteNo] = useState('');
  const [quantityLiters, setQuantityLiters] = useState('');
  const [dipBeforeLiters, setDipBeforeLiters] = useState('');
  const [dipAfterLiters, setDipAfterLiters] = useState('');
  const [densityReading, setDensityReading] = useState('');
  const [temperatureC, setTemperatureC] = useState('');
  const [notes, setNotes] = useState('');
  const [unitCost, setUnitCost] = useState('');
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const [costNotes, setCostNotes] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);

  // Detail & Workflow
  const [detailDoc, setDetailDoc] = useState<FuelTankerReceipt | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  // Cost Entry Modal (Strictly Accountant/Admin)
  const [costModalDoc, setCostModalDoc] = useState<FuelTankerReceipt | null>(null);
  const [modalUnitCost, setModalUnitCost] = useState('');
  const [modalInvoiceNo, setModalInvoiceNo] = useState('');
  const [modalCostNotes, setModalCostNotes] = useState('');
  const [savingCost, setSavingCost] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [recList, tankList] = await Promise.all([
        fuelService.fetchTankerReceipts(isDemoMode, user?.roleCode),
        fuelService.fetchTanksStatus(isDemoMode),
      ]);
      setReceipts(recList);
      setTanks(tankList);
      setDetailDoc((prev) => (prev ? recList.find((r) => r.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل محاضر استلام الصهاريج.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode, user?.roleCode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeTanks = useMemo(() => tanks.filter((t) => t.isActive), [tanks]);
  const selectedTank = useMemo(
    () => activeTanks.find((t) => t.tankId === fuelTankId),
    [activeTanks, fuelTankId],
  );

  const openNew = () => {
    setEditingDoc(null);
    setReceiptDate(todayIso());
    setFuelTankId(activeTanks[0]?.tankId ?? '');
    setSupplierName('');
    setTankerPlateNo('');
    setDriverName('');
    setSealNumber('');
    setDeliveryNoteNo('');
    setQuantityLiters('');
    setDipBeforeLiters('');
    setDipAfterLiters('');
    setDensityReading('');
    setTemperatureC('');
    setNotes('');
    setUnitCost('');
    setSupplierInvoiceNo('');
    setCostNotes('');
    setEditorOpen(true);
  };

  const openEdit = (doc: FuelTankerReceipt) => {
    setEditingDoc(doc);
    setReceiptDate(doc.receiptDate);
    setFuelTankId(doc.fuelTankId);
    setSupplierName(doc.supplierName);
    setTankerPlateNo(doc.tankerPlateNo ?? '');
    setDriverName(doc.driverName ?? '');
    setSealNumber(doc.sealNumber ?? '');
    setDeliveryNoteNo(doc.deliveryNoteNo ?? '');
    setQuantityLiters(String(doc.quantityLiters));
    setDipBeforeLiters(doc.dipBeforeLiters !== null ? String(doc.dipBeforeLiters) : '');
    setDipAfterLiters(doc.dipAfterLiters !== null ? String(doc.dipAfterLiters) : '');
    setDensityReading(doc.densityReading !== null ? String(doc.densityReading) : '');
    setTemperatureC(doc.temperatureC !== null ? String(doc.temperatureC) : '');
    setNotes(doc.notes ?? '');
    setUnitCost(doc.unitCost !== null ? String(doc.unitCost) : '');
    setSupplierInvoiceNo(doc.supplierInvoiceNo ?? '');
    setCostNotes(doc.costNotes ?? '');
    setEditorOpen(true);
  };

  const handleSaveDraft = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingDraft(true);
    try {
      await fuelService.saveTankerReceipt(
        isDemoMode,
        {
          receiptId: editingDoc?.id,
          receiptDate,
          fuelTankId,
          supplierName,
          tankerPlateNo,
          driverName,
          sealNumber,
          deliveryNoteNo,
          quantityLiters: Number(quantityLiters),
          dipBeforeLiters: dipBeforeLiters.trim() ? Number(dipBeforeLiters) : null,
          dipAfterLiters: dipAfterLiters.trim() ? Number(dipAfterLiters) : null,
          densityReading: densityReading.trim() ? Number(densityReading) : null,
          temperatureC: temperatureC.trim() ? Number(temperatureC) : null,
          notes,
          unitCost: canManageCosts && unitCost.trim() ? Number(unitCost) : null,
          supplierInvoiceNo: canManageCosts ? supplierInvoiceNo : undefined,
          costNotes: canManageCosts ? costNotes : undefined,
        },
        user.id,
        user.fullName,
        user.roleCode,
      );
      pushToast({type: 'success', title: 'تم حفظ مسودة محضر استلام الصهريج بنجاح.'});
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر حفظ المحضر.'});
    } finally {
      setSavingDraft(false);
    }
  };

  const openCostModal = (doc: FuelTankerReceipt) => {
    setCostModalDoc(doc);
    setModalUnitCost(doc.unitCost !== null ? String(doc.unitCost) : '');
    setModalInvoiceNo(doc.supplierInvoiceNo ?? '');
    setModalCostNotes(doc.costNotes ?? '');
  };

  const handleSaveCost = async (e: FormEvent) => {
    e.preventDefault();
    if (!costModalDoc) return;
    setSavingCost(true);
    try {
      await fuelService.setTankerReceiptCost(
        isDemoMode,
        {
          receiptId: costModalDoc.id,
          unitCost: modalUnitCost.trim() ? Number(modalUnitCost) : null,
          supplierInvoiceNo: modalInvoiceNo,
          costNotes: modalCostNotes,
        },
        user?.roleCode,
      );
      pushToast({type: 'success', title: 'تم تحديث بيانات التكلفة وفاتورة المورد بنجاح.'});
      setCostModalDoc(null);
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر حفظ التكلفة.'});
    } finally {
      setSavingCost(false);
    }
  };

  const handleSubmit = async (doc: FuelTankerReceipt) => {
    setActionBusy(true);
    try {
      await fuelService.submitTankerReceipt(isDemoMode, doc.id);
      pushToast({type: 'success', title: `تم إرسال المحضر ${doc.receiptNumber} للاعتماد.`});
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر إرسال المحضر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprove = async (doc: FuelTankerReceipt) => {
    if (!user) return;
    setActionBusy(true);
    try {
      await fuelService.approveTankerReceipt(isDemoMode, doc.id, user.id, user.fullName);
      pushToast({type: 'success', title: `تم اعتماد محضر الصهريج ${doc.receiptNumber}.`});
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
      await fuelService.rejectTankerReceipt(isDemoMode, detailDoc.id, rejectReason);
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

  const handlePost = async (doc: FuelTankerReceipt) => {
    if (!user) return;
    setActionBusy(true);
    try {
      await fuelService.postTankerReceipt(isDemoMode, doc.id, user.id);
      pushToast({
        type: 'success',
        title: `تم ترحيل محضر الصهريج ${doc.receiptNumber} وإنشاء سند الاستلام المخزني المرتبط به.`,
      });
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر ترحيل المحضر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const filtered = useMemo(
    () => (statusFilter === 'all' ? receipts : receipts.filter((r) => r.status === statusFilter)),
    [receipts, statusFilter],
  );

  const columns = useMemo<DataTableColumn<FuelTankerReceipt>[]>(() => {
    const baseCols: DataTableColumn<FuelTankerReceipt>[] = [
      {
        key: 'num',
        header: 'رقم المحضر',
        sortable: true,
        sortValue: (r) => r.receiptNumber,
        render: (r) => (
          <div>
            <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
              {r.receiptNumber}
            </div>
            <div className="text-xs text-slate-500">{r.receiptDate}</div>
          </div>
        ),
      },
      {
        key: 'tank',
        header: 'الخزان والمورد',
        render: (r) => (
          <div className="text-xs">
            <div className="font-medium text-slate-900 dark:text-slate-100">
              {r.tankNameAr} ({r.fuelItemNameAr})
            </div>
            <div className="text-slate-500">
              {r.supplierName}
              {r.tankerPlateNo ? ` · لوحة: ${r.tankerPlateNo}` : ''}
            </div>
          </div>
        ),
      },
      {
        key: 'qty',
        header: 'الكمية المستلمة',
        sortable: true,
        sortValue: (r) => r.quantityLiters,
        render: (r) => (
          <div className="tabular-nums text-xs">
            <div className="font-semibold text-emerald-700 dark:text-emerald-400">
              {formatLiters(r.quantityLiters)}
            </div>
            {r.sealNumber ? <div className="text-slate-500">الختم: {r.sealNumber}</div> : null}
          </div>
        ),
      },
      {
        key: 'stock_rcpt',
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
    ];

    if (canViewCosts) {
      baseCols.push({
        key: 'cost',
        header: 'التكلفة والفاتورة',
        render: (r) => (
          <div className="tabular-nums text-xs">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {formatMoney(r.totalCost)}
            </div>
            <div className="text-slate-500">
              {r.unitCost !== null ? `${formatNum(r.unitCost, 2)} ر.س/لتر` : 'غير مسعر'}
              {r.supplierInvoiceNo ? ` · ${r.supplierInvoiceNo}` : ''}
            </div>
          </div>
        ),
      });
    }

    baseCols.push(
      {
        key: 'status',
        header: 'الحالة',
        render: (r) => (
          <StatusLabel
            tone={FUEL_DOC_STATUS_META[r.status].tone}
            label={FUEL_DOC_STATUS_META[r.status].label}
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
    );

    return baseCols;
  }, [canViewCosts]);

  const isSameCreator = Boolean(detailDoc && user && detailDoc.createdBy === user.id);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          محاضر استلام صهاريج المحروقات
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          توثيق وصول الصهاريج وفحص الختم والكمية والسعة الاستيعابية للخزان، مع عزل بيانات الأسعار وفواتير الموردين على مستوى قاعدة البيانات لصلاحيات المحاسبة والإدارة فقط.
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
        searchPlaceholder="ابحث برقم المحضر أو المورد أو الخزان أو رقم اللوحة..."
        searchFilter={(r, q) =>
          r.receiptNumber.toLowerCase().includes(q) ||
          r.supplierName.toLowerCase().includes(q) ||
          r.tankNameAr.toLowerCase().includes(q) ||
          (r.tankerPlateNo || '').toLowerCase().includes(q)
        }
        toolbarExtra={
          canCreate ? (
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>استلام صهريج جديد</span>
            </button>
          ) : null
        }
      />

      {/* Modal: Create / Edit Draft Tanker Receipt */}
      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingDoc ? `تعديل ${editingDoc.receiptNumber}` : 'تسجيل استلام صهريج وقود'}
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSaveDraft} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">تاريخ الاستلام</label>
              <input
                type="date"
                value={receiptDate}
                onChange={(e) => setReceiptDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الخزان المستلم</label>
              <select
                value={fuelTankId}
                onChange={(e) => setFuelTankId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              >
                <option value="">اختر الخزان...</option>
                {activeTanks.map((t) => (
                  <option key={t.tankId} value={t.tankId}>
                    {t.tankNameAr} ({t.fuelItemNameAr} · متاح للسعة:{' '}
                    {formatLiters(t.capacityLiters - t.currentLiters)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                الكمية المستلمة (لتر)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={quantityLiters}
                onChange={(e) => setQuantityLiters(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
          </div>

          {selectedTank ? (
            <div className="rounded-lg bg-slate-50 px-3 py-2 text-slate-600 dark:bg-slate-950 dark:text-slate-400">
              الرصيد الحالي للخزان: <strong>{formatLiters(selectedTank.currentLiters)}</strong> · السعة القصوى:{' '}
              <strong>{formatLiters(selectedTank.capacityLiters)}</strong> · الفراغ المتاح للاستيعاب:{' '}
              <strong className="text-teal-700 dark:text-teal-400">
                {formatLiters(selectedTank.capacityLiters - selectedTank.currentLiters)}
              </strong>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">المورد / الناقل</label>
              <input
                type="text"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">رقم لوحة الصهريج</label>
              <input
                type="text"
                value={tankerPlateNo}
                onChange={(e) => setTankerPlateNo(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">اسم السائق</label>
              <input
                type="text"
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">رقم الختم</label>
              <input
                type="text"
                value={sealNumber}
                onChange={(e) => setSealNumber(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">إشعار التسليم</label>
              <input
                type="text"
                value={deliveryNoteNo}
                onChange={(e) => setDeliveryNoteNo(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">القياس قبل التفريغ</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={dipBeforeLiters}
                onChange={(e) => setDipBeforeLiters(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">القياس بعد التفريغ</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={dipAfterLiters}
                onChange={(e) => setDipAfterLiters(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الكثافة</label>
              <input
                type="number"
                step="0.001"
                min="0"
                value={densityReading}
                onChange={(e) => setDensityReading(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">درجة الحرارة (°م)</label>
              <input
                type="number"
                step="0.1"
                value={temperatureC}
                onChange={(e) => setTemperatureC(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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

          {canManageCosts ? (
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                  سعر اللتر (ر.س) — اختياري
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  value={unitCost}
                  onChange={(e) => setUnitCost(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">رقم فاتورة المورد</label>
                <input
                  type="text"
                  value={supplierInvoiceNo}
                  onChange={(e) => setSupplierInvoiceNo(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">ملاحظات التسعير</label>
                <input
                  type="text"
                  value={costNotes}
                  onChange={(e) => setCostNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          ) : null}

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
        title={detailDoc ? `محضر استلام صهريج ${detailDoc.receiptNumber}` : ''}
        maxWidthClass="max-w-3xl"
      >
        {detailDoc ? (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
              <div className="space-y-1">
                <div>
                  <span className="text-slate-500">الخزان:</span>{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {detailDoc.tankNameAr} ({detailDoc.fuelItemNameAr})
                  </strong>
                  {' · '}
                  <span className="text-slate-500">المورد:</span>{' '}
                  <strong className="text-slate-900 dark:text-slate-100">{detailDoc.supplierName}</strong>
                </div>
                <div className="text-slate-500">
                  التاريخ: {detailDoc.receiptDate} · المنشئ: {detailDoc.createdByName}
                  {detailDoc.approvedByName ? ` · المعتمد: ${detailDoc.approvedByName}` : ''}
                </div>
              </div>
              <StatusLabel
                tone={FUEL_DOC_STATUS_META[detailDoc.status].tone}
                label={FUEL_DOC_STATUS_META[detailDoc.status].label}
              />
            </div>

            {detailDoc.rejectionReason ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                <strong>سبب الرفض:</strong> {detailDoc.rejectionReason}
              </div>
            ) : null}

            {(detailDoc.status === 'pending_approval' || detailDoc.status === 'approved') && isSameCreator ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  لا يمكنك اعتماد أو ترحيل هذا المحضر لأنك أنت من أنشأه (ضابط فصل المهام). يجب أن يعتمد ويرحّل المحضر مسؤول مخول آخر.
                </span>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-3 dark:border-slate-800">
              <div>
                <span className="block text-slate-400">الكمية المستلمة</span>
                <strong className="tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatLiters(detailDoc.quantityLiters)}
                </strong>
              </div>
              <div>
                <span className="block text-slate-400">لوحة الصهريج / السائق</span>
                <strong>
                  {detailDoc.tankerPlateNo || '—'} {detailDoc.driverName ? `(${detailDoc.driverName})` : ''}
                </strong>
              </div>
              <div>
                <span className="block text-slate-400">رقم الختم / إشعار التسليم</span>
                <strong>
                  {detailDoc.sealNumber || '—'} / {detailDoc.deliveryNoteNo || '—'}
                </strong>
              </div>
              <div>
                <span className="block text-slate-400">القياس قبل / بعد التفريغ</span>
                <strong className="tabular-nums">
                  {formatNum(detailDoc.dipBeforeLiters, 2)} / {formatNum(detailDoc.dipAfterLiters, 2)}
                </strong>
              </div>
              <div>
                <span className="block text-slate-400">الكثافة / الحرارة</span>
                <strong className="tabular-nums">
                  {formatNum(detailDoc.densityReading, 3)} / {formatNum(detailDoc.temperatureC, 1)} °م
                </strong>
              </div>
              <div>
                <span className="block text-slate-400">سند الاستلام المخزني</span>
                <strong className="font-mono text-teal-700 dark:text-teal-400">
                  {detailDoc.linkedStockReceiptNumber || 'لم يُرحّل بعد'}
                </strong>
              </div>
            </div>

            {canViewCosts ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="space-y-0.5">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    التكلفة وفاتورة المورد (للمحاسبة والإدارة فقط)
                  </div>
                  <div className="tabular-nums text-slate-600 dark:text-slate-400">
                    سعر اللتر: <strong>{detailDoc.unitCost !== null ? formatNum(detailDoc.unitCost, 4) : '—'}</strong> ·
                    الإجمالي: <strong>{formatMoney(detailDoc.totalCost)}</strong> · الفاتورة:{' '}
                    <strong className="font-mono">{detailDoc.supplierInvoiceNo || '—'}</strong>
                  </div>
                </div>
                {canManageCosts ? (
                  <button
                    type="button"
                    onClick={() => openCostModal(detailDoc)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <Banknote className="h-3.5 w-3.5 text-teal-600" />
                    <span>{detailDoc.unitCost !== null ? 'تعديل التكلفة' : 'تسجيل التكلفة'}</span>
                  </button>
                ) : null}
              </div>
            ) : null}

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
                    disabled={actionBusy || isSameCreator}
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
                  disabled={actionBusy || isSameCreator}
                  onClick={() => void handlePost(detailDoc)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>ترحيل وإضافة للخزان</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Modal: Reject Reason */}
      <Modal isOpen={rejectOpen} onClose={() => setRejectOpen(false)} title="سبب رفض محضر استلام الصهريج">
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

      {/* Modal: Set Tanker Cost */}
      <Modal
        isOpen={Boolean(costModalDoc)}
        onClose={() => setCostModalDoc(null)}
        title={costModalDoc ? `تسجيل تكلفة الصهريج ${costModalDoc.receiptNumber}` : ''}
      >
        <form onSubmit={handleSaveCost} className="space-y-4 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">سعر اللتر (ر.س)</label>
            <input
              type="number"
              step="0.0001"
              min="0"
              value={modalUnitCost}
              onChange={(e) => setModalUnitCost(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              required
            />
            {costModalDoc && modalUnitCost.trim() ? (
              <p className="mt-1 tabular-nums text-slate-500">
                الإجمالي المحسوب:{' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {formatMoney(costModalDoc.quantityLiters * Number(modalUnitCost || 0))}
                </strong>
              </p>
            ) : null}
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">رقم فاتورة المورد</label>
            <input
              type="text"
              value={modalInvoiceNo}
              onChange={(e) => setModalInvoiceNo(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">ملاحظات مالية</label>
            <input
              type="text"
              value={modalCostNotes}
              onChange={(e) => setModalCostNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setCostModalDoc(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingCost}
              className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {savingCost ? 'جارٍ الحفظ...' : 'حفظ التكلفة'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
