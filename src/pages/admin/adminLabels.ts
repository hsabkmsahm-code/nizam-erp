import type {
  AdminDelegationStatus,
  AdminDirectivePriority,
  AdminDirectiveStatus,
  AdminDirectiveType,
  AdminTaskPriority,
  AdminTaskStatus,
  CorrespondenceActionType,
  CorrespondenceDirection,
  CorrespondencePriority,
  CorrespondenceStatus,
  OrgAssignmentRole,
  OrgUnitType,
} from '@/src/types/erp';

export const ORG_UNIT_TYPE_LABELS: Record<OrgUnitType, string> = {
  department_head: 'إدارة عليا / قيادة',
  section: 'شعبة',
  unit: 'وحدة إدارية',
  committee: 'لجنة',
};

export const ORG_ASSIGNMENT_ROLE_LABELS: Record<OrgAssignmentRole, string> = {
  manager: 'رئيس / مدير',
  deputy: 'نائب',
  member: 'عضو',
  coordinator: 'منسق',
};

export const DELEGATION_STATUS_META: Record<
  AdminDelegationStatus,
  {label: string; tone: 'success' | 'error' | 'neutral'}
> = {
  active: {label: 'نشطة', tone: 'success'},
  revoked: {label: 'ملغاة', tone: 'error'},
  expired: {label: 'منتهية', tone: 'neutral'},
};

export const DIRECTIVE_TYPE_LABELS: Record<AdminDirectiveType, string> = {
  decision: 'قرار إداري',
  directive: 'توجيه',
  circular: 'تعميم',
};

export const DIRECTIVE_PRIORITY_META: Record<
  AdminDirectivePriority,
  {label: string; tone: 'neutral' | 'warning' | 'error'}
> = {
  normal: {label: 'عادي', tone: 'neutral'},
  urgent: {label: 'عاجل', tone: 'warning'},
  critical: {label: 'فائق الأهمية', tone: 'error'},
};

export const DIRECTIVE_STATUS_META: Record<
  AdminDirectiveStatus,
  {label: string; tone: 'neutral' | 'warning' | 'success' | 'error'}
> = {
  draft: {label: 'مسودة', tone: 'neutral'},
  pending_approval: {label: 'بانتظار الاعتماد', tone: 'warning'},
  approved: {label: 'معتمد (بانتظار النشر)', tone: 'warning'},
  published: {label: 'منشور وسارٍ', tone: 'success'},
  rejected: {label: 'مرفوض', tone: 'error'},
  archived: {label: 'مؤرشف', tone: 'neutral'},
};

export const CORRESPONDENCE_DIRECTION_LABELS: Record<CorrespondenceDirection, string> = {
  internal: 'داخلي بين الأقسام',
  incoming: 'وارد خارجي',
  outgoing: 'صادر خارجي',
};

export const CORRESPONDENCE_PRIORITY_META: Record<
  CorrespondencePriority,
  {label: string; tone: 'neutral' | 'warning' | 'error'}
> = {
  normal: {label: 'عادي', tone: 'neutral'},
  urgent: {label: 'عاجل', tone: 'warning'},
  confidential: {label: 'سري ومحدود التداول', tone: 'error'},
};

export const CORRESPONDENCE_STATUS_META: Record<
  CorrespondenceStatus,
  {label: string; tone: 'neutral' | 'warning' | 'success'}
> = {
  open: {label: 'مفتوحة', tone: 'warning'},
  in_review: {label: 'محالة للمراجعة', tone: 'warning'},
  replied: {label: 'تم الرد', tone: 'success'},
  closed: {label: 'مغلقة', tone: 'neutral'},
  archived: {label: 'مؤرشفة', tone: 'neutral'},
};

export const CORRESPONDENCE_ACTION_LABELS: Record<CorrespondenceActionType, string> = {
  create: 'قيد وإنشاء',
  refer: 'إحالة',
  reply: 'رد رسمي',
  note: 'ملاحظة متابعة',
  close: 'إغلاق المعاملة',
  reopen: 'إعادة فتح',
};

export const TASK_PRIORITY_META: Record<
  AdminTaskPriority,
  {label: string; tone: 'neutral' | 'warning' | 'error'}
> = {
  low: {label: 'منخفضة', tone: 'neutral'},
  normal: {label: 'عادية', tone: 'neutral'},
  high: {label: 'عالية', tone: 'warning'},
  urgent: {label: 'عاجلة', tone: 'error'},
};

export const TASK_STATUS_META: Record<
  AdminTaskStatus,
  {label: string; tone: 'neutral' | 'warning' | 'success' | 'error'}
> = {
  assigned: {label: 'مسندة', tone: 'neutral'},
  in_progress: {label: 'قيد التنفيذ', tone: 'warning'},
  submitted_review: {label: 'بانتظار مراجعة الإغلاق', tone: 'warning'},
  completed: {label: 'مكتملة', tone: 'success'},
  cancelled: {label: 'ملغاة', tone: 'error'},
};

export const NEVER_DELEGABLE_PERMISSIONS = new Set([
  'users.manage',
  'settings.manage',
  'general_admin.permissions.manage',
  'general_admin.delegations.manage',
  'general_admin.org.manage',
]);

export function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadCsvFile(filename: string, headers: string[], rows: unknown[][]): void {
  const lines = [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
  const blob = new Blob([`\uFEFF${lines.join('\n')}`], {type: 'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
