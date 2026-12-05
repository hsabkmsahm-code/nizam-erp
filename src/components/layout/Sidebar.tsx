import {ChevronDown, ChevronLeft, ChevronRight, X} from 'lucide-react';
import {useEffect, useMemo, useRef, useState} from 'react';
import {PageIcon} from '@/src/components/layout/ErpIcons';
import {NAVIGATION_ITEMS, type NavItemConfig} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import type {PageKey} from '@/src/types/erp';

type SidebarGroupKey = Exclude<NavItemConfig['group'], 'departments'>;

interface SidebarProps {
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  unreadNotificationsCount: number;
  unreadMessagesCount: number;
}

const SIDEBAR_GROUPS: {key: SidebarGroupKey; title: string}[] = [
  {key: 'main', title: 'المركز التنفيذي'},
  {key: 'general_admin', title: 'الإدارة العامة'},
  {key: 'inventory', title: 'المخازن والعمليات المخزنية'},
  {key: 'missions', title: 'المهمات والتجهيزات العسكرية'},
  {key: 'catering', title: 'التموين الغذائي'},
  {key: 'vegetables', title: 'الخضار والفواكه'},
  {key: 'fuel', title: 'إدارة المحروقات'},
  {key: 'accounting', title: 'الحسابات'},
  {key: 'system', title: 'الحوكمة والتقارير'},
];

const WORKSPACE_TO_GROUP_MAP: Partial<Record<PageKey, SidebarGroupKey>> = {
  general_admin: 'general_admin',
  accounting: 'accounting',
  warehouses: 'inventory',
  missions: 'missions',
  catering: 'catering',
  vegetables: 'vegetables',
  fuel: 'fuel',
};

function resolveGroupForPage(pageKey: PageKey): SidebarGroupKey {
  const mappedWorkspace = WORKSPACE_TO_GROUP_MAP[pageKey];
  if (mappedWorkspace) return mappedWorkspace;
  const nav = NAVIGATION_ITEMS.find((item) => item.key === pageKey && !item.hiddenInSidebar);
  if (nav && nav.group !== 'departments') {
    return nav.group;
  }
  return 'main';
}

function buildInitialOpenGroups(activeGroup: SidebarGroupKey): Record<SidebarGroupKey, boolean> {
  return {
    main: activeGroup === 'main',
    general_admin: activeGroup === 'general_admin',
    inventory: activeGroup === 'inventory',
    missions: activeGroup === 'missions',
    catering: activeGroup === 'catering',
    vegetables: activeGroup === 'vegetables',
    fuel: activeGroup === 'fuel',
    accounting: activeGroup === 'accounting',
    system: activeGroup === 'system',
  };
}

export function Sidebar({
  activePage,
  onNavigate,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  unreadNotificationsCount,
  unreadMessagesCount,
}: SidebarProps) {
  const {canAccessPage} = useAuth();

  const activeGroup = useMemo(() => resolveGroupForPage(activePage), [activePage]);
  const [openGroups, setOpenGroups] = useState<Record<SidebarGroupKey, boolean>>(() =>
    buildInitialOpenGroups(activeGroup),
  );
  const prevMobileOpenRef = useRef(mobileOpen);

  useEffect(() => {
    setOpenGroups((prev) => (prev[activeGroup] ? prev : {...prev, [activeGroup]: true}));
  }, [activeGroup]);

  useEffect(() => {
    if (mobileOpen && !prevMobileOpenRef.current) {
      setOpenGroups(buildInitialOpenGroups(activeGroup));
    }
    prevMobileOpenRef.current = mobileOpen;
  }, [activeGroup, mobileOpen]);

  const visibleItems = useMemo(
    () => NAVIGATION_ITEMS.filter((item) => !item.hiddenInSidebar && canAccessPage(item.key)),
    [canAccessPage],
  );

  const toggleGroup = (groupKey: SidebarGroupKey) => {
    setOpenGroups((prev) => ({
      ...prev,
      [groupKey]: !prev[groupKey],
    }));
  };

  const handleSelect = (pageKey: PageKey) => {
    onNavigate(pageKey);
    onCloseMobile();
  };

  const navBody = (isMobileDrawer: boolean) => {
    const isCompact = collapsed && !isMobileDrawer;
    return (
      <div className="flex h-full flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-sm font-bold text-white dark:bg-teal-600">
              ن
            </div>
            {!isCompact ? (
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">Nizam ERP</p>
                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  الإدارة والمحاسبة المتكامل
                </p>
              </div>
            ) : null}
          </div>

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              aria-label="إغلاق القائمة"
            >
              <X className="h-5 w-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              className="hidden rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:inline-flex dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              aria-label={collapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'}
              title={collapsed ? 'توسيع القائمة' : 'طي القائمة'}
            >
              {collapsed ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
          )}
        </div>

        <nav className="flex-1 space-y-1.5 overflow-y-auto px-3 py-3" aria-label="التنقل الرئيسي">
          {SIDEBAR_GROUPS.map((grp) => {
            const items = visibleItems.filter((item) => item.group === grp.key);
            if (items.length === 0) return null;

            const hasActiveItem = items.some((item) => item.key === activePage);
            const isOpen = isCompact ? true : Boolean(openGroups[grp.key]);
            const panelId = `sidebar-group-${isMobileDrawer ? 'mobile' : 'desktop'}-${grp.key}`;

            return (
              <div key={grp.key} className={isCompact ? 'py-1' : 'rounded-lg'}>
                {!isCompact ? (
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => toggleGroup(grp.key)}
                    className={`flex min-h-[38px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-right text-xs font-semibold transition-colors ${
                      hasActiveItem
                        ? 'bg-teal-50/70 text-teal-800 dark:bg-teal-950/40 dark:text-teal-300'
                        : 'text-slate-500 hover:bg-slate-100/80 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200'
                    }`}
                  >
                    <span className="truncate">{grp.title}</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : 'rotate-0'
                      }`}
                    />
                  </button>
                ) : (
                  <div className="mx-2 mb-2 border-t border-slate-100 first:hidden dark:border-slate-800" />
                )}

                <div
                  id={panelId}
                  className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                    isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    <ul className={`space-y-0.5 ${!isCompact ? 'pt-1 pb-1.5 pr-1' : ''}`}>
                      {items.map((item) => {
                        const isActive = activePage === item.key;
                        const badgeCount =
                          item.key === 'notifications'
                            ? unreadNotificationsCount
                            : item.key === 'messages'
                              ? unreadMessagesCount
                              : 0;

                        return (
                          <li key={item.key}>
                            <button
                              type="button"
                              onClick={() => handleSelect(item.key)}
                              tabIndex={isOpen ? 0 : -1}
                              title={isCompact ? item.label : undefined}
                              className={`flex min-h-[38px] w-full items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
                                isActive
                                  ? 'bg-teal-50 text-teal-800 shadow-[inset_-3px_0_0_0_#0f766e] dark:bg-teal-950/60 dark:text-teal-300 dark:shadow-[inset_-3px_0_0_0_#2dd4bf]'
                                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                              } ${isCompact ? 'justify-center' : 'justify-between'}`}
                            >
                              <span className="flex min-w-0 items-center gap-2.5">
                                <PageIcon
                                  pageKey={item.key}
                                  className={`h-4 w-4 shrink-0 ${
                                    isActive
                                      ? 'text-teal-700 dark:text-teal-400'
                                      : 'text-slate-400 dark:text-slate-500'
                                  }`}
                                />
                                {!isCompact ? <span className="truncate">{item.label}</span> : null}
                              </span>

                              {!isCompact && badgeCount > 0 ? (
                                <span className="tabular-nums text-xs font-semibold text-teal-700 dark:text-teal-400">
                                  {badgeCount}
                                </span>
                              ) : null}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              </div>
            );
          })}
        </nav>
      </div>
    );
  };

  return (
    <>
      <aside
        className={`hidden shrink-0 transition-[width] duration-200 lg:block ${
          collapsed ? 'w-[76px]' : 'w-[264px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{navBody(false)}</div>
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-72 max-w-[85vw]">{navBody(true)}</aside>
        </div>
      ) : null}
    </>
  );
}
