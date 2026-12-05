import {
  Calculator,
  Edit3,
  Eye,
  FilePlus2,
  Plus,
  Scale,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {FilterTabs} from '@/src/components/ui/FilterTabs';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {cateringService, type Phase24SharedReferences} from '@/src/services/cateringService';
import type {
  CateringDepartmentScope,
  CateringFoodGroup,
  CateringItemConfig,
  CateringMealPlan,
  CateringRequirementRow,
  CateringStorageType,
  ItemUnitConversion,
  MealPlanScope,
  MealType,
} from '@/src/types/erp';
import {
  DAY_OF_WEEK_LABELS,
  DEPARTMENT_SCOPE_LABELS,
  FOOD_GROUP_LABELS,
  MEAL_PLAN_SCOPE_LABELS,
  MEAL_TYPE_LABELS,
  STORAGE_TYPE_LABELS,
  formatQty,
  todayIso,
} from './cateringLabels';

interface DraftMealPlanLine {
  localId: string;
  dayOfWeek: string;
  mealType: MealType;
  itemId: string;
  unitId: string;
  quantityPerTrainee: string;
  notes: string;
}

function makeEmptyPlanLine(idx: number): DraftMealPlanLine {
  return {
    localId: `mpl-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    dayOfWeek: '1',
    mealType: 'lunch',
    itemId: '',
    unitId: '',
    quantityPerTrainee: '0.25',
    notes: '',
  };
}

export function CateringCatalogPlansPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [activeTab, setActiveTab] = useState<'items' | 'conversions' | 'plans'>('items');
  const [refs, setRefs] = useState<Phase24SharedReferences>({
    warehouses: [],
    items: [],
    units: [],
    courses: [],
    batches: [],
    warehouseStock: [],
  });
  const [configs, setConfigs] = useState<CateringItemConfig[]>([]);
  const [conversions, setConversions] = useState<ItemUnitConversion[]>([]);
  const [plans, setPlans] = useState<CateringMealPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const canManageCatalog = hasPermission('catering.catalog.manage');
  const canManagePlans = hasPermission('catering.meal_plans.manage');
  const canCreateRequest = hasPermission('catering.requests.create');

  // Item Config Modal
  const [cfgModalOpen, setCfgModalOpen] = useState(false);
  const [cfgId, setCfgId] = useState<string | undefined>(undefined);
  const [cfgItemId, setCfgItemId] = useState('');
  const [cfgScope, setCfgScope] = useState<CateringDepartmentScope>('catering');
  const [cfgFoodGroup, setCfgFoodGroup] = useState<CateringFoodGroup>('dry_goods');
  const [cfgStorageType, setCfgStorageType] = useState<CateringStorageType>('dry');
  const [cfgShelfLife, setCfgShelfLife] = useState('');
  const [cfgDefaultUnitId, setCfgDefaultUnitId] = useState('');
  const [cfgNotes, setCfgNotes] = useState('');
  const [cfgActive, setCfgActive] = useState(true);
  const [savingCfg, setSavingCfg] = useState(false);

  // Unit Conversion Modal
  const [convModalOpen, setConvModalOpen] = useState(false);
  const [convId, setConvId] = useState<string | undefined>(undefined);
  const [convItemId, setConvItemId] = useState('');
  const [convFromUnitId, setConvFromUnitId] = useState('');
  const [convFactor, setConvFactor] = useState('1');
  const [convNotes, setConvNotes] = useState('');
  const [convActive, setConvActive] = useState(true);
  const [savingConv, setSavingConv] = useState(false);

  // Meal Plan Modal
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | undefined>(undefined);
  const [planTitle, setPlanTitle] = useState('');
  const [planScope, setPlanScope] = useState<MealPlanScope>('daily');
  const [planCourseId, setPlanCourseId] = useState('');
  const [planBatchId, setPlanBatchId] = useState('');
  const [planWarehouseId, setPlanWarehouseId] = useState('');
  const [planEffectiveFrom, setPlanEffectiveFrom] = useState(todayIso());
  const [planEffectiveTo, setPlanEffectiveTo] = useState('');
  const [planStatus, setPlanStatus] = useState<'active' | 'archived'>('active');
  const [planNotes, setPlanNotes] = useState('');
  const [planLines, setPlanLines] = useState<DraftMealPlanLine[]>([makeEmptyPlanLine(1)]);
  const [savingPlan, setSavingPlan] = useState(false);
  const [detailPlan, setDetailPlan] = useState<CateringMealPlan | null>(null);

  // Needs Calculator State
  const [calcPlanId, setCalcPlanId] = useState('');
  const [calcFromDate, setCalcFromDate] = useState(todayIso());
  const [calcToDate, setCalcToDate] = useState(todayIso());
  const [calcBatchId, setCalcBatchId] = useState('');
  const [calcTraineesCount, setCalcTraineesCount] = useState('40');
  const [calcWarehouseId, setCalcWarehouseId] = useState('');
  const [calcRows, setCalcRows] = useState<CateringRequirementRow[]>([]);
  const [calculating, setCalculating] = useState(false);
  const [creatingReqFromCalc, setCreatingReqFromCalc] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [shared, cfgList, convList, planList] = await Promise.all([
        cateringService.fetchSharedReferences(isDemoMode),
        cateringService.fetchItemConfigs(isDemoMode),
        cateringService.fetchUnitConversions(isDemoMode),
        cateringService.fetchMealPlans(isDemoMode),
      ]);
      setRefs(shared);
      setConfigs(cfgList);
      setConversions(convList);
      setPlans(planList);
      setCalcPlanId((prev) => prev || planList.find((p) => p.status === 'active')?.id || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الأصناف والمقررات.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeItems = useMemo(() => refs.items.filter((i) => i.isActive), [refs.items]);
  const activeUnits = useMemo(() => refs.units.filter((u) => u.isActive), [refs.units]);
  const cateringWarehouses = useMemo(
    () =>
      refs.warehouses.filter(
        (w) => w.isActive && (w.warehouseType === 'catering' || w.warehouseType === 'general'),
      ),
    [refs.warehouses],
  );

  // Allowed units for a given item (its base unit + active conversions)
  const getUnitsForItem = useCallback(
    (itemId: string) => {
      const item = refs.items.find((i) => i.id === itemId);
      if (!item) return activeUnits;
      const convUnitIds = new Set(
        conversions.filter((c) => c.itemId === itemId && c.isActive).map((c) => c.fromUnitId),
      );
      convUnitIds.add(item.baseUnitId);
      return activeUnits.filter((u) => convUnitIds.has(u.id));
    },
    [activeUnits, conversions, refs.items],
  );

  // Item Config Handlers
  const openNewCfg = () => {
    setCfgId(undefined);
    setCfgItemId('');
    setCfgScope('catering');
    setCfgFoodGroup('dry_goods');
    setCfgStorageType('dry');
    setCfgShelfLife('');
    setCfgDefaultUnitId('');
    setCfgNotes('');
    setCfgActive(true);
    setCfgModalOpen(true);
  };

  const openEditCfg = (c: CateringItemConfig) => {
    setCfgId(c.id);
    setCfgItemId(c.itemId);
    setCfgScope(c.departmentScope);
    setCfgFoodGroup(c.foodGroup);
    setCfgStorageType(c.storageType);
    setCfgShelfLife(c.shelfLifeDays !== null ? String(c.shelfLifeDays) : '');
    setCfgDefaultUnitId(c.defaultRationUnitId ?? '');
    setCfgNotes(c.notes ?? '');
    setCfgActive(c.isActive);
    setCfgModalOpen(true);
  };

  const handleSaveCfg = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !cfgItemId) return;
    setSavingCfg(true);
    try {
      await cateringService.saveItemConfig(
        isDemoMode,
        {
          id: cfgId,
          itemId: cfgItemId,
          departmentScope: cfgScope,
          foodGroup: cfgFoodGroup,
          storageType: cfgStorageType,
          shelfLifeDays: cfgShelfLife.trim() ? Number(cfgShelfLife) : null,
          defaultRationUnitId: cfgDefaultUnitId || null,
          notes: cfgNotes,
          isActive: cfgActive,
        },
        user.id,
      );
      pushToast({type: 'success', title: 'تم حفظ إعدادات الصنف الغذائي بنجاح.'});
      setCfgModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: err instanceof Error ? err.message : 'تعذر حفظ إعدادات الصنف.',
      });
    } finally {
      setSavingCfg(false);
    }
  };

  // Conversion Handlers
  const openNewConv = () => {
    setConvId(undefined);
    setConvItemId('');
    setConvFromUnitId('');
    setConvFactor('1');
    setConvNotes('');
    setConvActive(true);
    setConvModalOpen(true);
  };

  const openEditConv = (c: ItemUnitConversion) => {
    setConvId(c.id);
    setConvItemId(c.itemId);
    setConvFromUnitId(c.fromUnitId);
    setConvFactor(String(c.toBaseFactor));
    setConvNotes(c.notes ?? '');
    setConvActive(c.isActive);
    setConvModalOpen(true);
  };

  const handleSaveConv = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !convItemId || !convFromUnitId) return;
    const factorNum = Number(convFactor);
    if (!Number.isFinite(factorNum) || factorNum <= 0) {
      pushToast({type: 'error', title: 'يجب إدخال معامل تحويل أكبر من الصفر.'});
      return;
    }
    setSavingConv(true);
    try {
      await cateringService.saveUnitConversion(
        isDemoMode,
        {
          id: convId,
          itemId: convItemId,
          fromUnitId: convFromUnitId,
          toBaseFactor: factorNum,
          notes: convNotes,
          isActive: convActive,
        },
        user.id,
      );
      pushToast({type: 'success', title: 'تم حفظ معامل تحويل الوحدة بنجاح.'});
      setConvModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: err instanceof Error ? err.message : 'تعذر حفظ معامل التحويل.',
      });
    } finally {
      setSavingConv(false);
    }
  };

  const handleDeleteConv = async (conversionId: string) => {
    try {
      await cateringService.deleteUnitConversion(isDemoMode, conversionId);
      pushToast({type: 'success', title: 'تم حذف معامل التحويل.'});
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: err instanceof Error ? err.message : 'تعذر حذف معامل التحويل.',
      });
    }
  };

  // Meal Plan Handlers
  const openNewPlan = () => {
    setEditingPlanId(undefined);
    setPlanTitle('');
    setPlanScope('daily');
    setPlanCourseId('');
    setPlanBatchId('');
    setPlanWarehouseId(cateringWarehouses[0]?.id ?? '');
    setPlanEffectiveFrom(todayIso());
    setPlanEffectiveTo('');
    setPlanStatus('active');
    setPlanNotes('');
    setPlanLines([makeEmptyPlanLine(1)]);
    setPlanModalOpen(true);
  };

  const openEditPlan = (p: CateringMealPlan) => {
    setEditingPlanId(p.id);
    setPlanTitle(p.title);
    setPlanScope(p.planScope);
    setPlanCourseId(p.courseId ?? '');
    setPlanBatchId(p.batchId ?? '');
    setPlanWarehouseId(p.warehouseId ?? '');
    setPlanEffectiveFrom(p.effectiveFrom);
    setPlanEffectiveTo(p.effectiveTo ?? '');
    setPlanStatus(p.status);
    setPlanNotes(p.notes ?? '');
    setPlanLines(
      p.lines.map((l, idx) => ({
        localId: `mpl-ed-${idx}-${l.id}`,
        dayOfWeek: l.dayOfWeek !== null ? String(l.dayOfWeek) : '1',
        mealType: l.mealType,
        itemId: l.itemId,
        unitId: l.unitId,
        quantityPerTrainee: String(l.quantityPerTrainee),
        notes: l.notes ?? '',
      })),
    );
    setPlanModalOpen(true);
  };

  const handleSavePlan = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!planTitle.trim()) {
      pushToast({type: 'error', title: 'يجب إدخال عنوان المقرر الغذائي.'});
      return;
    }
    if (planLines.some((l) => !l.itemId || !l.unitId || Number(l.quantityPerTrainee) <= 0)) {
      pushToast({
        type: 'error',
        title: 'تأكد من اختيار الصنف والوحدة وحصة المتدرب (> 0) في جميع السطور.',
      });
      return;
    }
    setSavingPlan(true);
    try {
      await cateringService.saveMealPlan(
        isDemoMode,
        {
          planId: editingPlanId,
          title: planTitle,
          planScope,
          courseId: planCourseId || null,
          batchId: planBatchId || null,
          warehouseId: planWarehouseId || null,
          effectiveFrom: planEffectiveFrom,
          effectiveTo: planEffectiveTo || null,
          status: planStatus,
          notes: planNotes,
          lines: planLines.map((l) => ({
            dayOfWeek: planScope === 'daily' ? null : Number(l.dayOfWeek),
            mealType: l.mealType,
            itemId: l.itemId,
            unitId: l.unitId,
            quantityPerTrainee: Number(l.quantityPerTrainee),
            notes: l.notes,
          })),
        },
        user.id,
        user.fullName,
      );
      pushToast({type: 'success', title: 'تم حفظ المقرر الغذائي بنجاح.'});
      setPlanModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: err instanceof Error ? err.message : 'تعذر حفظ المقرر الغذائي.',
      });
    } finally {
      setSavingPlan(false);
    }
  };

  // Calculator Handler
  const handleCalculateNeeds = async (e: FormEvent) => {
    e.preventDefault();
    if (!calcPlanId) {
      pushToast({type: 'error', title: 'يرجى اختيار المقرر الغذائي أولاً.'});
      return;
    }
    if (calcToDate < calcFromDate) {
      pushToast({type: 'error', title: 'تاريخ النهاية يجب أن يكون بعد أو مساوياً لتاريخ البداية.'});
      return;
    }
    setCalculating(true);
    try {
      const rows = await cateringService.calculateRequirements(isDemoMode, {
        planId: calcPlanId,
        fromDate: calcFromDate,
        toDate: calcToDate,
        batchId: calcBatchId || null,
        traineesCount: calcTraineesCount ? Number(calcTraineesCount) : null,
        warehouseId: calcWarehouseId || null,
      });
      setCalcRows(rows);
      if (rows.length === 0) {
        pushToast({type: 'info', title: 'لا توجد بنود احتياج لهذا المقرر ضمن الفترة المحددة.'});
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: err instanceof Error ? err.message : 'تعذر احتساب الاحتياجات.',
      });
    } finally {
      setCalculating(false);
    }
  };

  const handleCreateRequestFromCalc = async () => {
    if (!user || calcRows.length === 0) return;
    const plan = plans.find((p) => p.id === calcPlanId);
    const whId = calcWarehouseId || plan?.warehouseId || cateringWarehouses[0]?.id;
    if (!whId) {
      pushToast({type: 'error', title: 'يرجى اختيار المستودع المصدر قبل إنشاء طلب التموين.'});
      return;
    }
    setCreatingReqFromCalc(true);
    try {
      const batch = calcBatchId ? refs.batches.find((b) => b.id === calcBatchId) : null;
      await cateringService.saveSupplyRequest(
        isDemoMode,
        {
          requestDate: todayIso(),
          periodFrom: calcFromDate,
          periodTo: calcToDate,
          warehouseId: whId,
          mealPlanId: calcPlanId || null,
          courseId: batch?.courseId ?? plan?.courseId ?? null,
          batchId: calcBatchId || plan?.batchId || null,
          traineesCount: calcRows[0].traineesCount,
          beneficiaryName: 'المطبخ المركزي بالمعسكر',
          notes: `طلب احتياج تلقائي بناءً على المقرر (${plan?.title ?? ''})`,
          lines: calcRows.map((r) => ({
            itemId: r.itemId,
            unitId: r.baseUnitId,
            requestedQuantity: r.requiredBaseQuantity,
            plannedBaseQuantity: r.requiredBaseQuantity,
          })),
        },
        user.id,
        user.fullName,
      );
      pushToast({
        type: 'success',
        title: 'تم إنشاء مسودة طلب تموين غذائي من نتائج الحاسبة. يمكنك مراجعته من صفحة طلبات التموين.',
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: err instanceof Error ? err.message : 'تعذر إنشاء طلب التموين.',
      });
    } finally {
      setCreatingReqFromCalc(false);
    }
  };

  const configColumns = useMemo<DataTableColumn<CateringItemConfig>[]>(
    () => [
      {
        key: 'item',
        header: 'الصنف',
        sortable: true,
        sortValue: (r) => r.itemNameAr,
        render: (r) => (
          <div>
            <div className="font-medium text-slate-900 dark:text-slate-100">{r.itemNameAr}</div>
            <div className="font-mono text-xs text-slate-500 dark:text-slate-400">{r.itemCode}</div>
          </div>
        ),
      },
      {
        key: 'scope',
        header: 'القسم',
        render: (r) => <span className="text-xs">{DEPARTMENT_SCOPE_LABELS[r.departmentScope]}</span>,
      },
      {
        key: 'group',
        header: 'المجموعة الغذائية',
        render: (r) => <span className="text-xs">{FOOD_GROUP_LABELS[r.foodGroup]}</span>,
      },
      {
        key: 'storage',
        header: 'الحفظ والصلاحية',
        render: (r) => (
          <div className="text-xs">
            <div>{STORAGE_TYPE_LABELS[r.storageType]}</div>
            <div className="text-slate-500 dark:text-slate-400">
              {r.shelfLifeDays ? `${r.shelfLifeDays} يوم` : 'غير محدد'}
            </div>
          </div>
        ),
      },
      {
        key: 'units',
        header: 'الوحدة الأساسية / الافتراضية',
        render: (r) => (
          <div className="text-xs">
            <div>الأساسية: {r.baseUnitNameAr}</div>
            {r.defaultRationUnitNameAr ? (
              <div className="text-slate-500 dark:text-slate-400">
                المقرر: {r.defaultRationUnitNameAr}
              </div>
            ) : null}
          </div>
        ),
      },
      {
        key: 'status',
        header: 'الحالة',
        render: (r) => (
          <StatusLabel tone={r.isActive ? 'success' : 'neutral'} label={r.isActive ? 'مفعل' : 'موقوف'} />
        ),
      },
      {
        key: 'actions',
        header: 'إجراء',
        align: 'end',
        render: (r) =>
          canManageCatalog ? (
            <button
              type="button"
              onClick={() => openEditCfg(r)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>تعديل</span>
            </button>
          ) : null,
      },
    ],
    [canManageCatalog],
  );

  const conversionColumns = useMemo<DataTableColumn<ItemUnitConversion>[]>(
    () => [
      {
        key: 'item',
        header: 'الصنف',
        sortable: true,
        sortValue: (r) => r.itemNameAr,
        render: (r) => (
          <div>
            <div className="font-medium text-slate-900 dark:text-slate-100">{r.itemNameAr}</div>
            <div className="font-mono text-xs text-slate-500 dark:text-slate-400">{r.itemCode}</div>
          </div>
        ),
      },
      {
        key: 'formula',
        header: 'معادلة التحويل إلى الوحدة الأساسية',
        render: (r) => (
          <span className="tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100">
            1 {r.fromUnitNameAr} = {formatQty(r.toBaseFactor)} {r.baseUnitNameAr}
          </span>
        ),
      },
      {
        key: 'notes',
        header: 'ملاحظات',
        render: (r) => <span className="text-xs text-slate-500 dark:text-slate-400">{r.notes || '—'}</span>,
      },
      {
        key: 'status',
        header: 'الحالة',
        render: (r) => (
          <StatusLabel tone={r.isActive ? 'success' : 'neutral'} label={r.isActive ? 'مفعل' : 'موقوف'} />
        ),
      },
      {
        key: 'actions',
        header: 'إجراء',
        align: 'end',
        render: (r) =>
          canManageCatalog ? (
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => openEditConv(r)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>تعديل</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteConv(r.id)}
                className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2 py-1 text-xs text-red-700 hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/30"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null,
      },
    ],
    [canManageCatalog],
  );

  const planColumns = useMemo<DataTableColumn<CateringMealPlan>[]>(
    () => [
      {
        key: 'planNumber',
        header: 'رقم المقرر',
        sortable: true,
        sortValue: (r) => r.planNumber,
        render: (r) => (
          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
            {r.planNumber}
          </span>
        ),
      },
      {
        key: 'title',
        header: 'اسم المقرر الغذائي',
        sortable: true,
        sortValue: (r) => r.title,
        render: (r) => (
          <div>
            <div className="font-medium text-slate-900 dark:text-slate-100">{r.title}</div>
            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {MEAL_PLAN_SCOPE_LABELS[r.planScope]} • {r.lines.length} بنود
              {r.batchNameAr ? ` • ${r.batchNameAr}` : ''}
            </div>
          </div>
        ),
      },
      {
        key: 'dates',
        header: 'فترة السريان',
        render: (r) => (
          <span className="tabular-nums text-xs text-slate-600 dark:text-slate-400">
            من {r.effectiveFrom} {r.effectiveTo ? `إلى ${r.effectiveTo}` : '(مفتوح)'}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'الحالة',
        render: (r) => (
          <StatusLabel
            tone={r.status === 'active' ? 'success' : 'neutral'}
            label={r.status === 'active' ? 'نشط' : 'مؤرشف'}
          />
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
              onClick={() => setDetailPlan(r)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>تفاصيل</span>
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
    ],
    [canManagePlans],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            الأصناف الغذائية وتحويل الوحدات والمقررات
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            تصنيف المواد الغذائية وطرق حفظها، ضبط معاملات تحويل الوحدات، وبناء المقررات وحساب احتياجات المتدربين.
          </p>
        </div>

        <FilterTabs<'items' | 'conversions' | 'plans'>
          ariaLabel="أقسام دليل التموين والمقررات"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            {
              value: 'items',
              label: `الأصناف الغذائية (${configs.length})`,
              icon: <UtensilsCrossed className="h-3.5 w-3.5" />,
            },
            {
              value: 'conversions',
              label: `تحويل الوحدات (${conversions.length})`,
              icon: <Scale className="h-3.5 w-3.5" />,
            },
            {
              value: 'plans',
              label: `المقررات وحاسبة الاحتياجات (${plans.length})`,
              icon: <Calculator className="h-3.5 w-3.5" />,
            },
          ]}
        />
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      ) : null}

      {activeTab === 'items' ? (
        <DataTable
          rows={configs}
          columns={configColumns}
          rowKey={(r) => r.id}
          isLoading={loading}
          searchPlaceholder="ابحث بالكود أو اسم الصنف..."
          searchFilter={(r, q) =>
            r.itemCode.toLowerCase().includes(q) || r.itemNameAr.toLowerCase().includes(q)
          }
          toolbarExtra={
            canManageCatalog ? (
              <button
                type="button"
                onClick={openNewCfg}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>تصنيف صنف غذائي</span>
              </button>
            ) : null
          }
        />
      ) : null}

      {activeTab === 'conversions' ? (
        <DataTable
          rows={conversions}
          columns={conversionColumns}
          rowKey={(r) => r.id}
          isLoading={loading}
          searchPlaceholder="ابحث بالصنف أو الوحدة..."
          searchFilter={(r, q) =>
            r.itemNameAr.toLowerCase().includes(q) ||
            r.fromUnitNameAr.toLowerCase().includes(q) ||
            r.baseUnitNameAr.toLowerCase().includes(q)
          }
          toolbarExtra={
            canManageCatalog ? (
              <button
                type="button"
                onClick={openNewConv}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة معامل تحويل</span>
              </button>
            ) : null
          }
        />
      ) : null}

      {activeTab === 'plans' ? (
        <div className="space-y-6">
          <DataTable
            rows={plans}
            columns={planColumns}
            rowKey={(r) => r.id}
            isLoading={loading}
            searchPlaceholder="ابحث برقم المقرر أو عنوانه..."
            searchFilter={(r, q) =>
              r.planNumber.toLowerCase().includes(q) || r.title.toLowerCase().includes(q)
            }
            toolbarExtra={
              canManagePlans ? (
                <button
                  type="button"
                  onClick={openNewPlan}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>مقرر غذائي جديد</span>
                </button>
              ) : null
            }
          />

          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  حاسبة احتياجات المتدربين (للقراءة والتخطيط)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  احسب الكميات المطلوبة وفق المقرر الغذائي وعدد المتدربين والفترة التدريبية وقارنها بالرصيد المتاح.
                </p>
              </div>
              {calcRows.length > 0 && canCreateRequest ? (
                <button
                  type="button"
                  disabled={creatingReqFromCalc}
                  onClick={() => void handleCreateRequestFromCalc()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  <span>
                    {creatingReqFromCalc ? 'جارٍ الإنشاء...' : 'إنشاء مسودة طلب تموين من الاحتياج'}
                  </span>
                </button>
              ) : null}
            </div>

            <form
              onSubmit={handleCalculateNeeds}
              className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6"
            >
              <div className="lg:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  المقرر الغذائي
                </label>
                <select
                  value={calcPlanId}
                  onChange={(e) => setCalcPlanId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  required
                >
                  <option value="">اختر المقرر...</option>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.planNumber} — {p.title} ({MEAL_PLAN_SCOPE_LABELS[p.planScope]})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  من تاريخ
                </label>
                <input
                  type="date"
                  value={calcFromDate}
                  onChange={(e) => setCalcFromDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  required
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  إلى تاريخ
                </label>
                <input
                  type="date"
                  value={calcToDate}
                  onChange={(e) => setCalcToDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  required
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  الدفعة (اختياري)
                </label>
                <select
                  value={calcBatchId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setCalcBatchId(id);
                    const b = refs.batches.find((x) => x.id === id);
                    if (b) {
                      const cnt = Math.max(b.enrolledTraineesCount, b.targetTraineesCount, 1);
                      setCalcTraineesCount(String(cnt));
                    }
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="">حسب العدد اليدوي</option>
                  {refs.batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.nameAr} ({Math.max(b.enrolledTraineesCount, b.targetTraineesCount)} متدرب)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  عدد المتدربين
                </label>
                <input
                  type="number"
                  min={1}
                  value={calcTraineesCount}
                  onChange={(e) => setCalcTraineesCount(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  required
                />
              </div>

              <div className="lg:col-span-3">
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  المستودع المرجعي لمقارنة الرصيد (اختياري)
                </label>
                <select
                  value={calcWarehouseId}
                  onChange={(e) => setCalcWarehouseId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="">كافة مستودعات التموين</option>
                  {cateringWarehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.nameAr} ({w.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={calculating}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-teal-700 bg-teal-50 px-4 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50 dark:border-teal-600 dark:bg-teal-950/40 dark:text-teal-300"
                >
                  <Calculator className="h-3.5 w-3.5" />
                  <span>{calculating ? 'جارٍ الحساب...' : 'حساب الاحتياج'}</span>
                </button>
              </div>
            </form>

            {calcRows.length > 0 ? (
              <div className="mt-5 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-right text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      <th className="px-3 py-2.5">الصنف</th>
                      <th className="px-3 py-2.5">الأيام × المتدربين</th>
                      <th className="px-3 py-2.5">الاحتياج المطلوب</th>
                      <th className="px-3 py-2.5">المتاح بالمستودع</th>
                      <th className="px-3 py-2.5">العجز المتوقع</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {calcRows.map((row) => (
                      <tr key={row.itemId}>
                        <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                          {row.itemNameAr}{' '}
                          <span className="font-mono text-slate-400">({row.itemCode})</span>
                        </td>
                        <td className="px-3 py-2.5 tabular-nums">
                          {row.daysCount} يوم × {row.traineesCount} متدرب
                        </td>
                        <td className="px-3 py-2.5 tabular-nums font-semibold">
                          {formatQty(row.requiredBaseQuantity)} {row.baseUnitNameAr}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums">
                          {formatQty(row.availableWarehouseStock)} {row.baseUnitNameAr}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums">
                          {row.shortageBaseQuantity > 0 ? (
                            <span className="font-semibold text-red-600 dark:text-red-400">
                              عجز {formatQty(row.shortageBaseQuantity)} {row.baseUnitNameAr}
                            </span>
                          ) : (
                            <span className="font-medium text-emerald-700 dark:text-emerald-400">
                              مغطى بالكامل
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Modal: Item Config */}
      <Modal
        isOpen={cfgModalOpen}
        onClose={() => setCfgModalOpen(false)}
        title={cfgId ? 'تعديل تصنيف صنف غذائي' : 'ربط وتصنيف صنف غذائي'}
      >
        <form onSubmit={handleSaveCfg} className="space-y-4 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الصنف</label>
            <select
              value={cfgItemId}
              onChange={(e) => setCfgItemId(e.target.value)}
              disabled={Boolean(cfgId)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              required
            >
              <option value="">اختر الصنف من الدليل...</option>
              {activeItems.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.code} — {i.nameAr} (الأساسية: {i.baseUnitNameAr})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">القسم</label>
              <select
                value={cfgScope}
                onChange={(e) => setCfgScope(e.target.value as CateringDepartmentScope)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="catering">التموين الغذائي</option>
                <option value="vegetables">الخضار والفواكه</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                المجموعة الغذائية
              </label>
              <select
                value={cfgFoodGroup}
                onChange={(e) => setCfgFoodGroup(e.target.value as CateringFoodGroup)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {Object.entries(FOOD_GROUP_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                طبيعة التخزين
              </label>
              <select
                value={cfgStorageType}
                onChange={(e) => setCfgStorageType(e.target.value as CateringStorageType)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {Object.entries(STORAGE_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                الصلاحية (بالأيام)
              </label>
              <input
                type="number"
                min={1}
                value={cfgShelfLife}
                onChange={(e) => setCfgShelfLife(e.target.value)}
                placeholder="اختياري"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                وحدة المقرر الافتراضية
              </label>
              <select
                value={cfgDefaultUnitId}
                onChange={(e) => setCfgDefaultUnitId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">الوحدة الأساسية</option>
                {activeUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nameAr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">ملاحظات</label>
            <textarea
              rows={2}
              value={cfgNotes}
              onChange={(e) => setCfgNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={cfgActive}
              onChange={(e) => setCfgActive(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>صنف غذائي مفعل</span>
          </label>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setCfgModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingCfg}
              className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {savingCfg ? 'جارٍ الحفظ...' : 'حفظ التصنيف'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Unit Conversion */}
      <Modal
        isOpen={convModalOpen}
        onClose={() => setConvModalOpen(false)}
        title={convId ? 'تعديل معامل تحويل وحدة' : 'إضافة معامل تحويل وحدة لصنف'}
      >
        <form onSubmit={handleSaveConv} className="space-y-4 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الصنف</label>
            <select
              value={convItemId}
              onChange={(e) => setConvItemId(e.target.value)}
              disabled={Boolean(convId)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              required
            >
              <option value="">اختر الصنف...</option>
              {activeItems.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.code} — {i.nameAr} (الأساسية: {i.baseUnitNameAr})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                الوحدة الفرعية (المُحوَّل منها)
              </label>
              <select
                value={convFromUnitId}
                onChange={(e) => setConvFromUnitId(e.target.value)}
                disabled={Boolean(convId)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              >
                <option value="">اختر الوحدة...</option>
                {activeUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nameAr} ({u.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                معامل التحويل إلى الوحدة الأساسية
              </label>
              <input
                type="number"
                step="0.0001"
                min="0.0001"
                value={convFactor}
                onChange={(e) => setConvFactor(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">ملاحظات</label>
            <input
              type="text"
              value={convNotes}
              onChange={(e) => setConvNotes(e.target.value)}
              placeholder="مثال: الجرام = 0.001 كجم، أو كيس أرز = 40 كجم"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={convActive}
              onChange={(e) => setConvActive(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>معامل مفعل</span>
          </label>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setConvModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingConv}
              className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {savingConv ? 'جارٍ الحفظ...' : 'حفظ المعامل'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Meal Plan Create / Edit */}
      <Modal
        isOpen={planModalOpen}
        onClose={() => setPlanModalOpen(false)}
        title={editingPlanId ? 'تعديل مقرر غذائي' : 'إنشاء مقرر غذائي جديد'}
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSavePlan} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                اسم المقرر الغذائي
              </label>
              <input
                type="text"
                value={planTitle}
                onChange={(e) => setPlanTitle(e.target.value)}
                placeholder="مثال: المقرر اليومي القياسي للمتدربين"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">النطاق</label>
              <select
                value={planScope}
                onChange={(e) => setPlanScope(e.target.value as MealPlanScope)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="daily">مقرر يومي</option>
                <option value="weekly">مقرر أسبوعي</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الدورة (اختياري)</label>
              <select
                value={planCourseId}
                onChange={(e) => setPlanCourseId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">مقرر عام</option>
                {refs.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الدفعة (اختياري)</label>
              <select
                value={planBatchId}
                onChange={(e) => setPlanBatchId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">كل الدفعات</option>
                {refs.batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">المستودع الافتراضي</label>
              <select
                value={planWarehouseId}
                onChange={(e) => setPlanWarehouseId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">غير محدد</option>
                {cateringWarehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الحالة</label>
              <select
                value={planStatus}
                onChange={(e) => setPlanStatus(e.target.value as 'active' | 'archived')}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="active">نشط</option>
                <option value="archived">مؤرشف</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">سارٍ من تاريخ</label>
              <input
                type="date"
                value={planEffectiveFrom}
                onChange={(e) => setPlanEffectiveFrom(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">حتى تاريخ (اختياري)</label>
              <input
                type="date"
                value={planEffectiveTo}
                onChange={(e) => setPlanEffectiveTo(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">ملاحظات</label>
              <input
                type="text"
                value={planNotes}
                onChange={(e) => setPlanNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                بنود المقرر (حصة المتدرب الواحد)
              </span>
              <button
                type="button"
                onClick={() => setPlanLines((prev) => [...prev, makeEmptyPlanLine(prev.length + 1)])}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة بند</span>
              </button>
            </div>

            {planLines.map((ln, idx) => {
              const allowedUnits = getUnitsForItem(ln.itemId);
              return (
                <div
                  key={ln.localId}
                  className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  {planScope === 'weekly' ? (
                    <div className="sm:col-span-2">
                      <select
                        value={ln.dayOfWeek}
                        onChange={(e) =>
                          setPlanLines((prev) =>
                            prev.map((x) => (x.localId === ln.localId ? {...x, dayOfWeek: e.target.value} : x)),
                          )
                        }
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        {Object.entries(DAY_OF_WEEK_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}

                  <div className={planScope === 'weekly' ? 'sm:col-span-2' : 'sm:col-span-3'}>
                    <select
                      value={ln.mealType}
                      onChange={(e) =>
                        setPlanLines((prev) =>
                          prev.map((x) =>
                            x.localId === ln.localId ? {...x, mealType: e.target.value as MealType} : x,
                          ),
                        )
                      }
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {Object.entries(MEAL_TYPE_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className={planScope === 'weekly' ? 'sm:col-span-3' : 'sm:col-span-4'}>
                    <select
                      value={ln.itemId}
                      onChange={(e) => {
                        const newItemId = e.target.value;
                        const item = refs.items.find((i) => i.id === newItemId);
                        setPlanLines((prev) =>
                          prev.map((x) =>
                            x.localId === ln.localId
                              ? {...x, itemId: newItemId, unitId: item?.baseUnitId ?? ''}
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
                    <select
                      value={ln.unitId}
                      onChange={(e) =>
                        setPlanLines((prev) =>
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
                    <input
                      type="number"
                      step="0.0001"
                      min="0.0001"
                      value={ln.quantityPerTrainee}
                      onChange={(e) =>
                        setPlanLines((prev) =>
                          prev.map((x) =>
                            x.localId === ln.localId ? {...x, quantityPerTrainee: e.target.value} : x,
                          ),
                        )
                      }
                      placeholder={`الحصة #${idx + 1}`}
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      required
                    />
                  </div>

                  <div className="flex items-center justify-end sm:col-span-1">
                    {planLines.length > 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setPlanLines((prev) => prev.filter((x) => x.localId !== ln.localId))
                        }
                        className="rounded-md p-1.5 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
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
              onClick={() => setPlanModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingPlan}
              className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {savingPlan ? 'جارٍ الحفظ...' : 'حفظ المقرر'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Meal Plan Details */}
      <Modal
        isOpen={Boolean(detailPlan)}
        onClose={() => setDetailPlan(null)}
        title={detailPlan ? `${detailPlan.planNumber} — ${detailPlan.title}` : ''}
        maxWidthClass="max-w-3xl"
      >
        {detailPlan ? (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-4 dark:bg-slate-950">
              <div>
                <span className="text-slate-500">النطاق:</span>{' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {MEAL_PLAN_SCOPE_LABELS[detailPlan.planScope]}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">المستودع:</span>{' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {detailPlan.warehouseNameAr || 'غير محدد'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">من:</span>{' '}
                <strong className="tabular-nums text-slate-900 dark:text-slate-100">
                  {detailPlan.effectiveFrom}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">المنشئ:</span>{' '}
                <strong className="text-slate-900 dark:text-slate-100">{detailPlan.createdByName}</strong>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2">اليوم</th>
                    <th className="px-3 py-2">الوجبة</th>
                    <th className="px-3 py-2">الصنف</th>
                    <th className="px-3 py-2">حصة المتدرب</th>
                    <th className="px-3 py-2">المكافئ بالأساسية</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailPlan.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2">
                        {l.dayOfWeek !== null ? DAY_OF_WEEK_LABELS[l.dayOfWeek] : 'يومياً'}
                      </td>
                      <td className="px-3 py-2">{MEAL_TYPE_LABELS[l.mealType]}</td>
                      <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                        {l.itemNameAr}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatQty(l.quantityPerTrainee)} {l.unitNameAr}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-slate-600 dark:text-slate-400">
                        {formatQty(l.baseQuantityPerTrainee)} {l.baseUnitNameAr}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
