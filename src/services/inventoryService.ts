import {getSupabaseClient, getSupabaseInitState} from '@/src/lib/supabaseClient';
import {
  DEMO_ITEMS,
  DEMO_ITEM_CATEGORIES,
  DEMO_MEASURE_UNITS,
  DEMO_STOCK_MOVEMENTS,
  DEMO_STOCK_RECEIPTS,
  DEMO_WAREHOUSES,
  DEMO_WAREHOUSE_STOCK,
} from '@/src/services/inventoryDemoData';
import {inventoryOperationsService} from '@/src/services/inventoryOperationsService';
import type {
  DepartmentCode,
  InventoryItem,
  ItemCategory,
  LowStockAlert,
  MeasureUnit,
  StockMovement,
  StockMovementType,
  StockReceipt,
  StockReceiptLine,
  StockReceiptStatus,
  Warehouse,
  WarehouseStockRow,
  WarehouseType,
} from '@/src/types/erp';

export interface SaveWarehouseInput {
  code: string;
  nameAr: string;
  warehouseType: WarehouseType;
  parentId?: string | null;
  isMain: boolean;
  managerId?: string | null;
  locationNotes?: string;
  isActive: boolean;
}

export interface SaveCategoryInput {
  code: string;
  nameAr: string;
  parentId?: string | null;
  departmentCode?: DepartmentCode | '';
  descriptionAr?: string;
  isActive: boolean;
}

export interface SaveUnitInput {
  code: string;
  nameAr: string;
  symbol?: string;
  allowFractional: boolean;
  isActive: boolean;
}

export interface SaveItemInput {
  code: string;
  nameAr: string;
  description?: string;
  categoryId: string;
  baseUnitId: string;
  minStockLevel: number;
  hasSize: boolean;
  hasVariant: boolean;
  isActive: boolean;
}

export interface StockReceiptLineInput {
  itemId: string;
  unitId: string;
  quantity: number;
  unitCost: number | null;
  variantLabel?: string;
  notes?: string;
}

export interface SaveStockReceiptInput {
  receiptDate: string;
  warehouseId: string;
  sourceName: string;
  sourceReference?: string;
  notes?: string;
  lines: StockReceiptLineInput[];
}

export interface StockMovementFilters {
  warehouseId?: string;
  itemId?: string;
  movementType?: StockMovementType | '';
  fromDate?: string;
  toDate?: string;
}

function requireLiveClient() {
  const client = getSupabaseClient();
  if (!client) {
    const state = getSupabaseInitState();
    throw new Error(state.errorMessage || 'اتصال النظام بقاعدة البيانات غير مهيأ حالياً.');
  }
  return client;
}

function formatDbError(message: string): string {
  const lower = message.toLowerCase();
  if (
    lower.includes('could not find the table') ||
    lower.includes('does not exist') ||
    lower.includes('schema cache')
  ) {
    return 'وحدة المخازن والاستلام غير مفعلة حالياً في قاعدة البيانات.';
  }
  return message;
}

async function writeWarehouseAudit(params: {
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  const supabase = requireLiveClient();
  const {data} = await supabase.auth.getSession();
  const userId = data.session?.user?.id;
  if (!userId) return;

  await supabase.from('audit_logs').insert({
    actor_id: userId,
    action: params.action,
    entity_type: params.entityType,
    entity_id: params.entityId ?? null,
    department_code: 'warehouses',
    details: params.details ?? {},
  });
}

function mapReceiptLines(rows: Record<string, unknown>[]): StockReceiptLine[] {
  return rows
    .map((line) => {
      const itemObj = line.items as
        | {code?: string; name_ar?: string; has_size?: boolean; has_variant?: boolean}
        | null
        | undefined;
      const unitObj = line.measure_units as
        | {name_ar?: string; allow_fractional?: boolean}
        | null
        | undefined;

      return {
        id: String(line.id),
        receiptId: String(line.receipt_id),
        lineNo: Number(line.line_no),
        itemId: String(line.item_id),
        itemCode: String(itemObj?.code || ''),
        itemNameAr: String(itemObj?.name_ar || ''),
        unitId: String(line.unit_id),
        unitNameAr: String(unitObj?.name_ar || ''),
        allowFractional: Boolean(unitObj?.allow_fractional),
        hasSize: Boolean(itemObj?.has_size),
        hasVariant: Boolean(itemObj?.has_variant),
        quantity: Number(line.quantity),
        unitCost: line.unit_cost !== null && line.unit_cost !== undefined ? Number(line.unit_cost) : null,
        lineTotal: line.line_total !== null && line.line_total !== undefined ? Number(line.line_total) : null,
        variantLabel: line.variant_label ? String(line.variant_label) : null,
        notes: line.notes ? String(line.notes) : null,
      };
    })
    .sort((a, b) => a.lineNo - b.lineNo);
}

export const inventoryService = {
  async fetchWarehouses(isDemoMode: boolean): Promise<Warehouse[]> {
    if (isDemoMode) {
      return [...DEMO_WAREHOUSES];
    }
    const supabase = requireLiveClient();

    const [whRes, dirRes] = await Promise.all([
      supabase.from('warehouses').select('*').order('code', {ascending: true}),
      supabase.rpc('list_active_directory'),
    ]);

    if (whRes.error) throw new Error(formatDbError(whRes.error.message));

    const directoryMap = new Map<string, string>();
    if (!dirRes.error && Array.isArray(dirRes.data)) {
      for (const person of dirRes.data as Record<string, unknown>[]) {
        directoryMap.set(String(person.id), String(person.full_name || ''));
      }
    }

    const rawRows = (whRes.data ?? []) as Record<string, unknown>[];
    const whNameMap = new Map<string, string>(rawRows.map((r) => [String(r.id), String(r.name_ar)]));

    return rawRows.map((row) => ({
      id: String(row.id),
      code: String(row.code),
      nameAr: String(row.name_ar),
      warehouseType: (row.warehouse_type as WarehouseType) || 'general',
      parentId: row.parent_id ? String(row.parent_id) : null,
      parentNameAr: row.parent_id ? whNameMap.get(String(row.parent_id)) ?? null : null,
      isMain: Boolean(row.is_main),
      managerId: row.manager_id ? String(row.manager_id) : null,
      managerName: row.manager_id ? directoryMap.get(String(row.manager_id)) ?? null : null,
      locationNotes: row.location_notes ? String(row.location_notes) : null,
      isActive: Boolean(row.is_active),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }));
  },

  async createWarehouse(isDemoMode: boolean, input: SaveWarehouseInput): Promise<void> {
    if (isDemoMode) {
      const parent = input.parentId ? DEMO_WAREHOUSES.find((w) => w.id === input.parentId) : null;
      DEMO_WAREHOUSES.push({
        id: `demo-wh-${Date.now()}`,
        code: input.code.trim().toUpperCase(),
        nameAr: input.nameAr.trim(),
        warehouseType: input.warehouseType,
        parentId: input.parentId || null,
        parentNameAr: parent?.nameAr || null,
        isMain: input.isMain,
        managerId: input.managerId || null,
        managerName: null,
        locationNotes: input.locationNotes?.trim() || null,
        isActive: input.isActive,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      return;
    }

    const supabase = requireLiveClient();
    const {data: sess} = await supabase.auth.getSession();
    const {data, error} = await supabase
      .from('warehouses')
      .insert({
        code: input.code.trim().toUpperCase(),
        name_ar: input.nameAr.trim(),
        warehouse_type: input.warehouseType,
        parent_id: input.parentId || null,
        is_main: input.isMain,
        manager_id: input.managerId || null,
        location_notes: input.locationNotes?.trim() || null,
        is_active: input.isActive,
        created_by: sess.session?.user?.id ?? null,
      })
      .select('id')
      .single();

    if (error) throw new Error(formatDbError(error.message));

    await writeWarehouseAudit({
      action: 'warehouse.create',
      entityType: 'warehouses',
      entityId: data ? String(data.id) : null,
      details: {code: input.code.trim().toUpperCase(), nameAr: input.nameAr.trim()},
    }).catch(() => undefined);
  },

  async updateWarehouse(isDemoMode: boolean, id: string, input: SaveWarehouseInput): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_WAREHOUSES.find((w) => w.id === id);
      if (!target) throw new Error('المستودع غير موجود.');
      const parent = input.parentId ? DEMO_WAREHOUSES.find((w) => w.id === input.parentId) : null;
      target.code = input.code.trim().toUpperCase();
      target.nameAr = input.nameAr.trim();
      target.warehouseType = input.warehouseType;
      target.parentId = input.parentId || null;
      target.parentNameAr = parent?.nameAr || null;
      target.isMain = input.isMain;
      target.managerId = input.managerId || null;
      target.locationNotes = input.locationNotes?.trim() || null;
      target.isActive = input.isActive;
      target.updatedAt = new Date().toISOString();
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase
      .from('warehouses')
      .update({
        code: input.code.trim().toUpperCase(),
        name_ar: input.nameAr.trim(),
        warehouse_type: input.warehouseType,
        parent_id: input.parentId || null,
        is_main: input.isMain,
        manager_id: input.managerId || null,
        location_notes: input.locationNotes?.trim() || null,
        is_active: input.isActive,
      })
      .eq('id', id);

    if (error) throw new Error(formatDbError(error.message));

    await writeWarehouseAudit({
      action: 'warehouse.update',
      entityType: 'warehouses',
      entityId: id,
      details: {code: input.code.trim().toUpperCase(), isActive: input.isActive},
    }).catch(() => undefined);
  },

  async fetchCategories(isDemoMode: boolean): Promise<ItemCategory[]> {
    if (isDemoMode) {
      return [...DEMO_ITEM_CATEGORIES];
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('item_categories')
      .select('*')
      .order('code', {ascending: true});
    if (error) throw new Error(formatDbError(error.message));

    const rawRows = (data ?? []) as Record<string, unknown>[];
    const nameMap = new Map<string, string>(rawRows.map((r) => [String(r.id), String(r.name_ar)]));

    return rawRows.map((row) => ({
      id: String(row.id),
      code: String(row.code),
      nameAr: String(row.name_ar),
      parentId: row.parent_id ? String(row.parent_id) : null,
      parentNameAr: row.parent_id ? nameMap.get(String(row.parent_id)) ?? null : null,
      departmentCode: (row.department_code as DepartmentCode | null) ?? null,
      descriptionAr: row.description_ar ? String(row.description_ar) : null,
      isActive: Boolean(row.is_active),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }));
  },

  async createCategory(isDemoMode: boolean, input: SaveCategoryInput): Promise<void> {
    if (isDemoMode) {
      const parent = input.parentId ? DEMO_ITEM_CATEGORIES.find((c) => c.id === input.parentId) : null;
      DEMO_ITEM_CATEGORIES.push({
        id: `demo-cat-${Date.now()}`,
        code: input.code.trim().toUpperCase(),
        nameAr: input.nameAr.trim(),
        parentId: input.parentId || null,
        parentNameAr: parent?.nameAr || null,
        departmentCode: input.departmentCode || null,
        descriptionAr: input.descriptionAr?.trim() || null,
        isActive: input.isActive,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      return;
    }

    const supabase = requireLiveClient();
    const {data: sess} = await supabase.auth.getSession();
    const {data, error} = await supabase
      .from('item_categories')
      .insert({
        code: input.code.trim().toUpperCase(),
        name_ar: input.nameAr.trim(),
        parent_id: input.parentId || null,
        department_code: input.departmentCode || null,
        description_ar: input.descriptionAr?.trim() || null,
        is_active: input.isActive,
        created_by: sess.session?.user?.id ?? null,
      })
      .select('id')
      .single();

    if (error) throw new Error(formatDbError(error.message));

    await writeWarehouseAudit({
      action: 'item_category.create',
      entityType: 'item_categories',
      entityId: data ? String(data.id) : null,
      details: {code: input.code.trim().toUpperCase(), nameAr: input.nameAr.trim()},
    }).catch(() => undefined);
  },

  async updateCategory(isDemoMode: boolean, id: string, input: SaveCategoryInput): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_ITEM_CATEGORIES.find((c) => c.id === id);
      if (!target) throw new Error('التصنيف غير موجود.');
      const parent = input.parentId ? DEMO_ITEM_CATEGORIES.find((c) => c.id === input.parentId) : null;
      target.code = input.code.trim().toUpperCase();
      target.nameAr = input.nameAr.trim();
      target.parentId = input.parentId || null;
      target.parentNameAr = parent?.nameAr || null;
      target.departmentCode = input.departmentCode || null;
      target.descriptionAr = input.descriptionAr?.trim() || null;
      target.isActive = input.isActive;
      target.updatedAt = new Date().toISOString();
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase
      .from('item_categories')
      .update({
        code: input.code.trim().toUpperCase(),
        name_ar: input.nameAr.trim(),
        parent_id: input.parentId || null,
        department_code: input.departmentCode || null,
        description_ar: input.descriptionAr?.trim() || null,
        is_active: input.isActive,
      })
      .eq('id', id);

    if (error) throw new Error(formatDbError(error.message));

    await writeWarehouseAudit({
      action: 'item_category.update',
      entityType: 'item_categories',
      entityId: id,
      details: {code: input.code.trim().toUpperCase(), isActive: input.isActive},
    }).catch(() => undefined);
  },

  async fetchUnits(isDemoMode: boolean): Promise<MeasureUnit[]> {
    if (isDemoMode) {
      return [...DEMO_MEASURE_UNITS];
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase.from('measure_units').select('*').order('code', {ascending: true});
    if (error) throw new Error(formatDbError(error.message));

    return (data ?? []).map((row: Record<string, unknown>) => ({
      id: String(row.id),
      code: String(row.code),
      nameAr: String(row.name_ar),
      symbol: row.symbol ? String(row.symbol) : null,
      allowFractional: Boolean(row.allow_fractional),
      isActive: Boolean(row.is_active),
      createdAt: String(row.created_at),
    }));
  },

  async createUnit(isDemoMode: boolean, input: SaveUnitInput): Promise<void> {
    if (isDemoMode) {
      DEMO_MEASURE_UNITS.push({
        id: `demo-unit-${Date.now()}`,
        code: input.code.trim().toUpperCase(),
        nameAr: input.nameAr.trim(),
        symbol: input.symbol?.trim() || input.nameAr.trim(),
        allowFractional: input.allowFractional,
        isActive: input.isActive,
        createdAt: new Date().toISOString(),
      });
      return;
    }

    const supabase = requireLiveClient();
    const {data: sess} = await supabase.auth.getSession();
    const {data, error} = await supabase
      .from('measure_units')
      .insert({
        code: input.code.trim().toUpperCase(),
        name_ar: input.nameAr.trim(),
        symbol: input.symbol?.trim() || null,
        allow_fractional: input.allowFractional,
        is_active: input.isActive,
        created_by: sess.session?.user?.id ?? null,
      })
      .select('id')
      .single();

    if (error) throw new Error(formatDbError(error.message));

    await writeWarehouseAudit({
      action: 'measure_unit.create',
      entityType: 'measure_units',
      entityId: data ? String(data.id) : null,
      details: {code: input.code.trim().toUpperCase(), nameAr: input.nameAr.trim()},
    }).catch(() => undefined);
  },

  async updateUnit(isDemoMode: boolean, id: string, input: SaveUnitInput): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_MEASURE_UNITS.find((u) => u.id === id);
      if (!target) throw new Error('وحدة القياس غير موجودة.');
      target.code = input.code.trim().toUpperCase();
      target.nameAr = input.nameAr.trim();
      target.symbol = input.symbol?.trim() || null;
      target.allowFractional = input.allowFractional;
      target.isActive = input.isActive;
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase
      .from('measure_units')
      .update({
        code: input.code.trim().toUpperCase(),
        name_ar: input.nameAr.trim(),
        symbol: input.symbol?.trim() || null,
        allow_fractional: input.allowFractional,
        is_active: input.isActive,
      })
      .eq('id', id);

    if (error) throw new Error(formatDbError(error.message));

    await writeWarehouseAudit({
      action: 'measure_unit.update',
      entityType: 'measure_units',
      entityId: id,
      details: {code: input.code.trim().toUpperCase(), isActive: input.isActive},
    }).catch(() => undefined);
  },

  async fetchItems(isDemoMode: boolean): Promise<InventoryItem[]> {
    if (isDemoMode) {
      const usedSet = new Set(DEMO_STOCK_MOVEMENTS.map((m) => m.itemId));
      return DEMO_ITEMS.map((item) => ({
        ...item,
        usedInMovements: usedSet.has(item.id) || item.usedInMovements,
      }));
    }

    const supabase = requireLiveClient();
    const [itemsRes, movItemRes] = await Promise.all([
      supabase
        .from('items')
        .select('*, item_categories(name_ar), measure_units(code, name_ar, allow_fractional)')
        .order('code', {ascending: true}),
      supabase.from('stock_movements').select('item_id'),
    ]);

    if (itemsRes.error) throw new Error(formatDbError(itemsRes.error.message));

    const usedIds = new Set<string>();
    if (!movItemRes.error && Array.isArray(movItemRes.data)) {
      for (const m of movItemRes.data as Record<string, unknown>[]) {
        if (m.item_id) usedIds.add(String(m.item_id));
      }
    }

    return (itemsRes.data ?? []).map((row: Record<string, unknown>) => {
      const cat = row.item_categories as {name_ar?: string} | null | undefined;
      const unit = row.measure_units as
        | {code?: string; name_ar?: string; allow_fractional?: boolean}
        | null
        | undefined;
      const id = String(row.id);

      return {
        id,
        code: String(row.code),
        nameAr: String(row.name_ar),
        description: row.description ? String(row.description) : null,
        categoryId: String(row.category_id),
        categoryNameAr: String(cat?.name_ar || ''),
        baseUnitId: String(row.base_unit_id),
        baseUnitCode: String(unit?.code || ''),
        baseUnitNameAr: String(unit?.name_ar || ''),
        allowFractional: Boolean(unit?.allow_fractional),
        minStockLevel: Number(row.min_stock_level ?? 0),
        hasSize: Boolean(row.has_size),
        hasVariant: Boolean(row.has_variant),
        attributesSchema: (row.attributes_schema as Record<string, unknown>) || {},
        isActive: Boolean(row.is_active),
        usedInMovements: usedIds.has(id),
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      };
    });
  },

  async createItem(isDemoMode: boolean, input: SaveItemInput): Promise<void> {
    if (isDemoMode) {
      const cat = DEMO_ITEM_CATEGORIES.find((c) => c.id === input.categoryId);
      const unit = DEMO_MEASURE_UNITS.find((u) => u.id === input.baseUnitId);
      DEMO_ITEMS.push({
        id: `demo-itm-${Date.now()}`,
        code: input.code.trim().toUpperCase(),
        nameAr: input.nameAr.trim(),
        description: input.description?.trim() || null,
        categoryId: input.categoryId,
        categoryNameAr: cat?.nameAr || '',
        baseUnitId: input.baseUnitId,
        baseUnitCode: unit?.code || '',
        baseUnitNameAr: unit?.nameAr || '',
        allowFractional: Boolean(unit?.allowFractional),
        minStockLevel: input.minStockLevel,
        hasSize: input.hasSize,
        hasVariant: input.hasVariant,
        attributesSchema: {},
        isActive: input.isActive,
        usedInMovements: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      return;
    }

    const supabase = requireLiveClient();
    const {data: sess} = await supabase.auth.getSession();
    const {data, error} = await supabase
      .from('items')
      .insert({
        code: input.code.trim().toUpperCase(),
        name_ar: input.nameAr.trim(),
        description: input.description?.trim() || null,
        category_id: input.categoryId,
        base_unit_id: input.baseUnitId,
        min_stock_level: input.minStockLevel,
        has_size: input.hasSize,
        has_variant: input.hasVariant,
        is_active: input.isActive,
        created_by: sess.session?.user?.id ?? null,
      })
      .select('id')
      .single();

    if (error) throw new Error(formatDbError(error.message));

    await writeWarehouseAudit({
      action: 'item.create',
      entityType: 'items',
      entityId: data ? String(data.id) : null,
      details: {code: input.code.trim().toUpperCase(), nameAr: input.nameAr.trim()},
    }).catch(() => undefined);
  },

  async updateItem(isDemoMode: boolean, id: string, input: SaveItemInput): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_ITEMS.find((i) => i.id === id);
      if (!target) throw new Error('الصنف غير موجود.');
      if (target.usedInMovements && target.baseUnitId !== input.baseUnitId) {
        throw new Error('لا يمكن تغيير وحدة القياس الأساسية لصنف لديه حركات مخزنية مرحلة.');
      }
      const cat = DEMO_ITEM_CATEGORIES.find((c) => c.id === input.categoryId);
      const unit = DEMO_MEASURE_UNITS.find((u) => u.id === input.baseUnitId);
      target.code = input.code.trim().toUpperCase();
      target.nameAr = input.nameAr.trim();
      target.description = input.description?.trim() || null;
      target.categoryId = input.categoryId;
      target.categoryNameAr = cat?.nameAr || target.categoryNameAr;
      target.baseUnitId = input.baseUnitId;
      target.baseUnitCode = unit?.code || target.baseUnitCode;
      target.baseUnitNameAr = unit?.nameAr || target.baseUnitNameAr;
      target.allowFractional = Boolean(unit?.allowFractional);
      target.minStockLevel = input.minStockLevel;
      target.hasSize = input.hasSize;
      target.hasVariant = input.hasVariant;
      target.isActive = input.isActive;
      target.updatedAt = new Date().toISOString();
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase
      .from('items')
      .update({
        code: input.code.trim().toUpperCase(),
        name_ar: input.nameAr.trim(),
        description: input.description?.trim() || null,
        category_id: input.categoryId,
        base_unit_id: input.baseUnitId,
        min_stock_level: input.minStockLevel,
        has_size: input.hasSize,
        has_variant: input.hasVariant,
        is_active: input.isActive,
      })
      .eq('id', id);

    if (error) throw new Error(formatDbError(error.message));

    await writeWarehouseAudit({
      action: 'item.update',
      entityType: 'items',
      entityId: id,
      details: {code: input.code.trim().toUpperCase(), isActive: input.isActive},
    }).catch(() => undefined);
  },

  async fetchWarehouseStock(
    isDemoMode: boolean,
    warehouseId?: string,
  ): Promise<WarehouseStockRow[]> {
    if (isDemoMode) {
      return DEMO_WAREHOUSE_STOCK.filter((r) => (!warehouseId ? true : r.warehouseId === warehouseId));
    }

    const supabase = requireLiveClient();
    let query = supabase
      .from('warehouse_stock')
      .select(
        `
        id, warehouse_id, item_id, quantity_on_hand, last_movement_at, updated_at,
        warehouses(code, name_ar, warehouse_type),
        items(code, name_ar, min_stock_level, item_categories(name_ar), measure_units(name_ar))
      `,
      )
      .order('updated_at', {ascending: false});

    if (warehouseId) {
      query = query.eq('warehouse_id', warehouseId);
    }

    const {data, error} = await query;
    if (error) throw new Error(formatDbError(error.message));

    return (data ?? []).map((row: Record<string, unknown>) => {
      const wh = row.warehouses as
        | {code?: string; name_ar?: string; warehouse_type?: WarehouseType}
        | null
        | undefined;
      const item = row.items as
        | {
            code?: string;
            name_ar?: string;
            min_stock_level?: number;
            item_categories?: {name_ar?: string} | null;
            measure_units?: {name_ar?: string} | null;
          }
        | null
        | undefined;

      const qty = Number(row.quantity_on_hand ?? 0);
      const minLvl = Number(item?.min_stock_level ?? 0);

      return {
        id: String(row.id),
        warehouseId: String(row.warehouse_id),
        warehouseCode: String(wh?.code || ''),
        warehouseNameAr: String(wh?.name_ar || ''),
        warehouseType: (wh?.warehouse_type as WarehouseType) || 'general',
        itemId: String(row.item_id),
        itemCode: String(item?.code || ''),
        itemNameAr: String(item?.name_ar || ''),
        categoryNameAr: String(item?.item_categories?.name_ar || ''),
        unitNameAr: String(item?.measure_units?.name_ar || ''),
        quantityOnHand: qty,
        minStockLevel: minLvl,
        isLowStock: minLvl > 0 && qty <= minLvl,
        lastMovementAt: row.last_movement_at ? String(row.last_movement_at) : null,
        updatedAt: String(row.updated_at),
      };
    });
  },

  async fetchLowStockAlerts(isDemoMode: boolean, warehouseId?: string): Promise<LowStockAlert[]> {
    if (isDemoMode) {
      return DEMO_WAREHOUSE_STOCK.filter(
        (r) =>
          r.minStockLevel > 0 &&
          r.quantityOnHand <= r.minStockLevel &&
          (!warehouseId ? true : r.warehouseId === warehouseId),
      )
        .map((r) => ({
          warehouseId: r.warehouseId,
          warehouseCode: r.warehouseCode,
          warehouseNameAr: r.warehouseNameAr,
          itemId: r.itemId,
          itemCode: r.itemCode,
          itemNameAr: r.itemNameAr,
          unitNameAr: r.unitNameAr,
          quantityOnHand: r.quantityOnHand,
          minStockLevel: r.minStockLevel,
          shortageQuantity: Math.max(r.minStockLevel - r.quantityOnHand, 0),
        }))
        .sort((a, b) => b.shortageQuantity - a.shortageQuantity);
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('get_low_stock_alerts', {
      p_warehouse_id: warehouseId || null,
    });
    if (error) throw new Error(formatDbError(error.message));

    return (data ?? []).map((row: Record<string, unknown>) => ({
      warehouseId: String(row.warehouse_id),
      warehouseCode: String(row.warehouse_code),
      warehouseNameAr: String(row.warehouse_name_ar),
      itemId: String(row.item_id),
      itemCode: String(row.item_code),
      itemNameAr: String(row.item_name_ar),
      unitNameAr: String(row.unit_name_ar),
      quantityOnHand: Number(row.quantity_on_hand),
      minStockLevel: Number(row.min_stock_level),
      shortageQuantity: Number(row.shortage_quantity),
    }));
  },

  async fetchStockReceipts(isDemoMode: boolean): Promise<StockReceipt[]> {
    if (isDemoMode) {
      return [...DEMO_STOCK_RECEIPTS];
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('stock_receipts')
      .select(
        `
        id, receipt_number, receipt_date, warehouse_id, source_name, source_reference,
        notes, status, total_quantity, total_cost, created_by, created_by_name,
        submitted_by, submitted_at, approved_by, approved_at, rejected_by, rejected_at,
        rejection_reason, posted_by, posted_at, created_at, updated_at,
        warehouses(code, name_ar),
        stock_receipt_lines(
          id, receipt_id, line_no, item_id, unit_id, quantity, unit_cost, line_total,
          variant_label, notes,
          items(code, name_ar, has_size, has_variant),
          measure_units(name_ar, allow_fractional)
        )
      `,
      )
      .order('receipt_date', {ascending: false})
      .order('created_at', {ascending: false});

    if (error) throw new Error(formatDbError(error.message));

    return (data ?? []).map((row: Record<string, unknown>) => {
      const wh = row.warehouses as {code?: string; name_ar?: string} | null | undefined;
      const linesRaw = (row.stock_receipt_lines as Record<string, unknown>[] | null | undefined) ?? [];

      return {
        id: String(row.id),
        receiptNumber: String(row.receipt_number),
        receiptDate: String(row.receipt_date),
        warehouseId: String(row.warehouse_id),
        warehouseCode: String(wh?.code || ''),
        warehouseNameAr: String(wh?.name_ar || ''),
        sourceName: String(row.source_name),
        sourceReference: row.source_reference ? String(row.source_reference) : null,
        notes: row.notes ? String(row.notes) : null,
        status: row.status as StockReceiptStatus,
        totalQuantity: Number(row.total_quantity ?? 0),
        totalCost: row.total_cost !== null && row.total_cost !== undefined ? Number(row.total_cost) : null,
        createdBy: String(row.created_by),
        createdByName: String(row.created_by_name || ''),
        submittedBy: row.submitted_by ? String(row.submitted_by) : null,
        submittedAt: row.submitted_at ? String(row.submitted_at) : null,
        approvedBy: row.approved_by ? String(row.approved_by) : null,
        approvedAt: row.approved_at ? String(row.approved_at) : null,
        rejectedBy: row.rejected_by ? String(row.rejected_by) : null,
        rejectedAt: row.rejected_at ? String(row.rejected_at) : null,
        rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
        postedBy: row.posted_by ? String(row.posted_by) : null,
        postedAt: row.posted_at ? String(row.posted_at) : null,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
        lines: mapReceiptLines(linesRaw),
      };
    });
  },

  async createDraftStockReceipt(
    isDemoMode: boolean,
    input: SaveStockReceiptInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      const wh = DEMO_WAREHOUSES.find((w) => w.id === input.warehouseId);
      if (!wh || !wh.isActive) throw new Error('المستودع المحدد غير موجود أو موقوف.');
      const newId = `demo-rcv-${Date.now()}`;
      const mappedLines: StockReceiptLine[] = input.lines.map((l, idx) => {
        const item = DEMO_ITEMS.find((i) => i.id === l.itemId);
        const unit = DEMO_MEASURE_UNITS.find((u) => u.id === l.unitId);
        const lineTotal =
          l.unitCost !== null ? Number((l.quantity * l.unitCost).toFixed(4)) : null;
        return {
          id: `demo-rcvl-${Date.now()}-${idx}`,
          receiptId: newId,
          lineNo: idx + 1,
          itemId: l.itemId,
          itemCode: item?.code || '',
          itemNameAr: item?.nameAr || '',
          unitId: l.unitId,
          unitNameAr: unit?.nameAr || '',
          allowFractional: Boolean(unit?.allowFractional),
          hasSize: Boolean(item?.hasSize),
          hasVariant: Boolean(item?.hasVariant),
          quantity: l.quantity,
          unitCost: l.unitCost,
          lineTotal,
          variantLabel: l.variantLabel?.trim() || null,
          notes: l.notes?.trim() || null,
        };
      });
      const pricedLines = mappedLines.filter((l) => l.lineTotal !== null);
      const totalCost =
        pricedLines.length > 0
          ? pricedLines.reduce((acc, l) => acc + (l.lineTotal ?? 0), 0)
          : null;

      DEMO_STOCK_RECEIPTS.unshift({
        id: newId,
        receiptNumber: `RCV-2026-${String(DEMO_STOCK_RECEIPTS.length + 1).padStart(5, '0')}`,
        receiptDate: input.receiptDate,
        warehouseId: input.warehouseId,
        warehouseCode: wh.code,
        warehouseNameAr: wh.nameAr,
        sourceName: input.sourceName.trim(),
        sourceReference: input.sourceReference?.trim() || null,
        notes: input.notes?.trim() || null,
        status: 'draft',
        totalQuantity: mappedLines.reduce((acc, l) => acc + l.quantity, 0),
        totalCost,
        createdBy: actorId,
        createdByName: actorName,
        submittedBy: null,
        submittedAt: null,
        approvedBy: null,
        approvedAt: null,
        rejectedBy: null,
        rejectedAt: null,
        rejectionReason: null,
        postedBy: null,
        postedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        lines: mappedLines,
      });
      return newId;
    }

    const supabase = requireLiveClient();
    const linesPayload = input.lines.map((l) => ({
      item_id: l.itemId,
      unit_id: l.unitId,
      quantity: l.quantity,
      unit_cost: l.unitCost !== null ? l.unitCost : null,
      variant_label: l.variantLabel?.trim() || null,
      notes: l.notes?.trim() || null,
    }));

    const {data, error} = await supabase.rpc('create_draft_stock_receipt', {
      p_receipt_date: input.receiptDate,
      p_warehouse_id: input.warehouseId,
      p_source_name: input.sourceName.trim(),
      p_source_reference: input.sourceReference?.trim() || null,
      p_notes: input.notes?.trim() || null,
      p_lines: linesPayload,
    });

    if (error) throw new Error(formatDbError(error.message));
    return String(data);
  },

  async updateDraftStockReceipt(
    isDemoMode: boolean,
    receiptId: string,
    input: SaveStockReceiptInput,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_RECEIPTS.find((r) => r.id === receiptId);
      if (!target) throw new Error('سند الاستلام غير موجود.');
      if (!['draft', 'rejected'].includes(target.status)) {
        throw new Error('لا يمكن تعديل سند استلام بعد إرساله للاعتماد أو ترحيله.');
      }
      const wh = DEMO_WAREHOUSES.find((w) => w.id === input.warehouseId);
      if (!wh) throw new Error('المستودع غير موجود.');
      const mappedLines: StockReceiptLine[] = input.lines.map((l, idx) => {
        const item = DEMO_ITEMS.find((i) => i.id === l.itemId);
        const unit = DEMO_MEASURE_UNITS.find((u) => u.id === l.unitId);
        const lineTotal =
          l.unitCost !== null ? Number((l.quantity * l.unitCost).toFixed(4)) : null;
        return {
          id: `demo-rcvl-${Date.now()}-${idx}`,
          receiptId,
          lineNo: idx + 1,
          itemId: l.itemId,
          itemCode: item?.code || '',
          itemNameAr: item?.nameAr || '',
          unitId: l.unitId,
          unitNameAr: unit?.nameAr || '',
          allowFractional: Boolean(unit?.allowFractional),
          hasSize: Boolean(item?.hasSize),
          hasVariant: Boolean(item?.hasVariant),
          quantity: l.quantity,
          unitCost: l.unitCost,
          lineTotal,
          variantLabel: l.variantLabel?.trim() || null,
          notes: l.notes?.trim() || null,
        };
      });
      const pricedLines = mappedLines.filter((l) => l.lineTotal !== null);
      target.receiptDate = input.receiptDate;
      target.warehouseId = input.warehouseId;
      target.warehouseCode = wh.code;
      target.warehouseNameAr = wh.nameAr;
      target.sourceName = input.sourceName.trim();
      target.sourceReference = input.sourceReference?.trim() || null;
      target.notes = input.notes?.trim() || null;
      target.status = 'draft';
      target.rejectionReason = null;
      target.totalQuantity = mappedLines.reduce((acc, l) => acc + l.quantity, 0);
      target.totalCost =
        pricedLines.length > 0
          ? pricedLines.reduce((acc, l) => acc + (l.lineTotal ?? 0), 0)
          : null;
      target.lines = mappedLines;
      target.updatedAt = new Date().toISOString();
      return;
    }

    const supabase = requireLiveClient();
    const linesPayload = input.lines.map((l) => ({
      item_id: l.itemId,
      unit_id: l.unitId,
      quantity: l.quantity,
      unit_cost: l.unitCost !== null ? l.unitCost : null,
      variant_label: l.variantLabel?.trim() || null,
      notes: l.notes?.trim() || null,
    }));

    const {error} = await supabase.rpc('update_draft_stock_receipt', {
      p_receipt_id: receiptId,
      p_receipt_date: input.receiptDate,
      p_warehouse_id: input.warehouseId,
      p_source_name: input.sourceName.trim(),
      p_source_reference: input.sourceReference?.trim() || null,
      p_notes: input.notes?.trim() || null,
      p_lines: linesPayload,
    });

    if (error) throw new Error(formatDbError(error.message));
  },

  async submitStockReceipt(isDemoMode: boolean, receiptId: string, notes?: string): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_RECEIPTS.find((r) => r.id === receiptId);
      if (!target) throw new Error('سند الاستلام غير موجود.');
      target.status = 'pending_approval';
      target.submittedAt = new Date().toISOString();
      target.rejectionReason = null;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('submit_stock_receipt', {
      p_receipt_id: receiptId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatDbError(error.message));
  },

  async approveStockReceipt(
    isDemoMode: boolean,
    receiptId: string,
    actorId?: string,
    notes?: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_RECEIPTS.find((r) => r.id === receiptId);
      if (!target) throw new Error('سند الاستلام غير موجود.');
      if (actorId && target.createdBy === actorId) {
        throw new Error('لا يسمح لمنشئ السند باعتماده بنفسه (فصل المهام).');
      }
      target.status = 'approved';
      target.approvedBy = actorId || null;
      target.approvedAt = new Date().toISOString();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('approve_stock_receipt', {
      p_receipt_id: receiptId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatDbError(error.message));
  },

  async rejectStockReceipt(isDemoMode: boolean, receiptId: string, reason: string): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_RECEIPTS.find((r) => r.id === receiptId);
      if (!target) throw new Error('سند الاستلام غير موجود.');
      target.status = 'rejected';
      target.rejectedAt = new Date().toISOString();
      target.rejectionReason = reason.trim();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('reject_stock_receipt', {
      p_receipt_id: receiptId,
      p_reason: reason.trim(),
    });
    if (error) throw new Error(formatDbError(error.message));
  },

  async postStockReceipt(
    isDemoMode: boolean,
    receiptId: string,
    actorId?: string,
    actorName?: string,
    notes?: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_RECEIPTS.find((r) => r.id === receiptId);
      if (!target) throw new Error('سند الاستلام غير موجود.');
      if (target.status === 'posted') throw new Error('تم ترحيل هذا السند مسبقاً.');
      if (target.status !== 'approved') throw new Error('يجب اعتماد السند قبل الترحيل.');
      const nowIso = new Date().toISOString();

      for (const line of target.lines) {
        const existingStock = DEMO_WAREHOUSE_STOCK.find(
          (ws) => ws.warehouseId === target.warehouseId && ws.itemId === line.itemId,
        );
        let newBalance = line.quantity;
        let beforeBalance = 0;
        if (existingStock) {
          beforeBalance = existingStock.quantityOnHand;
          existingStock.quantityOnHand = Number((existingStock.quantityOnHand + line.quantity).toFixed(4));
          existingStock.isLowStock =
            existingStock.minStockLevel > 0 &&
            existingStock.quantityOnHand <= existingStock.minStockLevel;
          existingStock.lastMovementAt = nowIso;
          existingStock.updatedAt = nowIso;
          newBalance = existingStock.quantityOnHand;
        } else {
          const item = DEMO_ITEMS.find((i) => i.id === line.itemId);
          const wh = DEMO_WAREHOUSES.find((w) => w.id === target.warehouseId);
          const minLvl = item?.minStockLevel ?? 0;
          DEMO_WAREHOUSE_STOCK.push({
            id: `demo-ws-${Date.now()}-${line.lineNo}`,
            warehouseId: target.warehouseId,
            warehouseCode: target.warehouseCode,
            warehouseNameAr: target.warehouseNameAr,
            warehouseType: wh?.warehouseType || 'general',
            itemId: line.itemId,
            itemCode: line.itemCode,
            itemNameAr: line.itemNameAr,
            categoryNameAr: item?.categoryNameAr || '',
            unitNameAr: line.unitNameAr,
            quantityOnHand: line.quantity,
            minStockLevel: minLvl,
            isLowStock: minLvl > 0 && line.quantity <= minLvl,
            lastMovementAt: nowIso,
            updatedAt: nowIso,
          });
        }

        DEMO_STOCK_MOVEMENTS.unshift({
          id: `demo-mov-${Date.now()}-${line.lineNo}`,
          movementNumber: `MOV-2026-${String(DEMO_STOCK_MOVEMENTS.length + 1).padStart(6, '0')}`,
          itemId: line.itemId,
          itemCode: line.itemCode,
          itemNameAr: line.itemNameAr,
          warehouseId: target.warehouseId,
          warehouseCode: target.warehouseCode,
          warehouseNameAr: target.warehouseNameAr,
          movementType: 'receipt_in',
          documentType: 'stock_receipt',
          documentId: target.id,
          sourceLineId: line.id,
          documentNumber: target.receiptNumber,
          unitId: line.unitId,
          unitNameAr: line.unitNameAr,
          quantity: line.quantity,
          signedQuantity: line.quantity,
          unitCost: line.unitCost,
          totalCost: line.lineTotal,
          balanceBefore: beforeBalance,
          balanceAfter: newBalance,
          movementDate: target.receiptDate,
          createdBy: actorId || 'demo',
          createdByName: actorName || 'المدير العام',
          createdAt: nowIso,
        });
      }

      target.status = 'posted';
      target.postedBy = actorId || null;
      target.postedAt = nowIso;
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('post_stock_receipt', {
      p_receipt_id: receiptId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatDbError(error.message));
  },

  async fetchStockMovements(
    isDemoMode: boolean,
    filters: StockMovementFilters = {},
  ): Promise<StockMovement[]> {
    if (isDemoMode) {
      return DEMO_STOCK_MOVEMENTS.filter((m) => {
        if (filters.warehouseId && m.warehouseId !== filters.warehouseId) return false;
        if (filters.itemId && m.itemId !== filters.itemId) return false;
        if (filters.movementType && m.movementType !== filters.movementType) return false;
        if (filters.fromDate && m.movementDate < filters.fromDate) return false;
        if (filters.toDate && m.movementDate > filters.toDate) return false;
        return true;
      });
    }

    const supabase = requireLiveClient();
    let query = supabase
      .from('stock_movements')
      .select(
        `
        id, movement_number, item_id, warehouse_id, movement_type, document_type,
        document_id, source_line_id, document_number, unit_id, quantity, signed_quantity,
        unit_cost, total_cost, balance_before, balance_after, movement_date, created_by, created_by_name, created_at,
        items(code, name_ar),
        warehouses(code, name_ar),
        measure_units(name_ar)
      `,
      )
      .order('movement_date', {ascending: false})
      .order('created_at', {ascending: false})
      .limit(300);

    if (filters.warehouseId) query = query.eq('warehouse_id', filters.warehouseId);
    if (filters.itemId) query = query.eq('item_id', filters.itemId);
    if (filters.movementType) query = query.eq('movement_type', filters.movementType);
    if (filters.fromDate) query = query.gte('movement_date', filters.fromDate);
    if (filters.toDate) query = query.lte('movement_date', filters.toDate);

    const {data, error} = await query;
    if (error) throw new Error(formatDbError(error.message));

    return (data ?? []).map((row: Record<string, unknown>) => {
      const item = row.items as {code?: string; name_ar?: string} | null | undefined;
      const wh = row.warehouses as {code?: string; name_ar?: string} | null | undefined;
      const unit = row.measure_units as {name_ar?: string} | null | undefined;

      return {
        id: String(row.id),
        movementNumber: String(row.movement_number),
        itemId: String(row.item_id),
        itemCode: String(item?.code || ''),
        itemNameAr: String(item?.name_ar || ''),
        warehouseId: String(row.warehouse_id),
        warehouseCode: String(wh?.code || ''),
        warehouseNameAr: String(wh?.name_ar || ''),
        movementType: (row.movement_type as StockMovementType) || 'receipt_in',
        documentType: String(row.document_type),
        documentId: String(row.document_id),
        sourceLineId: String(row.source_line_id),
        documentNumber: String(row.document_number),
        unitId: String(row.unit_id),
        unitNameAr: String(unit?.name_ar || ''),
        quantity: Number(row.quantity),
        signedQuantity: Number(row.signed_quantity),
        unitCost: row.unit_cost !== null && row.unit_cost !== undefined ? Number(row.unit_cost) : null,
        totalCost: row.total_cost !== null && row.total_cost !== undefined ? Number(row.total_cost) : null,
        balanceBefore:
          row.balance_before !== null && row.balance_before !== undefined
            ? Number(row.balance_before)
            : null,
        balanceAfter: Number(row.balance_after),
        movementDate: String(row.movement_date),
        createdBy: String(row.created_by),
        createdByName: String(row.created_by_name || ''),
        createdAt: String(row.created_at),
      };
    });
  },

  ...inventoryOperationsService,
};

export type {
  ApproveIssueLineInput,
  OpenStockCountInput,
  SaveStockCountLineInput,
  SaveStockIssueInput,
  SaveStockTransferInput,
  StockIssueLineInput,
  StockTransferLineInput,
} from '@/src/services/inventoryOperationsService';
