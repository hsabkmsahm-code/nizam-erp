import {getSupabaseClient, getSupabaseInitState} from '@/src/lib/supabaseClient';
import {
  DEMO_ACCOUNTING_SETTINGS,
  DEMO_CHART_OF_ACCOUNTS,
  DEMO_COST_CENTERS,
  DEMO_FISCAL_PERIODS,
  DEMO_JOURNAL_ENTRIES,
} from '@/src/services/accountingDemoData';
import type {
  AccountStatementMovement,
  AccountStatementReport,
  AccountType,
  AccountingSettings,
  ChartAccount,
  CostCenter,
  DepartmentCode,
  FiscalPeriod,
  GeneralLedgerRow,
  JournalEntry,
  JournalEntryLine,
  JournalEntryStatus,
  JournalHistoryItem,
  NormalBalance,
  TrialBalanceRow,
} from '@/src/types/erp';
import {parseAmountToUnits, unitsToNumber} from '@/src/utils/money';

export interface SaveAccountInput {
  code: string;
  nameAr: string;
  nameEn?: string;
  accountType: AccountType;
  normalBalance: NormalBalance;
  parentId?: string | null;
  isGroup: boolean;
  allowDirectPosting: boolean;
  isActive: boolean;
  departmentCode?: DepartmentCode | '';
  notes?: string;
}

export interface SaveFiscalPeriodInput {
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  notes?: string;
}

export interface SaveCostCenterInput {
  code: string;
  nameAr: string;
  descriptionAr?: string;
  departmentCode?: DepartmentCode | '';
  parentId?: string | null;
  isActive: boolean;
  allowPosting: boolean;
}

export interface JournalLineInput {
  accountId: string;
  costCenterId?: string | null;
  description?: string;
  debitUnits: number;
  creditUnits: number;
}

export interface SaveJournalEntryInput {
  entryDate: string;
  description: string;
  referenceNo?: string;
  fiscalPeriodId: string;
  lines: JournalLineInput[];
}

export interface AccountingReportFilters {
  fromDate?: string;
  toDate?: string;
  fiscalPeriodId?: string;
  costCenterId?: string;
  accountId?: string;
}

export const ACCOUNTING_UNAVAILABLE_MESSAGE =
  'وحدة الحسابات غير مفعلة حالياً في قاعدة البيانات؛ يرجى مراجعة مدير النظام لاستكمال التهيئة قبل استخدام البيانات المالية.';

export function isAccountingModuleUnavailableError(errOrMessage: unknown): boolean {
  const msg =
    errOrMessage instanceof Error
      ? errOrMessage.message
      : typeof errOrMessage === 'string'
        ? errOrMessage
        : '';
  const lower = msg.toLowerCase();
  return (
    msg === ACCOUNTING_UNAVAILABLE_MESSAGE ||
    lower.includes('could not find the table') ||
    lower.includes('could not find the function') ||
    lower.includes('schema cache') ||
    lower.includes('does not exist') ||
    lower.includes('42p01') ||
    lower.includes('42883') ||
    lower.includes('pgrst205') ||
    lower.includes('pgrst202')
  );
}

function mapAccountingError(message: string): string {
  const lower = message.toLowerCase();
  if (isAccountingModuleUnavailableError(message)) {
    return ACCOUNTING_UNAVAILABLE_MESSAGE;
  }
  if (
    lower.includes('permission denied') ||
    lower.includes('42501') ||
    lower.includes('row-level security') ||
    lower.includes('unauthorized') ||
    lower.includes('not allowed')
  ) {
    return 'ليس لديك صلاحية تنفيذ هذا الإجراء في وحدة الحسابات.';
  }
  if (lower.includes('jwt') || lower.includes('not authenticated') || lower.includes('session')) {
    return 'انتهت جلسة العمل الحالية؛ يرجى إعادة تسجيل الدخول والمحاولة مرة أخرى.';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed')
  ) {
    return 'تعذر الاتصال بالخادم حالياً؛ يرجى التحقق من اتصال الشبكة والمحاولة مرة أخرى.';
  }
  return message;
}

function requireLiveClient() {
  const client = getSupabaseClient();
  if (!client) {
    const state = getSupabaseInitState();
    throw new Error(state.errorMessage || 'اتصال النظام بقاعدة البيانات غير مهيأ حالياً.');
  }
  return client;
}

async function writeAccountingAudit(params: {
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  const supabase = requireLiveClient();
  const {data} = await supabase.auth.getSession();
  const userId = data.session?.user?.id;
  if (!userId) return;

  await supabase.from('audit_logs').insert({
    actor_id: userId,
    action: params.action,
    entity_type: params.entityType,
    entity_id: params.entityId ?? null,
    department_code: 'accounting',
    details: params.details ?? {},
  });
}

function mapJournalLines(rows: Record<string, unknown>[]): JournalEntryLine[] {
  return rows
    .map((line) => {
      const acct = line.chart_of_accounts as
        | {code?: string; name_ar?: string; account_type?: AccountType}
        | null
        | undefined;
      const cc = line.cost_centers as {code?: string; name_ar?: string} | null | undefined;
      return {
        id: String(line.id),
        journalEntryId: String(line.journal_entry_id),
        lineNo: Number(line.line_no),
        accountId: String(line.account_id),
        accountCode: String(acct?.code || ''),
        accountNameAr: String(acct?.name_ar || ''),
        accountType: (acct?.account_type as AccountType) || 'asset',
        costCenterId: line.cost_center_id ? String(line.cost_center_id) : null,
        costCenterCode: cc?.code ? String(cc.code) : null,
        costCenterNameAr: cc?.name_ar ? String(cc.name_ar) : null,
        description: line.description ? String(line.description) : null,
        debitUnits: parseAmountToUnits(line.debit as string | number),
        creditUnits: parseAmountToUnits(line.credit as string | number),
        currencyCode: String(line.currency_code || 'SAR'),
        exchangeRate: Number(line.exchange_rate ?? 1),
      };
    })
    .sort((a, b) => a.lineNo - b.lineNo);
}

export const accountingService = {
  async fetchSettings(isDemoMode: boolean): Promise<AccountingSettings> {
    if (isDemoMode) {
      return {...DEMO_ACCOUNTING_SETTINGS};
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase.from('accounting_settings').select('*').limit(1).maybeSingle();
    if (error) throw new Error(mapAccountingError(error.message));
    if (!data) {
      return {
        id: 'default',
        baseCurrencyCode: 'SAR',
        baseCurrencyNameAr: 'ريال سعودي',
        baseCurrencySymbol: 'ر.س',
        decimalPlaces: 2,
        allowMultiCurrency: false,
        updatedAt: new Date().toISOString(),
      };
    }
    return {
      id: String(data.id),
      baseCurrencyCode: String(data.base_currency_code),
      baseCurrencyNameAr: String(data.base_currency_name_ar),
      baseCurrencySymbol: String(data.base_currency_symbol),
      decimalPlaces: Number(data.decimal_places),
      allowMultiCurrency: Boolean(data.allow_multi_currency),
      updatedAt: String(data.updated_at),
    };
  },

  async updateBaseCurrency(
    isDemoMode: boolean,
    input: {
      code: string;
      nameAr: string;
      symbol: string;
      decimalPlaces: number;
      reviewNote?: string;
    },
  ): Promise<void> {
    if (isDemoMode) {
      DEMO_ACCOUNTING_SETTINGS.baseCurrencyCode = input.code.trim().toUpperCase();
      DEMO_ACCOUNTING_SETTINGS.baseCurrencyNameAr = input.nameAr.trim();
      DEMO_ACCOUNTING_SETTINGS.baseCurrencySymbol = input.symbol.trim();
      DEMO_ACCOUNTING_SETTINGS.decimalPlaces = input.decimalPlaces;
      DEMO_ACCOUNTING_SETTINGS.updatedAt = new Date().toISOString();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('update_accounting_currency', {
      p_code: input.code.trim().toUpperCase(),
      p_name_ar: input.nameAr.trim(),
      p_symbol: input.symbol.trim(),
      p_decimal_places: input.decimalPlaces,
      p_review_note: input.reviewNote?.trim() || null,
    });
    if (error) throw new Error(mapAccountingError(error.message));
  },

  async fetchFiscalPeriods(isDemoMode: boolean): Promise<FiscalPeriod[]> {
    if (isDemoMode) {
      return [...DEMO_FISCAL_PERIODS];
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('fiscal_periods')
      .select('*')
      .order('start_date', {ascending: false});
    if (error) throw new Error(mapAccountingError(error.message));
    return (data ?? []).map((row: Record<string, unknown>) => ({
      id: String(row.id),
      code: String(row.code),
      name: String(row.name),
      startDate: String(row.start_date),
      endDate: String(row.end_date),
      status: (row.status as FiscalPeriod['status']) || 'open',
      closedBy: row.closed_by ? String(row.closed_by) : null,
      closedAt: row.closed_at ? String(row.closed_at) : null,
      notes: row.notes ? String(row.notes) : null,
      createdAt: String(row.created_at),
    }));
  },

  async createFiscalPeriod(isDemoMode: boolean, input: SaveFiscalPeriodInput): Promise<void> {
    if (isDemoMode) {
      DEMO_FISCAL_PERIODS.unshift({
        id: `demo-fp-${Date.now()}`,
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
        startDate: input.startDate,
        endDate: input.endDate,
        status: 'open',
        closedBy: null,
        closedAt: null,
        notes: input.notes?.trim() || null,
        createdAt: new Date().toISOString(),
      });
      return;
    }
    const supabase = requireLiveClient();
    const {data: sess} = await supabase.auth.getSession();
    const {data, error} = await supabase
      .from('fiscal_periods')
      .insert({
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
        start_date: input.startDate,
        end_date: input.endDate,
        notes: input.notes?.trim() || null,
        created_by: sess.session?.user?.id ?? null,
      })
      .select('id, code, name')
      .single();
    if (error) throw new Error(mapAccountingError(error.message));

    await writeAccountingAudit({
      action: 'fiscal_period.create',
      entityType: 'fiscal_periods',
      entityId: data ? String(data.id) : null,
      details: {code: input.code.trim().toUpperCase(), name: input.name.trim()},
    }).catch(() => undefined);
  },

  async updateFiscalPeriod(
    isDemoMode: boolean,
    periodId: string,
    input: SaveFiscalPeriodInput,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_FISCAL_PERIODS.find((p) => p.id === periodId);
      if (!target) throw new Error('الفترة غير موجودة.');
      if (target.status === 'closed') throw new Error('لا يمكن تعديل فترة مالية مغلقة.');
      target.code = input.code.trim().toUpperCase();
      target.name = input.name.trim();
      target.startDate = input.startDate;
      target.endDate = input.endDate;
      target.notes = input.notes?.trim() || null;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase
      .from('fiscal_periods')
      .update({
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
        start_date: input.startDate,
        end_date: input.endDate,
        notes: input.notes?.trim() || null,
      })
      .eq('id', periodId);
    if (error) throw new Error(mapAccountingError(error.message));

    await writeAccountingAudit({
      action: 'fiscal_period.update',
      entityType: 'fiscal_periods',
      entityId: periodId,
      details: {code: input.code.trim().toUpperCase(), name: input.name.trim()},
    }).catch(() => undefined);
  },

  async closeFiscalPeriod(isDemoMode: boolean, periodId: string, notes?: string): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_FISCAL_PERIODS.find((p) => p.id === periodId);
      if (!target) throw new Error('الفترة غير موجودة.');
      target.status = 'closed';
      target.closedAt = new Date().toISOString();
      if (notes?.trim()) target.notes = notes.trim();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('close_fiscal_period', {
      p_period_id: periodId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(mapAccountingError(error.message));
  },

  async fetchCostCenters(isDemoMode: boolean): Promise<CostCenter[]> {
    if (isDemoMode) {
      return [...DEMO_COST_CENTERS];
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase.from('cost_centers').select('*').order('code', {ascending: true});
    if (error) throw new Error(mapAccountingError(error.message));
    return (data ?? []).map((row: Record<string, unknown>) => ({
      id: String(row.id),
      code: String(row.code),
      nameAr: String(row.name_ar),
      descriptionAr: row.description_ar ? String(row.description_ar) : null,
      departmentCode: (row.department_code as DepartmentCode | null) ?? null,
      parentId: row.parent_id ? String(row.parent_id) : null,
      isActive: Boolean(row.is_active),
      allowPosting: Boolean(row.allow_posting),
      createdAt: String(row.created_at),
    }));
  },

  async createCostCenter(isDemoMode: boolean, input: SaveCostCenterInput): Promise<void> {
    if (isDemoMode) {
      DEMO_COST_CENTERS.push({
        id: `demo-cc-${Date.now()}`,
        code: input.code.trim().toUpperCase(),
        nameAr: input.nameAr.trim(),
        descriptionAr: input.descriptionAr?.trim() || null,
        departmentCode: input.departmentCode || null,
        parentId: input.parentId || null,
        isActive: input.isActive,
        allowPosting: input.allowPosting,
        createdAt: new Date().toISOString(),
      });
      return;
    }
    const supabase = requireLiveClient();
    const {data: sess} = await supabase.auth.getSession();
    const {data, error} = await supabase
      .from('cost_centers')
      .insert({
        code: input.code.trim().toUpperCase(),
        name_ar: input.nameAr.trim(),
        description_ar: input.descriptionAr?.trim() || null,
        department_code: input.departmentCode || null,
        parent_id: input.parentId || null,
        is_active: input.isActive,
        allow_posting: input.allowPosting,
        created_by: sess.session?.user?.id ?? null,
      })
      .select('id')
      .single();
    if (error) throw new Error(mapAccountingError(error.message));

    await writeAccountingAudit({
      action: 'cost_center.create',
      entityType: 'cost_centers',
      entityId: data ? String(data.id) : null,
      details: {code: input.code.trim().toUpperCase(), nameAr: input.nameAr.trim()},
    }).catch(() => undefined);
  },

  async updateCostCenter(
    isDemoMode: boolean,
    id: string,
    input: SaveCostCenterInput,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_COST_CENTERS.find((c) => c.id === id);
      if (!target) throw new Error('مركز التكلفة غير موجود.');
      target.code = input.code.trim().toUpperCase();
      target.nameAr = input.nameAr.trim();
      target.descriptionAr = input.descriptionAr?.trim() || null;
      target.departmentCode = input.departmentCode || null;
      target.parentId = input.parentId || null;
      target.isActive = input.isActive;
      target.allowPosting = input.allowPosting;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase
      .from('cost_centers')
      .update({
        code: input.code.trim().toUpperCase(),
        name_ar: input.nameAr.trim(),
        description_ar: input.descriptionAr?.trim() || null,
        department_code: input.departmentCode || null,
        parent_id: input.parentId || null,
        is_active: input.isActive,
        allow_posting: input.allowPosting,
      })
      .eq('id', id);
    if (error) throw new Error(mapAccountingError(error.message));

    await writeAccountingAudit({
      action: 'cost_center.update',
      entityType: 'cost_centers',
      entityId: id,
      details: {code: input.code.trim().toUpperCase(), isActive: input.isActive},
    }).catch(() => undefined);
  },

  async fetchChartOfAccounts(isDemoMode: boolean): Promise<ChartAccount[]> {
    if (isDemoMode) {
      return [...DEMO_CHART_OF_ACCOUNTS];
    }
    const supabase = requireLiveClient();

    const [accountsRes, balancesRes] = await Promise.all([
      supabase.from('chart_of_accounts').select('*').order('code', {ascending: true}),
      supabase.rpc('get_posted_account_balances', {
        p_from_date: null,
        p_to_date: null,
        p_fiscal_period_id: null,
        p_cost_center_id: null,
      }),
    ]);

    if (accountsRes.error) throw new Error(mapAccountingError(accountsRes.error.message));
    if (balancesRes.error) throw new Error(mapAccountingError(balancesRes.error.message));

    const balanceMap = new Map<string, {debit: number; credit: number}>();
    for (const row of (balancesRes.data ?? []) as Record<string, unknown>[]) {
      balanceMap.set(String(row.account_id), {
        debit: parseAmountToUnits(row.total_debit as string | number),
        credit: parseAmountToUnits(row.total_credit as string | number),
      });
    }

    return (accountsRes.data ?? []).map((row: Record<string, unknown>) => {
      const id = String(row.id);
      const normalBalance = (row.normal_balance as NormalBalance) || 'debit';
      const bal = balanceMap.get(id);
      const postedDebitUnits = bal?.debit ?? 0;
      const postedCreditUnits = bal?.credit ?? 0;
      const postedBalanceUnits =
        normalBalance === 'debit'
          ? postedDebitUnits - postedCreditUnits
          : postedCreditUnits - postedDebitUnits;
      return {
        id,
        code: String(row.code),
        nameAr: String(row.name_ar),
        nameEn: row.name_en ? String(row.name_en) : null,
        accountType: row.account_type as AccountType,
        normalBalance,
        parentId: row.parent_id ? String(row.parent_id) : null,
        level: Number(row.level ?? 1),
        isGroup: Boolean(row.is_group),
        allowDirectPosting: Boolean(row.allow_direct_posting),
        isActive: Boolean(row.is_active),
        departmentCode: (row.department_code as DepartmentCode | null) ?? null,
        notes: row.notes ? String(row.notes) : null,
        createdAt: String(row.created_at),
        postedDebitUnits,
        postedCreditUnits,
        postedBalanceUnits,
        usedInPostedEntries: postedDebitUnits > 0 || postedCreditUnits > 0,
      };
    });
  },

  async createAccount(isDemoMode: boolean, input: SaveAccountInput): Promise<void> {
    if (isDemoMode) {
      const parent = input.parentId
        ? DEMO_CHART_OF_ACCOUNTS.find((a) => a.id === input.parentId)
        : null;
      DEMO_CHART_OF_ACCOUNTS.push({
        id: `demo-acc-${Date.now()}`,
        code: input.code.trim(),
        nameAr: input.nameAr.trim(),
        nameEn: input.nameEn?.trim() || null,
        accountType: input.accountType,
        normalBalance: input.normalBalance,
        parentId: input.parentId || null,
        level: parent ? parent.level + 1 : 1,
        isGroup: input.isGroup,
        allowDirectPosting: input.isGroup ? false : input.allowDirectPosting,
        isActive: input.isActive,
        departmentCode: input.departmentCode || null,
        notes: input.notes?.trim() || null,
        createdAt: new Date().toISOString(),
        postedDebitUnits: 0,
        postedCreditUnits: 0,
        postedBalanceUnits: 0,
        usedInPostedEntries: false,
      });
      return;
    }

    const supabase = requireLiveClient();
    const {data: sess} = await supabase.auth.getSession();
    const {data, error} = await supabase
      .from('chart_of_accounts')
      .insert({
        code: input.code.trim(),
        name_ar: input.nameAr.trim(),
        name_en: input.nameEn?.trim() || null,
        account_type: input.accountType,
        normal_balance: input.normalBalance,
        parent_id: input.parentId || null,
        is_group: input.isGroup,
        allow_direct_posting: input.isGroup ? false : input.allowDirectPosting,
        is_active: input.isActive,
        department_code: input.departmentCode || null,
        notes: input.notes?.trim() || null,
        created_by: sess.session?.user?.id ?? null,
      })
      .select('id')
      .single();

    if (error) throw new Error(mapAccountingError(error.message));

    await writeAccountingAudit({
      action: 'account.create',
      entityType: 'chart_of_accounts',
      entityId: data ? String(data.id) : null,
      details: {
        code: input.code.trim(),
        nameAr: input.nameAr.trim(),
        accountType: input.accountType,
        isGroup: input.isGroup,
      },
    }).catch(() => undefined);
  },

  async updateAccount(
    isDemoMode: boolean,
    accountId: string,
    input: SaveAccountInput,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_CHART_OF_ACCOUNTS.find((a) => a.id === accountId);
      if (!target) throw new Error('الحساب غير موجود.');
      if (target.usedInPostedEntries) {
        if (
          target.code !== input.code.trim() ||
          target.accountType !== input.accountType ||
          target.isGroup !== input.isGroup
        ) {
          throw new Error('لا يمكن تعديل البيانات الهيكلية لحساب مستخدم في قيود مرحلة؛ يمكنك إيقافه فقط.');
        }
        target.isActive = input.isActive;
        return;
      }
      target.code = input.code.trim();
      target.nameAr = input.nameAr.trim();
      target.nameEn = input.nameEn?.trim() || null;
      target.accountType = input.accountType;
      target.normalBalance = input.normalBalance;
      target.parentId = input.parentId || null;
      target.isGroup = input.isGroup;
      target.allowDirectPosting = input.isGroup ? false : input.allowDirectPosting;
      target.isActive = input.isActive;
      target.departmentCode = input.departmentCode || null;
      target.notes = input.notes?.trim() || null;
      return;
    }

    const supabase = requireLiveClient();
    const {error} = await supabase
      .from('chart_of_accounts')
      .update({
        code: input.code.trim(),
        name_ar: input.nameAr.trim(),
        name_en: input.nameEn?.trim() || null,
        account_type: input.accountType,
        normal_balance: input.normalBalance,
        parent_id: input.parentId || null,
        is_group: input.isGroup,
        allow_direct_posting: input.isGroup ? false : input.allowDirectPosting,
        is_active: input.isActive,
        department_code: input.departmentCode || null,
        notes: input.notes?.trim() || null,
      })
      .eq('id', accountId);

    if (error) throw new Error(mapAccountingError(error.message));

    await writeAccountingAudit({
      action: 'account.update',
      entityType: 'chart_of_accounts',
      entityId: accountId,
      details: {code: input.code.trim(), nameAr: input.nameAr.trim(), isActive: input.isActive},
    }).catch(() => undefined);
  },

  async toggleAccountActive(
    isDemoMode: boolean,
    accountId: string,
    isActive: boolean,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_CHART_OF_ACCOUNTS.find((a) => a.id === accountId);
      if (target) target.isActive = isActive;
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase
      .from('chart_of_accounts')
      .update({is_active: isActive})
      .eq('id', accountId);
    if (error) throw new Error(mapAccountingError(error.message));

    await writeAccountingAudit({
      action: isActive ? 'account.activate' : 'account.deactivate',
      entityType: 'chart_of_accounts',
      entityId: accountId,
      details: {isActive},
    }).catch(() => undefined);
  },

  async loadSuggestedCoa(isDemoMode: boolean): Promise<number> {
    if (isDemoMode) {
      return DEMO_CHART_OF_ACCOUNTS.length;
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('load_suggested_coa');
    if (error) throw new Error(mapAccountingError(error.message));
    return Number(data ?? 0);
  },

  async fetchJournalEntries(isDemoMode: boolean): Promise<JournalEntry[]> {
    if (isDemoMode) {
      return [...DEMO_JOURNAL_ENTRIES];
    }
    const supabase = requireLiveClient();

    const {data, error} = await supabase
      .from('journal_entries')
      .select(
        `
        id, entry_number, entry_date, description, reference_no, fiscal_period_id,
        currency_code, exchange_rate, total_debit, total_credit, status,
        reversal_of_entry_id, is_reversed, created_by, created_by_name,
        submitted_at, approved_at, rejected_at, rejection_reason, posted_at, created_at,
        fiscal_periods(name),
        journal_entry_lines(
          id, journal_entry_id, line_no, account_id, cost_center_id, description,
          debit, credit, currency_code, exchange_rate,
          chart_of_accounts(code, name_ar, account_type),
          cost_centers(code, name_ar)
        )
      `,
      )
      .order('entry_date', {ascending: false})
      .order('created_at', {ascending: false});

    if (error) throw new Error(mapAccountingError(error.message));

    return (data ?? []).map((row: Record<string, unknown>) => {
      const fp = row.fiscal_periods as {name?: string} | null | undefined;
      const linesRaw = (row.journal_entry_lines as Record<string, unknown>[] | null | undefined) ?? [];
      return {
        id: String(row.id),
        entryNumber: String(row.entry_number),
        entryDate: String(row.entry_date),
        description: String(row.description),
        referenceNo: row.reference_no ? String(row.reference_no) : null,
        fiscalPeriodId: String(row.fiscal_period_id),
        fiscalPeriodName: String(fp?.name || ''),
        currencyCode: String(row.currency_code || 'SAR'),
        exchangeRate: Number(row.exchange_rate ?? 1),
        totalDebitUnits: parseAmountToUnits(row.total_debit as string | number),
        totalCreditUnits: parseAmountToUnits(row.total_credit as string | number),
        status: row.status as JournalEntryStatus,
        reversalOfEntryId: row.reversal_of_entry_id ? String(row.reversal_of_entry_id) : null,
        isReversed: Boolean(row.is_reversed),
        createdBy: String(row.created_by),
        createdByName: String(row.created_by_name || ''),
        submittedAt: row.submitted_at ? String(row.submitted_at) : null,
        approvedAt: row.approved_at ? String(row.approved_at) : null,
        rejectedAt: row.rejected_at ? String(row.rejected_at) : null,
        rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
        postedAt: row.posted_at ? String(row.posted_at) : null,
        createdAt: String(row.created_at),
        lines: mapJournalLines(linesRaw),
      };
    });
  },

  async fetchJournalEntryHistory(
    isDemoMode: boolean,
    journalEntryId: string,
  ): Promise<JournalHistoryItem[]> {
    if (isDemoMode) {
      const entry = DEMO_JOURNAL_ENTRIES.find((e) => e.id === journalEntryId);
      return [...(entry?.history ?? [])];
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase
      .from('journal_entry_history')
      .select('*')
      .eq('journal_entry_id', journalEntryId)
      .order('created_at', {ascending: true});

    if (error) throw new Error(mapAccountingError(error.message));
    return (data ?? []).map((row: Record<string, unknown>) => ({
      id: String(row.id),
      journalEntryId: String(row.journal_entry_id),
      fromStatus: row.from_status ? String(row.from_status) : null,
      toStatus: String(row.to_status),
      action: String(row.action),
      actorId: row.actor_id ? String(row.actor_id) : null,
      actorName: String(row.actor_name),
      notes: row.notes ? String(row.notes) : null,
      createdAt: String(row.created_at),
    }));
  },

  async createDraftJournalEntry(
    isDemoMode: boolean,
    input: SaveJournalEntryInput,
    actorName: string,
    actorId: string,
  ): Promise<string> {
    if (isDemoMode) {
      const totalDebit = input.lines.reduce((acc, l) => acc + l.debitUnits, 0);
      const totalCredit = input.lines.reduce((acc, l) => acc + l.creditUnits, 0);
      if (input.lines.length < 2 || totalDebit <= 0 || totalDebit !== totalCredit) {
        throw new Error('القيد يجب أن يحتوي على سطرين صالحين على الأقل وأن يتساوى المدين والدائن.');
      }
      const newId = `demo-je-${Date.now()}`;
      const fp = DEMO_FISCAL_PERIODS.find((p) => p.id === input.fiscalPeriodId);
      DEMO_JOURNAL_ENTRIES.unshift({
        id: newId,
        entryNumber: `DEMO-JV-${String(DEMO_JOURNAL_ENTRIES.length + 1).padStart(5, '0')}`,
        entryDate: input.entryDate,
        description: input.description.trim(),
        referenceNo: input.referenceNo?.trim() || null,
        fiscalPeriodId: input.fiscalPeriodId,
        fiscalPeriodName: fp?.name || '',
        currencyCode: DEMO_ACCOUNTING_SETTINGS.baseCurrencyCode,
        exchangeRate: 1,
        totalDebitUnits: totalDebit,
        totalCreditUnits: totalCredit,
        status: 'draft',
        reversalOfEntryId: null,
        isReversed: false,
        createdBy: actorId,
        createdByName: actorName,
        submittedAt: null,
        approvedAt: null,
        rejectedAt: null,
        rejectionReason: null,
        postedAt: null,
        createdAt: new Date().toISOString(),
        lines: input.lines.map((l, idx) => {
          const acct = DEMO_CHART_OF_ACCOUNTS.find((a) => a.id === l.accountId);
          const cc = l.costCenterId ? DEMO_COST_CENTERS.find((c) => c.id === l.costCenterId) : null;
          return {
            id: `demo-jel-${Date.now()}-${idx}`,
            journalEntryId: newId,
            lineNo: idx + 1,
            accountId: l.accountId,
            accountCode: acct?.code || '',
            accountNameAr: acct?.nameAr || '',
            accountType: acct?.accountType || 'asset',
            costCenterId: l.costCenterId || null,
            costCenterCode: cc?.code || null,
            costCenterNameAr: cc?.nameAr || null,
            description: l.description?.trim() || null,
            debitUnits: l.debitUnits,
            creditUnits: l.creditUnits,
            currencyCode: DEMO_ACCOUNTING_SETTINGS.baseCurrencyCode,
            exchangeRate: 1,
          };
        }),
        history: [
          {
            id: `demo-jeh-${Date.now()}`,
            journalEntryId: newId,
            fromStatus: null,
            toStatus: 'draft',
            action: 'journal.create',
            actorId,
            actorName,
            notes: 'إنشاء مسودة قيد يومي (تجريبي)',
            createdAt: new Date().toISOString(),
          },
        ],
      });
      return newId;
    }

    const supabase = requireLiveClient();
    const linesPayload = input.lines.map((l) => ({
      account_id: l.accountId,
      cost_center_id: l.costCenterId || null,
      description: l.description?.trim() || null,
      debit: unitsToNumber(l.debitUnits),
      credit: unitsToNumber(l.creditUnits),
    }));

    const {data, error} = await supabase.rpc('create_draft_journal_entry', {
      p_entry_date: input.entryDate,
      p_description: input.description.trim(),
      p_reference_no: input.referenceNo?.trim() || null,
      p_fiscal_period_id: input.fiscalPeriodId,
      p_lines: linesPayload,
    });

    if (error) throw new Error(mapAccountingError(error.message));
    return String(data);
  },

  async updateDraftJournalEntry(
    isDemoMode: boolean,
    entryId: string,
    input: SaveJournalEntryInput,
  ): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_JOURNAL_ENTRIES.find((e) => e.id === entryId);
      if (!target) throw new Error('القيد غير موجود.');
      if (!['draft', 'rejected'].includes(target.status)) {
        throw new Error('لا يمكن تعديل قيد بعد إرساله للاعتماد أو ترحيله.');
      }
      const totalDebit = input.lines.reduce((acc, l) => acc + l.debitUnits, 0);
      const totalCredit = input.lines.reduce((acc, l) => acc + l.creditUnits, 0);
      target.entryDate = input.entryDate;
      target.description = input.description.trim();
      target.referenceNo = input.referenceNo?.trim() || null;
      target.fiscalPeriodId = input.fiscalPeriodId;
      target.totalDebitUnits = totalDebit;
      target.totalCreditUnits = totalCredit;
      target.status = 'draft';
      target.rejectionReason = null;
      target.lines = input.lines.map((l, idx) => {
        const acct = DEMO_CHART_OF_ACCOUNTS.find((a) => a.id === l.accountId);
        const cc = l.costCenterId ? DEMO_COST_CENTERS.find((c) => c.id === l.costCenterId) : null;
        return {
          id: `demo-jel-${Date.now()}-${idx}`,
          journalEntryId: entryId,
          lineNo: idx + 1,
          accountId: l.accountId,
          accountCode: acct?.code || '',
          accountNameAr: acct?.nameAr || '',
          accountType: acct?.accountType || 'asset',
          costCenterId: l.costCenterId || null,
          costCenterCode: cc?.code || null,
          costCenterNameAr: cc?.nameAr || null,
          description: l.description?.trim() || null,
          debitUnits: l.debitUnits,
          creditUnits: l.creditUnits,
          currencyCode: DEMO_ACCOUNTING_SETTINGS.baseCurrencyCode,
          exchangeRate: 1,
        };
      });
      return;
    }

    const supabase = requireLiveClient();
    const linesPayload = input.lines.map((l) => ({
      account_id: l.accountId,
      cost_center_id: l.costCenterId || null,
      description: l.description?.trim() || null,
      debit: unitsToNumber(l.debitUnits),
      credit: unitsToNumber(l.creditUnits),
    }));

    const {error} = await supabase.rpc('update_draft_journal_entry', {
      p_entry_id: entryId,
      p_entry_date: input.entryDate,
      p_description: input.description.trim(),
      p_reference_no: input.referenceNo?.trim() || null,
      p_fiscal_period_id: input.fiscalPeriodId,
      p_lines: linesPayload,
    });

    if (error) throw new Error(mapAccountingError(error.message));
  },

  async submitJournalEntry(isDemoMode: boolean, entryId: string, notes?: string): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_JOURNAL_ENTRIES.find((e) => e.id === entryId);
      if (!target) throw new Error('القيد غير موجود.');
      target.status = 'pending_approval';
      target.submittedAt = new Date().toISOString();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('submit_journal_entry', {
      p_entry_id: entryId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(mapAccountingError(error.message));
  },

  async approveJournalEntry(isDemoMode: boolean, entryId: string, notes?: string): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_JOURNAL_ENTRIES.find((e) => e.id === entryId);
      if (!target) throw new Error('القيد غير موجود.');
      target.status = 'approved';
      target.approvedAt = new Date().toISOString();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('approve_journal_entry', {
      p_entry_id: entryId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(mapAccountingError(error.message));
  },

  async rejectJournalEntry(isDemoMode: boolean, entryId: string, reason: string): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_JOURNAL_ENTRIES.find((e) => e.id === entryId);
      if (!target) throw new Error('القيد غير موجود.');
      target.status = 'rejected';
      target.rejectedAt = new Date().toISOString();
      target.rejectionReason = reason.trim();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('reject_journal_entry', {
      p_entry_id: entryId,
      p_reason: reason.trim(),
    });
    if (error) throw new Error(mapAccountingError(error.message));
  },

  async postJournalEntry(isDemoMode: boolean, entryId: string, notes?: string): Promise<void> {
    if (isDemoMode) {
      const target = DEMO_JOURNAL_ENTRIES.find((e) => e.id === entryId);
      if (!target) throw new Error('القيد غير موجود.');
      target.status = 'posted';
      target.postedAt = new Date().toISOString();
      return;
    }
    const supabase = requireLiveClient();
    const {error} = await supabase.rpc('post_journal_entry', {
      p_entry_id: entryId,
      p_notes: notes?.trim() || null,
    });
    if (error) throw new Error(mapAccountingError(error.message));
  },

  async reverseJournalEntry(
    isDemoMode: boolean,
    params: {entryId: string; reversalDate: string; fiscalPeriodId: string; reason: string},
  ): Promise<string> {
    if (isDemoMode) {
      const orig = DEMO_JOURNAL_ENTRIES.find((e) => e.id === params.entryId);
      if (!orig) throw new Error('القيد الأصلي غير موجود.');
      orig.isReversed = true;
      const revId = `demo-rev-${Date.now()}`;
      DEMO_JOURNAL_ENTRIES.unshift({
        ...orig,
        id: revId,
        entryNumber: `DEMO-REV-${String(DEMO_JOURNAL_ENTRIES.length + 1).padStart(4, '0')}`,
        entryDate: params.reversalDate,
        description: `قيد عكسي للقيد ${orig.entryNumber} — ${params.reason}`,
        reversalOfEntryId: orig.id,
        isReversed: false,
        lines: orig.lines.map((l, idx) => ({
          ...l,
          id: `demo-revl-${Date.now()}-${idx}`,
          journalEntryId: revId,
          debitUnits: l.creditUnits,
          creditUnits: l.debitUnits,
        })),
      });
      return revId;
    }
    const supabase = requireLiveClient();
    const {data, error} = await supabase.rpc('reverse_journal_entry', {
      p_entry_id: params.entryId,
      p_reversal_date: params.reversalDate,
      p_fiscal_period_id: params.fiscalPeriodId,
      p_reason: params.reason.trim(),
    });
    if (error) throw new Error(mapAccountingError(error.message));
    return String(data);
  },

  async fetchTrialBalance(
    isDemoMode: boolean,
    filters: AccountingReportFilters = {},
  ): Promise<TrialBalanceRow[]> {
    const accounts = await accountingService.fetchChartOfAccounts(isDemoMode);

    let postedBalances = new Map<string, {debit: number; credit: number}>();
    if (isDemoMode) {
      for (const je of DEMO_JOURNAL_ENTRIES.filter((e) => e.status === 'posted')) {
        if (filters.fromDate && je.entryDate < filters.fromDate) continue;
        if (filters.toDate && je.entryDate > filters.toDate) continue;
        if (filters.fiscalPeriodId && je.fiscalPeriodId !== filters.fiscalPeriodId) continue;
        for (const l of je.lines) {
          if (filters.costCenterId && l.costCenterId !== filters.costCenterId) continue;
          const prev = postedBalances.get(l.accountId) ?? {debit: 0, credit: 0};
          postedBalances.set(l.accountId, {
            debit: prev.debit + l.debitUnits,
            credit: prev.credit + l.creditUnits,
          });
        }
      }
    } else {
      const supabase = requireLiveClient();
      const {data, error} = await supabase.rpc('get_posted_account_balances', {
        p_from_date: filters.fromDate || null,
        p_to_date: filters.toDate || null,
        p_fiscal_period_id: filters.fiscalPeriodId || null,
        p_cost_center_id: filters.costCenterId || null,
      });
      if (error) throw new Error(mapAccountingError(error.message));
      for (const row of (data ?? []) as Record<string, unknown>[]) {
        postedBalances.set(String(row.account_id), {
          debit: parseAmountToUnits(row.total_debit as string | number),
          credit: parseAmountToUnits(row.total_credit as string | number),
        });
      }
    }

    const rows: TrialBalanceRow[] = [];
    for (const acc of accounts) {
      if (acc.isGroup) continue;
      const bal = postedBalances.get(acc.id);
      if (!bal || (bal.debit === 0 && bal.credit === 0)) continue;
      const diff = bal.debit - bal.credit;
      rows.push({
        accountId: acc.id,
        code: acc.code,
        nameAr: acc.nameAr,
        accountType: acc.accountType,
        normalBalance: acc.normalBalance,
        totalDebitUnits: bal.debit,
        totalCreditUnits: bal.credit,
        netDebitUnits: diff > 0 ? diff : 0,
        netCreditUnits: diff < 0 ? Math.abs(diff) : 0,
      });
    }
    return rows.sort((a, b) => a.code.localeCompare(b.code, 'en'));
  },

  async fetchGeneralLedger(
    isDemoMode: boolean,
    filters: AccountingReportFilters = {},
  ): Promise<GeneralLedgerRow[]> {
    const entries = await accountingService.fetchJournalEntries(isDemoMode);
    const posted = entries
      .filter((je) => je.status === 'posted')
      .filter((je) => (!filters.fromDate ? true : je.entryDate >= filters.fromDate))
      .filter((je) => (!filters.toDate ? true : je.entryDate <= filters.toDate))
      .filter((je) => (!filters.fiscalPeriodId ? true : je.fiscalPeriodId === filters.fiscalPeriodId))
      .sort((a, b) =>
        a.entryDate === b.entryDate
          ? a.entryNumber.localeCompare(b.entryNumber, 'en')
          : a.entryDate.localeCompare(b.entryDate),
      );

    const rows: GeneralLedgerRow[] = [];
    for (const je of posted) {
      for (const l of je.lines) {
        if (filters.accountId && l.accountId !== filters.accountId) continue;
        if (filters.costCenterId && l.costCenterId !== filters.costCenterId) continue;
        rows.push({
          lineId: l.id,
          journalEntryId: je.id,
          entryNumber: je.entryNumber,
          entryDate: je.entryDate,
          referenceNo: je.referenceNo,
          entryDescription: je.description,
          lineDescription: l.description,
          accountId: l.accountId,
          accountCode: l.accountCode,
          accountNameAr: l.accountNameAr,
          costCenterNameAr: l.costCenterNameAr,
          debitUnits: l.debitUnits,
          creditUnits: l.creditUnits,
        });
      }
    }
    return rows;
  },

  async fetchAccountStatement(
    isDemoMode: boolean,
    accountId: string,
    filters: AccountingReportFilters = {},
  ): Promise<AccountStatementReport | null> {
    const accounts = await accountingService.fetchChartOfAccounts(isDemoMode);
    const account = accounts.find((a) => a.id === accountId);
    if (!account) return null;

    const allLedger = await accountingService.fetchGeneralLedger(isDemoMode, {
      accountId,
      costCenterId: filters.costCenterId,
      fiscalPeriodId: filters.fiscalPeriodId,
    });

    let openingBalanceUnits = 0;
    const periodMovements: GeneralLedgerRow[] = [];

    for (const row of allLedger) {
      const delta =
        account.normalBalance === 'debit'
          ? row.debitUnits - row.creditUnits
          : row.creditUnits - row.debitUnits;

      if (filters.fromDate && row.entryDate < filters.fromDate) {
        openingBalanceUnits += delta;
        continue;
      }
      if (filters.toDate && row.entryDate > filters.toDate) {
        continue;
      }
      periodMovements.push(row);
    }

    let running = openingBalanceUnits;
    let totalDebitUnits = 0;
    let totalCreditUnits = 0;
    const movements: AccountStatementMovement[] = periodMovements.map((m) => {
      totalDebitUnits += m.debitUnits;
      totalCreditUnits += m.creditUnits;
      const delta =
        account.normalBalance === 'debit'
          ? m.debitUnits - m.creditUnits
          : m.creditUnits - m.debitUnits;
      running += delta;
      return {
        ...m,
        runningBalanceUnits: running,
      };
    });

    return {
      account,
      openingBalanceUnits,
      totalDebitUnits,
      totalCreditUnits,
      closingBalanceUnits: running,
      movements,
    };
  },
};
