import {getSupabaseClient, getSupabaseInitState} from '@/src/lib/supabaseClient';
import {
  DEMO_ITEMS,
  DEMO_MEASURE_UNITS,
  DEMO_STOCK_COUNTS,
  DEMO_STOCK_ISSUES,
  DEMO_STOCK_MOVEMENTS,
  DEMO_STOCK_TRANSFERS,
  DEMO_WAREHOUSES,
  DEMO_WAREHOUSE_STOCK,
} from '@/src/services/inventoryDemoData';
import type {
  DepartmentCode,
  StockCount,
  StockCountLine,
  StockCountStatus,
  StockIssue,
  StockIssueLine,
  StockIssueStatus,
  StockTransfer,
  StockTransferLine,
  StockTransferStatus,
} from '@/src/types/erp';

export interface StockIssueLineInput {
  itemId: string;
  unitId: string;
  requestedQuantity: number;
  variantLabel?: string;
  notes?: string;
}

export interface SaveStockIssueInput {
  issueDate: string;
  warehouseId: string;
  departmentCode?: DepartmentCode | '';
  beneficiaryName: string;
  recipientName: string;
  issueReason: string;
  referenceRequestNo?: string;
  notes?: string;
  lines: StockIssueLineInput[];
}

export interface ApproveIssueLineInput {
  lineId: string;
  approvedQuantity: number;
}

export interface StockTransferLineInput {
  itemId: string;
  unitId: string;
  quantity: number;
  variantLabel?: string;
  notes?: string;
}

export interface SaveStockTransferInput {
  transferDate: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  notes?: string;
  lines: StockTransferLineInput[];
}

export interface OpenStockCountInput {
  warehouseId: string;
  countStartDate: string;
  notes?: string;
  itemIds?: string[];
}

export interface SaveStockCountLineInput {
  lineId: string;
  itemId: string;
  countedQuantity: number;
  varianceReason?: string;
  notes?: string;
}

function requireLiveClient() {
  const client = getSupabaseClient();
  if (!client) {
    const state = getSupabaseInitState();
    throw new Error(state.errorMessage || 'اتصال النظام بقاعدة البيانات غير مهيأ حالياً.');
  }
  return client;
}

function formatPhase22Error(message: string): string {
  const lower = message.toLowerCase();
  if (
    lower.includes('could not find the table') ||
    lower.includes('does not exist') ||
    lower.includes('schema cache') ||
    lower.includes('could not find the function')
  ) {
    return 'وحدة العمليات المخزنية غير مفعلة حالياً في قاعدة البيانات.';
  }
  return message;
}

function mapIssueLines(rows: Record<string, unknown>[]): StockIssueLine[] {
  return rows
    .map((line) => {
      const itemObj = line.items as {code?: string; name_ar?: string} | null | undefined;
      const unitObj = line.measure_units as
        | {name_ar?: string; allow_fractional?: boolean}
        | null
        | undefined;
      return {
        id: String(line.id),
        issueId: String(line.issue_id),
        lineNo: Number(line.line_no),
        itemId: String(line.item_id),
        itemCode: String(itemObj?.code || ''),
        itemNameAr: String(itemObj?.name_ar || ''),
        unitId: String(line.unit_id),
        unitNameAr: String(unitObj?.name_ar || ''),
        allowFractional: Boolean(unitObj?.allow_fractional),
        requestedQuantity: Number(line.requested_quantity),
        approvedQuantity:
          line.approved_quantity !== null && line.approved_quantity !== undefined
            ? Number(line.approved_quantity)
            : null,
        issuedQuantity: Number(line.issued_quantity ?? 0),
        variantLabel: line.variant_label ? String(line.variant_label) : null,
        notes: line.notes ? String(line.notes) : null,
      };
    })
    .sort((a, b) => a.lineNo - b.lineNo);
}

function mapTransferLines(rows: Record<string, unknown>[]): StockTransferLine[] {
  return rows
    .map((line) => {
      const itemObj = line.items as {code?: string; name_ar?: string} | null | undefined;
      const unitObj = line.measure_units as
        | {name_ar?: string; allow_fractional?: boolean}
        | null
        | undefined;
      return {
        id: String(line.id),
        transferId: String(line.transfer_id),
        lineNo: Number(line.line_no),
        itemId: String(line.item_id),
        itemCode: String(itemObj?.code || ''),
        itemNameAr: String(itemObj?.name_ar || ''),
        unitId: String(line.unit_id),
        unitNameAr: String(unitObj?.name_ar || ''),
        allowFractional: Boolean(unitObj?.allow_fractional),
        quantity: Number(line.quantity),
        variantLabel: line.variant_label ? String(line.variant_label) : null,
        notes: line.notes ? String(line.notes) : null,
      };
    })
    .sort((a, b) => a.lineNo - b.lineNo);
}

function mapCountLines(rows: Record<string, unknown>[]): StockCountLine[] {
  return rows
    .map((line) => {
      const itemObj = line.items as {code?: string; name_ar?: string} | null | undefined;
      const unitObj = line.measure_units as
        | {name_ar?: string; allow_fractional?: boolean}
        | null
        | undefined;
      return {
        id: String(line.id),
        countId: String(line.count_id),
        lineNo: Number(line.line_no),
        itemId: String(line.item_id),
        itemCode: String(itemObj?.code || ''),
        itemNameAr: String(itemObj?.name_ar || ''),
        unitId: String(line.unit_id),
        unitNameAr: String(unitObj?.name_ar || ''),
        allowFractional: Boolean(unitObj?.allow_fractional),
        systemQuantity: Number(line.system_quantity ?? 0),
        countedQuantity:
          line.counted_quantity !== null && line.counted_quantity !== undefined
            ? Number(line.counted_quantity)
            : null,
        varianceQuantity:
          line.variance_quantity !== null && line.variance_quantity !== undefined
            ? Number(line.variance_quantity)
            : null,
        varianceReason: line.variance_reason ? String(line.variance_reason) : null,
        notes: line.notes ? String(line.notes) : null,
        snapshotTakenAt: String(line.snapshot_taken_at),
        snapshotMovementAt: line.snapshot_movement_at ? String(line.snapshot_movement_at) : null,
        snapshotMovementCount: Number(line.snapshot_movement_count ?? 0),
      };
    })
    .sort((a, b) => a.lineNo - b.lineNo);
}

export const inventoryOperationsService = {
  // ==========================================================================
  // Stock Issues (سندات الصرف المخزني)
  // ==========================================================================
  async fetchStockIssues(isDemoMode: boolean): Promise<StockIssue[]> {
    if (isDemoMode) {
      return [...DEMO_STOCK_ISSUES];
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('stock_issues')
      .select(
        `
        id, issue_number, issue_date, warehouse_id, department_code,
        beneficiary_name, recipient_name, issue_reason, reference_request_id, reference_request_no,
        notes, status, total_requested_quantity, total_approved_quantity, total_issued_quantity,
        created_by, created_by_name, submitted_by, submitted_at,
        approved_by, approved_by_name, approved_at, rejected_by, rejected_at, rejection_reason,
        posted_by, posted_at, created_at, updated_at,
        warehouses(code, name_ar),
        departments(name_ar),
        stock_issue_lines(
          id, issue_id, line_no, item_id, unit_id, requested_quantity, approved_quantity, issued_quantity,
          variant_label, notes,
          items(code, name_ar),
          measure_units(name_ar, allow_fractional)
        )
      `,
      )
      .order('issue_date', {ascending: false})
      .order('created_at', {ascending: false});

    if (error) throw new Error(formatPhase22Error(error.message));

    return (data ?? []).map((row: Record<string, unknown>) => {
      const wh = row.warehouses as {code?: string; name_ar?: string} | null | undefined;
      const dept = row.departments as {name_ar?: string} | null | undefined;
      const linesRaw = (row.stock_issue_lines as Record<string, unknown>[] | null | undefined) ?? [];

      return {
        id: String(row.id),
        issueNumber: String(row.issue_number),
        issueDate: String(row.issue_date),
        warehouseId: String(row.warehouse_id),
        warehouseCode: String(wh?.code || ''),
        warehouseNameAr: String(wh?.name_ar || ''),
        departmentCode: (row.department_code as DepartmentCode | null) ?? null,
        departmentNameAr: dept?.name_ar ? String(dept.name_ar) : null,
        beneficiaryName: String(row.beneficiary_name),
        recipientName: String(row.recipient_name),
        issueReason: String(row.issue_reason),
        referenceRequestId: row.reference_request_id ? String(row.reference_request_id) : null,
        referenceRequestNo: row.reference_request_no ? String(row.reference_request_no) : null,
        notes: row.notes ? String(row.notes) : null,
        status: row.status as StockIssueStatus,
        totalRequestedQuantity: Number(row.total_requested_quantity ?? 0),
        totalApprovedQuantity:
          row.total_approved_quantity !== null && row.total_approved_quantity !== undefined
            ? Number(row.total_approved_quantity)
            : null,
        totalIssuedQuantity: Number(row.total_issued_quantity ?? 0),
        createdBy: String(row.created_by),
        createdByName: String(row.created_by_name || ''),
        submittedBy: row.submitted_by ? String(row.submitted_by) : null,
        submittedAt: row.submitted_at ? String(row.submitted_at) : null,
        approvedBy: row.approved_by ? String(row.approved_by) : null,
        approvedByName: row.approved_by_name ? String(row.approved_by_name) : null,
        approvedAt: row.approved_at ? String(row.approved_at) : null,
        rejectedBy: row.rejected_by ? String(row.rejected_by) : null,
        rejectedAt: row.rejected_at ? String(row.rejected_at) : null,
        rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
        postedBy: row.posted_by ? String(row.posted_by) : null,
        postedAt: row.posted_at ? String(row.posted_at) : null,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
        lines: mapIssueLines(linesRaw),
      };
    });
  },

  async createDraftStockIssue(
    isDemoMode: boolean,
    input: SaveStockIssueInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      const wh = DEMO_WAREHOUSES.find((w) => w.id === input.warehouseId);
      if (!wh || !wh.isActive) throw new Error('المستودع المصدر غير موجود أو موقوف.');
      const newId = `demo-iss-${Date.now()}`;
      const mappedLines: StockIssueLine[] = input.lines.map((l, idx) => {
        const item = DEMO_ITEMS.find((i) => i.id === l.itemId);
        const unit = DEMO_MEASURE_UNITS.find((u) => u.id === l.unitId);
        return {
          id: `demo-issl-${Date.now()}-${idx}`,
          issueId: newId,
          lineNo: idx + 1,
          itemId: l.itemId,
          itemCode: item?.code || '',
          itemNameAr: item?.nameAr || '',
          unitId: l.unitId,
          unitNameAr: unit?.nameAr || '',
          allowFractional: Boolean(unit?.allowFractional),
          requestedQuantity: l.requestedQuantity,
          approvedQuantity: null,
          issuedQuantity: 0,
          variantLabel: l.variantLabel?.trim() || null,
          notes: l.notes?.trim() || null,
        };
      });
      DEMO_STOCK_ISSUES.unshift({
        id: newId,
        issueNumber: `ISS-2026-${String(DEMO_STOCK_ISSUES.length + 1).padStart(5, '0')}`,
        issueDate: input.issueDate,
        warehouseId: input.warehouseId,
        warehouseCode: wh.code,
        warehouseNameAr: wh.nameAr,
        departmentCode: input.departmentCode || null,
        departmentNameAr: input.departmentCode || null,
        beneficiaryName: input.beneficiaryName.trim(),
        recipientName: input.recipientName.trim(),
        issueReason: input.issueReason.trim(),
        referenceRequestId: null,
        referenceRequestNo: input.referenceRequestNo?.trim() || null,
        notes: input.notes?.trim() || null,
        status: 'draft',
        totalRequestedQuantity: mappedLines.reduce((s, l) => s + l.requestedQuantity, 0),
        totalApprovedQuantity: null,
        totalIssuedQuantity: 0,
        createdBy: actorId,
        createdByName: actorName,
        submittedBy: null,
        submittedAt: null,
        approvedBy: null,
        approvedByName: null,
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
    const {data, error} = await supabase.rpc('create_draft_stock_issue', {
      p_issue_date: input.issueDate,
      p_warehouse_id: input.warehouseId,
      p_department_code: input.departmentCode || null,
      p_beneficiary_name: input.beneficiaryName.trim(),
      p_recipient_name: input.recipientName.trim(),
      p_issue_reason: input.issueReason.trim(),
      p_reference_request_no: input.referenceRequestNo?.trim() || null,
      p_notes: input.notes?.trim() || null,
      p_lines: input.lines.map((l) => ({
        item_id: l.itemId,
        unit_id: l.unitId,
        requested_quantity: l.requestedQuantity,
        variant_label: l.variantLabel?.trim() || null,
        notes: l.notes?.trim() || null,
      })),
    });

    if (error) throw new Error(formatPhase22Error(error.message));
    return String(data);
  },

  async updateDraftStockIssue(
    isDemoMode: boolean,
    issueId: string,
    input: SaveStockIssueInput,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_ISSUES.find((i) => i.id === issueId);
      if (!target) throw new Error('سند الصرف غير موجود.');
      if (!['draft', 'rejected'].includes(target.status)) {
        throw new Error('لا يمكن تعديل سند صرف بعد إرساله للاعتماد أو ترحيله.');
      }
      const wh = DEMO_WAREHOUSES.find((w) => w.id === input.warehouseId);
      if (!wh) throw new Error('المستودع المصدر غير موجود.');
      const mappedLines: StockIssueLine[] = input.lines.map((l, idx) => {
        const item = DEMO_ITEMS.find((i) => i.id === l.itemId);
        const unit = DEMO_MEASURE_UNITS.find((u) => u.id === l.unitId);
        return {
          id: `demo-issl-${Date.now()}-${idx}`,
          issueId,
          lineNo: idx + 1,
          itemId: l.itemId,
          itemCode: item?.code || '',
          itemNameAr: item?.nameAr || '',
          unitId: l.unitId,
          unitNameAr: unit?.nameAr || '',
          allowFractional: Boolean(unit?.allowFractional),
          requestedQuantity: l.requestedQuantity,
          approvedQuantity: null,
          issuedQuantity: 0,
          variantLabel: l.variantLabel?.trim() || null,
          notes: l.notes?.trim() || null,
        };
      });
      target.issueDate = input.issueDate;
      target.warehouseId = input.warehouseId;
      target.warehouseCode = wh.code;
      target.warehouseNameAr = wh.nameAr;
      target.departmentCode = input.departmentCode || null;
      target.beneficiaryName = input.beneficiaryName.trim();
      target.recipientName = input.recipientName.trim();
      target.issueReason = input.issueReason.trim();
      target.referenceRequestNo = input.referenceRequestNo?.trim() || null;
      target.notes = input.notes?.trim() || null;
      target.status = 'draft';
      target.rejectionReason = null;
      target.totalRequestedQuantity = mappedLines.reduce((s, l) => s + l.requestedQuantity, 0);
      target.totalApprovedQuantity = null;
      target.totalIssuedQuantity = 0;
      target.lines = mappedLines;
      target.updatedAt = new Date().toISOString();
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('update_draft_stock_issue', {
      p_issue_id: issueId,
      p_issue_date: input.issueDate,
      p_warehouse_id: input.warehouseId,
      p_department_code: input.departmentCode || null,
      p_beneficiary_name: input.beneficiaryName.trim(),
      p_recipient_name: input.recipientName.trim(),
      p_issue_reason: input.issueReason.trim(),
      p_reference_request_no: input.referenceRequestNo?.trim() || null,
      p_notes: input.notes?.trim() || null,
      p_lines: input.lines.map((l) => ({
        item_id: l.itemId,
        unit_id: l.unitId,
        requested_quantity: l.requestedQuantity,
        variant_label: l.variantLabel?.trim() || null,
        notes: l.notes?.trim() || null,
      })),
    });

    if (error) throw new Error(formatPhase22Error(error.message));
  },

  async submitStockIssue(isDemoMode: boolean, issueId: string, notes?: string): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_ISSUES.find((i) => i.id === issueId);
      if (!target) throw new Error('سند الصرف غير موجود.');
      target.status = 'pending_approval';
      target.submittedAt = new Date().toISOString();
      target.rejectionReason = null;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('submit_stock_issue', {
      p_issue_id: issueId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase22Error(error.message));
  },

  async approveStockIssue(
    isDemoMode: boolean,
    issueId: string,
    actorId: string,
    actorName: string,
    approvedLines?: ApproveIssueLineInput[] | null,
    notes?: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_ISSUES.find((i) => i.id === issueId);
      if (!target) throw new Error('سند الصرف غير موجود.');
      if (target.createdBy === actorId) {
        throw new Error('لا يسمح لمنشئ سند الصرف باعتماده بنفسه (فصل المهام).');
      }
      const map = new Map((approvedLines ?? []).map((l) => [l.lineId, l.approvedQuantity]));
      for (const line of target.lines) {
        const qty = map.has(line.id) ? map.get(line.id)! : line.requestedQuantity;
        if (qty < 0 || qty > line.requestedQuantity) {
          throw new Error('الكمية المعتمدة يجب أن تكون بين الصفر والكمية المطلوبة.');
        }
        line.approvedQuantity = qty;
      }
      const totalApp = target.lines.reduce((s, l) => s + (l.approvedQuantity ?? 0), 0);
      if (totalApp <= 0) throw new Error('يجب اعتماد كمية موجبة واحدة على الأقل.');
      target.totalApprovedQuantity = totalApp;
      target.status = 'approved';
      target.approvedBy = actorId;
      target.approvedByName = actorName;
      target.approvedAt = new Date().toISOString();
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('approve_stock_issue', {
      p_issue_id: issueId,
      p_notes: notes?.trim() || null,
      p_approved_lines:
        approvedLines && approvedLines.length > 0
          ? approvedLines.map((l) => ({line_id: l.lineId, approved_quantity: l.approvedQuantity}))
          : null,
    });
    if (error) throw new Error(formatPhase22Error(error.message));
  },

  async rejectStockIssue(
    isDemoMode: boolean,
    issueId: string,
    actorId: string,
    reason: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_ISSUES.find((i) => i.id === issueId);
      if (!target) throw new Error('سند الصرف غير موجود.');
      target.status = 'rejected';
      target.rejectedBy = actorId;
      target.rejectedAt = new Date().toISOString();
      target.rejectionReason = reason.trim();
      target.totalApprovedQuantity = null;
      for (const line of target.lines) {
        line.approvedQuantity = null;
        line.issuedQuantity = 0;
      }
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('reject_stock_issue', {
      p_issue_id: issueId,
      p_reason: reason.trim(),
    });
    if (error) throw new Error(formatPhase22Error(error.message));
  },

  async postStockIssue(
    isDemoMode: boolean,
    issueId: string,
    actorId: string,
    actorName: string,
    notes?: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_ISSUES.find((i) => i.id === issueId);
      if (!target) throw new Error('سند الصرف غير موجود.');
      if (target.status === 'posted') throw new Error('تم ترحيل سند الصرف مسبقاً.');
      if (target.status !== 'approved') throw new Error('يجب اعتماد السند قبل الترحيل.');

      // Pre-check balances atomically
      const requiredByItem = new Map<string, number>();
      for (const line of target.lines) {
        const qty = line.approvedQuantity ?? line.requestedQuantity;
        if (qty <= 0) continue;
        requiredByItem.set(line.itemId, (requiredByItem.get(line.itemId) ?? 0) + qty);
      }
      for (const [itemId, reqTotal] of requiredByItem.entries()) {
        const ws = DEMO_WAREHOUSE_STOCK.find(
          (r) => r.warehouseId === target.warehouseId && r.itemId === itemId,
        );
        const avail = ws?.quantityOnHand ?? 0;
        if (avail < reqTotal) {
          throw new Error(`الرصيد المتاح (${avail}) أقل من الكمية المطلوب صرفها (${reqTotal}).`);
        }
      }

      const nowIso = new Date().toISOString();
      let totalIssued = 0;
      for (const line of target.lines) {
        const qty = line.approvedQuantity ?? line.requestedQuantity;
        if (qty <= 0) continue;
        const ws = DEMO_WAREHOUSE_STOCK.find(
          (r) => r.warehouseId === target.warehouseId && r.itemId === line.itemId,
        )!;
        const before = ws.quantityOnHand;
        const after = Number((before - qty).toFixed(4));
        ws.quantityOnHand = after;
        ws.isLowStock = ws.minStockLevel > 0 && after <= ws.minStockLevel;
        ws.lastMovementAt = nowIso;
        ws.updatedAt = nowIso;
        line.issuedQuantity = qty;
        totalIssued += qty;

        DEMO_STOCK_MOVEMENTS.unshift({
          id: `demo-mov-${Date.now()}-${line.lineNo}`,
          movementNumber: `MOV-2026-${String(DEMO_STOCK_MOVEMENTS.length + 1).padStart(6, '0')}`,
          itemId: line.itemId,
          itemCode: line.itemCode,
          itemNameAr: line.itemNameAr,
          warehouseId: target.warehouseId,
          warehouseCode: target.warehouseCode,
          warehouseNameAr: target.warehouseNameAr,
          movementType: 'issue_out',
          documentType: 'stock_issue',
          documentId: target.id,
          sourceLineId: line.id,
          documentNumber: target.issueNumber,
          unitId: line.unitId,
          unitNameAr: line.unitNameAr,
          quantity: qty,
          signedQuantity: -qty,
          unitCost: null,
          totalCost: null,
          balanceBefore: before,
          balanceAfter: after,
          movementDate: target.issueDate,
          createdBy: actorId,
          createdByName: actorName,
          createdAt: nowIso,
        });
      }
      target.totalIssuedQuantity = totalIssued;
      target.status = 'posted';
      target.postedBy = actorId;
      target.postedAt = nowIso;
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('post_stock_issue', {
      p_issue_id: issueId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase22Error(error.message));
  },

  // ==========================================================================
  // Stock Transfers (التحويل بين المستودعات)
  // ==========================================================================
  async fetchStockTransfers(isDemoMode: boolean): Promise<StockTransfer[]> {
    if (isDemoMode) {
      return [...DEMO_STOCK_TRANSFERS];
    }

    const supabase = requireLiveClient();
    const [trfRes, whRes] = await Promise.all([
      supabase
        .from('stock_transfers')
        .select(
          `
          id, transfer_number, transfer_date, from_warehouse_id, to_warehouse_id,
          notes, status, total_quantity, created_by, created_by_name,
          submitted_by, submitted_at, approved_by, approved_by_name, approved_at,
          rejected_by, rejected_at, rejection_reason, posted_by, posted_at,
          created_at, updated_at,
          stock_transfer_lines(
            id, transfer_id, line_no, item_id, unit_id, quantity, variant_label, notes,
            items(code, name_ar),
            measure_units(name_ar, allow_fractional)
          )
        `,
        )
        .order('transfer_date', {ascending: false})
        .order('created_at', {ascending: false}),
      supabase.from('warehouses').select('id, code, name_ar'),
    ]);

    if (trfRes.error) throw new Error(formatPhase22Error(trfRes.error.message));
    if (whRes.error) throw new Error(formatPhase22Error(whRes.error.message));

    const whMap = new Map<string, {code: string; nameAr: string}>(
      ((whRes.data ?? []) as Record<string, unknown>[]).map((w) => [
        String(w.id),
        {code: String(w.code || ''), nameAr: String(w.name_ar || '')},
      ]),
    );

    return (trfRes.data ?? []).map((row: Record<string, unknown>) => {
      const fromWhId = String(row.from_warehouse_id);
      const toWhId = String(row.to_warehouse_id);
      const fromWh = whMap.get(fromWhId);
      const toWh = whMap.get(toWhId);
      const linesRaw = (row.stock_transfer_lines as Record<string, unknown>[] | null | undefined) ?? [];

      return {
        id: String(row.id),
        transferNumber: String(row.transfer_number),
        transferDate: String(row.transfer_date),
        fromWarehouseId: fromWhId,
        fromWarehouseCode: fromWh?.code || '',
        fromWarehouseNameAr: fromWh?.nameAr || '',
        toWarehouseId: toWhId,
        toWarehouseCode: toWh?.code || '',
        toWarehouseNameAr: toWh?.nameAr || '',
        notes: row.notes ? String(row.notes) : null,
        status: row.status as StockTransferStatus,
        totalQuantity: Number(row.total_quantity ?? 0),
        createdBy: String(row.created_by),
        createdByName: String(row.created_by_name || ''),
        submittedBy: row.submitted_by ? String(row.submitted_by) : null,
        submittedAt: row.submitted_at ? String(row.submitted_at) : null,
        approvedBy: row.approved_by ? String(row.approved_by) : null,
        approvedByName: row.approved_by_name ? String(row.approved_by_name) : null,
        approvedAt: row.approved_at ? String(row.approved_at) : null,
        rejectedBy: row.rejected_by ? String(row.rejected_by) : null,
        rejectedAt: row.rejected_at ? String(row.rejected_at) : null,
        rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
        postedBy: row.posted_by ? String(row.posted_by) : null,
        postedAt: row.posted_at ? String(row.posted_at) : null,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
        lines: mapTransferLines(linesRaw),
      };
    });
  },

  async createDraftStockTransfer(
    isDemoMode: boolean,
    input: SaveStockTransferInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      if (input.fromWarehouseId === input.toWarehouseId) {
        throw new Error('لا يمكن التحويل من المستودع إلى المستودع نفسه.');
      }
      const fromWh = DEMO_WAREHOUSES.find((w) => w.id === input.fromWarehouseId);
      const toWh = DEMO_WAREHOUSES.find((w) => w.id === input.toWarehouseId);
      if (!fromWh || !toWh) throw new Error('المستودع المصدر أو الوجهة غير موجود.');
      const newId = `demo-trf-${Date.now()}`;
      const mappedLines: StockTransferLine[] = input.lines.map((l, idx) => {
        const item = DEMO_ITEMS.find((i) => i.id === l.itemId);
        const unit = DEMO_MEASURE_UNITS.find((u) => u.id === l.unitId);
        return {
          id: `demo-trfl-${Date.now()}-${idx}`,
          transferId: newId,
          lineNo: idx + 1,
          itemId: l.itemId,
          itemCode: item?.code || '',
          itemNameAr: item?.nameAr || '',
          unitId: l.unitId,
          unitNameAr: unit?.nameAr || '',
          allowFractional: Boolean(unit?.allowFractional),
          quantity: l.quantity,
          variantLabel: l.variantLabel?.trim() || null,
          notes: l.notes?.trim() || null,
        };
      });
      DEMO_STOCK_TRANSFERS.unshift({
        id: newId,
        transferNumber: `TRF-2026-${String(DEMO_STOCK_TRANSFERS.length + 1).padStart(5, '0')}`,
        transferDate: input.transferDate,
        fromWarehouseId: fromWh.id,
        fromWarehouseCode: fromWh.code,
        fromWarehouseNameAr: fromWh.nameAr,
        toWarehouseId: toWh.id,
        toWarehouseCode: toWh.code,
        toWarehouseNameAr: toWh.nameAr,
        notes: input.notes?.trim() || null,
        status: 'draft',
        totalQuantity: mappedLines.reduce((s, l) => s + l.quantity, 0),
        createdBy: actorId,
        createdByName: actorName,
        submittedBy: null,
        submittedAt: null,
        approvedBy: null,
        approvedByName: null,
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
    const {data, error} = await supabase.rpc('create_draft_stock_transfer', {
      p_transfer_date: input.transferDate,
      p_from_warehouse_id: input.fromWarehouseId,
      p_to_warehouse_id: input.toWarehouseId,
      p_notes: input.notes?.trim() || null,
      p_lines: input.lines.map((l) => ({
        item_id: l.itemId,
        unit_id: l.unitId,
        quantity: l.quantity,
        variant_label: l.variantLabel?.trim() || null,
        notes: l.notes?.trim() || null,
      })),
    });
    if (error) throw new Error(formatPhase22Error(error.message));
    return String(data);
  },

  async updateDraftStockTransfer(
    isDemoMode: boolean,
    transferId: string,
    input: SaveStockTransferInput,
  ): Promise<void> {
    if (isDemoMode) {
      if (input.fromWarehouseId === input.toWarehouseId) {
        throw new Error('لا يمكن التحويل من المستودع إلى المستودع نفسه.');
      }
      const target = DEMO_STOCK_TRANSFERS.find((t) => t.id === transferId);
      if (!target) throw new Error('أمر التحويل غير موجود.');
      if (!['draft', 'rejected'].includes(target.status)) {
        throw new Error('لا يمكن تعديل أمر تحويل بعد إرساله للاعتماد أو ترحيله.');
      }
      const fromWh = DEMO_WAREHOUSES.find((w) => w.id === input.fromWarehouseId);
      const toWh = DEMO_WAREHOUSES.find((w) => w.id === input.toWarehouseId);
      if (!fromWh || !toWh) throw new Error('المستودع المصدر أو الوجهة غير موجود.');
      const mappedLines: StockTransferLine[] = input.lines.map((l, idx) => {
        const item = DEMO_ITEMS.find((i) => i.id === l.itemId);
        const unit = DEMO_MEASURE_UNITS.find((u) => u.id === l.unitId);
        return {
          id: `demo-trfl-${Date.now()}-${idx}`,
          transferId,
          lineNo: idx + 1,
          itemId: l.itemId,
          itemCode: item?.code || '',
          itemNameAr: item?.nameAr || '',
          unitId: l.unitId,
          unitNameAr: unit?.nameAr || '',
          allowFractional: Boolean(unit?.allowFractional),
          quantity: l.quantity,
          variantLabel: l.variantLabel?.trim() || null,
          notes: l.notes?.trim() || null,
        };
      });
      target.transferDate = input.transferDate;
      target.fromWarehouseId = fromWh.id;
      target.fromWarehouseCode = fromWh.code;
      target.fromWarehouseNameAr = fromWh.nameAr;
      target.toWarehouseId = toWh.id;
      target.toWarehouseCode = toWh.code;
      target.toWarehouseNameAr = toWh.nameAr;
      target.notes = input.notes?.trim() || null;
      target.status = 'draft';
      target.rejectionReason = null;
      target.totalQuantity = mappedLines.reduce((s, l) => s + l.quantity, 0);
      target.lines = mappedLines;
      target.updatedAt = new Date().toISOString();
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('update_draft_stock_transfer', {
      p_transfer_id: transferId,
      p_transfer_date: input.transferDate,
      p_from_warehouse_id: input.fromWarehouseId,
      p_to_warehouse_id: input.toWarehouseId,
      p_notes: input.notes?.trim() || null,
      p_lines: input.lines.map((l) => ({
        item_id: l.itemId,
        unit_id: l.unitId,
        quantity: l.quantity,
        variant_label: l.variantLabel?.trim() || null,
        notes: l.notes?.trim() || null,
      })),
    });
    if (error) throw new Error(formatPhase22Error(error.message));
  },

  async submitStockTransfer(isDemoMode: boolean, transferId: string, notes?: string): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_TRANSFERS.find((t) => t.id === transferId);
      if (!target) throw new Error('أمر التحويل غير موجود.');
      target.status = 'pending_approval';
      target.submittedAt = new Date().toISOString();
      target.rejectionReason = null;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('submit_stock_transfer', {
      p_transfer_id: transferId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase22Error(error.message));
  },

  async approveStockTransfer(
    isDemoMode: boolean,
    transferId: string,
    actorId: string,
    actorName: string,
    notes?: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_TRANSFERS.find((t) => t.id === transferId);
      if (!target) throw new Error('أمر التحويل غير موجود.');
      if (target.createdBy === actorId) {
        throw new Error('لا يسمح لمنشئ التحويل باعتماده بنفسه (فصل المهام).');
      }
      target.status = 'approved';
      target.approvedBy = actorId;
      target.approvedByName = actorName;
      target.approvedAt = new Date().toISOString();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('approve_stock_transfer', {
      p_transfer_id: transferId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase22Error(error.message));
  },

  async rejectStockTransfer(
    isDemoMode: boolean,
    transferId: string,
    actorId: string,
    reason: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_TRANSFERS.find((t) => t.id === transferId);
      if (!target) throw new Error('أمر التحويل غير موجود.');
      target.status = 'rejected';
      target.rejectedBy = actorId;
      target.rejectedAt = new Date().toISOString();
      target.rejectionReason = reason.trim();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('reject_stock_transfer', {
      p_transfer_id: transferId,
      p_reason: reason.trim(),
    });
    if (error) throw new Error(formatPhase22Error(error.message));
  },

  async postStockTransfer(
    isDemoMode: boolean,
    transferId: string,
    actorId: string,
    actorName: string,
    notes?: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_TRANSFERS.find((t) => t.id === transferId);
      if (!target) throw new Error('أمر التحويل غير موجود.');
      if (target.status === 'posted') throw new Error('تم ترحيل أمر التحويل مسبقاً.');
      if (target.status !== 'approved') throw new Error('يجب اعتماد التحويل قبل الترحيل.');

      const reqByItem = new Map<string, number>();
      for (const line of target.lines) {
        reqByItem.set(line.itemId, (reqByItem.get(line.itemId) ?? 0) + line.quantity);
      }
      for (const [itemId, totalQty] of reqByItem.entries()) {
        const ws = DEMO_WAREHOUSE_STOCK.find(
          (r) => r.warehouseId === target.fromWarehouseId && r.itemId === itemId,
        );
        const avail = ws?.quantityOnHand ?? 0;
        if (avail < totalQty) {
          throw new Error(`الرصيد المتاح في المستودع المصدر (${avail}) أقل من المطلوب (${totalQty}).`);
        }
      }

      const nowIso = new Date().toISOString();
      const toWh = DEMO_WAREHOUSES.find((w) => w.id === target.toWarehouseId);

      for (const line of target.lines) {
        const srcWs = DEMO_WAREHOUSE_STOCK.find(
          (r) => r.warehouseId === target.fromWarehouseId && r.itemId === line.itemId,
        )!;
        const srcBefore = srcWs.quantityOnHand;
        const srcAfter = Number((srcBefore - line.quantity).toFixed(4));
        srcWs.quantityOnHand = srcAfter;
        srcWs.isLowStock = srcWs.minStockLevel > 0 && srcAfter <= srcWs.minStockLevel;
        srcWs.lastMovementAt = nowIso;
        srcWs.updatedAt = nowIso;

        DEMO_STOCK_MOVEMENTS.unshift({
          id: `demo-mov-out-${Date.now()}-${line.lineNo}`,
          movementNumber: `MOV-2026-${String(DEMO_STOCK_MOVEMENTS.length + 1).padStart(6, '0')}`,
          itemId: line.itemId,
          itemCode: line.itemCode,
          itemNameAr: line.itemNameAr,
          warehouseId: target.fromWarehouseId,
          warehouseCode: target.fromWarehouseCode,
          warehouseNameAr: target.fromWarehouseNameAr,
          movementType: 'transfer_out',
          documentType: 'stock_transfer',
          documentId: target.id,
          sourceLineId: line.id,
          documentNumber: target.transferNumber,
          unitId: line.unitId,
          unitNameAr: line.unitNameAr,
          quantity: line.quantity,
          signedQuantity: -line.quantity,
          unitCost: null,
          totalCost: null,
          balanceBefore: srcBefore,
          balanceAfter: srcAfter,
          movementDate: target.transferDate,
          createdBy: actorId,
          createdByName: actorName,
          createdAt: nowIso,
        });

        let dstWs = DEMO_WAREHOUSE_STOCK.find(
          (r) => r.warehouseId === target.toWarehouseId && r.itemId === line.itemId,
        );
        const dstBefore = dstWs?.quantityOnHand ?? 0;
        let dstAfter = Number((dstBefore + line.quantity).toFixed(4));
        if (dstWs) {
          dstWs.quantityOnHand = dstAfter;
          dstWs.isLowStock = dstWs.minStockLevel > 0 && dstAfter <= dstWs.minStockLevel;
          dstWs.lastMovementAt = nowIso;
          dstWs.updatedAt = nowIso;
        } else {
          const item = DEMO_ITEMS.find((i) => i.id === line.itemId);
          const minLvl = item?.minStockLevel ?? 0;
          dstAfter = line.quantity;
          dstWs = {
            id: `demo-ws-${Date.now()}-${line.lineNo}`,
            warehouseId: target.toWarehouseId,
            warehouseCode: target.toWarehouseCode,
            warehouseNameAr: target.toWarehouseNameAr,
            warehouseType: toWh?.warehouseType || 'general',
            itemId: line.itemId,
            itemCode: line.itemCode,
            itemNameAr: line.itemNameAr,
            categoryNameAr: item?.categoryNameAr || '',
            unitNameAr: line.unitNameAr,
            quantityOnHand: dstAfter,
            minStockLevel: minLvl,
            isLowStock: minLvl > 0 && dstAfter <= minLvl,
            lastMovementAt: nowIso,
            updatedAt: nowIso,
          };
          DEMO_WAREHOUSE_STOCK.push(dstWs);
        }

        DEMO_STOCK_MOVEMENTS.unshift({
          id: `demo-mov-in-${Date.now()}-${line.lineNo}`,
          movementNumber: `MOV-2026-${String(DEMO_STOCK_MOVEMENTS.length + 1).padStart(6, '0')}`,
          itemId: line.itemId,
          itemCode: line.itemCode,
          itemNameAr: line.itemNameAr,
          warehouseId: target.toWarehouseId,
          warehouseCode: target.toWarehouseCode,
          warehouseNameAr: target.toWarehouseNameAr,
          movementType: 'transfer_in',
          documentType: 'stock_transfer',
          documentId: target.id,
          sourceLineId: line.id,
          documentNumber: target.transferNumber,
          unitId: line.unitId,
          unitNameAr: line.unitNameAr,
          quantity: line.quantity,
          signedQuantity: line.quantity,
          unitCost: null,
          totalCost: null,
          balanceBefore: dstBefore,
          balanceAfter: dstAfter,
          movementDate: target.transferDate,
          createdBy: actorId,
          createdByName: actorName,
          createdAt: nowIso,
        });
      }

      target.status = 'posted';
      target.postedBy = actorId;
      target.postedAt = nowIso;
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('post_stock_transfer', {
      p_transfer_id: transferId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase22Error(error.message));
  },

  // ==========================================================================
  // Stock Counts & Adjustments (محاضر الجرد وتسوية الفروقات)
  // ==========================================================================
  async fetchStockCounts(isDemoMode: boolean): Promise<StockCount[]> {
    if (isDemoMode) {
      return [...DEMO_STOCK_COUNTS];
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('stock_counts')
      .select(
        `
        id, count_number, warehouse_id, count_start_date, count_end_date,
        started_at, completed_at, counted_by, counted_by_name, status, notes,
        total_items_count, discrepancy_items_count, created_by, created_by_name,
        submitted_by, submitted_at, approved_by, approved_by_name, approved_at,
        rejected_by, rejected_at, rejection_reason, posted_by, posted_at,
        created_at, updated_at,
        warehouses(code, name_ar),
        stock_count_lines(
          id, count_id, line_no, item_id, unit_id, system_quantity, counted_quantity,
          variance_quantity, variance_reason, notes, snapshot_taken_at,
          snapshot_movement_at, snapshot_movement_count,
          items(code, name_ar),
          measure_units(name_ar, allow_fractional)
        )
      `,
      )
      .order('count_start_date', {ascending: false})
      .order('created_at', {ascending: false});

    if (error) throw new Error(formatPhase22Error(error.message));

    return (data ?? []).map((row: Record<string, unknown>) => {
      const wh = row.warehouses as {code?: string; name_ar?: string} | null | undefined;
      const linesRaw = (row.stock_count_lines as Record<string, unknown>[] | null | undefined) ?? [];

      return {
        id: String(row.id),
        countNumber: String(row.count_number),
        warehouseId: String(row.warehouse_id),
        warehouseCode: String(wh?.code || ''),
        warehouseNameAr: String(wh?.name_ar || ''),
        countStartDate: String(row.count_start_date),
        countEndDate: row.count_end_date ? String(row.count_end_date) : null,
        startedAt: String(row.started_at),
        completedAt: row.completed_at ? String(row.completed_at) : null,
        countedBy: String(row.counted_by),
        countedByName: String(row.counted_by_name || ''),
        status: row.status as StockCountStatus,
        notes: row.notes ? String(row.notes) : null,
        totalItemsCount: Number(row.total_items_count ?? 0),
        discrepancyItemsCount: Number(row.discrepancy_items_count ?? 0),
        createdBy: String(row.created_by),
        createdByName: String(row.created_by_name || ''),
        submittedBy: row.submitted_by ? String(row.submitted_by) : null,
        submittedAt: row.submitted_at ? String(row.submitted_at) : null,
        approvedBy: row.approved_by ? String(row.approved_by) : null,
        approvedByName: row.approved_by_name ? String(row.approved_by_name) : null,
        approvedAt: row.approved_at ? String(row.approved_at) : null,
        rejectedBy: row.rejected_by ? String(row.rejected_by) : null,
        rejectedAt: row.rejected_at ? String(row.rejected_at) : null,
        rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
        postedBy: row.posted_by ? String(row.posted_by) : null,
        postedAt: row.posted_at ? String(row.posted_at) : null,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
        lines: mapCountLines(linesRaw),
      };
    });
  },

  async openStockCount(
    isDemoMode: boolean,
    input: OpenStockCountInput,
    actorId: string,
    actorName: string,
  ): Promise<string> {
    if (isDemoMode) {
      const wh = DEMO_WAREHOUSES.find((w) => w.id === input.warehouseId);
      if (!wh || !wh.isActive) throw new Error('المستودع المحدد غير موجود أو موقوف.');
      const newId = `demo-cnt-${Date.now()}`;
      const nowIso = new Date().toISOString();
      const targetItems =
        input.itemIds && input.itemIds.length > 0
          ? DEMO_ITEMS.filter((i) => i.isActive && input.itemIds!.includes(i.id))
          : DEMO_ITEMS.filter((i) =>
              i.isActive &&
              DEMO_WAREHOUSE_STOCK.some(
                (ws) => ws.warehouseId === input.warehouseId && ws.itemId === i.id,
              ),
            );
      if (targetItems.length === 0) {
        throw new Error('لا توجد أصناف متاحة لفتح محضر جرد في هذا المستودع.');
      }
      const lines: StockCountLine[] = targetItems.map((it, idx) => {
        const ws = DEMO_WAREHOUSE_STOCK.find(
          (r) => r.warehouseId === input.warehouseId && r.itemId === it.id,
        );
        const movCount = DEMO_STOCK_MOVEMENTS.filter(
          (m) => m.warehouseId === input.warehouseId && m.itemId === it.id,
        ).length;
        return {
          id: `demo-cntl-${Date.now()}-${idx}`,
          countId: newId,
          lineNo: idx + 1,
          itemId: it.id,
          itemCode: it.code,
          itemNameAr: it.nameAr,
          unitId: it.baseUnitId,
          unitNameAr: it.baseUnitNameAr,
          allowFractional: it.allowFractional,
          systemQuantity: ws?.quantityOnHand ?? 0,
          countedQuantity: null,
          varianceQuantity: null,
          varianceReason: null,
          notes: null,
          snapshotTakenAt: nowIso,
          snapshotMovementAt: ws?.lastMovementAt ?? null,
          snapshotMovementCount: movCount,
        };
      });
      DEMO_STOCK_COUNTS.unshift({
        id: newId,
        countNumber: `CNT-2026-${String(DEMO_STOCK_COUNTS.length + 1).padStart(5, '0')}`,
        warehouseId: wh.id,
        warehouseCode: wh.code,
        warehouseNameAr: wh.nameAr,
        countStartDate: input.countStartDate,
        countEndDate: null,
        startedAt: nowIso,
        completedAt: null,
        countedBy: actorId,
        countedByName: actorName,
        status: 'in_progress',
        notes: input.notes?.trim() || null,
        totalItemsCount: lines.length,
        discrepancyItemsCount: 0,
        createdBy: actorId,
        createdByName: actorName,
        submittedBy: null,
        submittedAt: null,
        approvedBy: null,
        approvedByName: null,
        approvedAt: null,
        rejectedBy: null,
        rejectedAt: null,
        rejectionReason: null,
        postedBy: null,
        postedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
        lines,
      });
      return newId;
    }

    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('open_stock_count', {
      p_warehouse_id: input.warehouseId,
      p_count_start_date: input.countStartDate,
      p_notes: input.notes?.trim() || null,
      p_item_ids: input.itemIds && input.itemIds.length > 0 ? input.itemIds : null,
    });
    if (error) throw new Error(formatPhase22Error(error.message));
    return String(data);
  },

  async saveStockCountResults(
    isDemoMode: boolean,
    countId: string,
    lines: SaveStockCountLineInput[],
    notes?: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_COUNTS.find((c) => c.id === countId);
      if (!target) throw new Error('محضر الجرد غير موجود.');
      if (!['in_progress', 'rejected'].includes(target.status)) {
        throw new Error('لا يمكن تعديل نتائج الجرد بعد إرساله للاعتماد.');
      }
      for (const l of lines) {
        const line = target.lines.find((x) => x.id === l.lineId || x.itemId === l.itemId);
        if (!line) throw new Error('سطر الجرد غير موجود.');
        line.countedQuantity = l.countedQuantity;
        line.varianceQuantity = Number((l.countedQuantity - line.systemQuantity).toFixed(4));
        line.varianceReason = l.varianceReason?.trim() || null;
        line.notes = l.notes?.trim() || null;
      }
      target.discrepancyItemsCount = target.lines.filter(
        (x) => x.varianceQuantity !== null && x.varianceQuantity !== 0,
      ).length;
      if (target.status === 'rejected') {
        target.status = 'in_progress';
        target.rejectionReason = null;
      }
      if (notes !== undefined) {
        target.notes = notes.trim() || null;
      }
      target.updatedAt = new Date().toISOString();
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('save_stock_count_results', {
      p_count_id: countId,
      p_lines: lines.map((l) => ({
        line_id: l.lineId,
        item_id: l.itemId,
        counted_quantity: l.countedQuantity,
        variance_reason: l.varianceReason?.trim() || null,
        notes: l.notes?.trim() || null,
      })),
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase22Error(error.message));
  },

  async refreshStockCountSnapshot(isDemoMode: boolean, countId: string): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_COUNTS.find((c) => c.id === countId);
      if (!target) throw new Error('محضر الجرد غير موجود.');
      const nowIso = new Date().toISOString();
      for (const line of target.lines) {
        const ws = DEMO_WAREHOUSE_STOCK.find(
          (r) => r.warehouseId === target.warehouseId && r.itemId === line.itemId,
        );
        line.systemQuantity = ws?.quantityOnHand ?? 0;
        line.snapshotTakenAt = nowIso;
        line.snapshotMovementAt = ws?.lastMovementAt ?? null;
        line.snapshotMovementCount = DEMO_STOCK_MOVEMENTS.filter(
          (m) => m.warehouseId === target.warehouseId && m.itemId === line.itemId,
        ).length;
        if (line.countedQuantity !== null) {
          line.varianceQuantity = Number((line.countedQuantity - line.systemQuantity).toFixed(4));
        }
      }
      target.discrepancyItemsCount = target.lines.filter(
        (x) => x.varianceQuantity !== null && x.varianceQuantity !== 0,
      ).length;
      if (target.status === 'rejected') {
        target.status = 'in_progress';
        target.rejectionReason = null;
      }
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('refresh_stock_count_snapshot', {
      p_count_id: countId,
    });
    if (error) throw new Error(formatPhase22Error(error.message));
  },

  async submitStockCount(
    isDemoMode: boolean,
    countId: string,
    countEndDate?: string,
    notes?: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_COUNTS.find((c) => c.id === countId);
      if (!target) throw new Error('محضر الجرد غير موجود.');
      const uncounted = target.lines.filter((l) => l.countedQuantity === null).length;
      if (uncounted > 0) throw new Error(`يوجد (${uncounted}) أصناف لم يُدخل لها الرصيد الفعلي بعد.`);
      const unexplained = target.lines.filter(
        (l) => l.varianceQuantity !== 0 && !l.varianceReason?.trim(),
      ).length;
      if (unexplained > 0) {
        throw new Error(`يجب توضيح سبب الفرق لجميع الأصناف التي بها عجز أو زيادة (${unexplained}).`);
      }
      target.status = 'pending_approval';
      target.countEndDate = countEndDate || new Date().toISOString().slice(0, 10);
      target.completedAt = new Date().toISOString();
      target.submittedAt = new Date().toISOString();
      target.rejectionReason = null;
      if (notes) target.notes = notes.trim();
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('submit_stock_count', {
      p_count_id: countId,
      p_count_end_date: countEndDate || null,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase22Error(error.message));
  },

  async approveStockCount(
    isDemoMode: boolean,
    countId: string,
    actorId: string,
    actorName: string,
    notes?: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_COUNTS.find((c) => c.id === countId);
      if (!target) throw new Error('محضر الجرد غير موجود.');
      if (target.createdBy === actorId || target.countedBy === actorId) {
        throw new Error('لا يسمح للمسؤول عن الجرد أو منشئ المحضر باعتماد التسوية بنفسه (فصل المهام).');
      }
      target.status = 'approved';
      target.approvedBy = actorId;
      target.approvedByName = actorName;
      target.approvedAt = new Date().toISOString();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('approve_stock_count', {
      p_count_id: countId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase22Error(error.message));
  },

  async rejectStockCount(
    isDemoMode: boolean,
    countId: string,
    actorId: string,
    reason: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_COUNTS.find((c) => c.id === countId);
      if (!target) throw new Error('محضر الجرد غير موجود.');
      target.status = 'rejected';
      target.rejectedBy = actorId;
      target.rejectedAt = new Date().toISOString();
      target.rejectionReason = reason.trim();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('reject_stock_count', {
      p_count_id: countId,
      p_reason: reason.trim(),
    });
    if (error) throw new Error(formatPhase22Error(error.message));
  },

  async postStockCount(
    isDemoMode: boolean,
    countId: string,
    actorId: string,
    actorName: string,
    notes?: string,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_STOCK_COUNTS.find((c) => c.id === countId);
      if (!target) throw new Error('محضر الجرد غير موجود.');
      if (target.status === 'posted') throw new Error('تم ترحيل تسوية هذا المحضر مسبقاً.');
      if (target.status !== 'approved') throw new Error('يجب اعتماد المحضر قبل ترحيل التسوية.');

      for (const line of target.lines) {
        const ws = DEMO_WAREHOUSE_STOCK.find(
          (r) => r.warehouseId === target.warehouseId && r.itemId === line.itemId,
        );
        const currQty = ws?.quantityOnHand ?? 0;
        const currMovCnt = DEMO_STOCK_MOVEMENTS.filter(
          (m) => m.warehouseId === target.warehouseId && m.itemId === line.itemId,
        ).length;
        if (
          currQty !== line.systemQuantity ||
          currMovCnt !== line.snapshotMovementCount ||
          (ws?.lastMovementAt ?? null) !== line.snapshotMovementAt
        ) {
          throw new Error(
            `نتيجة الجرد للصنف (${line.itemNameAr}) أصبحت قديمة لتغيّر الرصيد أو حدوث حركات بعد بدء الجرد.`,
          );
        }
      }

      const nowIso = new Date().toISOString();
      const wh = DEMO_WAREHOUSES.find((w) => w.id === target.warehouseId);
      for (const line of target.lines) {
        if (!line.varianceQuantity) continue;
        const absDiff = Math.abs(line.varianceQuantity);
        const movType = line.varianceQuantity > 0 ? 'adjustment_in' : 'adjustment_out';
        let ws = DEMO_WAREHOUSE_STOCK.find(
          (r) => r.warehouseId === target.warehouseId && r.itemId === line.itemId,
        );
        const after = Number((line.systemQuantity + line.varianceQuantity).toFixed(4));
        if (ws) {
          ws.quantityOnHand = after;
          ws.isLowStock = ws.minStockLevel > 0 && after <= ws.minStockLevel;
          ws.lastMovementAt = nowIso;
          ws.updatedAt = nowIso;
        } else {
          const item = DEMO_ITEMS.find((i) => i.id === line.itemId);
          const minLvl = item?.minStockLevel ?? 0;
          ws = {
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
            quantityOnHand: after,
            minStockLevel: minLvl,
            isLowStock: minLvl > 0 && after <= minLvl,
            lastMovementAt: nowIso,
            updatedAt: nowIso,
          };
          DEMO_WAREHOUSE_STOCK.push(ws);
        }

        DEMO_STOCK_MOVEMENTS.unshift({
          id: `demo-mov-adj-${Date.now()}-${line.lineNo}`,
          movementNumber: `MOV-2026-${String(DEMO_STOCK_MOVEMENTS.length + 1).padStart(6, '0')}`,
          itemId: line.itemId,
          itemCode: line.itemCode,
          itemNameAr: line.itemNameAr,
          warehouseId: target.warehouseId,
          warehouseCode: target.warehouseCode,
          warehouseNameAr: target.warehouseNameAr,
          movementType: movType,
          documentType: 'stock_count',
          documentId: target.id,
          sourceLineId: line.id,
          documentNumber: target.countNumber,
          unitId: line.unitId,
          unitNameAr: line.unitNameAr,
          quantity: absDiff,
          signedQuantity: line.varianceQuantity,
          unitCost: null,
          totalCost: null,
          balanceBefore: line.systemQuantity,
          balanceAfter: after,
          movementDate: target.countEndDate || nowIso.slice(0, 10),
          createdBy: actorId,
          createdByName: actorName,
          createdAt: nowIso,
        });
      }

      target.status = 'posted';
      target.postedBy = actorId;
      target.postedAt = nowIso;
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('post_stock_count', {
      p_count_id: countId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(formatPhase22Error(error.message));
  },
};
