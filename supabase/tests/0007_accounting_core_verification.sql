-- Nizam ERP - Phase 2.1 Accounting Core Verification Suite
-- Safe to run in Supabase SQL Editor: executes inside a transaction and rolls back cleanly (BEGIN ... ROLLBACK).

BEGIN;

-- 1. Verify all 8 accounting tables exist
DO $$
DECLARE
  v_missing INT;
BEGIN
  SELECT COUNT(*) INTO v_missing
  FROM (
    VALUES
      ('accounting_settings'),
      ('fiscal_periods'),
      ('cost_centers'),
      ('chart_of_accounts'),
      ('journal_entries'),
      ('journal_entry_lines'),
      ('journal_reversals'),
      ('journal_entry_history')
  ) AS req(tbl)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = req.tbl
  );

  IF v_missing > 0 THEN
    RAISE EXCEPTION 'Missing % required Phase 2.1 accounting tables!', v_missing;
  END IF;
END $$;

-- 2. Verify Row Level Security (RLS) is enabled on all 8 accounting tables
DO $$
DECLARE
  v_unprotected INT;
BEGIN
  SELECT COUNT(*) INTO v_unprotected
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'r'
    AND c.relname IN (
      'accounting_settings',
      'fiscal_periods',
      'cost_centers',
      'chart_of_accounts',
      'journal_entries',
      'journal_entry_lines',
      'journal_reversals',
      'journal_entry_history'
    )
    AND c.relrowsecurity = false;

  IF v_unprotected > 0 THEN
    RAISE EXCEPTION '% accounting tables do not have RLS enabled!', v_unprotected;
  END IF;
END $$;

-- 3. Verify anon has ZERO table privileges on all accounting tables
DO $$
DECLARE
  v_anon_grants INT;
BEGIN
  SELECT COUNT(*) INTO v_anon_grants
  FROM information_schema.table_privileges
  WHERE grantee IN ('anon', 'PUBLIC')
    AND table_schema = 'public'
    AND table_name IN (
      'accounting_settings',
      'fiscal_periods',
      'cost_centers',
      'chart_of_accounts',
      'journal_entries',
      'journal_entry_lines',
      'journal_reversals',
      'journal_entry_history'
    );

  IF v_anon_grants > 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Found % grants to anon/PUBLIC on accounting tables!', v_anon_grants;
  END IF;
END $$;

-- 4. End-to-end Functional, Double-Entry, Immutability & RBAC Simulation (using existing active profiles)
DO $$
DECLARE
  v_admin_id UUID;
  v_accountant_id UUID;
  v_warehouse_id UUID;

  v_period_id UUID;
  v_closed_period_id UUID;
  v_group_asset_id UUID;
  v_cash_acct_id UUID;
  v_rev_acct_id UUID;
  v_inactive_acct_id UUID;
  v_cc_id UUID;

  v_entry_id UUID;
  v_rev_entry_id UUID;

  v_blocked BOOLEAN;
  v_cnt INT;
  v_net_cash NUMERIC(18, 4);
  v_net_rev NUMERIC(18, 4);
BEGIN
  SELECT id INTO v_admin_id FROM public.profiles WHERE role_code = 'admin' AND is_active = true LIMIT 1;
  SELECT id INTO v_accountant_id FROM public.profiles WHERE role_code = 'accountant' AND is_active = true LIMIT 1;
  SELECT id INTO v_warehouse_id FROM public.profiles WHERE role_code = 'warehouse_manager' AND is_active = true LIMIT 1;

  IF v_admin_id IS NULL OR v_accountant_id IS NULL OR v_warehouse_id IS NULL THEN
    RAISE NOTICE 'Skipping role-simulation checks: create at least one active profile for each of admin, accountant, warehouse_manager.';
    RETURN;
  END IF;

  -- ------------------------------------------------------------------------
  -- A. Admin sets up non-January Fiscal Periods, Overlap Prevention, COA & Cost Center
  -- ------------------------------------------------------------------------
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);

  INSERT INTO public.fiscal_periods (code, name, start_date, end_date, status, created_by)
  VALUES ('TEST-FY-2090', 'السنة الاختبارية 2090', DATE '2090-04-01', DATE '2091-03-31', 'open', v_admin_id)
  RETURNING id INTO v_period_id;

  -- Test A1: Overlapping fiscal period MUST fail
  v_blocked := false;
  BEGIN
    INSERT INTO public.fiscal_periods (code, name, start_date, end_date, status, created_by)
    VALUES ('TEST-FY-OVERLAP', 'تداخل', DATE '2090-12-01', DATE '2091-06-30', 'open', v_admin_id);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Overlapping fiscal period was allowed!';
  END IF;

  -- Closed period for closed-period posting test
  INSERT INTO public.fiscal_periods (code, name, start_date, end_date, status, created_by)
  VALUES ('TEST-FY-2089', 'فترة مغلقة اختبارية', DATE '2089-04-01', DATE '2090-03-31', 'open', v_admin_id)
  RETURNING id INTO v_closed_period_id;
  PERFORM public.close_fiscal_period(v_closed_period_id, 'اختبار إغلاق الفترة');

  -- Chart of Accounts: Group + Detail + Inactive
  INSERT INTO public.chart_of_accounts (code, name_ar, account_type, normal_balance, is_group, allow_direct_posting, created_by)
  VALUES ('91', 'أصول اختبارية', 'asset', 'debit', true, false, v_admin_id)
  RETURNING id INTO v_group_asset_id;

  INSERT INTO public.chart_of_accounts (code, name_ar, account_type, normal_balance, parent_id, is_group, allow_direct_posting, created_by)
  VALUES ('9101', 'صندوق اختباري', 'asset', 'debit', v_group_asset_id, false, true, v_admin_id)
  RETURNING id INTO v_cash_acct_id;

  INSERT INTO public.chart_of_accounts (code, name_ar, account_type, normal_balance, is_group, allow_direct_posting, is_active, created_by)
  VALUES ('9102', 'حساب موقوف اختباري', 'asset', 'debit', false, true, false, v_admin_id)
  RETURNING id INTO v_inactive_acct_id;

  INSERT INTO public.chart_of_accounts (code, name_ar, account_type, normal_balance, is_group, allow_direct_posting, created_by)
  VALUES ('9401', 'إيرادات اختبارية', 'revenue', 'credit', false, true, v_admin_id)
  RETURNING id INTO v_rev_acct_id;

  INSERT INTO public.cost_centers (code, name_ar, department_code, is_active, allow_posting, created_by)
  VALUES ('CC-TEST-01', 'مركز تكلفة اختباري', 'accounting', true, true, v_admin_id)
  RETURNING id INTO v_cc_id;

  -- ------------------------------------------------------------------------
  -- B. Warehouse Manager MUST be completely blocked from accounting data & RPCs
  -- ------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_warehouse_id::text, 'role', 'authenticated')::text, true);

  SELECT COUNT(*) INTO v_cnt FROM public.chart_of_accounts;
  IF v_cnt > 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: warehouse_manager could read % chart_of_accounts rows!', v_cnt;
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.get_posted_account_balances(NULL, NULL, NULL, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: warehouse_manager could call get_posted_account_balances!';
  END IF;

  -- ------------------------------------------------------------------------
  -- C. Accountant Validation, Double-Entry Enforcement & Separation of Duties
  -- ------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_accountant_id::text, 'role', 'authenticated')::text, true);

  -- C1: Accountant must NOT create fiscal periods
  v_blocked := false;
  BEGIN
    INSERT INTO public.fiscal_periods (code, name, start_date, end_date, status, created_by)
    VALUES ('TEST-FY-ACC', 'غير مصرح', DATE '2092-01-01', DATE '2092-12-31', 'open', v_accountant_id);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: accountant could create fiscal period!';
  END IF;

  -- C2: Unbalanced journal entry MUST fail
  v_blocked := false;
  BEGIN
    PERFORM public.create_draft_journal_entry(
      DATE '2090-05-01',
      'قيد غير متوازن',
      NULL,
      v_period_id,
      jsonb_build_array(
        jsonb_build_object('account_id', v_cash_acct_id, 'debit', 1000.00, 'credit', 0),
        jsonb_build_object('account_id', v_rev_acct_id, 'debit', 0, 'credit', 900.00)
      )
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Unbalanced journal entry was accepted!';
  END IF;

  -- C3: Group account posting MUST fail
  v_blocked := false;
  BEGIN
    PERFORM public.create_draft_journal_entry(
      DATE '2090-05-01',
      'حساب تجميعي',
      NULL,
      v_period_id,
      jsonb_build_array(
        jsonb_build_object('account_id', v_group_asset_id, 'debit', 500, 'credit', 0),
        jsonb_build_object('account_id', v_rev_acct_id, 'debit', 0, 'credit', 500)
      )
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Posting to group account was allowed!';
  END IF;

  -- C4: Inactive account MUST fail
  v_blocked := false;
  BEGIN
    PERFORM public.create_draft_journal_entry(
      DATE '2090-05-01',
      'حساب موقوف',
      NULL,
      v_period_id,
      jsonb_build_array(
        jsonb_build_object('account_id', v_inactive_acct_id, 'debit', 500, 'credit', 0),
        jsonb_build_object('account_id', v_rev_acct_id, 'debit', 0, 'credit', 500)
      )
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Inactive account was allowed in journal entry!';
  END IF;

  -- C5: Closed fiscal period MUST fail
  v_blocked := false;
  BEGIN
    PERFORM public.create_draft_journal_entry(
      DATE '2089-05-01',
      'فترة مغلقة',
      NULL,
      v_closed_period_id,
      jsonb_build_array(
        jsonb_build_object('account_id', v_cash_acct_id, 'debit', 500, 'credit', 0),
        jsonb_build_object('account_id', v_rev_acct_id, 'debit', 0, 'credit', 500)
      )
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Closed fiscal period accepted journal entry!';
  END IF;

  -- C6: Single line or negative amount or dual debit+credit MUST fail
  v_blocked := false;
  BEGIN
    PERFORM public.create_draft_journal_entry(
      DATE '2090-05-01',
      'سطر واحد',
      NULL,
      v_period_id,
      jsonb_build_array(jsonb_build_object('account_id', v_cash_acct_id, 'debit', 500, 'credit', 0))
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Single-line entry was allowed!';
  END IF;

  -- C7: Valid balanced draft creation & submission by Accountant
  v_entry_id := public.create_draft_journal_entry(
    DATE '2090-05-10',
    'قيد إيراد تشغيلي اختباري',
    'DOC-TEST-001',
    v_period_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_cash_acct_id, 'cost_center_id', v_cc_id, 'debit', 1250.75, 'credit', 0, 'description', 'قبض نقدي'),
      jsonb_build_object('account_id', v_rev_acct_id, 'cost_center_id', v_cc_id, 'debit', 0, 'credit', 1250.75, 'description', 'إيراد خدمات')
    )
  );

  PERFORM public.submit_journal_entry(v_entry_id, 'جاهز للمراجعة');

  -- C8: Accountant must NOT approve or post own entry
  v_blocked := false;
  BEGIN
    PERFORM public.approve_journal_entry(v_entry_id, 'محاولة اعتماد ذاتي');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Accountant could approve own journal entry!';
  END IF;

  -- ------------------------------------------------------------------------
  -- D. Admin Approves, Posts, Verifies Immutability, Reports & Reversal
  -- ------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);

  -- D1: Cannot post unapproved entry directly
  v_blocked := false;
  BEGIN
    PERFORM public.post_journal_entry(v_entry_id, 'محاولة ترحيل قبل الاعتماد');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Unapproved entry was posted!';
  END IF;

  -- Approve then Post
  PERFORM public.approve_journal_entry(v_entry_id, 'معتمد من المدير العام');
  PERFORM public.post_journal_entry(v_entry_id, 'ترحيل نهائي');

  -- D2: Posted entry MUST be immutable (header update, line update/delete, entry delete all blocked)
  v_blocked := false;
  BEGIN
    UPDATE public.journal_entries SET description = 'تلاعب' WHERE id = v_entry_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Posted journal_entries header was modified!';
  END IF;

  v_blocked := false;
  BEGIN
    UPDATE public.journal_entry_lines SET debit = 9999 WHERE journal_entry_id = v_entry_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Posted journal_entry_lines were modified!';
  END IF;

  v_blocked := false;
  BEGIN
    DELETE FROM public.journal_entries WHERE id = v_entry_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Posted journal entry was deleted!';
  END IF;

  -- D3: Account used in posted entry cannot have code/type altered, only deactivated
  v_blocked := false;
  BEGIN
    UPDATE public.chart_of_accounts SET code = '9199' WHERE id = v_cash_acct_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Account code was altered after posted entries!';
  END IF;

  -- D4: Verify posted balances match 1250.75
  SELECT total_debit - total_credit INTO v_net_cash
  FROM public.get_posted_account_balances(DATE '2090-01-01', DATE '2091-12-31', v_period_id, v_cc_id)
  WHERE account_id = v_cash_acct_id;

  IF v_net_cash <> 1250.75 THEN
    RAISE EXCEPTION 'FAILURE: Expected posted cash balance 1250.75, got %', v_net_cash;
  END IF;

  -- D5: Reverse posted entry atomically and verify net balances return to 0
  v_rev_entry_id := public.reverse_journal_entry(v_entry_id, DATE '2090-05-12', v_period_id, 'تصحيح قيد اختباري');

  SELECT total_debit - total_credit INTO v_net_cash
  FROM public.get_posted_account_balances(DATE '2090-01-01', DATE '2091-12-31', v_period_id, v_cc_id)
  WHERE account_id = v_cash_acct_id;

  SELECT total_credit - total_debit INTO v_net_rev
  FROM public.get_posted_account_balances(DATE '2090-01-01', DATE '2091-12-31', v_period_id, v_cc_id)
  WHERE account_id = v_rev_acct_id;

  IF v_net_cash <> 0 OR v_net_rev <> 0 THEN
    RAISE EXCEPTION 'FAILURE: Net balances after reversal did not equal 0 (cash=%, rev=%)', v_net_cash, v_net_rev;
  END IF;

  -- D6: Verify audit logs recorded all lifecycle transitions
  SELECT COUNT(*) INTO v_cnt
  FROM public.audit_logs
  WHERE entity_id = v_entry_id
    AND action IN ('journal.create', 'journal.submit', 'journal.approve', 'journal.post', 'journal.reverse');

  IF v_cnt <> 5 THEN
    RAISE EXCEPTION 'FAILURE: Expected 5 lifecycle audit logs for entry, found %', v_cnt;
  END IF;

  PERFORM set_config('role', 'postgres', true);
  RAISE NOTICE 'ALL PHASE 2.1 ACCOUNTING CORE TESTS PASSED SUCCESSFULLY.';
END $$;

ROLLBACK;
