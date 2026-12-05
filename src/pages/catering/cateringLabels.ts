import type {
  CateringDepartmentScope,
  CateringFoodGroup,
  CateringRequestStatus,
  CateringStorageType,
  MealPlanScope,
  MealType,
  Phase24DocStatus,
  ProduceQualityGrade,
  ProduceSpoilageCause,
  ProduceSpoilageScope,
} from '@/src/types/erp';

export const DEPARTMENT_SCOPE_LABELS: Record<CateringDepartmentScope, string> = {
  catering: 'التموين الغذائي',
  vegetables: 'الخضار والفواكه',
};

export const FOOD_GROUP_LABELS: Record<CateringFoodGroup, string> = {
  dry_goods: 'مواد جافة وحبوب',
  proteins: 'لحوم ودواجن وبروتينات',
  dairy: 'ألبان وأجبان',
  oils_fats: 'زيوت ودهون',
  beverages: 'مشروبات وشاي وقهوة',
  spices: 'بهارات وتوابل',
  bakery: 'مخبوزات ودقيق',
  vegetables: 'خضروات طازجة',
  fruits: 'فواكه طازجة',
  other: 'أصناف غذائية أخرى',
};

export const STORAGE_TYPE_LABELS: Record<CateringStorageType, string> = {
  dry: 'تخزين جاف',
  chilled: 'تبريد',
  frozen: 'تجميد',
  fresh: 'طازج يومي',
};

export const MEAL_PLAN_SCOPE_LABELS: Record<MealPlanScope, string> = {
  daily: 'مقرر يومي',
  weekly: 'مقرر أسبوعي',
};

export const MEAL_TYPE_LABELS: Record<MealType, string> = {
  breakfast: 'الإفطار',
  lunch: 'الغداء',
  dinner: 'العشاء',
  snack: 'وجبة خفيفة',
  all_day: 'طوال اليوم',
};

export const DAY_OF_WEEK_LABELS: Record<number, string> = {
  1: 'السبت',
  2: 'الأحد',
  3: 'الاثنين',
  4: 'الثلاثاء',
  5: 'الأربعاء',
  6: 'الخميس',
  7: 'الجمعة',
};

export const REQUEST_STATUS_META: Record<
  CateringRequestStatus,
  {label: string; tone: 'neutral' | 'warning' | 'success' | 'error'}
> = {
  draft: {label: 'مسودة', tone: 'neutral'},
  pending_approval: {label: 'بانتظار الاعتماد', tone: 'warning'},
  approved: {label: 'معتمد', tone: 'success'},
  rejected: {label: 'مرفوض', tone: 'error'},
};

export const PHASE24_STATUS_META: Record<
  Phase24DocStatus,
  {label: string; tone: 'neutral' | 'warning' | 'success' | 'error'}
> = {
  draft: {label: 'مسودة', tone: 'neutral'},
  pending_approval: {label: 'بانتظار الاعتماد', tone: 'warning'},
  approved: {label: 'معتمد (بانتظار الترحيل)', tone: 'warning'},
  posted: {label: 'مرحّل', tone: 'success'},
  rejected: {label: 'مرفوض', tone: 'error'},
};

export const PRODUCE_QUALITY_GRADE_LABELS: Record<ProduceQualityGrade, string> = {
  excellent: 'ممتاز (فرز أول)',
  good: 'جيد',
  fair: 'مقبول',
  poor: 'ضعيف / مرفوض',
};

export const PRODUCE_SPOILAGE_SCOPE_LABELS: Record<ProduceSpoilageScope, string> = {
  warehouse_stock: 'تالف من رصيد المستودع (يخصم الرصيد)',
  kitchen_distribution: 'هالك من الموزع للمطبخ (لا يعيد خصم المستودع)',
};

export const PRODUCE_SPOILAGE_CAUSE_LABELS: Record<ProduceSpoilageCause, string> = {
  storage_spoilage: 'تلف تخزين / تبريد',
  expiry: 'انتهاء صلاحية',
  sorting_handling: 'أثناء الفرز والمناولة',
  preparation_waste: 'هالك تحضير وطهي',
  pest_or_humidity: 'رطوبة أو آفات',
  other: 'سبب آخر',
};

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function formatQty(value: number): string {
  return Number(value || 0).toLocaleString('en-US', {maximumFractionDigits: 4});
}

export function formatMoney(value: number | null): string {
  if (value === null || value === undefined) return '—';
  return `${Number(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ر.س`;
}
