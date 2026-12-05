export type RoleCode = 'admin' | 'accountant' | 'warehouse_manager';

export type DepartmentCode =
  | 'general_admin'
  | 'accounting'
  | 'warehouses'
  | 'missions'
  | 'catering'
  | 'housing'
  | 'vegetables'
  | 'fuel';

export type PageKey =
  | 'dashboard'
  | 'accounting_dashboard'
  | 'chart_of_accounts'
  | 'journal_entries'
  | 'fiscal_periods'
  | 'cost_centers'
  | 'trial_balance'
  | 'general_ledger'
  | 'account_statement'
  | 'inventory_balances'
  | 'inventory_catalog'
  | 'stock_receipts'
  | 'stock_issues'
  | 'stock_transfers'
  | 'stock_counts'
  | 'stock_movements'
  | 'missions_dashboard'
  | 'missions_courses'
  | 'missions_trainees'
  | 'missions_catalog'
  | 'missions_deliveries'
  | 'missions_exchanges'
  | 'missions_returns'
  | 'missions_damage_loss'
  | 'missions_reports'
  | 'catering_dashboard'
  | 'catering_catalog_plans'
  | 'catering_requests'
  | 'catering_consumption'
  | 'catering_reports'
  | 'vegetables_dashboard'
  | 'vegetables_intakes'
  | 'vegetables_distributions'
  | 'vegetables_spoilage'
  | 'vegetables_reports'
  | 'fuel_dashboard'
  | 'fuel_tanks_consumers'
  | 'fuel_tanker_receipts'
  | 'fuel_dispensing'
  | 'fuel_dip_logs'
  | 'fuel_reports'
  | 'admin_dashboard'
  | 'admin_org_structure'
  | 'admin_directives'
  | 'admin_correspondence'
  | 'admin_tasks'
  | 'admin_reports'
  | 'general_admin'
  | 'accounting'
  | 'warehouses'
  | 'missions'
  | 'catering'
  | 'housing'
  | 'vegetables'
  | 'fuel'
  | 'notifications'
  | 'messages'
  | 'reports'
  | 'users'
  | 'audit_logs'
  | 'settings';

export type ThemeMode = 'light' | 'dark';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  jobTitle: string | null;
  roleCode: RoleCode;
  roleNameAr: string;
  departmentCode: DepartmentCode | null;
  departmentNameAr: string | null;
  avatarUrl: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface DepartmentDefinition {
  code: DepartmentCode;
  nameAr: string;
  descriptionAr: string;
  pageKey: PageKey;
  phase1Scope: string;
  phase2PlannedFeatures: string[];
  linkedAccountingFlow: string;
}

export interface RoleDefinition {
  code: RoleCode;
  nameAr: string;
  descriptionAr: string;
  permissions: string[];
}

export interface AuditLogEntry {
  id: string;
  actorId: string | null;
  actorName: string;
  actorRole: RoleCode | 'system';
  action: string;
  entityType: string;
  entityId: string | null;
  departmentCode: DepartmentCode | null;
  details: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  recipientId: string;
  title: string;
  body: string;
  category: 'system' | 'approval' | 'inventory' | 'finance' | 'security';
  severity: 'info' | 'warning' | 'error' | 'success';
  departmentCode: DepartmentCode | null;
  linkPath: PageKey | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface MessageItem {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: RoleCode;
  recipientId: string;
  recipientName: string;
  subject: string;
  body: string;
  departmentCode: DepartmentCode | null;
  attachmentPath: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface ApprovalRequestItem {
  id: string;
  requestNumber: string;
  departmentCode: DepartmentCode;
  requestType: string;
  title: string;
  amount: number | null;
  status: 'pending' | 'approved' | 'rejected';
  requestedByName: string;
  createdAt: string;
}

export interface MonthlyFinancePoint {
  monthLabel: string;
  expenses: number;
  revenues: number;
}

export interface DashboardSnapshot {
  dataSource: 'supabase_live' | 'demo_illustrative';
  sourceNote: string;
  totalExpenses: number | null;
  totalRevenues: number | null;
  treasuryBalance: number | null;
  pendingRequestsCount: number;
  totalItemsCount: number | null;
  lowStockAlertsCount: number | null;
  fuelStatusLabel: string;
  fuelLevelPercent: number | null;
  monthlySeries: MonthlyFinancePoint[];
  recentApprovals: ApprovalRequestItem[];
  recentNotifications: NotificationItem[];
  recentAudits: AuditLogEntry[];
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'warning' | 'error' | 'info';
  title: string;
  description?: string;
}

// ============================================================================
// Phase 2.1 Core Accounting Interfaces
// ============================================================================

export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
export type NormalBalance = 'debit' | 'credit';
export type FiscalPeriodStatus = 'open' | 'closed';
export type JournalEntryStatus = 'draft' | 'pending_approval' | 'approved' | 'posted' | 'rejected';

export interface AccountingSettings {
  id: string;
  baseCurrencyCode: string;
  baseCurrencyNameAr: string;
  baseCurrencySymbol: string;
  decimalPlaces: number;
  allowMultiCurrency: boolean;
  updatedAt: string;
}

export interface FiscalPeriod {
  id: string;
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  status: FiscalPeriodStatus;
  closedBy: string | null;
  closedAt: string | null;
  notes: string | null;
  createdAt: string;
}

export interface CostCenter {
  id: string;
  code: string;
  nameAr: string;
  descriptionAr: string | null;
  departmentCode: DepartmentCode | null;
  parentId: string | null;
  isActive: boolean;
  allowPosting: boolean;
  createdAt: string;
}

export interface ChartAccount {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string | null;
  accountType: AccountType;
  normalBalance: NormalBalance;
  parentId: string | null;
  level: number;
  isGroup: boolean;
  allowDirectPosting: boolean;
  isActive: boolean;
  departmentCode: DepartmentCode | null;
  notes: string | null;
  createdAt: string;
  // Derived strictly from posted journal entries
  postedDebitUnits: number;
  postedCreditUnits: number;
  postedBalanceUnits: number;
  usedInPostedEntries: boolean;
}

export interface JournalEntryLine {
  id: string;
  journalEntryId: string;
  lineNo: number;
  accountId: string;
  accountCode: string;
  accountNameAr: string;
  accountType: AccountType;
  costCenterId: string | null;
  costCenterCode: string | null;
  costCenterNameAr: string | null;
  description: string | null;
  debitUnits: number;
  creditUnits: number;
  currencyCode: string;
  exchangeRate: number;
}

export interface JournalHistoryItem {
  id: string;
  journalEntryId: string;
  fromStatus: string | null;
  toStatus: string;
  action: string;
  actorId: string | null;
  actorName: string;
  notes: string | null;
  createdAt: string;
}

export interface JournalEntry {
  id: string;
  entryNumber: string;
  entryDate: string;
  description: string;
  referenceNo: string | null;
  fiscalPeriodId: string;
  fiscalPeriodName: string;
  currencyCode: string;
  exchangeRate: number;
  totalDebitUnits: number;
  totalCreditUnits: number;
  status: JournalEntryStatus;
  reversalOfEntryId: string | null;
  isReversed: boolean;
  createdBy: string;
  createdByName: string;
  submittedAt: string | null;
  approvedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  postedAt: string | null;
  createdAt: string;
  lines: JournalEntryLine[];
  history?: JournalHistoryItem[];
}

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  nameAr: string;
  accountType: AccountType;
  normalBalance: NormalBalance;
  totalDebitUnits: number;
  totalCreditUnits: number;
  netDebitUnits: number;
  netCreditUnits: number;
}

export interface GeneralLedgerRow {
  lineId: string;
  journalEntryId: string;
  entryNumber: string;
  entryDate: string;
  referenceNo: string | null;
  entryDescription: string;
  lineDescription: string | null;
  accountId: string;
  accountCode: string;
  accountNameAr: string;
  costCenterNameAr: string | null;
  debitUnits: number;
  creditUnits: number;
}

export interface AccountStatementMovement extends GeneralLedgerRow {
  runningBalanceUnits: number;
}

export interface AccountStatementReport {
  account: ChartAccount;
  openingBalanceUnits: number;
  totalDebitUnits: number;
  totalCreditUnits: number;
  closingBalanceUnits: number;
  movements: AccountStatementMovement[];
}

// ============================================================================
// Phase 2.1 Inventory & Receiving Interfaces (Camp Supply & Warehouses)
// ============================================================================

export type WarehouseType =
  | 'general'
  | 'catering'
  | 'missions'
  | 'vegetables'
  | 'fuel'
  | 'maintenance';

export type StockReceiptStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'posted'
  | 'rejected';

export type StockMovementType =
  | 'receipt_in'
  | 'issue_out'
  | 'transfer_in'
  | 'transfer_out'
  | 'adjustment_in'
  | 'adjustment_out'
  | 'return_in';

export interface Warehouse {
  id: string;
  code: string;
  nameAr: string;
  warehouseType: WarehouseType;
  parentId: string | null;
  parentNameAr: string | null;
  isMain: boolean;
  managerId: string | null;
  managerName: string | null;
  locationNotes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ItemCategory {
  id: string;
  code: string;
  nameAr: string;
  parentId: string | null;
  parentNameAr: string | null;
  departmentCode: DepartmentCode | null;
  descriptionAr: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MeasureUnit {
  id: string;
  code: string;
  nameAr: string;
  symbol: string | null;
  allowFractional: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface InventoryItem {
  id: string;
  code: string;
  nameAr: string;
  description: string | null;
  categoryId: string;
  categoryNameAr: string;
  baseUnitId: string;
  baseUnitCode: string;
  baseUnitNameAr: string;
  allowFractional: boolean;
  minStockLevel: number;
  hasSize: boolean;
  hasVariant: boolean;
  attributesSchema: Record<string, unknown>;
  isActive: boolean;
  usedInMovements: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WarehouseStockRow {
  id: string;
  warehouseId: string;
  warehouseCode: string;
  warehouseNameAr: string;
  warehouseType: WarehouseType;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  categoryNameAr: string;
  unitNameAr: string;
  quantityOnHand: number;
  minStockLevel: number;
  isLowStock: boolean;
  lastMovementAt: string | null;
  updatedAt: string;
}

export interface LowStockAlert {
  warehouseId: string;
  warehouseCode: string;
  warehouseNameAr: string;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitNameAr: string;
  quantityOnHand: number;
  minStockLevel: number;
  shortageQuantity: number;
}

export interface StockReceiptLine {
  id: string;
  receiptId: string;
  lineNo: number;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  allowFractional: boolean;
  hasSize: boolean;
  hasVariant: boolean;
  quantity: number;
  unitCost: number | null;
  lineTotal: number | null;
  variantLabel: string | null;
  notes: string | null;
}

export interface StockReceipt {
  id: string;
  receiptNumber: string;
  receiptDate: string;
  warehouseId: string;
  warehouseCode: string;
  warehouseNameAr: string;
  sourceName: string;
  sourceReference: string | null;
  notes: string | null;
  status: StockReceiptStatus;
  totalQuantity: number;
  totalCost: number | null;
  createdBy: string;
  createdByName: string;
  submittedBy: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  postedBy: string | null;
  postedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lines: StockReceiptLine[];
}

export interface StockMovement {
  id: string;
  movementNumber: string;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  warehouseId: string;
  warehouseCode: string;
  warehouseNameAr: string;
  movementType: StockMovementType;
  documentType: string;
  documentId: string;
  sourceLineId: string;
  documentNumber: string;
  unitId: string;
  unitNameAr: string;
  quantity: number;
  signedQuantity: number;
  unitCost: number | null;
  totalCost: number | null;
  balanceBefore: number | null;
  balanceAfter: number;
  movementDate: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

// ============================================================================
// Phase 2.2 Stock Issues, Transfers & Physical Counts Interfaces
// ============================================================================

export type StockIssueStatus = StockReceiptStatus;
export type StockTransferStatus = StockReceiptStatus;
export type StockCountStatus =
  | 'in_progress'
  | 'pending_approval'
  | 'approved'
  | 'posted'
  | 'rejected';

export interface StockIssueLine {
  id: string;
  issueId: string;
  lineNo: number;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  allowFractional: boolean;
  requestedQuantity: number;
  approvedQuantity: number | null;
  issuedQuantity: number;
  variantLabel: string | null;
  notes: string | null;
}

export interface StockIssue {
  id: string;
  issueNumber: string;
  issueDate: string;
  warehouseId: string;
  warehouseCode: string;
  warehouseNameAr: string;
  departmentCode: DepartmentCode | null;
  departmentNameAr: string | null;
  beneficiaryName: string;
  recipientName: string;
  issueReason: string;
  referenceRequestId: string | null;
  referenceRequestNo: string | null;
  notes: string | null;
  status: StockIssueStatus;
  totalRequestedQuantity: number;
  totalApprovedQuantity: number | null;
  totalIssuedQuantity: number;
  createdBy: string;
  createdByName: string;
  submittedBy: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  postedBy: string | null;
  postedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lines: StockIssueLine[];
}

export interface StockTransferLine {
  id: string;
  transferId: string;
  lineNo: number;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  allowFractional: boolean;
  quantity: number;
  variantLabel: string | null;
  notes: string | null;
}

export interface StockTransfer {
  id: string;
  transferNumber: string;
  transferDate: string;
  fromWarehouseId: string;
  fromWarehouseCode: string;
  fromWarehouseNameAr: string;
  toWarehouseId: string;
  toWarehouseCode: string;
  toWarehouseNameAr: string;
  notes: string | null;
  status: StockTransferStatus;
  totalQuantity: number;
  createdBy: string;
  createdByName: string;
  submittedBy: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  postedBy: string | null;
  postedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lines: StockTransferLine[];
}

export interface StockCountLine {
  id: string;
  countId: string;
  lineNo: number;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  allowFractional: boolean;
  systemQuantity: number;
  countedQuantity: number | null;
  varianceQuantity: number | null;
  varianceReason: string | null;
  notes: string | null;
  snapshotTakenAt: string;
  snapshotMovementAt: string | null;
  snapshotMovementCount: number;
}

export interface StockCount {
  id: string;
  countNumber: string;
  warehouseId: string;
  warehouseCode: string;
  warehouseNameAr: string;
  countStartDate: string;
  countEndDate: string | null;
  startedAt: string;
  completedAt: string | null;
  countedBy: string;
  countedByName: string;
  status: StockCountStatus;
  notes: string | null;
  totalItemsCount: number;
  discrepancyItemsCount: number;
  createdBy: string;
  createdByName: string;
  submittedBy: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  postedBy: string | null;
  postedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lines: StockCountLine[];
}

// ============================================================================
// Phase 2.3 Military & Personal Kit Custody Interfaces
// ============================================================================

export type TrainingCourseStatus = 'planned' | 'active' | 'completed' | 'cancelled';
export type TrainingBatchStatus = 'planned' | 'open' | 'in_training' | 'closed' | 'cancelled';
export type KitCustodyKind = 'returnable' | 'consumable';
export type KitConditionGrade = 'new' | 'used_good' | 'used_fair';
export type MissionDocStatus = StockReceiptStatus;
export type ExchangeReturnCondition = 'reusable' | 'damaged';
export type ReturnTriggerType = 'graduation' | 'withdrawal' | 'transfer' | 'administrative';
export type ReturnOutcomeType = 'fully_returned' | 'partial_return' | 'not_returned' | 'consumable_exempt';
export type ReturnPieceCondition = 'reusable' | 'damaged' | 'unusable';
export type DamageLossType = 'damage' | 'loss';
export type DamageLossScope = 'trainee_custody' | 'warehouse_stock';
export type CustodyClearanceStatus =
  | 'open'
  | 'partial_return'
  | 'fully_returned'
  | 'not_returned'
  | 'consumable_exempt'
  | 'closed';

export interface TrainingCourse {
  id: string;
  code: string;
  nameAr: string;
  description: string | null;
  startDate: string;
  endDate: string | null;
  status: TrainingCourseStatus;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface TrainingBatch {
  id: string;
  courseId: string;
  courseCode: string;
  courseNameAr: string;
  code: string;
  nameAr: string;
  startDate: string;
  endDate: string | null;
  targetTraineesCount: number;
  enrolledTraineesCount: number;
  status: TrainingBatchStatus;
  closedAt: string | null;
  notes: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface TraineeStatusOption {
  code: string;
  nameAr: string;
  descriptionAr: string | null;
  isTerminal: boolean;
  requiresClearance: boolean;
  sortOrder: number;
  isActive: boolean;
}

export interface Trainee {
  id: string;
  traineeNumber: string;
  fullName: string;
  courseId: string;
  courseCode: string;
  courseNameAr: string;
  batchId: string;
  batchCode: string;
  batchNameAr: string;
  enrollmentDate: string;
  statusCode: string;
  statusNameAr: string;
  adminNotes: string | null;
  custodyClosed: boolean;
  custodyClosedAt: string | null;
  custodyClosureNotes: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface MissionKitType {
  id: string;
  code: string;
  nameAr: string;
  descriptionAr: string | null;
  sortOrder: number;
  isActive: boolean;
}

export interface MissionKitItemConfig {
  id: string;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  baseUnitId: string;
  baseUnitNameAr: string;
  kitTypeId: string;
  kitTypeNameAr: string;
  custodyKind: KitCustodyKind;
  isExchangeable: boolean;
  requiresSize: boolean;
  requiresVariant: boolean;
  defaultCondition: KitConditionGrade;
  notes: string | null;
  isActive: boolean;
}

export interface BatchKitPlanLine {
  id: string;
  planId: string;
  lineNo: number;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  custodyKind: KitCustodyKind;
  quantityPerTrainee: number;
  requiredVariantLabel: string | null;
  sizeDistribution: Record<string, number>;
  notes: string | null;
}

export interface BatchKitPlan {
  id: string;
  planNumber: string;
  batchId: string;
  batchCode: string;
  batchNameAr: string;
  courseNameAr: string;
  warehouseId: string | null;
  warehouseNameAr: string | null;
  notes: string | null;
  isActive: boolean;
  createdByName: string;
  createdAt: string;
  lines: BatchKitPlanLine[];
}

export interface BatchKitPlanAvailabilityRow {
  lineId: string;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitNameAr: string;
  custodyKind: KitCustodyKind;
  quantityPerTrainee: number;
  batchTraineesCount: number;
  totalRequiredQuantity: number;
  availableWarehouseStock: number;
  shortageQuantity: number;
}

export interface UnallocatedMissionIssueLine {
  stockIssueId: string;
  issueNumber: string;
  issueDate: string;
  warehouseId: string;
  warehouseNameAr: string;
  stockIssueLineId: string;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  variantLabel: string | null;
  custodyKind: KitCustodyKind;
  issuedQuantity: number;
  allocatedQuantity: number;
  remainingToAllocate: number;
}

export interface TraineeKitDeliveryLine {
  id: string;
  deliveryId: string;
  lineNo: number;
  stockIssueLineId: string;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  variantLabel: string | null;
  custodyKind: KitCustodyKind;
  plannedQuantity: number;
  deliveredQuantity: number;
  deliveryCondition: KitConditionGrade;
  deliveredDate: string;
  notes: string | null;
}

export interface TraineeKitDelivery {
  id: string;
  deliveryNumber: string;
  traineeId: string;
  traineeNumber: string;
  traineeName: string;
  courseId: string;
  courseNameAr: string;
  batchId: string;
  batchNameAr: string;
  deliveryDate: string;
  warehouseId: string;
  warehouseNameAr: string;
  stockIssueId: string;
  stockIssueNumber: string;
  deliveredByName: string;
  recipientName: string;
  status: MissionDocStatus;
  totalPlannedQuantity: number;
  totalDeliveredQuantity: number;
  notes: string | null;
  createdBy: string;
  createdByName: string;
  approvedByName: string | null;
  rejectionReason: string | null;
  postedAt: string | null;
  createdAt: string;
  lines: TraineeKitDeliveryLine[];
}

export interface TraineeCustodyItem {
  id: string;
  traineeId: string;
  traineeNumber: string;
  traineeName: string;
  courseId: string;
  courseNameAr: string;
  batchId: string;
  batchNameAr: string;
  warehouseId: string;
  warehouseNameAr: string;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  variantLabel: string | null;
  custodyKind: KitCustodyKind;
  deliveryCondition: KitConditionGrade;
  originalQuantity: number;
  returnedQuantity: number;
  exchangedOutQuantity: number;
  damagedQuantity: number;
  lostQuantity: number;
  remainingQuantity: number;
  clearanceStatus: CustodyClearanceStatus;
  nonReturnReason: string | null;
  deliveredDate: string;
  lastEventAt: string | null;
}

export interface TraineeCustodyLedgerEntry {
  ledgerId: string;
  entryNumber: string;
  eventDate: string;
  eventType:
    | 'delivery'
    | 'exchange_return'
    | 'exchange_issue'
    | 'return'
    | 'damage'
    | 'loss'
    | 'non_return_recorded';
  documentType: string;
  documentNumber: string;
  itemCode: string;
  itemNameAr: string;
  unitNameAr: string;
  variantLabel: string | null;
  quantity: number;
  signedCustodyDelta: number;
  conditionLabel: string | null;
  notes: string | null;
  createdByName: string;
  createdAt: string;
}

export interface TraineeKitExchangeLine {
  id: string;
  exchangeId: string;
  lineNo: number;
  custodyItemId: string;
  returnedItemId: string;
  returnedItemCode: string;
  returnedItemNameAr: string;
  oldVariantLabel: string | null;
  returnedCondition: ExchangeReturnCondition;
  exchangeReason: string;
  replacementItemId: string;
  replacementItemCode: string;
  replacementItemNameAr: string;
  replacementUnitId: string;
  replacementUnitNameAr: string;
  replacementVariantLabel: string | null;
  replacementStockIssueLineId: string | null;
  quantity: number;
  notes: string | null;
}

export interface TraineeKitExchange {
  id: string;
  exchangeNumber: string;
  traineeId: string;
  traineeNumber: string;
  traineeName: string;
  courseId: string;
  courseNameAr: string;
  batchId: string;
  batchNameAr: string;
  exchangeDate: string;
  warehouseId: string;
  warehouseNameAr: string;
  replacementStockIssueId: string | null;
  responsibleByName: string;
  status: MissionDocStatus;
  notes: string | null;
  createdBy: string;
  createdByName: string;
  approvedByName: string | null;
  rejectionReason: string | null;
  postedAt: string | null;
  createdAt: string;
  lines: TraineeKitExchangeLine[];
}

export interface TraineeKitReturnLine {
  id: string;
  returnId: string;
  lineNo: number;
  custodyItemId: string;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  variantLabel: string | null;
  custodyKind: KitCustodyKind;
  originalQuantity: number;
  returnedQuantity: number;
  remainingAfterQuantity: number;
  returnOutcome: ReturnOutcomeType;
  pieceCondition: ReturnPieceCondition | null;
  nonReturnReason: string | null;
  notes: string | null;
}

export interface TraineeKitReturn {
  id: string;
  returnNumber: string;
  traineeId: string;
  traineeNumber: string;
  traineeName: string;
  courseId: string;
  courseNameAr: string;
  batchId: string;
  batchNameAr: string;
  returnDate: string;
  warehouseId: string;
  warehouseNameAr: string;
  returnTrigger: ReturnTriggerType;
  receivedByName: string;
  status: MissionDocStatus;
  notes: string | null;
  createdBy: string;
  createdByName: string;
  approvedByName: string | null;
  rejectionReason: string | null;
  postedAt: string | null;
  createdAt: string;
  lines: TraineeKitReturnLine[];
}

export interface KitDamageLossLine {
  id: string;
  reportId: string;
  lineNo: number;
  custodyItemId: string | null;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  variantLabel: string | null;
  quantity: number;
  notes: string | null;
}

export interface KitDamageLossReport {
  id: string;
  reportNumber: string;
  reportDate: string;
  reportType: DamageLossType;
  reportScope: DamageLossScope;
  traineeId: string | null;
  traineeNumber: string | null;
  traineeName: string | null;
  courseId: string | null;
  courseNameAr: string | null;
  batchId: string | null;
  batchNameAr: string | null;
  warehouseId: string | null;
  warehouseNameAr: string | null;
  reason: string;
  description: string;
  attachmentPaths: string[];
  status: MissionDocStatus;
  decisionNotes: string | null;
  closedAt: string | null;
  createdBy: string;
  createdByName: string;
  approvedByName: string | null;
  rejectionReason: string | null;
  postedAt: string | null;
  createdAt: string;
  lines: KitDamageLossLine[];
}

export interface RptTraineeCustodyRow {
  traineeId: string;
  traineeNumber: string;
  traineeName: string;
  statusCode: string;
  custodyClosed: boolean;
  courseNameAr: string;
  batchNameAr: string;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  variantLabel: string | null;
  custodyKind: KitCustodyKind;
  originalQuantity: number;
  returnedQuantity: number;
  exchangedOutQuantity: number;
  damagedQuantity: number;
  lostQuantity: number;
  remainingQuantity: number;
  clearanceStatus: CustodyClearanceStatus;
  deliveredDate: string;
}

export interface RptBatchPlannedVsActualRow {
  batchId: string;
  courseNameAr: string;
  batchNameAr: string;
  traineesCount: number;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitNameAr: string;
  plannedPerTrainee: number;
  totalPlannedQuantity: number;
  actualDeliveredQuantity: number;
  varianceQuantity: number;
  latestUnitCost: number | null;
  estimatedTotalCost: number | null;
}

export interface RptSizesRequiredVsAvailableRow {
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  variantLabel: string;
  plannedQuantity: number;
  deliveredQuantity: number;
  warehouseTotalStock: number;
}

export interface RptKitExchangeRow {
  exchangeId: string;
  exchangeNumber: string;
  exchangeDate: string;
  status: MissionDocStatus;
  traineeNumber: string;
  traineeName: string;
  courseNameAr: string;
  batchNameAr: string;
  returnedItemNameAr: string;
  oldVariantLabel: string | null;
  returnedCondition: ExchangeReturnCondition;
  replacementItemNameAr: string;
  replacementVariantLabel: string | null;
  quantity: number;
  exchangeReason: string;
}

export interface RptKitReturnRow {
  returnId: string;
  returnNumber: string;
  returnDate: string;
  returnTrigger: ReturnTriggerType;
  status: MissionDocStatus;
  traineeNumber: string;
  traineeName: string;
  courseNameAr: string;
  batchNameAr: string;
  itemCode: string;
  itemNameAr: string;
  variantLabel: string | null;
  returnedQuantity: number;
  remainingAfterQuantity: number;
  returnOutcome: ReturnOutcomeType;
  pieceCondition: ReturnPieceCondition | null;
  nonReturnReason: string | null;
}

export interface RptKitDamageLossRow {
  reportId: string;
  reportNumber: string;
  reportDate: string;
  reportType: DamageLossType;
  reportScope: DamageLossScope;
  status: MissionDocStatus;
  traineeNumber: string | null;
  traineeName: string | null;
  courseNameAr: string | null;
  batchNameAr: string | null;
  warehouseNameAr: string | null;
  itemCode: string;
  itemNameAr: string;
  variantLabel: string | null;
  quantity: number;
  reason: string;
  decisionNotes: string | null;
}

// ============================================================================
// Phase 2.4: Catering (التموين الغذائي) & Vegetables/Fruits (الخضار والفواكه)
// ============================================================================
export type CateringDepartmentScope = 'catering' | 'vegetables';

export type CateringFoodGroup =
  | 'dry_goods'
  | 'proteins'
  | 'dairy'
  | 'oils_fats'
  | 'beverages'
  | 'spices'
  | 'bakery'
  | 'vegetables'
  | 'fruits'
  | 'other';

export type CateringStorageType = 'dry' | 'chilled' | 'frozen' | 'fresh';
export type MealPlanScope = 'daily' | 'weekly';
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'all_day';
export type CateringRequestStatus = 'draft' | 'pending_approval' | 'approved' | 'rejected';
export type Phase24DocStatus = 'draft' | 'pending_approval' | 'approved' | 'posted' | 'rejected';
export type ProduceQualityGrade = 'excellent' | 'good' | 'fair' | 'poor';
export type ProduceSpoilageScope = 'warehouse_stock' | 'kitchen_distribution';
export type ProduceSpoilageCause =
  | 'storage_spoilage'
  | 'expiry'
  | 'sorting_handling'
  | 'preparation_waste'
  | 'pest_or_humidity'
  | 'other';

export interface CateringItemConfig {
  id: string;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  baseUnitId: string;
  baseUnitCode: string;
  baseUnitNameAr: string;
  departmentScope: CateringDepartmentScope;
  foodGroup: CateringFoodGroup;
  storageType: CateringStorageType;
  shelfLifeDays: number | null;
  defaultRationUnitId: string | null;
  defaultRationUnitNameAr: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface ItemUnitConversion {
  id: string;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  baseUnitId: string;
  baseUnitNameAr: string;
  fromUnitId: string;
  fromUnitCode: string;
  fromUnitNameAr: string;
  toBaseFactor: number;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface CateringMealPlanLine {
  id: string;
  planId: string;
  lineNo: number;
  dayOfWeek: number | null; // 1=السبت .. 7=الجمعة, null=يومياً
  mealType: MealType;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  baseUnitNameAr: string;
  quantityPerTrainee: number;
  baseQuantityPerTrainee: number;
  notes: string | null;
}

export interface CateringMealPlan {
  id: string;
  planNumber: string;
  title: string;
  planScope: MealPlanScope;
  courseId: string | null;
  courseNameAr: string | null;
  batchId: string | null;
  batchNameAr: string | null;
  warehouseId: string | null;
  warehouseNameAr: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: 'active' | 'archived';
  notes: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  lines: CateringMealPlanLine[];
}

export interface CateringRequirementRow {
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  baseUnitId: string;
  baseUnitNameAr: string;
  traineesCount: number;
  daysCount: number;
  requiredBaseQuantity: number;
  availableWarehouseStock: number;
  shortageBaseQuantity: number;
}

export interface CateringSupplyRequestLine {
  id: string;
  requestId: string;
  lineNo: number;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  baseUnitNameAr: string;
  requestedQuantity: number;
  requestedBaseQuantity: number;
  plannedBaseQuantity: number | null;
  notes: string | null;
}

export interface CateringSupplyRequest {
  id: string;
  requestNumber: string;
  requestDate: string;
  periodFrom: string;
  periodTo: string;
  warehouseId: string;
  warehouseNameAr: string;
  mealPlanId: string | null;
  mealPlanTitle: string | null;
  courseId: string | null;
  courseNameAr: string | null;
  batchId: string | null;
  batchNameAr: string | null;
  traineesCount: number;
  beneficiaryName: string;
  notes: string | null;
  status: CateringRequestStatus;
  totalRequestedBaseQuantity: number;
  linkedStockIssueId: string | null;
  linkedStockIssueNumber: string | null;
  linkedStockIssueStatus: string | null;
  createdBy: string;
  createdByName: string;
  approvedByName: string | null;
  rejectionReason: string | null;
  createdAt: string;
  lines: CateringSupplyRequestLine[];
}

export interface UnallocatedCateringIssueLine {
  stockIssueId: string;
  issueNumber: string;
  issueDate: string;
  warehouseId: string;
  warehouseNameAr: string;
  referenceRequestNo: string | null;
  stockIssueLineId: string;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  issuedQuantity: number;
  allocatedQuantity: number;
  remainingToAllocate: number;
}

export interface CateringConsumptionLine {
  id: string;
  consumptionId: string;
  lineNo: number;
  stockIssueLineId: string;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  issuedBaseQuantity: number;
  plannedBaseQuantity: number | null;
  actualConsumedQuantity: number;
  actualConsumedBaseQuantity: number;
  remainingBaseQuantity: number;
  wastageBaseQuantity: number;
  planVarianceBaseQuantity: number;
  notes: string | null;
}

export interface CateringConsumptionLog {
  id: string;
  consumptionNumber: string;
  consumptionDate: string;
  mealType: MealType;
  warehouseId: string;
  warehouseNameAr: string;
  stockIssueId: string;
  stockIssueNumber: string;
  supplyRequestId: string | null;
  mealPlanId: string | null;
  courseId: string | null;
  courseNameAr: string | null;
  batchId: string | null;
  batchNameAr: string | null;
  traineesFedCount: number;
  kitchenSupervisorName: string;
  notes: string | null;
  status: Phase24DocStatus;
  totalConsumedBaseQuantity: number;
  totalRemainingBaseQuantity: number;
  createdBy: string;
  createdByName: string;
  approvedByName: string | null;
  rejectionReason: string | null;
  postedAt: string | null;
  createdAt: string;
  lines: CateringConsumptionLine[];
}

export interface ProduceDailyIntakeLine {
  id: string;
  intakeId: string;
  lineNo: number;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  baseUnitNameAr: string;
  qualityGrade: ProduceQualityGrade;
  receivedQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  receivedBaseQuantity: number;
  acceptedBaseQuantity: number;
  rejectedBaseQuantity: number;
  unitCost: number | null;
  acceptedLineTotal: number | null;
  rejectionReason: string | null;
  sortingNotes: string | null;
}

export interface ProduceDailyIntake {
  id: string;
  intakeNumber: string;
  intakeDate: string;
  warehouseId: string;
  warehouseNameAr: string;
  supplierName: string;
  sourceReference: string | null;
  inspectorName: string;
  notes: string | null;
  status: Phase24DocStatus;
  totalReceivedBaseQuantity: number;
  totalAcceptedBaseQuantity: number;
  totalRejectedBaseQuantity: number;
  totalAcceptedCost: number | null;
  linkedStockReceiptId: string | null;
  linkedStockReceiptNumber: string | null;
  createdBy: string;
  createdByName: string;
  approvedByName: string | null;
  rejectionReason: string | null;
  postedAt: string | null;
  createdAt: string;
  lines: ProduceDailyIntakeLine[];
}

export interface UnallocatedProduceIssueLine {
  stockIssueId: string;
  issueNumber: string;
  issueDate: string;
  warehouseId: string;
  warehouseNameAr: string;
  stockIssueLineId: string;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  issuedQuantity: number;
  allocatedQuantity: number;
  remainingToAllocate: number;
}

export interface ProduceKitchenDistributionLine {
  id: string;
  distributionId: string;
  lineNo: number;
  stockIssueLineId: string;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  baseUnitNameAr: string;
  distributedQuantity: number;
  distributedBaseQuantity: number;
  consumedBaseQuantity: number;
  remainingBaseQuantity: number;
  notes: string | null;
}

export interface ProduceKitchenDistribution {
  id: string;
  distributionNumber: string;
  distributionDate: string;
  warehouseId: string;
  warehouseNameAr: string;
  stockIssueId: string;
  stockIssueNumber: string;
  targetKitchenSection: string;
  mealType: MealType;
  recipientName: string;
  notes: string | null;
  status: Phase24DocStatus;
  totalDistributedBaseQuantity: number;
  totalConsumedBaseQuantity: number;
  createdBy: string;
  createdByName: string;
  approvedByName: string | null;
  rejectionReason: string | null;
  postedAt: string | null;
  createdAt: string;
  lines: ProduceKitchenDistributionLine[];
}

export interface ProduceSpoilageLine {
  id: string;
  spoilageId: string;
  lineNo: number;
  distributionLineId: string | null;
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  baseUnitNameAr: string;
  quantity: number;
  baseQuantity: number;
  stockMovementId: string | null;
  notes: string | null;
}

export interface ProduceSpoilageReport {
  id: string;
  spoilageNumber: string;
  spoilageDate: string;
  spoilageScope: ProduceSpoilageScope;
  warehouseId: string;
  warehouseNameAr: string;
  distributionId: string | null;
  distributionNumber: string | null;
  spoilageCause: ProduceSpoilageCause;
  causeDetails: string;
  notes: string | null;
  status: Phase24DocStatus;
  totalSpoilageBaseQuantity: number;
  createdBy: string;
  createdByName: string;
  approvedByName: string | null;
  rejectionReason: string | null;
  postedAt: string | null;
  createdAt: string;
  lines: ProduceSpoilageLine[];
}

export interface RptCateringConsumptionRow {
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  baseUnitNameAr: string;
  plannedQuantity: number;
  requestedQuantity: number;
  issuedQuantity: number;
  actualConsumedQuantity: number;
  kitchenRemainingQuantity: number;
  kitchenWastageQuantity: number;
  varianceQuantity: number;
  latestUnitCost: number | null;
  estimatedConsumedCost: number | null;
}

export interface RptProduceOperationsRow {
  itemId: string;
  itemCode: string;
  itemNameAr: string;
  baseUnitNameAr: string;
  receivedQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  distributedQuantity: number;
  consumedQuantity: number;
  warehouseSpoilageQuantity: number;
  kitchenWastageQuantity: number;
  currentWarehouseBalance: number;
  acceptedTotalCost: number | null;
}

// ============================================================================
// Phase 2.5: Fuel Management (إدارة المحروقات)
// ============================================================================

export type FuelTankKind = 'ground_main' | 'overhead' | 'mobile_tank' | 'generator_day_tank';
export type FuelTankAlertStatus = 'healthy' | 'warning' | 'critical' | 'reserve_reached';
export type FuelConsumerType = 'vehicle' | 'generator' | 'heavy_equipment' | 'camp_facility';
export type FuelMeterType = 'odometer_km' | 'hour_meter' | 'no_meter';
export type FuelDocStatus = 'draft' | 'pending_approval' | 'approved' | 'posted' | 'rejected';
export type FuelDispenseMode = 'normal_fill' | 'emergency_fill' | 'bulk_department';
export type FuelPumpEventType = 'initial' | 'dispense_post' | 'meter_reset';
export type FuelAnomalySourceKind = 'consumption_anomaly' | 'dip_variance' | 'pump_meter_reset';

export interface FuelWorkflowReadiness {
  canCreateTankerReceipt: boolean;
  canApproveTankerReceipt: boolean;
  canPostTankerReceipt: boolean;
  canCreateDispensing: boolean;
  canApproveDispensing: boolean;
  canPostDispensing: boolean;
  canViewCosts: boolean;
  canManageCosts: boolean;
  otherApproversExist: boolean;
  otherApproversCount: number;
}

export interface FuelTankStatusRow {
  tankId: string;
  tankCode: string;
  tankNameAr: string;
  warehouseId: string;
  warehouseCode: string;
  fuelItemId: string;
  fuelItemCode: string;
  fuelItemNameAr: string;
  tankKind: FuelTankKind;
  capacityLiters: number;
  currentLiters: number;
  fillPercent: number;
  safetyReserveLiters: number;
  warningLevelLiters: number;
  criticalAlertLiters: number;
  usableLitersAboveReserve: number;
  pumpMeterReading: number;
  lastDipLiters: number | null;
  lastDipAt: string | null;
  alertStatus: FuelTankAlertStatus;
  locationNotes: string | null;
  isActive: boolean;
}

export interface FuelConsumer {
  id: string;
  consumerCode: string;
  nameAr: string;
  consumerType: FuelConsumerType;
  plateOrSerialNo: string | null;
  fuelItemId: string;
  fuelItemNameAr: string;
  departmentCode: DepartmentCode | null;
  costCenterId: string | null;
  meterType: FuelMeterType;
  lastMeterReading: number | null;
  lastDispensedAt: string | null;
  tankCapacityLiters: number | null;
  maxSingleFillLiters: number | null;
  expectedConsumptionRate: number | null;
  tolerancePercent: number;
  assignedOperatorName: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface FuelTankerReceipt {
  id: string;
  receiptNumber: string;
  receiptDate: string;
  fuelTankId: string;
  tankCode: string;
  tankNameAr: string;
  fuelItemId: string;
  fuelItemNameAr: string;
  supplierName: string;
  tankerPlateNo: string | null;
  driverName: string | null;
  sealNumber: string | null;
  deliveryNoteNo: string | null;
  quantityLiters: number;
  dipBeforeLiters: number | null;
  dipAfterLiters: number | null;
  densityReading: number | null;
  temperatureC: number | null;
  notes: string | null;
  status: FuelDocStatus;
  linkedStockReceiptId: string | null;
  linkedStockReceiptNumber: string | null;
  createdBy: string;
  createdByName: string;
  approvedByName: string | null;
  rejectionReason: string | null;
  postedAt: string | null;
  createdAt: string;
  unitCost: number | null;
  totalCost: number | null;
  supplierInvoiceNo: string | null;
  costNotes: string | null;
}

export interface FuelDispensingLine {
  id: string;
  orderId: string;
  lineNo: number;
  consumerId: string | null;
  consumerCode: string | null;
  consumerNameAr: string | null;
  consumerType: FuelConsumerType | null;
  meterType: FuelMeterType | null;
  recipientName: string;
  requestedLiters: number;
  dispensedLiters: number;
  previousMeterReading: number | null;
  currentMeterReading: number | null;
  meterDelta: number | null;
  isMeterReset: boolean;
  meterResetReason: string | null;
  actualConsumptionRate: number | null;
  expectedConsumptionRate: number | null;
  isAnomalous: boolean;
  anomalyReason: string | null;
  notes: string | null;
}

export interface FuelDispensingOrder {
  id: string;
  orderNumber: string;
  dispenseDate: string;
  fuelTankId: string;
  tankCode: string;
  tankNameAr: string;
  fuelItemId: string;
  fuelItemNameAr: string;
  dispenseMode: FuelDispenseMode;
  pumpMeterBefore: number;
  pumpMeterAfter: number;
  isPumpMeterReset: boolean;
  pumpResetReason: string | null;
  totalLiters: number;
  notes: string | null;
  status: FuelDocStatus;
  linkedStockIssueId: string | null;
  linkedStockIssueNumber: string | null;
  createdBy: string;
  createdByName: string;
  approvedByName: string | null;
  rejectionReason: string | null;
  postedAt: string | null;
  createdAt: string;
  lines: FuelDispensingLine[];
}

export interface FuelPumpMeterHistoryRow {
  id: string;
  fuelTankId: string;
  tankCode: string;
  tankNameAr: string;
  dispensingOrderId: string | null;
  orderNumber: string | null;
  eventType: FuelPumpEventType;
  readingBefore: number;
  readingAfter: number;
  deltaLiters: number;
  reason: string | null;
  recordedByName: string;
  recordedAt: string;
}

export interface FuelTankDipLog {
  id: string;
  dipNumber: string;
  dipDate: string;
  fuelTankId: string;
  tankCode: string;
  tankNameAr: string;
  dipHeightCm: number | null;
  measuredLiters: number;
  bookBalanceLiters: number;
  varianceLiters: number;
  varianceReason: string | null;
  recordedBy: string;
  recordedByName: string;
  linkedStockCountId: string | null;
  linkedStockCountNumber: string | null;
  notes: string | null;
  createdAt: string;
}

export interface RptFuelTankLedgerRow {
  tankId: string;
  tankCode: string;
  tankNameAr: string;
  fuelItemNameAr: string;
  openingLiters: number;
  receiptsInLiters: number;
  transfersInLiters: number;
  dispensedOutLiters: number;
  transfersOutLiters: number;
  netAdjustmentsLiters: number;
  closingLiters: number;
  tankerReceiptsCost: number | null;
}

export interface RptFuelConsumerAnalyticsRow {
  consumerId: string;
  consumerCode: string;
  consumerNameAr: string;
  consumerType: FuelConsumerType;
  fuelItemNameAr: string;
  meterType: FuelMeterType;
  fillCount: number;
  totalLitersDispensed: number;
  totalMeterDelta: number;
  avgConsumptionRate: number | null;
  expectedConsumptionRate: number | null;
  anomalyCount: number;
  estimatedCost: number | null;
}

export interface RptFuelAnomalyRow {
  sourceKind: FuelAnomalySourceKind;
  docNumber: string;
  eventDate: string;
  subjectNameAr: string;
  metricValue: number | null;
  expectedValue: number | null;
  reasonAr: string;
}

// ============================================================================
// Phase 2.8: General Administration (الإدارة العامة)
// ============================================================================

export type OrgUnitType = 'department_head' | 'section' | 'unit' | 'committee';
export type OrgAssignmentRole = 'manager' | 'deputy' | 'member' | 'coordinator';
export type AdminDelegationStatus = 'active' | 'revoked' | 'expired';
export type AdminDirectiveType = 'decision' | 'directive' | 'circular';
export type AdminDirectivePriority = 'normal' | 'urgent' | 'critical';
export type AdminDirectiveStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'published'
  | 'rejected'
  | 'archived';
export type AdminDirectiveTargetType = 'all' | 'department' | 'org_unit' | 'role' | 'user';
export type CorrespondenceDirection = 'internal' | 'incoming' | 'outgoing';
export type CorrespondencePriority = 'normal' | 'urgent' | 'confidential';
export type CorrespondenceStatus = 'open' | 'in_review' | 'replied' | 'closed' | 'archived';
export type CorrespondenceActionType = 'create' | 'refer' | 'reply' | 'note' | 'close' | 'reopen';
export type AdminTaskPriority = 'low' | 'normal' | 'high' | 'urgent';
export type AdminTaskStatus = 'assigned' | 'in_progress' | 'submitted_review' | 'completed' | 'cancelled';
export type AdminTaskUpdateType = 'progress' | 'comment' | 'status_change' | 'review';

export interface CampAdminSettings {
  id: string;
  campNameAr: string;
  campCode: string;
  commanderTitleAr: string;
  approvalSlaHours: number;
  taskOverdueAlertDays: number;
  requireDirectiveAckDefault: boolean;
  updatedAt: string;
}

export interface OrgUnit {
  id: string;
  code: string;
  nameAr: string;
  departmentId: string;
  departmentCode: DepartmentCode;
  departmentNameAr: string;
  parentId: string | null;
  parentNameAr: string | null;
  unitType: OrgUnitType;
  headProfileId: string | null;
  headNameAr: string | null;
  descriptionAr: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserOrgAssignment {
  id: string;
  profileId: string;
  profileName: string;
  profileEmail: string;
  departmentId: string;
  departmentCode: DepartmentCode;
  departmentNameAr: string;
  orgUnitId: string | null;
  orgUnitNameAr: string | null;
  assignmentRole: OrgAssignmentRole;
  titleAr: string | null;
  isPrimary: boolean;
  isActive: boolean;
  startsAt: string;
  endsAt: string | null;
  notes: string | null;
  createdAt: string;
}

export interface AdminDelegation {
  id: string;
  delegationNumber: string;
  delegatorId: string;
  delegatorName: string;
  delegateId: string;
  delegateName: string;
  permissionId: string;
  permissionCode: string;
  permissionNameAr: string;
  departmentCode: DepartmentCode | null;
  departmentNameAr: string | null;
  orgUnitId: string | null;
  orgUnitNameAr: string | null;
  reason: string;
  startsAt: string;
  endsAt: string;
  status: AdminDelegationStatus;
  isEffectiveNow: boolean;
  revokeReason: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface AdminDirectiveTarget {
  id?: string;
  directiveId?: string;
  targetType: AdminDirectiveTargetType;
  departmentCode: DepartmentCode | null;
  departmentNameAr?: string | null;
  orgUnitId: string | null;
  orgUnitNameAr?: string | null;
  roleCode: RoleCode | null;
  userId: string | null;
  userName?: string | null;
}

export interface AdminDirectiveAcknowledgment {
  id: string;
  directiveId: string;
  userId: string;
  userName: string;
  departmentNameAr: string | null;
  readAt: string | null;
  acknowledgedAt: string | null;
  ackNotes: string | null;
}

export interface AdminDirective {
  id: string;
  directiveNumber: string;
  directiveDate: string;
  directiveType: AdminDirectiveType;
  priority: AdminDirectivePriority;
  title: string;
  summary: string | null;
  body: string;
  issuingDepartmentCode: DepartmentCode;
  issuingDepartmentNameAr: string;
  requiresAcknowledgment: boolean;
  effectiveFrom: string;
  effectiveTo: string | null;
  attachmentPath: string | null;
  status: AdminDirectiveStatus;
  createdBy: string;
  createdByName: string;
  submittedBy: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  publishedBy: string | null;
  publishedAt: string | null;
  rejectedBy: string | null;
  rejectionReason: string | null;
  archivedAt: string | null;
  createdAt: string;
  targets: AdminDirectiveTarget[];
  myAck: AdminDirectiveAcknowledgment | null;
}

export interface DirectiveReadinessResult {
  otherApproversCount: number;
  isReady: boolean;
  messageAr: string;
}

export interface AdminCorrespondenceAction {
  id: string;
  correspondenceId: string;
  actionNo: number;
  actionType: CorrespondenceActionType;
  fromDepartmentCode: DepartmentCode | null;
  toDepartmentCode: DepartmentCode | null;
  fromUserId: string | null;
  fromUserName: string | null;
  toUserId: string | null;
  toUserName: string | null;
  comment: string;
  attachmentPath: string | null;
  actorId: string;
  actorName: string;
  createdAt: string;
}

export interface AdminCorrespondence {
  id: string;
  correspondenceNumber: string;
  correspondenceDate: string;
  direction: CorrespondenceDirection;
  priority: CorrespondencePriority;
  subject: string;
  body: string;
  externalParty: string | null;
  referenceNo: string | null;
  originDepartmentCode: DepartmentCode | null;
  originDepartmentNameAr: string | null;
  currentDepartmentCode: DepartmentCode | null;
  currentDepartmentNameAr: string | null;
  currentAssigneeId: string | null;
  currentAssigneeName: string | null;
  dueDate: string | null;
  attachmentPath: string | null;
  status: CorrespondenceStatus;
  createdBy: string;
  createdByName: string;
  closedAt: string | null;
  createdAt: string;
  actions: AdminCorrespondenceAction[];
}

export interface AdminTaskUpdate {
  id: string;
  taskId: string;
  updateNo: number;
  updateType: AdminTaskUpdateType;
  progressPercent: number;
  fromStatus: AdminTaskStatus | null;
  toStatus: AdminTaskStatus | null;
  notes: string;
  attachmentPath: string | null;
  actorId: string;
  actorName: string;
  createdAt: string;
}

export interface AdminTask {
  id: string;
  taskNumber: string;
  title: string;
  description: string | null;
  priority: AdminTaskPriority;
  sourceDirectiveId: string | null;
  sourceDirectiveNumber: string | null;
  sourceCorrespondenceId: string | null;
  sourceCorrespondenceNumber: string | null;
  departmentCode: DepartmentCode | null;
  departmentNameAr: string | null;
  orgUnitId: string | null;
  orgUnitNameAr: string | null;
  assignedToId: string;
  assignedToName: string;
  assignedById: string;
  assignedByName: string;
  dueDate: string;
  progressPercent: number;
  status: AdminTaskStatus;
  completionNotes: string | null;
  completedAt: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updates: AdminTaskUpdate[];
}

export interface UnifiedPendingApproval {
  docId: string;
  docType: string;
  docTypeAr: string;
  docNumber: string;
  departmentCode: DepartmentCode;
  departmentNameAr: string;
  title: string;
  status: string;
  createdByName: string;
  submittedAt: string;
  createdAt: string;
  hoursPending: number;
  slaHours: number;
  isOverdue: boolean;
  targetPageKey: PageKey;
}

export interface AdminExecutiveOverview {
  pendingApprovalsCount: number;
  overdueApprovalsCount: number;
  activeUsersCount: number;
  activeOrgUnitsCount: number;
  activeDelegationsCount: number;
  publishedDirectivesCount: number;
  openCorrespondenceCount: number;
  openTasksCount: number;
  overdueTasksCount: number;
}

export interface RptDepartmentPerformanceRow {
  departmentCode: DepartmentCode;
  departmentNameAr: string;
  activeUsersCount: number;
  createdDocsCount: number;
  approvedDocsCount: number;
  postedDocsCount: number;
  rejectedDocsCount: number;
  overduePendingDocsCount: number;
  avgApprovalHours: number | null;
  tasksCompletedCount: number;
  tasksOverdueCount: number;
  correspondenceOpenCount: number;
  correspondenceClosedCount: number;
}

export interface RptDirectiveComplianceRow {
  directiveId: string;
  directiveNumber: string;
  title: string;
  directiveType: AdminDirectiveType;
  priority: AdminDirectivePriority;
  status: AdminDirectiveStatus;
  requiresAcknowledgment: boolean;
  publishedAt: string | null;
  targetedUsersCount: number;
  readCount: number;
  acknowledgedCount: number;
  compliancePercent: number;
}

export interface PermissionCatalogItem {
  id: string;
  code: string;
  module: string;
  nameAr: string;
  descriptionAr: string | null;
}

export interface UserPermissionOverrideRow {
  permissionId: string;
  permissionCode: string;
  module: string;
  nameAr: string;
  roleDefault: boolean;
  overrideState: 'default' | 'grant' | 'deny';
  effective: boolean;
}




