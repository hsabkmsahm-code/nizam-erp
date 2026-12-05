import type {
  FuelAnomalySourceKind,
  FuelConsumerType,
  FuelDispenseMode,
  FuelDocStatus,
  FuelMeterType,
  FuelPumpEventType,
  FuelTankAlertStatus,
  FuelTankKind,
} from '@/src/types/erp';

export const FUEL_TANK_KIND_LABELS: Record<FuelTankKind, string> = {
  ground_main: 'خزان أرضي رئيسي',
  overhead: 'خزان علوي',
  mobile_tank: 'خزان متنقل',
  generator_day_tank: 'خزان يومي للمولد',
};

export const FUEL_TANK_ALERT_META: Record<
  FuelTankAlertStatus,
  {label: string; tone: 'success' | 'warning' | 'error' | 'neutral'}
> = {
  healthy: {label: 'مستوى آمن', tone: 'success'},
  warning: {label: 'مستوى تحذيري', tone: 'warning'},
  critical: {label: 'مستوى حرج', tone: 'error'},
  reserve_reached: {label: 'وصل لاحتياطي الأمان', tone: 'error'},
};

export const FUEL_CONSUMER_TYPE_LABELS: Record<FuelConsumerType, string> = {
  vehicle: 'مركبة / آلية',
  generator: 'مولد كهربائي',
  heavy_equipment: 'معدة ثقيلة',
  camp_facility: 'مرفق معسكر',
};

export const FUEL_METER_TYPE_LABELS: Record<FuelMeterType, string> = {
  odometer_km: 'عداد كيلومترات (كم)',
  hour_meter: 'عداد ساعات تشغيل (ساعة)',
  no_meter: 'بدون عداد',
};

export const FUEL_DOC_STATUS_META: Record<
  FuelDocStatus,
  {label: string; tone: 'neutral' | 'warning' | 'success' | 'error'}
> = {
  draft: {label: 'مسودة', tone: 'neutral'},
  pending_approval: {label: 'بانتظار الاعتماد', tone: 'warning'},
  approved: {label: 'معتمد (بانتظار الترحيل)', tone: 'warning'},
  posted: {label: 'مرحّل', tone: 'success'},
  rejected: {label: 'مرفوض', tone: 'error'},
};

export const FUEL_DISPENSE_MODE_LABELS: Record<FuelDispenseMode, string> = {
  normal_fill: 'صرف اعتيادي',
  emergency_fill: 'صرف طارئ (يتجاوز احتياطي الأمان)',
  bulk_department: 'تعبئة مجمعة لقسم / وحدة',
};

export const FUEL_PUMP_EVENT_LABELS: Record<FuelPumpEventType, string> = {
  initial: 'قراءة افتتاحية',
  dispense_post: 'ترحيل أمر صرف',
  meter_reset: 'تصفير / استبدال عداد المضخة',
};

export const FUEL_ANOMALY_KIND_META: Record<
  FuelAnomalySourceKind,
  {label: string; tone: 'error' | 'warning' | 'neutral'}
> = {
  consumption_anomaly: {label: 'شذوذ استهلاك آلية/مولد', tone: 'error'},
  dip_variance: {label: 'فرق قياس فعلي (Dip)', tone: 'warning'},
  pump_meter_reset: {label: 'تصفير عداد مضخة', tone: 'neutral'},
};

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function formatLiters(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `${Number(value).toLocaleString('en-US', {maximumFractionDigits: 2})} لتر`;
}

export function formatNum(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined) return '—';
  return Number(value).toLocaleString('en-US', {maximumFractionDigits: digits});
}

export function formatMoney(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `${Number(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ر.س`;
}
