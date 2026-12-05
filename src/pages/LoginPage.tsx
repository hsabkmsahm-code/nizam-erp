import {AlertCircle, Eye, EyeOff, Lock, Mail, Moon, RefreshCw, Shield, Sun} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import {ROLE_LABELS} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {useTheme} from '@/src/contexts/ThemeContext';
import {useToast} from '@/src/contexts/ToastContext';
import {LOGIN_FACILITY_IMAGE} from '@/src/services/demoData';
import type {RoleCode} from '@/src/types/erp';

export function LoginPage() {
  const {
    signInWithSupabase,
    retryConnection,
    enterDemoPreview,
    isSupabaseReady,
    isDemoAllowed,
    supabaseStatus,
    configError,
    authError,
  } = useAuth();
  const {theme, toggleTheme} = useTheme();
  const {pushToast} = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [selectedDemoRole, setSelectedDemoRole] = useState<RoleCode>('admin');
  const [imageFailed, setImageFailed] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    const cleanedEmail = email.trim();
    if (!cleanedEmail || !password) {
      setLocalError('يرجى إدخال البريد الإلكتروني وكلمة المرور.');
      return;
    }

    if (/\s/.test(cleanedEmail)) {
      setLocalError('البريد الإلكتروني يحتوي على مسافات غير مسموح بها.');
      return;
    }

    setSubmitting(true);
    try {
      await signInWithSupabase(cleanedEmail, password);
      pushToast({
        type: 'success',
        title: 'تم تسجيل الدخول بنجاح',
        description: 'مرحباً بك في نظام Nizam ERP.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تسجيل الدخول.';
      setLocalError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await retryConnection();
    } finally {
      setRetrying(false);
    }
  };

  const handleDemoEnter = () => {
    if (!isDemoAllowed) return;
    enterDemoPreview(selectedDemoRole);
    pushToast({
      type: 'info',
      title: `تم الدخول بوضع المعاينة (${ROLE_LABELS[selectedDemoRole]})`,
      description: 'البيانات المعروضة في هذا الوضع توضيحية وتجريبية فقط.',
    });
  };

  const errorText = localError || authError;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto grid min-h-screen max-w-[1440px] lg:grid-cols-12">
        <div className="flex flex-col justify-between px-6 py-8 sm:px-12 lg:col-span-5 lg:px-14">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-700 text-base font-bold text-white dark:bg-teal-600">
                ن
              </div>
              <div>
                <p className="text-base font-bold tracking-tight">Nizam ERP</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">نظام الإدارة والمحاسبة المتكامل</p>
              </div>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="تبديل السمة"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>

          <div className="my-10 w-full max-w-md self-center">
            <div className="mb-7">
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">تسجيل الدخول للنظام</h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                الدخول مقتصر على الحسابات المعتمدة من الإدارة العامة. لا يتاح التسجيل الذاتي المفتوح.
              </p>
            </div>

            {supabaseStatus === 'incomplete' || supabaseStatus === 'connection_error' ? (
              <div
                role="alert"
                className="mb-6 rounded-xl border border-red-200 bg-red-50/80 p-4 text-xs leading-relaxed text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200"
              >
                <p className="font-semibold">تعذر تهيئة الاتصال الفعلي بقاعدة البيانات</p>
                <p className="mt-1">{configError}</p>
                {supabaseStatus === 'connection_error' ? (
                  <button
                    type="button"
                    onClick={() => void handleRetry()}
                    disabled={retrying}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-50 disabled:opacity-60 dark:border-red-800 dark:bg-slate-900 dark:text-red-300"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`} />
                    <span>{retrying ? 'جارٍ إعادة الفحص...' : 'إعادة فحص الاتصال'}</span>
                  </button>
                ) : null}
              </div>
            ) : null}

            {supabaseStatus === 'unconfigured' ? (
              <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                <p className="font-semibold">تنبيه جاهزية الاتصال بقاعدة البيانات</p>
                <p className="mt-1">
                  إعدادات الاتصال الفعلية بقاعدة البيانات غير مهيأة على الخادم بعد. يمكنك معاينة الواجهة عبر وضع
                  المعاينة أدناه حتى يتم ضبطها.
                </p>
              </div>
            ) : null}

            {errorText ? (
              <div
                role="alert"
                className="mb-5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{errorText}</span>
                </div>
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  البريد الإلكتروني الوظيفي
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="user@organization.com"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pr-10 pl-3 text-left text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-teal-500"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  كلمة المرور
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pr-10 pl-10 text-left text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-teal-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || !isSupabaseReady}
                className="w-full rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                {submitting ? 'جارٍ التحقق من الجلسة...' : 'تسجيل الدخول'}
              </button>
            </form>

            {isDemoAllowed ? (
              <div className="mt-7 border-t border-slate-200 pt-6 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  معاينة الواجهة قبل الربط بقاعدة البيانات (وضع تجريبي)
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  اختر دوراً وظيفياً لاستعراض الصلاحيات والأقسام الثمانية ببيانات توضيحية:
                </p>
                <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
                  {(['admin', 'accountant', 'warehouse_manager'] as RoleCode[]).map((role) => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => setSelectedDemoRole(role)}
                      className={`rounded-md px-2 py-2 text-xs font-medium transition-colors ${
                        selectedDemoRole === role
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      {ROLE_LABELS[role]}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleDemoEnter}
                  className="mt-3 w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  دخول وضع المعاينة التجريبي ({ROLE_LABELS[selectedDemoRole]})
                </button>
              </div>
            ) : null}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Shield className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <span>منصة محمية بضوابط عزل البيانات على مستوى الصفوف وسجل تدقيق غير قابل للحذف.</span>
          </div>
        </div>

        <div className="relative hidden overflow-hidden bg-slate-900 lg:col-span-7 lg:block">
          {!imageFailed ? (
            <img
              src={LOGIN_FACILITY_IMAGE}
              alt="مقر العمليات والإدارة المتكاملة لنظام Nizam ERP"
              referrerPolicy="no-referrer"
              onError={() => setImageFailed(true)}
              className="h-full w-full object-cover opacity-85"
            />
          ) : (
            <div className="h-full w-full bg-gradient-to-br from-slate-900 via-slate-800 to-teal-950" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent" />
          <div className="absolute right-10 bottom-10 left-10 max-w-xl text-white">
            <p className="text-xs font-medium text-teal-300">
              منصة موحدة · 8 أقسام تشغيلية ومالية · تحكم صارم بالصلاحيات
            </p>
            <h2 className="mt-2 text-3xl font-bold leading-snug">
              ربط العمليات التشغيلية بالحسابات المالية في قاعدة بيانات واحدة.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              من الإدارة العامة والحسابات والمخازن إلى المهمات والتموين والإسكان والخضار والمحروقات —
              بنية معمارية مصممة للتوسع طويل الأمد دون تكرار إدخال البيانات.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
