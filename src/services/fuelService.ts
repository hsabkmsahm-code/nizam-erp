import {getSupabaseClient, getSupabaseInitState} from '@/src/lib/supabaseClient';
import {
  DEMO_EXTRA_FUEL_ITEMS,
  DEMO_EXTRA_FUEL_STOCK,
  DEMO_EXTRA_FUEL_WAREHOUSES,
  DEMO_FUEL_CONSUMERS,
  DEMO_FUEL_DIP_LOGS,
  DEMO_FUEL_DISPENSING_ORDERS,
  DEMO_FUEL_PUMP_HISTORY,
  DEMO_FUEL_TANKER_RECEIPTS,
  DEMO_FUEL_TANKS,
} from '@/src/services/fuelDemoData';
import {
  DEMO_ITEMS,
  DEMO_MEASURE_UNITS,
  DEMO_WAREHOUSES,
  DEMO_WAREHOUSE_STOCK,
} from '@/src/services/inventoryDemoData';
import type {
  DepartmentCode,
  FuelConsumer,
  FuelConsumerType,
  FuelDispenseMode,
  FuelDispensingLine,
  FuelDispensingOrder,
  FuelDocStatus,
  FuelMeterType,
  FuelPumpEventType,
  FuelPumpMeterHistoryRow,
  FuelTankAlertStatus,
  FuelTankDipLog,
  FuelTankKind,
  FuelTankStatusRow,
  FuelTankerReceipt,
  FuelWorkflowReadiness,
  InventoryItem,
  MeasureUnit,
  RoleCode,
  RptFuelAnomalyRow,
  RptFuelConsumerAnalyticsRow,
  RptFuelTankLedgerRow,
  Warehouse,
  WarehouseStockRow,
} from '@/src/types/erp';

export interface FuelCostCenterOption {
  id: string;
  code: string;
  nameAr: string;
}

export interface FuelSharedReferences {
  warehouses: Warehouse[];
  items: InventoryItem[];
  units: MeasureUnit[];
  costCenters: FuelCostCenterOption[];
  warehouseStock: WarehouseStockRow[];
}

export interface SaveFuelTankInput {
  tankId?: string;
  warehouseId: string;
  tankCode: string;
  nameAr: string;
  fuelItemId: string;
  tankKind: FuelTankKind;
  capacityLiters: number;
  safetyReserveLiters: number;
  warningLevelLiters: number;
  criticalAlertLiters: number;
  initialPumpMeter: number;
  locationNotes?: string;
  isActive: boolean;
}

export interface SaveFuelConsumerInput {
  consumerId?: string;
  consumerCode: string;
  nameAr: string;
  consumerType: FuelConsumerType;
  plateOrSerialNo?: string;
  fuelItemId: string;
  departmentCode?: DepartmentCode | null;
  costCenterId?: string | null;
  meterType: FuelMeterType;
  initialMeterReading?: number | null;
  tankCapacityLiters?: number | null;
  maxSingleFillLiters?: number | null;
  expectedConsumptionRate?: number | null;
  tolerancePercent: number;
  assignedOperatorName?: string;
  notes?: string;
  isActive: boolean;
}

export interface TransferBetweenFuelTanksInput {
  transferDate: string;
  fromTankId: string;
  toTankId: string;
  quantityLiters: number;
  notes?: string;
}

export interface SaveFuelTankerReceiptInput {
  receiptId?: string;
  receiptDate: string;
  fuelTankId: string;
  supplierName: string;
  tankerPlateNo?: string;
  driverName?: string;
  sealNumber?: string;
  deliveryNoteNo?: string;
  quantityLiters: number;
  dipBeforeLiters?: number | null;
  dipAfterLiters?: number | null;
  densityReading?: number | null;
  temperatureC?: number | null;
  notes?: string;
  unitCost?: number | null;
  supplierInvoiceNo?: string;
  costNotes?: string;
}

export interface SetFuelTankerCostInput {
  receiptId: string;
  unitCost: number | null;
  supplierInvoiceNo?: string;
  costNotes?: string;
}

export interface SaveFuelDispensingLineInput {
  consumerId?: string | null;
  recipientName?: string;
  requestedLiters: number;
  dispensedLiters: number;
  currentMeterReading?: number | null;
  isMeterReset?: boolean;
  meterResetReason?: string;
  notes?: string;
}

export interface SaveFuelDispensingOrderInput {
  orderId?: string;
  dispenseDate: string;
  fuelTankId: string;
  dispenseMode: FuelDispenseMode;
  pumpMeterBefore: number;
  pumpMeterAfter: number;
  isPumpMeterReset: boolean;
  pumpResetReason?: string;
  notes?: string;
  lines: SaveFuelDispensingLineInput[];
}

export interface RecordFuelDipLogInput {
  dipDate: string;
  fuelTankId: string;
  dipHeightCm?: number | null;
  measuredLiters: number;
  varianceReason?: string;
  notes?: string;
}

export interface FuelReportFilters {
  tankId?: string;
  consumerType?: string;
  fromDate?: string;
  toDate?: string;
}

// ============================================================================
// Interactive Demo State (Module-scoped deep copies)
// ============================================================================
const demoFuelWarehouses: Warehouse[] = [
  ...DEMO_WAREHOUSES.map((w) => ({...w})),
  ...DEMO_EXTRA_FUEL_WAREHOUSES.map((w) => ({...w})),
];
const demoFuelItems: InventoryItem[] = [
  ...DEMO_ITEMS.map((i) => ({...i})),
  ...DEMO_EXTRA_FUEL_ITEMS.map((i) => ({...i})),
];
const demoFuelStock: WarehouseStockRow[] = [
  ...DEMO_WAREHOUSE_STOCK.map((s) => ({...s})),
  ...DEMO_EXTRA_FUEL_STOCK.map((s) => ({...s})),
];
const demoTanks: FuelTankStatusRow[] = DEMO_FUEL_TANKS.map((t) => ({...t}));
const demoConsumers: FuelConsumer[] = DEMO_FUEL_CONSUMERS.map((c) => ({...c}));
const demoTankerReceipts: FuelTankerReceipt[] = DEMO_FUEL_TANKER_RECEIPTS.map((r) => ({...r}));
const demoDispensingOrders: FuelDispensingOrder[] = DEMO_FUEL_DISPENSING_ORDERS.map((o) => ({
  ...o,
  lines: o.lines.map((l) => ({...l})),
}));
const demoPumpHistory: FuelPumpMeterHistoryRow[] = DEMO_FUEL_PUMP_HISTORY.map((h) => ({...h}));
const demoDipLogs: FuelTankDipLog[] = DEMO_FUEL_DIP_LOGS.map((d) => ({...d}));

let demoReceiptSeq = 3;
let demoOrderSeq = 2;
let demoDipSeq = 3;
let demoStockReceiptSeq = 13;
let demoStockIssueSeq = 19;
let demoStockCountSeq = 5;

function requireLiveClient() {
  const client = getSupabaseClient();
  if (!client) {
    const state = getSupabaseInitState();
    throw new Error(state.errorMessage || 'اتصال النظام بقاعدة البيانات غير مهيأ حالياً.');
  }
  return client;
}

function formatPhase25Error(message: string): string {
  const lower = message.toLowerCase();
  if (
    lower.includes('could not find the table') ||
    lower.includes('does not exist') ||
    lower.includes('schema cache') ||
    lower.includes('could not find the function')
  ) {
    return 'وحدة المحروقات غير مفعلة حالياً في قاعدة البيانات.';
  }
  return message;
}

function numOrNull(val: unknown): number | null {
  return val !== null && val !== undefined && val !== '' ? Number(val) : null;
}

function strOrNull(val: unknown): string | null {
  return val !== null && val !== undefined && String(val) !== '' ? String(val) : null;
}

function computeDemoAlertStatus(
  current: number,
  safetyReserve: number,
  warning: number,
  critical: number,
): FuelTankAlertStatus {
  if (safetyReserve > 0 && current <= safetyReserve) return 'reserve_reached';
  if (current <= critical) return 'critical';
  if (current <= warning) return 'warning';
  return 'healthy';
}

function getDemoTankCurrentStock(warehouseId: string, fuelItemId: string): number {
  const row = demoFuelStock.find((s) => s.warehouseId === warehouseId && s.itemId === fuelItemId);
  return row ? row.quantityOnHand : 0;
}

function adjustDemoTankStock(warehouseId: string, fuelItemId: string, delta: number) {
  const tank = demoTanks.find((t) => t.warehouseId === warehouseId && t.fuelItemId === fuelItemId);
  if (tank && delta > 0 && getDemoTankCurrentStock(warehouseId, fuelItemId) + delta > tank.capacityLiters) {
    throw new Error(
      `الكمية تتجاوز السعة الاستيعابية القصوى لخزان (${tank.tankNameAr}) البالغة ${tank.capacityLiters} لتر.`,
    );
  }
  const existing = demoFuelStock.find((s) => s.warehouseId === warehouseId && s.itemId === fuelItemId);
  if (existing) {
    const next = Math.round((existing.quantityOnHand + delta) * 10000) / 10000;
    if (next < 0) {
      throw new Error('الرصيد المتاح لا يكفي لإتمام العملية.');
    }
    existing.quantityOnHand = next;
    existing.isLowStock = next <= existing.minStockLevel;
    existing.lastMovementAt = new Date().toISOString();
    existing.updatedAt = new Date().toISOString();
  } else {
    if (delta < 0) {
      throw new Error('لا يوجد رصيد متاح في الخزان.');
    }
    const wh = demoFuelWarehouses.find((w) => w.id === warehouseId);
    const itm = demoFuelItems.find((i) => i.id === fuelItemId);
    demoFuelStock.push({
      id: `demo-ws-fuel-${Date.now()}`,
      warehouseId,
      warehouseCode: wh?.code || 'WH-FUEL',
      warehouseNameAr: wh?.nameAr || 'خزان وقود',
      warehouseType: wh?.warehouseType || 'fuel',
      itemId: fuelItemId,
      itemCode: itm?.code || 'FUEL',
      itemNameAr: itm?.nameAr || 'وقود',
      categoryNameAr: itm?.categoryNameAr || 'محروقات وزيوت',
      unitNameAr: itm?.baseUnitNameAr || 'لتر',
      quantityOnHand: Math.round(delta * 10000) / 10000,
      minStockLevel: itm?.minStockLevel || 0,
      isLowStock: delta <= (itm?.minStockLevel || 0),
      lastMovementAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }
}

function hydrateDemoTanks(): FuelTankStatusRow[] {
  return demoTanks
    .map((t) => {
      const currentLiters = getDemoTankCurrentStock(t.warehouseId, t.fuelItemId);
      const fillPercent =
        t.capacityLiters > 0
          ? Math.round(Math.min(Math.max((currentLiters / t.capacityLiters) * 100, 0), 100) * 100) / 100
          : 0;
      const usableLitersAboveReserve = Math.max(
        Math.round((currentLiters - t.safetyReserveLiters) * 10000) / 10000,
        0,
      );
      return {
        ...t,
        currentLiters,
        fillPercent,
        usableLitersAboveReserve,
        alertStatus: computeDemoAlertStatus(
          currentLiters,
          t.safetyReserveLiters,
          t.warningLevelLiters,
          t.criticalAlertLiters,
        ),
      };
    })
    .sort((a, b) => a.tankCode.localeCompare(b.tankCode));
}

function canRoleViewFuelCosts(roleCode?: RoleCode): boolean {
  return roleCode === 'admin' || roleCode === 'accountant';
}

function maskTankerCostForRole(rec: FuelTankerReceipt, roleCode?: RoleCode): FuelTankerReceipt {
  if (canRoleViewFuelCosts(roleCode)) return {...rec};
  return {
    ...rec,
    unitCost: null,
    totalCost: null,
    supplierInvoiceNo: null,
    costNotes: null,
  };
}

export const fuelService = {
  async fetchSharedReferences(isDemoMode: boolean): Promise<FuelSharedReferences> {
    if (isDemoMode) {
      return {
        warehouses: demoFuelWarehouses.map((w) => ({...w})),
        items: demoFuelItems.map((i) => ({...i})),
        units: DEMO_MEASURE_UNITS.map((u) => ({...u})),
        costCenters: [
          {id: 'demo-cc-fuel', code: 'CC-FUEL', nameAr: 'مركز تكلفة المحروقات والآليات'},
          {id: 'demo-cc-gen', code: 'CC-GEN', nameAr: 'مركز تكلفة المولدات والطاقة'},
        ],
        warehouseStock: demoFuelStock.map((s) => ({...s})),
      };
    }

    const supabase = requireLiveClient();
    const [whRes, itmRes, unitRes, wsRes, ccRes] = await Promise.all([
      supabase
        .from('warehouses')
        .select(
          'id, code, name_ar, warehouse_type, parent_id, is_main, manager_id, location_notes, is_active, created_at, updated_at, manager:profiles!warehouses_manager_id_fkey(full_name)',
        )
        .order('code', {ascending: true}),
      supabase
        .from('items')
        .select(
          'id, code, name_ar, description, category_id, base_unit_id, allow_fractional, min_stock_level, has_size, has_variant, attributes_schema, is_active, created_at, updated_at, category:item_categories!items_category_id_fkey(name_ar), unit:measure_units!items_base_unit_id_fkey(code, name_ar)',
        )
        .order('code', {ascending: true}),
      supabase.from('measure_units').select('*').order('code', {ascending: true}),
      supabase
        .from('warehouse_stock')
        .select(
          'id, warehouse_id, item_id, quantity_on_hand, last_movement_at, updated_at, warehouses!inner(code, name_ar, warehouse_type), items!inner(code, name_ar, min_stock_level, category:item_categories(name_ar), unit:measure_units(name_ar))',
        ),
      supabase.from('cost_centers').select('id, code, name_ar').eq('is_active', true).order('code', {ascending: true}),
    ]);

    if (whRes.error) throw new Error(formatPhase25Error(whRes.error.message));
    if (itmRes.error) throw new Error(formatPhase25Error(itmRes.error.message));
    if (unitRes.error) throw new Error(formatPhase25Error(unitRes.error.message));
    if (wsRes.error) throw new Error(formatPhase25Error(wsRes.error.message));

    const warehouses: Warehouse[] = (whRes.data ?? []).map((row: Record<string, unknown>) => {
      const mgr = row.manager as {full_name?: string} | null | undefined;
      return {
        id: String(row.id),
        code: String(row.code),
        nameAr: String(row.name_ar),
        warehouseType: row.warehouse_type as Warehouse['warehouseType'],
        parentId: strOrNull(row.parent_id),
        parentNameAr: null,
        isMain: Boolean(row.is_main),
        managerId: strOrNull(row.manager_id),
        managerName: mgr?.full_name || null,
        locationNotes: strOrNull(row.location_notes),
        isActive: Boolean(row.is_active),
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      };
    });

    const items: InventoryItem[] = (itmRes.data ?? []).map((row: Record<string, unknown>) => {
      const cat = row.category as {name_ar?: string} | null | undefined;
      const unit = row.unit as {code?: string; name_ar?: string} | null | undefined;
      return {
        id: String(row.id),
        code: String(row.code),
        nameAr: String(row.name_ar),
        description: strOrNull(row.description),
        categoryId: String(row.category_id),
        categoryNameAr: cat?.name_ar || '',
        baseUnitId: String(row.base_unit_id),
        baseUnitCode: unit?.code || '',
        baseUnitNameAr: unit?.name_ar || '',
        allowFractional: Boolean(row.allow_fractional),
        minStockLevel: Number(row.min_stock_level || 0),
        hasSize: Boolean(row.has_size),
        hasVariant: Boolean(row.has_variant),
        attributesSchema: (row.attributes_schema as Record<string, unknown>) || {},
        isActive: Boolean(row.is_active),
        usedInMovements: false,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      };
    });

    const units: MeasureUnit[] = (unitRes.data ?? []).map((row: Record<string, unknown>) => ({
      id: String(row.id),
      code: String(row.code),
      nameAr: String(row.name_ar),
      symbol: String(row.symbol),
      allowFractional: Boolean(row.allow_fractional),
      isActive: Boolean(row.is_active),
      createdAt: String(row.created_at),
    }));

    const warehouseStock: WarehouseStockRow[] = (wsRes.data ?? []).map((row: Record<string, unknown>) => {
      const w = row.warehouses as {code?: string; name_ar?: string; warehouse_type?: Warehouse['warehouseType']};
      const i = row.items as {
        code?: string;
        name_ar?: string;
        min_stock_level?: number;
        category?: {name_ar?: string};
        unit?: {name_ar?: string};
      };
      const qty = Number(row.quantity_on_hand || 0);
      const min = Number(i?.min_stock_level || 0);
      return {
        id: String(row.id),
        warehouseId: String(row.warehouse_id),
        warehouseCode: String(w?.code || ''),
        warehouseNameAr: String(w?.name_ar || ''),
        warehouseType: w?.warehouse_type || 'fuel',
        itemId: String(row.item_id),
        itemCode: String(i?.code || ''),
        itemNameAr: String(i?.name_ar || ''),
        categoryNameAr: String(i?.category?.name_ar || ''),
        unitNameAr: String(i?.unit?.name_ar || ''),
        quantityOnHand: qty,
        minStockLevel: min,
        isLowStock: qty <= min,
        lastMovementAt: strOrNull(row.last_movement_at),
        updatedAt: String(row.updated_at),
      };
    });

    const costCenters: FuelCostCenterOption[] =
      ccRes.error || !ccRes.data
        ? []
        : ccRes.data.map((row: Record<string, unknown>) => ({
            id: String(row.id),
            code: String(row.code),
            nameAr: String(row.name_ar),
          }));

    return {warehouses, items, units, costCenters, warehouseStock};
  },

  async fetchWorkflowReadiness(
    isDemoMode: boolean,
    roleCode?: RoleCode,
  ): Promise<FuelWorkflowReadiness> {
    if (isDemoMode) {
      const isAdmin = roleCode === 'admin';
      const isAcc = roleCode === 'accountant';
      const isWh = roleCode === 'warehouse_manager';
      return {
        canCreateTankerReceipt: isAdmin || isWh,
        canApproveTankerReceipt: isAdmin,
        canPostTankerReceipt: isAdmin,
        canCreateDispensing: isAdmin || isWh,
        canApproveDispensing: isAdmin,
        canPostDispensing: isAdmin,
        canViewCosts: isAdmin || isAcc,
        canManageCosts: isAdmin || isAcc,
        otherApproversExist: true,
        otherApproversCount: 1,
      };
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('get_fuel_workflow_readiness');
    if (error) {
      throw new Error(formatPhase25Error(error.message));
    }
    const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
    return {
      canCreateTankerReceipt: Boolean(row?.can_create_tanker_receipt),
      canApproveTankerReceipt: Boolean(row?.can_approve_tanker_receipt),
      canPostTankerReceipt: Boolean(row?.can_post_tanker_receipt),
      canCreateDispensing: Boolean(row?.can_create_dispensing),
      canApproveDispensing: Boolean(row?.can_approve_dispensing),
      canPostDispensing: Boolean(row?.can_post_dispensing),
      canViewCosts: Boolean(row?.can_view_costs),
      canManageCosts: Boolean(row?.can_manage_costs),
      otherApproversExist: Boolean(row?.other_approvers_exist),
      otherApproversCount: Number(row?.other_approvers_count || 0),
    };
  },

  async fetchTanksStatus(isDemoMode: boolean): Promise<FuelTankStatusRow[]> {
    if (isDemoMode) {
      return hydrateDemoTanks();
    }

    const supabase = requireLiveClient();
    const [rpcRes, notesRes] = await Promise.all([
      supabase.rpc('get_fuel_tank_status_and_alerts'),
      supabase.from('fuel_tanks').select('id, location_notes'),
    ]);

    if (rpcRes.error) {
      throw new Error(formatPhase25Error(rpcRes.error.message));
    }

    const notesMap = new Map<string, string | null>();
    if (!notesRes.error && notesRes.data) {
      for (const r of notesRes.data as Record<string, unknown>[]) {
        notesMap.set(String(r.id), strOrNull(r.location_notes));
      }
    }

    return ((rpcRes.data ?? []) as Record<string, unknown>[]).map((row) => {
      const id = String(row.tank_id);
      return {
        tankId: id,
        tankCode: String(row.tank_code),
        tankNameAr: String(row.tank_name_ar),
        warehouseId: String(row.warehouse_id),
        warehouseCode: String(row.warehouse_code),
        fuelItemId: String(row.fuel_item_id),
        fuelItemCode: String(row.fuel_item_code),
        fuelItemNameAr: String(row.fuel_item_name_ar),
        tankKind: row.tank_kind as FuelTankKind,
        capacityLiters: Number(row.capacity_liters || 0),
        currentLiters: Number(row.current_liters || 0),
        fillPercent: Number(row.fill_percent || 0),
        safetyReserveLiters: Number(row.safety_reserve_liters || 0),
        warningLevelLiters: Number(row.warning_level_liters || 0),
        criticalAlertLiters: Number(row.critical_alert_liters || 0),
        usableLitersAboveReserve: Number(row.usable_liters_above_reserve || 0),
        pumpMeterReading: Number(row.pump_meter_reading || 0),
        lastDipLiters: numOrNull(row.last_dip_liters),
        lastDipAt: strOrNull(row.last_dip_at),
        alertStatus: row.alert_status as FuelTankAlertStatus,
        locationNotes: notesMap.get(id) ?? null,
        isActive: Boolean(row.is_active),
      };
    });
  },

  async saveTank(
    isDemoMode: boolean,
    input: SaveFuelTankInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      const wh = demoFuelWarehouses.find((w) => w.id === input.warehouseId);
      if (!wh || wh.warehouseType !== 'fuel') {
        throw new Error('يجب ربط خزان الوقود بمستودع من نوع محروقات (fuel).');
      }
      const item = demoFuelItems.find((i) => i.id === input.fuelItemId);
      if (!item || item.baseUnitCode !== 'LITER') {
        throw new Error('يجب أن تكون الوحدة الأساسية لصنف الوقود باللتر (LITER).');
      }
      if (input.capacityLiters <= 0) {
        throw new Error('السعة الاستيعابية للخزان يجب أن تكون أكبر من الصفر.');
      }
      if (
        input.safetyReserveLiters < 0 ||
        input.criticalAlertLiters < input.safetyReserveLiters ||
        input.warningLevelLiters < input.criticalAlertLiters ||
        input.warningLevelLiters > input.capacityLiters
      ) {
        throw new Error(
          'ترتيب مستويات التنبيه غير منطقي: احتياطي الأمان ≤ الحرج ≤ التحذير ≤ السعة القصوى.',
        );
      }
      const curr = getDemoTankCurrentStock(input.warehouseId, input.fuelItemId);
      if (input.capacityLiters < curr) {
        throw new Error(`لا يمكن جعل سعة الخزان (${input.capacityLiters}) أقل من الرصيد الفعلي الحالي (${curr}).`);
      }

      if (input.tankId) {
        const idx = demoTanks.findIndex((t) => t.tankId === input.tankId);
        if (idx === -1) throw new Error('خزان الوقود المحدد غير موجود.');
        demoTanks[idx] = {
          ...demoTanks[idx],
          tankCode: input.tankCode.trim(),
          tankNameAr: input.nameAr.trim(),
          fuelItemId: item.id,
          fuelItemCode: item.code,
          fuelItemNameAr: item.nameAr,
          tankKind: input.tankKind,
          capacityLiters: input.capacityLiters,
          safetyReserveLiters: input.safetyReserveLiters,
          warningLevelLiters: input.warningLevelLiters,
          criticalAlertLiters: input.criticalAlertLiters,
          locationNotes: input.locationNotes?.trim() || null,
          isActive: input.isActive,
        };
        return demoTanks[idx].tankId;
      }

      if (demoTanks.some((t) => t.warehouseId === input.warehouseId)) {
        throw new Error('هذا المستودع مرتبط بخزان وقود آخر بالفعل.');
      }
      if (demoTanks.some((t) => t.tankCode.toLowerCase() === input.tankCode.trim().toLowerCase())) {
        throw new Error('كود الخزان مستخدم مسبقاً.');
      }

      const id = `demo-tank-${Date.now()}`;
      demoTanks.push({
        tankId: id,
        tankCode: input.tankCode.trim(),
        tankNameAr: input.nameAr.trim(),
        warehouseId: wh.id,
        warehouseCode: wh.code,
        fuelItemId: item.id,
        fuelItemCode: item.code,
        fuelItemNameAr: item.nameAr,
        tankKind: input.tankKind,
        capacityLiters: input.capacityLiters,
        currentLiters: curr,
        fillPercent: 0,
        safetyReserveLiters: input.safetyReserveLiters,
        warningLevelLiters: input.warningLevelLiters,
        criticalAlertLiters: input.criticalAlertLiters,
        usableLitersAboveReserve: Math.max(curr - input.safetyReserveLiters, 0),
        pumpMeterReading: input.initialPumpMeter || 0,
        lastDipLiters: null,
        lastDipAt: null,
        alertStatus: 'healthy',
        locationNotes: input.locationNotes?.trim() || null,
        isActive: input.isActive,
      });
      demoPumpHistory.unshift({
        id: `demo-pmh-${Date.now()}`,
        fuelTankId: id,
        tankCode: input.tankCode.trim(),
        tankNameAr: input.nameAr.trim(),
        dispensingOrderId: null,
        orderNumber: null,
        eventType: 'initial',
        readingBefore: input.initialPumpMeter || 0,
        readingAfter: input.initialPumpMeter || 0,
        deltaLiters: 0,
        reason: 'القراءة الافتتاحية لعداد مضخة الخزان عند التأسيس',
        recordedByName: actorName || actorId,
        recordedAt: new Date().toISOString(),
      });
      return id;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('save_fuel_tank', {
      p_tank_id: input.tankId ?? null,
      p_warehouse_id: input.warehouseId,
      p_tank_code: input.tankCode.trim(),
      p_name_ar: input.nameAr.trim(),
      p_fuel_item_id: input.fuelItemId,
      p_tank_kind: input.tankKind,
      p_capacity_liters: input.capacityLiters,
      p_safety_reserve_liters: input.safetyReserveLiters,
      p_warning_level_liters: input.warningLevelLiters,
      p_critical_alert_liters: input.criticalAlertLiters,
      p_initial_pump_meter: input.initialPumpMeter,
      p_location_notes: input.locationNotes?.trim() || null,
      p_is_active: input.isActive,
    });
    if (error) throw new Error(formatPhase25Error(error.message));
    return String(data);
  },

  async transferBetweenTanks(
    isDemoMode: boolean,
    input: TransferBetweenFuelTanksInput,
  ): Promise<string> {
    if (isDemoMode) {
      const tanks = hydrateDemoTanks();
      const fromTank = tanks.find((t) => t.tankId === input.fromTankId);
      const toTank = tanks.find((t) => t.tankId === input.toTankId);
      if (!fromTank || !toTank || fromTank.tankId === toTank.tankId) {
        throw new Error('يجب اختيار خزانين مختلفين نشطين.');
      }
      if (!fromTank.isActive || !toTank.isActive) {
        throw new Error('لا يمكن التحويل من أو إلى خزان موقوف.');
      }
      if (fromTank.fuelItemId !== toTank.fuelItemId) {
        throw new Error('لا يمكن التحويل بين خزانين يحملان نوعي وقود مختلفين.');
      }
      if (input.quantityLiters <= 0) {
        throw new Error('كمية التحويل يجب أن تكون أكبر من الصفر.');
      }
      if (fromTank.currentLiters < input.quantityLiters) {
        throw new Error(`الرصيد المتاح في الخزان المصدر (${fromTank.currentLiters} لتر) غير كافٍ.`);
      }
      if (toTank.currentLiters + input.quantityLiters > toTank.capacityLiters) {
        throw new Error(
          `كمية التحويل تتجاوز السعة الاستيعابية القصوى للخزان الوجهة (${toTank.capacityLiters} لتر).`,
        );
      }
      // Demo: create instant preview feedback ID (in live DB this creates a draft stock_transfer)
      return `demo-trf-${Date.now()}`;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('transfer_between_fuel_tanks', {
      p_transfer_date: input.transferDate,
      p_from_tank_id: input.fromTankId,
      p_to_tank_id: input.toTankId,
      p_quantity_liters: input.quantityLiters,
      p_notes: input.notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase25Error(error.message));
    return String(data);
  },

  async fetchConsumers(isDemoMode: boolean): Promise<FuelConsumer[]> {
    if (isDemoMode) {
      return demoConsumers.map((c) => ({...c}));
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('fuel_consumers')
      .select('*, items!inner(name_ar)')
      .order('consumer_code', {ascending: true});

    if (error) throw new Error(formatPhase25Error(error.message));

    return (data ?? []).map((row: Record<string, unknown>) => {
      const itm = row.items as {name_ar?: string} | null | undefined;
      return {
        id: String(row.id),
        consumerCode: String(row.consumer_code),
        nameAr: String(row.name_ar),
        consumerType: row.consumer_type as FuelConsumerType,
        plateOrSerialNo: strOrNull(row.plate_or_serial_no),
        fuelItemId: String(row.fuel_item_id),
        fuelItemNameAr: String(itm?.name_ar || ''),
        departmentCode: (strOrNull(row.department_code) as DepartmentCode | null) ?? null,
        costCenterId: strOrNull(row.cost_center_id),
        meterType: row.meter_type as FuelMeterType,
        lastMeterReading: numOrNull(row.last_meter_reading),
        lastDispensedAt: strOrNull(row.last_dispensed_at),
        tankCapacityLiters: numOrNull(row.tank_capacity_liters),
        maxSingleFillLiters: numOrNull(row.max_single_fill_liters),
        expectedConsumptionRate: numOrNull(row.expected_consumption_rate),
        tolerancePercent: Number(row.tolerance_percent ?? 25),
        assignedOperatorName: strOrNull(row.assigned_operator_name),
        notes: strOrNull(row.notes),
        isActive: Boolean(row.is_active),
        createdAt: String(row.created_at),
      };
    });
  },

  async saveConsumer(isDemoMode: boolean, input: SaveFuelConsumerInput): Promise<string> {
    if (isDemoMode) {
      const item = demoFuelItems.find((i) => i.id === input.fuelItemId);
      if (!item || item.baseUnitCode !== 'LITER') {
        throw new Error('يجب اختيار صنف وقود وحدته الأساسية باللتر.');
      }
      if (input.consumerId) {
        const idx = demoConsumers.findIndex((c) => c.id === input.consumerId);
        if (idx === -1) throw new Error('الآلية أو المولد غير موجود.');
        demoConsumers[idx] = {
          ...demoConsumers[idx],
          consumerCode: input.consumerCode.trim(),
          nameAr: input.nameAr.trim(),
          consumerType: input.consumerType,
          plateOrSerialNo: input.plateOrSerialNo?.trim() || null,
          fuelItemId: item.id,
          fuelItemNameAr: item.nameAr,
          departmentCode: input.departmentCode ?? null,
          costCenterId: input.costCenterId ?? null,
          meterType: input.meterType,
          tankCapacityLiters: input.tankCapacityLiters ?? null,
          maxSingleFillLiters: input.maxSingleFillLiters ?? null,
          expectedConsumptionRate: input.expectedConsumptionRate ?? null,
          tolerancePercent: input.tolerancePercent,
          assignedOperatorName: input.assignedOperatorName?.trim() || null,
          notes: input.notes?.trim() || null,
          isActive: input.isActive,
        };
        return demoConsumers[idx].id;
      }

      if (demoConsumers.some((c) => c.consumerCode.toLowerCase() === input.consumerCode.trim().toLowerCase())) {
        throw new Error('كود المستهلك مسجل مسبقاً.');
      }

      const id = `demo-cons-${Date.now()}`;
      demoConsumers.push({
        id,
        consumerCode: input.consumerCode.trim(),
        nameAr: input.nameAr.trim(),
        consumerType: input.consumerType,
        plateOrSerialNo: input.plateOrSerialNo?.trim() || null,
        fuelItemId: item.id,
        fuelItemNameAr: item.nameAr,
        departmentCode: input.departmentCode ?? null,
        costCenterId: input.costCenterId ?? null,
        meterType: input.meterType,
        lastMeterReading: input.initialMeterReading ?? null,
        lastDispensedAt: null,
        tankCapacityLiters: input.tankCapacityLiters ?? null,
        maxSingleFillLiters: input.maxSingleFillLiters ?? null,
        expectedConsumptionRate: input.expectedConsumptionRate ?? null,
        tolerancePercent: input.tolerancePercent,
        assignedOperatorName: input.assignedOperatorName?.trim() || null,
        notes: input.notes?.trim() || null,
        isActive: input.isActive,
        createdAt: new Date().toISOString(),
      });
      return id;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('save_fuel_consumer', {
      p_consumer_id: input.consumerId ?? null,
      p_consumer_code: input.consumerCode.trim(),
      p_name_ar: input.nameAr.trim(),
      p_consumer_type: input.consumerType,
      p_plate_or_serial_no: input.plateOrSerialNo?.trim() || null,
      p_fuel_item_id: input.fuelItemId,
      p_department_code: input.departmentCode || null,
      p_cost_center_id: input.costCenterId || null,
      p_meter_type: input.meterType,
      p_initial_meter_reading: input.initialMeterReading ?? null,
      p_tank_capacity_liters: input.tankCapacityLiters ?? null,
      p_max_single_fill_liters: input.maxSingleFillLiters ?? null,
      p_expected_consumption_rate: input.expectedConsumptionRate ?? null,
      p_tolerance_percent: input.tolerancePercent,
      p_assigned_operator_name: input.assignedOperatorName?.trim() || null,
      p_notes: input.notes?.trim() || null,
      p_is_active: input.isActive,
    });
    if (error) throw new Error(formatPhase25Error(error.message));
    return String(data);
  },

  async fetchTankerReceipts(
    isDemoMode: boolean,
    roleCode?: RoleCode,
    statusFilter?: string,
  ): Promise<FuelTankerReceipt[]> {
    if (isDemoMode) {
      return demoTankerReceipts
        .filter((r) => !statusFilter || statusFilter === 'all' || r.status === statusFilter)
        .map((r) => maskTankerCostForRole(r, roleCode))
        .sort((a, b) => (a.receiptDate < b.receiptDate ? 1 : -1));
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('list_fuel_tanker_receipts_with_costs', {
      p_status: statusFilter && statusFilter !== 'all' ? statusFilter : null,
    });
    if (error) throw new Error(formatPhase25Error(error.message));

    return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id),
      receiptNumber: String(row.receipt_number),
      receiptDate: String(row.receipt_date),
      fuelTankId: String(row.fuel_tank_id),
      tankCode: String(row.tank_code),
      tankNameAr: String(row.tank_name_ar),
      fuelItemId: String(row.fuel_item_id),
      fuelItemNameAr: String(row.fuel_item_name_ar),
      supplierName: String(row.supplier_name),
      tankerPlateNo: strOrNull(row.tanker_plate_no),
      driverName: strOrNull(row.driver_name),
      sealNumber: strOrNull(row.seal_number),
      deliveryNoteNo: strOrNull(row.delivery_note_no),
      quantityLiters: Number(row.quantity_liters || 0),
      dipBeforeLiters: numOrNull(row.dip_before_liters),
      dipAfterLiters: numOrNull(row.dip_after_liters),
      densityReading: numOrNull(row.density_reading),
      temperatureC: numOrNull(row.temperature_c),
      notes: strOrNull(row.notes),
      status: row.status as FuelDocStatus,
      linkedStockReceiptId: strOrNull(row.linked_stock_receipt_id),
      linkedStockReceiptNumber: strOrNull(row.linked_stock_receipt_number),
      createdBy: String(row.created_by),
      createdByName: String(row.created_by_name),
      approvedByName: strOrNull(row.approved_by_name),
      rejectionReason: strOrNull(row.rejection_reason),
      postedAt: strOrNull(row.posted_at),
      createdAt: String(row.created_at),
      unitCost: numOrNull(row.unit_cost),
      totalCost: numOrNull(row.total_cost),
      supplierInvoiceNo: strOrNull(row.supplier_invoice_no),
      costNotes: strOrNull(row.cost_notes),
    }));
  },

  async saveTankerReceipt(
    isDemoMode: boolean,
    input: SaveFuelTankerReceiptInput,
    actorId: string,
    actorName: string,
    roleCode?: RoleCode,
  ): Promise<string> {
    if (isDemoMode) {
      const tank = hydrateDemoTanks().find((t) => t.tankId === input.fuelTankId);
      if (!tank || !tank.isActive) {
        throw new Error('خزان الوقود المحدد غير موجود أو موقوف.');
      }
      if (input.quantityLiters <= 0) {
        throw new Error('الكمية المستلمة باللتر يجب أن تكون أكبر من الصفر.');
      }
      if (tank.currentLiters + input.quantityLiters > tank.capacityLiters) {
        throw new Error(
          `الكمية المطلوب استلامها (${input.quantityLiters} لتر) مع الرصيد الحالي (${tank.currentLiters} لتر) تتجاوز سعة الخزان القصوى (${tank.capacityLiters} لتر).`,
        );
      }
      if (input.unitCost !== undefined && input.unitCost !== null && !canRoleViewFuelCosts(roleCode)) {
        throw new Error('غير مصرح لك بإدخال أسعار أو تكاليف المحروقات.');
      }

      const unitCost = canRoleViewFuelCosts(roleCode) ? input.unitCost ?? null : null;
      const totalCost =
        unitCost !== null ? Math.round(input.quantityLiters * unitCost * 10000) / 10000 : null;

      if (input.receiptId) {
        const idx = demoTankerReceipts.findIndex((r) => r.id === input.receiptId);
        if (idx === -1) throw new Error('محضر استلام الصهريج غير موجود.');
        const cur = demoTankerReceipts[idx];
        if (cur.status !== 'draft' && cur.status !== 'rejected') {
          throw new Error('لا يمكن تعديل محضر استلام بعد إرساله للاعتماد أو ترحيله.');
        }
        demoTankerReceipts[idx] = {
          ...cur,
          receiptDate: input.receiptDate,
          fuelTankId: tank.tankId,
          tankCode: tank.tankCode,
          tankNameAr: tank.tankNameAr,
          fuelItemId: tank.fuelItemId,
          fuelItemNameAr: tank.fuelItemNameAr,
          supplierName: input.supplierName.trim(),
          tankerPlateNo: input.tankerPlateNo?.trim() || null,
          driverName: input.driverName?.trim() || null,
          sealNumber: input.sealNumber?.trim() || null,
          deliveryNoteNo: input.deliveryNoteNo?.trim() || null,
          quantityLiters: input.quantityLiters,
          dipBeforeLiters: input.dipBeforeLiters ?? null,
          dipAfterLiters: input.dipAfterLiters ?? null,
          densityReading: input.densityReading ?? null,
          temperatureC: input.temperatureC ?? null,
          notes: input.notes?.trim() || null,
          status: 'draft',
          rejectionReason: null,
          unitCost: unitCost !== null ? unitCost : cur.unitCost,
          totalCost:
            unitCost !== null
              ? totalCost
              : cur.unitCost !== null
                ? Math.round(input.quantityLiters * cur.unitCost * 10000) / 10000
                : null,
          supplierInvoiceNo: canRoleViewFuelCosts(roleCode)
            ? input.supplierInvoiceNo?.trim() || cur.supplierInvoiceNo
            : cur.supplierInvoiceNo,
          costNotes: canRoleViewFuelCosts(roleCode)
            ? input.costNotes?.trim() || cur.costNotes
            : cur.costNotes,
        };
        return cur.id;
      }

      const num = `FTK-${input.receiptDate.slice(0, 4)}-${String(demoReceiptSeq++).padStart(5, '0')}`;
      const id = `demo-ftr-${Date.now()}`;
      demoTankerReceipts.unshift({
        id,
        receiptNumber: num,
        receiptDate: input.receiptDate,
        fuelTankId: tank.tankId,
        tankCode: tank.tankCode,
        tankNameAr: tank.tankNameAr,
        fuelItemId: tank.fuelItemId,
        fuelItemNameAr: tank.fuelItemNameAr,
        supplierName: input.supplierName.trim(),
        tankerPlateNo: input.tankerPlateNo?.trim() || null,
        driverName: input.driverName?.trim() || null,
        sealNumber: input.sealNumber?.trim() || null,
        deliveryNoteNo: input.deliveryNoteNo?.trim() || null,
        quantityLiters: input.quantityLiters,
        dipBeforeLiters: input.dipBeforeLiters ?? null,
        dipAfterLiters: input.dipAfterLiters ?? null,
        densityReading: input.densityReading ?? null,
        temperatureC: input.temperatureC ?? null,
        notes: input.notes?.trim() || null,
        status: 'draft',
        linkedStockReceiptId: null,
        linkedStockReceiptNumber: null,
        createdBy: actorId,
        createdByName: actorName,
        approvedByName: null,
        rejectionReason: null,
        postedAt: null,
        createdAt: new Date().toISOString(),
        unitCost,
        totalCost,
        supplierInvoiceNo: canRoleViewFuelCosts(roleCode) ? input.supplierInvoiceNo?.trim() || null : null,
        costNotes: canRoleViewFuelCosts(roleCode) ? input.costNotes?.trim() || null : null,
      });
      return id;
    }

    const supabase = requireLiveClient();
    const rpcName = input.receiptId ? 'update_draft_fuel_tanker_receipt' : 'create_draft_fuel_tanker_receipt';
    const payload: Record<string, unknown> = {
      p_receipt_date: input.receiptDate,
      p_fuel_tank_id: input.fuelTankId,
      p_supplier_name: input.supplierName.trim(),
      p_tanker_plate_no: input.tankerPlateNo?.trim() || null,
      p_driver_name: input.driverName?.trim() || null,
      p_seal_number: input.sealNumber?.trim() || null,
      p_delivery_note_no: input.deliveryNoteNo?.trim() || null,
      p_quantity_liters: input.quantityLiters,
      p_dip_before_liters: input.dipBeforeLiters ?? null,
      p_dip_after_liters: input.dipAfterLiters ?? null,
      p_density_reading: input.densityReading ?? null,
      p_temperature_c: input.temperatureC ?? null,
      p_notes: input.notes?.trim() || null,
      p_unit_cost: input.unitCost ?? null,
      p_supplier_invoice_no: input.supplierInvoiceNo?.trim() || null,
      p_cost_notes: input.costNotes?.trim() || null,
    };
    if (input.receiptId) payload.p_receipt_id = input.receiptId;

    const {data, error} = await supabase.rpc(rpcName, payload);
    if (error) throw new Error(formatPhase25Error(error.message));
    return String(data);
  },

  async setTankerReceiptCost(
    isDemoMode: boolean,
    input: SetFuelTankerCostInput,
    roleCode?: RoleCode,
  ): Promise<void> {
    if (isDemoMode) {
      if (!canRoleViewFuelCosts(roleCode)) {
        throw new Error('غير مصرح لك بتسجيل أو تعديل تكاليف وفواتير المحروقات.');
      }
      const rec = demoTankerReceipts.find((r) => r.id === input.receiptId);
      if (!rec) throw new Error('محضر استلام الصهريج غير موجود.');
      if (input.unitCost !== null && input.unitCost < 0) {
        throw new Error('سعر اللتر لا يمكن أن يكون سالباً.');
      }
      rec.unitCost = input.unitCost;
      rec.totalCost =
        input.unitCost !== null ? Math.round(rec.quantityLiters * input.unitCost * 10000) / 10000 : null;
      rec.supplierInvoiceNo = input.supplierInvoiceNo?.trim() || null;
      rec.costNotes = input.costNotes?.trim() || null;
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('set_fuel_tanker_receipt_cost', {
      p_receipt_id: input.receiptId,
      p_unit_cost: input.unitCost,
      p_supplier_invoice_no: input.supplierInvoiceNo?.trim() || null,
      p_cost_notes: input.costNotes?.trim() || null,
    });
    if (error) throw new Error(formatPhase25Error(error.message));
  },

  async submitTankerReceipt(isDemoMode: boolean, receiptId: string, notes?: string): Promise<void> {
    if (isDemoMode) {
      const rec = demoTankerReceipts.find((r) => r.id === receiptId);
      if (!rec) throw new Error('محضر استلام الصهريج غير موجود.');
      if (rec.status !== 'draft' && rec.status !== 'rejected') {
        throw new Error('يمكن إرسال المحضر للاعتماد من حالة مسودة أو مرفوض فقط.');
      }
      rec.status = 'pending_approval';
      rec.rejectionReason = null;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('submit_fuel_tanker_receipt', {
      p_receipt_id: receiptId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase25Error(error.message));
  },

  async approveTankerReceipt(
    isDemoMode: boolean,
    receiptId: string,
    actorId: string,
    actorName: string,
    notes?: string,
  ): Promise<void> {
    if (isDemoMode) {
      const rec = demoTankerReceipts.find((r) => r.id === receiptId);
      if (!rec) throw new Error('محضر استلام الصهريج غير موجود.');
      if (rec.status !== 'pending_approval') {
        throw new Error('يمكن اعتماد المحاضر المرسلة للاعتماد فقط.');
      }
      if (rec.createdBy === actorId) {
        throw new Error('لا يسمح لمنشئ محضر الاستلام باعتماده بنفسه (فصل المهام).');
      }
      rec.status = 'approved';
      rec.approvedByName = actorName;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('approve_fuel_tanker_receipt', {
      p_receipt_id: receiptId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase25Error(error.message));
  },

  async rejectTankerReceipt(isDemoMode: boolean, receiptId: string, reason: string): Promise<void> {
    if (!reason.trim()) throw new Error('يجب توضيح سبب الرفض.');
    if (isDemoMode) {
      const rec = demoTankerReceipts.find((r) => r.id === receiptId);
      if (!rec) throw new Error('محضر استلام الصهريج غير موجود.');
      rec.status = 'rejected';
      rec.rejectionReason = reason.trim();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('reject_fuel_tanker_receipt', {
      p_receipt_id: receiptId,
      p_reason: reason.trim(),
    });
    if (error) throw new Error(formatPhase25Error(error.message));
  },

  async postTankerReceipt(
    isDemoMode: boolean,
    receiptId: string,
    actorId: string,
    notes?: string,
  ): Promise<string> {
    if (isDemoMode) {
      const rec = demoTankerReceipts.find((r) => r.id === receiptId);
      if (!rec) throw new Error('محضر استلام الصهريج غير موجود.');
      if (rec.status === 'posted') throw new Error('تم ترحيل محضر الاستلام مسبقاً.');
      if (rec.status !== 'approved') throw new Error('لا يمكن ترحيل محضر غير معتمد.');
      if (rec.createdBy === actorId) {
        throw new Error('لا يسمح لمنشئ محضر الاستلام بترحيله بنفسه (فصل المهام).');
      }
      const tank = hydrateDemoTanks().find((t) => t.tankId === rec.fuelTankId);
      if (!tank || !tank.isActive) throw new Error('الخزان غير موجود أو موقوف.');
      adjustDemoTankStock(tank.warehouseId, rec.fuelItemId, rec.quantityLiters);
      const srId = `demo-sr-fuel-${Date.now()}`;
      rec.status = 'posted';
      rec.linkedStockReceiptId = srId;
      rec.linkedStockReceiptNumber = `RCV-2026-${String(demoStockReceiptSeq++).padStart(5, '0')}`;
      rec.postedAt = new Date().toISOString();
      return srId;
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('post_fuel_tanker_receipt', {
      p_receipt_id: receiptId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase25Error(error.message));
    return String(data);
  },

  async fetchDispensingOrders(isDemoMode: boolean, statusFilter?: string): Promise<FuelDispensingOrder[]> {
    if (isDemoMode) {
      return demoDispensingOrders
        .filter((o) => !statusFilter || statusFilter === 'all' || o.status === statusFilter)
        .map((o) => ({...o, lines: o.lines.map((l) => ({...l}))}))
        .sort((a, b) => (a.dispenseDate < b.dispenseDate ? 1 : -1));
    }

    const supabase = requireLiveClient();
    let query = supabase
      .from('fuel_dispensing_orders')
      .select(
        '*, fuel_tanks!inner(tank_code, name_ar), items!inner(name_ar), stock_issues(issue_number), fuel_dispensing_lines(*, fuel_consumers(consumer_code, name_ar, consumer_type, meter_type))',
      )
      .order('dispense_date', {ascending: false})
      .order('created_at', {ascending: false});

    if (statusFilter && statusFilter !== 'all') {
      query = query.eq('status', statusFilter);
    }

    const {data, error} = await query;
    if (error) throw new Error(formatPhase25Error(error.message));

    return (data ?? []).map((row: Record<string, unknown>) => {
      const tnk = row.fuel_tanks as {tank_code?: string; name_ar?: string} | null | undefined;
      const itm = row.items as {name_ar?: string} | null | undefined;
      const iss = row.stock_issues as {issue_number?: string} | null | undefined;
      const rawLines = (row.fuel_dispensing_lines as Record<string, unknown>[] | undefined) ?? [];
      const lines: FuelDispensingLine[] = rawLines
        .map((l) => {
          const cons = l.fuel_consumers as
            | {
                consumer_code?: string;
                name_ar?: string;
                consumer_type?: FuelConsumerType;
                meter_type?: FuelMeterType;
              }
            | null
            | undefined;
          return {
            id: String(l.id),
            orderId: String(l.order_id),
            lineNo: Number(l.line_no),
            consumerId: strOrNull(l.consumer_id),
            consumerCode: cons?.consumer_code ?? null,
            consumerNameAr: cons?.name_ar ?? null,
            consumerType: cons?.consumer_type ?? null,
            meterType: cons?.meter_type ?? null,
            recipientName: String(l.recipient_name),
            requestedLiters: Number(l.requested_liters || 0),
            dispensedLiters: Number(l.dispensed_liters || 0),
            previousMeterReading: numOrNull(l.previous_meter_reading),
            currentMeterReading: numOrNull(l.current_meter_reading),
            meterDelta: numOrNull(l.meter_delta),
            isMeterReset: Boolean(l.is_meter_reset),
            meterResetReason: strOrNull(l.meter_reset_reason),
            actualConsumptionRate: numOrNull(l.actual_consumption_rate),
            expectedConsumptionRate: numOrNull(l.expected_consumption_rate),
            isAnomalous: Boolean(l.is_anomalous),
            anomalyReason: strOrNull(l.anomaly_reason),
            notes: strOrNull(l.notes),
          };
        })
        .sort((a, b) => a.lineNo - b.lineNo);

      return {
        id: String(row.id),
        orderNumber: String(row.order_number),
        dispenseDate: String(row.dispense_date),
        fuelTankId: String(row.fuel_tank_id),
        tankCode: String(tnk?.tank_code || ''),
        tankNameAr: String(tnk?.name_ar || ''),
        fuelItemId: String(row.fuel_item_id),
        fuelItemNameAr: String(itm?.name_ar || ''),
        dispenseMode: row.dispense_mode as FuelDispenseMode,
        pumpMeterBefore: Number(row.pump_meter_before || 0),
        pumpMeterAfter: Number(row.pump_meter_after || 0),
        isPumpMeterReset: Boolean(row.is_pump_meter_reset),
        pumpResetReason: strOrNull(row.pump_reset_reason),
        totalLiters: Number(row.total_liters || 0),
        notes: strOrNull(row.notes),
        status: row.status as FuelDocStatus,
        linkedStockIssueId: strOrNull(row.linked_stock_issue_id),
        linkedStockIssueNumber: iss?.issue_number ?? null,
        createdBy: String(row.created_by),
        createdByName: String(row.created_by_name),
        approvedByName: strOrNull(row.approved_by_name),
        rejectionReason: strOrNull(row.rejection_reason),
        postedAt: strOrNull(row.posted_at),
        createdAt: String(row.created_at),
        lines,
      };
    });
  },

  async saveDispensingOrder(
    isDemoMode: boolean,
    input: SaveFuelDispensingOrderInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      const tank = hydrateDemoTanks().find((t) => t.tankId === input.fuelTankId);
      if (!tank || !tank.isActive) throw new Error('خزان الوقود المحدد غير موجود أو موقوف.');
      if (!input.lines.length) throw new Error('يجب أن يحتوي أمر الصرف على بند واحد على الأقل.');

      const sumLiters = input.lines.reduce((acc, l) => acc + l.dispensedLiters, 0);
      if (input.isPumpMeterReset) {
        if (!input.pumpResetReason?.trim()) {
          throw new Error('يجب ذكر سبب تصفير أو استبدال عداد المضخة.');
        }
      } else {
        if (input.pumpMeterAfter < input.pumpMeterBefore) {
          throw new Error('قراءة عداد المضخة بعد الصرف لا يمكن أن تقل عن القراءة السابقة.');
        }
        if (Math.abs(input.pumpMeterAfter - input.pumpMeterBefore - sumLiters) > 0.01) {
          throw new Error(
            `الفرق في عداد المضخة (${input.pumpMeterAfter - input.pumpMeterBefore} لتر) لا يطابق إجمالي اللترات (${sumLiters} لتر).`,
          );
        }
      }

      const builtLines: FuelDispensingLine[] = input.lines.map((l, idx) => {
        if (l.requestedLiters <= 0 || l.dispensedLiters <= 0 || l.dispensedLiters > l.requestedLiters) {
          throw new Error(`تحقق من الكميات المطلوبة والمصروفة في السطر ${idx + 1}.`);
        }
        const cons = l.consumerId ? demoConsumers.find((c) => c.id === l.consumerId) : undefined;
        let prevM: number | null = null;
        let currM: number | null = l.currentMeterReading ?? null;
        let delta: number | null = null;
        let actualRate: number | null = null;
        let expectedRate: number | null = null;
        let isAnomalous = false;
        let anomalyReason: string | null = null;
        let recipient = l.recipientName?.trim() || '';

        if (cons) {
          if (!cons.isActive) throw new Error(`المستهلك (${cons.nameAr}) موقوف.`);
          if (cons.fuelItemId !== tank.fuelItemId) {
            throw new Error(`نوع الوقود للمستهلك (${cons.nameAr}) لا يطابق نوع الوقود في الخزان.`);
          }
          const maxFill = cons.maxSingleFillLiters ?? cons.tankCapacityLiters;
          if (maxFill !== null && l.dispensedLiters > maxFill) {
            throw new Error(
              `الكمية المصروفة للمستهلك (${cons.nameAr}) تتجاوز الحد الأقصى للتعبئة الواحدة (${maxFill} لتر).`,
            );
          }
          if (!recipient) {
            recipient = cons.assignedOperatorName || cons.nameAr;
          }
          prevM = cons.lastMeterReading;
          expectedRate = cons.expectedConsumptionRate;
          if (cons.meterType !== 'no_meter') {
            if (currM === null || currM === undefined) {
              throw new Error(`يجب إدخال قراءة العداد الحالية للمستهلك (${cons.nameAr}).`);
            }
            if (prevM !== null) {
              if (currM < prevM) {
                if (!l.isMeterReset) {
                  throw new Error(
                    `قراءة العداد الحالية (${currM}) أقل من السابقة (${prevM}) للمستهلك (${cons.nameAr})؛ فعّل تصفير العداد مع السبب.`,
                  );
                }
                if (!l.meterResetReason?.trim()) {
                  throw new Error(`يجب ذكر سبب تصفير عداد المستهلك (${cons.nameAr}).`);
                }
                delta = currM;
              } else {
                delta = currM - prevM;
              }
              if (delta > 0) {
                actualRate =
                  cons.meterType === 'odometer_km'
                    ? Math.round((l.dispensedLiters / delta) * 100 * 10000) / 10000
                    : Math.round((l.dispensedLiters / delta) * 10000) / 10000;
                if (
                  expectedRate !== null &&
                  actualRate > Math.round(expectedRate * (1 + cons.tolerancePercent / 100) * 10000) / 10000
                ) {
                  isAnomalous = true;
                  anomalyReason = `معدل الاستهلاك الفعلي (${actualRate}) تجاوز الحد المسموح (${expectedRate} مع هامش ${cons.tolerancePercent}%)`;
                }
              } else if (delta === 0 && !l.isMeterReset && prevM > 0) {
                isAnomalous = true;
                anomalyReason = 'تعبئة متكررة دون تحرك عداد الآلية أو المولد (فرق العداد = 0).';
              }
            }
          }
        } else if (!recipient) {
          throw new Error(`يجب تحديد المستهلك أو اسم المستلم في السطر ${idx + 1}.`);
        }

        return {
          id: `demo-fdl-${Date.now()}-${idx}`,
          orderId: input.orderId || '',
          lineNo: idx + 1,
          consumerId: cons?.id ?? null,
          consumerCode: cons?.consumerCode ?? null,
          consumerNameAr: cons?.nameAr ?? null,
          consumerType: cons?.consumerType ?? null,
          meterType: cons?.meterType ?? null,
          recipientName: recipient,
          requestedLiters: l.requestedLiters,
          dispensedLiters: l.dispensedLiters,
          previousMeterReading: prevM,
          currentMeterReading: currM,
          meterDelta: delta,
          isMeterReset: Boolean(l.isMeterReset),
          meterResetReason: l.meterResetReason?.trim() || null,
          actualConsumptionRate: actualRate,
          expectedConsumptionRate: expectedRate,
          isAnomalous,
          anomalyReason,
          notes: l.notes?.trim() || null,
        };
      });

      if (input.orderId) {
        const idx = demoDispensingOrders.findIndex((o) => o.id === input.orderId);
        if (idx === -1) throw new Error('أمر صرف المحروقات غير موجود.');
        const cur = demoDispensingOrders[idx];
        if (cur.status !== 'draft' && cur.status !== 'rejected') {
          throw new Error('لا يمكن تعديل أمر صرف بعد إرساله للاعتماد أو ترحيله.');
        }
        demoDispensingOrders[idx] = {
          ...cur,
          dispenseDate: input.dispenseDate,
          fuelTankId: tank.tankId,
          tankCode: tank.tankCode,
          tankNameAr: tank.tankNameAr,
          fuelItemId: tank.fuelItemId,
          fuelItemNameAr: tank.fuelItemNameAr,
          dispenseMode: input.dispenseMode,
          pumpMeterBefore: input.pumpMeterBefore,
          pumpMeterAfter: input.pumpMeterAfter,
          isPumpMeterReset: input.isPumpMeterReset,
          pumpResetReason: input.pumpResetReason?.trim() || null,
          totalLiters: sumLiters,
          notes: input.notes?.trim() || null,
          status: 'draft',
          rejectionReason: null,
          lines: builtLines.map((l) => ({...l, orderId: cur.id})),
        };
        return cur.id;
      }

      const id = `demo-fdo-${Date.now()}`;
      const num = `FDS-${input.dispenseDate.slice(0, 4)}-${String(demoOrderSeq++).padStart(5, '0')}`;
      demoDispensingOrders.unshift({
        id,
        orderNumber: num,
        dispenseDate: input.dispenseDate,
        fuelTankId: tank.tankId,
        tankCode: tank.tankCode,
        tankNameAr: tank.tankNameAr,
        fuelItemId: tank.fuelItemId,
        fuelItemNameAr: tank.fuelItemNameAr,
        dispenseMode: input.dispenseMode,
        pumpMeterBefore: input.pumpMeterBefore,
        pumpMeterAfter: input.pumpMeterAfter,
        isPumpMeterReset: input.isPumpMeterReset,
        pumpResetReason: input.pumpResetReason?.trim() || null,
        totalLiters: sumLiters,
        notes: input.notes?.trim() || null,
        status: 'draft',
        linkedStockIssueId: null,
        linkedStockIssueNumber: null,
        createdBy: actorId,
        createdByName: actorName,
        approvedByName: null,
        rejectionReason: null,
        postedAt: null,
        createdAt: new Date().toISOString(),
        lines: builtLines.map((l) => ({...l, orderId: id})),
      });
      return id;
    }

    const supabase = requireLiveClient();
    const rpcLines = input.lines.map((l) => ({
      consumer_id: l.consumerId || null,
      recipient_name: l.recipientName?.trim() || '',
      requested_liters: l.requestedLiters,
      dispensed_liters: l.dispensedLiters,
      current_meter_reading: l.currentMeterReading ?? null,
      is_meter_reset: Boolean(l.isMeterReset),
      meter_reset_reason: l.meterResetReason?.trim() || null,
      notes: l.notes?.trim() || null,
    }));

    const rpcName = input.orderId
      ? 'update_draft_fuel_dispensing_order'
      : 'create_draft_fuel_dispensing_order';
    const payload: Record<string, unknown> = {
      p_dispense_date: input.dispenseDate,
      p_fuel_tank_id: input.fuelTankId,
      p_dispense_mode: input.dispenseMode,
      p_pump_meter_before: input.pumpMeterBefore,
      p_pump_meter_after: input.pumpMeterAfter,
      p_is_pump_meter_reset: input.isPumpMeterReset,
      p_pump_reset_reason: input.pumpResetReason?.trim() || null,
      p_notes: input.notes?.trim() || null,
      p_lines: rpcLines,
    };
    if (input.orderId) payload.p_order_id = input.orderId;

    const {data, error} = await supabase.rpc(rpcName, payload);
    if (error) throw new Error(formatPhase25Error(error.message));
    return String(data);
  },

  async submitDispensingOrder(isDemoMode: boolean, orderId: string, notes?: string): Promise<void> {
    if (isDemoMode) {
      const ord = demoDispensingOrders.find((o) => o.id === orderId);
      if (!ord) throw new Error('أمر صرف المحروقات غير موجود.');
      if (ord.status !== 'draft' && ord.status !== 'rejected') {
        throw new Error('يمكن إرسال الأمر للاعتماد من حالة مسودة أو مرفوض فقط.');
      }
      ord.status = 'pending_approval';
      ord.rejectionReason = null;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('submit_fuel_dispensing_order', {
      p_order_id: orderId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase25Error(error.message));
  },

  async approveDispensingOrder(
    isDemoMode: boolean,
    orderId: string,
    actorId: string,
    actorName: string,
    notes?: string,
  ): Promise<void> {
    if (isDemoMode) {
      const ord = demoDispensingOrders.find((o) => o.id === orderId);
      if (!ord) throw new Error('أمر صرف المحروقات غير موجود.');
      if (ord.status !== 'pending_approval') {
        throw new Error('يمكن اعتماد أوامر الصرف المرسلة للاعتماد فقط.');
      }
      if (ord.createdBy === actorId) {
        throw new Error('لا يسمح لمنشئ أمر الصرف باعتماده بنفسه (فصل المهام).');
      }
      ord.status = 'approved';
      ord.approvedByName = actorName;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('approve_fuel_dispensing_order', {
      p_order_id: orderId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase25Error(error.message));
  },

  async rejectDispensingOrder(isDemoMode: boolean, orderId: string, reason: string): Promise<void> {
    if (!reason.trim()) throw new Error('يجب توضيح سبب الرفض.');
    if (isDemoMode) {
      const ord = demoDispensingOrders.find((o) => o.id === orderId);
      if (!ord) throw new Error('أمر صرف المحروقات غير موجود.');
      ord.status = 'rejected';
      ord.rejectionReason = reason.trim();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('reject_fuel_dispensing_order', {
      p_order_id: orderId,
      p_reason: reason.trim(),
    });
    if (error) throw new Error(formatPhase25Error(error.message));
  },

  async postDispensingOrder(
    isDemoMode: boolean,
    orderId: string,
    actorId: string,
    actorName: string,
    notes?: string,
  ): Promise<string> {
    if (isDemoMode) {
      const ord = demoDispensingOrders.find((o) => o.id === orderId);
      if (!ord) throw new Error('أمر صرف المحروقات غير موجود.');
      if (ord.status === 'posted') throw new Error('تم ترحيل أمر الصرف مسبقاً.');
      if (ord.status !== 'approved') throw new Error('لا يمكن ترحيل أمر صرف غير معتمد.');
      if (ord.createdBy === actorId) {
        throw new Error('لا يسمح لمنشئ أمر الصرف بترحيله بنفسه (فصل المهام).');
      }
      const tankIdx = demoTanks.findIndex((t) => t.tankId === ord.fuelTankId);
      if (tankIdx === -1) throw new Error('خزان الوقود غير موجود.');
      const tank = hydrateDemoTanks().find((t) => t.tankId === ord.fuelTankId)!;
      if (!tank.isActive) throw new Error('خزان الوقود موقوف.');

      if (ord.pumpMeterBefore !== tank.pumpMeterReading) {
        throw new Error(
          `قراءة عداد المضخة المبدئية (${ord.pumpMeterBefore}) لم تعد مطابقة للقراءة الحالية للخزان (${tank.pumpMeterReading}).`,
        );
      }
      if (tank.currentLiters < ord.totalLiters) {
        throw new Error(`الرصيد المتاح (${tank.currentLiters} لتر) أقل من المطلوب (${ord.totalLiters} لتر).`);
      }
      if (
        ord.dispenseMode !== 'emergency_fill' &&
        tank.currentLiters - ord.totalLiters < tank.safetyReserveLiters
      ) {
        throw new Error(
          `لا يمكن الصرف لأن الرصيد المتبقي (${tank.currentLiters - ord.totalLiters} لتر) سينخفض دون احتياطي الأمان (${tank.safetyReserveLiters} لتر). استخدم وضع الصرف الطارئ عند الضرورة المعتمدة.`,
        );
      }

      adjustDemoTankStock(tank.warehouseId, ord.fuelItemId, -ord.totalLiters);
      demoTanks[tankIdx].pumpMeterReading = ord.pumpMeterAfter;

      for (const ln of ord.lines) {
        if (ln.consumerId) {
          const cons = demoConsumers.find((c) => c.id === ln.consumerId);
          if (cons) {
            if (cons.meterType !== 'no_meter' && ln.currentMeterReading !== null) {
              cons.lastMeterReading = ln.currentMeterReading;
            }
            cons.lastDispensedAt = new Date().toISOString();
          }
        }
      }

      demoPumpHistory.unshift({
        id: `demo-pmh-${Date.now()}`,
        fuelTankId: tank.tankId,
        tankCode: tank.tankCode,
        tankNameAr: tank.tankNameAr,
        dispensingOrderId: ord.id,
        orderNumber: ord.orderNumber,
        eventType: ord.isPumpMeterReset ? 'meter_reset' : 'dispense_post',
        readingBefore: ord.pumpMeterBefore,
        readingAfter: ord.pumpMeterAfter,
        deltaLiters: ord.totalLiters,
        reason: ord.isPumpMeterReset ? ord.pumpResetReason : `صرف أمر محروقات ${ord.orderNumber}`,
        recordedByName: actorName,
        recordedAt: new Date().toISOString(),
      });

      const siId = `demo-si-fuel-${Date.now()}`;
      ord.status = 'posted';
      ord.linkedStockIssueId = siId;
      ord.linkedStockIssueNumber = `ISS-2026-${String(demoStockIssueSeq++).padStart(5, '0')}`;
      ord.postedAt = new Date().toISOString();
      return siId;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('post_fuel_dispensing_order', {
      p_order_id: orderId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase25Error(error.message));
    return String(data);
  },

  async fetchPumpMeterHistory(
    isDemoMode: boolean,
    tankId?: string,
  ): Promise<FuelPumpMeterHistoryRow[]> {
    if (isDemoMode) {
      return demoPumpHistory
        .filter((h) => !tankId || tankId === 'all' || h.fuelTankId === tankId)
        .map((h) => ({...h}))
        .sort((a, b) => (a.recordedAt < b.recordedAt ? 1 : -1));
    }

    const supabase = requireLiveClient();
    let query = supabase
      .from('fuel_pump_meter_history')
      .select('*, fuel_tanks!inner(tank_code, name_ar), fuel_dispensing_orders(order_number)')
      .order('recorded_at', {ascending: false})
      .limit(200);

    if (tankId && tankId !== 'all') {
      query = query.eq('fuel_tank_id', tankId);
    }

    const {data, error} = await query;
    if (error) throw new Error(formatPhase25Error(error.message));

    return (data ?? []).map((row: Record<string, unknown>) => {
      const tnk = row.fuel_tanks as {tank_code?: string; name_ar?: string} | null | undefined;
      const ord = row.fuel_dispensing_orders as {order_number?: string} | null | undefined;
      return {
        id: String(row.id),
        fuelTankId: String(row.fuel_tank_id),
        tankCode: String(tnk?.tank_code || ''),
        tankNameAr: String(tnk?.name_ar || ''),
        dispensingOrderId: strOrNull(row.dispensing_order_id),
        orderNumber: ord?.order_number ?? null,
        eventType: row.event_type as FuelPumpEventType,
        readingBefore: Number(row.reading_before || 0),
        readingAfter: Number(row.reading_after || 0),
        deltaLiters: Number(row.delta_liters || 0),
        reason: strOrNull(row.reason),
        recordedByName: String(row.recorded_by_name),
        recordedAt: String(row.recorded_at),
      };
    });
  },

  async fetchDipLogs(isDemoMode: boolean, tankId?: string): Promise<FuelTankDipLog[]> {
    if (isDemoMode) {
      return demoDipLogs
        .filter((d) => !tankId || tankId === 'all' || d.fuelTankId === tankId)
        .map((d) => ({...d}))
        .sort((a, b) => (a.dipDate < b.dipDate ? 1 : -1));
    }

    const supabase = requireLiveClient();
    let query = supabase
      .from('fuel_tank_dip_logs')
      .select('*, fuel_tanks!inner(tank_code, name_ar), stock_counts(count_number)')
      .order('dip_date', {ascending: false})
      .order('created_at', {ascending: false});

    if (tankId && tankId !== 'all') {
      query = query.eq('fuel_tank_id', tankId);
    }

    const {data, error} = await query;
    if (error) throw new Error(formatPhase25Error(error.message));

    return (data ?? []).map((row: Record<string, unknown>) => {
      const tnk = row.fuel_tanks as {tank_code?: string; name_ar?: string} | null | undefined;
      const sc = row.stock_counts as {count_number?: string} | null | undefined;
      return {
        id: String(row.id),
        dipNumber: String(row.dip_number),
        dipDate: String(row.dip_date),
        fuelTankId: String(row.fuel_tank_id),
        tankCode: String(tnk?.tank_code || ''),
        tankNameAr: String(tnk?.name_ar || ''),
        dipHeightCm: numOrNull(row.dip_height_cm),
        measuredLiters: Number(row.measured_liters || 0),
        bookBalanceLiters: Number(row.book_balance_liters || 0),
        varianceLiters: Number(row.variance_liters || 0),
        varianceReason: strOrNull(row.variance_reason),
        recordedBy: String(row.recorded_by),
        recordedByName: String(row.recorded_by_name),
        linkedStockCountId: strOrNull(row.linked_stock_count_id),
        linkedStockCountNumber: sc?.count_number ?? null,
        notes: strOrNull(row.notes),
        createdAt: String(row.created_at),
      };
    });
  },

  async recordDipLog(
    isDemoMode: boolean,
    input: RecordFuelDipLogInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      const tankIdx = demoTanks.findIndex((t) => t.tankId === input.fuelTankId);
      if (tankIdx === -1) throw new Error('خزان الوقود غير موجود.');
      const tank = hydrateDemoTanks()[tankIdx];
      if (input.measuredLiters < 0) throw new Error('الكمية المقاسة لا يمكن أن تكون سالبة.');
      const bookBal = tank.currentLiters;
      const variance = Math.round((input.measuredLiters - bookBal) * 10000) / 10000;
      if (Math.abs(variance) > 0.01 && !input.varianceReason?.trim()) {
        throw new Error(`يوجد فرق (${variance} لتر) بين القياس الفعلي والرصيد الدفتري؛ يجب توضيح سبب الفرق.`);
      }

      const id = `demo-dip-${Date.now()}`;
      const num = `DIP-${input.dipDate.slice(0, 4)}-${String(demoDipSeq++).padStart(5, '0')}`;
      demoDipLogs.unshift({
        id,
        dipNumber: num,
        dipDate: input.dipDate,
        fuelTankId: tank.tankId,
        tankCode: tank.tankCode,
        tankNameAr: tank.tankNameAr,
        dipHeightCm: input.dipHeightCm ?? null,
        measuredLiters: input.measuredLiters,
        bookBalanceLiters: bookBal,
        varianceLiters: variance,
        varianceReason: input.varianceReason?.trim() || null,
        recordedBy: actorId,
        recordedByName: actorName,
        linkedStockCountId: null,
        linkedStockCountNumber: null,
        notes: input.notes?.trim() || null,
        createdAt: new Date().toISOString(),
      });
      // Notice: only updates metadata on tank, NEVER mutates demoFuelStock!
      demoTanks[tankIdx].lastDipLiters = input.measuredLiters;
      demoTanks[tankIdx].lastDipAt = new Date().toISOString();
      return id;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('record_fuel_tank_dip_log', {
      p_dip_date: input.dipDate,
      p_fuel_tank_id: input.fuelTankId,
      p_dip_height_cm: input.dipHeightCm ?? null,
      p_measured_liters: input.measuredLiters,
      p_variance_reason: input.varianceReason?.trim() || null,
      p_notes: input.notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase25Error(error.message));
    return String(data);
  },

  async createStockCountFromDipLog(isDemoMode: boolean, dipLogId: string): Promise<string> {
    if (isDemoMode) {
      const dip = demoDipLogs.find((d) => d.id === dipLogId);
      if (!dip) throw new Error('سجل قياس عمق الخزان غير موجود.');
      if (dip.linkedStockCountId) throw new Error('تم إنشاء محضر جرد وتسوية مرتبط بهذا القياس مسبقاً.');
      if (dip.varianceLiters === 0) throw new Error('لا يوجد فرق يستدعي التسوية.');
      const scId = `demo-sc-fuel-${Date.now()}`;
      dip.linkedStockCountId = scId;
      dip.linkedStockCountNumber = `CNT-2026-${String(demoStockCountSeq++).padStart(5, '0')}`;
      return scId;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('create_stock_count_from_fuel_dip_log', {
      p_dip_log_id: dipLogId,
    });
    if (error) throw new Error(formatPhase25Error(error.message));
    return String(data);
  },

  async fetchTankLedgerReport(
    isDemoMode: boolean,
    filters: FuelReportFilters,
    roleCode?: RoleCode,
  ): Promise<RptFuelTankLedgerRow[]> {
    if (isDemoMode) {
      const canCost = canRoleViewFuelCosts(roleCode);
      const tanks = hydrateDemoTanks().filter(
        (t) => !filters.tankId || filters.tankId === 'all' || t.tankId === filters.tankId,
      );
      return tanks.map((t) => {
        const postedReceipts = demoTankerReceipts.filter(
          (r) =>
            r.fuelTankId === t.tankId &&
            r.status === 'posted' &&
            (!filters.fromDate || r.receiptDate >= filters.fromDate) &&
            (!filters.toDate || r.receiptDate <= filters.toDate),
        );
        const postedDispenses = demoDispensingOrders.filter(
          (o) =>
            o.fuelTankId === t.tankId &&
            o.status === 'posted' &&
            (!filters.fromDate || o.dispenseDate >= filters.fromDate) &&
            (!filters.toDate || o.dispenseDate <= filters.toDate),
        );
        const receiptsIn = postedReceipts.reduce((s, r) => s + r.quantityLiters, 0);
        const dispensedOut = postedDispenses.reduce((s, o) => s + o.totalLiters, 0);
        const sumCost = postedReceipts.reduce((s, r) => s + (r.totalCost || 0), 0);
        const opening = Math.max(t.currentLiters - receiptsIn + dispensedOut, 0);
        return {
          tankId: t.tankId,
          tankCode: t.tankCode,
          tankNameAr: t.tankNameAr,
          fuelItemNameAr: t.fuelItemNameAr,
          openingLiters: opening,
          receiptsInLiters: receiptsIn,
          transfersInLiters: 0,
          dispensedOutLiters: dispensedOut,
          transfersOutLiters: 0,
          netAdjustmentsLiters: 0,
          closingLiters: t.currentLiters,
          tankerReceiptsCost: canCost ? Math.round(sumCost * 100) / 100 : null,
        };
      });
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('rpt_fuel_tank_ledger', {
      p_tank_id: filters.tankId && filters.tankId !== 'all' ? filters.tankId : null,
      p_from_date: filters.fromDate || null,
      p_to_date: filters.toDate || null,
    });
    if (error) throw new Error(formatPhase25Error(error.message));

    return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
      tankId: String(row.tank_id),
      tankCode: String(row.tank_code),
      tankNameAr: String(row.tank_name_ar),
      fuelItemNameAr: String(row.fuel_item_name_ar),
      openingLiters: Number(row.opening_liters || 0),
      receiptsInLiters: Number(row.receipts_in_liters || 0),
      transfersInLiters: Number(row.transfers_in_liters || 0),
      dispensedOutLiters: Number(row.dispensed_out_liters || 0),
      transfersOutLiters: Number(row.transfers_out_liters || 0),
      netAdjustmentsLiters: Number(row.net_adjustments_liters || 0),
      closingLiters: Number(row.closing_liters || 0),
      tankerReceiptsCost: numOrNull(row.tanker_receipts_cost),
    }));
  },

  async fetchConsumerAnalyticsReport(
    isDemoMode: boolean,
    filters: FuelReportFilters,
    roleCode?: RoleCode,
  ): Promise<RptFuelConsumerAnalyticsRow[]> {
    if (isDemoMode) {
      const canCost = canRoleViewFuelCosts(roleCode);
      const latestUnitCostByItem = new Map<string, number>();
      for (const r of demoTankerReceipts) {
        if (r.status === 'posted' && r.unitCost !== null && !latestUnitCostByItem.has(r.fuelItemId)) {
          latestUnitCostByItem.set(r.fuelItemId, r.unitCost);
        }
      }

      return demoConsumers
        .filter(
          (c) =>
            !filters.consumerType ||
            filters.consumerType === 'all' ||
            c.consumerType === filters.consumerType,
        )
        .map((c) => {
          const matchingLines = demoDispensingOrders
            .filter(
              (o) =>
                o.status === 'posted' &&
                (!filters.fromDate || o.dispenseDate >= filters.fromDate) &&
                (!filters.toDate || o.dispenseDate <= filters.toDate),
            )
            .flatMap((o) => o.lines.filter((l) => l.consumerId === c.id));

          const totalLiters = matchingLines.reduce((s, l) => s + l.dispensedLiters, 0);
          const totalDelta = matchingLines.reduce((s, l) => s + (l.meterDelta || 0), 0);
          const avgRate =
            totalDelta > 0
              ? c.meterType === 'odometer_km'
                ? Math.round((totalLiters / totalDelta) * 100 * 100) / 100
                : Math.round((totalLiters / totalDelta) * 100) / 100
              : null;
          const unitCost = latestUnitCostByItem.get(c.fuelItemId) ?? null;

          return {
            consumerId: c.id,
            consumerCode: c.consumerCode,
            consumerNameAr: c.nameAr,
            consumerType: c.consumerType,
            fuelItemNameAr: c.fuelItemNameAr,
            meterType: c.meterType,
            fillCount: matchingLines.length,
            totalLitersDispensed: totalLiters,
            totalMeterDelta: totalDelta,
            avgConsumptionRate: avgRate,
            expectedConsumptionRate: c.expectedConsumptionRate,
            anomalyCount: matchingLines.filter((l) => l.isAnomalous).length,
            estimatedCost:
              canCost && unitCost !== null ? Math.round(totalLiters * unitCost * 100) / 100 : null,
          };
        });
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('rpt_fuel_consumer_analytics', {
      p_consumer_type:
        filters.consumerType && filters.consumerType !== 'all' ? filters.consumerType : null,
      p_from_date: filters.fromDate || null,
      p_to_date: filters.toDate || null,
    });
    if (error) throw new Error(formatPhase25Error(error.message));

    return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
      consumerId: String(row.consumer_id),
      consumerCode: String(row.consumer_code),
      consumerNameAr: String(row.consumer_name_ar),
      consumerType: row.consumer_type as FuelConsumerType,
      fuelItemNameAr: String(row.fuel_item_name_ar),
      meterType: row.meter_type as FuelMeterType,
      fillCount: Number(row.fill_count || 0),
      totalLitersDispensed: Number(row.total_liters_dispensed || 0),
      totalMeterDelta: Number(row.total_meter_delta || 0),
      avgConsumptionRate: numOrNull(row.avg_consumption_rate),
      expectedConsumptionRate: numOrNull(row.expected_consumption_rate),
      anomalyCount: Number(row.anomaly_count || 0),
      estimatedCost: numOrNull(row.estimated_cost),
    }));
  },

  async fetchAnomaliesReport(
    isDemoMode: boolean,
    filters: FuelReportFilters,
  ): Promise<RptFuelAnomalyRow[]> {
    if (isDemoMode) {
      const rows: RptFuelAnomalyRow[] = [];
      for (const o of demoDispensingOrders) {
        if (o.status !== 'posted') continue;
        if (filters.fromDate && o.dispenseDate < filters.fromDate) continue;
        if (filters.toDate && o.dispenseDate > filters.toDate) continue;
        for (const l of o.lines) {
          if (l.isAnomalous) {
            rows.push({
              sourceKind: 'consumption_anomaly',
              docNumber: o.orderNumber,
              eventDate: o.dispenseDate,
              subjectNameAr: `${l.consumerNameAr || l.recipientName} (${l.consumerCode || '—'})`,
              metricValue: l.actualConsumptionRate,
              expectedValue: l.expectedConsumptionRate,
              reasonAr: l.anomalyReason || 'تجاوز معدل الاستهلاك المتوقع',
            });
          }
        }
      }
      for (const d of demoDipLogs) {
        if (Math.abs(d.varianceLiters) <= 0.01) continue;
        if (filters.fromDate && d.dipDate < filters.fromDate) continue;
        if (filters.toDate && d.dipDate > filters.toDate) continue;
        rows.push({
          sourceKind: 'dip_variance',
          docNumber: d.dipNumber,
          eventDate: d.dipDate,
          subjectNameAr: `${d.tankNameAr} (${d.tankCode})`,
          metricValue: d.varianceLiters,
          expectedValue: d.bookBalanceLiters,
          reasonAr: d.varianceReason || 'فرق بين القياس الفعلي والرصيد الدفتري',
        });
      }
      for (const h of demoPumpHistory) {
        if (h.eventType !== 'meter_reset') continue;
        const d = h.recordedAt.slice(0, 10);
        if (filters.fromDate && d < filters.fromDate) continue;
        if (filters.toDate && d > filters.toDate) continue;
        rows.push({
          sourceKind: 'pump_meter_reset',
          docNumber: h.orderNumber || h.tankCode,
          eventDate: d,
          subjectNameAr: `${h.tankNameAr} (${h.tankCode})`,
          metricValue: h.readingAfter,
          expectedValue: h.readingBefore,
          reasonAr: h.reason || 'تصفير عداد المضخة',
        });
      }
      return rows.sort((a, b) => (a.eventDate < b.eventDate ? 1 : -1));
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('rpt_fuel_anomalies', {
      p_from_date: filters.fromDate || null,
      p_to_date: filters.toDate || null,
    });
    if (error) throw new Error(formatPhase25Error(error.message));

    return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
      sourceKind: row.source_kind as RptFuelAnomalyRow['sourceKind'],
      docNumber: String(row.doc_number),
      eventDate: String(row.event_date),
      subjectNameAr: String(row.subject_name_ar),
      metricValue: numOrNull(row.metric_value),
      expectedValue: numOrNull(row.expected_value),
      reasonAr: String(row.reason_ar),
    }));
  },
};
