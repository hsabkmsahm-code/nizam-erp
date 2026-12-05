import {Database, Moon, RefreshCw, ShieldCheck, Sun} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {ROLE_LABELS} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {useTheme} from '@/src/contexts/ThemeContext';
import {erpDataService, type ServerHealthStatus} from '@/src/services/erpDataService';

export function SettingsPage() {
  const {user, isDemoMode} = useAuth();
  const {theme, setTheme} = useTheme();
  const [health, setHealth] = useState<ServerHealthStatus | null>(null);
  const [checking, setChecking] = useState(true);
  const isAdmin = user?.roleCode === 'admin';

  const checkHealth = useCallback(async () => {
    if (!isAdmin) {
      setChecking(false);
      return;
    }
    setChecking(true);
    try {
      const res = await erpDataService.fetchServerHealth();
      setHealth(res);
    } finally {
      setChecking(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin) {
      void checkHealth();
    } else {
      setChecking(false);
    }
  }, [checkHealth, isAdmin]);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">إعدادات النظام والربط</h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          تخصيص مظهر الواجهة ومتابعة جاهزية الاتصال بقاعدة بيانات النظام وخدمات الصلاحيات.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">المظهر والوضع البصري</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            اختر الوضع المفضل للعمل اليومي مع دعم كامل للغة العربية (RTL).
          </p>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`flex items-center justify-center gap-2 rounded-lg border px-4 py-3 text-sm font-medium transition-colors ${
                theme === 'light'
                  ? 'border-teal-600 bg-teal-50 text-teal-800 dark:bg-teal-950/40 dark:text-teal-300'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Sun className="h-4 w-4" />
              <span>الوضع الفاتح</span>
            </button>

            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`flex items-center justify-center gap-2 rounded-lg border px-4 py-3 text-sm font-medium transition-colors ${
                theme === 'dark'
                  ? 'border-teal-600 bg-teal-50 text-teal-800 dark:bg-teal-950/40 dark:text-teal-300'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Moon className="h-4 w-4" />
              <span>الوضع الداكن</span>
            </button>
          </div>

          <div className="mt-6 border-t border-slate-100 pt-4 dark:border-slate-800">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">ملف الجلسة الحالية</h3>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">الاسم</dt>
                <dd className="font-semibold text-slate-900 dark:text-slate-100">{user?.fullName}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">الدور</dt>
                <dd className="font-semibold text-slate-900 dark:text-slate-100">
                  {user ? ROLE_LABELS[user.roleCode] : ''}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">نوع الجلسة</dt>
                <dd className="font-semibold text-slate-900 dark:text-slate-100">
                  {isDemoMode ? 'وضع المعاينة التجريبي' : 'مصادقة النظام الفعلية'}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {isAdmin ? (
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  جاهزية الاتصال بخدمات النظام
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void checkHealth()}
                disabled={checking}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
                <span>تحديث الفحص</span>
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              عرض حالة التهيئة والاتصال بقاعدة البيانات وخدمات الصلاحيات دون كشف أي بيانات اعتماد أو مفاتيح سرية.
            </p>

            <div className="mt-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3 dark:border-slate-800">
                <span>ربط خادم البيانات الأساسي</span>
                <StatusLabel
                  tone={health?.env.hasSupabaseUrl ? 'success' : 'error'}
                  label={health?.env.hasSupabaseUrl ? 'مهيأ' : 'غير مهيأ'}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3 dark:border-slate-800">
                <span>تهيئة قناة الاتصال العامة</span>
                <StatusLabel
                  tone={health?.env.hasPublishableKey ? 'success' : 'error'}
                  label={health?.env.hasPublishableKey ? 'مهيأة' : 'غير مهيأة'}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3 dark:border-slate-800">
                <span>تفويض الخادم للعمليات الإدارية</span>
                <StatusLabel
                  tone={health?.env.hasSecretKey ? 'success' : 'error'}
                  label={health?.env.hasSecretKey ? 'مهيأ على الخادم' : 'غير مهيأ'}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3 dark:border-slate-800">
                <span>خدمة المصادقة وإدارة الحسابات</span>
                <StatusLabel
                  tone={health?.database.authAdminReady ? 'success' : 'warning'}
                  label={health?.database.authAdminReady ? 'متصل' : 'غير جاهز'}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3 dark:border-slate-800">
                <span>قاعدة الأدوار الوظيفية</span>
                <StatusLabel
                  tone={health?.database.rolesReadable ? 'success' : 'warning'}
                  label={
                    health?.database.rolesReadable
                      ? `متصل (${health.database.rolesCount} أدوار)`
                      : 'غير مقروء'
                  }
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3 dark:border-slate-800">
                <span>قاعدة الأقسام التشغيلية</span>
                <StatusLabel
                  tone={health?.database.departmentsReadable ? 'success' : 'warning'}
                  label={
                    health?.database.departmentsReadable
                      ? `متصل (${health.database.departmentsCount} أقسام)`
                      : 'غير مقروء'
                  }
                />
              </div>
            </div>

            {health?.database.error ? (
              <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                {health.database.error}
              </div>
            ) : null}

            <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              <p className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                <ShieldCheck className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                <span>ضوابط الأمان وحماية البيانات</span>
              </p>
              <p className="mt-1.5 text-slate-600 dark:text-slate-400">
                يتم التحقق من الجلسات وعزل البيانات وصلاحيات الأدوار على مستوى الخادم وقاعدة البيانات، مع حفظ سجل التدقيق بصورة محمية ضد التعديل أو الحذف.
              </p>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                حالة الحساب والاتصال
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              معلومات سريعة عن حالة جلستك الحالية في النظام.
            </p>
            <div className="mt-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3 dark:border-slate-800">
                <span>وضع التشغيل</span>
                <StatusLabel
                  tone={isDemoMode ? 'warning' : 'success'}
                  label={isDemoMode ? 'وضع معاينة تجريبي' : 'متصل بالنظام المعتمد'}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3 dark:border-slate-800">
                <span>حالة الحساب</span>
                <StatusLabel
                  tone={user?.isActive ? 'success' : 'error'}
                  label={user?.isActive ? 'نشط ومفعل' : 'غير مفعل'}
                />
              </div>
            </div>
            <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
              إعدادات الربط ومؤشرات الخادم التفصيلية مقتصرة على مدير النظام فقط.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
