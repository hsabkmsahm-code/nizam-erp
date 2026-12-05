import {ArrowRightLeft, Edit3, Fuel, Gauge, History, Plus} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {FilterTabs} from '@/src/components/ui/FilterTabs';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {DEPARTMENTS_CATALOG} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {fuelService, type FuelSharedReferences} from '@/src/services/fuelService';
import type {
  DepartmentCode,
  FuelConsumer,
  FuelConsumerType,
  FuelMeterType,
  FuelPumpMeterHistoryRow,
  FuelTankKind,
  FuelTankStatusRow,
} from '@/src/types/erp';
import {
  FUEL_CONSUMER_TYPE_LABELS,
  FUEL_METER_TYPE_LABELS,
  FUEL_PUMP_EVENT_LABELS,
  FUEL_TANK_ALERT_META,
  FUEL_TANK_KIND_LABELS,
  formatLiters,
  formatNum,
  todayIso,
} from './fuelLabels';

export function FuelTanksAndConsumersPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [tab, setTab] = useState<'tanks' | 'consumers'>('tanks');
  const [tanks, setTanks] = useState<FuelTankStatusRow[]>([]);
  const [consumers, setConsumers] = useState<FuelConsumer[]>([]);
  const [pumpHistory, setPumpHistory] = useState<FuelPumpMeterHistoryRow[]>([]);
  const [refs, setRefs] = useState<FuelSharedReferences>({
    warehouses: [],
    items: [],
    units: [],
    costCenters: [],
    warehouseStock: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const canManageTanks = hasPermission('fuel.tanks.manage');
  const canManageConsumers = hasPermission('fuel.consumers.manage');
  const canTransfer = hasPermission('inventory.transfers.create');

  // Tank Modal
  const [tankModalOpen, setTankModalOpen] = useState(false);
  const [editingTank, setEditingTank] = useState<FuelTankStatusRow | null>(null);
  const [warehouseId, setWarehouseId] = useState('');
  const [tankCode, setTankCode] = useState('');
  const [tankNameAr, setTankNameAr] = useState('');
  const [tankFuelItemId, setTankFuelItemId] = useState('');
  const [tankKind, setTankKind] = useState<FuelTankKind>('ground_main');
  const [capacityLiters, setCapacityLiters] = useState('20000');
  const [safetyReserveLiters, setSafetyReserveLiters] = useState('2000');
  const [warningLevelLiters, setWarningLevelLiters] = useState('5000');
  const [criticalAlertLiters, setCriticalAlertLiters] = useState('3000');
  const [initialPumpMeter, setInitialPumpMeter] = useState('0');
  const [locationNotes, setLocationNotes] = useState('');
  const [tankActive, setTankActive] = useState(true);
  const [savingTank, setSavingTank] = useState(false);

  // Inter-Tank Transfer Modal
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferDate, setTransferDate] = useState(todayIso());
  const [fromTankId, setFromTankId] = useState('');
  const [toTankId, setToTankId] = useState('');
  const [transferQty, setTransferQty] = useState('');
  const [transferNotes, setTransferNotes] = useState('');
  const [savingTransfer, setSavingTransfer] = useState(false);

  // Tank Pump Meter History Modal
  const [historyTank, setHistoryTank] = useState<FuelTankStatusRow | null>(null);

  // Consumer Modal
  const [consumerModalOpen, setConsumerModalOpen] = useState(false);
  const [editingConsumer, setEditingConsumer] = useState<FuelConsumer | null>(null);
  const [consumerCode, setConsumerCode] = useState('');
  const [consumerNameAr, setConsumerNameAr] = useState('');
  const [consumerType, setConsumerType] = useState<FuelConsumerType>('vehicle');
  const [plateOrSerialNo, setPlateOrSerialNo] = useState('');
  const [consumerFuelItemId, setConsumerFuelItemId] = useState('');
  const [departmentCode, setDepartmentCode] = useState<string>('');
  const [costCenterId, setCostCenterId] = useState<string>('');
  const [meterType, setMeterType] = useState<FuelMeterType>('odometer_km');
  const [initialMeterReading, setInitialMeterReading] = useState('');
  const [consTankCapacity, setConsTankCapacity] = useState('');
  const [maxSingleFill, setMaxSingleFill] = useState('');
  const [expectedRate, setExpectedRate] = useState('');
  const [tolerancePercent, setTolerancePercent] = useState('25');
  const [assignedOperatorName, setAssignedOperatorName] = useState('');
  const [consumerNotes, setConsumerNotes] = useState('');
  const [consumerActive, setConsumerActive] = useState(true);
  const [savingConsumer, setSavingConsumer] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tankList, consList, shared, histList] = await Promise.all([
        fuelService.fetchTanksStatus(isDemoMode),
        fuelService.fetchConsumers(isDemoMode),
        fuelService.fetchSharedReferences(isDemoMode),
        fuelService.fetchPumpMeterHistory(isDemoMode),
      ]);
      setTanks(tankList);
      setConsumers(consList);
      setRefs(shared);
      setPumpHistory(histList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الخزانات والمستهلكين.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const fuelWarehouses = useMemo(
    () => refs.warehouses.filter((w) => w.isActive && w.warehouseType === 'fuel'),
    [refs.warehouses],
  );

  const literFuelItems = useMemo(
    () => refs.items.filter((i) => i.isActive && i.baseUnitCode === 'LITER'),
    [refs.items],
  );

  const openNewTank = () => {
    setEditingTank(null);
    const linkedWhIds = new Set(tanks.map((t) => t.warehouseId));
    const availableWh = fuelWarehouses.find((w) => !linkedWhIds.has(w.id)) ?? fuelWarehouses[0];
    setWarehouseId(availableWh?.id ?? '');
    setTankCode('');
    setTankNameAr('');
    setTankFuelItemId(literFuelItems[0]?.id ?? '');
    setTankKind('ground_main');
    setCapacityLiters('20000');
    setSafetyReserveLiters('2000');
    setWarningLevelLiters('5000');
    setCriticalAlertLiters('3000');
    setInitialPumpMeter('0');
    setLocationNotes('');
    setTankActive(true);
    setTankModalOpen(true);
  };

  const openEditTank = (t: FuelTankStatusRow) => {
    setEditingTank(t);
    setWarehouseId(t.warehouseId);
    setTankCode(t.tankCode);
    setTankNameAr(t.tankNameAr);
    setTankFuelItemId(t.fuelItemId);
    setTankKind(t.tankKind);
    setCapacityLiters(String(t.capacityLiters));
    setSafetyReserveLiters(String(t.safetyReserveLiters));
    setWarningLevelLiters(String(t.warningLevelLiters));
    setCriticalAlertLiters(String(t.criticalAlertLiters));
    setInitialPumpMeter(String(t.pumpMeterReading));
    setLocationNotes(t.locationNotes ?? '');
    setTankActive(t.isActive);
    setTankModalOpen(true);
  };

  const handleSaveTank = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingTank(true);
    try {
      await fuelService.saveTank(
        isDemoMode,
        {
          tankId: editingTank?.tankId,
          warehouseId,
          tankCode,
          nameAr: tankNameAr,
          fuelItemId: tankFuelItemId,
          tankKind,
          capacityLiters: Number(capacityLiters),
          safetyReserveLiters: Number(safetyReserveLiters || 0),
          warningLevelLiters: Number(warningLevelLiters || 0),
          criticalAlertLiters: Number(criticalAlertLiters || 0),
          initialPumpMeter: Number(initialPumpMeter || 0),
          locationNotes,
          isActive: tankActive,
        },
        user.id,
        user.fullName,
      );
      pushToast({type: 'success', title: 'تم حفظ بيانات خزان الوقود بنجاح.'});
      setTankModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر حفظ الخزان.'});
    } finally {
      setSavingTank(false);
    }
  };

  const openTransfer = () => {
    setTransferDate(todayIso());
    const first = tanks.find((t) => t.isActive && t.currentLiters > 0) ?? tanks[0];
    setFromTankId(first?.tankId ?? '');
    const compatible = tanks.find(
      (t) => t.isActive && t.tankId !== first?.tankId && t.fuelItemId === first?.fuelItemId,
    );
    setToTankId(compatible?.tankId ?? '');
    setTransferQty('');
    setTransferNotes('');
    setTransferOpen(true);
  };

  const handleSaveTransfer = async (e: FormEvent) => {
    e.preventDefault();
    setSavingTransfer(true);
    try {
      await fuelService.transferBetweenTanks(isDemoMode, {
        transferDate,
        fromTankId,
        toTankId,
        quantityLiters: Number(transferQty),
        notes: transferNotes,
      });
      pushToast({
        type: 'success',
        title: isDemoMode
          ? 'تم التحقق من توافق الخزانين وسعة الاستيعاب بنجاح (معاينة).'
          : 'تم إنشاء مسودة سند التحويل بين الخزانات في وحدة التحويل بين المستودعات للاعتماد والترحيل.',
      });
      setTransferOpen(false);
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر إنشاء التحويل.'});
    } finally {
      setSavingTransfer(false);
    }
  };

  const openNewConsumer = () => {
    setEditingConsumer(null);
    setConsumerCode('');
    setConsumerNameAr('');
    setConsumerType('vehicle');
    setPlateOrSerialNo('');
    setConsumerFuelItemId(literFuelItems[0]?.id ?? '');
    setDepartmentCode('');
    setCostCenterId('');
    setMeterType('odometer_km');
    setInitialMeterReading('');
    setConsTankCapacity('');
    setMaxSingleFill('');
    setExpectedRate('');
    setTolerancePercent('25');
    setAssignedOperatorName('');
    setConsumerNotes('');
    setConsumerActive(true);
    setConsumerModalOpen(true);
  };

  const openEditConsumer = (c: FuelConsumer) => {
    setEditingConsumer(c);
    setConsumerCode(c.consumerCode);
    setConsumerNameAr(c.nameAr);
    setConsumerType(c.consumerType);
    setPlateOrSerialNo(c.plateOrSerialNo ?? '');
    setConsumerFuelItemId(c.fuelItemId);
    setDepartmentCode(c.departmentCode ?? '');
    setCostCenterId(c.costCenterId ?? '');
    setMeterType(c.meterType);
    setInitialMeterReading(c.lastMeterReading !== null ? String(c.lastMeterReading) : '');
    setConsTankCapacity(c.tankCapacityLiters !== null ? String(c.tankCapacityLiters) : '');
    setMaxSingleFill(c.maxSingleFillLiters !== null ? String(c.maxSingleFillLiters) : '');
    setExpectedRate(c.expectedConsumptionRate !== null ? String(c.expectedConsumptionRate) : '');
    setTolerancePercent(String(c.tolerancePercent));
    setAssignedOperatorName(c.assignedOperatorName ?? '');
    setConsumerNotes(c.notes ?? '');
    setConsumerActive(c.isActive);
    setConsumerModalOpen(true);
  };

  const handleSaveConsumer = async (e: FormEvent) => {
    e.preventDefault();
    setSavingConsumer(true);
    try {
      await fuelService.saveConsumer(isDemoMode, {
        consumerId: editingConsumer?.id,
        consumerCode,
        nameAr: consumerNameAr,
        consumerType,
        plateOrSerialNo,
        fuelItemId: consumerFuelItemId,
        departmentCode: (departmentCode || null) as DepartmentCode | null,
        costCenterId: costCenterId || null,
        meterType,
        initialMeterReading: initialMeterReading.trim() ? Number(initialMeterReading) : null,
        tankCapacityLiters: consTankCapacity.trim() ? Number(consTankCapacity) : null,
        maxSingleFillLiters: maxSingleFill.trim() ? Number(maxSingleFill) : null,
        expectedConsumptionRate: expectedRate.trim() ? Number(expectedRate) : null,
        tolerancePercent: Number(tolerancePercent || 25),
        assignedOperatorName,
        notes: consumerNotes,
        isActive: consumerActive,
      });
      pushToast({type: 'success', title: 'تم حفظ بيانات الآلية / المولد بنجاح.'});
      setConsumerModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر حفظ المستهلك.'});
    } finally {
      setSavingConsumer(false);
    }
  };

  const tankColumns = useMemo<DataTableColumn<FuelTankStatusRow>[]>(
    () => [
      {
        key: 'code',
        header: 'الخزان والصنف',
        sortable: true,
        sortValue: (r) => r.tankCode,
        render: (r) => (
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">{r.tankNameAr}</div>
            <div className="mt-0.5 text-xs text-slate-500">
              <span className="font-mono">{r.tankCode}</span> · {r.fuelItemNameAr} ·{' '}
              {FUEL_TANK_KIND_LABELS[r.tankKind]}
            </div>
          </div>
        ),
      },
      {
        key: 'level',
        header: 'الرصيد / السعة',
        sortable: true,
        sortValue: (r) => r.currentLiters,
        render: (r) => (
          <div className="tabular-nums text-xs">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {formatLiters(r.currentLiters)} / {formatLiters(r.capacityLiters)}
            </div>
            <div className="text-slate-500">
              الامتلاء {formatNum(r.fillPercent, 1)}% · أمان: {formatLiters(r.safetyReserveLiters)}
            </div>
          </div>
        ),
      },
      {
        key: 'meter',
        header: 'عداد المضخة وآخر قياس',
        render: (r) => (
          <div className="tabular-nums text-xs">
            <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">
              المضخة: {formatNum(r.pumpMeterReading, 2)}
            </div>
            <div className="text-slate-500">
              آخر قياس فعلي: {r.lastDipLiters !== null ? formatLiters(r.lastDipLiters) : '—'}
            </div>
          </div>
        ),
      },
      {
        key: 'alert',
        header: 'الحالة',
        render: (r) => (
          <div className="flex flex-col items-start gap-1">
            <StatusLabel
              tone={FUEL_TANK_ALERT_META[r.alertStatus].tone}
              label={FUEL_TANK_ALERT_META[r.alertStatus].label}
            />
            {!r.isActive ? <StatusLabel tone="neutral" label="موقوف" /> : null}
          </div>
        ),
      },
      {
        key: 'actions',
        header: 'إجراءات',
        align: 'end',
        render: (r) => (
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setHistoryTank(r)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <History className="h-3.5 w-3.5" />
              <span>العداد</span>
            </button>
            {canManageTanks ? (
              <button
                type="button"
                onClick={() => openEditTank(r)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>تعديل</span>
              </button>
            ) : null}
          </div>
        ),
      },
    ],
    [canManageTanks],
  );

  const consumerColumns = useMemo<DataTableColumn<FuelConsumer>[]>(
    () => [
      {
        key: 'code',
        header: 'المستهلك',
        sortable: true,
        sortValue: (r) => r.consumerCode,
        render: (r) => (
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">{r.nameAr}</div>
            <div className="mt-0.5 text-xs text-slate-500">
              <span className="font-mono">{r.consumerCode}</span>
              {r.plateOrSerialNo ? ` · لوحة/رقم: ${r.plateOrSerialNo}` : ''}
            </div>
          </div>
        ),
      },
      {
        key: 'type',
        header: 'النوع والوقود',
        render: (r) => (
          <div className="text-xs">
            <div className="font-medium text-slate-800 dark:text-slate-200">
              {FUEL_CONSUMER_TYPE_LABELS[r.consumerType]}
            </div>
            <div className="text-slate-500">{r.fuelItemNameAr}</div>
          </div>
        ),
      },
      {
        key: 'meter',
        header: 'العداد وآخر قراءة',
        render: (r) => (
          <div className="tabular-nums text-xs">
            <div>{FUEL_METER_TYPE_LABELS[r.meterType]}</div>
            <div className="font-mono text-slate-500">
              آخر قراءة: {r.lastMeterReading !== null ? formatNum(r.lastMeterReading, 2) : '—'}
            </div>
          </div>
        ),
      },
      {
        key: 'limits',
        header: 'الحدود والمعدل القياسي',
        render: (r) => (
          <div className="tabular-nums text-xs text-slate-600 dark:text-slate-400">
            <div>سقف التعبئة: {r.maxSingleFillLiters ? formatLiters(r.maxSingleFillLiters) : 'غير مقيد'}</div>
            <div>
              المعدل: {r.expectedConsumptionRate !== null ? formatNum(r.expectedConsumptionRate, 2) : '—'} (±
              {r.tolerancePercent}%)
            </div>
          </div>
        ),
      },
      {
        key: 'status',
        header: 'الحالة',
        render: (r) => (
          <StatusLabel tone={r.isActive ? 'success' : 'neutral'} label={r.isActive ? 'نشط' : 'موقوف'} />
        ),
      },
      {
        key: 'actions',
        header: 'إجراءات',
        align: 'end',
        render: (r) =>
          canManageConsumers ? (
            <button
              type="button"
              onClick={() => openEditConsumer(r)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>تعديل</span>
            </button>
          ) : null,
      },
    ],
    [canManageConsumers],
  );

  const selectedFromTank = useMemo(
    () => tanks.find((t) => t.tankId === fromTankId),
    [fromTankId, tanks],
  );
  const compatibleDestTanks = useMemo(
    () =>
      tanks.filter(
        (t) =>
          t.isActive &&
          t.tankId !== fromTankId &&
          (!selectedFromTank || t.fuelItemId === selectedFromTank.fuelItemId),
      ),
    [fromTankId, selectedFromTank, tanks],
  );

  const selectedTankHistory = useMemo(
    () => (historyTank ? pumpHistory.filter((h) => h.fuelTankId === historyTank.tankId) : []),
    [historyTank, pumpHistory],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            خزانات المحروقات والآليات والمولدات المستهلكة
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            ربط كل خزان بمستودع وقود واحد وسعة قصوى محمية على مستوى قاعدة البيانات، مع تعريف الآليات والمولدات وحدود استهلاكها.
          </p>
        </div>

        <FilterTabs<'tanks' | 'consumers'>
          ariaLabel="تبديل قسم المحروقات"
          variant="bordered"
          value={tab}
          onChange={setTab}
          options={[
            {
              value: 'tanks',
              label: `خزانات الوقود (${tanks.length})`,
              icon: <Fuel className="h-3.5 w-3.5" />,
            },
            {
              value: 'consumers',
              label: `الآليات والمولدات (${consumers.length})`,
              icon: <Gauge className="h-3.5 w-3.5" />,
            },
          ]}
        />
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      ) : null}

      {tab === 'tanks' ? (
        <DataTable
          rows={tanks}
          columns={tankColumns}
          rowKey={(r) => r.tankId}
          isLoading={loading}
          searchPlaceholder="ابحث بكود الخزان أو اسمه أو نوع الوقود..."
          searchFilter={(r, q) =>
            r.tankCode.toLowerCase().includes(q) ||
            r.tankNameAr.toLowerCase().includes(q) ||
            r.fuelItemNameAr.toLowerCase().includes(q)
          }
          toolbarExtra={
            <div className="flex flex-wrap items-center gap-2">
              {canTransfer && tanks.filter((t) => t.isActive).length >= 2 ? (
                <button
                  type="button"
                  onClick={openTransfer}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  <span>تحويل بين الخزانات</span>
                </button>
              ) : null}
              {canManageTanks ? (
                <button
                  type="button"
                  onClick={openNewTank}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>إضافة خزان وقود</span>
                </button>
              ) : null}
            </div>
          }
          emptyTitle="لا توجد خزانات وقود معرفة"
          emptyDescription="أضف مستودع وقود (نوع fuel) وصنف وقود بوحدة اللتر في دليل المخازن أولاً، ثم اربطهما هنا."
        />
      ) : (
        <DataTable
          rows={consumers}
          columns={consumerColumns}
          rowKey={(r) => r.id}
          isLoading={loading}
          searchPlaceholder="ابحث بكود المستهلك أو اسمه أو رقم اللوحة..."
          searchFilter={(r, q) =>
            r.consumerCode.toLowerCase().includes(q) ||
            r.nameAr.toLowerCase().includes(q) ||
            (r.plateOrSerialNo || '').toLowerCase().includes(q)
          }
          toolbarExtra={
            canManageConsumers ? (
              <button
                type="button"
                onClick={openNewConsumer}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة آلية / مولد</span>
              </button>
            ) : null
          }
          emptyTitle="لا توجد آليات أو مولدات مسجلة"
          emptyDescription="عرّف المركبات والمولدات والمعدات الثقيلة لمتابعة استهلاكها وكشف الشذوذ تلقائياً."
        />
      )}

      {/* Modal: Save Fuel Tank */}
      <Modal
        isOpen={tankModalOpen}
        onClose={() => setTankModalOpen(false)}
        title={editingTank ? `تعديل الخزان ${editingTank.tankCode}` : 'تعريف خزان وقود جديد'}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveTank} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                مستودع المحروقات المرتبط
              </label>
              <select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                disabled={Boolean(editingTank)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              >
                <option value="">اختر مستودع وقود...</option>
                {fuelWarehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.nameAr} ({w.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                صنف الوقود (وحدة اللتر)
              </label>
              <select
                value={tankFuelItemId}
                onChange={(e) => setTankFuelItemId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              >
                <option value="">اختر صنف الوقود...</option>
                {literFuelItems.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.nameAr} ({i.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">كود الخزان</label>
              <input
                type="text"
                value={tankCode}
                onChange={(e) => setTankCode(e.target.value)}
                placeholder="TNK-DSL-01"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">اسم الخزان</label>
              <input
                type="text"
                value={tankNameAr}
                onChange={(e) => setTankNameAr(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">نوع الخزان</label>
              <select
                value={tankKind}
                onChange={(e) => setTankKind(e.target.value as FuelTankKind)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {Object.entries(FUEL_TANK_KIND_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                السعة القصوى (لتر)
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                value={capacityLiters}
                onChange={(e) => setCapacityLiters(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                حد التحذير (لتر)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={warningLevelLiters}
                onChange={(e) => setWarningLevelLiters(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                الحد الحرج (لتر)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={criticalAlertLiters}
                onChange={(e) => setCriticalAlertLiters(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                احتياطي الأمان (لتر)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={safetyReserveLiters}
                onChange={(e) => setSafetyReserveLiters(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {!editingTank ? (
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                  القراءة الافتتاحية لعداد المضخة
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={initialPumpMeter}
                  onChange={(e) => setInitialPumpMeter(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            ) : null}
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الموقع والملاحظات</label>
              <input
                type="text"
                value={locationNotes}
                onChange={(e) => setLocationNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={tankActive}
              onChange={(e) => setTankActive(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>الخزان نشط ومتاح لعمليات الاستلام والصرف</span>
          </label>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setTankModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingTank}
              className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {savingTank ? 'جارٍ الحفظ...' : 'حفظ الخزان'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Transfer Between Tanks */}
      <Modal
        isOpen={transferOpen}
        onClose={() => setTransferOpen(false)}
        title="إنشاء تحويل وقود بين خزانين متوافقين"
      >
        <form onSubmit={handleSaveTransfer} className="space-y-4 text-xs">
          <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3 text-teal-900 dark:border-teal-900/50 dark:bg-teal-950/30 dark:text-teal-200">
            ينشئ هذا الإجراء مسودة سند تحويل مخزني بين مستودعي الخزانين مع التحقق المسبق من تطابق نوع الوقود وتوفر الرصيد وعدم تجاوز سعة الخزان الوجهة.
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">تاريخ التحويل</label>
              <input
                type="date"
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الكمية (لتر)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={transferQty}
                onChange={(e) => setTransferQty(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الخزان المصدر</label>
              <select
                value={fromTankId}
                onChange={(e) => {
                  setFromTankId(e.target.value);
                  setToTankId('');
                }}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              >
                <option value="">اختر الخزان المصدر...</option>
                {tanks
                  .filter((t) => t.isActive)
                  .map((t) => (
                    <option key={t.tankId} value={t.tankId}>
                      {t.tankNameAr} ({formatLiters(t.currentLiters)})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                الخزان الوجهة (نفس نوع الوقود)
              </label>
              <select
                value={toTankId}
                onChange={(e) => setToTankId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              >
                <option value="">اختر الخزان الوجهة...</option>
                {compatibleDestTanks.map((t) => (
                  <option key={t.tankId} value={t.tankId}>
                    {t.tankNameAr} (متاح للسعة: {formatLiters(t.capacityLiters - t.currentLiters)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">ملاحظات</label>
            <input
              type="text"
              value={transferNotes}
              onChange={(e) => setTransferNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setTransferOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingTransfer}
              className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {savingTransfer ? 'جارٍ الإنشاء...' : 'إنشاء مسودة التحويل'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Pump Meter History for a Tank */}
      <Modal
        isOpen={Boolean(historyTank)}
        onClose={() => setHistoryTank(null)}
        title={historyTank ? `سجل عداد مضخة الخزان — ${historyTank.tankNameAr}` : ''}
        maxWidthClass="max-w-3xl"
      >
        <div className="space-y-3 text-xs">
          {selectedTankHistory.length === 0 ? (
            <p className="py-6 text-center text-slate-500">لا توجد قراءات مسجلة لعداد مضخة هذا الخزان.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2">الحدث</th>
                    <th className="px-3 py-2">أمر الصرف</th>
                    <th className="px-3 py-2">قبل</th>
                    <th className="px-3 py-2">بعد</th>
                    <th className="px-3 py-2">الكمية</th>
                    <th className="px-3 py-2">السبب / المسجل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {selectedTankHistory.map((h) => (
                    <tr key={h.id}>
                      <td className="px-3 py-2 font-medium">{FUEL_PUMP_EVENT_LABELS[h.eventType]}</td>
                      <td className="px-3 py-2 font-mono">{h.orderNumber || '—'}</td>
                      <td className="px-3 py-2 tabular-nums">{formatNum(h.readingBefore, 2)}</td>
                      <td className="px-3 py-2 tabular-nums font-semibold">{formatNum(h.readingAfter, 2)}</td>
                      <td className="px-3 py-2 tabular-nums">{formatLiters(h.deltaLiters)}</td>
                      <td className="px-3 py-2 text-slate-500">
                        <div>{h.reason || '—'}</div>
                        <div>{h.recordedByName}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>

      {/* Modal: Save Fuel Consumer */}
      <Modal
        isOpen={consumerModalOpen}
        onClose={() => setConsumerModalOpen(false)}
        title={editingConsumer ? `تعديل ${editingConsumer.consumerCode}` : 'إضافة آلية أو مولد مستهلك للوقود'}
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSaveConsumer} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">كود المستهلك</label>
              <input
                type="text"
                value={consumerCode}
                onChange={(e) => setConsumerCode(e.target.value)}
                placeholder="GEN-01 / TRK-04"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الاسم / البيان</label>
              <input
                type="text"
                value={consumerNameAr}
                onChange={(e) => setConsumerNameAr(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">النوع</label>
              <select
                value={consumerType}
                onChange={(e) => setConsumerType(e.target.value as FuelConsumerType)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {Object.entries(FUEL_CONSUMER_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">صنف الوقود</label>
              <select
                value={consumerFuelItemId}
                onChange={(e) => setConsumerFuelItemId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              >
                <option value="">اختر صنف الوقود...</option>
                {literFuelItems.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">رقم اللوحة / التسلسل</label>
              <input
                type="text"
                value={plateOrSerialNo}
                onChange={(e) => setPlateOrSerialNo(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">القسم التابع</label>
              <select
                value={departmentCode}
                onChange={(e) => setDepartmentCode(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">بدون تحديد</option>
                {Object.values(DEPARTMENTS_CATALOG).map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.nameAr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">نوع العداد</label>
              <select
                value={meterType}
                onChange={(e) => setMeterType(e.target.value as FuelMeterType)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {Object.entries(FUEL_METER_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            {!editingConsumer && meterType !== 'no_meter' ? (
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                  قراءة العداد الافتتاحية
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={initialMeterReading}
                  onChange={(e) => setInitialMeterReading(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            ) : null}
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                مركز التكلفة (اختياري)
              </label>
              <select
                value={costCenterId}
                onChange={(e) => setCostCenterId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">بدون مركز تكلفة</option>
                {refs.costCenters.map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.code} — {cc.nameAr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                سعة خزان الآلية (لتر)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={consTankCapacity}
                onChange={(e) => setConsTankCapacity(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                أقصى تعبئة واحدة (لتر)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={maxSingleFill}
                onChange={(e) => setMaxSingleFill(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                {meterType === 'odometer_km'
                  ? 'المعدل المتوقع (لتر/100كم)'
                  : meterType === 'hour_meter'
                    ? 'المعدل المتوقع (لتر/ساعة)'
                    : 'المعدل المتوقع'}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={expectedRate}
                onChange={(e) => setExpectedRate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                هامش التسامح (%)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                max="300"
                value={tolerancePercent}
                onChange={(e) => setTolerancePercent(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">السائق / المشغل المسؤول</label>
              <input
                type="text"
                value={assignedOperatorName}
                onChange={(e) => setAssignedOperatorName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">ملاحظات</label>
              <input
                type="text"
                value={consumerNotes}
                onChange={(e) => setConsumerNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={consumerActive}
              onChange={(e) => setConsumerActive(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>المستهلك نشط ومتاح في أوامر الصرف</span>
          </label>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setConsumerModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingConsumer}
              className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {savingConsumer ? 'جارٍ الحفظ...' : 'حفظ المستهلك'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
