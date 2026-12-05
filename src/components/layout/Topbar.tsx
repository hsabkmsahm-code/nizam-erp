import {Bell, LogOut, Menu, Moon, Search, Sun, User} from 'lucide-react';
import {useMemo, useState} from 'react';
import {NAVIGATION_ITEMS, PAGE_TITLES, ROLE_LABELS} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {useTheme} from '@/src/contexts/ThemeContext';
import {DEFAULT_ADMIN_AVATAR} from '@/src/services/demoData';
import type {PageKey, RoleCode} from '@/src/types/erp';

interface TopbarProps {
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  onOpenMobileMenu: () => void;
  unreadNotificationsCount: number;
}

export function Topbar({
  activePage,
  onNavigate,
  onOpenMobileMenu,
  unreadNotificationsCount,
}: TopbarProps) {
  const {user, isDemoMode, switchDemoRole, signOut, canAccessPage} = useAuth();
  const {theme, toggleTheme} = useTheme();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return NAVIGATION_ITEMS.filter(
      (item) =>
        !item.hiddenInSidebar &&
        canAccessPage(item.key) &&
        (item.label.toLowerCase().includes(q) || PAGE_TITLES[item.key].subtitle.toLowerCase().includes(q)),
    ).slice(0, 6);
  }, [canAccessPage, searchQuery]);

  const currentPageMeta = PAGE_TITLES[activePage];
  const avatarSrc = user?.avatarUrl || (user?.roleCode === 'admin' ? DEFAULT_ADMIN_AVATAR : null);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
      <div className="flex h-16 items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="فتح القائمة الجانبية"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-slate-800 dark:text-slate-200">Nizam ERP</span>
              <span aria-hidden="true">/</span>
              <span className="truncate">{currentPageMeta.title}</span>
            </div>
          </div>
        </div>

        <div className="relative hidden max-w-md flex-1 md:block">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onFocus={() => setSearchOpen(true)}
            onBlur={() => window.setTimeout(() => setSearchOpen(false), 160)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchOpen(true);
            }}
            placeholder="ابحث عن قسم، شاشة، أو تقرير..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-9 pl-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-teal-500"
          />

          {searchOpen && searchResults.length > 0 ? (
            <div className="absolute right-0 left-0 top-full z-40 mt-1.5 rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
              {searchResults.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onMouseDown={() => {
                    onNavigate(item.key);
                    setSearchQuery('');
                    setSearchOpen(false);
                  }}
                  className="flex w-full items-center justify-between px-3 py-2 text-right text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="font-medium">{item.label}</span>
                  <span className="text-xs text-slate-400">انتقال</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label={theme === 'dark' ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن'}
            title={theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن'}
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => onNavigate('notifications')}
            className="relative inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="الإشعارات"
          >
            <Bell className="h-4 w-4" />
            {unreadNotificationsCount > 0 ? (
              <span className="tabular-nums text-xs font-semibold text-teal-700 dark:text-teal-400">
                {unreadNotificationsCount}
              </span>
            ) : null}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white py-1 pr-1.5 pl-2.5 text-right transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
            >
              {avatarSrc ? (
                <img
                  src={avatarSrc}
                  alt={user?.fullName || 'صورة المستخدم'}
                  referrerPolicy="no-referrer"
                  className="h-7 w-7 rounded-md object-cover"
                />
              ) : (
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <User className="h-4 w-4" />
                </span>
              )}
              <div className="hidden text-right sm:block">
                <p className="max-w-[140px] truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {user?.fullName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {user ? ROLE_LABELS[user.roleCode] : ''}
                </p>
              </div>
            </button>

            {menuOpen ? (
              <div className="absolute left-0 top-full z-40 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                <div className="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{user?.fullName}</p>
                  <p className="truncate font-mono text-xs text-slate-500 dark:text-slate-400">
                    {user?.email}
                  </p>
                </div>

                {isDemoMode ? (
                  <div className="border-b border-slate-100 px-2 py-2 dark:border-slate-800">
                    <p className="mb-1.5 px-1 text-[11px] font-semibold text-slate-400">
                      معاينة صلاحيات الدور (وضع تجريبي)
                    </p>
                    <div className="space-y-1">
                      {(['admin', 'accountant', 'warehouse_manager'] as RoleCode[]).map((role) => (
                        <button
                          key={role}
                          type="button"
                          onClick={() => {
                            switchDemoRole(role);
                            setMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs ${
                            user?.roleCode === role
                              ? 'bg-teal-50 font-semibold text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                              : 'text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span>{ROLE_LABELS[role]}</span>
                          {user?.roleCode === role ? <span>نشط</span> : null}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void signOut();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>تسجيل الخروج</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
