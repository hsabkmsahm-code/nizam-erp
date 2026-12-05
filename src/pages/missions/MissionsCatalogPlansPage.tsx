import {ClipboardList, Edit3, Eye, Package, Plus, Trash2} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {FilterTabs} from '@/src/components/ui/FilterTabs';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {inventoryService} from '@/src/services/inventoryService';
import {missionsService} from '@/src/services/missionsService';
import type {
  BatchKitPlan,
  BatchKitPlanAvailabilityRow,
  InventoryItem,
  KitConditionGrade,
  KitCustodyKind,
  MissionKitItemConfig,
  MissionKitType,
  TrainingBatch,
  Warehouse,
} from '@/src/types/erp';

interface PlanDraftLine {
  localId: string;
  itemId: string;
  quantityPerTrainee: string;
  requiredVariantLabel: string;
  notes: string;
}

function makePlanLine(idx: number): PlanDraftLine {
  return {
    localId: `pl-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    itemId: '',
    quantityPerTrainee: '1',
    requiredVariantLabel: '',
    notes: '',
  };
}

function formatQty(v: number): string {
  return v.toLocaleString('en-US', {maximumFractionDigits: 4});
}

export function MissionsCatalogPlansPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [tab, setTab] = useState<'catalog' | 'plans'>('catalog');
  const [kitTypes, setKitTypes] = useState<MissionKitType[]>([]);
  const [kitItems, setKitItems] = useState<MissionKitItemConfig[]>([]);
  const [plans, setPlans] = useState<BatchKitPlan[]>([]);
  const [allItems, setAllItems] = useState<InventoryItem[]>([]);
  const [batches, setBatches] = useState<TrainingBatch[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Kit Item Config Modal
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingKitItem, setEditingKitItem] = useState<MissionKitItemConfig | null>(null);
  const [cfgItemId, setCfgItemId] = useState('');
  const [cfgKitTypeId, setCfgKitTypeId] = useState('');
  const [cfgCustodyKind, setCfgCustodyKind] = useState<KitCustodyKind>('returnable');
  const [cfgExchangeable, setCfgExchangeable] = useState(true);
  const [cfgRequiresSize, setCfgRequiresSize] = useState(true);
  const [cfgRequiresVariant, setCfgRequiresVariant] = useState(false);
  const [cfgDefaultCond, setCfgDefaultCond] = useState<KitConditionGrade>('new');
  const [cfgNotes, setCfgNotes] = useState('');
  const [cfgIsActive, setCfgIsActive] = useState(true);
  const [savingItemCfg, setSavingItemCfg] = useState(false);

  // Plan Modal
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<BatchKitPlan | null>(null);
  const [planBatchId, setPlanBatchId] = useState('');
  const [planWarehouseId, setPlanWarehouseId] = useState('');
  const [planNotes, setPlanNotes] = useState('');
  const [planLines, setPlanLines] = useState<PlanDraftLine[]>([makePlanLine(1)]);
  const [savingPlan, setSavingPlan] = useState(false);

  // Availability Modal
  const [availPlan, setAvailPlan] = useState<BatchKitPlan | null>(null);
  const [availWarehouseId, setAvailWarehouseId] = useState('');
  const [availRows, setAvailRows] = useState<BatchKitPlanAvailabilityRow[]>([]);
  const [loadingAvail, setLoadingAvail] = useState(false);

  const canManageCatalog = hasPermission('missions.catalog.manage');
  const canManagePlans = hasPermission('missions.plans.manage');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [kt, ki, pl, itms, bts, whs] = await Promise.all([
        missionsService.fetchKitTypes(isDemoMode),
        missionsService.fetchKitItemConfigs(isDemoMode),
        missionsService.fetchBatchKitPlans(isDemoMode),
        inventoryService.fetchItems(isDemoMode),
        missionsService.fetchBatches(isDemoMode),
        inventoryService.fetchWarehouses(isDemoMode),
      ]);
      setKitTypes(kt);
      setKitItems(ki);
      setPlans(pl);
      setAllItems(itms.filter((i) => i.isActive));
      setBatches(bts);
      setWarehouses(whs.filter((w) => w.isActive));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل دليل المهمات والخطط.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const itemMap = useMemo(() => new Map(allItems.map((i) => [i.id, i])), [allItems]);

  const openCreateKitItem = () => {
    if (allItems.length === 0 || kitTypes.length === 0) {
      pushToast({type: 'warning', title: 'تأكد من وجود أصناف مخزنية وتصنيفات مهمات أولاً.'});
      return;
    }
    setEditingKitItem(null);
    setCfgItemId(allItems[0].id);
    setCfgKitTypeId(kitTypes[0].id);
    setCfgCustodyKind('returnable');
    setCfgExchangeable(true);
    setCfgRequiresSize(true);
    setCfgRequiresVariant(false);
    setCfgDefaultCond('new');
    setCfgNotes('');
    setCfgIsActive(true);
    setItemModalOpen(true);
  };

  const openEditKitItem = (cfg: MissionKitItemConfig) => {
    setEditingKitItem(cfg);
    setCfgItemId(cfg.itemId);
    setCfgKitTypeId(cfg.kitTypeId);
    setCfgCustodyKind(cfg.custodyKind);
    setCfgExchangeable(cfg.isExchangeable);
    setCfgRequiresSize(cfg.requiresSize);
    setCfgRequiresVariant(cfg.requiresVariant);
    setCfgDefaultCond(cfg.defaultCondition);
    setCfgNotes(cfg.notes || '');
    setCfgIsActive(cfg.isActive);
    setItemModalOpen(true);
  };

  const handleSaveKitItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingItemCfg(true);
    try {
      await missionsService.saveKitItemConfig(
        isDemoMode,
        {
          id: editingKitItem?.id,
          itemId: cfgItemId,
          kitTypeId: cfgKitTypeId,
          custodyKind: cfgCustodyKind,
          isExchangeable: cfgExchangeable,
          requiresSize: cfgRequiresSize,
          requiresVariant: cfgRequiresVariant,
          defaultCondition: cfgDefaultCond,
          notes: cfgNotes,
          isActive: cfgIsActive,
        },
        user.id,
      );
      pushToast({type: 'success', title: 'تم حفظ إعدادات صنف المهمات'});
      setItemModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ الصنف',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingItemCfg(false);
    }
  };

  const openCreatePlan = () => {
    if (batches.length === 0 || kitItems.length === 0) {
      pushToast({
        type: 'warning',
        title: 'بيانات ناقصة',
        description: 'يجب وجود دفعة تدريبية وصنف مهمات واحد على الأقل.',
      });
      return;
    }
    setEditingPlan(null);
    setPlanBatchId(batches[0].id);
    setPlanWarehouseId(warehouses[0]?.id || '');
    setPlanNotes('');
    setPlanLines([makePlanLine(1)]);
    setPlanModalOpen(true);
  };

  const openEditPlan = (p: BatchKitPlan) => {
    setEditingPlan(p);
    setPlanBatchId(p.batchId);
    setPlanWarehouseId(p.warehouseId || '');
    setPlanNotes(p.notes || '');
    setPlanLines(
      p.lines.map((l, idx) => ({
        localId: l.id || `epl-${idx}`,
        itemId: l.itemId,
        quantityPerTrainee: String(l.quantityPerTrainee),
        requiredVariantLabel: l.requiredVariantLabel || '',
        notes: l.notes || '',
      })),
    );
    setPlanModalOpen(true);
  };

  const handleSavePlan = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const parsedLines: {
      itemId: string;
      unitId: string;
      quantityPerTrainee: number;
      requiredVariantLabel?: string;
      notes?: string;
    }[] = [];

    for (const row of planLines) {
      const itm = itemMap.get(row.itemId);
      const qty = Number(row.quantityPerTrainee);
      if (!itm || Number.isNaN(qty) || qty <= 0) {
        pushToast({type: 'warning', title: 'تحقق من اختيار الصنف وإدخال حصة موجبة لكل متدرب.'});
        return;
      }
      parsedLines.push({
        itemId: itm.id,
        unitId: itm.baseUnitId,
        quantityPerTrainee: qty,
        requiredVariantLabel: row.requiredVariantLabel,
        notes: row.notes,
      });
    }

    setSavingPlan(true);
    try {
      await missionsService.saveBatchKitPlan(
        isDemoMode,
        {
          id: editingPlan?.id,
          batchId: planBatchId,
          warehouseId: planWarehouseId || undefined,
          notes: planNotes,
          lines: parsedLines,
        },
        user.id,
        user.fullName,
      );
      pushToast({type: 'success', title: 'تم حفظ خطة استحقاق الدفعة'});
      setPlanModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ الخطة',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingPlan(false);
    }
  };

  const openAvailabilityModal = async (plan: BatchKitPlan, overrideWh?: string) => {
    setAvailPlan(plan);
    const wh = overrideWh !== undefined ? overrideWh : plan.warehouseId || '';
    setAvailWarehouseId(wh);
    setLoadingAvail(true);
    try {
      const rows = await missionsService.getBatchPlanAvailability(isDemoMode, plan.id, wh || undefined);
      setAvailRows(rows);
    } catch (err) {
      setAvailRows([]);
      pushToast({
        type: 'error',
        title: 'تعذر فحص الرصيد المتاح للخطة',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoadingAvail(false);
    }
  };

  const catalogColumns: DataTableColumn<MissionKitItemConfig>[] = [
    {
      key: 'item',
      header: 'الصنف المخزني',
      sortable: true,
      sortValue: (r) => r.itemNameAr,
      render: (r) => (
        <div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{r.itemNameAr}</p>
          <p className="font-mono text-[11px] text-slate-500">
            {r.itemCode} · {r.baseUnitNameAr}
          </p>
        </div>
      ),
    },
    {
      key: 'kitType',
      header: 'تصنيف المهمة',
      render: (r) => <span className="text-xs">{r.kitTypeNameAr}</span>,
    },
    {
      key: 'custodyKind',
      header: 'طبيعة العهدة',
      render: (r) => (
        <StatusLabel
          tone={r.custodyKind === 'returnable' ? 'warning' : 'neutral'}
          label={r.custodyKind === 'returnable' ? 'مستردة' : 'مستهلكة'}
        />
      ),
    },
    {
      key: 'flags',
      header: 'الخواص',
      render: (r) => (
        <span className="text-xs text-slate-600 dark:text-slate-400">
          {r.requiresSize ? 'مقاسات' : 'بدون مقاس'} · {r.isExchangeable ? 'قابل للاستبدال' : 'لا يستبدل'}
        </span>
      ),
    },
    {
      key: 'isActive',
      header: 'الحالة',
      render: (r) => (
        <StatusLabel tone={r.isActive ? 'success' : 'neutral'} label={r.isActive ? 'نشط' : 'موقوف'} />
      ),
    },
    {
      key: 'actions',
      header: 'الإجراءات',
      render: (r) =>
        canManageCatalog ? (
          <button
            type="button"
            onClick={() => openEditKitItem(r)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>تعديل</span>
          </button>
        ) : null,
    },
  ];

  const planColumns: DataTableColumn<BatchKitPlan>[] = [
    {
      key: 'planNumber',
      header: 'رقم الخطة',
      sortable: true,
      sortValue: (r) => r.planNumber,
      render: (r) => <span className="font-mono text-xs font-semibold">{r.planNumber}</span>,
    },
    {
      key: 'batch',
      header: 'الدفعة والدورة',
      render: (r) => (
        <div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{r.batchNameAr}</p>
          <p className="text-[11px] text-slate-500">{r.courseNameAr}</p>
        </div>
      ),
    },
    {
      key: 'warehouse',
      header: 'مستودع القياس',
      render: (r) => <span className="text-xs">{r.warehouseNameAr || 'جميع المستودعات'}</span>,
    },
    {
      key: 'lines',
      header: 'عدد البنود',
      align: 'end',
      render: (r) => <span className="font-mono text-xs font-semibold tabular-nums">{r.lines.length}</span>,
    },
    {
      key: 'actions',
      header: 'الإجراءات',
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void openAvailabilityModal(r)}
            className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50/70 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>مقارنة المتاح والعجز</span>
          </button>
          {canManagePlans ? (
            <button
              type="button"
              onClick={() => openEditPlan(r)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>تعديل</span>
            </button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            دليل المهمات وخطط استحقاق الدفعات
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            تحديد خصائص العهدة لأصناف المستودعات (مستردة/مستهلكة) وإعداد خطط الدفعات للمقارنة بالرصيد الفعلي دون إنشاء سند صرف تلقائي.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canManageCatalog ? (
            <button
              type="button"
              onClick={openCreateKitItem}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              <span>ربط صنف مهمات</span>
            </button>
          ) : null}
          {canManagePlans ? (
            <button
              type="button"
              onClick={openCreatePlan}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <Plus className="h-4 w-4" />
              <span>خطة دفعة جديدة</span>
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      <FilterTabs<'catalog' | 'plans'>
        ariaLabel="أقسام دليل المهمات والخطط"
        variant="underline"
        value={tab}
        onChange={setTab}
        options={[
          {
            value: 'catalog',
            label: `دليل أصناف المهمات (${kitItems.length})`,
            icon: <Package className="h-4 w-4" />,
          },
          {
            value: 'plans',
            label: `خطط استحقاق الدفعات (${plans.length})`,
            icon: <ClipboardList className="h-4 w-4" />,
          },
        ]}
      />

      {tab === 'catalog' ? (
        <DataTable
          rows={kitItems}
          columns={catalogColumns}
          rowKey={(r) => r.id}
          isLoading={loading}
          searchPlaceholder="ابحث برمز الصنف أو اسمه أو تصنيف المهمة..."
          searchFilter={(r, q) =>
            r.itemCode.toLowerCase().includes(q) ||
            r.itemNameAr.toLowerCase().includes(q) ||
            r.kitTypeNameAr.toLowerCase().includes(q)
          }
          emptyTitle="لا توجد أصناف مهمات معرفة"
          emptyDescription="اربط الأصناف المخزنية الموجودة لتحديد طبيعتها (مستردة أو مستهلكة) وقابليتها للاستبدال."
        />
      ) : (
        <DataTable
          rows={plans}
          columns={planColumns}
          rowKey={(r) => r.id}
          isLoading={loading}
          searchPlaceholder="ابحث برقم الخطة أو الدفعة..."
          searchFilter={(r, q) =>
            r.planNumber.toLowerCase().includes(q) ||
            r.batchNameAr.toLowerCase().includes(q) ||
            r.courseNameAr.toLowerCase().includes(q)
          }
          emptyTitle="لا توجد خطط استحقاق للدفعات"
          emptyDescription="أنشئ خطة استحقاق للدفعة لتقدير الاحتياج ومقارنته برصيد المستودع قبل الصرف."
        />
      )}

      {/* Kit Item Config Modal */}
      <Modal
        isOpen={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        title={editingKitItem ? `إعدادات صنف المهمات: ${editingKitItem.itemNameAr}` : 'ربط صنف بدليل المهمات'}
      >
        <form onSubmit={handleSaveKitItem} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              الصنف المخزني (من دليل الأصناف الموحد)
            </label>
            <select
              value={cfgItemId}
              onChange={(e) => setCfgItemId(e.target.value)}
              disabled={Boolean(editingKitItem)}
              required
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-70 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {allItems.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.code} — {it.nameAr}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تصنيف المهمة
              </label>
              <select
                value={cfgKitTypeId}
                onChange={(e) => setCfgKitTypeId(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {kitTypes.map((kt) => (
                  <option key={kt.id} value={kt.id}>
                    {kt.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                طبيعة العهدة
              </label>
              <select
                value={cfgCustodyKind}
                onChange={(e) => setCfgCustodyKind(e.target.value as KitCustodyKind)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="returnable">مستردة (يلزم إرجاعها عند الإخلاء)</option>
                <option value="consumable">مستهلكة (معفاة من الإرجاع الإلزامي)</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الحالة الافتراضية عند التسليم
              </label>
              <select
                value={cfgDefaultCond}
                onChange={(e) => setCfgDefaultCond(e.target.value as KitConditionGrade)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="new">جديد</option>
                <option value="used_good">مستعمل بحالة جيدة</option>
                <option value="used_fair">مستعمل مقبول</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                ملاحظات (اختياري)
              </label>
              <input
                type="text"
                value={cfgNotes}
                onChange={(e) => setCfgNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2 text-xs">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={cfgExchangeable}
                onChange={(e) => setCfgExchangeable(e.target.checked)}
              />
              <span>قابل للاستبدال</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={cfgRequiresSize}
                onChange={(e) => setCfgRequiresSize(e.target.checked)}
              />
              <span>يتطلب تحديد المقاس</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={cfgRequiresVariant}
                onChange={(e) => setCfgRequiresVariant(e.target.checked)}
              />
              <span>يتطلب تحديد النوع / اللون</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={cfgIsActive}
                onChange={(e) => setCfgIsActive(e.target.checked)}
              />
              <span>نشط للاستخدام في التسليم</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setItemModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingItemCfg}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
            >
              {savingItemCfg ? 'جارٍ الحفظ...' : 'حفظ الإعدادات'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Batch Kit Plan Modal */}
      <Modal
        isOpen={planModalOpen}
        onClose={() => setPlanModalOpen(false)}
        maxWidthClass="max-w-4xl"
        title={editingPlan ? `تعديل خطة الدفعة ${editingPlan.planNumber}` : 'إعداد خطة استحقاق الدفعة'}
      >
        <form onSubmit={handleSavePlan} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الدفعة التدريبية
              </label>
              <select
                value={planBatchId}
                onChange={(e) => setPlanBatchId(e.target.value)}
                disabled={Boolean(editingPlan)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-70 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.nameAr} ({b.courseNameAr})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                المستودع المرجعي للفحص (اختياري)
              </label>
              <select
                value={planWarehouseId}
                onChange={(e) => setPlanWarehouseId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">جميع المستودعات النشطة</option>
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
              ملاحظات الخطة (اختياري)
            </label>
            <input
              type="text"
              value={planNotes}
              onChange={(e) => setPlanNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                مقررات التجهيز لكل متدرب
              </h3>
              <button
                type="button"
                onClick={() => setPlanLines((prev) => [...prev, makePlanLine(prev.length + 1)])}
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
                    <th className="px-2.5 py-2">#</th>
                    <th className="min-w-[200px] px-2.5 py-2">الصنف</th>
                    <th className="w-28 px-2.5 py-2">الكمية/متدرب</th>
                    <th className="min-w-[140px] px-2.5 py-2">ملاحظة المقاس/النوع</th>
                    <th className="w-10 px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {planLines.map((row, idx) => (
                    <tr key={row.localId}>
                      <td className="px-2.5 py-2 font-mono text-slate-400">{idx + 1}</td>
                      <td className="px-2 py-2">
                        <select
                          value={row.itemId}
                          onChange={(e) =>
                            setPlanLines((prev) =>
                              prev.map((r) => (r.localId === row.localId ? {...r, itemId: e.target.value} : r)),
                            )
                          }
                          required
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        >
                          <option value="">اختر صنفاً...</option>
                          {kitItems.map((ki) => (
                            <option key={ki.itemId} value={ki.itemId}>
                              {ki.itemCode} — {ki.itemNameAr}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          dir="ltr"
                          min="0.0001"
                          step="any"
                          value={row.quantityPerTrainee}
                          onChange={(e) =>
                            setPlanLines((prev) =>
                              prev.map((r) =>
                                r.localId === row.localId ? {...r, quantityPerTrainee: e.target.value} : r,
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
                          value={row.requiredVariantLabel}
                          onChange={(e) =>
                            setPlanLines((prev) =>
                              prev.map((r) =>
                                r.localId === row.localId
                                  ? {...r, requiredVariantLabel: e.target.value}
                                  : r,
                              ),
                            )
                          }
                          placeholder="مثال: مقاسات متنوعة"
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </td>
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          disabled={planLines.length <= 1}
                          onClick={() =>
                            setPlanLines((prev) => prev.filter((r) => r.localId !== row.localId))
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
              onClick={() => setPlanModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingPlan}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
            >
              {savingPlan ? 'جارٍ الحفظ...' : 'حفظ الخطة'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Availability vs Shortage Modal */}
      <Modal
        isOpen={Boolean(availPlan)}
        onClose={() => setAvailPlan(null)}
        maxWidthClass="max-w-4xl"
        title={availPlan ? `فحص المتاح والعجز للخطة ${availPlan.planNumber}` : ''}
        description={
          availPlan ? `${availPlan.batchNameAr} · ${availPlan.courseNameAr} (بدون إنشاء سند صرف تلقائي)` : ''
        }
      >
        {availPlan ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                مستودع الفحص:
              </label>
              <select
                value={availWarehouseId}
                onChange={(e) => void openAvailabilityModal(availPlan, e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">جميع المستودعات</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.nameAr}
                  </option>
                ))}
              </select>
            </div>

            {loadingAvail ? (
              <p className="py-8 text-center text-xs text-slate-500">جارٍ مقارنة الرصيد...</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-right text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      <th className="px-3 py-2.5">الصنف</th>
                      <th className="px-3 py-2.5">حصة المتدرب</th>
                      <th className="px-3 py-2.5">عدد المتدربين</th>
                      <th className="px-3 py-2.5">الاحتياج الكلي</th>
                      <th className="px-3 py-2.5">المتاح بالمخزون</th>
                      <th className="px-3 py-2.5">العجز</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {availRows.map((r) => (
                      <tr key={r.lineId}>
                        <td className="px-3 py-2.5">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{r.itemNameAr}</p>
                          <p className="font-mono text-[11px] text-slate-500">{r.itemCode}</p>
                        </td>
                        <td className="px-3 py-2.5 font-mono tabular-nums">{formatQty(r.quantityPerTrainee)}</td>
                        <td className="px-3 py-2.5 font-mono tabular-nums">{r.batchTraineesCount}</td>
                        <td className="px-3 py-2.5 font-mono font-semibold tabular-nums">
                          {formatQty(r.totalRequiredQuantity)} {r.unitNameAr}
                        </td>
                        <td className="px-3 py-2.5 font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatQty(r.availableWarehouseStock)} {r.unitNameAr}
                        </td>
                        <td className="px-3 py-2.5 font-mono font-bold tabular-nums">
                          {r.shortageQuantity > 0 ? (
                            <span className="text-red-700 dark:text-red-400">
                              {formatQty(r.shortageQuantity)} {r.unitNameAr}
                            </span>
                          ) : (
                            <StatusLabel tone="success" label="متوفر بالكامل" />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
