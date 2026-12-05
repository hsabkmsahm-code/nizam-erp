import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  Edit3,
  FolderPlus,
  FolderTree,
  Info,
  Plus,
  Power,
  Search,
  Sparkles,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {DEPARTMENTS_CATALOG} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {
  accountingService,
  isAccountingModuleUnavailableError,
  type SaveAccountInput,
} from '@/src/services/accountingService';
import type {
  AccountingSettings,
  AccountType,
  ChartAccount,
  DepartmentCode,
  NormalBalance,
} from '@/src/types/erp';
import {formatMoneyUnits} from '@/src/utils/money';

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  asset: 'الأصول',
  liability: 'الالتزامات',
  equity: 'حقوق الملكية',
  revenue: 'الإيرادات',
  expense: 'المصروفات',
};

const DEFAULT_NORMAL_BALANCE: Record<AccountType, NormalBalance> = {
  asset: 'debit',
  expense: 'debit',
  liability: 'credit',
  equity: 'credit',
  revenue: 'credit',
};

export function ChartOfAccountsPage() {
  const {isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [accounts, setAccounts] = useState<ChartAccount[]>([]);
  const [settings, setSettings] = useState<AccountingSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | AccountType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());

  const [modalOpen, setModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<ChartAccount | null>(null);
  const [templateConfirmOpen, setTemplateConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [code, setCode] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('asset');
  const [normalBalance, setNormalBalance] = useState<NormalBalance>('debit');
  const [parentId, setParentId] = useState<string>('');
  const [isGroup, setIsGroup] = useState(false);
  const [allowDirectPosting, setAllowDirectPosting] = useState(true);
  const [isActive, setIsActive] = useState(true);
  const [departmentCode, setDepartmentCode] = useState<DepartmentCode | ''>('');
  const [notes, setNotes] = useState('');

  const canManage = hasPermission('accounting.coa.manage');
  const isModuleUnavailable = Boolean(error && isAccountingModuleUnavailableError(error));
  const symbol = settings?.baseCurrencySymbol || 'ر.س';
  const decimals = settings?.decimalPlaces ?? 2;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, sett] = await Promise.all([
        accountingService.fetchChartOfAccounts(isDemoMode),
        accountingService.fetchSettings(isDemoMode),
      ]);
      setAccounts(list);
      setSettings(sett);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل دليل الحسابات.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const childrenMap = useMemo(() => {
    const map = new Map<string, ChartAccount[]>();
    for (const acc of accounts) {
      const key = acc.parentId || 'ROOT';
      const list = map.get(key) ?? [];
      list.push(acc);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.code.localeCompare(b.code, 'en'));
    }
    return map;
  }, [accounts]);

  // Compute rolled-up posted balance for group accounts from their descendants
  const groupRollupMap = useMemo(() => {
    const map = new Map<string, number>();
    const compute = (accId: string): number => {
      if (map.has(accId)) return map.get(accId)!;
      const node = accounts.find((a) => a.id === accId);
      if (!node) return 0;
      if (!node.isGroup) {
        map.set(accId, node.postedBalanceUnits);
        return node.postedBalanceUnits;
      }
      const kids = childrenMap.get(accId) ?? [];
      let sum = 0;
      for (const k of kids) {
        sum += compute(k.id);
      }
      map.set(accId, sum);
      return sum;
    };
    for (const acc of accounts) {
      compute(acc.id);
    }
    return map;
  }, [accounts, childrenMap]);

  const orderedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const isFiltering = Boolean(q || typeFilter !== 'all' || statusFilter !== 'all');

    if (isFiltering) {
      return accounts
        .filter((acc) => {
          if (typeFilter !== 'all' && acc.accountType !== typeFilter) return false;
          if (statusFilter === 'active' && !acc.isActive) return false;
          if (statusFilter === 'inactive' && acc.isActive) return false;
          if (q) {
            return (
              acc.code.toLowerCase().includes(q) ||
              acc.nameAr.toLowerCase().includes(q) ||
              (acc.nameEn?.toLowerCase().includes(q) ?? false)
            );
          }
          return true;
        })
        .sort((a, b) => a.code.localeCompare(b.code, 'en'));
    }

    const result: ChartAccount[] = [];
    const visit = (parentKey: string) => {
      const nodes = childrenMap.get(parentKey) ?? [];
      for (const node of nodes) {
        result.push(node);
        if (node.isGroup && !collapsedIds.has(node.id)) {
          visit(node.id);
        }
      }
    };
    visit('ROOT');
    return result;
  }, [accounts, childrenMap, collapsedIds, searchQuery, statusFilter, typeFilter]);

  const groupAccounts = useMemo(
    () => accounts.filter((a) => a.isGroup).sort((a, b) => a.code.localeCompare(b.code, 'en')),
    [accounts],
  );

  const openCreateModal = (presetParent?: ChartAccount) => {
    setEditingAccount(null);
    const nextType = presetParent ? presetParent.accountType : 'asset';
    setCode(presetParent ? `${presetParent.code}` : '');
    setNameAr('');
    setNameEn('');
    setAccountType(nextType);
    setNormalBalance(DEFAULT_NORMAL_BALANCE[nextType]);
    setParentId(presetParent ? presetParent.id : '');
    setIsGroup(false);
    setAllowDirectPosting(true);
    setIsActive(true);
    setDepartmentCode(presetParent?.departmentCode || '');
    setNotes('');
    setModalOpen(true);
  };

  const openEditModal = (acc: ChartAccount) => {
    setEditingAccount(acc);
    setCode(acc.code);
    setNameAr(acc.nameAr);
    setNameEn(acc.nameEn || '');
    setAccountType(acc.accountType);
    setNormalBalance(acc.normalBalance);
    setParentId(acc.parentId || '');
    setIsGroup(acc.isGroup);
    setAllowDirectPosting(acc.allowDirectPosting);
    setIsActive(acc.isActive);
    setDepartmentCode(acc.departmentCode || '');
    setNotes(acc.notes || '');
    setModalOpen(true);
  };

  const handleParentChange = (nextParentId: string) => {
    setParentId(nextParentId);
    const p = accounts.find((a) => a.id === nextParentId);
    if (p) {
      setAccountType(p.accountType);
      setNormalBalance(p.normalBalance);
    }
  };

  const handleTypeChange = (nextType: AccountType) => {
    setAccountType(nextType);
    setNormalBalance(DEFAULT_NORMAL_BALANCE[nextType]);
    if (parentId) {
      const p = accounts.find((a) => a.id === parentId);
      if (p && p.accountType !== nextType) {
        setParentId('');
      }
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !nameAr.trim()) {
      pushToast({type: 'warning', title: 'يرجى إدخال رمز الحساب واسمه بالعربية.'});
      return;
    }

    const input: SaveAccountInput = {
      code,
      nameAr,
      nameEn,
      accountType,
      normalBalance,
      parentId: parentId || null,
      isGroup,
      allowDirectPosting: isGroup ? false : allowDirectPosting,
      isActive,
      departmentCode,
      notes,
    };

    setSubmitting(true);
    try {
      if (editingAccount) {
        await accountingService.updateAccount(isDemoMode, editingAccount.id, input);
        pushToast({type: 'success', title: 'تم تحديث بيانات الحساب بنجاح'});
      } else {
        await accountingService.createAccount(isDemoMode, input);
        pushToast({type: 'success', title: 'تم إنشاء الحساب في دليل الحسابات'});
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ الحساب',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (acc: ChartAccount) => {
    try {
      await accountingService.toggleAccountActive(isDemoMode, acc.id, !acc.isActive);
      pushToast({
        type: 'info',
        title: acc.isActive ? `تم إيقاف الحساب (${acc.code})` : `تم تفعيل الحساب (${acc.code})`,
      });
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تغيير حالة الحساب',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleLoadSuggested = async () => {
    setSubmitting(true);
    try {
      const count = await accountingService.loadSuggestedCoa(isDemoMode);
      pushToast({
        type: 'success',
        title: `تم تحميل القالب المقترح (${count} حساباً)`,
        description: 'يرجى مراجعة الحسابات وتعديلها وفق السياسة المالية المعتمدة للمنشأة.',
      });
      setTemplateConfirmOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر تحميل القالب المقترح',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const toggleExpand = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const isLockedStructural = Boolean(editingAccount?.usedInPostedEntries);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">دليل الحسابات</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            شجرة الحسابات متعددة المستويات. لا يُسمح بالترحيل إلى الحسابات التجميعية أو الحسابات الموقوفة، وتظهر الأرصدة من القيود المرحلة فقط.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManage && !isModuleUnavailable && accounts.length === 0 ? (
            <button
              type="button"
              onClick={() => setTemplateConfirmOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <Sparkles className="h-4 w-4" />
              <span>تحميل دليل حسابات مقترح</span>
            </button>
          ) : null}

          {canManage && !isModuleUnavailable ? (
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <Plus className="h-4 w-4" />
              <span>إضافة حساب جديد</span>
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        isModuleUnavailable ? (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3.5 text-xs text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
            <div>
              <p className="font-semibold">وحدة الحسابات غير مفعلة حالياً</p>
              <p className="mt-0.5 leading-relaxed text-amber-900/90 dark:text-amber-200/90">{error}</p>
            </div>
          </div>
        ) : (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </div>
        )
      ) : null}

      <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
            <div className="relative w-full min-w-0 sm:min-w-[220px] sm:max-w-xs sm:flex-1">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث برمز أو اسم الحساب..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-9 pl-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | AccountType)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="all">جميع أنواع الحسابات</option>
              <option value="asset">الأصول</option>
              <option value="liability">الالتزامات</option>
              <option value="equity">حقوق الملكية</option>
              <option value="revenue">الإيرادات</option>
              <option value="expense">المصروفات</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="all">كل الحالات</option>
              <option value="active">نشط فقط</option>
              <option value="inactive">موقوف فقط</option>
            </select>
          </div>

          <span className="tabular-nums text-xs text-slate-500 dark:text-slate-400">
            الحسابات المعروضة: {orderedRows.length}
          </span>
        </div>

        {loading ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            جارٍ تحميل دليل الحسابات...
          </div>
        ) : accounts.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <FolderTree className="h-10 w-10 text-slate-300 dark:text-slate-700" />
            <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              دليل الحسابات فارغ حالياً
            </p>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              لم يتم تسجيل أي حسابات بعد. يمكنك إنشاء حساباتك يدوياً أو تحميل دليل الحسابات المقترح كبداية قابلة للتعديل.
            </p>
            {canManage && !isModuleUnavailable ? (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setTemplateConfirmOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>تحميل دليل حسابات مقترح</span>
                </button>
                <button
                  type="button"
                  onClick={() => openCreateModal()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>إنشاء حساب رئيسي</span>
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                  <th className="px-4 py-3">الرمز</th>
                  <th className="px-4 py-3">اسم الحساب</th>
                  <th className="px-4 py-3">النوع</th>
                  <th className="px-4 py-3">الطبيعة</th>
                  <th className="px-4 py-3">التصنيف والترحيل</th>
                  <th className="px-4 py-3">الرصيد المرحّل</th>
                  <th className="px-4 py-3">الحالة</th>
                  {canManage ? <th className="px-4 py-3">إجراءات</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {orderedRows.map((acc) => {
                  const isExpanded = !collapsedIds.has(acc.id);
                  const hasChildren = (childrenMap.get(acc.id)?.length ?? 0) > 0;
                  const indentPx = Math.max(0, (acc.level - 1) * 20);
                  const balanceUnits = acc.isGroup
                    ? (groupRollupMap.get(acc.id) ?? 0)
                    : acc.postedBalanceUnits;

                  return (
                    <tr
                      key={acc.id}
                      className={`transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                        acc.isGroup ? 'bg-slate-50/40 font-semibold dark:bg-slate-950/30' : ''
                      }`}
                    >
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                        {acc.code}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5" style={{paddingRight: `${indentPx}px`}}>
                          {acc.isGroup && hasChildren ? (
                            <button
                              type="button"
                              onClick={() => toggleExpand(acc.id)}
                              className="rounded p-0.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
                              aria-label={isExpanded ? 'طي الفرع' : 'توسيع الفرع'}
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronLeft className="h-3.5 w-3.5" />
                              )}
                            </button>
                          ) : (
                            <span className="inline-block w-4" />
                          )}
                          <div>
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {acc.nameAr}
                            </p>
                            {acc.departmentCode ? (
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                قسم: {DEPARTMENTS_CATALOG[acc.departmentCode]?.nameAr || acc.departmentCode}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                        {ACCOUNT_TYPE_LABELS[acc.accountType]}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                        {acc.normalBalance === 'debit' ? 'مدين' : 'دائن'}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {acc.isGroup ? (
                          <span className="text-slate-600 dark:text-slate-400">حساب تجميعي (لا يرحّل)</span>
                        ) : acc.allowDirectPosting ? (
                          <span className="text-teal-700 dark:text-teal-400">تفصيلي · يقبل الترحيل</span>
                        ) : (
                          <span className="text-slate-500">تفصيلي · ترحيل موقوف</span>
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {formatMoneyUnits(balanceUnits, symbol, decimals)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusLabel
                          tone={acc.isActive ? 'success' : 'error'}
                          label={acc.isActive ? 'نشط' : 'موقوف'}
                        />
                      </td>
                      {canManage ? (
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            {acc.isGroup ? (
                              <button
                                type="button"
                                onClick={() => openCreateModal(acc)}
                                className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                                title="إضافة حساب فرعي"
                              >
                                <FolderPlus className="inline h-3.5 w-3.5" />
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => openEditModal(acc)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <Edit3 className="h-3 w-3" />
                              <span>تعديل</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleActive(acc)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                              title={acc.isActive ? 'إيقاف الحساب' : 'تفعيل الحساب'}
                            >
                              <Power className="h-3 w-3" />
                              <span>{acc.isActive ? 'إيقاف' : 'تفعيل'}</span>
                            </button>
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Account Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingAccount ? `تعديل الحساب (${editingAccount.code})` : 'إضافة حساب جديد'}
        description="الحسابات المستخدمة في قيود مرحلة محمية من تعديل رمزها أو نوعها ويمكن إيقافها دون حذف."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {isLockedStructural ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                هذا الحساب مرتبط بقيود مرحلة؛ لذلك تم قفل حقوله الهيكلية (الرمز، الاسم، النوع، الطبيعة، الحساب الأب) حفاظاً على سلامة السجل التاريخي. يمكنك إيقافه أو تفعيله فقط.
              </span>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الحساب الأب (التجميعي)
              </label>
              <select
                value={parentId}
                disabled={isLockedStructural}
                onChange={(e) => handleParentChange(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">حساب رئيسي (مستوى 1)</option>
                {groupAccounts
                  .filter((g) => g.id !== editingAccount?.id)
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.code} — {g.nameAr}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                رمز الحساب
              </label>
              <input
                type="text"
                dir="ltr"
                value={code}
                disabled={isLockedStructural}
                onChange={(e) => setCode(e.target.value)}
                required
                placeholder="مثال: 1101"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                اسم الحساب بالعربية
              </label>
              <input
                type="text"
                value={nameAr}
                disabled={isLockedStructural}
                onChange={(e) => setNameAr(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الاسم الإنجليزي (اختياري)
              </label>
              <input
                type="text"
                dir="ltr"
                value={nameEn}
                disabled={isLockedStructural}
                onChange={(e) => setNameEn(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                نوع الحساب
              </label>
              <select
                value={accountType}
                disabled={isLockedStructural || Boolean(parentId)}
                onChange={(e) => handleTypeChange(e.target.value as AccountType)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="asset">الأصول</option>
                <option value="liability">الالتزامات</option>
                <option value="equity">حقوق الملكية</option>
                <option value="revenue">الإيرادات</option>
                <option value="expense">المصروفات</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الطبيعة المحاسبية
              </label>
              <select
                value={normalBalance}
                disabled={isLockedStructural}
                onChange={(e) => setNormalBalance(e.target.value as NormalBalance)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="debit">مدين</option>
                <option value="credit">دائن</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                القسم المرتبط (اختياري)
              </label>
              <select
                value={departmentCode}
                disabled={isLockedStructural}
                onChange={(e) => setDepartmentCode(e.target.value as DepartmentCode | '')}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">عام (غير مخصص لقسم)</option>
                {Object.values(DEPARTMENTS_CATALOG).map((dept) => (
                  <option key={dept.code} value={dept.code}>
                    {dept.nameAr}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col justify-end gap-2 pb-1">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={isGroup}
                  disabled={isLockedStructural}
                  onChange={(e) => {
                    const nextGroup = e.target.checked;
                    setIsGroup(nextGroup);
                    if (nextGroup) setAllowDirectPosting(false);
                    else setAllowDirectPosting(true);
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span>حساب تجميعي (يضم حسابات فرعية ولا يرحّل إليه مباشرة)</span>
              </label>

              {!isGroup ? (
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={allowDirectPosting}
                    disabled={isLockedStructural}
                    onChange={(e) => setAllowDirectPosting(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  <span>يسمح بالترحيل المباشر في القيود اليومية</span>
                </label>
              ) : null}

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span>الحساب نشط</span>
              </label>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              ملاحظات (اختياري)
            </label>
            <textarea
              rows={2}
              value={notes}
              disabled={isLockedStructural}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
            >
              {submitting ? 'جارٍ الحفظ...' : editingAccount ? 'حفظ التعديلات' : 'إنشاء الحساب'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Suggested COA Template Confirmation */}
      <Modal
        isOpen={templateConfirmOpen}
        onClose={() => setTemplateConfirmOpen(false)}
        title="تحميل دليل حسابات مقترح"
        description="قالب مبدئي لتسريع التهيئة — قابل للمراجعة والتعديل الكامل."
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <p className="font-semibold">تنبيه محاسبي هام</p>
            <p className="mt-1">
              دليل الحسابات المقترح هو <strong>قالب مبدئي مقترح قابل للمراجعة والتعديل</strong> وليس دليلاً محاسبياً نهائياً أو معتمداً. يمكنك تعديل أو إضافة أو إيقاف أي حساب بعد التحميل بما يلائم نشاط المنشأة.
            </p>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setTemplateConfirmOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleLoadSuggested()}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
            >
              {submitting ? 'جارٍ التحميل...' : 'تأكيد تحميل القالب المقترح'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
