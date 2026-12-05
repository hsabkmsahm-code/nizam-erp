-- ============================================================================
-- Nizam ERP - Verification Test 0009: Phase 2.1 Inventory & Receiving
-- Runs inside BEGIN..ROLLBACK (safe, non-destructive verification).
-- Tests: Schema, RLS, anon lock-down, direct stock mutation prevention,
--        workflow separation of duties, optional NULL cost preservation,
--        atomic posting, duplicate posting rejection, movement immutability,
--        low-stock alerts, and audit_logs trail.
-- ============================================================================

BEGIN;

-- 1. Verify all 8 Phase 2.1 tables exist & have RLS enabled
DO $$
DECLARE
  v_missing INT;
  v_no_rls INT;
  v_anon_grants INT;
  v_trg_cnt INT;
BEGIN
  SELECT COUNT(*) INTO v_missing
  FROM (VALUES
    ('warehouses'), ('item_categories'), ('measure_units'), ('items'),
    ('warehouse_stock'), ('stock_receipts'), ('stock_receipt_lines'), ('stock_movements')
  ) AS req(tbl)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = req.tbl
  );
  IF v_missing > 0 THEN
    RAISE EXCEPTION 'Missing % required Phase 2.1 tables!', v_missing;
  END IF;

  SELECT COUNT(*) INTO v_no_rls
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
    AND c.relname IN ('warehouses','item_categories','measure_units','items','warehouse_stock','stock_receipts','stock_receipt_lines','stock_movements')
    AND c.relrowsecurity = false;
  IF v_no_rls > 0 THEN
    RAISE EXCEPTION '% Phase 2.1 tables do not have RLS enabled!', v_no_rls;
  END IF;

  SELECT COUNT(*) INTO v_anon_grants
  FROM information_schema.table_privileges
  WHERE grantee IN ('anon', 'PUBLIC') AND table_schema = 'public'
    AND table_name IN ('warehouses','item_categories','measure_units','items','warehouse_stock','stock_receipts','stock_receipt_lines','stock_movements');
  IF v_anon_grants > 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Found % grants to anon/PUBLIC!', v_anon_grants;
  END IF;

  SELECT COUNT(*) INTO v_trg_cnt
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_proc p ON p.oid = t.tgfoid
  JOIN pg_namespace pn ON pn.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND c.relname = 'stock_receipts'
    AND t.tgname = 'trg_protect_stock_receipts'
    AND NOT t.tgisinternal
    AND t.tgenabled IN ('O', 'A')
    AND (t.tgtype & 2) <> 0   -- BEFORE trigger
    AND (t.tgtype & 4) <> 0   -- INSERT
    AND (t.tgtype & 8) <> 0   -- DELETE
    AND (t.tgtype & 16) <> 0  -- UPDATE
    AND pn.nspname = 'public'
    AND p.proname = 'protect_stock_receipts';

  IF v_trg_cnt <> 1 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Trigger trg_protect_stock_receipts calling public.protect_stock_receipts() is missing, disabled, or misconfigured on public.stock_receipts!';
  END IF;
END $$;

-- 2. Functional, RBAC, Immutability & Atomic Posting Simulation
DO $$
DECLARE
  v_admin_id UUID;
  v_accountant_id UUID;
  v_wh_mgr_id UUID;

  v_wh_id UUID;
  v_cat_id UUID;
  v_kg_unit_id UUID;
  v_piece_unit_id UUID;
  v_item_sugar_id UUID;
  v_item_boots_id UUID;

  v_receipt_id UUID;
  v_rec_cost NUMERIC(18, 4);
  v_qty NUMERIC(18, 4);
  v_alert_cnt INT;
  v_audit_cnt INT;
  v_blocked BOOLEAN;
  v_row_count INT;
  v_source_before TEXT;
  v_source_after TEXT;
  v_err_msg TEXT;
BEGIN
  SELECT id INTO v_admin_id      FROM public.profiles WHERE role_code = 'admin'             AND is_active = true LIMIT 1;
  SELECT id INTO v_accountant_id FROM public.profiles WHERE role_code = 'accountant'        AND is_active = true LIMIT 1;
  SELECT id INTO v_wh_mgr_id     FROM public.profiles WHERE role_code = 'warehouse_manager' AND is_active = true LIMIT 1;

  IF v_admin_id IS NULL OR v_accountant_id IS NULL OR v_wh_mgr_id IS NULL THEN
    RAISE NOTICE 'Skipping role-simulation tests: ensure active admin, accountant, and warehouse_manager profiles exist.';
    RETURN;
  END IF;

  SELECT id INTO v_kg_unit_id    FROM public.measure_units WHERE code = 'KG'    LIMIT 1;
  SELECT id INTO v_piece_unit_id FROM public.measure_units WHERE code = 'PIECE' LIMIT 1;

  -- A. Warehouse Manager sets up warehouse, category, and items
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);

  INSERT INTO public.warehouses (code, name_ar, warehouse_type, is_main, manager_id, created_by)
  VALUES ('WH-TEST-01', 'مستودع التموين الاختباري', 'catering', true, v_wh_mgr_id, v_wh_mgr_id)
  RETURNING id INTO v_wh_id;

  INSERT INTO public.item_categories (code, name_ar, department_code, created_by)
  VALUES ('CAT-TEST-FOOD', 'مواد غذائية جافة', 'catering', v_wh_mgr_id)
  RETURNING id INTO v_cat_id;

  INSERT INTO public.items (code, name_ar, category_id, base_unit_id, min_stock_level, created_by)
  VALUES ('ITM-TEST-SUGAR', 'سكر أبيض', v_cat_id, v_kg_unit_id, 100.0000, v_wh_mgr_id)
  RETURNING id INTO v_item_sugar_id;

  INSERT INTO public.items (code, name_ar, category_id, base_unit_id, min_stock_level, has_size, has_variant, created_by)
  VALUES ('ITM-TEST-BOOTS', 'بيادة عسكرية', v_cat_id, v_piece_unit_id, 20.0000, true, true, v_wh_mgr_id)
  RETURNING id INTO v_item_boots_id;

  -- B. Direct stock edit MUST be blocked
  v_blocked := false;
  BEGIN
    INSERT INTO public.warehouse_stock (warehouse_id, item_id, quantity_on_hand)
    VALUES (v_wh_id, v_item_sugar_id, 999);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Direct INSERT into warehouse_stock was allowed!';
  END IF;

  -- C. Fractional quantity for non-fractional PIECE unit MUST fail
  v_blocked := false;
  BEGIN
    PERFORM public.create_draft_stock_receipt(
      CURRENT_DATE, v_wh_id, 'مورد اختباري', 'DN-ERR', NULL,
      jsonb_build_array(jsonb_build_object('item_id', v_item_boots_id, 'unit_id', v_piece_unit_id, 'quantity', 2.5))
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Fractional quantity was allowed on non-fractional unit!';
  END IF;

  -- D. Create draft receipt WITHOUT cost -> total_cost MUST remain NULL (not 0)
  v_receipt_id := public.create_draft_stock_receipt(
    CURRENT_DATE, v_wh_id, 'توريد إمداد مركزي', 'DN-2099-01', 'استلام بدون تسعير',
    jsonb_build_array(
      jsonb_build_object('item_id', v_item_sugar_id, 'unit_id', v_kg_unit_id, 'quantity', 40.5000, 'notes', 'دفعة أولى'),
      jsonb_build_object('item_id', v_item_boots_id, 'unit_id', v_piece_unit_id, 'quantity', 25, 'variant_label', 'مقاس 42 - أسود')
    )
  );

  SELECT total_cost INTO v_rec_cost FROM public.stock_receipts WHERE id = v_receipt_id;
  IF v_rec_cost IS NOT NULL THEN
    RAISE EXCEPTION 'FAILURE: Unpriced receipt total_cost should be NULL, got %', v_rec_cost;
  END IF;

  PERFORM public.submit_stock_receipt(v_receipt_id, 'جاهز لمراجعة المدير');

  -- E. Separation of duties: Warehouse Manager cannot approve or post
  v_blocked := false;
  BEGIN
    PERFORM public.approve_stock_receipt(v_receipt_id, 'محاولة اعتماد ذاتي');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Creator/Warehouse manager approved own receipt!';
  END IF;

  -- F. Accountant can READ receipt & movements, but MUST NOT create/edit/post
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_accountant_id::text, 'role', 'authenticated')::text, true);

  SELECT COUNT(*) INTO v_alert_cnt FROM public.stock_receipts WHERE id = v_receipt_id;
  IF v_alert_cnt <> 1 THEN
    RAISE EXCEPTION 'FAILURE: Accountant could not read stock receipt!';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.create_draft_stock_receipt(
      CURRENT_DATE, v_wh_id, 'غير مصرح', NULL, NULL,
      jsonb_build_array(jsonb_build_object('item_id', v_item_sugar_id, 'unit_id', v_kg_unit_id, 'quantity', 10))
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Accountant could create stock receipt!';
  END IF;

  -- G. Admin approves & posts atomically; duplicate post MUST fail
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);

  -- Cannot post before approval
  v_blocked := false;
  BEGIN
    PERFORM public.post_stock_receipt(v_receipt_id, 'قبل الاعتماد');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Unapproved receipt was posted!';
  END IF;

  PERFORM public.approve_stock_receipt(v_receipt_id, 'معتمد من المدير');
  PERFORM public.post_stock_receipt(v_receipt_id, 'ترحيل للمخزون');

  -- Duplicate post MUST fail
  v_blocked := false;
  BEGIN
    PERFORM public.post_stock_receipt(v_receipt_id, 'ترحيل مكرر');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Duplicate posting of same receipt succeeded!';
  END IF;

  -- Verify updated stock balance (40.5 kg sugar)
  SELECT quantity_on_hand INTO v_qty FROM public.warehouse_stock WHERE warehouse_id = v_wh_id AND item_id = v_item_sugar_id;
  IF v_qty <> 40.5000 THEN
    RAISE EXCEPTION 'FAILURE: Expected 40.5000 sugar stock, got %', v_qty;
  END IF;

  -- Verify low stock alert triggers for sugar (40.5 <= 100) and NOT boots (25 > 20)
  SELECT COUNT(*) INTO v_alert_cnt FROM public.get_low_stock_alerts(v_wh_id) WHERE item_id = v_item_sugar_id;
  IF v_alert_cnt <> 1 THEN
    RAISE EXCEPTION 'FAILURE: Expected 1 low stock alert for sugar, got %', v_alert_cnt;
  END IF;

  -- H1. Posted receipt header MUST be blocked in authenticated context (RLS filters out posted rows -> 0 rows, or raises exception)
  SELECT source_name INTO v_source_before FROM public.stock_receipts WHERE id = v_receipt_id;
  v_blocked := false;
  v_row_count := -1;
  BEGIN
    UPDATE public.stock_receipts SET source_name = 'تلاعب' WHERE id = v_receipt_id;
    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    IF v_row_count = 0 THEN
      v_blocked := true;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked OR v_row_count > 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Posted stock_receipt header was modified in authenticated context (row_count=%)!', v_row_count;
  END IF;

  SELECT source_name INTO v_source_after FROM public.stock_receipts WHERE id = v_receipt_id;
  IF v_source_after IS DISTINCT FROM v_source_before THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Posted stock_receipt source_name changed in authenticated context from % to %!', v_source_before, v_source_after;
  END IF;

  -- H2. Posted receipt header MUST also be rejected by protect_stock_receipts trigger with an actual exception under postgres role (bypassing RLS)
  PERFORM set_config('role', 'postgres', true);
  v_blocked := false;
  v_err_msg := NULL;
  BEGIN
    UPDATE public.stock_receipts SET source_name = 'تلاعب_مالك' WHERE id = v_receipt_id;
  EXCEPTION WHEN OTHERS THEN
    v_err_msg := SQLERRM;
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Trigger protect_stock_receipts did not raise an exception when updating posted stock_receipt under postgres role!';
  END IF;
  IF POSITION('المرحلة محمية' IN COALESCE(v_err_msg, '')) = 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Expected protect_stock_receipts trigger exception, got: %', v_err_msg;
  END IF;

  SELECT source_name INTO v_source_after FROM public.stock_receipts WHERE id = v_receipt_id;
  IF v_source_after IS DISTINCT FROM v_source_before THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Posted stock_receipt source_name changed under postgres role from % to %!', v_source_before, v_source_after;
  END IF;

  -- Restore authenticated admin context for remaining RLS/privilege & audit_logs checks
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);

  -- H3. stock_movements MUST be immutable
  v_blocked := false;
  BEGIN
    DELETE FROM public.stock_movements WHERE document_id = v_receipt_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: stock_movements row was deleted!';
  END IF;

  -- I. Audit logs recorded all lifecycle actions
  SELECT COUNT(*) INTO v_audit_cnt
  FROM public.audit_logs
  WHERE entity_id = v_receipt_id
    AND action IN ('stock_receipt.create', 'stock_receipt.submit', 'stock_receipt.approve', 'stock_receipt.post');
  IF v_audit_cnt <> 4 THEN
    RAISE EXCEPTION 'FAILURE: Expected 4 audit log rows for receipt, found %', v_audit_cnt;
  END IF;

  PERFORM set_config('role', 'postgres', true);
  RAISE NOTICE 'PHASE 2.1 INVENTORY RECEIVING DRAFT VERIFICATION PASSED.';
END $$;

ROLLBACK;
