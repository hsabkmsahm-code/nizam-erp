import {getSupabaseClient, getSupabaseInitState} from '@/src/lib/supabaseClient';
import {
  DEMO_CATERING_CONSUMPTION_LOGS,
  DEMO_CATERING_ITEM_CONFIGS,
  DEMO_CATERING_MEAL_PLANS,
  DEMO_CATERING_POSTED_ISSUE,
  DEMO_CATERING_SUPPLY_REQUESTS,
  DEMO_EXTRA_CATERING_ITEMS,
  DEMO_EXTRA_CATERING_STOCK,
  DEMO_EXTRA_CATERING_UNITS,
  DEMO_ITEM_UNIT_CONVERSIONS,
  DEMO_PRODUCE_DAILY_INTAKES,
  DEMO_PRODUCE_KITCHEN_DISTRIBUTIONS,
  DEMO_PRODUCE_POSTED_ISSUE,
  DEMO_PRODUCE_SPOILAGE_REPORTS,
} from '@/src/services/cateringDemoData';
import {
  DEMO_ITEMS,
  DEMO_MEASURE_UNITS,
  DEMO_STOCK_ISSUES,
  DEMO_WAREHOUSES,
  DEMO_WAREHOUSE_STOCK,
} from '@/src/services/inventoryDemoData';
import {DEMO_TRAINING_BATCHES, DEMO_TRAINING_COURSES} from '@/src/services/missionsDemoData';
import type {
  CateringConsumptionLog,
  CateringDepartmentScope,
  CateringFoodGroup,
  CateringItemConfig,
  CateringMealPlan,
  CateringRequirementRow,
  CateringRequestStatus,
  CateringStorageType,
  CateringSupplyRequest,
  InventoryItem,
  ItemUnitConversion,
  MealPlanScope,
  MealType,
  MeasureUnit,
  Phase24DocStatus,
  ProduceDailyIntake,
  ProduceKitchenDistribution,
  ProduceQualityGrade,
  ProduceSpoilageCause,
  ProduceSpoilageReport,
  ProduceSpoilageScope,
  RoleCode,
  RptCateringConsumptionRow,
  RptProduceOperationsRow,
  StockIssue,
  TrainingBatch,
  TrainingCourse,
  UnallocatedCateringIssueLine,
  UnallocatedProduceIssueLine,
  Warehouse,
  WarehouseStockRow,
} from '@/src/types/erp';

export interface SaveCateringItemConfigInput {
  id?: string;
  itemId: string;
  departmentScope: CateringDepartmentScope;
  foodGroup: CateringFoodGroup;
  storageType: CateringStorageType;
  shelfLifeDays: number | null;
  defaultRationUnitId: string | null;
  notes?: string;
  isActive: boolean;
}

export interface SaveUnitConversionInput {
  id?: string;
  itemId: string;
  fromUnitId: string;
  toBaseFactor: number;
  notes?: string;
  isActive: boolean;
}

export interface SaveMealPlanInput {
  planId?: string;
  title: string;
  planScope: MealPlanScope;
  courseId?: string | null;
  batchId?: string | null;
  warehouseId?: string | null;
  effectiveFrom: string;
  effectiveTo?: string | null;
  status: 'active' | 'archived';
  notes?: string;
  lines: {
    dayOfWeek: number | null;
    mealType: MealType;
    itemId: string;
    unitId: string;
    quantityPerTrainee: number;
    notes?: string;
  }[];
}

export interface CalculateRequirementsInput {
  planId: string;
  fromDate: string;
  toDate: string;
  batchId?: string | null;
  traineesCount?: number | null;
  warehouseId?: string | null;
}

export interface SaveSupplyRequestInput {
  requestId?: string;
  requestDate: string;
  periodFrom: string;
  periodTo: string;
  warehouseId: string;
  mealPlanId?: string | null;
  courseId?: string | null;
  batchId?: string | null;
  traineesCount: number;
  beneficiaryName: string;
  notes?: string;
  lines: {
    itemId: string;
    unitId: string;
    requestedQuantity: number;
    plannedBaseQuantity?: number | null;
    notes?: string;
  }[];
}

export interface SaveConsumptionLogInput {
  consumptionId?: string;
  consumptionDate: string;
  mealType: MealType;
  stockIssueId: string;
  supplyRequestId?: string | null;
  mealPlanId?: string | null;
  courseId?: string | null;
  batchId?: string | null;
  traineesFedCount: number;
  kitchenSupervisorName: string;
  notes?: string;
  lines: {
    stockIssueLineId: string;
    plannedBaseQuantity?: number | null;
    actualConsumedQuantity: number;
    remainingBaseQuantity: number;
    wastageBaseQuantity: number;
    notes?: string;
  }[];
}

export interface SaveProduceIntakeInput {
  intakeId?: string;
  intakeDate: string;
  warehouseId: string;
  supplierName: string;
  sourceReference?: string;
  inspectorName: string;
  notes?: string;
  lines: {
    itemId: string;
    unitId: string;
    qualityGrade: ProduceQualityGrade;
    receivedQuantity: number;
    acceptedQuantity: number;
    rejectedQuantity: number;
    unitCost: number | null;
    rejectionReason?: string;
    sortingNotes?: string;
  }[];
}

export interface SaveProduceDistributionInput {
  distributionId?: string;
  distributionDate: string;
  stockIssueId: string;
  targetKitchenSection: string;
  mealType: MealType;
  recipientName: string;
  notes?: string;
  lines: {
    stockIssueLineId: string;
    unitId: string;
    distributedQuantity: number;
    consumedBaseQuantity: number;
    remainingBaseQuantity: number;
    notes?: string;
  }[];
}

export interface SaveProduceSpoilageInput {
  spoilageId?: string;
  spoilageDate: string;
  spoilageScope: ProduceSpoilageScope;
  warehouseId?: string | null;
  distributionId?: string | null;
  spoilageCause: ProduceSpoilageCause;
  causeDetails: string;
  notes?: string;
  lines: {
    distributionLineId?: string | null;
    itemId: string;
    unitId: string;
    quantity: number;
    notes?: string;
  }[];
}

export interface Phase24ReportFilters {
  warehouseId?: string;
  itemId?: string;
  fromDate?: string;
  toDate?: string;
}

export interface Phase24SharedReferences {
  warehouses: Warehouse[];
  items: InventoryItem[];
  units: MeasureUnit[];
  courses: TrainingCourse[];
  batches: TrainingBatch[];
  warehouseStock: WarehouseStockRow[];
}

// Interactive Demo State (deep-copied at module load so demo mutations don't mutate constants)
const demoConfigs: CateringItemConfig[] = [...DEMO_CATERING_ITEM_CONFIGS];
const demoConversions: ItemUnitConversion[] = [...DEMO_ITEM_UNIT_CONVERSIONS];
const demoMealPlans: CateringMealPlan[] = DEMO_CATERING_MEAL_PLANS.map((p) => ({
  ...p,
  lines: [...p.lines],
}));
const demoSupplyRequests: CateringSupplyRequest[] = DEMO_CATERING_SUPPLY_REQUESTS.map((r) => ({
  ...r,
  lines: [...r.lines],
}));
const demoConsumptionLogs: CateringConsumptionLog[] = DEMO_CATERING_CONSUMPTION_LOGS.map((c) => ({
  ...c,
  lines: [...c.lines],
}));
const demoProduceIntakes: ProduceDailyIntake[] = DEMO_PRODUCE_DAILY_INTAKES.map((i) => ({
  ...i,
  lines: [...i.lines],
}));
const demoProduceDistributions: ProduceKitchenDistribution[] = DEMO_PRODUCE_KITCHEN_DISTRIBUTIONS.map((d) => ({
  ...d,
  lines: [...d.lines],
}));
const demoProduceSpoilage: ProduceSpoilageReport[] = DEMO_PRODUCE_SPOILAGE_REPORTS.map((s) => ({
  ...s,
  lines: [...s.lines],
}));
const demoPhase24Issues: StockIssue[] = [
  ...DEMO_STOCK_ISSUES,
  DEMO_CATERING_POSTED_ISSUE,
  DEMO_PRODUCE_POSTED_ISSUE,
];
const demoPhase24Stock: WarehouseStockRow[] = [
  ...DEMO_WAREHOUSE_STOCK.map((w) => ({...w})),
  ...DEMO_EXTRA_CATERING_STOCK.map((w) => ({...w})),
];

function requireLiveClient() {
  const client = getSupabaseClient();
  if (!client) {
    const state = getSupabaseInitState();
    throw new Error(state.errorMessage || 'اتصال النظام بقاعدة البيانات غير مهيأ حالياً.');
  }
  return client;
}

function formatPhase24Error(message: string): string {
  const lower = message.toLowerCase();
  if (
    lower.includes('could not find the table') ||
    lower.includes('does not exist') ||
    lower.includes('schema cache') ||
    lower.includes('could not find the function')
  ) {
    return 'وحدة التموين الغذائي والخضار غير مفعلة حالياً في قاعدة البيانات.';
  }
  return message;
}

function demoConvertToBase(itemId: string, unitId: string, qty: number): number {
  const allItems = [...DEMO_ITEMS, ...DEMO_EXTRA_CATERING_ITEMS];
  const item = allItems.find((i) => i.id === itemId);
  if (!item) throw new Error('الصنف غير موجود.');
  if (item.baseUnitId === unitId) return Math.round(qty * 10000) / 10000;
  const conv = demoConversions.find((c) => c.itemId === itemId && c.fromUnitId === unitId && c.isActive);
  if (!conv) {
    throw new Error(`لا يوجد معامل تحويل مفعل للصنف (${item.nameAr}) من الوحدة المحددة إلى وحدته الأساسية.`);
  }
  return Math.round(qty * conv.toBaseFactor * 10000) / 10000;
}

function getDemoAllItems(): InventoryItem[] {
  return [...DEMO_ITEMS, ...DEMO_EXTRA_CATERING_ITEMS];
}

function getDemoAllUnits(): MeasureUnit[] {
  return [...DEMO_MEASURE_UNITS, ...DEMO_EXTRA_CATERING_UNITS];
}

function daysBetweenInclusive(fromDate: string, toDate: string): number {
  const start = new Date(`${fromDate}T00:00:00Z`).getTime();
  const end = new Date(`${toDate}T00:00:00Z`).getTime();
  return Math.max(1, Math.floor((end - start) / 86400000) + 1);
}

function countDayOfWeekInRange(fromDate: string, toDate: string, campDow: number): number {
  const start = new Date(`${fromDate}T00:00:00Z`);
  const end = new Date(`${toDate}T00:00:00Z`);
  let count = 0;
  const cur = new Date(start);
  while (cur <= end) {
    // JS getUTCDay(): 0=Sun..6=Sat -> campDow: Sat=1, Sun=2, Mon=3, Tue=4, Wed=5, Thu=6, Fri=7
    const jsDow = cur.getUTCDay();
    const mapped = ((jsDow + 1) % 7) + 1;
    if (mapped === campDow) count += 1;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return count;
}

export const cateringService = {
  // ==========================================================================
  // 1. Shared References (Warehouses, Items, Units, Courses, Batches, Stock)
  // ==========================================================================
  async fetchSharedReferences(isDemoMode: boolean): Promise<Phase24SharedReferences> {
    if (isDemoMode) {
      return {
        warehouses: [...DEMO_WAREHOUSES],
        items: getDemoAllItems(),
        units: getDemoAllUnits(),
        courses: [...DEMO_TRAINING_COURSES],
        batches: [...DEMO_TRAINING_BATCHES],
        warehouseStock: demoPhase24Stock.map((s) => ({...s})),
      };
    }

    const supabase = requireLiveClient();
    const [whRes, itmRes, unitRes, crsRes, batRes, stkRes] = await Promise.all([
      supabase.from('warehouses').select('*, parent:warehouses!parent_id(name_ar)').order('code'),
      supabase
        .from('items')
        .select(
          '*, item_categories!inner(name_ar), measure_units!inner(code, name_ar, allow_fractional)',
        )
        .order('code'),
      supabase.from('measure_units').select('*').order('code'),
      supabase.from('training_courses').select('*').order('start_date', {ascending: false}),
      supabase.from('training_batches').select('*, training_courses(code, name_ar)').order('start_date', {ascending: false}),
      supabase
        .from('warehouse_stock')
        .select(
          '*, warehouses!inner(code, name_ar, warehouse_type, is_active), items!inner(code, name_ar, min_stock_level, item_categories(name_ar), measure_units(name_ar))',
        ),
    ]);

    if (whRes.error) throw new Error(whRes.error.message);
    if (itmRes.error) throw new Error(itmRes.error.message);
    if (unitRes.error) throw new Error(unitRes.error.message);

    const warehouses: Warehouse[] = (whRes.data ?? []).map((r: Record<string, unknown>) => {
      const parent = r.parent as {name_ar?: string} | null;
      return {
        id: String(r.id),
        code: String(r.code),
        nameAr: String(r.name_ar),
        warehouseType: r.warehouse_type as Warehouse['warehouseType'],
        parentId: r.parent_id ? String(r.parent_id) : null,
        parentNameAr: parent?.name_ar ?? null,
        isMain: Boolean(r.is_main),
        managerId: r.manager_id ? String(r.manager_id) : null,
        managerName: null,
        locationNotes: r.location_notes ? String(r.location_notes) : null,
        isActive: Boolean(r.is_active),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      };
    });

    const items: InventoryItem[] = (itmRes.data ?? []).map((r: Record<string, unknown>) => {
      const cat = r.item_categories as {name_ar?: string} | null;
      const unit = r.measure_units as {code?: string; name_ar?: string; allow_fractional?: boolean} | null;
      return {
        id: String(r.id),
        code: String(r.code),
        nameAr: String(r.name_ar),
        description: r.description ? String(r.description) : null,
        categoryId: String(r.category_id),
        categoryNameAr: String(cat?.name_ar ?? ''),
        baseUnitId: String(r.base_unit_id),
        baseUnitCode: String(unit?.code ?? ''),
        baseUnitNameAr: String(unit?.name_ar ?? ''),
        allowFractional: Boolean(unit?.allow_fractional ?? true),
        minStockLevel: Number(r.min_stock_level ?? 0),
        hasSize: Boolean(r.has_size),
        hasVariant: Boolean(r.has_variant),
        attributesSchema: (r.attributes_schema as Record<string, unknown>) ?? {},
        isActive: Boolean(r.is_active),
        usedInMovements: false,
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      };
    });

    const units: MeasureUnit[] = (unitRes.data ?? []).map((r: Record<string, unknown>) => ({
      id: String(r.id),
      code: String(r.code),
      nameAr: String(r.name_ar),
      symbol: r.symbol ? String(r.symbol) : null,
      allowFractional: Boolean(r.allow_fractional),
      isActive: Boolean(r.is_active),
      createdAt: String(r.created_at),
    }));

    const courses: TrainingCourse[] = (crsRes.data ?? []).map((r: Record<string, unknown>) => ({
      id: String(r.id),
      code: String(r.code),
      nameAr: String(r.name_ar),
      description: r.description ? String(r.description) : null,
      startDate: String(r.start_date),
      endDate: r.end_date ? String(r.end_date) : null,
      status: r.status as TrainingCourse['status'],
      createdBy: String(r.created_by),
      createdByName: String(r.created_by_name ?? ''),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));

    const batches: TrainingBatch[] = (batRes.data ?? []).map((r: Record<string, unknown>) => {
      const crs = r.training_courses as {code?: string; name_ar?: string} | null;
      return {
        id: String(r.id),
        courseId: String(r.course_id),
        courseCode: String(crs?.code ?? ''),
        courseNameAr: String(crs?.name_ar ?? ''),
        code: String(r.code),
        nameAr: String(r.name_ar),
        startDate: String(r.start_date),
        endDate: r.end_date ? String(r.end_date) : null,
        targetTraineesCount: Number(r.target_trainees_count ?? 0),
        enrolledTraineesCount: Number(r.enrolled_trainees_count ?? 0),
        status: r.status as TrainingBatch['status'],
        closedAt: r.closed_at ? String(r.closed_at) : null,
        notes: r.notes ? String(r.notes) : null,
        createdBy: String(r.created_by),
        createdByName: String(r.created_by_name ?? ''),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      };
    });

    const warehouseStock: WarehouseStockRow[] = (stkRes.data ?? []).map((r: Record<string, unknown>) => {
      const wh = r.warehouses as {code?: string; name_ar?: string; warehouse_type?: Warehouse['warehouseType']} | null;
      const itm = r.items as {
        code?: string;
        name_ar?: string;
        min_stock_level?: number;
        item_categories?: {name_ar?: string};
        measure_units?: {name_ar?: string};
      } | null;
      const qty = Number(r.quantity_on_hand ?? 0);
      const minLvl = Number(itm?.min_stock_level ?? 0);
      return {
        id: String(r.id),
        warehouseId: String(r.warehouse_id),
        warehouseCode: String(wh?.code ?? ''),
        warehouseNameAr: String(wh?.name_ar ?? ''),
        warehouseType: (wh?.warehouse_type ?? 'general') as Warehouse['warehouseType'],
        itemId: String(r.item_id),
        itemCode: String(itm?.code ?? ''),
        itemNameAr: String(itm?.name_ar ?? ''),
        categoryNameAr: String(itm?.item_categories?.name_ar ?? ''),
        unitNameAr: String(itm?.measure_units?.name_ar ?? ''),
        minStockLevel: minLvl,
        quantityOnHand: qty,
        isLowStock: minLvl > 0 && qty <= minLvl,
        lastMovementAt: r.last_movement_at ? String(r.last_movement_at) : null,
        updatedAt: String(r.updated_at ?? r.created_at ?? new Date().toISOString()),
      };
    });

    return {warehouses, items, units, courses, batches, warehouseStock};
  },

  // ==========================================================================
  // 2. Catering & Produce Item Configurations & Unit Conversions
  // ==========================================================================
  async fetchItemConfigs(
    isDemoMode: boolean,
    scope?: CateringDepartmentScope,
  ): Promise<CateringItemConfig[]> {
    if (isDemoMode) {
      return demoConfigs
        .filter((c) => !scope || c.departmentScope === scope)
        .map((c) => ({...c}));
    }
    const supabase = requireLiveClient();
    let query = supabase
      .from('catering_item_configs')
      .select(
        '*, items!inner(code, name_ar, base_unit_id, measure_units!inner(code, name_ar)), default_unit:measure_units!default_ration_unit_id(name_ar)',
      )
      .order('created_at', {ascending: false});
    if (scope) query = query.eq('department_scope', scope);
    const {data, error} = await query;
    if (error) throw new Error(formatPhase24Error(error.message));

    return (data ?? []).map((r: Record<string, unknown>) => {
      const itm = r.items as {
        code?: string;
        name_ar?: string;
        base_unit_id?: string;
        measure_units?: {code?: string; name_ar?: string};
      } | null;
      const defU = r.default_unit as {name_ar?: string} | null;
      return {
        id: String(r.id),
        itemId: String(r.item_id),
        itemCode: String(itm?.code ?? ''),
        itemNameAr: String(itm?.name_ar ?? ''),
        baseUnitId: String(itm?.base_unit_id ?? ''),
        baseUnitCode: String(itm?.measure_units?.code ?? ''),
        baseUnitNameAr: String(itm?.measure_units?.name_ar ?? ''),
        departmentScope: r.department_scope as CateringDepartmentScope,
        foodGroup: r.food_group as CateringFoodGroup,
        storageType: r.storage_type as CateringStorageType,
        shelfLifeDays: r.shelf_life_days !== null ? Number(r.shelf_life_days) : null,
        defaultRationUnitId: r.default_ration_unit_id ? String(r.default_ration_unit_id) : null,
        defaultRationUnitNameAr: defU?.name_ar ?? null,
        notes: r.notes ? String(r.notes) : null,
        isActive: Boolean(r.is_active),
        createdAt: String(r.created_at),
      };
    });
  },

  async saveItemConfig(
    isDemoMode: boolean,
    input: SaveCateringItemConfigInput,
    actorId: string,
  ): Promise<void> {
    if (isDemoMode) {
      const allItems = getDemoAllItems();
      const allUnits = getDemoAllUnits();
      const item = allItems.find((i) => i.id === input.itemId);
      if (!item) throw new Error('الصنف المحدد غير موجود.');
      const defUnit = input.defaultRationUnitId
        ? allUnits.find((u) => u.id === input.defaultRationUnitId)
        : null;
      const existing = demoConfigs.find(
        (c) => (input.id && c.id === input.id) || c.itemId === input.itemId,
      );
      if (existing) {
        existing.departmentScope = input.departmentScope;
        existing.foodGroup = input.foodGroup;
        existing.storageType = input.storageType;
        existing.shelfLifeDays = input.shelfLifeDays;
        existing.defaultRationUnitId = input.defaultRationUnitId;
        existing.defaultRationUnitNameAr = defUnit?.nameAr ?? null;
        existing.notes = input.notes?.trim() || null;
        existing.isActive = input.isActive;
      } else {
        demoConfigs.unshift({
          id: `demo-cic-${Date.now()}`,
          itemId: item.id,
          itemCode: item.code,
          itemNameAr: item.nameAr,
          baseUnitId: item.baseUnitId,
          baseUnitCode: item.baseUnitCode,
          baseUnitNameAr: item.baseUnitNameAr,
          departmentScope: input.departmentScope,
          foodGroup: input.foodGroup,
          storageType: input.storageType,
          shelfLifeDays: input.shelfLifeDays,
          defaultRationUnitId: input.defaultRationUnitId,
          defaultRationUnitNameAr: defUnit?.nameAr ?? null,
          notes: input.notes?.trim() || null,
          isActive: input.isActive,
          createdAt: new Date().toISOString(),
        });
      }
      return;
    }

    const supabase = requireLiveClient();
    const payload = {
      item_id: input.itemId,
      department_scope: input.departmentScope,
      food_group: input.foodGroup,
      storage_type: input.storageType,
      shelf_life_days: input.shelfLifeDays,
      default_ration_unit_id: input.defaultRationUnitId || null,
      notes: input.notes?.trim() || null,
      is_active: input.isActive,
      created_by: actorId,
    };
    const {error} = await supabase
      .from('catering_item_configs')
      .upsert(payload, {onConflict: 'item_id'});
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async fetchUnitConversions(isDemoMode: boolean): Promise<ItemUnitConversion[]> {
    if (isDemoMode) return demoConversions.map((c) => ({...c}));
    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('item_unit_conversions')
      .select(
        '*, items!inner(code, name_ar, base_unit_id, base_u:measure_units!base_unit_id(name_ar)), from_u:measure_units!from_unit_id(code, name_ar)',
      )
      .order('created_at', {ascending: false});
    if (error) throw new Error(formatPhase24Error(error.message));

    return (data ?? []).map((r: Record<string, unknown>) => {
      const itm = r.items as {
        code?: string;
        name_ar?: string;
        base_unit_id?: string;
        base_u?: {name_ar?: string};
      } | null;
      const fromU = r.from_u as {code?: string; name_ar?: string} | null;
      return {
        id: String(r.id),
        itemId: String(r.item_id),
        itemCode: String(itm?.code ?? ''),
        itemNameAr: String(itm?.name_ar ?? ''),
        baseUnitId: String(itm?.base_unit_id ?? ''),
        baseUnitNameAr: String(itm?.base_u?.name_ar ?? ''),
        fromUnitId: String(r.from_unit_id),
        fromUnitCode: String(fromU?.code ?? ''),
        fromUnitNameAr: String(fromU?.name_ar ?? ''),
        toBaseFactor: Number(r.to_base_factor),
        notes: r.notes ? String(r.notes) : null,
        isActive: Boolean(r.is_active),
        createdAt: String(r.created_at),
      };
    });
  },

  async saveUnitConversion(
    isDemoMode: boolean,
    input: SaveUnitConversionInput,
    actorId: string,
  ): Promise<void> {
    if (input.toBaseFactor <= 0) {
      throw new Error('معامل التحويل يجب أن يكون أكبر من الصفر.');
    }
    if (isDemoMode) {
      const item = getDemoAllItems().find((i) => i.id === input.itemId);
      const fromU = getDemoAllUnits().find((u) => u.id === input.fromUnitId);
      if (!item || !fromU) throw new Error('الصنف أو الوحدة غير موجودة.');
      if (item.baseUnitId === input.fromUnitId) {
        throw new Error('لا يلزم إضافة معامل تحويل للوحدة الأساسية نفسها.');
      }
      const existing = demoConversions.find(
        (c) =>
          (input.id && c.id === input.id) ||
          (c.itemId === input.itemId && c.fromUnitId === input.fromUnitId),
      );
      if (existing) {
        existing.toBaseFactor = input.toBaseFactor;
        existing.notes = input.notes?.trim() || null;
        existing.isActive = input.isActive;
      } else {
        demoConversions.unshift({
          id: `demo-conv-${Date.now()}`,
          itemId: item.id,
          itemCode: item.code,
          itemNameAr: item.nameAr,
          baseUnitId: item.baseUnitId,
          baseUnitNameAr: item.baseUnitNameAr,
          fromUnitId: fromU.id,
          fromUnitCode: fromU.code,
          fromUnitNameAr: fromU.nameAr,
          toBaseFactor: input.toBaseFactor,
          notes: input.notes?.trim() || null,
          isActive: input.isActive,
          createdAt: new Date().toISOString(),
        });
      }
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.from('item_unit_conversions').upsert(
      {
        item_id: input.itemId,
        from_unit_id: input.fromUnitId,
        to_base_factor: input.toBaseFactor,
        notes: input.notes?.trim() || null,
        is_active: input.isActive,
        created_by: actorId,
      },
      {onConflict: 'item_id,from_unit_id'},
    );
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async deleteUnitConversion(isDemoMode: boolean, conversionId: string): Promise<void> {
    if (isDemoMode) {
      const idx = demoConversions.findIndex((c) => c.id === conversionId);
      if (idx >= 0) demoConversions.splice(idx, 1);
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.from('item_unit_conversions').delete().eq('id', conversionId);
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  // ==========================================================================
  // 3. Meal Plans & Trainee Needs Calculator
  // ==========================================================================
  async fetchMealPlans(isDemoMode: boolean): Promise<CateringMealPlan[]> {
    if (isDemoMode) return demoMealPlans.map((p) => ({...p, lines: [...p.lines]}));
    const supabase = requireLiveClient();
    const [plansRes, linesRes] = await Promise.all([
      supabase
        .from('catering_meal_plans')
        .select(
          '*, training_courses(name_ar), training_batches(name_ar), warehouses(name_ar)',
        )
        .order('created_at', {ascending: false}),
      supabase
        .from('catering_meal_plan_lines')
        .select(
          '*, items!inner(code, name_ar, base_u:measure_units!base_unit_id(name_ar)), unit:measure_units!unit_id(name_ar)',
        )
        .order('line_no'),
    ]);
    if (plansRes.error) throw new Error(formatPhase24Error(plansRes.error.message));
    if (linesRes.error) throw new Error(formatPhase24Error(linesRes.error.message));

    const linesMap = new Map<string, CateringMealPlan['lines']>();
    for (const r of (linesRes.data ?? []) as Record<string, unknown>[]) {
      const planId = String(r.plan_id);
      const itm = r.items as {code?: string; name_ar?: string; base_u?: {name_ar?: string}} | null;
      const u = r.unit as {name_ar?: string} | null;
      const arr = linesMap.get(planId) ?? [];
      arr.push({
        id: String(r.id),
        planId,
        lineNo: Number(r.line_no),
        dayOfWeek: r.day_of_week !== null ? Number(r.day_of_week) : null,
        mealType: r.meal_type as MealType,
        itemId: String(r.item_id),
        itemCode: String(itm?.code ?? ''),
        itemNameAr: String(itm?.name_ar ?? ''),
        unitId: String(r.unit_id),
        unitNameAr: String(u?.name_ar ?? ''),
        baseUnitNameAr: String(itm?.base_u?.name_ar ?? ''),
        quantityPerTrainee: Number(r.quantity_per_trainee),
        baseQuantityPerTrainee: Number(r.base_quantity_per_trainee),
        notes: r.notes ? String(r.notes) : null,
      });
      linesMap.set(planId, arr);
    }

    return ((plansRes.data ?? []) as Record<string, unknown>[]).map((r) => {
      const crs = r.training_courses as {name_ar?: string} | null;
      const bat = r.training_batches as {name_ar?: string} | null;
      const wh = r.warehouses as {name_ar?: string} | null;
      const id = String(r.id);
      return {
        id,
        planNumber: String(r.plan_number),
        title: String(r.title),
        planScope: r.plan_scope as MealPlanScope,
        courseId: r.course_id ? String(r.course_id) : null,
        courseNameAr: crs?.name_ar ?? null,
        batchId: r.batch_id ? String(r.batch_id) : null,
        batchNameAr: bat?.name_ar ?? null,
        warehouseId: r.warehouse_id ? String(r.warehouse_id) : null,
        warehouseNameAr: wh?.name_ar ?? null,
        effectiveFrom: String(r.effective_from),
        effectiveTo: r.effective_to ? String(r.effective_to) : null,
        status: r.status as 'active' | 'archived',
        notes: r.notes ? String(r.notes) : null,
        createdBy: String(r.created_by),
        createdByName: String(r.created_by_name ?? ''),
        createdAt: String(r.created_at),
        lines: linesMap.get(id) ?? [],
      };
    });
  },

  async saveMealPlan(
    isDemoMode: boolean,
    input: SaveMealPlanInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      const allItems = getDemoAllItems();
      const allUnits = getDemoAllUnits();
      const crs = input.courseId ? DEMO_TRAINING_COURSES.find((c) => c.id === input.courseId) : null;
      const bat = input.batchId ? DEMO_TRAINING_BATCHES.find((b) => b.id === input.batchId) : null;
      const wh = input.warehouseId ? DEMO_WAREHOUSES.find((w) => w.id === input.warehouseId) : null;

      const builtLines = input.lines.map((l, idx) => {
        const itm = allItems.find((i) => i.id === l.itemId);
        const u = allUnits.find((un) => un.id === l.unitId);
        if (!itm || !u) throw new Error('أحد الأصناف أو الوحدات في السطور غير صالح.');
        const baseQty = demoConvertToBase(l.itemId, l.unitId, l.quantityPerTrainee);
        return {
          id: `demo-mpl-${Date.now()}-${idx}`,
          planId: input.planId ?? '',
          lineNo: idx + 1,
          dayOfWeek: input.planScope === 'daily' ? null : l.dayOfWeek,
          mealType: l.mealType,
          itemId: itm.id,
          itemCode: itm.code,
          itemNameAr: itm.nameAr,
          unitId: u.id,
          unitNameAr: u.nameAr,
          baseUnitNameAr: itm.baseUnitNameAr,
          quantityPerTrainee: l.quantityPerTrainee,
          baseQuantityPerTrainee: baseQty,
          notes: l.notes?.trim() || null,
        };
      });

      if (input.planId) {
        const target = demoMealPlans.find((p) => p.id === input.planId);
        if (!target) throw new Error('المقرر الغذائي غير موجود.');
        target.title = input.title.trim();
        target.planScope = input.planScope;
        target.courseId = input.courseId || null;
        target.courseNameAr = crs?.nameAr ?? null;
        target.batchId = input.batchId || null;
        target.batchNameAr = bat?.nameAr ?? null;
        target.warehouseId = input.warehouseId || null;
        target.warehouseNameAr = wh?.nameAr ?? null;
        target.effectiveFrom = input.effectiveFrom;
        target.effectiveTo = input.effectiveTo || null;
        target.status = input.status;
        target.notes = input.notes?.trim() || null;
        target.lines = builtLines.map((l) => ({...l, planId: target.id}));
        return target.id;
      }

      const id = `demo-mp-${Date.now()}`;
      const num = `MP-2026-${String(demoMealPlans.length + 1).padStart(5, '0')}`;
      demoMealPlans.unshift({
        id,
        planNumber: num,
        title: input.title.trim(),
        planScope: input.planScope,
        courseId: input.courseId || null,
        courseNameAr: crs?.nameAr ?? null,
        batchId: input.batchId || null,
        batchNameAr: bat?.nameAr ?? null,
        warehouseId: input.warehouseId || null,
        warehouseNameAr: wh?.nameAr ?? null,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo || null,
        status: input.status,
        notes: input.notes?.trim() || null,
        createdBy: actorId,
        createdByName: actorName,
        createdAt: new Date().toISOString(),
        lines: builtLines.map((l) => ({...l, planId: id})),
      });
      return id;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('save_catering_meal_plan', {
      p_plan_id: input.planId || null,
      p_title: input.title.trim(),
      p_plan_scope: input.planScope,
      p_course_id: input.courseId || null,
      p_batch_id: input.batchId || null,
      p_warehouse_id: input.warehouseId || null,
      p_effective_from: input.effectiveFrom,
      p_effective_to: input.effectiveTo || null,
      p_status: input.status,
      p_notes: input.notes?.trim() || null,
      p_lines: input.lines.map((l) => ({
        day_of_week: l.dayOfWeek,
        meal_type: l.mealType,
        item_id: l.itemId,
        unit_id: l.unitId,
        quantity_per_trainee: l.quantityPerTrainee,
        notes: l.notes?.trim() || null,
      })),
    });
    if (error) throw new Error(formatPhase24Error(error.message));
    return String(data);
  },

  async calculateRequirements(
    isDemoMode: boolean,
    input: CalculateRequirementsInput,
  ): Promise<CateringRequirementRow[]> {
    if (isDemoMode) {
      const plan = demoMealPlans.find((p) => p.id === input.planId);
      if (!plan) throw new Error('المقرر الغذائي غير موجود.');
      const daysCount = daysBetweenInclusive(input.fromDate, input.toDate);
      const effBatchId = input.batchId || plan.batchId;
      const batch = effBatchId ? DEMO_TRAINING_BATCHES.find((b) => b.id === effBatchId) : null;
      const traineesCount =
        input.traineesCount && input.traineesCount > 0
          ? input.traineesCount
          : batch
            ? Math.max(batch.enrolledTraineesCount, batch.targetTraineesCount, 1)
            : 40;
      const effWhId = input.warehouseId || plan.warehouseId;

      const byItem = new Map<string, {qty: number; item: InventoryItem}>();
      const allItems = getDemoAllItems();
      for (const line of plan.lines) {
        const itm = allItems.find((i) => i.id === line.itemId);
        if (!itm) continue;
        const multDays =
          plan.planScope === 'daily' || line.dayOfWeek === null
            ? daysCount
            : countDayOfWeekInRange(input.fromDate, input.toDate, line.dayOfWeek);
        const need = line.baseQuantityPerTrainee * traineesCount * multDays;
        const cur = byItem.get(itm.id);
        if (cur) cur.qty += need;
        else byItem.set(itm.id, {qty: need, item: itm});
      }

      return Array.from(byItem.values()).map(({qty, item}) => {
        const avail = demoPhase24Stock
          .filter(
            (s) =>
              s.itemId === item.id &&
              (effWhId
                ? s.warehouseId === effWhId
                : s.warehouseType === 'catering' || s.warehouseType === 'general'),
          )
          .reduce((acc, s) => acc + s.quantityOnHand, 0);
        const reqRounded = Math.round(qty * 10000) / 10000;
        return {
          itemId: item.id,
          itemCode: item.code,
          itemNameAr: item.nameAr,
          baseUnitId: item.baseUnitId,
          baseUnitNameAr: item.baseUnitNameAr,
          traineesCount,
          daysCount,
          requiredBaseQuantity: reqRounded,
          availableWarehouseStock: avail,
          shortageBaseQuantity: Math.max(0, Math.round((reqRounded - avail) * 10000) / 10000),
        };
      });
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('calculate_catering_requirements', {
      p_plan_id: input.planId,
      p_from_date: input.fromDate,
      p_to_date: input.toDate,
      p_batch_id: input.batchId || null,
      p_trainees_count: input.traineesCount || null,
      p_warehouse_id: input.warehouseId || null,
    });
    if (error) throw new Error(formatPhase24Error(error.message));

    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      itemId: String(r.item_id),
      itemCode: String(r.item_code),
      itemNameAr: String(r.item_name_ar),
      baseUnitId: String(r.base_unit_id),
      baseUnitNameAr: String(r.base_unit_name_ar),
      traineesCount: Number(r.trainees_count),
      daysCount: Number(r.days_count),
      requiredBaseQuantity: Number(r.required_base_quantity),
      availableWarehouseStock: Number(r.available_warehouse_stock),
      shortageBaseQuantity: Number(r.shortage_base_quantity),
    }));
  },

  // ==========================================================================
  // 4. Catering Supply Requests (Separated from Approval & Stock Issues)
  // ==========================================================================
  async fetchSupplyRequests(isDemoMode: boolean): Promise<CateringSupplyRequest[]> {
    if (isDemoMode) return demoSupplyRequests.map((r) => ({...r, lines: [...r.lines]}));
    const supabase = requireLiveClient();
    const [reqRes, linesRes] = await Promise.all([
      supabase
        .from('catering_supply_requests')
        .select(
          '*, warehouses!inner(name_ar), catering_meal_plans(title), training_courses(name_ar), training_batches(name_ar), stock_issues(issue_number, status)',
        )
        .order('request_date', {ascending: false})
        .order('created_at', {ascending: false}),
      supabase
        .from('catering_supply_request_lines')
        .select(
          '*, items!inner(code, name_ar, base_u:measure_units!base_unit_id(name_ar)), unit:measure_units!unit_id(name_ar)',
        )
        .order('line_no'),
    ]);
    if (reqRes.error) throw new Error(formatPhase24Error(reqRes.error.message));
    if (linesRes.error) throw new Error(formatPhase24Error(linesRes.error.message));

    const linesMap = new Map<string, CateringSupplyRequest['lines']>();
    for (const r of (linesRes.data ?? []) as Record<string, unknown>[]) {
      const requestId = String(r.request_id);
      const itm = r.items as {code?: string; name_ar?: string; base_u?: {name_ar?: string}} | null;
      const u = r.unit as {name_ar?: string} | null;
      const arr = linesMap.get(requestId) ?? [];
      arr.push({
        id: String(r.id),
        requestId,
        lineNo: Number(r.line_no),
        itemId: String(r.item_id),
        itemCode: String(itm?.code ?? ''),
        itemNameAr: String(itm?.name_ar ?? ''),
        unitId: String(r.unit_id),
        unitNameAr: String(u?.name_ar ?? ''),
        baseUnitNameAr: String(itm?.base_u?.name_ar ?? ''),
        requestedQuantity: Number(r.requested_quantity),
        requestedBaseQuantity: Number(r.requested_base_quantity),
        plannedBaseQuantity: r.planned_base_quantity !== null ? Number(r.planned_base_quantity) : null,
        notes: r.notes ? String(r.notes) : null,
      });
      linesMap.set(requestId, arr);
    }

    return ((reqRes.data ?? []) as Record<string, unknown>[]).map((r) => {
      const wh = r.warehouses as {name_ar?: string} | null;
      const mp = r.catering_meal_plans as {title?: string} | null;
      const crs = r.training_courses as {name_ar?: string} | null;
      const bat = r.training_batches as {name_ar?: string} | null;
      const iss = r.stock_issues as {issue_number?: string; status?: string} | null;
      const id = String(r.id);
      return {
        id,
        requestNumber: String(r.request_number),
        requestDate: String(r.request_date),
        periodFrom: String(r.period_from),
        periodTo: String(r.period_to),
        warehouseId: String(r.warehouse_id),
        warehouseNameAr: String(wh?.name_ar ?? ''),
        mealPlanId: r.meal_plan_id ? String(r.meal_plan_id) : null,
        mealPlanTitle: mp?.title ?? null,
        courseId: r.course_id ? String(r.course_id) : null,
        courseNameAr: crs?.name_ar ?? null,
        batchId: r.batch_id ? String(r.batch_id) : null,
        batchNameAr: bat?.name_ar ?? null,
        traineesCount: Number(r.trainees_count),
        beneficiaryName: String(r.beneficiary_name),
        notes: r.notes ? String(r.notes) : null,
        status: r.status as CateringRequestStatus,
        totalRequestedBaseQuantity: Number(r.total_requested_base_quantity),
        linkedStockIssueId: r.linked_stock_issue_id ? String(r.linked_stock_issue_id) : null,
        linkedStockIssueNumber: iss?.issue_number ?? null,
        linkedStockIssueStatus: iss?.status ?? null,
        createdBy: String(r.created_by),
        createdByName: String(r.created_by_name ?? ''),
        approvedByName: r.approved_by_name ? String(r.approved_by_name) : null,
        rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
        createdAt: String(r.created_at),
        lines: linesMap.get(id) ?? [],
      };
    });
  },

  async saveSupplyRequest(
    isDemoMode: boolean,
    input: SaveSupplyRequestInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      const wh = DEMO_WAREHOUSES.find((w) => w.id === input.warehouseId);
      if (!wh) throw new Error('المستودع غير موجود.');
      const allItems = getDemoAllItems();
      const allUnits = getDemoAllUnits();
      const mp = input.mealPlanId ? demoMealPlans.find((m) => m.id === input.mealPlanId) : null;
      const crs = input.courseId ? DEMO_TRAINING_COURSES.find((c) => c.id === input.courseId) : null;
      const bat = input.batchId ? DEMO_TRAINING_BATCHES.find((b) => b.id === input.batchId) : null;

      const builtLines = input.lines.map((l, idx) => {
        const itm = allItems.find((i) => i.id === l.itemId);
        const u = allUnits.find((un) => un.id === l.unitId);
        if (!itm || !u) throw new Error('الصنف أو الوحدة غير صالحة.');
        const baseQty = demoConvertToBase(l.itemId, l.unitId, l.requestedQuantity);
        return {
          id: `demo-csrl-${Date.now()}-${idx}`,
          requestId: input.requestId ?? '',
          lineNo: idx + 1,
          itemId: itm.id,
          itemCode: itm.code,
          itemNameAr: itm.nameAr,
          unitId: u.id,
          unitNameAr: u.nameAr,
          baseUnitNameAr: itm.baseUnitNameAr,
          requestedQuantity: l.requestedQuantity,
          requestedBaseQuantity: baseQty,
          plannedBaseQuantity: l.plannedBaseQuantity ?? null,
          notes: l.notes?.trim() || null,
        };
      });
      const totBase = builtLines.reduce((acc, l) => acc + l.requestedBaseQuantity, 0);

      if (input.requestId) {
        const target = demoSupplyRequests.find((r) => r.id === input.requestId);
        if (!target) throw new Error('طلب التموين غير موجود.');
        if (target.status !== 'draft' && target.status !== 'rejected') {
          throw new Error('لا يمكن تعديل طلب التموين إلا في حالة مسودة أو مرفوض.');
        }
        target.requestDate = input.requestDate;
        target.periodFrom = input.periodFrom;
        target.periodTo = input.periodTo;
        target.warehouseId = input.warehouseId;
        target.warehouseNameAr = wh.nameAr;
        target.mealPlanId = input.mealPlanId || null;
        target.mealPlanTitle = mp?.title ?? null;
        target.courseId = input.courseId || null;
        target.courseNameAr = crs?.nameAr ?? null;
        target.batchId = input.batchId || null;
        target.batchNameAr = bat?.nameAr ?? null;
        target.traineesCount = input.traineesCount;
        target.beneficiaryName = input.beneficiaryName.trim();
        target.notes = input.notes?.trim() || null;
        target.status = 'draft';
        target.rejectionReason = null;
        target.totalRequestedBaseQuantity = totBase;
        target.lines = builtLines.map((l) => ({...l, requestId: target.id}));
        return target.id;
      }

      const id = `demo-csr-${Date.now()}`;
      const num = `CSR-2026-${String(demoSupplyRequests.length + 1).padStart(5, '0')}`;
      demoSupplyRequests.unshift({
        id,
        requestNumber: num,
        requestDate: input.requestDate,
        periodFrom: input.periodFrom,
        periodTo: input.periodTo,
        warehouseId: input.warehouseId,
        warehouseNameAr: wh.nameAr,
        mealPlanId: input.mealPlanId || null,
        mealPlanTitle: mp?.title ?? null,
        courseId: input.courseId || null,
        courseNameAr: crs?.nameAr ?? null,
        batchId: input.batchId || null,
        batchNameAr: bat?.nameAr ?? null,
        traineesCount: input.traineesCount,
        beneficiaryName: input.beneficiaryName.trim(),
        notes: input.notes?.trim() || null,
        status: 'draft',
        totalRequestedBaseQuantity: totBase,
        linkedStockIssueId: null,
        linkedStockIssueNumber: null,
        linkedStockIssueStatus: null,
        createdBy: actorId,
        createdByName: actorName,
        approvedByName: null,
        rejectionReason: null,
        createdAt: new Date().toISOString(),
        lines: builtLines.map((l) => ({...l, requestId: id})),
      });
      return id;
    }

    const supabase = requireLiveClient();
    const mappedLines = input.lines.map((l) => ({
      item_id: l.itemId,
      unit_id: l.unitId,
      requested_quantity: l.requestedQuantity,
      planned_base_quantity: l.plannedBaseQuantity ?? null,
      notes: l.notes?.trim() || null,
    }));

    if (input.requestId) {
      const {error} = await supabase.rpc('update_draft_catering_request', {
        p_request_id: input.requestId,
        p_request_date: input.requestDate,
        p_period_from: input.periodFrom,
        p_period_to: input.periodTo,
        p_warehouse_id: input.warehouseId,
        p_meal_plan_id: input.mealPlanId || null,
        p_course_id: input.courseId || null,
        p_batch_id: input.batchId || null,
        p_trainees_count: input.traineesCount,
        p_beneficiary_name: input.beneficiaryName.trim(),
        p_notes: input.notes?.trim() || null,
        p_lines: mappedLines,
      });
      if (error) throw new Error(formatPhase24Error(error.message));
      return input.requestId;
    }

    const {data, error} = await supabase.rpc('create_draft_catering_request', {
      p_request_date: input.requestDate,
      p_period_from: input.periodFrom,
      p_period_to: input.periodTo,
      p_warehouse_id: input.warehouseId,
      p_meal_plan_id: input.mealPlanId || null,
      p_course_id: input.courseId || null,
      p_batch_id: input.batchId || null,
      p_trainees_count: input.traineesCount,
      p_beneficiary_name: input.beneficiaryName.trim(),
      p_notes: input.notes?.trim() || null,
      p_lines: mappedLines,
    });
    if (error) throw new Error(formatPhase24Error(error.message));
    return String(data);
  },

  async submitSupplyRequest(isDemoMode: boolean, requestId: string): Promise<void> {
    if (isDemoMode) {
      const r = demoSupplyRequests.find((x) => x.id === requestId);
      if (!r) throw new Error('طلب التموين غير موجود.');
      r.status = 'pending_approval';
      r.rejectionReason = null;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('submit_catering_request', {p_request_id: requestId});
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async approveSupplyRequest(
    isDemoMode: boolean,
    requestId: string,
    actorId: string,
    actorName: string,
  ): Promise<void> {
    if (isDemoMode) {
      const r = demoSupplyRequests.find((x) => x.id === requestId);
      if (!r) throw new Error('طلب التموين غير موجود.');
      if (r.createdBy === actorId) {
        throw new Error('لا يسمح لمنشئ طلب التموين باعتماده بنفسه (فصل المهام).');
      }
      r.status = 'approved';
      r.approvedByName = actorName;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('approve_catering_request', {p_request_id: requestId});
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async rejectSupplyRequest(isDemoMode: boolean, requestId: string, reason: string): Promise<void> {
    if (!reason.trim()) throw new Error('يجب توضيح سبب الرفض.');
    if (isDemoMode) {
      const r = demoSupplyRequests.find((x) => x.id === requestId);
      if (!r) throw new Error('طلب التموين غير موجود.');
      r.status = 'rejected';
      r.rejectionReason = reason.trim();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('reject_catering_request', {
      p_request_id: requestId,
      p_reason: reason.trim(),
    });
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async generateStockIssueForRequest(
    isDemoMode: boolean,
    requestId: string,
    issueDate: string,
    recipientName?: string,
    notes?: string,
  ): Promise<string> {
    if (isDemoMode) {
      const req = demoSupplyRequests.find((r) => r.id === requestId);
      if (!req) throw new Error('طلب التموين غير موجود.');
      if (req.status !== 'approved') throw new Error('يجب اعتماد طلب التموين قبل إنشاء سند الصرف.');
      if (req.linkedStockIssueId) throw new Error('تم إنشاء سند صرف مرتبط بهذا الطلب مسبقاً.');
      const newIssueId = `demo-iss-csr-${Date.now()}`;
      const newIssueNo = `ISS-2026-${String(demoPhase24Issues.length + 20).padStart(5, '0')}`;
      req.linkedStockIssueId = newIssueId;
      req.linkedStockIssueNumber = newIssueNo;
      req.linkedStockIssueStatus = 'draft';
      return newIssueId;
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('generate_stock_issue_for_catering_request', {
      p_request_id: requestId,
      p_issue_date: issueDate,
      p_recipient_name: recipientName?.trim() || null,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase24Error(error.message));
    return String(data);
  },

  // ==========================================================================
  // 5. Catering Consumption Logs (Linked to Posted Stock Issues)
  // ==========================================================================
  async fetchUnallocatedCateringIssues(
    isDemoMode: boolean,
    warehouseId?: string,
  ): Promise<UnallocatedCateringIssueLine[]> {
    if (isDemoMode) {
      const postedIssues = demoPhase24Issues.filter(
        (iss) =>
          iss.status === 'posted' &&
          (!warehouseId || iss.warehouseId === warehouseId) &&
          (iss.departmentCode === 'catering' || iss.warehouseId === 'demo-wh-cat'),
      );
      const allocatedMap = new Map<string, number>();
      for (const log of demoConsumptionLogs) {
        if (log.status === 'posted') {
          for (const ln of log.lines) {
            allocatedMap.set(
              ln.stockIssueLineId,
              (allocatedMap.get(ln.stockIssueLineId) ?? 0) +
                ln.actualConsumedBaseQuantity +
                ln.remainingBaseQuantity +
                ln.wastageBaseQuantity,
            );
          }
        }
      }
      const rows: UnallocatedCateringIssueLine[] = [];
      for (const iss of postedIssues) {
        for (const l of iss.lines) {
          const alloc = allocatedMap.get(l.id) ?? 0;
          const rem = Math.max(0, Math.round((l.issuedQuantity - alloc) * 10000) / 10000);
          if (rem > 0) {
            rows.push({
              stockIssueId: iss.id,
              issueNumber: iss.issueNumber,
              issueDate: iss.issueDate,
              warehouseId: iss.warehouseId,
              warehouseNameAr: iss.warehouseNameAr,
              referenceRequestNo: iss.referenceRequestNo,
              stockIssueLineId: l.id,
              itemId: l.itemId,
              itemCode: l.itemCode,
              itemNameAr: l.itemNameAr,
              unitId: l.unitId,
              unitNameAr: l.unitNameAr,
              issuedQuantity: l.issuedQuantity,
              allocatedQuantity: alloc,
              remainingToAllocate: rem,
            });
          }
        }
      }
      return rows;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('get_unallocated_catering_issue_lines', {
      p_warehouse_id: warehouseId || null,
    });
    if (error) throw new Error(formatPhase24Error(error.message));
    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      stockIssueId: String(r.stock_issue_id),
      issueNumber: String(r.issue_number),
      issueDate: String(r.issue_date),
      warehouseId: String(r.warehouse_id),
      warehouseNameAr: String(r.warehouse_name_ar),
      referenceRequestNo: r.reference_request_no ? String(r.reference_request_no) : null,
      stockIssueLineId: String(r.stock_issue_line_id),
      itemId: String(r.item_id),
      itemCode: String(r.item_code),
      itemNameAr: String(r.item_name_ar),
      unitId: String(r.unit_id),
      unitNameAr: String(r.unit_name_ar),
      issuedQuantity: Number(r.issued_quantity),
      allocatedQuantity: Number(r.allocated_quantity),
      remainingToAllocate: Number(r.remaining_to_allocate),
    }));
  },

  async fetchConsumptionLogs(isDemoMode: boolean): Promise<CateringConsumptionLog[]> {
    if (isDemoMode) return demoConsumptionLogs.map((c) => ({...c, lines: [...c.lines]}));
    const supabase = requireLiveClient();
    const [logsRes, linesRes] = await Promise.all([
      supabase
        .from('catering_consumption_logs')
        .select(
          '*, warehouses!inner(name_ar), stock_issues!inner(issue_number), training_courses(name_ar), training_batches(name_ar)',
        )
        .order('consumption_date', {ascending: false})
        .order('created_at', {ascending: false}),
      supabase
        .from('catering_consumption_lines')
        .select('*, items!inner(code, name_ar), measure_units!inner(name_ar)')
        .order('line_no'),
    ]);
    if (logsRes.error) throw new Error(formatPhase24Error(logsRes.error.message));
    if (linesRes.error) throw new Error(formatPhase24Error(linesRes.error.message));

    const linesMap = new Map<string, CateringConsumptionLog['lines']>();
    for (const r of (linesRes.data ?? []) as Record<string, unknown>[]) {
      const consumptionId = String(r.consumption_id);
      const itm = r.items as {code?: string; name_ar?: string} | null;
      const u = r.measure_units as {name_ar?: string} | null;
      const arr = linesMap.get(consumptionId) ?? [];
      arr.push({
        id: String(r.id),
        consumptionId,
        lineNo: Number(r.line_no),
        stockIssueLineId: String(r.stock_issue_line_id),
        itemId: String(r.item_id),
        itemCode: String(itm?.code ?? ''),
        itemNameAr: String(itm?.name_ar ?? ''),
        unitId: String(r.unit_id),
        unitNameAr: String(u?.name_ar ?? ''),
        issuedBaseQuantity: Number(r.issued_base_quantity),
        plannedBaseQuantity: r.planned_base_quantity !== null ? Number(r.planned_base_quantity) : null,
        actualConsumedQuantity: Number(r.actual_consumed_quantity),
        actualConsumedBaseQuantity: Number(r.actual_consumed_base_quantity),
        remainingBaseQuantity: Number(r.remaining_base_quantity),
        wastageBaseQuantity: Number(r.wastage_base_quantity),
        planVarianceBaseQuantity: Number(r.plan_variance_base_quantity),
        notes: r.notes ? String(r.notes) : null,
      });
      linesMap.set(consumptionId, arr);
    }

    return ((logsRes.data ?? []) as Record<string, unknown>[]).map((r) => {
      const wh = r.warehouses as {name_ar?: string} | null;
      const iss = r.stock_issues as {issue_number?: string} | null;
      const crs = r.training_courses as {name_ar?: string} | null;
      const bat = r.training_batches as {name_ar?: string} | null;
      const id = String(r.id);
      return {
        id,
        consumptionNumber: String(r.consumption_number),
        consumptionDate: String(r.consumption_date),
        mealType: r.meal_type as MealType,
        warehouseId: String(r.warehouse_id),
        warehouseNameAr: String(wh?.name_ar ?? ''),
        stockIssueId: String(r.stock_issue_id),
        stockIssueNumber: String(iss?.issue_number ?? ''),
        supplyRequestId: r.supply_request_id ? String(r.supply_request_id) : null,
        mealPlanId: r.meal_plan_id ? String(r.meal_plan_id) : null,
        courseId: r.course_id ? String(r.course_id) : null,
        courseNameAr: crs?.name_ar ?? null,
        batchId: r.batch_id ? String(r.batch_id) : null,
        batchNameAr: bat?.name_ar ?? null,
        traineesFedCount: Number(r.trainees_fed_count),
        kitchenSupervisorName: String(r.kitchen_supervisor_name),
        notes: r.notes ? String(r.notes) : null,
        status: r.status as Phase24DocStatus,
        totalConsumedBaseQuantity: Number(r.total_consumed_base_quantity),
        totalRemainingBaseQuantity: Number(r.total_remaining_base_quantity),
        createdBy: String(r.created_by),
        createdByName: String(r.created_by_name ?? ''),
        approvedByName: r.approved_by_name ? String(r.approved_by_name) : null,
        rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
        postedAt: r.posted_at ? String(r.posted_at) : null,
        createdAt: String(r.created_at),
        lines: linesMap.get(id) ?? [],
      };
    });
  },

  async saveConsumptionLog(
    isDemoMode: boolean,
    input: SaveConsumptionLogInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      const iss = demoPhase24Issues.find((i) => i.id === input.stockIssueId && i.status === 'posted');
      if (!iss) throw new Error('يجب اختيار سند صرف مخزني مرحّل.');
      const crs = input.courseId ? DEMO_TRAINING_COURSES.find((c) => c.id === input.courseId) : null;
      const bat = input.batchId ? DEMO_TRAINING_BATCHES.find((b) => b.id === input.batchId) : null;

      const builtLines = input.lines.map((l, idx) => {
        const sil = iss.lines.find((x) => x.id === l.stockIssueLineId);
        if (!sil) throw new Error('سطر الصرف غير تابع لسند الصرف المحدد.');
        if (l.actualConsumedQuantity + l.remainingBaseQuantity + l.wastageBaseQuantity > sil.issuedQuantity) {
          throw new Error('مجموع المستهلك والمتبقي والهالك يتجاوز الكمية المصروفة.');
        }
        const planned = l.plannedBaseQuantity ?? null;
        return {
          id: `demo-ccll-${Date.now()}-${idx}`,
          consumptionId: input.consumptionId ?? '',
          lineNo: idx + 1,
          stockIssueLineId: sil.id,
          itemId: sil.itemId,
          itemCode: sil.itemCode,
          itemNameAr: sil.itemNameAr,
          unitId: sil.unitId,
          unitNameAr: sil.unitNameAr,
          issuedBaseQuantity: sil.issuedQuantity,
          plannedBaseQuantity: planned,
          actualConsumedQuantity: l.actualConsumedQuantity,
          actualConsumedBaseQuantity: l.actualConsumedQuantity,
          remainingBaseQuantity: l.remainingBaseQuantity,
          wastageBaseQuantity: l.wastageBaseQuantity,
          planVarianceBaseQuantity: (planned ?? sil.issuedQuantity) - l.actualConsumedQuantity,
          notes: l.notes?.trim() || null,
        };
      });
      const totC = builtLines.reduce((a, b) => a + b.actualConsumedBaseQuantity, 0);
      const totR = builtLines.reduce((a, b) => a + b.remainingBaseQuantity, 0);

      if (input.consumptionId) {
        const target = demoConsumptionLogs.find((c) => c.id === input.consumptionId);
        if (!target) throw new Error('محضر الاستهلاك غير موجود.');
        target.consumptionDate = input.consumptionDate;
        target.mealType = input.mealType;
        target.stockIssueId = iss.id;
        target.stockIssueNumber = iss.issueNumber;
        target.warehouseId = iss.warehouseId;
        target.warehouseNameAr = iss.warehouseNameAr;
        target.supplyRequestId = input.supplyRequestId || null;
        target.mealPlanId = input.mealPlanId || null;
        target.courseId = input.courseId || null;
        target.courseNameAr = crs?.nameAr ?? null;
        target.batchId = input.batchId || null;
        target.batchNameAr = bat?.nameAr ?? null;
        target.traineesFedCount = input.traineesFedCount;
        target.kitchenSupervisorName = input.kitchenSupervisorName.trim();
        target.notes = input.notes?.trim() || null;
        target.status = 'draft';
        target.rejectionReason = null;
        target.totalConsumedBaseQuantity = totC;
        target.totalRemainingBaseQuantity = totR;
        target.lines = builtLines.map((l) => ({...l, consumptionId: target.id}));
        return target.id;
      }

      const id = `demo-ccl-${Date.now()}`;
      const num = `CCL-2026-${String(demoConsumptionLogs.length + 1).padStart(5, '0')}`;
      demoConsumptionLogs.unshift({
        id,
        consumptionNumber: num,
        consumptionDate: input.consumptionDate,
        mealType: input.mealType,
        warehouseId: iss.warehouseId,
        warehouseNameAr: iss.warehouseNameAr,
        stockIssueId: iss.id,
        stockIssueNumber: iss.issueNumber,
        supplyRequestId: input.supplyRequestId || null,
        mealPlanId: input.mealPlanId || null,
        courseId: input.courseId || null,
        courseNameAr: crs?.nameAr ?? null,
        batchId: input.batchId || null,
        batchNameAr: bat?.nameAr ?? null,
        traineesFedCount: input.traineesFedCount,
        kitchenSupervisorName: input.kitchenSupervisorName.trim(),
        notes: input.notes?.trim() || null,
        status: 'draft',
        totalConsumedBaseQuantity: totC,
        totalRemainingBaseQuantity: totR,
        createdBy: actorId,
        createdByName: actorName,
        approvedByName: null,
        rejectionReason: null,
        postedAt: null,
        createdAt: new Date().toISOString(),
        lines: builtLines.map((l) => ({...l, consumptionId: id})),
      });
      return id;
    }

    const supabase = requireLiveClient();
    const mappedLines = input.lines.map((l) => ({
      stock_issue_line_id: l.stockIssueLineId,
      planned_base_quantity: l.plannedBaseQuantity ?? null,
      actual_consumed_quantity: l.actualConsumedQuantity,
      remaining_base_quantity: l.remainingBaseQuantity,
      wastage_base_quantity: l.wastageBaseQuantity,
      notes: l.notes?.trim() || null,
    }));

    if (input.consumptionId) {
      const {error} = await supabase.rpc('update_draft_catering_consumption', {
        p_consumption_id: input.consumptionId,
        p_consumption_date: input.consumptionDate,
        p_meal_type: input.mealType,
        p_stock_issue_id: input.stockIssueId,
        p_supply_request_id: input.supplyRequestId || null,
        p_meal_plan_id: input.mealPlanId || null,
        p_course_id: input.courseId || null,
        p_batch_id: input.batchId || null,
        p_trainees_fed_count: input.traineesFedCount,
        p_kitchen_supervisor_name: input.kitchenSupervisorName.trim(),
        p_notes: input.notes?.trim() || null,
        p_lines: mappedLines,
      });
      if (error) throw new Error(formatPhase24Error(error.message));
      return input.consumptionId;
    }

    const {data, error} = await supabase.rpc('create_draft_catering_consumption', {
      p_consumption_date: input.consumptionDate,
      p_meal_type: input.mealType,
      p_stock_issue_id: input.stockIssueId,
      p_supply_request_id: input.supplyRequestId || null,
      p_meal_plan_id: input.mealPlanId || null,
      p_course_id: input.courseId || null,
      p_batch_id: input.batchId || null,
      p_trainees_fed_count: input.traineesFedCount,
      p_kitchen_supervisor_name: input.kitchenSupervisorName.trim(),
      p_notes: input.notes?.trim() || null,
      p_lines: mappedLines,
    });
    if (error) throw new Error(formatPhase24Error(error.message));
    return String(data);
  },

  async submitConsumptionLog(isDemoMode: boolean, id: string): Promise<void> {
    if (isDemoMode) {
      const c = demoConsumptionLogs.find((x) => x.id === id);
      if (!c) throw new Error('محضر الاستهلاك غير موجود.');
      c.status = 'pending_approval';
      c.rejectionReason = null;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('submit_catering_consumption', {p_consumption_id: id});
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async approveConsumptionLog(
    isDemoMode: boolean,
    id: string,
    actorId: string,
    actorName: string,
  ): Promise<void> {
    if (isDemoMode) {
      const c = demoConsumptionLogs.find((x) => x.id === id);
      if (!c) throw new Error('محضر الاستهلاك غير موجود.');
      if (c.createdBy === actorId) throw new Error('لا يسمح لمنشئ المحضر باعتماده بنفسه (فصل المهام).');
      c.status = 'approved';
      c.approvedByName = actorName;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('approve_catering_consumption', {p_consumption_id: id});
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async rejectConsumptionLog(isDemoMode: boolean, id: string, reason: string): Promise<void> {
    if (!reason.trim()) throw new Error('يجب توضيح سبب الرفض.');
    if (isDemoMode) {
      const c = demoConsumptionLogs.find((x) => x.id === id);
      if (!c) throw new Error('محضر الاستهلاك غير موجود.');
      c.status = 'rejected';
      c.rejectionReason = reason.trim();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('reject_catering_consumption', {
      p_consumption_id: id,
      p_reason: reason.trim(),
    });
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async postConsumptionLog(isDemoMode: boolean, id: string): Promise<void> {
    if (isDemoMode) {
      const c = demoConsumptionLogs.find((x) => x.id === id);
      if (!c) throw new Error('محضر الاستهلاك غير موجود.');
      c.status = 'posted';
      c.postedAt = new Date().toISOString();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('post_catering_consumption', {p_consumption_id: id});
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  // ==========================================================================
  // 6. Vegetables & Fruits: Daily Intake & Quality Sorting
  // ==========================================================================
  async fetchProduceIntakes(isDemoMode: boolean): Promise<ProduceDailyIntake[]> {
    if (isDemoMode) return demoProduceIntakes.map((i) => ({...i, lines: [...i.lines]}));
    const supabase = requireLiveClient();
    const [hdrRes, linesRes] = await Promise.all([
      supabase
        .from('produce_daily_intakes')
        .select('*, warehouses!inner(name_ar), stock_receipts(receipt_number)')
        .order('intake_date', {ascending: false})
        .order('created_at', {ascending: false}),
      supabase
        .from('produce_daily_intake_lines')
        .select(
          '*, items!inner(code, name_ar, base_u:measure_units!base_unit_id(name_ar)), unit:measure_units!unit_id(name_ar)',
        )
        .order('line_no'),
    ]);
    if (hdrRes.error) throw new Error(formatPhase24Error(hdrRes.error.message));
    if (linesRes.error) throw new Error(formatPhase24Error(linesRes.error.message));

    const linesMap = new Map<string, ProduceDailyIntake['lines']>();
    for (const r of (linesRes.data ?? []) as Record<string, unknown>[]) {
      const intakeId = String(r.intake_id);
      const itm = r.items as {code?: string; name_ar?: string; base_u?: {name_ar?: string}} | null;
      const u = r.unit as {name_ar?: string} | null;
      const arr = linesMap.get(intakeId) ?? [];
      arr.push({
        id: String(r.id),
        intakeId,
        lineNo: Number(r.line_no),
        itemId: String(r.item_id),
        itemCode: String(itm?.code ?? ''),
        itemNameAr: String(itm?.name_ar ?? ''),
        unitId: String(r.unit_id),
        unitNameAr: String(u?.name_ar ?? ''),
        baseUnitNameAr: String(itm?.base_u?.name_ar ?? ''),
        qualityGrade: r.quality_grade as ProduceQualityGrade,
        receivedQuantity: Number(r.received_quantity),
        acceptedQuantity: Number(r.accepted_quantity),
        rejectedQuantity: Number(r.rejected_quantity),
        receivedBaseQuantity: Number(r.received_base_quantity),
        acceptedBaseQuantity: Number(r.accepted_base_quantity),
        rejectedBaseQuantity: Number(r.rejected_base_quantity),
        unitCost: r.unit_cost !== null ? Number(r.unit_cost) : null,
        acceptedLineTotal: r.accepted_line_total !== null ? Number(r.accepted_line_total) : null,
        rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
        sortingNotes: r.sorting_notes ? String(r.sorting_notes) : null,
      });
      linesMap.set(intakeId, arr);
    }

    return ((hdrRes.data ?? []) as Record<string, unknown>[]).map((r) => {
      const wh = r.warehouses as {name_ar?: string} | null;
      const rcpt = r.stock_receipts as {receipt_number?: string} | null;
      const id = String(r.id);
      return {
        id,
        intakeNumber: String(r.intake_number),
        intakeDate: String(r.intake_date),
        warehouseId: String(r.warehouse_id),
        warehouseNameAr: String(wh?.name_ar ?? ''),
        supplierName: String(r.supplier_name),
        sourceReference: r.source_reference ? String(r.source_reference) : null,
        inspectorName: String(r.inspector_name),
        notes: r.notes ? String(r.notes) : null,
        status: r.status as Phase24DocStatus,
        totalReceivedBaseQuantity: Number(r.total_received_base_quantity),
        totalAcceptedBaseQuantity: Number(r.total_accepted_base_quantity),
        totalRejectedBaseQuantity: Number(r.total_rejected_base_quantity),
        totalAcceptedCost: r.total_accepted_cost !== null ? Number(r.total_accepted_cost) : null,
        linkedStockReceiptId: r.linked_stock_receipt_id ? String(r.linked_stock_receipt_id) : null,
        linkedStockReceiptNumber: rcpt?.receipt_number ?? null,
        createdBy: String(r.created_by),
        createdByName: String(r.created_by_name ?? ''),
        approvedByName: r.approved_by_name ? String(r.approved_by_name) : null,
        rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
        postedAt: r.posted_at ? String(r.posted_at) : null,
        createdAt: String(r.created_at),
        lines: linesMap.get(id) ?? [],
      };
    });
  },

  async saveProduceIntake(
    isDemoMode: boolean,
    input: SaveProduceIntakeInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      const wh = DEMO_WAREHOUSES.find((w) => w.id === input.warehouseId);
      if (!wh) throw new Error('المستودع غير موجود.');
      const allItems = getDemoAllItems();
      const allUnits = getDemoAllUnits();

      const builtLines = input.lines.map((l, idx) => {
        const itm = allItems.find((i) => i.id === l.itemId);
        const u = allUnits.find((un) => un.id === l.unitId);
        if (!itm || !u) throw new Error('الصنف أو الوحدة غير صالحة.');
        if (Math.abs(l.acceptedQuantity + l.rejectedQuantity - l.receivedQuantity) > 0.0001) {
          throw new Error(`في السطر ${idx + 1}: يجب أن يساوي مجموع المقبول والمرفوض الكمية المستلمة.`);
        }
        if (l.rejectedQuantity > 0 && !l.rejectionReason?.trim()) {
          throw new Error(`في السطر ${idx + 1}: يجب توضيح سبب رفض الكمية المرفوضة.`);
        }
        const recBase = demoConvertToBase(l.itemId, l.unitId, l.receivedQuantity);
        const accBase =
          l.acceptedQuantity === 0 ? 0 : demoConvertToBase(l.itemId, l.unitId, l.acceptedQuantity);
        const rejBase = Math.round((recBase - accBase) * 10000) / 10000;
        const accTotal =
          l.unitCost !== null && l.unitCost !== undefined
            ? Math.round(accBase * l.unitCost * 10000) / 10000
            : null;
        return {
          id: `demo-prvl-${Date.now()}-${idx}`,
          intakeId: input.intakeId ?? '',
          lineNo: idx + 1,
          itemId: itm.id,
          itemCode: itm.code,
          itemNameAr: itm.nameAr,
          unitId: u.id,
          unitNameAr: u.nameAr,
          baseUnitNameAr: itm.baseUnitNameAr,
          qualityGrade: l.qualityGrade,
          receivedQuantity: l.receivedQuantity,
          acceptedQuantity: l.acceptedQuantity,
          rejectedQuantity: l.rejectedQuantity,
          receivedBaseQuantity: recBase,
          acceptedBaseQuantity: accBase,
          rejectedBaseQuantity: rejBase,
          unitCost: l.unitCost,
          acceptedLineTotal: accTotal,
          rejectionReason: l.rejectionReason?.trim() || null,
          sortingNotes: l.sortingNotes?.trim() || null,
        };
      });

      const totRec = builtLines.reduce((a, b) => a + b.receivedBaseQuantity, 0);
      const totAcc = builtLines.reduce((a, b) => a + b.acceptedBaseQuantity, 0);
      const totRej = builtLines.reduce((a, b) => a + b.rejectedBaseQuantity, 0);
      const hasCost = builtLines.some((l) => l.acceptedLineTotal !== null);
      const totCost = hasCost
        ? builtLines.reduce((a, b) => a + (b.acceptedLineTotal ?? 0), 0)
        : null;

      if (input.intakeId) {
        const target = demoProduceIntakes.find((i) => i.id === input.intakeId);
        if (!target) throw new Error('محضر الاستلام والفرز غير موجود.');
        target.intakeDate = input.intakeDate;
        target.warehouseId = wh.id;
        target.warehouseNameAr = wh.nameAr;
        target.supplierName = input.supplierName.trim();
        target.sourceReference = input.sourceReference?.trim() || null;
        target.inspectorName = input.inspectorName.trim();
        target.notes = input.notes?.trim() || null;
        target.status = 'draft';
        target.rejectionReason = null;
        target.totalReceivedBaseQuantity = totRec;
        target.totalAcceptedBaseQuantity = totAcc;
        target.totalRejectedBaseQuantity = totRej;
        target.totalAcceptedCost = totCost;
        target.lines = builtLines.map((l) => ({...l, intakeId: target.id}));
        return target.id;
      }

      const id = `demo-prv-${Date.now()}`;
      const num = `PRV-2026-${String(demoProduceIntakes.length + 1).padStart(5, '0')}`;
      demoProduceIntakes.unshift({
        id,
        intakeNumber: num,
        intakeDate: input.intakeDate,
        warehouseId: wh.id,
        warehouseNameAr: wh.nameAr,
        supplierName: input.supplierName.trim(),
        sourceReference: input.sourceReference?.trim() || null,
        inspectorName: input.inspectorName.trim(),
        notes: input.notes?.trim() || null,
        status: 'draft',
        totalReceivedBaseQuantity: totRec,
        totalAcceptedBaseQuantity: totAcc,
        totalRejectedBaseQuantity: totRej,
        totalAcceptedCost: totCost,
        linkedStockReceiptId: null,
        linkedStockReceiptNumber: null,
        createdBy: actorId,
        createdByName: actorName,
        approvedByName: null,
        rejectionReason: null,
        postedAt: null,
        createdAt: new Date().toISOString(),
        lines: builtLines.map((l) => ({...l, intakeId: id})),
      });
      return id;
    }

    const supabase = requireLiveClient();
    const mappedLines = input.lines.map((l) => ({
      item_id: l.itemId,
      unit_id: l.unitId,
      quality_grade: l.qualityGrade,
      received_quantity: l.receivedQuantity,
      accepted_quantity: l.acceptedQuantity,
      rejected_quantity: l.rejectedQuantity,
      unit_cost: l.unitCost,
      rejection_reason: l.rejectionReason?.trim() || null,
      sorting_notes: l.sortingNotes?.trim() || null,
    }));

    if (input.intakeId) {
      const {error} = await supabase.rpc('update_draft_produce_intake', {
        p_intake_id: input.intakeId,
        p_intake_date: input.intakeDate,
        p_warehouse_id: input.warehouseId,
        p_supplier_name: input.supplierName.trim(),
        p_source_reference: input.sourceReference?.trim() || null,
        p_inspector_name: input.inspectorName.trim(),
        p_notes: input.notes?.trim() || null,
        p_lines: mappedLines,
      });
      if (error) throw new Error(formatPhase24Error(error.message));
      return input.intakeId;
    }

    const {data, error} = await supabase.rpc('create_draft_produce_intake', {
      p_intake_date: input.intakeDate,
      p_warehouse_id: input.warehouseId,
      p_supplier_name: input.supplierName.trim(),
      p_source_reference: input.sourceReference?.trim() || null,
      p_inspector_name: input.inspectorName.trim(),
      p_notes: input.notes?.trim() || null,
      p_lines: mappedLines,
    });
    if (error) throw new Error(formatPhase24Error(error.message));
    return String(data);
  },

  async submitProduceIntake(isDemoMode: boolean, id: string): Promise<void> {
    if (isDemoMode) {
      const x = demoProduceIntakes.find((i) => i.id === id);
      if (!x) throw new Error('المحضر غير موجود.');
      x.status = 'pending_approval';
      x.rejectionReason = null;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('submit_produce_intake', {p_intake_id: id});
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async approveProduceIntake(
    isDemoMode: boolean,
    id: string,
    actorId: string,
    actorName: string,
  ): Promise<void> {
    if (isDemoMode) {
      const x = demoProduceIntakes.find((i) => i.id === id);
      if (!x) throw new Error('المحضر غير موجود.');
      if (x.createdBy === actorId) throw new Error('لا يسمح لمنشئ المحضر باعتماده بنفسه (فصل المهام).');
      x.status = 'approved';
      x.approvedByName = actorName;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('approve_produce_intake', {p_intake_id: id});
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async rejectProduceIntake(isDemoMode: boolean, id: string, reason: string): Promise<void> {
    if (!reason.trim()) throw new Error('يجب توضيح سبب الرفض.');
    if (isDemoMode) {
      const x = demoProduceIntakes.find((i) => i.id === id);
      if (!x) throw new Error('المحضر غير موجود.');
      x.status = 'rejected';
      x.rejectionReason = reason.trim();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('reject_produce_intake', {
      p_intake_id: id,
      p_reason: reason.trim(),
    });
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async postProduceIntake(isDemoMode: boolean, id: string): Promise<string | null> {
    if (isDemoMode) {
      const x = demoProduceIntakes.find((i) => i.id === id);
      if (!x) throw new Error('المحضر غير موجود.');
      if (x.totalAcceptedBaseQuantity > 0) {
        const rcptId = `demo-rcpt-${Date.now()}`;
        x.linkedStockReceiptId = rcptId;
        x.linkedStockReceiptNumber = `RCV-2026-${String(20 + demoProduceIntakes.length).padStart(5, '0')}`;
        for (const l of x.lines) {
          if (l.acceptedBaseQuantity > 0) {
            const ws = demoPhase24Stock.find(
              (s) => s.warehouseId === x.warehouseId && s.itemId === l.itemId,
            );
            if (ws) {
              ws.quantityOnHand = Math.round((ws.quantityOnHand + l.acceptedBaseQuantity) * 10000) / 10000;
              ws.isLowStock = ws.minStockLevel > 0 && ws.quantityOnHand <= ws.minStockLevel;
            }
          }
        }
      }
      x.status = 'posted';
      x.postedAt = new Date().toISOString();
      return x.linkedStockReceiptId;
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('post_produce_intake', {p_intake_id: id});
    if (error) throw new Error(formatPhase24Error(error.message));
    return data ? String(data) : null;
  },

  // ==========================================================================
  // 7. Vegetables & Fruits: Kitchen Distributions
  // ==========================================================================
  async fetchUnallocatedProduceIssues(
    isDemoMode: boolean,
    warehouseId?: string,
  ): Promise<UnallocatedProduceIssueLine[]> {
    if (isDemoMode) {
      const postedIssues = demoPhase24Issues.filter(
        (iss) =>
          iss.status === 'posted' &&
          (!warehouseId || iss.warehouseId === warehouseId) &&
          (iss.departmentCode === 'vegetables' || iss.warehouseId === 'demo-wh-veg'),
      );
      const allocatedMap = new Map<string, number>();
      for (const dist of demoProduceDistributions) {
        if (dist.status === 'posted') {
          for (const ln of dist.lines) {
            allocatedMap.set(
              ln.stockIssueLineId,
              (allocatedMap.get(ln.stockIssueLineId) ?? 0) + ln.distributedBaseQuantity,
            );
          }
        }
      }
      const rows: UnallocatedProduceIssueLine[] = [];
      for (const iss of postedIssues) {
        for (const l of iss.lines) {
          const alloc = allocatedMap.get(l.id) ?? 0;
          const rem = Math.max(0, Math.round((l.issuedQuantity - alloc) * 10000) / 10000);
          if (rem > 0) {
            rows.push({
              stockIssueId: iss.id,
              issueNumber: iss.issueNumber,
              issueDate: iss.issueDate,
              warehouseId: iss.warehouseId,
              warehouseNameAr: iss.warehouseNameAr,
              stockIssueLineId: l.id,
              itemId: l.itemId,
              itemCode: l.itemCode,
              itemNameAr: l.itemNameAr,
              unitId: l.unitId,
              unitNameAr: l.unitNameAr,
              issuedQuantity: l.issuedQuantity,
              allocatedQuantity: alloc,
              remainingToAllocate: rem,
            });
          }
        }
      }
      return rows;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('get_unallocated_produce_issue_lines', {
      p_warehouse_id: warehouseId || null,
    });
    if (error) throw new Error(formatPhase24Error(error.message));
    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      stockIssueId: String(r.stock_issue_id),
      issueNumber: String(r.issue_number),
      issueDate: String(r.issue_date),
      warehouseId: String(r.warehouse_id),
      warehouseNameAr: String(r.warehouse_name_ar),
      stockIssueLineId: String(r.stock_issue_line_id),
      itemId: String(r.item_id),
      itemCode: String(r.item_code),
      itemNameAr: String(r.item_name_ar),
      unitId: String(r.unit_id),
      unitNameAr: String(r.unit_name_ar),
      issuedQuantity: Number(r.issued_quantity),
      allocatedQuantity: Number(r.allocated_quantity),
      remainingToAllocate: Number(r.remaining_to_allocate),
    }));
  },

  async fetchProduceDistributions(isDemoMode: boolean): Promise<ProduceKitchenDistribution[]> {
    if (isDemoMode) return demoProduceDistributions.map((d) => ({...d, lines: [...d.lines]}));
    const supabase = requireLiveClient();
    const [hdrRes, linesRes] = await Promise.all([
      supabase
        .from('produce_kitchen_distributions')
        .select('*, warehouses!inner(name_ar), stock_issues!inner(issue_number)')
        .order('distribution_date', {ascending: false})
        .order('created_at', {ascending: false}),
      supabase
        .from('produce_kitchen_distribution_lines')
        .select(
          '*, items!inner(code, name_ar, base_u:measure_units!base_unit_id(name_ar)), unit:measure_units!unit_id(name_ar)',
        )
        .order('line_no'),
    ]);
    if (hdrRes.error) throw new Error(formatPhase24Error(hdrRes.error.message));
    if (linesRes.error) throw new Error(formatPhase24Error(linesRes.error.message));

    const linesMap = new Map<string, ProduceKitchenDistribution['lines']>();
    for (const r of (linesRes.data ?? []) as Record<string, unknown>[]) {
      const distributionId = String(r.distribution_id);
      const itm = r.items as {code?: string; name_ar?: string; base_u?: {name_ar?: string}} | null;
      const u = r.unit as {name_ar?: string} | null;
      const arr = linesMap.get(distributionId) ?? [];
      arr.push({
        id: String(r.id),
        distributionId,
        lineNo: Number(r.line_no),
        stockIssueLineId: String(r.stock_issue_line_id),
        itemId: String(r.item_id),
        itemCode: String(itm?.code ?? ''),
        itemNameAr: String(itm?.name_ar ?? ''),
        unitId: String(r.unit_id),
        unitNameAr: String(u?.name_ar ?? ''),
        baseUnitNameAr: String(itm?.base_u?.name_ar ?? ''),
        distributedQuantity: Number(r.distributed_quantity),
        distributedBaseQuantity: Number(r.distributed_base_quantity),
        consumedBaseQuantity: Number(r.consumed_base_quantity),
        remainingBaseQuantity: Number(r.remaining_base_quantity),
        notes: r.notes ? String(r.notes) : null,
      });
      linesMap.set(distributionId, arr);
    }

    return ((hdrRes.data ?? []) as Record<string, unknown>[]).map((r) => {
      const wh = r.warehouses as {name_ar?: string} | null;
      const iss = r.stock_issues as {issue_number?: string} | null;
      const id = String(r.id);
      return {
        id,
        distributionNumber: String(r.distribution_number),
        distributionDate: String(r.distribution_date),
        warehouseId: String(r.warehouse_id),
        warehouseNameAr: String(wh?.name_ar ?? ''),
        stockIssueId: String(r.stock_issue_id),
        stockIssueNumber: String(iss?.issue_number ?? ''),
        targetKitchenSection: String(r.target_kitchen_section),
        mealType: r.meal_type as MealType,
        recipientName: String(r.recipient_name),
        notes: r.notes ? String(r.notes) : null,
        status: r.status as Phase24DocStatus,
        totalDistributedBaseQuantity: Number(r.total_distributed_base_quantity),
        totalConsumedBaseQuantity: Number(r.total_consumed_base_quantity),
        createdBy: String(r.created_by),
        createdByName: String(r.created_by_name ?? ''),
        approvedByName: r.approved_by_name ? String(r.approved_by_name) : null,
        rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
        postedAt: r.posted_at ? String(r.posted_at) : null,
        createdAt: String(r.created_at),
        lines: linesMap.get(id) ?? [],
      };
    });
  },

  async saveProduceDistribution(
    isDemoMode: boolean,
    input: SaveProduceDistributionInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      const iss = demoPhase24Issues.find((i) => i.id === input.stockIssueId && i.status === 'posted');
      if (!iss) throw new Error('يجب اختيار سند صرف مخزني مرحّل.');
      const allUnits = getDemoAllUnits();

      const builtLines = input.lines.map((l, idx) => {
        const sil = iss.lines.find((x) => x.id === l.stockIssueLineId);
        if (!sil) throw new Error('سطر الصرف غير تابع لسند الصرف المحدد.');
        const u = allUnits.find((un) => un.id === l.unitId);
        if (!u) throw new Error('الوحدة غير موجودة.');
        const baseQty = demoConvertToBase(sil.itemId, l.unitId, l.distributedQuantity);
        if (l.consumedBaseQuantity + l.remainingBaseQuantity > baseQty) {
          throw new Error('المستهلك والمتبقي يتجاوز الكمية الموزعة.');
        }
        return {
          id: `demo-pkdl-${Date.now()}-${idx}`,
          distributionId: input.distributionId ?? '',
          lineNo: idx + 1,
          stockIssueLineId: sil.id,
          itemId: sil.itemId,
          itemCode: sil.itemCode,
          itemNameAr: sil.itemNameAr,
          unitId: u.id,
          unitNameAr: u.nameAr,
          baseUnitNameAr: sil.unitNameAr,
          distributedQuantity: l.distributedQuantity,
          distributedBaseQuantity: baseQty,
          consumedBaseQuantity: l.consumedBaseQuantity,
          remainingBaseQuantity: l.remainingBaseQuantity,
          notes: l.notes?.trim() || null,
        };
      });
      const totD = builtLines.reduce((a, b) => a + b.distributedBaseQuantity, 0);
      const totC = builtLines.reduce((a, b) => a + b.consumedBaseQuantity, 0);

      if (input.distributionId) {
        const target = demoProduceDistributions.find((d) => d.id === input.distributionId);
        if (!target) throw new Error('محضر التوزيع غير موجود.');
        target.distributionDate = input.distributionDate;
        target.stockIssueId = iss.id;
        target.stockIssueNumber = iss.issueNumber;
        target.warehouseId = iss.warehouseId;
        target.warehouseNameAr = iss.warehouseNameAr;
        target.targetKitchenSection = input.targetKitchenSection.trim();
        target.mealType = input.mealType;
        target.recipientName = input.recipientName.trim();
        target.notes = input.notes?.trim() || null;
        target.status = 'draft';
        target.rejectionReason = null;
        target.totalDistributedBaseQuantity = totD;
        target.totalConsumedBaseQuantity = totC;
        target.lines = builtLines.map((l) => ({...l, distributionId: target.id}));
        return target.id;
      }

      const id = `demo-pkd-${Date.now()}`;
      const num = `PKD-2026-${String(demoProduceDistributions.length + 1).padStart(5, '0')}`;
      demoProduceDistributions.unshift({
        id,
        distributionNumber: num,
        distributionDate: input.distributionDate,
        warehouseId: iss.warehouseId,
        warehouseNameAr: iss.warehouseNameAr,
        stockIssueId: iss.id,
        stockIssueNumber: iss.issueNumber,
        targetKitchenSection: input.targetKitchenSection.trim(),
        mealType: input.mealType,
        recipientName: input.recipientName.trim(),
        notes: input.notes?.trim() || null,
        status: 'draft',
        totalDistributedBaseQuantity: totD,
        totalConsumedBaseQuantity: totC,
        createdBy: actorId,
        createdByName: actorName,
        approvedByName: null,
        rejectionReason: null,
        postedAt: null,
        createdAt: new Date().toISOString(),
        lines: builtLines.map((l) => ({...l, distributionId: id})),
      });
      return id;
    }

    const supabase = requireLiveClient();
    const mappedLines = input.lines.map((l) => ({
      stock_issue_line_id: l.stockIssueLineId,
      unit_id: l.unitId,
      distributed_quantity: l.distributedQuantity,
      consumed_base_quantity: l.consumedBaseQuantity,
      remaining_base_quantity: l.remainingBaseQuantity,
      notes: l.notes?.trim() || null,
    }));

    if (input.distributionId) {
      const {error} = await supabase.rpc('update_draft_produce_distribution', {
        p_distribution_id: input.distributionId,
        p_distribution_date: input.distributionDate,
        p_stock_issue_id: input.stockIssueId,
        p_target_kitchen_section: input.targetKitchenSection.trim(),
        p_meal_type: input.mealType,
        p_recipient_name: input.recipientName.trim(),
        p_notes: input.notes?.trim() || null,
        p_lines: mappedLines,
      });
      if (error) throw new Error(formatPhase24Error(error.message));
      return input.distributionId;
    }

    const {data, error} = await supabase.rpc('create_draft_produce_distribution', {
      p_distribution_date: input.distributionDate,
      p_stock_issue_id: input.stockIssueId,
      p_target_kitchen_section: input.targetKitchenSection.trim(),
      p_meal_type: input.mealType,
      p_recipient_name: input.recipientName.trim(),
      p_notes: input.notes?.trim() || null,
      p_lines: mappedLines,
    });
    if (error) throw new Error(formatPhase24Error(error.message));
    return String(data);
  },

  async submitProduceDistribution(isDemoMode: boolean, id: string): Promise<void> {
    if (isDemoMode) {
      const x = demoProduceDistributions.find((d) => d.id === id);
      if (!x) throw new Error('محضر التوزيع غير موجود.');
      x.status = 'pending_approval';
      x.rejectionReason = null;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('submit_produce_distribution', {p_distribution_id: id});
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async approveProduceDistribution(
    isDemoMode: boolean,
    id: string,
    actorId: string,
    actorName: string,
  ): Promise<void> {
    if (isDemoMode) {
      const x = demoProduceDistributions.find((d) => d.id === id);
      if (!x) throw new Error('محضر التوزيع غير موجود.');
      if (x.createdBy === actorId) throw new Error('لا يسمح لمنشئ المحضر باعتماده بنفسه (فصل المهام).');
      x.status = 'approved';
      x.approvedByName = actorName;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('approve_produce_distribution', {p_distribution_id: id});
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async rejectProduceDistribution(isDemoMode: boolean, id: string, reason: string): Promise<void> {
    if (!reason.trim()) throw new Error('يجب توضيح سبب الرفض.');
    if (isDemoMode) {
      const x = demoProduceDistributions.find((d) => d.id === id);
      if (!x) throw new Error('محضر التوزيع غير موجود.');
      x.status = 'rejected';
      x.rejectionReason = reason.trim();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('reject_produce_distribution', {
      p_distribution_id: id,
      p_reason: reason.trim(),
    });
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async postProduceDistribution(isDemoMode: boolean, id: string): Promise<void> {
    if (isDemoMode) {
      const x = demoProduceDistributions.find((d) => d.id === id);
      if (!x) throw new Error('محضر التوزيع غير موجود.');
      x.status = 'posted';
      x.postedAt = new Date().toISOString();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('post_produce_distribution', {p_distribution_id: id});
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  // ==========================================================================
  // 8. Vegetables & Fruits: Spoilage & Wastage Reports
  // ==========================================================================
  async fetchProduceSpoilageReports(isDemoMode: boolean): Promise<ProduceSpoilageReport[]> {
    if (isDemoMode) return demoProduceSpoilage.map((s) => ({...s, lines: [...s.lines]}));
    const supabase = requireLiveClient();
    const [hdrRes, linesRes] = await Promise.all([
      supabase
        .from('produce_spoilage_reports')
        .select('*, warehouses!inner(name_ar), produce_kitchen_distributions(distribution_number)')
        .order('spoilage_date', {ascending: false})
        .order('created_at', {ascending: false}),
      supabase
        .from('produce_spoilage_lines')
        .select(
          '*, items!inner(code, name_ar, base_u:measure_units!base_unit_id(name_ar)), unit:measure_units!unit_id(name_ar)',
        )
        .order('line_no'),
    ]);
    if (hdrRes.error) throw new Error(formatPhase24Error(hdrRes.error.message));
    if (linesRes.error) throw new Error(formatPhase24Error(linesRes.error.message));

    const linesMap = new Map<string, ProduceSpoilageReport['lines']>();
    for (const r of (linesRes.data ?? []) as Record<string, unknown>[]) {
      const spoilageId = String(r.spoilage_id);
      const itm = r.items as {code?: string; name_ar?: string; base_u?: {name_ar?: string}} | null;
      const u = r.unit as {name_ar?: string} | null;
      const arr = linesMap.get(spoilageId) ?? [];
      arr.push({
        id: String(r.id),
        spoilageId,
        lineNo: Number(r.line_no),
        distributionLineId: r.distribution_line_id ? String(r.distribution_line_id) : null,
        itemId: String(r.item_id),
        itemCode: String(itm?.code ?? ''),
        itemNameAr: String(itm?.name_ar ?? ''),
        unitId: String(r.unit_id),
        unitNameAr: String(u?.name_ar ?? ''),
        baseUnitNameAr: String(itm?.base_u?.name_ar ?? ''),
        quantity: Number(r.quantity),
        baseQuantity: Number(r.base_quantity),
        stockMovementId: r.stock_movement_id ? String(r.stock_movement_id) : null,
        notes: r.notes ? String(r.notes) : null,
      });
      linesMap.set(spoilageId, arr);
    }

    return ((hdrRes.data ?? []) as Record<string, unknown>[]).map((r) => {
      const wh = r.warehouses as {name_ar?: string} | null;
      const dist = r.produce_kitchen_distributions as {distribution_number?: string} | null;
      const id = String(r.id);
      return {
        id,
        spoilageNumber: String(r.spoilage_number),
        spoilageDate: String(r.spoilage_date),
        spoilageScope: r.spoilage_scope as ProduceSpoilageScope,
        warehouseId: String(r.warehouse_id),
        warehouseNameAr: String(wh?.name_ar ?? ''),
        distributionId: r.distribution_id ? String(r.distribution_id) : null,
        distributionNumber: dist?.distribution_number ?? null,
        spoilageCause: r.spoilage_cause as ProduceSpoilageCause,
        causeDetails: String(r.cause_details),
        notes: r.notes ? String(r.notes) : null,
        status: r.status as Phase24DocStatus,
        totalSpoilageBaseQuantity: Number(r.total_spoilage_base_quantity),
        createdBy: String(r.created_by),
        createdByName: String(r.created_by_name ?? ''),
        approvedByName: r.approved_by_name ? String(r.approved_by_name) : null,
        rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
        postedAt: r.posted_at ? String(r.posted_at) : null,
        createdAt: String(r.created_at),
        lines: linesMap.get(id) ?? [],
      };
    });
  },

  async saveProduceSpoilage(
    isDemoMode: boolean,
    input: SaveProduceSpoilageInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      const allItems = getDemoAllItems();
      const allUnits = getDemoAllUnits();
      let whId = input.warehouseId || '';
      let distNo: string | null = null;
      if (input.spoilageScope === 'kitchen_distribution') {
        const dist = demoProduceDistributions.find(
          (d) => d.id === input.distributionId && d.status === 'posted',
        );
        if (!dist) throw new Error('يجب اختيار محضر توزيع مرحّل عند تسجيل هالك المطبخ.');
        whId = dist.warehouseId;
        distNo = dist.distributionNumber;
      }
      const wh = DEMO_WAREHOUSES.find((w) => w.id === whId);
      if (!wh) throw new Error('المستودع غير موجود.');

      const builtLines = input.lines.map((l, idx) => {
        const itm = allItems.find((i) => i.id === l.itemId);
        const u = allUnits.find((un) => un.id === l.unitId);
        if (!itm || !u) throw new Error('الصنف أو الوحدة غير صالحة.');
        const baseQty = demoConvertToBase(itm.id, u.id, l.quantity);
        return {
          id: `demo-pspl-${Date.now()}-${idx}`,
          spoilageId: input.spoilageId ?? '',
          lineNo: idx + 1,
          distributionLineId: l.distributionLineId || null,
          itemId: itm.id,
          itemCode: itm.code,
          itemNameAr: itm.nameAr,
          unitId: u.id,
          unitNameAr: u.nameAr,
          baseUnitNameAr: itm.baseUnitNameAr,
          quantity: l.quantity,
          baseQuantity: baseQty,
          stockMovementId: null,
          notes: l.notes?.trim() || null,
        };
      });
      const totBase = builtLines.reduce((a, b) => a + b.baseQuantity, 0);

      if (input.spoilageId) {
        const target = demoProduceSpoilage.find((s) => s.id === input.spoilageId);
        if (!target) throw new Error('محضر التالف والهالك غير موجود.');
        target.spoilageDate = input.spoilageDate;
        target.spoilageScope = input.spoilageScope;
        target.warehouseId = wh.id;
        target.warehouseNameAr = wh.nameAr;
        target.distributionId = input.spoilageScope === 'kitchen_distribution' ? input.distributionId || null : null;
        target.distributionNumber = distNo;
        target.spoilageCause = input.spoilageCause;
        target.causeDetails = input.causeDetails.trim();
        target.notes = input.notes?.trim() || null;
        target.status = 'draft';
        target.rejectionReason = null;
        target.totalSpoilageBaseQuantity = totBase;
        target.lines = builtLines.map((l) => ({...l, spoilageId: target.id}));
        return target.id;
      }

      const id = `demo-psp-${Date.now()}`;
      const num = `PSP-2026-${String(demoProduceSpoilage.length + 1).padStart(5, '0')}`;
      demoProduceSpoilage.unshift({
        id,
        spoilageNumber: num,
        spoilageDate: input.spoilageDate,
        spoilageScope: input.spoilageScope,
        warehouseId: wh.id,
        warehouseNameAr: wh.nameAr,
        distributionId: input.spoilageScope === 'kitchen_distribution' ? input.distributionId || null : null,
        distributionNumber: distNo,
        spoilageCause: input.spoilageCause,
        causeDetails: input.causeDetails.trim(),
        notes: input.notes?.trim() || null,
        status: 'draft',
        totalSpoilageBaseQuantity: totBase,
        createdBy: actorId,
        createdByName: actorName,
        approvedByName: null,
        rejectionReason: null,
        postedAt: null,
        createdAt: new Date().toISOString(),
        lines: builtLines.map((l) => ({...l, spoilageId: id})),
      });
      return id;
    }

    const supabase = requireLiveClient();
    const mappedLines = input.lines.map((l) => ({
      distribution_line_id: l.distributionLineId || null,
      item_id: l.itemId,
      unit_id: l.unitId,
      quantity: l.quantity,
      notes: l.notes?.trim() || null,
    }));

    if (input.spoilageId) {
      const {error} = await supabase.rpc('update_draft_produce_spoilage', {
        p_spoilage_id: input.spoilageId,
        p_spoilage_date: input.spoilageDate,
        p_spoilage_scope: input.spoilageScope,
        p_warehouse_id: input.warehouseId || null,
        p_distribution_id: input.distributionId || null,
        p_spoilage_cause: input.spoilageCause,
        p_cause_details: input.causeDetails.trim(),
        p_notes: input.notes?.trim() || null,
        p_lines: mappedLines,
      });
      if (error) throw new Error(formatPhase24Error(error.message));
      return input.spoilageId;
    }

    const {data, error} = await supabase.rpc('create_draft_produce_spoilage', {
      p_spoilage_date: input.spoilageDate,
      p_spoilage_scope: input.spoilageScope,
      p_warehouse_id: input.warehouseId || null,
      p_distribution_id: input.distributionId || null,
      p_spoilage_cause: input.spoilageCause,
      p_cause_details: input.causeDetails.trim(),
      p_notes: input.notes?.trim() || null,
      p_lines: mappedLines,
    });
    if (error) throw new Error(formatPhase24Error(error.message));
    return String(data);
  },

  async submitProduceSpoilage(isDemoMode: boolean, id: string): Promise<void> {
    if (isDemoMode) {
      const s = demoProduceSpoilage.find((x) => x.id === id);
      if (!s) throw new Error('المحضر غير موجود.');
      s.status = 'pending_approval';
      s.rejectionReason = null;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('submit_produce_spoilage', {p_spoilage_id: id});
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async approveProduceSpoilage(
    isDemoMode: boolean,
    id: string,
    actorId: string,
    actorName: string,
  ): Promise<void> {
    if (isDemoMode) {
      const s = demoProduceSpoilage.find((x) => x.id === id);
      if (!s) throw new Error('المحضر غير موجود.');
      if (s.createdBy === actorId) throw new Error('لا يسمح لمنشئ المحضر باعتماده بنفسه (فصل المهام).');
      s.status = 'approved';
      s.approvedByName = actorName;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('approve_produce_spoilage', {p_spoilage_id: id});
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async rejectProduceSpoilage(isDemoMode: boolean, id: string, reason: string): Promise<void> {
    if (!reason.trim()) throw new Error('يجب توضيح سبب الرفض.');
    if (isDemoMode) {
      const s = demoProduceSpoilage.find((x) => x.id === id);
      if (!s) throw new Error('المحضر غير موجود.');
      s.status = 'rejected';
      s.rejectionReason = reason.trim();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('reject_produce_spoilage', {
      p_spoilage_id: id,
      p_reason: reason.trim(),
    });
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  async postProduceSpoilage(isDemoMode: boolean, id: string): Promise<void> {
    if (isDemoMode) {
      const s = demoProduceSpoilage.find((x) => x.id === id);
      if (!s) throw new Error('المحضر غير موجود.');
      if (s.spoilageScope === 'warehouse_stock') {
        for (const l of s.lines) {
          const ws = demoPhase24Stock.find(
            (w) => w.warehouseId === s.warehouseId && w.itemId === l.itemId,
          );
          if (!ws || ws.quantityOnHand < l.baseQuantity) {
            throw new Error(`رصيد المستودع للصنف (${l.itemNameAr}) أقل من كمية التلف المسجلة.`);
          }
          ws.quantityOnHand = Math.round((ws.quantityOnHand - l.baseQuantity) * 10000) / 10000;
          ws.isLowStock = ws.minStockLevel > 0 && ws.quantityOnHand <= ws.minStockLevel;
          l.stockMovementId = `demo-mov-spoil-${Date.now()}`;
        }
      }
      s.status = 'posted';
      s.postedAt = new Date().toISOString();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('post_produce_spoilage', {p_spoilage_id: id});
    if (error) throw new Error(formatPhase24Error(error.message));
  },

  // ==========================================================================
  // 9. Reports (with Admin/Accountant Cost Gating in Demo & Live)
  // ==========================================================================
  async fetchCateringReport(
    isDemoMode: boolean,
    filters: Phase24ReportFilters,
    roleCode: RoleCode,
  ): Promise<RptCateringConsumptionRow[]> {
    if (isDemoMode) {
      const canSeeCost = roleCode === 'admin' || roleCode === 'accountant';
      const demoCosts: Record<string, number> = {
        'demo-itm-rice': 9.5,
        'demo-itm-sugar': 4.0,
        'demo-itm-chicken': 14.5,
        'demo-itm-oil': 11.0,
      };
      const map = new Map<string, RptCateringConsumptionRow>();
      const ensure = (itemId: string, itemCode: string, itemNameAr: string, unitNameAr: string) => {
        const cur = map.get(itemId);
        if (cur) return cur;
        const unitCost = canSeeCost ? (demoCosts[itemId] ?? null) : null;
        const row: RptCateringConsumptionRow = {
          itemId,
          itemCode,
          itemNameAr,
          baseUnitNameAr: unitNameAr,
          plannedQuantity: 0,
          requestedQuantity: 0,
          issuedQuantity: 0,
          actualConsumedQuantity: 0,
          kitchenRemainingQuantity: 0,
          kitchenWastageQuantity: 0,
          varianceQuantity: 0,
          latestUnitCost: unitCost,
          estimatedConsumedCost: null,
        };
        map.set(itemId, row);
        return row;
      };

      for (const req of demoSupplyRequests) {
        if (req.status !== 'approved') continue;
        if (filters.warehouseId && req.warehouseId !== filters.warehouseId) continue;
        if (filters.fromDate && req.requestDate < filters.fromDate) continue;
        if (filters.toDate && req.requestDate > filters.toDate) continue;
        for (const l of req.lines) {
          if (filters.itemId && l.itemId !== filters.itemId) continue;
          const row = ensure(l.itemId, l.itemCode, l.itemNameAr, l.baseUnitNameAr);
          row.plannedQuantity += l.plannedBaseQuantity ?? l.requestedBaseQuantity;
          row.requestedQuantity += l.requestedBaseQuantity;
        }
      }

      for (const iss of demoPhase24Issues) {
        if (iss.status !== 'posted' || (iss.departmentCode !== 'catering' && iss.warehouseId !== 'demo-wh-cat')) continue;
        if (filters.warehouseId && iss.warehouseId !== filters.warehouseId) continue;
        if (filters.fromDate && iss.issueDate < filters.fromDate) continue;
        if (filters.toDate && iss.issueDate > filters.toDate) continue;
        for (const l of iss.lines) {
          if (filters.itemId && l.itemId !== filters.itemId) continue;
          const row = ensure(l.itemId, l.itemCode, l.itemNameAr, l.unitNameAr);
          row.issuedQuantity += l.issuedQuantity;
        }
      }

      for (const log of demoConsumptionLogs) {
        if (log.status !== 'posted') continue;
        if (filters.warehouseId && log.warehouseId !== filters.warehouseId) continue;
        if (filters.fromDate && log.consumptionDate < filters.fromDate) continue;
        if (filters.toDate && log.consumptionDate > filters.toDate) continue;
        for (const l of log.lines) {
          if (filters.itemId && l.itemId !== filters.itemId) continue;
          const row = ensure(l.itemId, l.itemCode, l.itemNameAr, l.unitNameAr);
          row.actualConsumedQuantity += l.actualConsumedBaseQuantity;
          row.kitchenRemainingQuantity += l.remainingBaseQuantity;
          row.kitchenWastageQuantity += l.wastageBaseQuantity;
          row.varianceQuantity += l.planVarianceBaseQuantity;
        }
      }

      return Array.from(map.values())
        .map((r) => ({
          ...r,
          estimatedConsumedCost:
            canSeeCost && r.latestUnitCost !== null
              ? Math.round(r.actualConsumedQuantity * r.latestUnitCost * 100) / 100
              : null,
        }))
        .sort((a, b) => a.itemCode.localeCompare(b.itemCode));
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('rpt_catering_consumption_summary', {
      p_warehouse_id: filters.warehouseId || null,
      p_item_id: filters.itemId || null,
      p_from_date: filters.fromDate || null,
      p_to_date: filters.toDate || null,
    });
    if (error) throw new Error(formatPhase24Error(error.message));
    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      itemId: String(r.item_id),
      itemCode: String(r.item_code),
      itemNameAr: String(r.item_name_ar),
      baseUnitNameAr: String(r.base_unit_name_ar),
      plannedQuantity: Number(r.planned_quantity ?? 0),
      requestedQuantity: Number(r.requested_quantity ?? 0),
      issuedQuantity: Number(r.issued_quantity ?? 0),
      actualConsumedQuantity: Number(r.actual_consumed_quantity ?? 0),
      kitchenRemainingQuantity: Number(r.kitchen_remaining_quantity ?? 0),
      kitchenWastageQuantity: Number(r.kitchen_wastage_quantity ?? 0),
      varianceQuantity: Number(r.variance_quantity ?? 0),
      latestUnitCost: r.latest_unit_cost !== null ? Number(r.latest_unit_cost) : null,
      estimatedConsumedCost:
        r.estimated_consumed_cost !== null ? Number(r.estimated_consumed_cost) : null,
    }));
  },

  async fetchProduceReport(
    isDemoMode: boolean,
    filters: Phase24ReportFilters,
    roleCode: RoleCode,
  ): Promise<RptProduceOperationsRow[]> {
    if (isDemoMode) {
      const canSeeCost = roleCode === 'admin' || roleCode === 'accountant';
      const map = new Map<string, RptProduceOperationsRow>();
      const ensure = (itemId: string, itemCode: string, itemNameAr: string, unitNameAr: string) => {
        const cur = map.get(itemId);
        if (cur) return cur;
        const row: RptProduceOperationsRow = {
          itemId,
          itemCode,
          itemNameAr,
          baseUnitNameAr: unitNameAr,
          receivedQuantity: 0,
          acceptedQuantity: 0,
          rejectedQuantity: 0,
          distributedQuantity: 0,
          consumedQuantity: 0,
          warehouseSpoilageQuantity: 0,
          kitchenWastageQuantity: 0,
          currentWarehouseBalance: 0,
          acceptedTotalCost: canSeeCost ? 0 : null,
        };
        map.set(itemId, row);
        return row;
      };

      for (const intake of demoProduceIntakes) {
        if (intake.status !== 'posted') continue;
        if (filters.warehouseId && intake.warehouseId !== filters.warehouseId) continue;
        if (filters.fromDate && intake.intakeDate < filters.fromDate) continue;
        if (filters.toDate && intake.intakeDate > filters.toDate) continue;
        for (const l of intake.lines) {
          if (filters.itemId && l.itemId !== filters.itemId) continue;
          const row = ensure(l.itemId, l.itemCode, l.itemNameAr, l.baseUnitNameAr);
          row.receivedQuantity += l.receivedBaseQuantity;
          row.acceptedQuantity += l.acceptedBaseQuantity;
          row.rejectedQuantity += l.rejectedBaseQuantity;
          if (canSeeCost && l.acceptedLineTotal !== null) {
            row.acceptedTotalCost = (row.acceptedTotalCost ?? 0) + l.acceptedLineTotal;
          }
        }
      }

      for (const dist of demoProduceDistributions) {
        if (dist.status !== 'posted') continue;
        if (filters.warehouseId && dist.warehouseId !== filters.warehouseId) continue;
        if (filters.fromDate && dist.distributionDate < filters.fromDate) continue;
        if (filters.toDate && dist.distributionDate > filters.toDate) continue;
        for (const l of dist.lines) {
          if (filters.itemId && l.itemId !== filters.itemId) continue;
          const row = ensure(l.itemId, l.itemCode, l.itemNameAr, l.baseUnitNameAr);
          row.distributedQuantity += l.distributedBaseQuantity;
          row.consumedQuantity += l.consumedBaseQuantity;
        }
      }

      for (const sp of demoProduceSpoilage) {
        if (sp.status !== 'posted') continue;
        if (filters.warehouseId && sp.warehouseId !== filters.warehouseId) continue;
        if (filters.fromDate && sp.spoilageDate < filters.fromDate) continue;
        if (filters.toDate && sp.spoilageDate > filters.toDate) continue;
        for (const l of sp.lines) {
          if (filters.itemId && l.itemId !== filters.itemId) continue;
          const row = ensure(l.itemId, l.itemCode, l.itemNameAr, l.baseUnitNameAr);
          if (sp.spoilageScope === 'warehouse_stock') row.warehouseSpoilageQuantity += l.baseQuantity;
          else row.kitchenWastageQuantity += l.baseQuantity;
        }
      }

      for (const s of demoPhase24Stock) {
        const isVeg =
          s.warehouseType === 'vegetables' ||
          demoConfigs.some((c) => c.itemId === s.itemId && c.departmentScope === 'vegetables');
        if (!isVeg) continue;
        if (filters.warehouseId && s.warehouseId !== filters.warehouseId) continue;
        if (filters.itemId && s.itemId !== filters.itemId) continue;
        const row = ensure(s.itemId, s.itemCode, s.itemNameAr, s.unitNameAr);
        row.currentWarehouseBalance += s.quantityOnHand;
      }

      return Array.from(map.values()).sort((a, b) => a.itemCode.localeCompare(b.itemCode));
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('rpt_produce_operations_summary', {
      p_warehouse_id: filters.warehouseId || null,
      p_item_id: filters.itemId || null,
      p_from_date: filters.fromDate || null,
      p_to_date: filters.toDate || null,
    });
    if (error) throw new Error(formatPhase24Error(error.message));
    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      itemId: String(r.item_id),
      itemCode: String(r.item_code),
      itemNameAr: String(r.item_name_ar),
      baseUnitNameAr: String(r.base_unit_name_ar),
      receivedQuantity: Number(r.received_quantity ?? 0),
      acceptedQuantity: Number(r.accepted_quantity ?? 0),
      rejectedQuantity: Number(r.rejected_quantity ?? 0),
      distributedQuantity: Number(r.distributed_quantity ?? 0),
      consumedQuantity: Number(r.consumed_quantity ?? 0),
      warehouseSpoilageQuantity: Number(r.warehouse_spoilage_quantity ?? 0),
      kitchenWastageQuantity: Number(r.kitchen_wastage_quantity ?? 0),
      currentWarehouseBalance: Number(r.current_warehouse_balance ?? 0),
      acceptedTotalCost: r.accepted_total_cost !== null ? Number(r.accepted_total_cost) : null,
    }));
  },
};
