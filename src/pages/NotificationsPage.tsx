import {Bell, Check, CheckCheck} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {FilterTabs} from '@/src/components/ui/FilterTabs';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {DEPARTMENTS_CATALOG} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {erpDataService} from '@/src/services/erpDataService';
import type {DepartmentCode, NotificationItem, PageKey} from '@/src/types/erp';

interface NotificationsPageProps {
  onNavigate: (page: PageKey) => void;
  onUnreadCountChange: (count: number) => void;
}

export function NotificationsPage({onNavigate, onUnreadCountChange}: NotificationsPageProps) {
  const {user, isDemoMode, canAccessPage} = useAuth();
  const {pushToast} = useToast();

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | NotificationItem['category']>('all');
  const [deptFilter, setDeptFilter] = useState<'all' | DepartmentCode>('all');
  const [markingAll, setMarkingAll] = useState(false);

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const list = await erpDataService.fetchNotifications(isDemoMode, user.id);
      setItems(list);
      onUnreadCountChange(list.filter((n) => !n.isRead).length);
    } catch (err) {
      setItems([]);
      setError(err instanceof Error ? err.message : 'تعذر تحميل الإشعارات.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode, onUnreadCountChange, user]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  const handleMarkRead = async (notificationId: string) => {
    try {
      await erpDataService.markNotificationRead(isDemoMode, notificationId);
      setItems((prev) => {
        const next = prev.map((n) =>
          n.id === notificationId ? {...n, isRead: true, readAt: new Date().toISOString()} : n,
        );
        onUnreadCountChange(next.filter((n) => !n.isRead).length);
        return next;
      });
      pushToast({type: 'success', title: 'تم تعليم الإشعار كمقروء'});
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تحديث الإشعار',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleMarkAllRead = async () => {
    setMarkingAll(true);
    try {
      await erpDataService.markAllNotificationsRead(isDemoMode);
      const nowIso = new Date().toISOString();
      setItems((prev) => prev.map((n) => (n.isRead ? n : {...n, isRead: true, readAt: nowIso})));
      onUnreadCountChange(0);
      pushToast({type: 'success', title: 'تم تعليم جميع الإشعارات كمقروءة'});
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تحديث الإشعارات',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setMarkingAll(false);
    }
  };

  const unreadCount = items.filter((n) => !n.isRead).length;
  const visible = items.filter((n) => {
    if (filter === 'unread' && n.isRead) return false;
    if (categoryFilter !== 'all' && n.category !== categoryFilter) return false;
    if (deptFilter !== 'all' && n.departmentCode !== deptFilter) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 lg:flex-row lg:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">مركز الإشعارات</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            متابعة التنبيهات الإدارية والقرارات والمراسلات والمهام ومؤشرات المخزون والمحروقات.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | NotificationItem['category'])}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="all">جميع التصنيفات</option>
            <option value="approval">اعتمادات</option>
            <option value="system">إداري / نظام</option>
            <option value="inventory">مخازن وإمداد</option>
            <option value="finance">مالي</option>
            <option value="security">أمني وصلاحيات</option>
          </select>

          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value as 'all' | DepartmentCode)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="all">جميع الأقسام</option>
            {Object.values(DEPARTMENTS_CATALOG).map((d) => (
              <option key={d.code} value={d.code}>
                {d.nameAr}
              </option>
            ))}
          </select>

          <FilterTabs<'all' | 'unread'>
            ariaLabel="تصفية الإشعارات"
            value={filter}
            onChange={setFilter}
            options={[
              {value: 'all', label: `الكل (${items.length})`},
              {value: 'unread', label: `غير مقروء (${unreadCount})`},
            ]}
          />

          {unreadCount > 0 ? (
            <button
              type="button"
              disabled={markingAll}
              onClick={() => void handleMarkAllRead()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-60 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              <span>{markingAll ? 'جارٍ التحديث...' : 'تعليم الكل كمقروء'}</span>
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {loading ? (
          <div className="space-y-3 p-5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <Bell className="h-8 w-8 text-slate-300 dark:text-slate-600" />
            <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              لا توجد إشعارات في هذا التصنيف
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              ستظهر هنا التنبيهات المرتبطة بحسابك عند ورودها من الأقسام أو الإدارة.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {visible.map((notif) => (
              <li
                key={notif.id}
                className={`flex flex-col justify-between gap-3 p-5 sm:flex-row sm:items-center ${
                  !notif.isRead ? 'bg-teal-50/30 dark:bg-teal-950/15' : ''
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <StatusLabel
                      tone={
                        notif.severity === 'warning'
                          ? 'warning'
                          : notif.severity === 'error'
                            ? 'error'
                            : notif.severity === 'success'
                              ? 'success'
                              : 'neutral'
                      }
                      label={notif.isRead ? 'مقروء' : 'غير مقروء'}
                    />
                    {notif.departmentCode ? (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        · {DEPARTMENTS_CATALOG[notif.departmentCode]?.nameAr}
                      </span>
                    ) : null}
                    <span className="font-mono text-[11px] text-slate-400">
                      · {new Date(notif.createdAt).toLocaleString('ar-SA')}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{notif.title}</p>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">{notif.body}</p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {notif.linkPath && canAccessPage(notif.linkPath) ? (
                    <button
                      type="button"
                      onClick={() => onNavigate(notif.linkPath!)}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      الانتقال للقسم
                    </button>
                  ) : null}
                  {!notif.isRead ? (
                    <button
                      type="button"
                      onClick={() => void handleMarkRead(notif.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>تمت القراءة</span>
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
