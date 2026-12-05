import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Eye,
  History,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {fuelService} from '@/src/services/fuelService';
import type {
  FuelConsumer,
  FuelDispenseMode,
  FuelDispensingOrder,
  FuelPumpMeterHistoryRow,
  FuelTankStatusRow,
} from '@/src/types/erp';
import {
  FUEL_DISPENSE_MODE_LABELS,
  FUEL_DOC_STATUS_META,
  FUEL_PUMP_EVENT_LABELS,
  formatLiters,
  formatNum,
  todayIso,
} from './fuelLabels';

interface DraftDispensingLine {
  localId: string;
  consumerId: string;
  recipientName: string;
  requestedLiters: string;
  dispensedLiters: string;
  currentMeterReading: string;
  isMeterReset: boolean;
  meterResetReason: string;
  notes: string;
}

function makeEmptyDispensingLine(idx: number): DraftDispensingLine {
  return {
    localId: `fdl-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    consumerId: '',
    recipientName: '',
    requestedLiters: '50',
    dispensedLiters: '50',
    currentMeterReading: '',
    isMeterReset: false,
    meterResetReason: '',
    notes: '',
  };
}

export function FuelDispensingPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const canCreate = hasPermission('fuel.dispensing.create');
  const canSubmit = hasPermission('fuel.dispensing.submit');
  const canApprove = hasPermission('fuel.dispensing.approve');
  const canPost = hasPermission('fuel.dispensing.post');

  const [orders, setOrders] = useState<FuelDispensingOrder[]>([]);
  const [tanks, setTanks] = useState<FuelTankStatusRow[]>([]);
  const [consumers, setConsumers] = useState<FuelConsumer[]>([]);
  const [pumpHistory, setPumpHistory] = useState<FuelPumpMeterHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');

  // Create / Edit Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<FuelDispensingOrder | null>(null);
  const [dispenseDate, setDispenseDate] = useState(todayIso());
  const [fuelTankId, setFuelTankId] = useState('');
  const [dispenseMode, setDispenseMode] = useState<FuelDispenseMode>('normal_fill');
  const [pumpMeterBefore, setPumpMeterBefore] = useState('0');
  const [pumpMeterAfterManual, setPumpMeterAfterManual] = useState('');
  const [isPumpMeterReset, setIsPumpMeterReset] = useState(false);
  const [pumpResetReason, setPumpResetReason] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftDispensingLine[]>([makeEmptyDispensingLine(1)]);
  const [savingDraft, setSavingDraft] = useState(false);

  // Detail & Workflow
  const [detailDoc, setDetailDoc] = useState<FuelDispensingOrder | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  // Pump History Modal
  const [historyOpen, setHistoryOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ordList, tankList, consList, histList] = await Promise.all([
        fuelService.fetchDispensingOrders(isDemoMode),
        fuelService.fetchTanksStatus(isDemoMode),
        fuelService.fetchConsumers(isDemoMode),
        fuelService.fetchPumpMeterHistory(isDemoMode),
      ]);
      setOrders(ordList);
      setTanks(tankList);
      setConsumers(consList);
      setPumpHistory(histList);
      setDetailDoc((prev) => (prev ? ordList.find((o) => o.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل أوامر صرف المحروقات.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeTanks = useMemo(() => tanks.filter((t) => t.isActive), [tanks]);
  const selectedTank = useMemo(
    () => activeTanks.find((t) => t.tankId === fuelTankId),
    [activeTanks, fuelTankId],
  );
  const matchingConsumers = useMemo(
    () =>
      consumers.filter(
        (c) => c.isActive && (!selectedTank || c.fuelItemId === selectedTank.fuelItemId),
      ),
    [consumers, selectedTank],
  );

  const totalDispensedLiters = useMemo(
    () => lines.reduce((sum, l) => sum + (Number(l.dispensedLiters) || 0), 0),
    [lines],
  );

  const computedPumpAfter = useMemo(() => {
    if (isPumpMeterReset) {
      return pumpMeterAfterManual.trim() ? Number(pumpMeterAfterManual) : totalDispensedLiters;
    }
    return Math.round(((Number(pumpMeterBefore) || 0) + totalDispensedLiters) * 10000) / 10000;
  }, [isPumpMeterReset, pumpMeterAfterManual, pumpMeterBefore, totalDispensedLiters]);

  const openNew = () => {
    setEditingDoc(null);
    const firstTank = activeTanks[0];
    setDispenseDate(todayIso());
    setFuelTankId(firstTank?.tankId ?? '');
    setDispenseMode('normal_fill');
    setPumpMeterBefore(firstTank ? String(firstTank.pumpMeterReading) : '0');
    setPumpMeterAfterManual('');
    setIsPumpMeterReset(false);
    setPumpResetReason('');
    setNotes('');
    setLines([makeEmptyDispensingLine(1)]);
    setEditorOpen(true);
  };

  const openEdit = (doc: FuelDispensingOrder) => {
    setEditingDoc(doc);
    setDispenseDate(doc.dispenseDate);
    setFuelTankId(doc.fuelTankId);
    setDispenseMode(doc.dispenseMode);
    setPumpMeterBefore(String(doc.pumpMeterBefore));
    setPumpMeterAfterManual(doc.isPumpMeterReset ? String(doc.pumpMeterAfter) : '');
    setIsPumpMeterReset(doc.isPumpMeterReset);
    setPumpResetReason(doc.pumpResetReason ?? '');
    setNotes(doc.notes ?? '');
    setLines(
      doc.lines.map((l, idx) => ({
        localId: `fdl-ed-${idx}-${l.id}`,
        consumerId: l.consumerId ?? '',
        recipientName: l.recipientName,
        requestedLiters: String(l.requestedLiters),
        dispensedLiters: String(l.dispensedLiters),
        currentMeterReading: l.currentMeterReading !== null ? String(l.currentMeterReading) : '',
        isMeterReset: l.isMeterReset,
        meterResetReason: l.meterResetReason ?? '',
        notes: l.notes ?? '',
      })),
    );
    setEditorOpen(true);
  };

  const handleTankSelectChange = (nextTankId: string) => {
    setFuelTankId(nextTankId);
    const t = activeTanks.find((x) => x.tankId === nextTankId);
    if (t) {
      setPumpMeterBefore(String(t.pumpMeterReading));
    }
    setLines([makeEmptyDispensingLine(1)]);
  };

  const handleSaveDraft = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingDraft(true);
    try {
      await fuelService.saveDispensingOrder(
        isDemoMode,
        {
          orderId: editingDoc?.id,
          dispenseDate,
          fuelTankId,
          dispenseMode,
          pumpMeterBefore: Number(pumpMeterBefore || 0),
          pumpMeterAfter: computedPumpAfter,
          isPumpMeterReset,
          pumpResetReason: isPumpMeterReset ? pumpResetReason : undefined,
          notes,
          lines: lines.map((l) => ({
            consumerId: l.consumerId || null,
            recipientName: l.recipientName,
            requestedLiters: Number(l.requestedLiters),
            dispensedLiters: Number(l.dispensedLiters),
            currentMeterReading: l.currentMeterReading.trim()
              ? Number(l.currentMeterReading)
              : null,
            isMeterReset: l.isMeterReset,
            meterResetReason: l.isMeterReset ? l.meterResetReason : undefined,
            notes: l.notes,
          })),
        },
        user.id,
        user.fullName,
      );
      pushToast({type: 'success', title: 'تم حفظ مسودة أمر صرف المحروقات بنجاح.'});
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر حفظ أمر الصرف.'});
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSubmit = async (doc: FuelDispensingOrder) => {
    setActionBusy(true);
    try {
      await fuelService.submitDispensingOrder(isDemoMode, doc.id);
      pushToast({type: 'success', title: `تم إرسال أمر الصرف ${doc.orderNumber} للاعتماد.`});
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر إرسال الأمر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprove = async (doc: FuelDispensingOrder) => {
    if (!user) return;
    setActionBusy(true);
    try {
      await fuelService.approveDispensingOrder(isDemoMode, doc.id, user.id, user.fullName);
      pushToast({type: 'success', title: `تم اعتماد أمر الصرف ${doc.orderNumber}.`});
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر اعتماد الأمر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailDoc) return;
    setActionBusy(true);
    try {
      await fuelService.rejectDispensingOrder(isDemoMode, detailDoc.id, rejectReason);
      pushToast({type: 'success', title: 'تم رفض أمر الصرف مع توثيق السبب.'});
      setRejectOpen(false);
      setRejectReason('');
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر رفض الأمر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const handlePost = async (doc: FuelDispensingOrder) => {
    if (!user) return;
    setActionBusy(true);
    try {
      await fuelService.postDispensingOrder(isDemoMode, doc.id, user.id, user.fullName);
      pushToast({
        type: 'success',
        title: `تم ترحيل أمر الصرف ${doc.orderNumber} وخصم المخزون وتحديث عداد المضخة وعدادات الآليات.`,
      });
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر ترحيل الأمر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const filtered = useMemo(
    () => (statusFilter === 'all' ? orders : orders.filter((o) => o.status === statusFilter)),
    [orders, statusFilter],
  );

  const columns = useMemo<DataTableColumn<FuelDispensingOrder>[]>(
    () => [
      {
        key: 'num',
        header: 'رقم الأمر',
        sortable: true,
        sortValue: (r) => r.orderNumber,
        render: (r) => (
          <div>
            <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
              {r.orderNumber}
            </div>
            <div className="text-xs text-slate-500">{r.dispenseDate}</div>
          </div>
        ),
      },
      {
        key: 'tank',
        header: 'الخزان ووضع الصرف',
        render: (r) => (
          <div className="text-xs">
            <div className="font-medium text-slate-900 dark:text-slate-100">
              {r.tankNameAr} ({r.fuelItemNameAr})
            </div>
            <div className="text-slate-500">
              {FUEL_DISPENSE_MODE_LABELS[r.dispenseMode]} · {r.lines.length} بنود
            </div>
          </div>
        ),
      },
      {
        key: 'liters',
        header: 'الكمية وعداد المضخة',
        sortable: true,
        sortValue: (r) => r.totalLiters,
        render: (r) => (
          <div className="tabular-nums text-xs">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {formatLiters(r.totalLiters)}
            </div>
            <div className="font-mono text-slate-500">
              {formatNum(r.pumpMeterBefore, 1)} ← {formatNum(r.pumpMeterAfter, 1)}
            </div>
          </div>
        ),
      },
      {
        key: 'issue',
        header: 'سند الصرف المخزني',
        render: (r) =>
          r.linkedStockIssueNumber ? (
            <span className="font-mono text-xs font-medium text-teal-700 dark:text-teal-400">
              {r.linkedStockIssueNumber}
            </span>
          ) : (
            <span className="text-xs text-slate-400">—</span>
          ),
      },
      {
        key: 'anomaly',
        header: 'مؤشر الشذوذ',
        render: (r) => {
          const anomCount = r.lines.filter((l) => l.isAnomalous).length;
          return anomCount > 0 ? (
            <StatusLabel tone="error" label={`${anomCount} شذوذ استهلاك`} />
          ) : (
            <StatusLabel tone="success" label="طبيعي" />
          );
        },
      },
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
    ],
    [],
  );

  const isSameCreator = Boolean(detailDoc && user && detailDoc.createdBy === user.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            أوامر صرف المحروقات للآليات والمولدات
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            عند الترحيل ينشئ النظام سند صرف مخزني واحداً ويخصم الرصيد مرة واحدة فقط مع التحقق من احتياطي الأمان وقفل عداد المضخة وتحديث عدادات المستهلكين.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setHistoryOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <History className="h-3.5 w-3.5" />
          <span>سجل قراءات عدادات المضخات ({pumpHistory.length})</span>
        </button>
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
        searchPlaceholder="ابحث برقم الأمر أو اسم الخزان أو رقم سند الصرف..."
        searchFilter={(r, q) =>
          r.orderNumber.toLowerCase().includes(q) ||
          r.tankNameAr.toLowerCase().includes(q) ||
          (r.linkedStockIssueNumber || '').toLowerCase().includes(q)
        }
        toolbarExtra={
          canCreate ? (
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>أمر صرف محروقات جديد</span>
            </button>
          ) : null
        }
      />

      {/* Modal: Create / Edit Dispensing Order */}
      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingDoc ? `تعديل ${editingDoc.orderNumber}` : 'إنشاء أمر صرف محروقات'}
        maxWidthClass="max-w-5xl"
      >
        <form onSubmit={handleSaveDraft} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">تاريخ الصرف</label>
              <input
                type="date"
                value={dispenseDate}
                onChange={(e) => setDispenseDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الخزان الصارف</label>
              <select
                value={fuelTankId}
                onChange={(e) => handleTankSelectChange(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              >
                <option value="">اختر الخزان...</option>
                {activeTanks.map((t) => (
                  <option key={t.tankId} value={t.tankId}>
                    {t.tankNameAr} ({formatLiters(t.currentLiters)} · أمان {formatLiters(t.safetyReserveLiters)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">وضع الصرف</label>
              <select
                value={dispenseMode}
                onChange={(e) => setDispenseMode(e.target.value as FuelDispenseMode)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {Object.entries(FUEL_DISPENSE_MODE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedTank ? (
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <span className="block text-slate-500">القابل للصرف فوق احتياطي الأمان</span>
                <strong className="tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatLiters(selectedTank.usableLitersAboveReserve)}
                </strong>
              </div>
              <div>
                <label className="mb-1 block text-slate-500">عداد المضخة قبل الصرف</label>
                <input
                  type="number"
                  step="0.01"
                  value={pumpMeterBefore}
                  onChange={(e) => setPumpMeterBefore(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-500">عداد المضخة بعد الصرف</label>
                {isPumpMeterReset ? (
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={pumpMeterAfterManual}
                    onChange={(e) => setPumpMeterAfterManual(e.target.value)}
                    placeholder={String(totalDispensedLiters)}
                    className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    required
                  />
                ) : (
                  <div className="rounded-md border border-slate-200 bg-slate-100 px-2.5 py-1.5 font-mono font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                    {formatNum(computedPumpAfter, 2)}
                  </div>
                )}
              </div>
              <div className="flex flex-col justify-center">
                <label className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={isPumpMeterReset}
                    onChange={(e) => setIsPumpMeterReset(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>تصفير / استبدال عداد المضخة</span>
                </label>
              </div>
            </div>
          ) : null}

          {isPumpMeterReset ? (
            <input
              type="text"
              value={pumpResetReason}
              onChange={(e) => setPumpResetReason(e.target.value)}
              placeholder="سبب تصفير أو استبدال عداد المضخة (إلزامي)..."
              className="w-full rounded-lg border border-amber-300 bg-amber-50/50 px-3 py-2 text-slate-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-slate-100"
              required
            />
          ) : null}

          <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                بنود الصرف للمستهلكين (إجمالي الأمر: {formatLiters(totalDispensedLiters)})
              </span>
              <button
                type="button"
                onClick={() => setLines((prev) => [...prev, makeEmptyDispensingLine(prev.length + 1)])}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة بند</span>
              </button>
            </div>

            {lines.map((ln) => {
              const cons = consumers.find((c) => c.id === ln.consumerId);
              const needsMeter = cons && cons.meterType !== 'no_meter';
              const prevM = cons?.lastMeterReading ?? null;
              const currM = ln.currentMeterReading.trim() ? Number(ln.currentMeterReading) : null;
              const dispQty = Number(ln.dispensedLiters) || 0;
              let previewRate: number | null = null;
              let previewAnomaly = false;
              if (cons && needsMeter && prevM !== null && currM !== null) {
                const delta = ln.isMeterReset ? currM : currM - prevM;
                if (delta > 0) {
                  previewRate =
                    cons.meterType === 'odometer_km'
                      ? Math.round((dispQty / delta) * 100 * 100) / 100
                      : Math.round((dispQty / delta) * 100) / 100;
                  if (
                    cons.expectedConsumptionRate !== null &&
                    previewRate > cons.expectedConsumptionRate * (1 + cons.tolerancePercent / 100)
                  ) {
                    previewAnomaly = true;
                  }
                } else if (delta === 0 && !ln.isMeterReset && prevM > 0) {
                  previewAnomaly = true;
                }
              }

              return (
                <div
                  key={ln.localId}
                  className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-3">
                      <label className="mb-1 block text-slate-500">الآلية / المولد</label>
                      <select
                        value={ln.consumerId}
                        onChange={(e) => {
                          const cid = e.target.value;
                          const selected = consumers.find((c) => c.id === cid);
                          setLines((prev) =>
                            prev.map((x) =>
                              x.localId === ln.localId
                                ? {
                                    ...x,
                                    consumerId: cid,
                                    recipientName:
                                      selected?.assignedOperatorName || selected?.nameAr || x.recipientName,
                                    currentMeterReading: '',
                                  }
                                : x,
                            ),
                          );
                        }}
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        <option value="">صرف عام (بدون مركبة مسجلة)</option>
                        {matchingConsumers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.consumerCode} — {c.nameAr}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-slate-500">اسم المستلم</label>
                      <input
                        type="text"
                        value={ln.recipientName}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((x) =>
                              x.localId === ln.localId ? {...x, recipientName: e.target.value} : x,
                            ),
                          )
                        }
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        required
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-slate-500">المطلوب (لتر)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={ln.requestedLiters}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((x) =>
                              x.localId === ln.localId
                                ? {...x, requestedLiters: e.target.value, dispensedLiters: e.target.value}
                                : x,
                            ),
                          )
                        }
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        required
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-slate-500">المصروف فعلياً (لتر)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={ln.dispensedLiters}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((x) =>
                              x.localId === ln.localId ? {...x, dispensedLiters: e.target.value} : x,
                            ),
                          )
                        }
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        required
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-slate-500">
                        {needsMeter
                          ? `العداد (${prevM !== null ? `السابق ${formatNum(prevM, 1)}` : 'أول قراءة'})`
                          : 'العداد (غير مطلوب)'}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        disabled={!needsMeter}
                        value={ln.currentMeterReading}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((x) =>
                              x.localId === ln.localId ? {...x, currentMeterReading: e.target.value} : x,
                            ),
                          )
                        }
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 font-mono text-slate-900 disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        required={Boolean(needsMeter)}
                      />
                    </div>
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

                  {needsMeter ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                        <input
                          type="checkbox"
                          checked={ln.isMeterReset}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x) =>
                                x.localId === ln.localId ? {...x, isMeterReset: e.target.checked} : x,
                              ),
                            )
                          }
                          className="rounded border-slate-300"
                        />
                        <span>تصفير / استبدال عداد الآلية</span>
                      </label>
                      {previewRate !== null ? (
                        <span
                          className={`font-semibold ${
                            previewAnomaly ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          معدل الاستهلاك المحسوب: {formatNum(previewRate, 2)}{' '}
                          {cons?.meterType === 'odometer_km' ? 'لتر/100كم' : 'لتر/ساعة'}
                          {previewAnomaly ? ' (تحذير: شذوذ عن المعدل القياسي)' : ''}
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  {ln.isMeterReset ? (
                    <input
                      type="text"
                      value={ln.meterResetReason}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((x) =>
                            x.localId === ln.localId ? {...x, meterResetReason: e.target.value} : x,
                          ),
                        )
                      }
                      placeholder="سبب تصفير أو استبدال عداد الآلية (إلزامي)..."
                      className="w-full rounded-md border border-amber-300 bg-white px-2.5 py-1.5 text-slate-900 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-100"
                      required
                    />
                  ) : null}
                </div>
              );
            })}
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

      {/* Modal: Order Detail & Workflow */}
      <Modal
        isOpen={Boolean(detailDoc)}
        onClose={() => setDetailDoc(null)}
        title={detailDoc ? `أمر صرف محروقات ${detailDoc.orderNumber}` : ''}
        maxWidthClass="max-w-4xl"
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
                  <span className="text-slate-500">الوضع:</span>{' '}
                  <strong>{FUEL_DISPENSE_MODE_LABELS[detailDoc.dispenseMode]}</strong>
                </div>
                <div className="text-slate-500">
                  التاريخ: {detailDoc.dispenseDate} · عداد المضخة:{' '}
                  <span className="font-mono">
                    {formatNum(detailDoc.pumpMeterBefore, 2)} ← {formatNum(detailDoc.pumpMeterAfter, 2)}
                  </span>
                  {detailDoc.linkedStockIssueNumber
                    ? ` · سند الصرف: ${detailDoc.linkedStockIssueNumber}`
                    : ''}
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
                  لا يمكنك اعتماد أو ترحيل أمر الصرف لأنك منشئه (فصل المهام). يجب أن يتم الاعتماد والترحيل عبر مستخدم مخول آخر.
                </span>
              </div>
            ) : null}

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2">المستهلك</th>
                    <th className="px-3 py-2">المستلم</th>
                    <th className="px-3 py-2">الكمية المصروفة</th>
                    <th className="px-3 py-2">قراءة العداد</th>
                    <th className="px-3 py-2">معدل الاستهلاك</th>
                    <th className="px-3 py-2">المؤشر</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailDoc.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                        {l.consumerNameAr ? `${l.consumerNameAr} (${l.consumerCode})` : 'صرف عام'}
                      </td>
                      <td className="px-3 py-2">{l.recipientName}</td>
                      <td className="px-3 py-2 tabular-nums font-semibold">{formatLiters(l.dispensedLiters)}</td>
                      <td className="px-3 py-2 font-mono tabular-nums">
                        {l.currentMeterReading !== null
                          ? `${l.previousMeterReading !== null ? formatNum(l.previousMeterReading, 1) : '—'} ← ${formatNum(l.currentMeterReading, 1)}`
                          : '—'}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {l.actualConsumptionRate !== null ? formatNum(l.actualConsumptionRate, 2) : '—'}
                        {l.expectedConsumptionRate !== null
                          ? ` / متوقع ${formatNum(l.expectedConsumptionRate, 2)}`
                          : ''}
                      </td>
                      <td className="px-3 py-2">
                        {l.isAnomalous ? (
                          <div className="flex items-center gap-1 text-red-600 dark:text-red-400">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>{l.anomalyReason || 'شذوذ استهلاك'}</span>
                          </div>
                        ) : (
                          <StatusLabel tone="success" label="طبيعي" />
                        )}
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
                  <span>ترحيل وخصم من الخزان</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Modal: Reject Order */}
      <Modal isOpen={rejectOpen} onClose={() => setRejectOpen(false)} title="سبب رفض أمر صرف المحروقات">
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

      {/* Modal: Full Pump Meter History */}
      <Modal
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title="سجل قراءات عدادات المضخات (غير قابل للتعديل)"
        maxWidthClass="max-w-4xl"
      >
        <div className="space-y-3 text-xs">
          {pumpHistory.length === 0 ? (
            <p className="py-6 text-center text-slate-500">لا توجد قراءات مسجلة بعد.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2">الخزان</th>
                    <th className="px-3 py-2">نوع الحدث</th>
                    <th className="px-3 py-2">أمر الصرف</th>
                    <th className="px-3 py-2">قبل</th>
                    <th className="px-3 py-2">بعد</th>
                    <th className="px-3 py-2">الفرق (لتر)</th>
                    <th className="px-3 py-2">المسجل / السبب</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pumpHistory.map((h) => (
                    <tr key={h.id}>
                      <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                        {h.tankNameAr} ({h.tankCode})
                      </td>
                      <td className="px-3 py-2">{FUEL_PUMP_EVENT_LABELS[h.eventType]}</td>
                      <td className="px-3 py-2 font-mono">{h.orderNumber || '—'}</td>
                      <td className="px-3 py-2 tabular-nums">{formatNum(h.readingBefore, 2)}</td>
                      <td className="px-3 py-2 tabular-nums font-semibold">{formatNum(h.readingAfter, 2)}</td>
                      <td className="px-3 py-2 tabular-nums">{formatLiters(h.deltaLiters)}</td>
                      <td className="px-3 py-2 text-slate-500">
                        <div>{h.recordedByName}</div>
                        <div>{h.reason || '—'}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
