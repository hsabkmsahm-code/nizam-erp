import {
  ArrowLeftRight,
  ArrowRightLeft,
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  Briefcase,
  Building2,
  Calculator,
  CalendarRange,
  ChefHat,
  ClipboardCheck,
  ClipboardList,
  Droplets,
  FileSpreadsheet,
  FileText,
  FolderTree,
  Fuel,
  Gauge,
  GraduationCap,
  Home,
  Layers,
  LayoutDashboard,
  ListChecks,
  Mail,
  MailCheck,
  Network,
  PackageCheck,
  PackageMinus,
  PackageSearch,
  RefreshCw,
  RotateCcw,
  Ruler,
  Scale,
  ScrollText,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sprout,
  Trash2,
  Truck,
  UserCheck,
  Users,
  UtensilsCrossed,
  Warehouse,
} from 'lucide-react';
import type {PageKey} from '@/src/types/erp';

export function PageIcon({pageKey, className = 'h-4 w-4'}: {pageKey: PageKey; className?: string}) {
  switch (pageKey) {
    case 'dashboard':
      return <LayoutDashboard className={className} />;
    case 'admin_dashboard':
      return <Building2 className={className} />;
    case 'admin_org_structure':
      return <Network className={className} />;
    case 'admin_directives':
      return <ScrollText className={className} />;
    case 'admin_correspondence':
      return <MailCheck className={className} />;
    case 'admin_tasks':
      return <ListChecks className={className} />;
    case 'admin_reports':
      return <BarChart3 className={className} />;
    case 'inventory_balances':
      return <PackageSearch className={className} />;
    case 'inventory_catalog':
      return <Boxes className={className} />;
    case 'stock_receipts':
      return <ClipboardCheck className={className} />;
    case 'stock_issues':
      return <PackageMinus className={className} />;
    case 'stock_transfers':
      return <ArrowRightLeft className={className} />;
    case 'stock_counts':
      return <ClipboardList className={className} />;
    case 'stock_movements':
      return <ArrowLeftRight className={className} />;
    case 'missions_dashboard':
      return <Shield className={className} />;
    case 'missions_courses':
      return <GraduationCap className={className} />;
    case 'missions_trainees':
      return <UserCheck className={className} />;
    case 'missions_catalog':
      return <Boxes className={className} />;
    case 'missions_deliveries':
      return <PackageCheck className={className} />;
    case 'missions_exchanges':
      return <RefreshCw className={className} />;
    case 'missions_returns':
      return <RotateCcw className={className} />;
    case 'missions_damage_loss':
      return <ShieldAlert className={className} />;
    case 'missions_reports':
      return <BarChart3 className={className} />;
    case 'catering_dashboard':
      return <UtensilsCrossed className={className} />;
    case 'catering_catalog_plans':
      return <ClipboardList className={className} />;
    case 'catering_requests':
      return <FileText className={className} />;
    case 'catering_consumption':
      return <ChefHat className={className} />;
    case 'catering_reports':
      return <BarChart3 className={className} />;
    case 'vegetables_dashboard':
      return <Sprout className={className} />;
    case 'vegetables_intakes':
      return <ClipboardCheck className={className} />;
    case 'vegetables_distributions':
      return <PackageCheck className={className} />;
    case 'vegetables_spoilage':
      return <Trash2 className={className} />;
    case 'vegetables_reports':
      return <BarChart3 className={className} />;
    case 'fuel_dashboard':
      return <Fuel className={className} />;
    case 'fuel_tanks_consumers':
      return <Gauge className={className} />;
    case 'fuel_tanker_receipts':
      return <Truck className={className} />;
    case 'fuel_dispensing':
      return <Droplets className={className} />;
    case 'fuel_dip_logs':
      return <Ruler className={className} />;
    case 'fuel_reports':
      return <BarChart3 className={className} />;
    case 'accounting_dashboard':
      return <Calculator className={className} />;
    case 'chart_of_accounts':
      return <FolderTree className={className} />;
    case 'journal_entries':
      return <FileText className={className} />;
    case 'fiscal_periods':
      return <CalendarRange className={className} />;
    case 'cost_centers':
      return <Layers className={className} />;
    case 'trial_balance':
      return <Scale className={className} />;
    case 'general_ledger':
      return <BookOpen className={className} />;
    case 'account_statement':
      return <FileSpreadsheet className={className} />;
    case 'general_admin':
      return <Building2 className={className} />;
    case 'accounting':
      return <Calculator className={className} />;
    case 'warehouses':
      return <Warehouse className={className} />;
    case 'missions':
      return <Briefcase className={className} />;
    case 'catering':
      return <UtensilsCrossed className={className} />;
    case 'housing':
      return <Home className={className} />;
    case 'vegetables':
      return <Sprout className={className} />;
    case 'fuel':
      return <Fuel className={className} />;
    case 'reports':
      return <BarChart3 className={className} />;
    case 'notifications':
      return <Bell className={className} />;
    case 'messages':
      return <Mail className={className} />;
    case 'users':
      return <Users className={className} />;
    case 'audit_logs':
      return <ShieldCheck className={className} />;
    case 'settings':
      return <Settings className={className} />;
    default:
      return <ClipboardList className={className} />;
  }
}
