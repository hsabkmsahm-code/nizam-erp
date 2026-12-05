import {getSupabaseClient, getSupabaseInitState} from '@/src/lib/supabaseClient';
import {
  DEMO_ITEMS,
  DEMO_MEASURE_UNITS,
  DEMO_STOCK_ISSUES,
  DEMO_STOCK_MOVEMENTS,
  DEMO_WAREHOUSES,
  DEMO_WAREHOUSE_STOCK,
} from '@/src/services/inventoryDemoData';
import {
  DEMO_BATCH_KIT_PLANS,
  DEMO_CUSTODY_ITEMS,
  DEMO_CUSTODY_LEDGER,
  DEMO_DAMAGE_LOSS_REPORTS,
  DEMO_KIT_DELIVERIES,
  DEMO_KIT_EXCHANGES,
  DEMO_KIT_RETURNS,
  DEMO_LEDGER_TRAINEE_MAP,
  DEMO_MISSION_KIT_ITEMS,
  DEMO_MISSION_KIT_TYPES,
  DEMO_MISSION_POSTED_ISSUE,
  DEMO_TRAINEES,
  DEMO_TRAINEE_STATUSES,
  DEMO_TRAINING_BATCHES,
  DEMO_TRAINING_COURSES,
} from '@/src/services/missionsDemoData';
import type {
  BatchKitPlan,
  BatchKitPlanAvailabilityRow,
  CustodyClearanceStatus,
  DamageLossScope,
  DamageLossType,
  ExchangeReturnCondition,
  KitConditionGrade,
  KitCustodyKind,
  KitDamageLossReport,
  MissionDocStatus,
  MissionKitItemConfig,
  MissionKitType,
  ReturnOutcomeType,
  ReturnPieceCondition,
  ReturnTriggerType,
  RptBatchPlannedVsActualRow,
  RptKitDamageLossRow,
  RptKitExchangeRow,
  RptKitReturnRow,
  RptSizesRequiredVsAvailableRow,
  RptTraineeCustodyRow,
  Trainee,
  TraineeCustodyItem,
  TraineeCustodyLedgerEntry,
  TraineeKitDelivery,
  TraineeKitExchange,
  TraineeKitReturn,
  TraineeStatusOption,
  TrainingBatch,
  TrainingBatchStatus,
  TrainingCourse,
  TrainingCourseStatus,
  UnallocatedMissionIssueLine,
} from '@/src/types/erp';

export interface SaveCourseInput {
  id?: string;
  code: string;
  nameAr: string;
  description?: string;
  startDate: string;
  endDate?: string;
  status: TrainingCourseStatus;
}

export interface SaveBatchInput {
  id?: string;
  courseId: string;
  code: string;
  nameAr: string;
  startDate: string;
  endDate?: string;
  targetTraineesCount: number;
  status: TrainingBatchStatus;
  notes?: string;
}

export interface SaveTraineeInput {
  id?: string;
  traineeNumber: string;
  fullName: string;
  courseId: string;
  batchId: string;
  enrollmentDate: string;
  statusCode: string;
  adminNotes?: string;
}

export interface SaveKitItemConfigInput {
  id?: string;
  itemId: string;
  kitTypeId: string;
  custodyKind: KitCustodyKind;
  isExchangeable: boolean;
  requiresSize: boolean;
  requiresVariant: boolean;
  defaultCondition: KitConditionGrade;
  notes?: string;
  isActive: boolean;
}

export interface SaveBatchKitPlanInput {
  id?: string;
  planNumber?: string;
  batchId: string;
  warehouseId?: string;
  notes?: string;
  lines: {
    itemId: string;
    unitId: string;
    quantityPerTrainee: number;
    requiredVariantLabel?: string;
    sizeDistribution?: Record<string, number>;
    notes?: string;
  }[];
}

export interface SaveKitDeliveryInput {
  traineeId: string;
  deliveryDate: string;
  stockIssueId: string;
  recipientName: string;
  notes?: string;
  lines: {
    stockIssueLineId: string;
    plannedQuantity: number;
    deliveredQuantity: number;
    variantLabel?: string;
    deliveryCondition?: KitConditionGrade;
    notes?: string;
  }[];
}

export interface SaveKitExchangeInput {
  traineeId: string;
  exchangeDate: string;
  warehouseId: string;
  replacementStockIssueId?: string;
  notes?: string;
  lines: {
    custodyItemId: string;
    returnedCondition: ExchangeReturnCondition;
    exchangeReason: string;
    replacementItemId?: string;
    replacementVariantLabel?: string;
    replacementStockIssueLineId?: string;
    quantity: number;
    notes?: string;
  }[];
}

export interface SaveKitReturnInput {
  traineeId: string;
  returnDate: string;
  warehouseId: string;
  returnTrigger: ReturnTriggerType;
  notes?: string;
  lines: {
    custodyItemId: string;
    returnedQuantity: number;
    returnOutcome: ReturnOutcomeType;
    pieceCondition?: ReturnPieceCondition;
    nonReturnReason?: string;
    notes?: string;
  }[];
}

export interface SaveDamageLossInput {
  reportDate: string;
  reportType: DamageLossType;
  reportScope: DamageLossScope;
  traineeId?: string;
  warehouseId?: string;
  reason: string;
  description: string;
  attachmentPaths?: string[];
  lines: {
    custodyItemId?: string;
    itemId?: string;
    variantLabel?: string;
    quantity: number;
    notes?: string;
  }[];
}

export interface MissionsReportFilters {
  courseId?: string;
  batchId?: string;
  itemId?: string;
  fromDate?: string;
  toDate?: string;
  onlyPendingClearance?: boolean;
}

function requireLiveClient() {
  const client = getSupabaseClient();
  if (!client) {
    const state = getSupabaseInitState();
    throw new Error(state.errorMessage || 'اتصال النظام بقاعدة البيانات غير مهيأ حالياً.');
  }
  return client;
}

function formatPhase23Error(message: string): string {
  const lower = message.toLowerCase();
  if (
    lower.includes('could not find the table') ||
    lower.includes('does not exist') ||
    lower.includes('schema cache') ||
    lower.includes('could not find the function')
  ) {
    return 'وحدة المهمات والتجهيزات غير مفعلة حالياً في قاعدة البيانات.';
  }
  return message;
}

export const missionsService = {
  // ==========================================================================
  // 1. Training Courses & Batches
  // ==========================================================================
  async fetchCourses(isDemoMode: boolean): Promise<TrainingCourse[]> {
    if (isDemoMode) return [...DEMO_TRAINING_COURSES];
    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('training_courses')
      .select('*')
      .order('start_date', {ascending: false});
    if (error) throw new Error(formatPhase23Error(error.message));
    return (data ?? []).map((r: Record<string, unknown>) => ({
      id: String(r.id),
      code: String(r.code),
      nameAr: String(r.name_ar),
      description: r.description ? String(r.description) : null,
      startDate: String(r.start_date),
      endDate: r.end_date ? String(r.end_date) : null,
      status: r.status as TrainingCourseStatus,
      createdBy: String(r.created_by),
      createdByName: String(r.created_by_name || ''),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  },

  async saveCourse(
    isDemoMode: boolean,
    input: SaveCourseInput,
    actorId: string,
    actorName: string,
  ): Promise<void> {
    if (isDemoMode) {
      const nowIso = new Date().toISOString();
      if (input.id) {
        const target = DEMO_TRAINING_COURSES.find((c) => c.id === input.id);
        if (!target) throw new Error('الدورة غير موجودة.');
        target.code = input.code.trim().toUpperCase();
        target.nameAr = input.nameAr.trim();
        target.description = input.description?.trim() || null;
        target.startDate = input.startDate;
        target.endDate = input.endDate || null;
        target.status = input.status;
        target.updatedAt = nowIso;
        return;
      }
      DEMO_TRAINING_COURSES.unshift({
        id: `demo-crs-${Date.now()}`,
        code: input.code.trim().toUpperCase(),
        nameAr: input.nameAr.trim(),
        description: input.description?.trim() || null,
        startDate: input.startDate,
        endDate: input.endDate || null,
        status: input.status,
        createdBy: actorId,
        createdByName: actorName,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      return;
    }

    const supabase = requireLiveClient();
    const payload = {
      code: input.code.trim().toUpperCase(),
      name_ar: input.nameAr.trim(),
      description: input.description?.trim() || null,
      start_date: input.startDate,
      end_date: input.endDate || null,
      status: input.status,
      updated_at: new Date().toISOString(),
    };
    if (input.id) {
      const {error} = await supabase.from('training_courses').update(payload).eq('id', input.id);
      if (error) throw new Error(formatPhase23Error(error.message));
    } else {
      const {error} = await supabase
        .from('training_courses')
        .insert({...payload, created_by: actorId, created_by_name: actorName});
      if (error) throw new Error(formatPhase23Error(error.message));
    }
  },

  async fetchBatches(isDemoMode: boolean): Promise<TrainingBatch[]> {
    if (isDemoMode) return [...DEMO_TRAINING_BATCHES];
    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('training_batches')
      .select('*, training_courses(code, name_ar)')
      .order('start_date', {ascending: false});
    if (error) throw new Error(formatPhase23Error(error.message));
    return (data ?? []).map((r: Record<string, unknown>) => {
      const crs = r.training_courses as {code?: string; name_ar?: string} | null | undefined;
      return {
        id: String(r.id),
        courseId: String(r.course_id),
        courseCode: String(crs?.code || ''),
        courseNameAr: String(crs?.name_ar || ''),
        code: String(r.code),
        nameAr: String(r.name_ar),
        startDate: String(r.start_date),
        endDate: r.end_date ? String(r.end_date) : null,
        targetTraineesCount: Number(r.target_trainees_count ?? 0),
        enrolledTraineesCount: Number(r.enrolled_trainees_count ?? 0),
        status: r.status as TrainingBatchStatus,
        closedAt: r.closed_at ? String(r.closed_at) : null,
        notes: r.notes ? String(r.notes) : null,
        createdBy: String(r.created_by),
        createdByName: String(r.created_by_name || ''),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      };
    });
  },

  async saveBatch(
    isDemoMode: boolean,
    input: SaveBatchInput,
    actorId: string,
    actorName: string,
  ): Promise<void> {
    if (isDemoMode) {
      const crs = DEMO_TRAINING_COURSES.find((c) => c.id === input.courseId);
      if (!crs) throw new Error('الدورة التدريبية غير موجودة.');
      const nowIso = new Date().toISOString();
      const closedAt = input.status === 'closed' ? nowIso : null;
      if (input.id) {
        const target = DEMO_TRAINING_BATCHES.find((b) => b.id === input.id);
        if (!target) throw new Error('الدفعة غير موجودة.');
        target.courseId = input.courseId;
        target.courseCode = crs.code;
        target.courseNameAr = crs.nameAr;
        target.code = input.code.trim().toUpperCase();
        target.nameAr = input.nameAr.trim();
        target.startDate = input.startDate;
        target.endDate = input.endDate || null;
        target.targetTraineesCount = input.targetTraineesCount;
        target.status = input.status;
        target.closedAt = closedAt;
        target.notes = input.notes?.trim() || null;
        target.updatedAt = nowIso;
        return;
      }
      DEMO_TRAINING_BATCHES.unshift({
        id: `demo-bat-${Date.now()}`,
        courseId: input.courseId,
        courseCode: crs.code,
        courseNameAr: crs.nameAr,
        code: input.code.trim().toUpperCase(),
        nameAr: input.nameAr.trim(),
        startDate: input.startDate,
        endDate: input.endDate || null,
        targetTraineesCount: input.targetTraineesCount,
        enrolledTraineesCount: 0,
        status: input.status,
        closedAt,
        notes: input.notes?.trim() || null,
        createdBy: actorId,
        createdByName: actorName,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      return;
    }

    const supabase = requireLiveClient();
    const payload = {
      course_id: input.courseId,
      code: input.code.trim().toUpperCase(),
      name_ar: input.nameAr.trim(),
      start_date: input.startDate,
      end_date: input.endDate || null,
      target_trainees_count: input.targetTraineesCount,
      status: input.status,
      closed_at: input.status === 'closed' ? new Date().toISOString() : null,
      closed_by: input.status === 'closed' ? actorId : null,
      notes: input.notes?.trim() || null,
      updated_at: new Date().toISOString(),
    };
    if (input.id) {
      const {error} = await supabase.from('training_batches').update(payload).eq('id', input.id);
      if (error) throw new Error(formatPhase23Error(error.message));
    } else {
      const {error} = await supabase
        .from('training_batches')
        .insert({...payload, created_by: actorId, created_by_name: actorName});
      if (error) throw new Error(formatPhase23Error(error.message));
    }
  },

  // ==========================================================================
  // 2. Trainees & Configurable Statuses
  // ==========================================================================
  async fetchTraineeStatuses(isDemoMode: boolean): Promise<TraineeStatusOption[]> {
    if (isDemoMode) return [...DEMO_TRAINEE_STATUSES];
    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('trainee_statuses')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', {ascending: true});
    if (error) throw new Error(formatPhase23Error(error.message));
    return (data ?? []).map((r: Record<string, unknown>) => ({
      code: String(r.code),
      nameAr: String(r.name_ar),
      descriptionAr: r.description_ar ? String(r.description_ar) : null,
      isTerminal: Boolean(r.is_terminal),
      requiresClearance: Boolean(r.requires_clearance),
      sortOrder: Number(r.sort_order ?? 0),
      isActive: Boolean(r.is_active),
    }));
  },

  async fetchTrainees(isDemoMode: boolean): Promise<Trainee[]> {
    if (isDemoMode) return [...DEMO_TRAINEES];
    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('trainees')
      .select('*, training_courses(code, name_ar), training_batches(code, name_ar), trainee_statuses(name_ar)')
      .order('created_at', {ascending: false});
    if (error) throw new Error(formatPhase23Error(error.message));
    return (data ?? []).map((r: Record<string, unknown>) => {
      const crs = r.training_courses as {code?: string; name_ar?: string} | null | undefined;
      const bat = r.training_batches as {code?: string; name_ar?: string} | null | undefined;
      const st = r.trainee_statuses as {name_ar?: string} | null | undefined;
      return {
        id: String(r.id),
        traineeNumber: String(r.trainee_number),
        fullName: String(r.full_name),
        courseId: String(r.course_id),
        courseCode: String(crs?.code || ''),
        courseNameAr: String(crs?.name_ar || ''),
        batchId: String(r.batch_id),
        batchCode: String(bat?.code || ''),
        batchNameAr: String(bat?.name_ar || ''),
        enrollmentDate: String(r.enrollment_date),
        statusCode: String(r.status_code),
        statusNameAr: String(st?.name_ar || r.status_code),
        adminNotes: r.admin_notes ? String(r.admin_notes) : null,
        custodyClosed: Boolean(r.custody_closed),
        custodyClosedAt: r.custody_closed_at ? String(r.custody_closed_at) : null,
        custodyClosureNotes: r.custody_closure_notes ? String(r.custody_closure_notes) : null,
        createdBy: String(r.created_by),
        createdByName: String(r.created_by_name || ''),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      };
    });
  },

  async saveTrainee(
    isDemoMode: boolean,
    input: SaveTraineeInput,
    actorId: string,
    actorName: string,
  ): Promise<void> {
    if (isDemoMode) {
      const crs = DEMO_TRAINING_COURSES.find((c) => c.id === input.courseId);
      const bat = DEMO_TRAINING_BATCHES.find((b) => b.id === input.batchId);
      const st = DEMO_TRAINEE_STATUSES.find((s) => s.code === input.statusCode);
      if (!crs || !bat) throw new Error('الدورة أو الدفعة المحددة غير موجودة.');
      const nowIso = new Date().toISOString();
      if (input.id) {
        const target = DEMO_TRAINEES.find((t) => t.id === input.id);
        if (!target) throw new Error('المتدرب غير موجود.');
        target.traineeNumber = input.traineeNumber.trim().toUpperCase();
        target.fullName = input.fullName.trim();
        target.courseId = crs.id;
        target.courseCode = crs.code;
        target.courseNameAr = crs.nameAr;
        target.batchId = bat.id;
        target.batchCode = bat.code;
        target.batchNameAr = bat.nameAr;
        target.enrollmentDate = input.enrollmentDate;
        target.statusCode = input.statusCode;
        target.statusNameAr = st?.nameAr || input.statusCode;
        target.adminNotes = input.adminNotes?.trim() || null;
        target.updatedAt = nowIso;
        return;
      }
      DEMO_TRAINEES.unshift({
        id: `demo-trn-${Date.now()}`,
        traineeNumber: input.traineeNumber.trim().toUpperCase(),
        fullName: input.fullName.trim(),
        courseId: crs.id,
        courseCode: crs.code,
        courseNameAr: crs.nameAr,
        batchId: bat.id,
        batchCode: bat.code,
        batchNameAr: bat.nameAr,
        enrollmentDate: input.enrollmentDate,
        statusCode: input.statusCode,
        statusNameAr: st?.nameAr || input.statusCode,
        adminNotes: input.adminNotes?.trim() || null,
        custodyClosed: false,
        custodyClosedAt: null,
        custodyClosureNotes: null,
        createdBy: actorId,
        createdByName: actorName,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      bat.enrolledTraineesCount = DEMO_TRAINEES.filter((t) => t.batchId === bat.id).length;
      return;
    }

    const supabase = requireLiveClient();
    const payload = {
      trainee_number: input.traineeNumber.trim().toUpperCase(),
      full_name: input.fullName.trim(),
      course_id: input.courseId,
      batch_id: input.batchId,
      enrollment_date: input.enrollmentDate,
      status_code: input.statusCode,
      admin_notes: input.adminNotes?.trim() || null,
      updated_at: new Date().toISOString(),
    };
    if (input.id) {
      const {error} = await supabase.from('trainees').update(payload).eq('id', input.id);
      if (error) throw new Error(formatPhase23Error(error.message));
    } else {
      const {error} = await supabase
        .from('trainees')
        .insert({...payload, created_by: actorId, created_by_name: actorName});
      if (error) throw new Error(formatPhase23Error(error.message));
    }
  },

  async closeTraineeCustody(isDemoMode: boolean, traineeId: string, notes?: string): Promise<void> {
    if (isDemoMode) {
      const t = DEMO_TRAINEES.find((row) => row.id === traineeId);
      if (!t) throw new Error('المتدرب غير موجود.');
      if (t.custodyClosed) throw new Error('عهدة المتدرب مغلقة مسبقاً.');
      const unresolved = DEMO_CUSTODY_ITEMS.filter(
        (c) =>
          c.traineeId === traineeId &&
          c.custodyKind === 'returnable' &&
          c.remainingQuantity > 0 &&
          !(c.clearanceStatus === 'not_returned' && c.nonReturnReason),
      );
      if (unresolved.length > 0) {
        throw new Error(
          `لا يمكن إغلاق عهدة المتدرب لوجود (${unresolved.length}) بنود قابلة للاسترجاع لم تُسترجع أو يُعتمد سبب عدم إرجاعها بعد.`,
        );
      }
      for (const c of DEMO_CUSTODY_ITEMS) {
        if (c.traineeId === traineeId && !['not_returned', 'consumable_exempt'].includes(c.clearanceStatus)) {
          c.clearanceStatus = 'closed';
        }
      }
      t.custodyClosed = true;
      t.custodyClosedAt = new Date().toISOString();
      t.custodyClosureNotes = notes?.trim() || null;
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('close_trainee_custody', {
      p_trainee_id: traineeId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase23Error(error.message));
  },

  // ==========================================================================
  // 3. Kit Types, Kit Item Config & Batch Entitlement Plans
  // ==========================================================================
  async fetchKitTypes(isDemoMode: boolean): Promise<MissionKitType[]> {
    if (isDemoMode) return [...DEMO_MISSION_KIT_TYPES];
    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('mission_kit_types')
      .select('*')
      .order('sort_order', {ascending: true});
    if (error) throw new Error(formatPhase23Error(error.message));
    return (data ?? []).map((r: Record<string, unknown>) => ({
      id: String(r.id),
      code: String(r.code),
      nameAr: String(r.name_ar),
      descriptionAr: r.description_ar ? String(r.description_ar) : null,
      sortOrder: Number(r.sort_order ?? 0),
      isActive: Boolean(r.is_active),
    }));
  },

  async fetchKitItemConfigs(isDemoMode: boolean): Promise<MissionKitItemConfig[]> {
    if (isDemoMode) return [...DEMO_MISSION_KIT_ITEMS];
    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('mission_kit_items')
      .select('*, items(code, name_ar, base_unit_id, measure_units(name_ar)), mission_kit_types(name_ar)')
      .order('created_at', {ascending: false});
    if (error) throw new Error(formatPhase23Error(error.message));
    return (data ?? []).map((r: Record<string, unknown>) => {
      const itm = r.items as {
        code?: string;
        name_ar?: string;
        base_unit_id?: string;
        measure_units?: {name_ar?: string} | null;
      } | null | undefined;
      const kt = r.mission_kit_types as {name_ar?: string} | null | undefined;
      return {
        id: String(r.id),
        itemId: String(r.item_id),
        itemCode: String(itm?.code || ''),
        itemNameAr: String(itm?.name_ar || ''),
        baseUnitId: String(itm?.base_unit_id || ''),
        baseUnitNameAr: String(itm?.measure_units?.name_ar || ''),
        kitTypeId: String(r.kit_type_id),
        kitTypeNameAr: String(kt?.name_ar || ''),
        custodyKind: r.custody_kind as KitCustodyKind,
        isExchangeable: Boolean(r.is_exchangeable),
        requiresSize: Boolean(r.requires_size),
        requiresVariant: Boolean(r.requires_variant),
        defaultCondition: r.default_condition as KitConditionGrade,
        notes: r.notes ? String(r.notes) : null,
        isActive: Boolean(r.is_active),
      };
    });
  },

  async saveKitItemConfig(
    isDemoMode: boolean,
    input: SaveKitItemConfigInput,
    actorId: string,
  ): Promise<void> {
    if (isDemoMode) {
      const itm = DEMO_ITEMS.find((i) => i.id === input.itemId);
      const kt = DEMO_MISSION_KIT_TYPES.find((k) => k.id === input.kitTypeId);
      if (!itm || !kt) throw new Error('الصنف أو تصنيف المهمة غير موجود.');
      const existing = DEMO_MISSION_KIT_ITEMS.find((m) => m.id === input.id || m.itemId === input.itemId);
      if (existing) {
        existing.kitTypeId = kt.id;
        existing.kitTypeNameAr = kt.nameAr;
        existing.custodyKind = input.custodyKind;
        existing.isExchangeable = input.isExchangeable;
        existing.requiresSize = input.requiresSize;
        existing.requiresVariant = input.requiresVariant;
        existing.defaultCondition = input.defaultCondition;
        existing.notes = input.notes?.trim() || null;
        existing.isActive = input.isActive;
        return;
      }
      DEMO_MISSION_KIT_ITEMS.unshift({
        id: `demo-mki-${Date.now()}`,
        itemId: itm.id,
        itemCode: itm.code,
        itemNameAr: itm.nameAr,
        baseUnitId: itm.baseUnitId,
        baseUnitNameAr: itm.baseUnitNameAr,
        kitTypeId: kt.id,
        kitTypeNameAr: kt.nameAr,
        custodyKind: input.custodyKind,
        isExchangeable: input.isExchangeable,
        requiresSize: input.requiresSize,
        requiresVariant: input.requiresVariant,
        defaultCondition: input.defaultCondition,
        notes: input.notes?.trim() || null,
        isActive: input.isActive,
      });
      return;
    }

    const supabase = requireLiveClient();
    const payload = {
      item_id: input.itemId,
      kit_type_id: input.kitTypeId,
      custody_kind: input.custodyKind,
      is_exchangeable: input.isExchangeable,
      requires_size: input.requiresSize,
      requires_variant: input.requiresVariant,
      default_condition: input.defaultCondition,
      notes: input.notes?.trim() || null,
      is_active: input.isActive,
      updated_at: new Date().toISOString(),
    };
    if (input.id) {
      const {error} = await supabase.from('mission_kit_items').update(payload).eq('id', input.id);
      if (error) throw new Error(formatPhase23Error(error.message));
    } else {
      const {error} = await supabase
        .from('mission_kit_items')
        .upsert({...payload, created_by: actorId}, {onConflict: 'item_id'});
      if (error) throw new Error(formatPhase23Error(error.message));
    }
  },

  async fetchBatchKitPlans(isDemoMode: boolean): Promise<BatchKitPlan[]> {
    if (isDemoMode) return [...DEMO_BATCH_KIT_PLANS];
    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('batch_kit_plans')
      .select(
        `*, training_batches(code, name_ar, training_courses(name_ar)), warehouses(name_ar),
         batch_kit_plan_lines(*, items(code, name_ar), measure_units(name_ar))`,
      )
      .order('created_at', {ascending: false});
    if (error) throw new Error(formatPhase23Error(error.message));

    return (data ?? []).map((r: Record<string, unknown>) => {
      const bat = r.training_batches as
        | {code?: string; name_ar?: string; training_courses?: {name_ar?: string} | null}
        | null
        | undefined;
      const wh = r.warehouses as {name_ar?: string} | null | undefined;
      const linesRaw = (r.batch_kit_plan_lines as Record<string, unknown>[] | null | undefined) ?? [];
      return {
        id: String(r.id),
        planNumber: String(r.plan_number),
        batchId: String(r.batch_id),
        batchCode: String(bat?.code || ''),
        batchNameAr: String(bat?.name_ar || ''),
        courseNameAr: String(bat?.training_courses?.name_ar || ''),
        warehouseId: r.warehouse_id ? String(r.warehouse_id) : null,
        warehouseNameAr: wh?.name_ar ? String(wh.name_ar) : null,
        notes: r.notes ? String(r.notes) : null,
        isActive: Boolean(r.is_active),
        createdByName: String(r.created_by_name || ''),
        createdAt: String(r.created_at),
        lines: linesRaw
          .map((l) => {
            const itm = l.items as {code?: string; name_ar?: string} | null | undefined;
            const unit = l.measure_units as {name_ar?: string} | null | undefined;
            return {
              id: String(l.id),
              planId: String(l.plan_id),
              lineNo: Number(l.line_no),
              itemId: String(l.item_id),
              itemCode: String(itm?.code || ''),
              itemNameAr: String(itm?.name_ar || ''),
              unitId: String(l.unit_id),
              unitNameAr: String(unit?.name_ar || ''),
              custodyKind: 'returnable' as KitCustodyKind,
              quantityPerTrainee: Number(l.quantity_per_trainee),
              requiredVariantLabel: l.required_variant_label ? String(l.required_variant_label) : null,
              sizeDistribution: (l.size_distribution as Record<string, number>) || {},
              notes: l.notes ? String(l.notes) : null,
            };
          })
          .sort((a, b) => a.lineNo - b.lineNo),
      };
    });
  },

  async saveBatchKitPlan(
    isDemoMode: boolean,
    input: SaveBatchKitPlanInput,
    actorId: string,
    actorName: string,
  ): Promise<void> {
    if (isDemoMode) {
      const bat = DEMO_TRAINING_BATCHES.find((b) => b.id === input.batchId);
      const wh = input.warehouseId ? DEMO_WAREHOUSES.find((w) => w.id === input.warehouseId) : null;
      if (!bat) throw new Error('الدفعة غير موجودة.');
      const planId = input.id || `demo-plan-${Date.now()}`;
      const mappedLines = input.lines.map((l, idx) => {
        const itm = DEMO_ITEMS.find((i) => i.id === l.itemId);
        const unit = DEMO_MEASURE_UNITS.find((u) => u.id === l.unitId);
        const cfg = DEMO_MISSION_KIT_ITEMS.find((m) => m.itemId === l.itemId);
        return {
          id: `demo-planl-${Date.now()}-${idx}`,
          planId,
          lineNo: idx + 1,
          itemId: l.itemId,
          itemCode: itm?.code || '',
          itemNameAr: itm?.nameAr || '',
          unitId: l.unitId,
          unitNameAr: unit?.nameAr || '',
          custodyKind: cfg?.custodyKind || 'returnable',
          quantityPerTrainee: l.quantityPerTrainee,
          requiredVariantLabel: l.requiredVariantLabel?.trim() || null,
          sizeDistribution: l.sizeDistribution || {},
          notes: l.notes?.trim() || null,
        };
      });

      const existing = DEMO_BATCH_KIT_PLANS.find((p) => p.id === input.id || p.batchId === input.batchId);
      if (existing) {
        existing.warehouseId = input.warehouseId || null;
        existing.warehouseNameAr = wh?.nameAr || null;
        existing.notes = input.notes?.trim() || null;
        existing.lines = mappedLines;
        return;
      }
      DEMO_BATCH_KIT_PLANS.unshift({
        id: planId,
        planNumber: `BKP-2026-${String(DEMO_BATCH_KIT_PLANS.length + 1).padStart(5, '0')}`,
        batchId: bat.id,
        batchCode: bat.code,
        batchNameAr: bat.nameAr,
        courseNameAr: bat.courseNameAr,
        warehouseId: wh?.id || null,
        warehouseNameAr: wh?.nameAr || null,
        notes: input.notes?.trim() || null,
        isActive: true,
        createdByName: actorName,
        createdAt: new Date().toISOString(),
        lines: mappedLines,
      });
      return;
    }

    const supabase = requireLiveClient();
    let planId = input.id;
    if (planId) {
      const {error} = await supabase
        .from('batch_kit_plans')
        .update({
          warehouse_id: input.warehouseId || null,
          notes: input.notes?.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', planId);
      if (error) throw new Error(formatPhase23Error(error.message));
      const {error: delErr} = await supabase.from('batch_kit_plan_lines').delete().eq('plan_id', planId);
      if (delErr) throw new Error(formatPhase23Error(delErr.message));
    } else {
      const planNumber =
        input.planNumber?.trim() || `BKP-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
      const {data, error} = await supabase
        .from('batch_kit_plans')
        .insert({
          plan_number: planNumber,
          batch_id: input.batchId,
          warehouse_id: input.warehouseId || null,
          notes: input.notes?.trim() || null,
          created_by: actorId,
          created_by_name: actorName,
        })
        .select('id')
        .single();
      if (error || !data) throw new Error(formatPhase23Error(error?.message || 'تعذر حفظ الخطة.'));
      planId = String(data.id);
    }

    const {error: lineErr} = await supabase.from('batch_kit_plan_lines').insert(
      input.lines.map((l, idx) => ({
        plan_id: planId,
        line_no: idx + 1,
        item_id: l.itemId,
        unit_id: l.unitId,
        quantity_per_trainee: l.quantityPerTrainee,
        required_variant_label: l.requiredVariantLabel?.trim() || null,
        size_distribution: l.sizeDistribution || {},
        notes: l.notes?.trim() || null,
      })),
    );
    if (lineErr) throw new Error(formatPhase23Error(lineErr.message));
  },

  async getBatchPlanAvailability(
    isDemoMode: boolean,
    planId: string,
    warehouseId?: string,
  ): Promise<BatchKitPlanAvailabilityRow[]> {
    if (isDemoMode) {
      const plan = DEMO_BATCH_KIT_PLANS.find((p) => p.id === planId);
      if (!plan) return [];
      const bat = DEMO_TRAINING_BATCHES.find((b) => b.id === plan.batchId);
      const count = Math.max(bat?.enrolledTraineesCount ?? 0, bat?.targetTraineesCount ?? 0);
      const targetWh = warehouseId || plan.warehouseId;
      return plan.lines.map((l) => {
        const required = l.quantityPerTrainee * count;
        const available = DEMO_WAREHOUSE_STOCK.filter(
          (ws) => ws.itemId === l.itemId && (!targetWh || ws.warehouseId === targetWh),
        ).reduce((s, ws) => s + ws.quantityOnHand, 0);
        return {
          lineId: l.id,
          itemId: l.itemId,
          itemCode: l.itemCode,
          itemNameAr: l.itemNameAr,
          unitNameAr: l.unitNameAr,
          custodyKind: l.custodyKind,
          quantityPerTrainee: l.quantityPerTrainee,
          batchTraineesCount: count,
          totalRequiredQuantity: required,
          availableWarehouseStock: available,
          shortageQuantity: Math.max(required - available, 0),
        };
      });
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('get_batch_kit_plan_availability', {
      p_plan_id: planId,
      p_warehouse_id: warehouseId || null,
    });
    if (error) throw new Error(formatPhase23Error(error.message));
    return (data ?? []).map((r: Record<string, unknown>) => ({
      lineId: String(r.line_id),
      itemId: String(r.item_id),
      itemCode: String(r.item_code),
      itemNameAr: String(r.item_name_ar),
      unitNameAr: String(r.unit_name_ar),
      custodyKind: r.custody_kind as KitCustodyKind,
      quantityPerTrainee: Number(r.quantity_per_trainee),
      batchTraineesCount: Number(r.batch_trainees_count),
      totalRequiredQuantity: Number(r.total_required_quantity),
      availableWarehouseStock: Number(r.available_warehouse_stock),
      shortageQuantity: Number(r.shortage_quantity),
    }));
  },

  // ==========================================================================
  // 4. Unallocated Posted Issue Lines & Personal Deliveries
  // ==========================================================================
  async fetchUnallocatedIssueLines(
    isDemoMode: boolean,
    warehouseId?: string,
  ): Promise<UnallocatedMissionIssueLine[]> {
    if (isDemoMode) {
      const allIssues = [DEMO_MISSION_POSTED_ISSUE, ...DEMO_STOCK_ISSUES];
      const postedIssues = allIssues.filter(
        (iss) => iss.status === 'posted' && (!warehouseId || iss.warehouseId === warehouseId),
      );
      const kitItemIds = new Set(DEMO_MISSION_KIT_ITEMS.filter((k) => k.isActive).map((k) => k.itemId));
      const rows: UnallocatedMissionIssueLine[] = [];
      for (const iss of postedIssues) {
        for (const line of iss.lines) {
          if (!kitItemIds.has(line.itemId) || line.issuedQuantity <= 0) continue;
          const allocated = DEMO_KIT_DELIVERIES.filter((d) => d.status === 'posted')
            .flatMap((d) => d.lines)
            .filter((dl) => dl.stockIssueLineId === line.id)
            .reduce((s, dl) => s + dl.deliveredQuantity, 0);
          const remaining = Math.max(line.issuedQuantity - allocated, 0);
          if (remaining <= 0) continue;
          const cfg = DEMO_MISSION_KIT_ITEMS.find((k) => k.itemId === line.itemId);
          rows.push({
            stockIssueId: iss.id,
            issueNumber: iss.issueNumber,
            issueDate: iss.issueDate,
            warehouseId: iss.warehouseId,
            warehouseNameAr: iss.warehouseNameAr,
            stockIssueLineId: line.id,
            itemId: line.itemId,
            itemCode: line.itemCode,
            itemNameAr: line.itemNameAr,
            unitId: line.unitId,
            unitNameAr: line.unitNameAr,
            variantLabel: line.variantLabel,
            custodyKind: cfg?.custodyKind || 'returnable',
            issuedQuantity: line.issuedQuantity,
            allocatedQuantity: allocated,
            remainingToAllocate: remaining,
          });
        }
      }
      return rows;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('get_unallocated_mission_issue_lines', {
      p_warehouse_id: warehouseId || null,
    });
    if (error) throw new Error(formatPhase23Error(error.message));
    return (data ?? []).map((r: Record<string, unknown>) => ({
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
      variantLabel: r.variant_label ? String(r.variant_label) : null,
      custodyKind: r.custody_kind as KitCustodyKind,
      issuedQuantity: Number(r.issued_quantity),
      allocatedQuantity: Number(r.allocated_quantity),
      remainingToAllocate: Number(r.remaining_to_allocate),
    }));
  },

  async fetchKitDeliveries(isDemoMode: boolean): Promise<TraineeKitDelivery[]> {
    if (isDemoMode) return [...DEMO_KIT_DELIVERIES];
    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('trainee_kit_deliveries')
      .select(
        `*, trainees(trainee_number, full_name), training_courses(name_ar), training_batches(name_ar),
         warehouses(name_ar), stock_issues(issue_number),
         trainee_kit_delivery_lines(*, items(code, name_ar), measure_units(name_ar))`,
      )
      .order('delivery_date', {ascending: false})
      .order('created_at', {ascending: false});
    if (error) throw new Error(formatPhase23Error(error.message));

    return (data ?? []).map((r: Record<string, unknown>) => {
      const trn = r.trainees as {trainee_number?: string; full_name?: string} | null | undefined;
      const crs = r.training_courses as {name_ar?: string} | null | undefined;
      const bat = r.training_batches as {name_ar?: string} | null | undefined;
      const wh = r.warehouses as {name_ar?: string} | null | undefined;
      const iss = r.stock_issues as {issue_number?: string} | null | undefined;
      const linesRaw = (r.trainee_kit_delivery_lines as Record<string, unknown>[] | null | undefined) ?? [];
      return {
        id: String(r.id),
        deliveryNumber: String(r.delivery_number),
        traineeId: String(r.trainee_id),
        traineeNumber: String(trn?.trainee_number || ''),
        traineeName: String(trn?.full_name || ''),
        courseId: String(r.course_id),
        courseNameAr: String(crs?.name_ar || ''),
        batchId: String(r.batch_id),
        batchNameAr: String(bat?.name_ar || ''),
        deliveryDate: String(r.delivery_date),
        warehouseId: String(r.warehouse_id),
        warehouseNameAr: String(wh?.name_ar || ''),
        stockIssueId: String(r.stock_issue_id),
        stockIssueNumber: String(iss?.issue_number || ''),
        deliveredByName: String(r.delivered_by_name || ''),
        recipientName: String(r.recipient_name || ''),
        status: r.status as MissionDocStatus,
        totalPlannedQuantity: Number(r.total_planned_quantity ?? 0),
        totalDeliveredQuantity: Number(r.total_delivered_quantity ?? 0),
        notes: r.notes ? String(r.notes) : null,
        createdBy: String(r.created_by),
        createdByName: String(r.created_by_name || ''),
        approvedByName: r.approved_by_name ? String(r.approved_by_name) : null,
        rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
        postedAt: r.posted_at ? String(r.posted_at) : null,
        createdAt: String(r.created_at),
        lines: linesRaw
          .map((l) => {
            const itm = l.items as {code?: string; name_ar?: string} | null | undefined;
            const unit = l.measure_units as {name_ar?: string} | null | undefined;
            return {
              id: String(l.id),
              deliveryId: String(l.delivery_id),
              lineNo: Number(l.line_no),
              stockIssueLineId: String(l.stock_issue_line_id),
              itemId: String(l.item_id),
              itemCode: String(itm?.code || ''),
              itemNameAr: String(itm?.name_ar || ''),
              unitId: String(l.unit_id),
              unitNameAr: String(unit?.name_ar || ''),
              variantLabel: l.variant_label ? String(l.variant_label) : null,
              custodyKind: l.custody_kind as KitCustodyKind,
              plannedQuantity: Number(l.planned_quantity),
              deliveredQuantity: Number(l.delivered_quantity),
              deliveryCondition: l.delivery_condition as KitConditionGrade,
              deliveredDate: String(l.delivered_date),
              notes: l.notes ? String(l.notes) : null,
            };
          })
          .sort((a, b) => a.lineNo - b.lineNo),
      };
    });
  },

  async createDraftKitDelivery(
    isDemoMode: boolean,
    input: SaveKitDeliveryInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      const trn = DEMO_TRAINEES.find((t) => t.id === input.traineeId);
      if (!trn) throw new Error('المتدرب غير موجود.');
      if (trn.custodyClosed) throw new Error('عهدة المتدرب مغلقة نهائياً.');
      const allIssues = [DEMO_MISSION_POSTED_ISSUE, ...DEMO_STOCK_ISSUES];
      const iss = allIssues.find((i) => i.id === input.stockIssueId && i.status === 'posted');
      if (!iss) throw new Error('يجب اختيار سند صرف مخزني مرحّل.');
      const id = `demo-kdl-${Date.now()}`;
      const mappedLines = input.lines.map((l, idx) => {
        const sil = iss.lines.find((sl) => sl.id === l.stockIssueLineId);
        if (!sil) throw new Error('سطر سند الصرف غير صحيح.');
        const cfg = DEMO_MISSION_KIT_ITEMS.find((m) => m.itemId === sil.itemId);
        return {
          id: `demo-kdll-${Date.now()}-${idx}`,
          deliveryId: id,
          lineNo: idx + 1,
          stockIssueLineId: sil.id,
          itemId: sil.itemId,
          itemCode: sil.itemCode,
          itemNameAr: sil.itemNameAr,
          unitId: sil.unitId,
          unitNameAr: sil.unitNameAr,
          variantLabel: l.variantLabel?.trim() || sil.variantLabel || null,
          custodyKind: cfg?.custodyKind || 'returnable',
          plannedQuantity: l.plannedQuantity,
          deliveredQuantity: l.deliveredQuantity,
          deliveryCondition: l.deliveryCondition || 'new',
          deliveredDate: input.deliveryDate,
          notes: l.notes?.trim() || null,
        };
      });
      DEMO_KIT_DELIVERIES.unshift({
        id,
        deliveryNumber: `KDL-2026-${String(DEMO_KIT_DELIVERIES.length + 1).padStart(5, '0')}`,
        traineeId: trn.id,
        traineeNumber: trn.traineeNumber,
        traineeName: trn.fullName,
        courseId: trn.courseId,
        courseNameAr: trn.courseNameAr,
        batchId: trn.batchId,
        batchNameAr: trn.batchNameAr,
        deliveryDate: input.deliveryDate,
        warehouseId: iss.warehouseId,
        warehouseNameAr: iss.warehouseNameAr,
        stockIssueId: iss.id,
        stockIssueNumber: iss.issueNumber,
        deliveredByName: actorName,
        recipientName: input.recipientName.trim(),
        status: 'draft',
        totalPlannedQuantity: mappedLines.reduce((s, l) => s + l.plannedQuantity, 0),
        totalDeliveredQuantity: mappedLines.reduce((s, l) => s + l.deliveredQuantity, 0),
        notes: input.notes?.trim() || null,
        createdBy: actorId,
        createdByName: actorName,
        approvedByName: null,
        rejectionReason: null,
        postedAt: null,
        createdAt: new Date().toISOString(),
        lines: mappedLines,
      });
      return id;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('create_draft_kit_delivery', {
      p_trainee_id: input.traineeId,
      p_delivery_date: input.deliveryDate,
      p_stock_issue_id: input.stockIssueId,
      p_recipient_name: input.recipientName.trim(),
      p_notes: input.notes?.trim() || null,
      p_lines: input.lines.map((l) => ({
        stock_issue_line_id: l.stockIssueLineId,
        planned_quantity: l.plannedQuantity,
        delivered_quantity: l.deliveredQuantity,
        variant_label: l.variantLabel?.trim() || null,
        delivery_condition: l.deliveryCondition || null,
        notes: l.notes?.trim() || null,
      })),
    });
    if (error) throw new Error(formatPhase23Error(error.message));
    return String(data);
  },

  async updateDraftKitDelivery(
    isDemoMode: boolean,
    deliveryId: string,
    input: SaveKitDeliveryInput,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_KIT_DELIVERIES.find((d) => d.id === deliveryId);
      if (!target) throw new Error('محضر التسليم غير موجود.');
      if (!['draft', 'rejected'].includes(target.status)) throw new Error('لا يمكن تعديل محضر غير مسودة.');
      const allIssues = [DEMO_MISSION_POSTED_ISSUE, ...DEMO_STOCK_ISSUES];
      const iss = allIssues.find((i) => i.id === input.stockIssueId && i.status === 'posted');
      if (!iss) throw new Error('يجب اختيار سند صرف مخزني مرحّل.');
      const mappedLines = input.lines.map((l, idx) => {
        const sil = iss.lines.find((sl) => sl.id === l.stockIssueLineId)!;
        const cfg = DEMO_MISSION_KIT_ITEMS.find((m) => m.itemId === sil.itemId);
        return {
          id: `demo-kdll-${Date.now()}-${idx}`,
          deliveryId,
          lineNo: idx + 1,
          stockIssueLineId: sil.id,
          itemId: sil.itemId,
          itemCode: sil.itemCode,
          itemNameAr: sil.itemNameAr,
          unitId: sil.unitId,
          unitNameAr: sil.unitNameAr,
          variantLabel: l.variantLabel?.trim() || sil.variantLabel || null,
          custodyKind: cfg?.custodyKind || 'returnable',
          plannedQuantity: l.plannedQuantity,
          deliveredQuantity: l.deliveredQuantity,
          deliveryCondition: l.deliveryCondition || 'new',
          deliveredDate: input.deliveryDate,
          notes: l.notes?.trim() || null,
        };
      });
      target.deliveryDate = input.deliveryDate;
      target.stockIssueId = iss.id;
      target.stockIssueNumber = iss.issueNumber;
      target.recipientName = input.recipientName.trim();
      target.notes = input.notes?.trim() || null;
      target.status = 'draft';
      target.rejectionReason = null;
      target.lines = mappedLines;
      target.totalPlannedQuantity = mappedLines.reduce((s, l) => s + l.plannedQuantity, 0);
      target.totalDeliveredQuantity = mappedLines.reduce((s, l) => s + l.deliveredQuantity, 0);
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('update_draft_kit_delivery', {
      p_delivery_id: deliveryId,
      p_delivery_date: input.deliveryDate,
      p_stock_issue_id: input.stockIssueId,
      p_recipient_name: input.recipientName.trim(),
      p_notes: input.notes?.trim() || null,
      p_lines: input.lines.map((l) => ({
        stock_issue_line_id: l.stockIssueLineId,
        planned_quantity: l.plannedQuantity,
        delivered_quantity: l.deliveredQuantity,
        variant_label: l.variantLabel?.trim() || null,
        delivery_condition: l.deliveryCondition || null,
        notes: l.notes?.trim() || null,
      })),
    });
    if (error) throw new Error(formatPhase23Error(error.message));
  },

  async workflowKitDelivery(
    isDemoMode: boolean,
    action: 'submit' | 'approve' | 'reject' | 'post',
    deliveryId: string,
    actorId: string,
    actorName: string,
    noteOrReason?: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_KIT_DELIVERIES.find((d) => d.id === deliveryId);
      if (!target) throw new Error('محضر التسليم غير موجود.');
      if (action === 'submit') {
        target.status = 'pending_approval';
        target.rejectionReason = null;
      } else if (action === 'approve') {
        if (target.createdBy === actorId) throw new Error('لا يسمح لمنشئ المحضر باعتماده بنفسه.');
        target.status = 'approved';
        target.approvedByName = actorName;
      } else if (action === 'reject') {
        if (!noteOrReason?.trim()) throw new Error('يجب توضيح سبب الرفض.');
        target.status = 'rejected';
        target.rejectionReason = noteOrReason.trim();
      } else if (action === 'post') {
        if (target.status !== 'approved') throw new Error('يجب اعتماد المحضر قبل الترحيل.');
        const allIssues = [DEMO_MISSION_POSTED_ISSUE, ...DEMO_STOCK_ISSUES];
        const iss = allIssues.find((i) => i.id === target.stockIssueId);
        if (!iss || iss.status !== 'posted') throw new Error('سند الصرف المرجعي غير مرحّل.');
        for (const l of target.lines) {
          const sil = iss.lines.find((sl) => sl.id === l.stockIssueLineId);
          const already = DEMO_KIT_DELIVERIES.filter((d) => d.status === 'posted')
            .flatMap((d) => d.lines)
            .filter((dl) => dl.stockIssueLineId === l.stockIssueLineId)
            .reduce((s, dl) => s + dl.deliveredQuantity, 0);
          if (!sil || already + l.deliveredQuantity > sil.issuedQuantity) {
            throw new Error('الكمية المسلمة تتجاوز الرصيد المتاح في سند الصرف (منع التخصيص الزائد).');
          }
          const cId = `demo-cust-${Date.now()}-${l.lineNo}`;
          DEMO_CUSTODY_ITEMS.unshift({
            id: cId,
            traineeId: target.traineeId,
            traineeNumber: target.traineeNumber,
            traineeName: target.traineeName,
            courseId: target.courseId,
            courseNameAr: target.courseNameAr,
            batchId: target.batchId,
            batchNameAr: target.batchNameAr,
            warehouseId: target.warehouseId,
            warehouseNameAr: target.warehouseNameAr,
            itemId: l.itemId,
            itemCode: l.itemCode,
            itemNameAr: l.itemNameAr,
            unitId: l.unitId,
            unitNameAr: l.unitNameAr,
            variantLabel: l.variantLabel,
            custodyKind: l.custodyKind,
            deliveryCondition: l.deliveryCondition,
            originalQuantity: l.deliveredQuantity,
            returnedQuantity: 0,
            exchangedOutQuantity: 0,
            damagedQuantity: 0,
            lostQuantity: 0,
            remainingQuantity: l.deliveredQuantity,
            clearanceStatus: l.custodyKind === 'consumable' ? 'consumable_exempt' : 'open',
            nonReturnReason: null,
            deliveredDate: l.deliveredDate,
            lastEventAt: new Date().toISOString(),
          });
          const ledId = `demo-clg-${Date.now()}-${l.lineNo}`;
          DEMO_LEDGER_TRAINEE_MAP[ledId] = target.traineeId;
          DEMO_CUSTODY_LEDGER.unshift({
            ledgerId: ledId,
            entryNumber: `CLG-2026-${String(DEMO_CUSTODY_LEDGER.length + 1).padStart(6, '0')}`,
            eventDate: l.deliveredDate,
            eventType: 'delivery',
            documentType: 'trainee_kit_delivery',
            documentNumber: target.deliveryNumber,
            itemCode: l.itemCode,
            itemNameAr: l.itemNameAr,
            unitNameAr: l.unitNameAr,
            variantLabel: l.variantLabel,
            quantity: l.deliveredQuantity,
            signedCustodyDelta: l.deliveredQuantity,
            conditionLabel: l.deliveryCondition,
            notes: l.notes,
            createdByName: actorName,
            createdAt: new Date().toISOString(),
          });
        }
        target.status = 'posted';
        target.postedAt = new Date().toISOString();
      }
      return;
    }

    const supabase = requireLiveClient();
    const rpcMap = {
      submit: {fn: 'submit_kit_delivery', args: {p_delivery_id: deliveryId, p_notes: noteOrReason?.trim() || null}},
      approve: {fn: 'approve_kit_delivery', args: {p_delivery_id: deliveryId, p_notes: noteOrReason?.trim() || null}},
      reject: {fn: 'reject_kit_delivery', args: {p_delivery_id: deliveryId, p_reason: noteOrReason?.trim() || ''}},
      post: {fn: 'post_kit_delivery', args: {p_delivery_id: deliveryId, p_notes: noteOrReason?.trim() || null}},
    };
    const {error} = await supabase.rpc(rpcMap[action].fn, rpcMap[action].args);
    if (error) throw new Error(formatPhase23Error(error.message));
  },

  // ==========================================================================
  // 5. Personal Custody Positions & Immutable History
  // ==========================================================================
  async fetchCustodyItems(isDemoMode: boolean, traineeId?: string): Promise<TraineeCustodyItem[]> {
    if (isDemoMode) {
      return traineeId ? DEMO_CUSTODY_ITEMS.filter((c) => c.traineeId === traineeId) : [...DEMO_CUSTODY_ITEMS];
    }
    const supabase = requireLiveClient();
    let q = supabase
      .from('trainee_custody_items')
      .select(
        `*, trainees(trainee_number, full_name), training_courses(name_ar), training_batches(name_ar),
         warehouses(name_ar), items(code, name_ar), measure_units(name_ar)`,
      )
      .order('delivered_date', {ascending: false});
    if (traineeId) q = q.eq('trainee_id', traineeId);
    const {data, error} = await q;
    if (error) throw new Error(formatPhase23Error(error.message));

    return (data ?? []).map((r: Record<string, unknown>) => {
      const trn = r.trainees as {trainee_number?: string; full_name?: string} | null | undefined;
      const crs = r.training_courses as {name_ar?: string} | null | undefined;
      const bat = r.training_batches as {name_ar?: string} | null | undefined;
      const wh = r.warehouses as {name_ar?: string} | null | undefined;
      const itm = r.items as {code?: string; name_ar?: string} | null | undefined;
      const unit = r.measure_units as {name_ar?: string} | null | undefined;
      return {
        id: String(r.id),
        traineeId: String(r.trainee_id),
        traineeNumber: String(trn?.trainee_number || ''),
        traineeName: String(trn?.full_name || ''),
        courseId: String(r.course_id),
        courseNameAr: String(crs?.name_ar || ''),
        batchId: String(r.batch_id),
        batchNameAr: String(bat?.name_ar || ''),
        warehouseId: String(r.warehouse_id),
        warehouseNameAr: String(wh?.name_ar || ''),
        itemId: String(r.item_id),
        itemCode: String(itm?.code || ''),
        itemNameAr: String(itm?.name_ar || ''),
        unitId: String(r.unit_id),
        unitNameAr: String(unit?.name_ar || ''),
        variantLabel: r.variant_label ? String(r.variant_label) : null,
        custodyKind: r.custody_kind as KitCustodyKind,
        deliveryCondition: r.delivery_condition as KitConditionGrade,
        originalQuantity: Number(r.original_quantity),
        returnedQuantity: Number(r.returned_quantity ?? 0),
        exchangedOutQuantity: Number(r.exchanged_out_quantity ?? 0),
        damagedQuantity: Number(r.damaged_quantity ?? 0),
        lostQuantity: Number(r.lost_quantity ?? 0),
        remainingQuantity: Number(r.remaining_quantity ?? 0),
        clearanceStatus: r.clearance_status as CustodyClearanceStatus,
        nonReturnReason: r.non_return_reason ? String(r.non_return_reason) : null,
        deliveredDate: String(r.delivered_date),
        lastEventAt: r.last_event_at ? String(r.last_event_at) : null,
      };
    });
  },

  async getTraineeCustodyHistory(
    isDemoMode: boolean,
    traineeId: string,
  ): Promise<TraineeCustodyLedgerEntry[]> {
    if (isDemoMode) {
      return DEMO_CUSTODY_LEDGER.filter((e) => DEMO_LEDGER_TRAINEE_MAP[e.ledgerId] === traineeId);
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('get_trainee_custody_history', {
      p_trainee_id: traineeId,
    });
    if (error) throw new Error(formatPhase23Error(error.message));
    return (data ?? []).map((r: Record<string, unknown>) => ({
      ledgerId: String(r.ledger_id),
      entryNumber: String(r.entry_number),
      eventDate: String(r.event_date),
      eventType: r.event_type as TraineeCustodyLedgerEntry['eventType'],
      documentType: String(r.document_type),
      documentNumber: String(r.document_number),
      itemCode: String(r.item_code),
      itemNameAr: String(r.item_name_ar),
      unitNameAr: String(r.unit_name_ar),
      variantLabel: r.variant_label ? String(r.variant_label) : null,
      quantity: Number(r.quantity),
      signedCustodyDelta: Number(r.signed_custody_delta),
      conditionLabel: r.condition_label ? String(r.condition_label) : null,
      notes: r.notes ? String(r.notes) : null,
      createdByName: String(r.created_by_name),
      createdAt: String(r.created_at),
    }));
  },

  // ==========================================================================
  // 6. Paired Exchanges
  // ==========================================================================
  async fetchKitExchanges(isDemoMode: boolean): Promise<TraineeKitExchange[]> {
    if (isDemoMode) return [...DEMO_KIT_EXCHANGES];
    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('trainee_kit_exchanges')
      .select(
        `*, trainees(trainee_number, full_name), training_courses(name_ar), training_batches(name_ar), warehouses(name_ar),
         trainee_kit_exchange_lines(
           *,
           returned_item:items!trainee_kit_exchange_lines_returned_item_id_fkey(code, name_ar),
           replacement_item:items!trainee_kit_exchange_lines_replacement_item_id_fkey(code, name_ar),
           measure_units(name_ar)
         )`,
      )
      .order('exchange_date', {ascending: false})
      .order('created_at', {ascending: false});
    if (error) throw new Error(formatPhase23Error(error.message));

    return (data ?? []).map((r: Record<string, unknown>) => {
      const trn = r.trainees as {trainee_number?: string; full_name?: string} | null | undefined;
      const crs = r.training_courses as {name_ar?: string} | null | undefined;
      const bat = r.training_batches as {name_ar?: string} | null | undefined;
      const wh = r.warehouses as {name_ar?: string} | null | undefined;
      const linesRaw = (r.trainee_kit_exchange_lines as Record<string, unknown>[] | null | undefined) ?? [];
      return {
        id: String(r.id),
        exchangeNumber: String(r.exchange_number),
        traineeId: String(r.trainee_id),
        traineeNumber: String(trn?.trainee_number || ''),
        traineeName: String(trn?.full_name || ''),
        courseId: String(r.course_id),
        courseNameAr: String(crs?.name_ar || ''),
        batchId: String(r.batch_id),
        batchNameAr: String(bat?.name_ar || ''),
        exchangeDate: String(r.exchange_date),
        warehouseId: String(r.warehouse_id),
        warehouseNameAr: String(wh?.name_ar || ''),
        replacementStockIssueId: r.replacement_stock_issue_id ? String(r.replacement_stock_issue_id) : null,
        responsibleByName: String(r.responsible_by_name || ''),
        status: r.status as MissionDocStatus,
        notes: r.notes ? String(r.notes) : null,
        createdBy: String(r.created_by),
        createdByName: String(r.created_by_name || ''),
        approvedByName: r.approved_by_name ? String(r.approved_by_name) : null,
        rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
        postedAt: r.posted_at ? String(r.posted_at) : null,
        createdAt: String(r.created_at),
        lines: linesRaw
          .map((l) => {
            const retItm = l.returned_item as {code?: string; name_ar?: string} | null | undefined;
            const repItm = l.replacement_item as {code?: string; name_ar?: string} | null | undefined;
            const unit = l.measure_units as {name_ar?: string} | null | undefined;
            return {
              id: String(l.id),
              exchangeId: String(l.exchange_id),
              lineNo: Number(l.line_no),
              custodyItemId: String(l.custody_item_id),
              returnedItemId: String(l.returned_item_id),
              returnedItemCode: String(retItm?.code || ''),
              returnedItemNameAr: String(retItm?.name_ar || ''),
              oldVariantLabel: l.old_variant_label ? String(l.old_variant_label) : null,
              returnedCondition: l.returned_condition as ExchangeReturnCondition,
              exchangeReason: String(l.exchange_reason),
              replacementItemId: String(l.replacement_item_id),
              replacementItemCode: String(repItm?.code || ''),
              replacementItemNameAr: String(repItm?.name_ar || ''),
              replacementUnitId: String(l.replacement_unit_id),
              replacementUnitNameAr: String(unit?.name_ar || ''),
              replacementVariantLabel: l.replacement_variant_label ? String(l.replacement_variant_label) : null,
              replacementStockIssueLineId: l.replacement_stock_issue_line_id
                ? String(l.replacement_stock_issue_line_id)
                : null,
              quantity: Number(l.quantity),
              notes: l.notes ? String(l.notes) : null,
            };
          })
          .sort((a, b) => a.lineNo - b.lineNo),
      };
    });
  },

  async createDraftKitExchange(
    isDemoMode: boolean,
    input: SaveKitExchangeInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      const trn = DEMO_TRAINEES.find((t) => t.id === input.traineeId);
      const wh = DEMO_WAREHOUSES.find((w) => w.id === input.warehouseId);
      if (!trn || !wh) throw new Error('المتدرب أو المستودع غير موجود.');
      const id = `demo-kex-${Date.now()}`;
      const mappedLines = input.lines.map((l, idx) => {
        const cust = DEMO_CUSTODY_ITEMS.find((c) => c.id === l.custodyItemId && c.traineeId === trn.id);
        if (!cust) throw new Error('سجل العهدة غير موجود.');
        const repItem = l.replacementItemId
          ? DEMO_ITEMS.find((i) => i.id === l.replacementItemId)
          : DEMO_ITEMS.find((i) => i.id === cust.itemId);
        return {
          id: `demo-kexl-${Date.now()}-${idx}`,
          exchangeId: id,
          lineNo: idx + 1,
          custodyItemId: cust.id,
          returnedItemId: cust.itemId,
          returnedItemCode: cust.itemCode,
          returnedItemNameAr: cust.itemNameAr,
          oldVariantLabel: cust.variantLabel,
          returnedCondition: l.returnedCondition,
          exchangeReason: l.exchangeReason.trim(),
          replacementItemId: repItem?.id || cust.itemId,
          replacementItemCode: repItem?.code || cust.itemCode,
          replacementItemNameAr: repItem?.nameAr || cust.itemNameAr,
          replacementUnitId: repItem?.baseUnitId || cust.unitId,
          replacementUnitNameAr: repItem?.baseUnitNameAr || cust.unitNameAr,
          replacementVariantLabel: l.replacementVariantLabel?.trim() || null,
          replacementStockIssueLineId: l.replacementStockIssueLineId || null,
          quantity: l.quantity,
          notes: l.notes?.trim() || null,
        };
      });
      DEMO_KIT_EXCHANGES.unshift({
        id,
        exchangeNumber: `KEX-2026-${String(DEMO_KIT_EXCHANGES.length + 1).padStart(5, '0')}`,
        traineeId: trn.id,
        traineeNumber: trn.traineeNumber,
        traineeName: trn.fullName,
        courseId: trn.courseId,
        courseNameAr: trn.courseNameAr,
        batchId: trn.batchId,
        batchNameAr: trn.batchNameAr,
        exchangeDate: input.exchangeDate,
        warehouseId: wh.id,
        warehouseNameAr: wh.nameAr,
        replacementStockIssueId: input.replacementStockIssueId || null,
        responsibleByName: actorName,
        status: 'draft',
        notes: input.notes?.trim() || null,
        createdBy: actorId,
        createdByName: actorName,
        approvedByName: null,
        rejectionReason: null,
        postedAt: null,
        createdAt: new Date().toISOString(),
        lines: mappedLines,
      });
      return id;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('create_draft_kit_exchange', {
      p_trainee_id: input.traineeId,
      p_exchange_date: input.exchangeDate,
      p_warehouse_id: input.warehouseId,
      p_notes: input.notes?.trim() || null,
      p_lines: input.lines.map((l) => ({
        custody_item_id: l.custodyItemId,
        returned_condition: l.returnedCondition,
        exchange_reason: l.exchangeReason.trim(),
        replacement_item_id: l.replacementItemId || null,
        replacement_variant_label: l.replacementVariantLabel?.trim() || null,
        replacement_stock_issue_line_id: l.replacementStockIssueLineId || null,
        quantity: l.quantity,
        notes: l.notes?.trim() || null,
      })),
      p_replacement_stock_issue_id: input.replacementStockIssueId || null,
    });
    if (error) throw new Error(formatPhase23Error(error.message));
    return String(data);
  },

  async updateDraftKitExchange(
    isDemoMode: boolean,
    exchangeId: string,
    input: SaveKitExchangeInput,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_KIT_EXCHANGES.find((e) => e.id === exchangeId);
      if (!target) throw new Error('محضر الاستبدال غير موجود.');
      if (!['draft', 'rejected'].includes(target.status)) throw new Error('لا يمكن تعديل محضر غير مسودة.');
      const wh = DEMO_WAREHOUSES.find((w) => w.id === input.warehouseId);
      if (!wh) throw new Error('المستودع غير موجود.');
      target.exchangeDate = input.exchangeDate;
      target.warehouseId = wh.id;
      target.warehouseNameAr = wh.nameAr;
      target.replacementStockIssueId = input.replacementStockIssueId || null;
      target.notes = input.notes?.trim() || null;
      target.status = 'draft';
      target.rejectionReason = null;
      target.lines = input.lines.map((l, idx) => {
        const cust = DEMO_CUSTODY_ITEMS.find((c) => c.id === l.custodyItemId && c.traineeId === target.traineeId);
        if (!cust) throw new Error('سجل العهدة غير موجود.');
        const repItem = l.replacementItemId
          ? DEMO_ITEMS.find((i) => i.id === l.replacementItemId)
          : DEMO_ITEMS.find((i) => i.id === cust.itemId);
        return {
          id: `demo-kexl-${Date.now()}-${idx}`,
          exchangeId,
          lineNo: idx + 1,
          custodyItemId: cust.id,
          returnedItemId: cust.itemId,
          returnedItemCode: cust.itemCode,
          returnedItemNameAr: cust.itemNameAr,
          oldVariantLabel: cust.variantLabel,
          returnedCondition: l.returnedCondition,
          exchangeReason: l.exchangeReason.trim(),
          replacementItemId: repItem?.id || cust.itemId,
          replacementItemCode: repItem?.code || cust.itemCode,
          replacementItemNameAr: repItem?.nameAr || cust.itemNameAr,
          replacementUnitId: repItem?.baseUnitId || cust.unitId,
          replacementUnitNameAr: repItem?.baseUnitNameAr || cust.unitNameAr,
          replacementVariantLabel: l.replacementVariantLabel?.trim() || null,
          replacementStockIssueLineId: l.replacementStockIssueLineId || null,
          quantity: l.quantity,
          notes: l.notes?.trim() || null,
        };
      });
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('update_draft_kit_exchange', {
      p_exchange_id: exchangeId,
      p_exchange_date: input.exchangeDate,
      p_warehouse_id: input.warehouseId,
      p_notes: input.notes?.trim() || null,
      p_lines: input.lines.map((l) => ({
        custody_item_id: l.custodyItemId,
        returned_condition: l.returnedCondition,
        exchange_reason: l.exchangeReason.trim(),
        replacement_item_id: l.replacementItemId || null,
        replacement_variant_label: l.replacementVariantLabel?.trim() || null,
        replacement_stock_issue_line_id: l.replacementStockIssueLineId || null,
        quantity: l.quantity,
        notes: l.notes?.trim() || null,
      })),
      p_replacement_stock_issue_id: input.replacementStockIssueId || null,
    });
    if (error) throw new Error(formatPhase23Error(error.message));
  },

  async workflowKitExchange(
    isDemoMode: boolean,
    action: 'submit' | 'approve' | 'reject' | 'post',
    exchangeId: string,
    actorId: string,
    actorName: string,
    noteOrReason?: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_KIT_EXCHANGES.find((e) => e.id === exchangeId);
      if (!target) throw new Error('محضر الاستبدال غير موجود.');
      if (action === 'submit') {
        target.status = 'pending_approval';
        target.rejectionReason = null;
      } else if (action === 'approve') {
        if (target.createdBy === actorId) throw new Error('لا يسمح لمنشئ المحضر باعتماده بنفسه.');
        target.status = 'approved';
        target.approvedByName = actorName;
      } else if (action === 'reject') {
        if (!noteOrReason?.trim()) throw new Error('يجب توضيح سبب الرفض.');
        target.status = 'rejected';
        target.rejectionReason = noteOrReason.trim();
      } else if (action === 'post') {
        if (target.status !== 'approved') throw new Error('يجب اعتماد المحضر قبل الترحيل.');
        const nowIso = new Date().toISOString();
        for (const l of target.lines) {
          const oldCust = DEMO_CUSTODY_ITEMS.find((c) => c.id === l.custodyItemId);
          if (!oldCust || oldCust.remainingQuantity < l.quantity) {
            throw new Error('الكمية المتبقية في العهدة أقل من كمية الاستبدال.');
          }
          if (l.returnedCondition === 'reusable') {
            const ws = DEMO_WAREHOUSE_STOCK.find(
              (r) => r.warehouseId === target.warehouseId && r.itemId === l.returnedItemId,
            );
            const before = ws?.quantityOnHand ?? 0;
            if (ws) ws.quantityOnHand = before + l.quantity;
            DEMO_STOCK_MOVEMENTS.unshift({
              id: `demo-mov-exr-${Date.now()}-${l.lineNo}`,
              movementNumber: `MOV-2026-${String(DEMO_STOCK_MOVEMENTS.length + 1).padStart(6, '0')}`,
              itemId: l.returnedItemId,
              itemCode: l.returnedItemCode,
              itemNameAr: l.returnedItemNameAr,
              warehouseId: target.warehouseId,
              warehouseCode: '',
              warehouseNameAr: target.warehouseNameAr,
              movementType: 'return_in',
              documentType: 'trainee_kit_exchange',
              documentId: target.id,
              sourceLineId: l.id,
              documentNumber: target.exchangeNumber,
              unitId: oldCust.unitId,
              unitNameAr: oldCust.unitNameAr,
              quantity: l.quantity,
              signedQuantity: l.quantity,
              unitCost: null,
              totalCost: null,
              balanceBefore: before,
              balanceAfter: before + l.quantity,
              movementDate: target.exchangeDate,
              createdBy: actorId,
              createdByName: actorName,
              createdAt: nowIso,
            });
          }

          if (!l.replacementStockIssueLineId) {
            const wsRep = DEMO_WAREHOUSE_STOCK.find(
              (r) => r.warehouseId === target.warehouseId && r.itemId === l.replacementItemId,
            );
            const beforeRep = wsRep?.quantityOnHand ?? 0;
            if (!wsRep || beforeRep < l.quantity) {
              throw new Error('الرصيد المتاح للصنف البديل في المستودع غير كافٍ.');
            }
            wsRep.quantityOnHand = beforeRep - l.quantity;
            DEMO_STOCK_MOVEMENTS.unshift({
              id: `demo-mov-exi-${Date.now()}-${l.lineNo}`,
              movementNumber: `MOV-2026-${String(DEMO_STOCK_MOVEMENTS.length + 1).padStart(6, '0')}`,
              itemId: l.replacementItemId,
              itemCode: l.replacementItemCode,
              itemNameAr: l.replacementItemNameAr,
              warehouseId: target.warehouseId,
              warehouseCode: '',
              warehouseNameAr: target.warehouseNameAr,
              movementType: 'issue_out',
              documentType: 'trainee_kit_exchange',
              documentId: target.id,
              sourceLineId: l.id,
              documentNumber: target.exchangeNumber,
              unitId: l.replacementUnitId,
              unitNameAr: l.replacementUnitNameAr,
              quantity: l.quantity,
              signedQuantity: -l.quantity,
              unitCost: null,
              totalCost: null,
              balanceBefore: beforeRep,
              balanceAfter: beforeRep - l.quantity,
              movementDate: target.exchangeDate,
              createdBy: actorId,
              createdByName: actorName,
              createdAt: nowIso,
            });
          }

          oldCust.exchangedOutQuantity += l.quantity;
          oldCust.remainingQuantity -= l.quantity;
          oldCust.clearanceStatus = oldCust.remainingQuantity === 0 ? 'fully_returned' : 'partial_return';

          const newCustId = `demo-cust-ex-${Date.now()}-${l.lineNo}`;
          DEMO_CUSTODY_ITEMS.unshift({
            id: newCustId,
            traineeId: target.traineeId,
            traineeNumber: target.traineeNumber,
            traineeName: target.traineeName,
            courseId: target.courseId,
            courseNameAr: target.courseNameAr,
            batchId: target.batchId,
            batchNameAr: target.batchNameAr,
            warehouseId: target.warehouseId,
            warehouseNameAr: target.warehouseNameAr,
            itemId: l.replacementItemId,
            itemCode: l.replacementItemCode,
            itemNameAr: l.replacementItemNameAr,
            unitId: l.replacementUnitId,
            unitNameAr: l.replacementUnitNameAr,
            variantLabel: l.replacementVariantLabel,
            custodyKind: oldCust.custodyKind,
            deliveryCondition: 'new',
            originalQuantity: l.quantity,
            returnedQuantity: 0,
            exchangedOutQuantity: 0,
            damagedQuantity: 0,
            lostQuantity: 0,
            remainingQuantity: l.quantity,
            clearanceStatus: oldCust.custodyKind === 'consumable' ? 'consumable_exempt' : 'open',
            nonReturnReason: null,
            deliveredDate: target.exchangeDate,
            lastEventAt: nowIso,
          });
          const lid1 = `demo-clg-er-${Date.now()}-${l.lineNo}`;
          const lid2 = `demo-clg-ei-${Date.now()}-${l.lineNo}`;
          DEMO_LEDGER_TRAINEE_MAP[lid1] = target.traineeId;
          DEMO_LEDGER_TRAINEE_MAP[lid2] = target.traineeId;
          DEMO_CUSTODY_LEDGER.unshift(
            {
              ledgerId: lid2,
              entryNumber: `CLG-2026-${String(DEMO_CUSTODY_LEDGER.length + 2).padStart(6, '0')}`,
              eventDate: target.exchangeDate,
              eventType: 'exchange_issue',
              documentType: 'trainee_kit_exchange',
              documentNumber: target.exchangeNumber,
              itemCode: l.replacementItemCode,
              itemNameAr: l.replacementItemNameAr,
              unitNameAr: l.replacementUnitNameAr,
              variantLabel: l.replacementVariantLabel,
              quantity: l.quantity,
              signedCustodyDelta: l.quantity,
              conditionLabel: 'new',
              notes: l.exchangeReason,
              createdByName: actorName,
              createdAt: nowIso,
            },
            {
              ledgerId: lid1,
              entryNumber: `CLG-2026-${String(DEMO_CUSTODY_LEDGER.length + 1).padStart(6, '0')}`,
              eventDate: target.exchangeDate,
              eventType: 'exchange_return',
              documentType: 'trainee_kit_exchange',
              documentNumber: target.exchangeNumber,
              itemCode: l.returnedItemCode,
              itemNameAr: l.returnedItemNameAr,
              unitNameAr: oldCust.unitNameAr,
              variantLabel: l.oldVariantLabel,
              quantity: l.quantity,
              signedCustodyDelta: -l.quantity,
              conditionLabel: l.returnedCondition,
              notes: l.exchangeReason,
              createdByName: actorName,
              createdAt: nowIso,
            },
          );
        }
        target.status = 'posted';
        target.postedAt = nowIso;
      }
      return;
    }

    const supabase = requireLiveClient();
    const rpcMap = {
      submit: {fn: 'submit_kit_exchange', args: {p_exchange_id: exchangeId, p_notes: noteOrReason?.trim() || null}},
      approve: {fn: 'approve_kit_exchange', args: {p_exchange_id: exchangeId, p_notes: noteOrReason?.trim() || null}},
      reject: {fn: 'reject_kit_exchange', args: {p_exchange_id: exchangeId, p_reason: noteOrReason?.trim() || ''}},
      post: {fn: 'post_kit_exchange', args: {p_exchange_id: exchangeId, p_notes: noteOrReason?.trim() || null}},
    };
    const {error} = await supabase.rpc(rpcMap[action].fn, rpcMap[action].args);
    if (error) throw new Error(formatPhase23Error(error.message));
  },

  // ==========================================================================
  // 7. Kit Returns & Clearance
  // ==========================================================================
  async fetchKitReturns(isDemoMode: boolean): Promise<TraineeKitReturn[]> {
    if (isDemoMode) return [...DEMO_KIT_RETURNS];
    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('trainee_kit_returns')
      .select(
        `*, trainees(trainee_number, full_name), training_courses(name_ar), training_batches(name_ar), warehouses(name_ar),
         trainee_kit_return_lines(*, items(code, name_ar), measure_units(name_ar))`,
      )
      .order('return_date', {ascending: false})
      .order('created_at', {ascending: false});
    if (error) throw new Error(formatPhase23Error(error.message));

    return (data ?? []).map((r: Record<string, unknown>) => {
      const trn = r.trainees as {trainee_number?: string; full_name?: string} | null | undefined;
      const crs = r.training_courses as {name_ar?: string} | null | undefined;
      const bat = r.training_batches as {name_ar?: string} | null | undefined;
      const wh = r.warehouses as {name_ar?: string} | null | undefined;
      const linesRaw = (r.trainee_kit_return_lines as Record<string, unknown>[] | null | undefined) ?? [];
      return {
        id: String(r.id),
        returnNumber: String(r.return_number),
        traineeId: String(r.trainee_id),
        traineeNumber: String(trn?.trainee_number || ''),
        traineeName: String(trn?.full_name || ''),
        courseId: String(r.course_id),
        courseNameAr: String(crs?.name_ar || ''),
        batchId: String(r.batch_id),
        batchNameAr: String(bat?.name_ar || ''),
        returnDate: String(r.return_date),
        warehouseId: String(r.warehouse_id),
        warehouseNameAr: String(wh?.name_ar || ''),
        returnTrigger: r.return_trigger as ReturnTriggerType,
        receivedByName: String(r.received_by_name || ''),
        status: r.status as MissionDocStatus,
        notes: r.notes ? String(r.notes) : null,
        createdBy: String(r.created_by),
        createdByName: String(r.created_by_name || ''),
        approvedByName: r.approved_by_name ? String(r.approved_by_name) : null,
        rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
        postedAt: r.posted_at ? String(r.posted_at) : null,
        createdAt: String(r.created_at),
        lines: linesRaw
          .map((l) => {
            const itm = l.items as {code?: string; name_ar?: string} | null | undefined;
            const unit = l.measure_units as {name_ar?: string} | null | undefined;
            return {
              id: String(l.id),
              returnId: String(l.return_id),
              lineNo: Number(l.line_no),
              custodyItemId: String(l.custody_item_id),
              itemId: String(l.item_id),
              itemCode: String(itm?.code || ''),
              itemNameAr: String(itm?.name_ar || ''),
              unitId: String(l.unit_id),
              unitNameAr: String(unit?.name_ar || ''),
              variantLabel: l.variant_label ? String(l.variant_label) : null,
              custodyKind: l.custody_kind as KitCustodyKind,
              originalQuantity: Number(l.original_quantity),
              returnedQuantity: Number(l.returned_quantity),
              remainingAfterQuantity: Number(l.remaining_after_quantity),
              returnOutcome: l.return_outcome as ReturnOutcomeType,
              pieceCondition: l.piece_condition ? (String(l.piece_condition) as ReturnPieceCondition) : null,
              nonReturnReason: l.non_return_reason ? String(l.non_return_reason) : null,
              notes: l.notes ? String(l.notes) : null,
            };
          })
          .sort((a, b) => a.lineNo - b.lineNo),
      };
    });
  },

  async createDraftKitReturn(
    isDemoMode: boolean,
    input: SaveKitReturnInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      const trn = DEMO_TRAINEES.find((t) => t.id === input.traineeId);
      const wh = DEMO_WAREHOUSES.find((w) => w.id === input.warehouseId);
      if (!trn || !wh) throw new Error('المتدرب أو المستودع غير موجود.');
      const id = `demo-krt-${Date.now()}`;
      const mappedLines = input.lines.map((l, idx) => {
        const cust = DEMO_CUSTODY_ITEMS.find((c) => c.id === l.custodyItemId && c.traineeId === trn.id);
        if (!cust) throw new Error('سجل العهدة غير موجود.');
        return {
          id: `demo-krtl-${Date.now()}-${idx}`,
          returnId: id,
          lineNo: idx + 1,
          custodyItemId: cust.id,
          itemId: cust.itemId,
          itemCode: cust.itemCode,
          itemNameAr: cust.itemNameAr,
          unitId: cust.unitId,
          unitNameAr: cust.unitNameAr,
          variantLabel: cust.variantLabel,
          custodyKind: cust.custodyKind,
          originalQuantity: cust.originalQuantity,
          returnedQuantity: l.returnedQuantity,
          remainingAfterQuantity: Math.max(cust.remainingQuantity - l.returnedQuantity, 0),
          returnOutcome: l.returnOutcome,
          pieceCondition: l.pieceCondition || null,
          nonReturnReason: l.nonReturnReason?.trim() || null,
          notes: l.notes?.trim() || null,
        };
      });
      DEMO_KIT_RETURNS.unshift({
        id,
        returnNumber: `KRT-2026-${String(DEMO_KIT_RETURNS.length + 1).padStart(5, '0')}`,
        traineeId: trn.id,
        traineeNumber: trn.traineeNumber,
        traineeName: trn.fullName,
        courseId: trn.courseId,
        courseNameAr: trn.courseNameAr,
        batchId: trn.batchId,
        batchNameAr: trn.batchNameAr,
        returnDate: input.returnDate,
        warehouseId: wh.id,
        warehouseNameAr: wh.nameAr,
        returnTrigger: input.returnTrigger,
        receivedByName: actorName,
        status: 'draft',
        notes: input.notes?.trim() || null,
        createdBy: actorId,
        createdByName: actorName,
        approvedByName: null,
        rejectionReason: null,
        postedAt: null,
        createdAt: new Date().toISOString(),
        lines: mappedLines,
      });
      return id;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('create_draft_kit_return', {
      p_trainee_id: input.traineeId,
      p_return_date: input.returnDate,
      p_warehouse_id: input.warehouseId,
      p_return_trigger: input.returnTrigger,
      p_notes: input.notes?.trim() || null,
      p_lines: input.lines.map((l) => ({
        custody_item_id: l.custodyItemId,
        returned_quantity: l.returnedQuantity,
        return_outcome: l.returnOutcome,
        piece_condition: l.pieceCondition || null,
        non_return_reason: l.nonReturnReason?.trim() || null,
        notes: l.notes?.trim() || null,
      })),
    });
    if (error) throw new Error(formatPhase23Error(error.message));
    return String(data);
  },

  async updateDraftKitReturn(
    isDemoMode: boolean,
    returnId: string,
    input: SaveKitReturnInput,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_KIT_RETURNS.find((r) => r.id === returnId);
      if (!target) throw new Error('محضر الاسترجاع غير موجود.');
      if (!['draft', 'rejected'].includes(target.status)) throw new Error('لا يمكن تعديل محضر غير مسودة.');
      const wh = DEMO_WAREHOUSES.find((w) => w.id === input.warehouseId);
      if (!wh) throw new Error('المستودع غير موجود.');
      target.returnDate = input.returnDate;
      target.warehouseId = wh.id;
      target.warehouseNameAr = wh.nameAr;
      target.returnTrigger = input.returnTrigger;
      target.notes = input.notes?.trim() || null;
      target.status = 'draft';
      target.rejectionReason = null;
      target.lines = input.lines.map((l, idx) => {
        const cust = DEMO_CUSTODY_ITEMS.find((c) => c.id === l.custodyItemId && c.traineeId === target.traineeId);
        if (!cust) throw new Error('سجل العهدة غير موجود.');
        return {
          id: `demo-krtl-${Date.now()}-${idx}`,
          returnId,
          lineNo: idx + 1,
          custodyItemId: cust.id,
          itemId: cust.itemId,
          itemCode: cust.itemCode,
          itemNameAr: cust.itemNameAr,
          unitId: cust.unitId,
          unitNameAr: cust.unitNameAr,
          variantLabel: cust.variantLabel,
          custodyKind: cust.custodyKind,
          originalQuantity: cust.originalQuantity,
          returnedQuantity: l.returnedQuantity,
          remainingAfterQuantity: Math.max(cust.remainingQuantity - l.returnedQuantity, 0),
          returnOutcome: l.returnOutcome,
          pieceCondition: l.pieceCondition || null,
          nonReturnReason: l.nonReturnReason?.trim() || null,
          notes: l.notes?.trim() || null,
        };
      });
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('update_draft_kit_return', {
      p_return_id: returnId,
      p_return_date: input.returnDate,
      p_warehouse_id: input.warehouseId,
      p_return_trigger: input.returnTrigger,
      p_notes: input.notes?.trim() || null,
      p_lines: input.lines.map((l) => ({
        custody_item_id: l.custodyItemId,
        returned_quantity: l.returnedQuantity,
        return_outcome: l.returnOutcome,
        piece_condition: l.pieceCondition || null,
        non_return_reason: l.nonReturnReason?.trim() || null,
        notes: l.notes?.trim() || null,
      })),
    });
    if (error) throw new Error(formatPhase23Error(error.message));
  },

  async workflowKitReturn(
    isDemoMode: boolean,
    action: 'submit' | 'approve' | 'reject' | 'post',
    returnId: string,
    actorId: string,
    actorName: string,
    noteOrReason?: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_KIT_RETURNS.find((r) => r.id === returnId);
      if (!target) throw new Error('محضر الاسترجاع غير موجود.');
      if (action === 'submit') {
        target.status = 'pending_approval';
        target.rejectionReason = null;
      } else if (action === 'approve') {
        if (target.createdBy === actorId) throw new Error('لا يسمح لمنشئ المحضر باعتماده بنفسه.');
        target.status = 'approved';
        target.approvedByName = actorName;
      } else if (action === 'reject') {
        if (!noteOrReason?.trim()) throw new Error('يجب توضيح سبب الرفض.');
        target.status = 'rejected';
        target.rejectionReason = noteOrReason.trim();
      } else if (action === 'post') {
        if (target.status !== 'approved') throw new Error('يجب اعتماد المحضر قبل الترحيل.');
        const nowIso = new Date().toISOString();
        for (const l of target.lines) {
          const cust = DEMO_CUSTODY_ITEMS.find((c) => c.id === l.custodyItemId);
          if (!cust) continue;
          if (l.returnedQuantity > 0 && l.pieceCondition === 'reusable') {
            const ws = DEMO_WAREHOUSE_STOCK.find(
              (r) => r.warehouseId === target.warehouseId && r.itemId === l.itemId,
            );
            const before = ws?.quantityOnHand ?? 0;
            if (ws) ws.quantityOnHand = before + l.returnedQuantity;
            DEMO_STOCK_MOVEMENTS.unshift({
              id: `demo-mov-ret-${Date.now()}-${l.lineNo}`,
              movementNumber: `MOV-2026-${String(DEMO_STOCK_MOVEMENTS.length + 1).padStart(6, '0')}`,
              itemId: l.itemId,
              itemCode: l.itemCode,
              itemNameAr: l.itemNameAr,
              warehouseId: target.warehouseId,
              warehouseCode: '',
              warehouseNameAr: target.warehouseNameAr,
              movementType: 'return_in',
              documentType: 'trainee_kit_return',
              documentId: target.id,
              sourceLineId: l.id,
              documentNumber: target.returnNumber,
              unitId: l.unitId,
              unitNameAr: l.unitNameAr,
              quantity: l.returnedQuantity,
              signedQuantity: l.returnedQuantity,
              unitCost: null,
              totalCost: null,
              balanceBefore: before,
              balanceAfter: before + l.returnedQuantity,
              movementDate: target.returnDate,
              createdBy: actorId,
              createdByName: actorName,
              createdAt: nowIso,
            });
          }
          cust.returnedQuantity += l.returnedQuantity;
          cust.remainingQuantity = Math.max(cust.remainingQuantity - l.returnedQuantity, 0);
          cust.clearanceStatus =
            l.returnOutcome === 'consumable_exempt'
              ? 'consumable_exempt'
              : l.returnOutcome === 'not_returned'
                ? 'not_returned'
                : cust.remainingQuantity === 0
                  ? 'fully_returned'
                  : 'partial_return';
          if (l.nonReturnReason) cust.nonReturnReason = l.nonReturnReason;

          const lid = `demo-clg-ret-${Date.now()}-${l.lineNo}`;
          DEMO_LEDGER_TRAINEE_MAP[lid] = target.traineeId;
          DEMO_CUSTODY_LEDGER.unshift({
            ledgerId: lid,
            entryNumber: `CLG-2026-${String(DEMO_CUSTODY_LEDGER.length + 1).padStart(6, '0')}`,
            eventDate: target.returnDate,
            eventType: l.returnedQuantity > 0 ? 'return' : 'non_return_recorded',
            documentType: 'trainee_kit_return',
            documentNumber: target.returnNumber,
            itemCode: l.itemCode,
            itemNameAr: l.itemNameAr,
            unitNameAr: l.unitNameAr,
            variantLabel: l.variantLabel,
            quantity: l.returnedQuantity > 0 ? l.returnedQuantity : cust.remainingQuantity || 1,
            signedCustodyDelta: -l.returnedQuantity,
            conditionLabel: l.pieceCondition || l.returnOutcome,
            notes: l.nonReturnReason || l.notes,
            createdByName: actorName,
            createdAt: nowIso,
          });
        }
        target.status = 'posted';
        target.postedAt = nowIso;
      }
      return;
    }

    const supabase = requireLiveClient();
    const rpcMap = {
      submit: {fn: 'submit_kit_return', args: {p_return_id: returnId, p_notes: noteOrReason?.trim() || null}},
      approve: {fn: 'approve_kit_return', args: {p_return_id: returnId, p_notes: noteOrReason?.trim() || null}},
      reject: {fn: 'reject_kit_return', args: {p_return_id: returnId, p_reason: noteOrReason?.trim() || ''}},
      post: {fn: 'post_kit_return', args: {p_return_id: returnId, p_notes: noteOrReason?.trim() || null}},
    };
    const {error} = await supabase.rpc(rpcMap[action].fn, rpcMap[action].args);
    if (error) throw new Error(formatPhase23Error(error.message));
  },

  // ==========================================================================
  // 8. Standalone Damage & Loss Reports
  // ==========================================================================
  async fetchDamageLossReports(isDemoMode: boolean): Promise<KitDamageLossReport[]> {
    if (isDemoMode) return [...DEMO_DAMAGE_LOSS_REPORTS];
    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('kit_damage_loss_reports')
      .select(
        `*, trainees(trainee_number, full_name), training_courses(name_ar), training_batches(name_ar), warehouses(name_ar),
         kit_damage_loss_lines(*, items(code, name_ar), measure_units(name_ar))`,
      )
      .order('report_date', {ascending: false})
      .order('created_at', {ascending: false});
    if (error) throw new Error(formatPhase23Error(error.message));

    return (data ?? []).map((r: Record<string, unknown>) => {
      const trn = r.trainees as {trainee_number?: string; full_name?: string} | null | undefined;
      const crs = r.training_courses as {name_ar?: string} | null | undefined;
      const bat = r.training_batches as {name_ar?: string} | null | undefined;
      const wh = r.warehouses as {name_ar?: string} | null | undefined;
      const linesRaw = (r.kit_damage_loss_lines as Record<string, unknown>[] | null | undefined) ?? [];
      return {
        id: String(r.id),
        reportNumber: String(r.report_number),
        reportDate: String(r.report_date),
        reportType: r.report_type as DamageLossType,
        reportScope: r.report_scope as DamageLossScope,
        traineeId: r.trainee_id ? String(r.trainee_id) : null,
        traineeNumber: trn?.trainee_number ? String(trn.trainee_number) : null,
        traineeName: trn?.full_name ? String(trn.full_name) : null,
        courseId: r.course_id ? String(r.course_id) : null,
        courseNameAr: crs?.name_ar ? String(crs.name_ar) : null,
        batchId: r.batch_id ? String(r.batch_id) : null,
        batchNameAr: bat?.name_ar ? String(bat.name_ar) : null,
        warehouseId: r.warehouse_id ? String(r.warehouse_id) : null,
        warehouseNameAr: wh?.name_ar ? String(wh.name_ar) : null,
        reason: String(r.reason),
        description: String(r.description),
        attachmentPaths: Array.isArray(r.attachment_paths) ? (r.attachment_paths as string[]) : [],
        status: r.status as MissionDocStatus,
        decisionNotes: r.decision_notes ? String(r.decision_notes) : null,
        closedAt: r.closed_at ? String(r.closed_at) : null,
        createdBy: String(r.created_by),
        createdByName: String(r.created_by_name || ''),
        approvedByName: r.approved_by_name ? String(r.approved_by_name) : null,
        rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
        postedAt: r.posted_at ? String(r.posted_at) : null,
        createdAt: String(r.created_at),
        lines: linesRaw
          .map((l) => {
            const itm = l.items as {code?: string; name_ar?: string} | null | undefined;
            const unit = l.measure_units as {name_ar?: string} | null | undefined;
            return {
              id: String(l.id),
              reportId: String(l.report_id),
              lineNo: Number(l.line_no),
              custodyItemId: l.custody_item_id ? String(l.custody_item_id) : null,
              itemId: String(l.item_id),
              itemCode: String(itm?.code || ''),
              itemNameAr: String(itm?.name_ar || ''),
              unitId: String(l.unit_id),
              unitNameAr: String(unit?.name_ar || ''),
              variantLabel: l.variant_label ? String(l.variant_label) : null,
              quantity: Number(l.quantity),
              notes: l.notes ? String(l.notes) : null,
            };
          })
          .sort((a, b) => a.lineNo - b.lineNo),
      };
    });
  },

  async createDraftDamageLossReport(
    isDemoMode: boolean,
    input: SaveDamageLossInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      const trn = input.traineeId ? DEMO_TRAINEES.find((t) => t.id === input.traineeId) : null;
      const wh = input.warehouseId ? DEMO_WAREHOUSES.find((w) => w.id === input.warehouseId) : null;
      const id = `demo-dlr-${Date.now()}`;
      const mappedLines = input.lines.map((l, idx) => {
        if (input.reportScope === 'trainee_custody') {
          const cust = DEMO_CUSTODY_ITEMS.find((c) => c.id === l.custodyItemId);
          if (!cust) throw new Error('سجل العهدة غير موجود.');
          return {
            id: `demo-dlrl-${Date.now()}-${idx}`,
            reportId: id,
            lineNo: idx + 1,
            custodyItemId: cust.id,
            itemId: cust.itemId,
            itemCode: cust.itemCode,
            itemNameAr: cust.itemNameAr,
            unitId: cust.unitId,
            unitNameAr: cust.unitNameAr,
            variantLabel: cust.variantLabel,
            quantity: l.quantity,
            notes: l.notes?.trim() || null,
          };
        }
        const itm = DEMO_ITEMS.find((i) => i.id === l.itemId);
        if (!itm) throw new Error('الصنف غير موجود.');
        return {
          id: `demo-dlrl-${Date.now()}-${idx}`,
          reportId: id,
          lineNo: idx + 1,
          custodyItemId: null,
          itemId: itm.id,
          itemCode: itm.code,
          itemNameAr: itm.nameAr,
          unitId: itm.baseUnitId,
          unitNameAr: itm.baseUnitNameAr,
          variantLabel: l.variantLabel?.trim() || null,
          quantity: l.quantity,
          notes: l.notes?.trim() || null,
        };
      });

      DEMO_DAMAGE_LOSS_REPORTS.unshift({
        id,
        reportNumber: `DLR-2026-${String(DEMO_DAMAGE_LOSS_REPORTS.length + 1).padStart(5, '0')}`,
        reportDate: input.reportDate,
        reportType: input.reportType,
        reportScope: input.reportScope,
        traineeId: trn?.id || null,
        traineeNumber: trn?.traineeNumber || null,
        traineeName: trn?.fullName || null,
        courseId: trn?.courseId || null,
        courseNameAr: trn?.courseNameAr || null,
        batchId: trn?.batchId || null,
        batchNameAr: trn?.batchNameAr || null,
        warehouseId: wh?.id || null,
        warehouseNameAr: wh?.nameAr || null,
        reason: input.reason.trim(),
        description: input.description.trim(),
        attachmentPaths: input.attachmentPaths ?? [],
        status: 'draft',
        decisionNotes: null,
        closedAt: null,
        createdBy: actorId,
        createdByName: actorName,
        approvedByName: null,
        rejectionReason: null,
        postedAt: null,
        createdAt: new Date().toISOString(),
        lines: mappedLines,
      });
      return id;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('create_draft_damage_loss_report', {
      p_report_date: input.reportDate,
      p_report_type: input.reportType,
      p_report_scope: input.reportScope,
      p_trainee_id: input.traineeId || null,
      p_warehouse_id: input.warehouseId || null,
      p_reason: input.reason.trim(),
      p_description: input.description.trim(),
      p_attachment_paths: input.attachmentPaths ?? [],
      p_lines: input.lines.map((l) => ({
        custody_item_id: l.custodyItemId || null,
        item_id: l.itemId || null,
        variant_label: l.variantLabel?.trim() || null,
        quantity: l.quantity,
        notes: l.notes?.trim() || null,
      })),
    });
    if (error) throw new Error(formatPhase23Error(error.message));
    return String(data);
  },

  async updateDraftDamageLossReport(
    isDemoMode: boolean,
    reportId: string,
    input: SaveDamageLossInput,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_DAMAGE_LOSS_REPORTS.find((r) => r.id === reportId);
      if (!target) throw new Error('المحضر غير موجود.');
      if (!['draft', 'rejected'].includes(target.status)) throw new Error('لا يمكن تعديل محضر غير مسودة.');
      const trn = input.traineeId ? DEMO_TRAINEES.find((t) => t.id === input.traineeId) : null;
      const wh = input.warehouseId ? DEMO_WAREHOUSES.find((w) => w.id === input.warehouseId) : null;
      target.reportDate = input.reportDate;
      target.reportType = input.reportType;
      target.reportScope = input.reportScope;
      target.traineeId = trn?.id || null;
      target.traineeNumber = trn?.traineeNumber || null;
      target.traineeName = trn?.fullName || null;
      target.courseId = trn?.courseId || null;
      target.courseNameAr = trn?.courseNameAr || null;
      target.batchId = trn?.batchId || null;
      target.batchNameAr = trn?.batchNameAr || null;
      target.warehouseId = wh?.id || null;
      target.warehouseNameAr = wh?.nameAr || null;
      target.reason = input.reason.trim();
      target.description = input.description.trim();
      target.attachmentPaths = input.attachmentPaths ?? [];
      target.status = 'draft';
      target.rejectionReason = null;
      target.lines = input.lines.map((l, idx) => {
        if (input.reportScope === 'trainee_custody') {
          const cust = DEMO_CUSTODY_ITEMS.find((c) => c.id === l.custodyItemId);
          if (!cust) throw new Error('سجل العهدة غير موجود.');
          return {
            id: `demo-dlrl-${Date.now()}-${idx}`,
            reportId,
            lineNo: idx + 1,
            custodyItemId: cust.id,
            itemId: cust.itemId,
            itemCode: cust.itemCode,
            itemNameAr: cust.itemNameAr,
            unitId: cust.unitId,
            unitNameAr: cust.unitNameAr,
            variantLabel: cust.variantLabel,
            quantity: l.quantity,
            notes: l.notes?.trim() || null,
          };
        }
        const itm = DEMO_ITEMS.find((i) => i.id === l.itemId);
        if (!itm) throw new Error('الصنف غير موجود.');
        return {
          id: `demo-dlrl-${Date.now()}-${idx}`,
          reportId,
          lineNo: idx + 1,
          custodyItemId: null,
          itemId: itm.id,
          itemCode: itm.code,
          itemNameAr: itm.nameAr,
          unitId: itm.baseUnitId,
          unitNameAr: itm.baseUnitNameAr,
          variantLabel: l.variantLabel?.trim() || null,
          quantity: l.quantity,
          notes: l.notes?.trim() || null,
        };
      });
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('update_draft_damage_loss_report', {
      p_report_id: reportId,
      p_report_date: input.reportDate,
      p_report_type: input.reportType,
      p_report_scope: input.reportScope,
      p_trainee_id: input.traineeId || null,
      p_warehouse_id: input.warehouseId || null,
      p_reason: input.reason.trim(),
      p_description: input.description.trim(),
      p_attachment_paths: input.attachmentPaths ?? [],
      p_lines: input.lines.map((l) => ({
        custody_item_id: l.custodyItemId || null,
        item_id: l.itemId || null,
        variant_label: l.variantLabel?.trim() || null,
        quantity: l.quantity,
        notes: l.notes?.trim() || null,
      })),
    });
    if (error) throw new Error(formatPhase23Error(error.message));
  },

  async workflowDamageLossReport(
    isDemoMode: boolean,
    action: 'submit' | 'approve' | 'reject' | 'post',
    reportId: string,
    actorId: string,
    actorName: string,
    noteOrReason?: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_DAMAGE_LOSS_REPORTS.find((r) => r.id === reportId);
      if (!target) throw new Error('المحضر غير موجود.');
      if (action === 'submit') {
        target.status = 'pending_approval';
        target.rejectionReason = null;
      } else if (action === 'approve') {
        if (target.createdBy === actorId) throw new Error('لا يسمح لمعد المحضر باعتماده بنفسه.');
        target.status = 'approved';
        target.approvedByName = actorName;
        target.decisionNotes = noteOrReason?.trim() || null;
      } else if (action === 'reject') {
        if (!noteOrReason?.trim()) throw new Error('يجب توضيح سبب الرفض.');
        target.status = 'rejected';
        target.rejectionReason = noteOrReason.trim();
      } else if (action === 'post') {
        if (target.status !== 'approved') throw new Error('يجب اعتماد المحضر قبل الترحيل.');
        const nowIso = new Date().toISOString();
        for (const l of target.lines) {
          if (target.reportScope === 'trainee_custody') {
            const cust = DEMO_CUSTODY_ITEMS.find((c) => c.id === l.custodyItemId);
            if (!cust || cust.remainingQuantity < l.quantity) {
              throw new Error('الكمية المبلغ عنها تتجاوز المتبقي في عهدة المتدرب.');
            }
            if (target.reportType === 'damage') cust.damagedQuantity += l.quantity;
            else cust.lostQuantity += l.quantity;
            cust.remainingQuantity -= l.quantity;
            cust.clearanceStatus = cust.remainingQuantity === 0 ? 'fully_returned' : 'partial_return';
            const lid = `demo-clg-dl-${Date.now()}-${l.lineNo}`;
            DEMO_LEDGER_TRAINEE_MAP[lid] = cust.traineeId;
            DEMO_CUSTODY_LEDGER.unshift({
              ledgerId: lid,
              entryNumber: `CLG-2026-${String(DEMO_CUSTODY_LEDGER.length + 1).padStart(6, '0')}`,
              eventDate: target.reportDate,
              eventType: target.reportType,
              documentType: 'kit_damage_loss_report',
              documentNumber: target.reportNumber,
              itemCode: l.itemCode,
              itemNameAr: l.itemNameAr,
              unitNameAr: l.unitNameAr,
              variantLabel: l.variantLabel,
              quantity: l.quantity,
              signedCustodyDelta: -l.quantity,
              conditionLabel: target.reportType,
              notes: target.reason,
              createdByName: actorName,
              createdAt: nowIso,
            });
          } else {
            const ws = DEMO_WAREHOUSE_STOCK.find(
              (r) => r.warehouseId === target.warehouseId && r.itemId === l.itemId,
            );
            const before = ws?.quantityOnHand ?? 0;
            if (!ws || before < l.quantity) throw new Error('رصيد المستودع غير كافٍ.');
            ws.quantityOnHand = before - l.quantity;
            DEMO_STOCK_MOVEMENTS.unshift({
              id: `demo-mov-dl-${Date.now()}-${l.lineNo}`,
              movementNumber: `MOV-2026-${String(DEMO_STOCK_MOVEMENTS.length + 1).padStart(6, '0')}`,
              itemId: l.itemId,
              itemCode: l.itemCode,
              itemNameAr: l.itemNameAr,
              warehouseId: target.warehouseId!,
              warehouseCode: '',
              warehouseNameAr: target.warehouseNameAr || '',
              movementType: 'adjustment_out',
              documentType: 'kit_damage_loss_report',
              documentId: target.id,
              sourceLineId: l.id,
              documentNumber: target.reportNumber,
              unitId: l.unitId,
              unitNameAr: l.unitNameAr,
              quantity: l.quantity,
              signedQuantity: -l.quantity,
              unitCost: null,
              totalCost: null,
              balanceBefore: before,
              balanceAfter: before - l.quantity,
              movementDate: target.reportDate,
              createdBy: actorId,
              createdByName: actorName,
              createdAt: nowIso,
            });
          }
        }
        target.status = 'posted';
        target.postedAt = nowIso;
        target.closedAt = nowIso;
      }
      return;
    }

    const supabase = requireLiveClient();
    const rpcMap = {
      submit: {fn: 'submit_damage_loss_report', args: {p_report_id: reportId, p_notes: noteOrReason?.trim() || null}},
      approve: {fn: 'approve_damage_loss_report', args: {p_report_id: reportId, p_decision_notes: noteOrReason?.trim() || null}},
      reject: {fn: 'reject_damage_loss_report', args: {p_report_id: reportId, p_reason: noteOrReason?.trim() || ''}},
      post: {fn: 'post_damage_loss_report', args: {p_report_id: reportId}},
    };
    const {error} = await supabase.rpc(rpcMap[action].fn, rpcMap[action].args);
    if (error) throw new Error(formatPhase23Error(error.message));
  },

  // ==========================================================================
  // 9. Filterable Reporting RPCs (All 10 Reports)
  // ==========================================================================
  async fetchRptCustodySummary(
    isDemoMode: boolean,
    filters: MissionsReportFilters,
  ): Promise<RptTraineeCustodyRow[]> {
    if (isDemoMode) {
      return DEMO_CUSTODY_ITEMS.filter((c) => {
        const trn = DEMO_TRAINEES.find((t) => t.id === c.traineeId);
        if (filters.courseId && c.courseId !== filters.courseId) return false;
        if (filters.batchId && c.batchId !== filters.batchId) return false;
        if (filters.itemId && c.itemId !== filters.itemId) return false;
        if (filters.fromDate && c.deliveredDate < filters.fromDate) return false;
        if (filters.toDate && c.deliveredDate > filters.toDate) return false;
        if (
          filters.onlyPendingClearance &&
          !(c.custodyKind === 'returnable' && c.remainingQuantity > 0 && !trn?.custodyClosed)
        ) {
          return false;
        }
        return true;
      }).map((c) => {
        const trn = DEMO_TRAINEES.find((t) => t.id === c.traineeId);
        return {
          traineeId: c.traineeId,
          traineeNumber: c.traineeNumber,
          traineeName: c.traineeName,
          statusCode: trn?.statusCode || 'active',
          custodyClosed: Boolean(trn?.custodyClosed),
          courseNameAr: c.courseNameAr,
          batchNameAr: c.batchNameAr,
          itemId: c.itemId,
          itemCode: c.itemCode,
          itemNameAr: c.itemNameAr,
          variantLabel: c.variantLabel,
          custodyKind: c.custodyKind,
          originalQuantity: c.originalQuantity,
          returnedQuantity: c.returnedQuantity,
          exchangedOutQuantity: c.exchangedOutQuantity,
          damagedQuantity: c.damagedQuantity,
          lostQuantity: c.lostQuantity,
          remainingQuantity: c.remainingQuantity,
          clearanceStatus: c.clearanceStatus,
          deliveredDate: c.deliveredDate,
        };
      });
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('rpt_trainee_custody_summary', {
      p_course_id: filters.courseId || null,
      p_batch_id: filters.batchId || null,
      p_item_id: filters.itemId || null,
      p_from_date: filters.fromDate || null,
      p_to_date: filters.toDate || null,
      p_only_pending_clearance: Boolean(filters.onlyPendingClearance),
    });
    if (error) throw new Error(formatPhase23Error(error.message));
    return (data ?? []).map((r: Record<string, unknown>) => ({
      traineeId: String(r.trainee_id),
      traineeNumber: String(r.trainee_number),
      traineeName: String(r.trainee_name),
      statusCode: String(r.status_code),
      custodyClosed: Boolean(r.custody_closed),
      courseNameAr: String(r.course_name_ar),
      batchNameAr: String(r.batch_name_ar),
      itemId: String(r.item_id),
      itemCode: String(r.item_code),
      itemNameAr: String(r.item_name_ar),
      variantLabel: r.variant_label ? String(r.variant_label) : null,
      custodyKind: r.custody_kind as KitCustodyKind,
      originalQuantity: Number(r.original_quantity),
      returnedQuantity: Number(r.returned_quantity),
      exchangedOutQuantity: Number(r.exchanged_out_quantity),
      damagedQuantity: Number(r.damaged_quantity),
      lostQuantity: Number(r.lost_quantity),
      remainingQuantity: Number(r.remaining_quantity),
      clearanceStatus: r.clearance_status as CustodyClearanceStatus,
      deliveredDate: String(r.delivered_date),
    }));
  },

  async fetchRptBatchPlannedVsActual(
    isDemoMode: boolean,
    filters: MissionsReportFilters,
  ): Promise<RptBatchPlannedVsActualRow[]> {
    if (isDemoMode) {
      const rows: RptBatchPlannedVsActualRow[] = [];
      for (const plan of DEMO_BATCH_KIT_PLANS) {
        const bat = DEMO_TRAINING_BATCHES.find((b) => b.id === plan.batchId);
        if (!bat) continue;
        if (filters.courseId && bat.courseId !== filters.courseId) continue;
        if (filters.batchId && bat.id !== filters.batchId) continue;
        const count = Math.max(bat.enrolledTraineesCount, bat.targetTraineesCount);
        for (const l of plan.lines) {
          if (filters.itemId && l.itemId !== filters.itemId) continue;
          const totalPlanned = l.quantityPerTrainee * count;
          const actual = DEMO_CUSTODY_ITEMS.filter(
            (c) => c.batchId === bat.id && c.itemId === l.itemId,
          ).reduce((s, c) => s + c.originalQuantity, 0);
          rows.push({
            batchId: bat.id,
            courseNameAr: bat.courseNameAr,
            batchNameAr: bat.nameAr,
            traineesCount: count,
            itemId: l.itemId,
            itemCode: l.itemCode,
            itemNameAr: l.itemNameAr,
            unitNameAr: l.unitNameAr,
            plannedPerTrainee: l.quantityPerTrainee,
            totalPlannedQuantity: totalPlanned,
            actualDeliveredQuantity: actual,
            varianceQuantity: actual - totalPlanned,
            latestUnitCost: null,
            estimatedTotalCost: null,
          });
        }
      }
      return rows;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('rpt_batch_planned_vs_actual', {
      p_course_id: filters.courseId || null,
      p_batch_id: filters.batchId || null,
      p_item_id: filters.itemId || null,
      p_from_date: filters.fromDate || null,
      p_to_date: filters.toDate || null,
    });
    if (error) throw new Error(formatPhase23Error(error.message));
    return (data ?? []).map((r: Record<string, unknown>) => ({
      batchId: String(r.batch_id),
      courseNameAr: String(r.course_name_ar),
      batchNameAr: String(r.batch_name_ar),
      traineesCount: Number(r.trainees_count),
      itemId: String(r.item_id),
      itemCode: String(r.item_code),
      itemNameAr: String(r.item_name_ar),
      unitNameAr: String(r.unit_name_ar),
      plannedPerTrainee: Number(r.planned_per_trainee),
      totalPlannedQuantity: Number(r.total_planned_quantity),
      actualDeliveredQuantity: Number(r.actual_delivered_quantity),
      varianceQuantity: Number(r.variance_quantity),
      latestUnitCost: r.latest_unit_cost !== null && r.latest_unit_cost !== undefined ? Number(r.latest_unit_cost) : null,
      estimatedTotalCost:
        r.estimated_total_cost !== null && r.estimated_total_cost !== undefined
          ? Number(r.estimated_total_cost)
          : null,
    }));
  },

  async fetchRptSizesRequiredVsAvailable(
    isDemoMode: boolean,
    filters: MissionsReportFilters,
  ): Promise<RptSizesRequiredVsAvailableRow[]> {
    if (isDemoMode) {
      const map = new Map<string, RptSizesRequiredVsAvailableRow>();
      for (const p of DEMO_BATCH_KIT_PLANS) {
        const bat = DEMO_TRAINING_BATCHES.find((b) => b.id === p.batchId);
        if (!bat) continue;
        if (filters.courseId && bat.courseId !== filters.courseId) continue;
        if (filters.batchId && bat.id !== filters.batchId) continue;
        const cnt = Math.max(bat.enrolledTraineesCount, bat.targetTraineesCount);
        for (const l of p.lines) {
          if (filters.itemId && l.itemId !== filters.itemId) continue;
          const vLabel = l.requiredVariantLabel || 'حسب المقاس';
          const key = `${l.itemId}:${vLabel}`;
          const stock = DEMO_WAREHOUSE_STOCK.filter((ws) => ws.itemId === l.itemId).reduce(
            (s, ws) => s + ws.quantityOnHand,
            0,
          );
          const cur = map.get(key) ?? {
            itemId: l.itemId,
            itemCode: l.itemCode,
            itemNameAr: l.itemNameAr,
            variantLabel: vLabel,
            plannedQuantity: 0,
            deliveredQuantity: 0,
            warehouseTotalStock: stock,
          };
          cur.plannedQuantity += l.quantityPerTrainee * cnt;
          map.set(key, cur);
        }
      }
      for (const c of DEMO_CUSTODY_ITEMS) {
        if (filters.courseId && c.courseId !== filters.courseId) continue;
        if (filters.batchId && c.batchId !== filters.batchId) continue;
        if (filters.itemId && c.itemId !== filters.itemId) continue;
        const vLabel = c.variantLabel || 'غير محدد';
        const key = `${c.itemId}:${vLabel}`;
        const stock = DEMO_WAREHOUSE_STOCK.filter((ws) => ws.itemId === c.itemId).reduce(
          (s, ws) => s + ws.quantityOnHand,
          0,
        );
        const cur = map.get(key) ?? {
          itemId: c.itemId,
          itemCode: c.itemCode,
          itemNameAr: c.itemNameAr,
          variantLabel: vLabel,
          plannedQuantity: 0,
          deliveredQuantity: 0,
          warehouseTotalStock: stock,
        };
        cur.deliveredQuantity += c.originalQuantity;
        map.set(key, cur);
      }
      return Array.from(map.values());
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('rpt_sizes_required_vs_available', {
      p_course_id: filters.courseId || null,
      p_batch_id: filters.batchId || null,
      p_item_id: filters.itemId || null,
    });
    if (error) throw new Error(formatPhase23Error(error.message));
    return (data ?? []).map((r: Record<string, unknown>) => ({
      itemId: String(r.item_id),
      itemCode: String(r.item_code),
      itemNameAr: String(r.item_name_ar),
      variantLabel: String(r.variant_label),
      plannedQuantity: Number(r.planned_quantity),
      deliveredQuantity: Number(r.delivered_quantity),
      warehouseTotalStock: Number(r.warehouse_total_stock),
    }));
  },

  async fetchRptKitExchanges(
    isDemoMode: boolean,
    filters: MissionsReportFilters,
  ): Promise<RptKitExchangeRow[]> {
    if (isDemoMode) {
      return DEMO_KIT_EXCHANGES.filter(
        (e) =>
          (!filters.courseId || e.courseId === filters.courseId) &&
          (!filters.batchId || e.batchId === filters.batchId) &&
          (!filters.fromDate || e.exchangeDate >= filters.fromDate) &&
          (!filters.toDate || e.exchangeDate <= filters.toDate),
      ).flatMap((e) =>
        e.lines
          .filter(
            (l) => !filters.itemId || l.returnedItemId === filters.itemId || l.replacementItemId === filters.itemId,
          )
          .map((l) => ({
            exchangeId: e.id,
            exchangeNumber: e.exchangeNumber,
            exchangeDate: e.exchangeDate,
            status: e.status,
            traineeNumber: e.traineeNumber,
            traineeName: e.traineeName,
            courseNameAr: e.courseNameAr,
            batchNameAr: e.batchNameAr,
            returnedItemNameAr: l.returnedItemNameAr,
            oldVariantLabel: l.oldVariantLabel,
            returnedCondition: l.returnedCondition,
            replacementItemNameAr: l.replacementItemNameAr,
            replacementVariantLabel: l.replacementVariantLabel,
            quantity: l.quantity,
            exchangeReason: l.exchangeReason,
          })),
      );
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('rpt_kit_exchanges', {
      p_course_id: filters.courseId || null,
      p_batch_id: filters.batchId || null,
      p_item_id: filters.itemId || null,
      p_from_date: filters.fromDate || null,
      p_to_date: filters.toDate || null,
    });
    if (error) throw new Error(formatPhase23Error(error.message));
    return (data ?? []).map((r: Record<string, unknown>) => ({
      exchangeId: String(r.exchange_id),
      exchangeNumber: String(r.exchange_number),
      exchangeDate: String(r.exchange_date),
      status: r.status as MissionDocStatus,
      traineeNumber: String(r.trainee_number),
      traineeName: String(r.trainee_name),
      courseNameAr: String(r.course_name_ar),
      batchNameAr: String(r.batch_name_ar),
      returnedItemNameAr: String(r.returned_item_name_ar),
      oldVariantLabel: r.old_variant_label ? String(r.old_variant_label) : null,
      returnedCondition: r.returned_condition as ExchangeReturnCondition,
      replacementItemNameAr: String(r.replacement_item_name_ar),
      replacementVariantLabel: r.replacement_variant_label ? String(r.replacement_variant_label) : null,
      quantity: Number(r.quantity),
      exchangeReason: String(r.exchange_reason),
    }));
  },

  async fetchRptKitReturns(
    isDemoMode: boolean,
    filters: MissionsReportFilters,
  ): Promise<RptKitReturnRow[]> {
    if (isDemoMode) {
      return DEMO_KIT_RETURNS.filter(
        (r) =>
          (!filters.courseId || r.courseId === filters.courseId) &&
          (!filters.batchId || r.batchId === filters.batchId) &&
          (!filters.fromDate || r.returnDate >= filters.fromDate) &&
          (!filters.toDate || r.returnDate <= filters.toDate),
      ).flatMap((r) =>
        r.lines
          .filter((l) => !filters.itemId || l.itemId === filters.itemId)
          .map((l) => ({
            returnId: r.id,
            returnNumber: r.returnNumber,
            returnDate: r.returnDate,
            returnTrigger: r.returnTrigger,
            status: r.status,
            traineeNumber: r.traineeNumber,
            traineeName: r.traineeName,
            courseNameAr: r.courseNameAr,
            batchNameAr: r.batchNameAr,
            itemCode: l.itemCode,
            itemNameAr: l.itemNameAr,
            variantLabel: l.variantLabel,
            returnedQuantity: l.returnedQuantity,
            remainingAfterQuantity: l.remainingAfterQuantity,
            returnOutcome: l.returnOutcome,
            pieceCondition: l.pieceCondition,
            nonReturnReason: l.nonReturnReason,
          })),
      );
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('rpt_kit_returns', {
      p_course_id: filters.courseId || null,
      p_batch_id: filters.batchId || null,
      p_item_id: filters.itemId || null,
      p_from_date: filters.fromDate || null,
      p_to_date: filters.toDate || null,
    });
    if (error) throw new Error(formatPhase23Error(error.message));
    return (data ?? []).map((r: Record<string, unknown>) => ({
      returnId: String(r.return_id),
      returnNumber: String(r.return_number),
      returnDate: String(r.return_date),
      returnTrigger: r.return_trigger as ReturnTriggerType,
      status: r.status as MissionDocStatus,
      traineeNumber: String(r.trainee_number),
      traineeName: String(r.trainee_name),
      courseNameAr: String(r.course_name_ar),
      batchNameAr: String(r.batch_name_ar),
      itemCode: String(r.item_code),
      itemNameAr: String(r.item_name_ar),
      variantLabel: r.variant_label ? String(r.variant_label) : null,
      returnedQuantity: Number(r.returned_quantity),
      remainingAfterQuantity: Number(r.remaining_after_quantity),
      returnOutcome: r.return_outcome as ReturnOutcomeType,
      pieceCondition: r.piece_condition ? (String(r.piece_condition) as ReturnPieceCondition) : null,
      nonReturnReason: r.non_return_reason ? String(r.non_return_reason) : null,
    }));
  },

  async fetchRptDamageLoss(
    isDemoMode: boolean,
    filters: MissionsReportFilters,
  ): Promise<RptKitDamageLossRow[]> {
    if (isDemoMode) {
      return DEMO_DAMAGE_LOSS_REPORTS.filter(
        (r) =>
          (!filters.courseId || r.courseId === filters.courseId) &&
          (!filters.batchId || r.batchId === filters.batchId) &&
          (!filters.fromDate || r.reportDate >= filters.fromDate) &&
          (!filters.toDate || r.reportDate <= filters.toDate),
      ).flatMap((r) =>
        r.lines
          .filter((l) => !filters.itemId || l.itemId === filters.itemId)
          .map((l) => ({
            reportId: r.id,
            reportNumber: r.reportNumber,
            reportDate: r.reportDate,
            reportType: r.reportType,
            reportScope: r.reportScope,
            status: r.status,
            traineeNumber: r.traineeNumber,
            traineeName: r.traineeName,
            courseNameAr: r.courseNameAr,
            batchNameAr: r.batchNameAr,
            warehouseNameAr: r.warehouseNameAr,
            itemCode: l.itemCode,
            itemNameAr: l.itemNameAr,
            variantLabel: l.variantLabel,
            quantity: l.quantity,
            reason: r.reason,
            decisionNotes: r.decisionNotes,
          })),
      );
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('rpt_kit_damage_loss', {
      p_course_id: filters.courseId || null,
      p_batch_id: filters.batchId || null,
      p_item_id: filters.itemId || null,
      p_from_date: filters.fromDate || null,
      p_to_date: filters.toDate || null,
    });
    if (error) throw new Error(formatPhase23Error(error.message));
    return (data ?? []).map((r: Record<string, unknown>) => ({
      reportId: String(r.report_id),
      reportNumber: String(r.report_number),
      reportDate: String(r.report_date),
      reportType: r.report_type as DamageLossType,
      reportScope: r.report_scope as DamageLossScope,
      status: r.status as MissionDocStatus,
      traineeNumber: r.trainee_number ? String(r.trainee_number) : null,
      traineeName: r.trainee_name ? String(r.trainee_name) : null,
      courseNameAr: r.course_name_ar ? String(r.course_name_ar) : null,
      batchNameAr: r.batch_name_ar ? String(r.batch_name_ar) : null,
      warehouseNameAr: r.warehouse_name_ar ? String(r.warehouse_name_ar) : null,
      itemCode: String(r.item_code),
      itemNameAr: String(r.item_name_ar),
      variantLabel: r.variant_label ? String(r.variant_label) : null,
      quantity: Number(r.quantity),
      reason: String(r.reason),
      decisionNotes: r.decision_notes ? String(r.decision_notes) : null,
    }));
  },
};
