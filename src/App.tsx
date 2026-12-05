import {AlertTriangle, ShieldAlert} from 'lucide-react';
import {useEffect, useState} from 'react';
import {Sidebar} from '@/src/components/layout/Sidebar';
import {Topbar} from '@/src/components/layout/Topbar';
import {AuthProvider, useAuth} from '@/src/contexts/AuthContext';
import {ThemeProvider} from '@/src/contexts/ThemeContext';
import {ToastProvider} from '@/src/contexts/ToastContext';
import {AuditLogsPage} from '@/src/pages/AuditLogsPage';
import {DashboardPage} from '@/src/pages/DashboardPage';
import {DepartmentWorkspacePage} from '@/src/pages/DepartmentWorkspacePage';
import {LoginPage} from '@/src/pages/LoginPage';
import {MessagesPage} from '@/src/pages/MessagesPage';
import {NotificationsPage} from '@/src/pages/NotificationsPage';
import {ReportsPage} from '@/src/pages/ReportsPage';
import {SettingsPage} from '@/src/pages/SettingsPage';
import {UsersPage} from '@/src/pages/UsersPage';
import {AccountStatementPage} from '@/src/pages/accounting/AccountStatementPage';
import {AccountingDashboardPage} from '@/src/pages/accounting/AccountingDashboardPage';
import {ChartOfAccountsPage} from '@/src/pages/accounting/ChartOfAccountsPage';
import {CostCentersPage} from '@/src/pages/accounting/CostCentersPage';
import {FiscalPeriodsPage} from '@/src/pages/accounting/FiscalPeriodsPage';
import {GeneralLedgerPage} from '@/src/pages/accounting/GeneralLedgerPage';
import {JournalEntriesPage} from '@/src/pages/accounting/JournalEntriesPage';
import {TrialBalancePage} from '@/src/pages/accounting/TrialBalancePage';
import {InventoryBalancesPage} from '@/src/pages/inventory/InventoryBalancesPage';
import {InventoryCatalogPage} from '@/src/pages/inventory/InventoryCatalogPage';
import {StockCountsPage} from '@/src/pages/inventory/StockCountsPage';
import {StockIssuesPage} from '@/src/pages/inventory/StockIssuesPage';
import {StockMovementsPage} from '@/src/pages/inventory/StockMovementsPage';
import {StockReceiptsPage} from '@/src/pages/inventory/StockReceiptsPage';
import {StockTransfersPage} from '@/src/pages/inventory/StockTransfersPage';
import {KitDamageLossPage} from '@/src/pages/missions/KitDamageLossPage';
import {KitDeliveriesPage} from '@/src/pages/missions/KitDeliveriesPage';
import {KitExchangesPage} from '@/src/pages/missions/KitExchangesPage';
import {KitReturnsPage} from '@/src/pages/missions/KitReturnsPage';
import {MissionsCatalogPlansPage} from '@/src/pages/missions/MissionsCatalogPlansPage';
import {MissionsDashboardPage} from '@/src/pages/missions/MissionsDashboardPage';
import {MissionsReportsPage} from '@/src/pages/missions/MissionsReportsPage';
import {TraineesCustodyPage} from '@/src/pages/missions/TraineesCustodyPage';
import {TrainingCoursesPage} from '@/src/pages/missions/TrainingCoursesPage';
import {CateringCatalogPlansPage} from '@/src/pages/catering/CateringCatalogPlansPage';
import {CateringConsumptionPage} from '@/src/pages/catering/CateringConsumptionPage';
import {CateringDashboardPage} from '@/src/pages/catering/CateringDashboardPage';
import {CateringReportsPage} from '@/src/pages/catering/CateringReportsPage';
import {CateringSupplyRequestsPage} from '@/src/pages/catering/CateringSupplyRequestsPage';
import {ProduceDistributionsPage} from '@/src/pages/vegetables/ProduceDistributionsPage';
import {ProduceIntakesPage} from '@/src/pages/vegetables/ProduceIntakesPage';
import {ProduceReportsPage} from '@/src/pages/vegetables/ProduceReportsPage';
import {ProduceSpoilagePage} from '@/src/pages/vegetables/ProduceSpoilagePage';
import {VegetablesDashboardPage} from '@/src/pages/vegetables/VegetablesDashboardPage';
import {FuelDashboardPage} from '@/src/pages/fuel/FuelDashboardPage';
import {FuelDipLogsPage} from '@/src/pages/fuel/FuelDipLogsPage';
import {FuelDispensingPage} from '@/src/pages/fuel/FuelDispensingPage';
import {FuelReportsPage} from '@/src/pages/fuel/FuelReportsPage';
import {FuelTankerReceiptsPage} from '@/src/pages/fuel/FuelTankerReceiptsPage';
import {FuelTanksAndConsumersPage} from '@/src/pages/fuel/FuelTanksAndConsumersPage';
import {AdminCorrespondencePage} from '@/src/pages/admin/AdminCorrespondencePage';
import {AdminDirectivesPage} from '@/src/pages/admin/AdminDirectivesPage';
import {AdminExecutiveDashboardPage} from '@/src/pages/admin/AdminExecutiveDashboardPage';
import {AdminOrgStructurePage} from '@/src/pages/admin/AdminOrgStructurePage';
import {AdminPerformanceReportsPage} from '@/src/pages/admin/AdminPerformanceReportsPage';
import {AdminTasksPage} from '@/src/pages/admin/AdminTasksPage';
import {erpDataService} from '@/src/services/erpDataService';
import type {DepartmentCode, PageKey} from '@/src/types/erp';

const DEPARTMENT_PAGE_KEYS = new Set<DepartmentCode>([
  'general_admin',
  'accounting',
  'warehouses',
  'missions',
  'catering',
  'housing',
  'vegetables',
  'fuel',
]);

function ErpWorkspace() {
  const {user, isLoading, isDemoMode, canAccessPage} = useAuth();
  const [activePage, setActivePage] = useState<PageKey>('dashboard');
  const [pendingAdminDoc, setPendingAdminDoc] = useState<{page: PageKey; docId: string} | null>(
    null,
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);

  const handleNavigate = (page: PageKey, docRef?: {docId?: string}) => {
    setActivePage(page);
    setPendingAdminDoc(docRef?.docId ? {page, docId: docRef.docId} : null);
  };

  useEffect(() => {
    if (!user) return;
    let active = true;
    Promise.all([
      erpDataService.fetchNotifications(isDemoMode, user.id).catch(() => []),
      erpDataService.fetchMessages(isDemoMode, user.id).catch(() => []),
    ]).then(([notifs, msgs]) => {
      if (!active) return;
      setUnreadNotifications(notifs.filter((n) => !n.isRead).length);
      setUnreadMessages(msgs.filter((m) => m.recipientId === user.id && !m.isRead).length);
    });
    return () => {
      active = false;
    };
  }, [isDemoMode, user]);

  useEffect(() => {
    if (user && !canAccessPage(activePage)) {
      setActivePage('dashboard');
    }
  }, [activePage, canAccessPage, user]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-700 dark:bg-slate-950 dark:text-slate-300">
        <div className="text-center">
          <div className="mx-auto h-9 w-9 animate-spin rounded-full border-2 border-slate-300 border-t-teal-700 dark:border-slate-700 dark:border-t-teal-400" />
          <p className="mt-3 text-sm font-medium">جارٍ التحقق من جلسة العمل...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const renderPage = () => {
    if (!canAccessPage(activePage)) {
      return (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-16 text-center dark:border-slate-800 dark:bg-slate-900">
          <ShieldAlert className="h-10 w-10 text-red-600 dark:text-red-400" />
          <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
            لا تملك صلاحية الوصول إلى هذه الصفحة
          </h2>
          <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            يتم فرض صلاحيات الوصول حسب الدور الوظيفي على مستوى الخادم وقاعدة البيانات.
          </p>
          <button
            type="button"
            onClick={() => setActivePage('dashboard')}
            className="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            العودة إلى لوحة التحكم
          </button>
        </div>
      );
    }

    if (activePage === 'dashboard') {
      return <DashboardPage onNavigate={handleNavigate} />;
    }
    if (activePage === 'admin_dashboard') {
      return <AdminExecutiveDashboardPage onNavigate={handleNavigate} />;
    }
    if (activePage === 'admin_org_structure') {
      return <AdminOrgStructurePage />;
    }
    if (activePage === 'admin_directives') {
      return (
        <AdminDirectivesPage
          initialDocId={pendingAdminDoc?.page === 'admin_directives' ? pendingAdminDoc.docId : null}
          onClearInitialDoc={() => setPendingAdminDoc(null)}
        />
      );
    }
    if (activePage === 'admin_correspondence') {
      return (
        <AdminCorrespondencePage
          initialDocId={
            pendingAdminDoc?.page === 'admin_correspondence' ? pendingAdminDoc.docId : null
          }
          onClearInitialDoc={() => setPendingAdminDoc(null)}
        />
      );
    }
    if (activePage === 'admin_tasks') {
      return <AdminTasksPage onNavigate={handleNavigate} />;
    }
    if (activePage === 'admin_reports') {
      return <AdminPerformanceReportsPage />;
    }
    if (activePage === 'inventory_balances') {
      return <InventoryBalancesPage onNavigate={setActivePage} />;
    }
    if (activePage === 'inventory_catalog') {
      return <InventoryCatalogPage />;
    }
    if (activePage === 'stock_receipts') {
      return <StockReceiptsPage />;
    }
    if (activePage === 'stock_issues') {
      return <StockIssuesPage />;
    }
    if (activePage === 'stock_transfers') {
      return <StockTransfersPage />;
    }
    if (activePage === 'stock_counts') {
      return <StockCountsPage />;
    }
    if (activePage === 'stock_movements') {
      return <StockMovementsPage />;
    }
    if (activePage === 'missions_dashboard') {
      return <MissionsDashboardPage onNavigate={setActivePage} />;
    }
    if (activePage === 'missions_courses') {
      return <TrainingCoursesPage />;
    }
    if (activePage === 'missions_trainees') {
      return <TraineesCustodyPage />;
    }
    if (activePage === 'missions_catalog') {
      return <MissionsCatalogPlansPage />;
    }
    if (activePage === 'missions_deliveries') {
      return <KitDeliveriesPage />;
    }
    if (activePage === 'missions_exchanges') {
      return <KitExchangesPage />;
    }
    if (activePage === 'missions_returns') {
      return <KitReturnsPage />;
    }
    if (activePage === 'missions_damage_loss') {
      return <KitDamageLossPage />;
    }
    if (activePage === 'missions_reports') {
      return <MissionsReportsPage />;
    }
    if (activePage === 'catering_dashboard') {
      return <CateringDashboardPage onNavigate={setActivePage} />;
    }
    if (activePage === 'catering_catalog_plans') {
      return <CateringCatalogPlansPage />;
    }
    if (activePage === 'catering_requests') {
      return <CateringSupplyRequestsPage />;
    }
    if (activePage === 'catering_consumption') {
      return <CateringConsumptionPage />;
    }
    if (activePage === 'catering_reports') {
      return <CateringReportsPage />;
    }
    if (activePage === 'vegetables_dashboard') {
      return <VegetablesDashboardPage onNavigate={setActivePage} />;
    }
    if (activePage === 'vegetables_intakes') {
      return <ProduceIntakesPage />;
    }
    if (activePage === 'vegetables_distributions') {
      return <ProduceDistributionsPage />;
    }
    if (activePage === 'vegetables_spoilage') {
      return <ProduceSpoilagePage />;
    }
    if (activePage === 'vegetables_reports') {
      return <ProduceReportsPage />;
    }
    if (activePage === 'fuel_dashboard') {
      return <FuelDashboardPage onNavigate={setActivePage} />;
    }
    if (activePage === 'fuel_tanks_consumers') {
      return <FuelTanksAndConsumersPage />;
    }
    if (activePage === 'fuel_tanker_receipts') {
      return <FuelTankerReceiptsPage />;
    }
    if (activePage === 'fuel_dispensing') {
      return <FuelDispensingPage />;
    }
    if (activePage === 'fuel_dip_logs') {
      return <FuelDipLogsPage />;
    }
    if (activePage === 'fuel_reports') {
      return <FuelReportsPage />;
    }
    if (activePage === 'accounting_dashboard') {
      return <AccountingDashboardPage onNavigate={setActivePage} />;
    }
    if (activePage === 'chart_of_accounts') {
      return <ChartOfAccountsPage />;
    }
    if (activePage === 'journal_entries') {
      return <JournalEntriesPage />;
    }
    if (activePage === 'fiscal_periods') {
      return <FiscalPeriodsPage />;
    }
    if (activePage === 'cost_centers') {
      return <CostCentersPage />;
    }
    if (activePage === 'trial_balance') {
      return <TrialBalancePage />;
    }
    if (activePage === 'general_ledger') {
      return <GeneralLedgerPage />;
    }
    if (activePage === 'account_statement') {
      return <AccountStatementPage />;
    }
    if (DEPARTMENT_PAGE_KEYS.has(activePage as DepartmentCode)) {
      return (
        <DepartmentWorkspacePage
          departmentCode={activePage as DepartmentCode}
          onNavigate={setActivePage}
        />
      );
    }
    if (activePage === 'notifications') {
      return (
        <NotificationsPage
          onNavigate={setActivePage}
          onUnreadCountChange={setUnreadNotifications}
        />
      );
    }
    if (activePage === 'messages') {
      return <MessagesPage onUnreadCountChange={setUnreadMessages} />;
    }
    if (activePage === 'reports') {
      return <ReportsPage onNavigate={setActivePage} />;
    }
    if (activePage === 'users') {
      return <UsersPage onNavigate={setActivePage} />;
    }
    if (activePage === 'audit_logs') {
      return <AuditLogsPage />;
    }
    if (activePage === 'settings') {
      return <SettingsPage />;
    }
    return <DashboardPage onNavigate={handleNavigate} />;
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Sidebar
        activePage={activePage}
        onNavigate={setActivePage}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        unreadNotificationsCount={unreadNotifications}
        unreadMessagesCount={unreadMessages}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          activePage={activePage}
          onNavigate={setActivePage}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          unreadNotificationsCount={unreadNotifications}
        />

        {isDemoMode ? (
          <div className="border-b border-amber-200 bg-amber-50/90 px-4 py-2 text-xs text-amber-900 sm:px-6 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-medium">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  وضع المعاينة التجريبي: جميع الأرصدة والأرقام الظاهرة بيانات توضيحية وليست بيانات مالية أو مخزنية فعلية.
                </span>
              </span>
              <button
                type="button"
                onClick={() => setActivePage('settings')}
                className="font-semibold underline hover:opacity-80"
              >
                إعدادات النظام والربط
              </button>
            </div>
          </div>
        ) : null}

        <main className="mx-auto w-full min-w-0 max-w-[1440px] flex-1 overflow-x-hidden p-4 sm:p-6">
          {renderPage()}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <ErpWorkspace />
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
