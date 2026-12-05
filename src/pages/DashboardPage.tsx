import {
  AlertTriangle,
  ArrowUpLeft,
  Bell,
  Building2,
  CheckSquare,
  Clock,
  Fuel,
  Package,
  ScrollText,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {useEffect, useState} from 'react';
import {FinanceBarChart} from '@/src/components/charts/FinanceBarChart';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {DEPARTMENTS_CATALOG, ROLE_LABELS} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {erpDataService} from '@/src/services/erpDataService';
import {generalAdminService} from '@/src/services/generalAdminService';
import type {
  AdminDirective,
  AdminExecutiveOverview,
  AdminTask,
  DashboardSnapshot,
  PageKey,
} from '@/src/types/erp';

interface DashboardPageProps {
  onNavigate: (page: PageKey, docRef?: {docId?: string}) => void;
}

function formatMoney(value: number | null): string {
  if (value === null) return '—';
  return `${value.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})} ر.س`;
}

export function DashboardPage({onNavigate}: DashboardPageProps) {
  const {user, isDemoMode, canAccessPage, hasPermission} = useAuth();
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [adminOverview, setAdminOverview] = useState<AdminExecutiveOverview | null>(null);
  const [pendingAckDirectives, setPendingAckDirectives] = useState<AdminDirective[]>([]);
  const [openTasks, setOpenTasks] = useState<AdminTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoading(true);
    const canReadDirectives =
      canAccessPage('admin_directives') || hasPermission('general_admin.directives.view');
    const canReadTasks =
      canAccessPage('admin_tasks') || hasPermission('general_admin.tasks.view');

    Promise.all([
      erpDataService.fetchDashboardSnapshot(isDemoMode, user.id),
      generalAdminService.fetchExecutiveOverview(isDemoMode).catch(() => null),
      canReadDirectives
        ? generalAdminService.fetchDirectives(isDemoMode, user.id).catch(() => [] as AdminDirective[])
        : Promise.resolve([] as AdminDirective[]),
      canReadTasks
        ? generalAdminService.fetchTasks(isDemoMode).catch(() => [] as AdminTask[])
        : Promise.resolve([] as AdminTask[]),
    ])
      .then(([data, overviewData, directivesList, tasksList]) => {
        if (!active) return;
        setSnapshot(data);
        setAdminOverview(overviewData);
        setPendingAckDirectives(
          directivesList.filter(
            (d) =>
              d.status === 'published' &&
              d.requiresAcknowledgment &&
              !d.myAck?.acknowledgedAt,
          ),
        );
        setOpenTasks(
          tasksList.filter((t) => ['assigned', 'in_progress', 'submitted_review'].includes(t.status)),
        );
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'تعذر تحميل مؤشرات لوحة التحكم.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [canAccessPage, hasPermission, isDemoMode, user]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
            />
          ))}
        </div>
        <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
      </div>
    );
  }

  if (error || !snapshot) {
    return (
      <div className="rounded-xl border border-red-200 bg-white p-6 text-center dark:border-red-900/50 dark:bg-slate-900">
        <p className="text-sm font-semibold text-red-700 dark:text-red-400">تعذر تحميل لوحة التحكم</p>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{error}</p>
      </div>
    );
  }

  const isDemo = snapshot.dataSource === 'demo_illustrative';
  const sourceLabel = isDemo ? 'بيانات توضيحية تجريبية' : 'متصل بقاعدة البيانات';

  const kpiCards = [
    {
      label: 'إجمالي المصروفات',
      value: isDemo ? formatMoney(snapshot.totalExpenses) : 'غير مفعلة بعد',
      meta: isDemo ? 'نموذج توضيحي · دفتر الأستاذ' : 'المصدر: قيود الحسابات (غير مفعلة بعد)',
      icon: TrendingDown,
    },
    {
      label: 'إجمالي الإيرادات',
      value: isDemo ? formatMoney(snapshot.totalRevenues) : 'غير مفعلة بعد',
      meta: isDemo ? 'نموذج توضيحي · الإيرادات' : 'المصدر: قيود الحسابات (غير مفعلة بعد)',
      icon: TrendingUp,
    },
    {
      label: 'رصيد الصندوق',
      value: isDemo ? formatMoney(snapshot.treasuryBalance) : 'غير مفعلة بعد',
      meta: isDemo ? 'نموذج توضيحي · الخزينة' : 'المصدر: حسابات الخزينة (غير مفعلة بعد)',
      icon: Wallet,
    },
    {
      label: 'الطلبات المعلقة',
      value: snapshot.pendingRequestsCount.toLocaleString('en-US'),
      meta: isDemo ? 'نموذج توضيحي · سجل الاعتمادات' : 'المصدر: سجل طلبات الاعتماد',
      icon: Clock,
    },
  ];

  const operationalCards = [
    {
      label: 'عدد الأصناف بالمخازن',
      value:
        snapshot.totalItemsCount !== null
          ? snapshot.totalItemsCount.toLocaleString('en-US')
          : 'غير متاح حالياً',
      meta: isDemo ? 'نموذج توضيحي · بطاقات الأصناف' : 'المصدر: دليل الأصناف',
      icon: Package,
      target: (canAccessPage('inventory_catalog') ? 'inventory_catalog' : 'warehouses') as PageKey,
    },
    {
      label: 'تنبيهات المخزون',
      value:
        snapshot.lowStockAlertsCount !== null
          ? `${snapshot.lowStockAlertsCount.toLocaleString('en-US')} أصناف`
          : 'لا توجد تنبيهات مسجلة',
      meta: isDemo ? 'نموذج توضيحي · دون الحد الأدنى' : 'المصدر: أرصدة المخازن والتنبيهات',
      icon: AlertTriangle,
      target: (canAccessPage('inventory_balances') ? 'inventory_balances' : 'warehouses') as PageKey,
    },
    {
      label: 'حالة المحروقات',
      value: snapshot.fuelStatusLabel,
      meta: isDemo ? 'نموذج توضيحي · خزانات الوقود' : 'المصدر: قراءات خزانات المحروقات',
      icon: Fuel,
      target: (canAccessPage('fuel_dashboard') ? 'fuel_dashboard' : 'fuel') as PageKey,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            مرحباً، {user?.fullName}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {ROLE_LABELS[user?.roleCode || 'admin']} · {snapshot.sourceNote}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {canAccessPage('admin_dashboard') ? (
            <button
              type="button"
              onClick={() => onNavigate('admin_dashboard')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100/70 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300"
            >
              <Building2 className="h-3.5 w-3.5" />
              <span>لوحة الإدارة العامة</span>
            </button>
          ) : null}
          <span className="whitespace-nowrap text-xs font-medium text-teal-700 dark:text-teal-400">
            مصدر المؤشرات: {sourceLabel}
          </span>
        </div>
      </div>

      <section aria-label="المؤشرات المالية والاعتمادات" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="text-xs font-medium">{card.label}</span>
                <Icon className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              </div>
              <p className="mt-3 tabular-nums text-xl font-bold text-slate-900 dark:text-slate-100">
                {card.value}
              </p>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">{card.meta}</p>
            </div>
          );
        })}
      </section>

      <section aria-label="المؤشرات التشغيلية" className="grid gap-4 md:grid-cols-3">
        {operationalCards.map((card) => {
          const Icon = card.icon;
          const allowed = canAccessPage(card.target);
          return (
            <div
              key={card.label}
              className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{card.label}</p>
                <p className="mt-2 tabular-nums text-base font-bold text-slate-900 dark:text-slate-100">
                  {card.value}
                </p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{card.meta}</p>
              </div>
              <div className="flex flex-col items-end gap-3">
                <Icon className="h-5 w-5 text-slate-400 dark:text-slate-500" />
                {allowed ? (
                  <button
                    type="button"
                    onClick={() => onNavigate(card.target)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 dark:text-teal-400"
                  >
                    <span>فتح القسم</span>
                    <ArrowUpLeft className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </section>

      <section
        aria-label="ملخص الإدارة العامة والمتابعة"
        className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                متابعة الإدارة العامة والالتزام
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ملخص الاعتمادات الموحدة المعلقة، القرارات المنتظرة للإقرار، والمهام الإدارية المفتوحة
              </p>
            </div>
          </div>

          {canAccessPage('admin_dashboard') ? (
            <button
              type="button"
              onClick={() => onNavigate('admin_dashboard')}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <span>فتح لوحة الإدارة العامة</span>
              <ArrowUpLeft className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {/* 1. Unified Pending Approvals */}
          <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
            <div>
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>الاعتمادات الموحدة المعلقة</span>
                <Clock className="h-4 w-4 text-amber-600" />
              </div>
              <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
                {(adminOverview?.pendingApprovalsCount ?? snapshot.pendingRequestsCount).toLocaleString('en-US')}
              </p>
              <p className="mt-1 tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                المتأخرة عن المهلة:{' '}
                <span
                  className={
                    (adminOverview?.overdueApprovalsCount ?? 0) > 0
                      ? 'font-semibold text-red-600 dark:text-red-400'
                      : ''
                  }
                >
                  {(adminOverview?.overdueApprovalsCount ?? 0).toLocaleString('en-US')}
                </span>
              </p>
            </div>
            {canAccessPage('admin_dashboard') ? (
              <button
                type="button"
                onClick={() => onNavigate('admin_dashboard')}
                className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
              >
                <span>مراجعة طابور الاعتمادات</span>
                <ArrowUpLeft className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          {/* 2. Directives Waiting Acknowledgment */}
          <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
            <div>
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>قرارات تنتظر الإقرار بالاطلاع</span>
                <ScrollText className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              </div>
              <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
                {pendingAckDirectives.length.toLocaleString('en-US')}
              </p>
              {pendingAckDirectives.length > 0 ? (
                <ul className="mt-2 space-y-1">
                  {pendingAckDirectives.slice(0, 2).map((d) => (
                    <li key={d.id} className="truncate text-[11px] text-slate-700 dark:text-slate-300">
                      {canAccessPage('admin_directives') ? (
                        <button
                          type="button"
                          onClick={() => onNavigate('admin_directives', {docId: d.id})}
                          className="truncate text-right font-medium text-teal-700 hover:underline dark:text-teal-400"
                        >
                          {d.directiveNumber} — {d.title}
                        </button>
                      ) : (
                        <span>
                          {d.directiveNumber} — {d.title}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  لا توجد قرارات معلقة لإقرارك حالياً
                </p>
              )}
            </div>
            {canAccessPage('admin_directives') ? (
              <button
                type="button"
                onClick={() => onNavigate('admin_directives')}
                className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
              >
                <span>عرض القرارات والتعاميم</span>
                <ArrowUpLeft className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          {/* 3. Open Administrative Tasks */}
          <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
            <div>
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>المهام الإدارية المفتوحة</span>
                <CheckSquare className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              </div>
              <p className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
                {(openTasks.length || adminOverview?.openTasksCount || 0).toLocaleString('en-US')}
              </p>
              {openTasks.length > 0 ? (
                <ul className="mt-2 space-y-1">
                  {openTasks.slice(0, 2).map((task) => (
                    <li
                      key={task.id}
                      className="flex items-center justify-between gap-2 text-[11px] text-slate-700 dark:text-slate-300"
                    >
                      <span className="truncate font-medium">{task.title}</span>
                      <span className="shrink-0 tabular-nums text-slate-500">{task.progressPercent}%</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                  متأخرة عن الاستحقاق:{' '}
                  {(adminOverview?.overdueTasksCount ?? 0).toLocaleString('en-US')}
                </p>
              )}
            </div>
            {canAccessPage('admin_tasks') ? (
              <button
                type="button"
                onClick={() => onNavigate('admin_tasks')}
                className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
              >
                <span>متابعة المهام والتكليفات</span>
                <ArrowUpLeft className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                المصروفات والإيرادات
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                مقارنة التدفقات المالية الشهرية على مستوى المنشأة
              </p>
            </div>
            {canAccessPage('accounting') ? (
              <button
                type="button"
                onClick={() => onNavigate('accounting')}
                className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
              >
                بوابة الحسابات
              </button>
            ) : null}
          </div>
          <FinanceBarChart series={snapshot.monthlySeries} isDemoData={isDemo} />
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">آخر الإشعارات</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
            >
              عرض الكل
            </button>
          </div>

          {snapshot.recentNotifications.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد إشعارات مسجلة في حسابك حالياً.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {snapshot.recentNotifications.map((item) => (
                <li key={item.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{item.title}</p>
                    <StatusLabel
                      tone={item.isRead ? 'neutral' : 'warning'}
                      label={item.isRead ? 'مقروء' : 'جديد'}
                    />
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">{item.body}</p>
                  <p className="mt-1.5 font-mono text-[11px] text-slate-400">
                    {new Date(item.createdAt).toLocaleDateString('ar-SA')}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">أحدث العمليات والطلبات</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                آخر الطلبات المرتبطة بالأقسام ومسار الاعتمادات الموحد
              </p>
            </div>
          </div>
          {canAccessPage('audit_logs') ? (
            <button
              type="button"
              onClick={() => onNavigate('audit_logs')}
              className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
            >
              الانتقال إلى سجل التدقيق
            </button>
          ) : null}
        </div>

        {snapshot.recentApprovals.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            لا توجد طلبات أو عمليات مسجلة في جدول الاعتمادات حتى الآن.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2.5 pr-2 pl-4">المرجع</th>
                  <th className="px-4 py-2.5">القسم</th>
                  <th className="px-4 py-2.5">البيان</th>
                  <th className="px-4 py-2.5">مقدم الطلب</th>
                  <th className="px-4 py-2.5">القيمة</th>
                  <th className="py-2.5 pr-4 pl-2">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {snapshot.recentApprovals.map((req) => (
                  <tr key={req.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-2 pl-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                      {req.requestNumber}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-700 dark:text-slate-300">
                      {DEPARTMENTS_CATALOG[req.departmentCode]?.nameAr || req.departmentCode}
                    </td>
                    <td className="px-4 py-2.5 text-xs font-medium text-slate-900 dark:text-slate-100">
                      {req.title}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-400">
                      {req.requestedByName}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-xs text-slate-700 dark:text-slate-300">
                      {req.amount !== null ? `${req.amount.toLocaleString('en-US')} ر.س` : '—'}
                    </td>
                    <td className="py-2.5 pr-4 pl-2">
                      <StatusLabel
                        tone={
                          req.status === 'approved'
                            ? 'success'
                            : req.status === 'rejected'
                              ? 'error'
                              : 'warning'
                        }
                        label={
                          req.status === 'approved'
                            ? 'معتمد'
                            : req.status === 'rejected'
                              ? 'مرفوض'
                              : 'معلق'
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
