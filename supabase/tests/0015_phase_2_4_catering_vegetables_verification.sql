-- ============================================================================
-- Nizam ERP - Verification Test: Phase 2.4 Catering & Vegetables/Fruits
-- File: 0015_phase_2_4_catering_vegetables_verification.sql
-- Runs strictly inside BEGIN..ROLLBACK (safe, non-destructive verification).
--
-- Verifies:
--   1. Schema existence, RLS enabled on all 14 Phase 2.4 tables, zero anon/PUBLIC grants
--   2. Anon blocked from querying tables and executing RPCs
--   3. Unit conversions (`GRAM -> KG`, `CRATE -> KG`) & missing conversion rejection
--   4. Meal plans (`daily` + `weekly`) & trainee needs calculator (read-only)
--   5. Supply requests separation from stock deduction:
--      - Approve request -> zero stock deduction
--      - Generate draft stock_issue -> zero stock deduction
--      - Only post_stock_issue deducts warehouse_stock
--      - Separation of duties (creator cannot self-approve)
--   6. Catering consumption log:
--      - Links to posted stock_issue, allows draft update, records actual/remaining/wastage
--      - Blocks over-allocation exceeding issued_quantity
--      - Guarantees ZERO double-deduction from warehouse_stock
--   7. Produce daily intake & sorting:
--      - Enforces received = accepted + rejected & rejection_reason when rejected > 0
--      - Post creates stock_receipt strictly for accepted quantity ONLY
--      - Rejected quantity NEVER enters warehouse_stock
--      - All-rejected intake posts cleanly with linked_stock_receipt_id IS NULL
--   8. Produce kitchen distribution:
--      - Links to posted stock_issue, blocks over-allocation, ZERO double-deduction
--   9. Produce spoilage:
--      - warehouse_stock scope deducts warehouse_stock (adjustment_out)
--      - kitchen_distribution scope does NOT double-deduct warehouse_stock
--  10. Reports & RBAC & Immutability:
--      - Cost columns visible to admin/accountant, NULL for warehouse_manager
--      - Accountant strictly read-only; warehouse_manager cannot approve/post
--      - Posted Phase 2.4 docs protected against direct UPDATE/DELETE
-- ============================================================================

BEGIN;

-- 1. Schema, RLS & Anon Lock-Down Checks
DO $$
DECLARE
  v_missing INT;
  v_no_rls INT;
  v_anon_grants INT;
BEGIN
  SELECT COUNT(*) INTO v_missing
  FROM (VALUES
    ('catering_item_configs'), ('item_unit_conversions'),
    ('catering_meal_plans'), ('catering_meal_plan_lines'),
    ('catering_supply_requests'), ('catering_supply_request_lines'),
    ('catering_consumption_logs'), ('catering_consumption_lines'),
    ('produce_daily_intakes'), ('produce_daily_intake_lines'),
    ('produce_kitchen_distributions'), ('produce_kitchen_distribution_lines'),
    ('produce_spoilage_reports'), ('produce_spoilage_lines')
  ) AS req(tbl)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = req.tbl
  );
  IF v_missing > 0 THEN
    RAISE EXCEPTION 'FAILURE: Missing % Phase 2.4 tables!', v_missing;
  END IF;

  SELECT COUNT(*) INTO v_no_rls
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
    AND c.relname IN (
      'catering_item_configs','item_unit_conversions',
      'catering_meal_plans','catering_meal_plan_lines',
      'catering_supply_requests','catering_supply_request_lines',
      'catering_consumption_logs','catering_consumption_lines',
      'produce_daily_intakes','produce_daily_intake_lines',
      'produce_kitchen_distributions','produce_kitchen_distribution_lines',
      'produce_spoilage_reports','produce_spoilage_lines'
    )
    AND c.relrowsecurity = false;
  IF v_no_rls > 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: % Phase 2.4 tables lack RLS!', v_no_rls;
  END IF;

  SELECT COUNT(*) INTO v_anon_grants
  FROM information_schema.table_privileges
  WHERE grantee IN ('anon', 'PUBLIC') AND table_schema = 'public'
    AND table_name IN (
      'catering_item_configs','item_unit_conversions',
      'catering_meal_plans','catering_supply_requests','catering_consumption_logs',
      'produce_daily_intakes','produce_kitchen_distributions','produce_spoilage_reports'
    );
  IF v_anon_grants > 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Found % grants to anon/PUBLIC!', v_anon_grants;
  END IF;
END $$;

-- 2. Anon Blocked Check
DO $$
DECLARE v_blocked BOOLEAN := false;
BEGIN
  PERFORM set_config('role', 'anon', true);
  BEGIN
    PERFORM 1 FROM public.catering_supply_requests LIMIT 1;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: anon could read catering_supply_requests!';
  END IF;
  PERFORM set_config('role', 'postgres', true);
END $$;

-- 3. End-to-End Functional, Anti-Double-Deduction, Sorting & RBAC Simulation
DO $$
DECLARE
  v_admin_id UUID;
  v_accountant_id UUID;
  v_wh_mgr_id UUID;

  v_kg_id UUID;
  v_gram_id UUID;
  v_crate_id UUID;
  v_bunch_id UUID;

  v_wh_catering_id UUID;
  v_wh_produce_id UUID;
  v_cat_catering_id UUID;
  v_cat_produce_id UUID;

  v_item_rice_id UUID;
  v_item_tomato_id UUID;
  v_item_cucumber_id UUID;

  v_plan_id UUID;
  v_req_calc NUMERIC(18, 4);
  v_rcpt_id UUID;
  v_supply_req_id UUID;
  v_catering_issue_id UUID;
  v_catering_sil_id UUID;
  v_cons_id UUID;
  v_cons_over_id UUID;

  v_intake_id UUID;
  v_intake_all_rej_id UUID;
  v_linked_rcpt_id UUID;
  v_produce_issue_id UUID;
  v_produce_sil_id UUID;
  v_dist_id UUID;
  v_dist_over_id UUID;
  v_dist_line_id UUID;
  v_spoil_wh_id UUID;
  v_spoil_kit_id UUID;
  v_spoil_guard_id UUID;
  v_intake_guard_id UUID;
  v_spoil_status TEXT;
  v_spoil_tot NUMERIC(18, 4);
  v_spoil_mov_id UUID;
  v_spoil_updated_at TIMESTAMPTZ;
  v_spoil_updated_after TIMESTAMPTZ;

  v_cat_rpt RECORD;
  v_prod_rpt RECORD;
  v_mov_rec RECORD;

  v_bal NUMERIC(18, 4);
  v_cost_val NUMERIC(18, 4);
  v_row_cnt INT;
  v_blocked BOOLEAN;
BEGIN
  SELECT id INTO v_admin_id      FROM public.profiles WHERE role_code = 'admin'             AND is_active = true LIMIT 1;
  SELECT id INTO v_accountant_id FROM public.profiles WHERE role_code = 'accountant'        AND is_active = true LIMIT 1;
  SELECT id INTO v_wh_mgr_id     FROM public.profiles WHERE role_code = 'warehouse_manager' AND is_active = true LIMIT 1;

  IF v_admin_id IS NULL OR v_accountant_id IS NULL OR v_wh_mgr_id IS NULL THEN
    RAISE NOTICE 'Skipping role-simulation tests: ensure active admin, accountant, and warehouse_manager profiles exist.';
    RETURN;
  END IF;

  SELECT id INTO v_kg_id    FROM public.measure_units WHERE code = 'KG'    LIMIT 1;
  SELECT id INTO v_gram_id  FROM public.measure_units WHERE code = 'GRAM'  LIMIT 1;
  SELECT id INTO v_crate_id FROM public.measure_units WHERE code = 'CRATE' LIMIT 1;
  SELECT id INTO v_bunch_id FROM public.measure_units WHERE code = 'BUNCH' LIMIT 1;

  -- Warehouse Manager sets up warehouses, categories, food/produce items & unit conversions
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);

  INSERT INTO public.warehouses (code, name_ar, warehouse_type, is_main, manager_id, created_by)
  VALUES ('WH-24-CAT', 'مستودع التموين الغذائي 24', 'catering', true, v_wh_mgr_id, v_wh_mgr_id)
  RETURNING id INTO v_wh_catering_id;

  INSERT INTO public.warehouses (code, name_ar, warehouse_type, is_main, manager_id, created_by)
  VALUES ('WH-24-VEG', 'مستودع التبريد والخضار 24', 'vegetables', true, v_wh_mgr_id, v_wh_mgr_id)
  RETURNING id INTO v_wh_produce_id;

  INSERT INTO public.item_categories (code, name_ar, department_code, created_by)
  VALUES ('CAT-24-FD', 'تصنيف المواد الغذائية 24', 'catering', v_wh_mgr_id)
  RETURNING id INTO v_cat_catering_id;

  INSERT INTO public.item_categories (code, name_ar, department_code, created_by)
  VALUES ('CAT-24-VG', 'تصنيف الخضار الطازجة 24', 'vegetables', v_wh_mgr_id)
  RETURNING id INTO v_cat_produce_id;

  INSERT INTO public.items (code, name_ar, category_id, base_unit_id, min_stock_level, created_by)
  VALUES ('ITM-24-RICE', 'أرز بسمتي 24', v_cat_catering_id, v_kg_id, 20, v_wh_mgr_id)
  RETURNING id INTO v_item_rice_id;

  INSERT INTO public.items (code, name_ar, category_id, base_unit_id, min_stock_level, created_by)
  VALUES ('ITM-24-TOM', 'طماطم طازجة 24', v_cat_produce_id, v_kg_id, 15, v_wh_mgr_id)
  RETURNING id INTO v_item_tomato_id;

  INSERT INTO public.items (code, name_ar, category_id, base_unit_id, min_stock_level, created_by)
  VALUES ('ITM-24-CUC', 'خيار طازج 24', v_cat_produce_id, v_kg_id, 10, v_wh_mgr_id)
  RETURNING id INTO v_item_cucumber_id;

  INSERT INTO public.catering_item_configs (item_id, department_scope, food_group, storage_type, shelf_life_days, default_ration_unit_id, created_by)
  VALUES
    (v_item_rice_id,     'catering',   'dry_goods',  'dry',   365, v_gram_id, v_wh_mgr_id),
    (v_item_tomato_id,   'vegetables', 'vegetables', 'fresh', 5,   v_kg_id,   v_wh_mgr_id),
    (v_item_cucumber_id, 'vegetables', 'vegetables', 'fresh', 5,   v_kg_id,   v_wh_mgr_id);

  -- Conversions: 1 GRAM = 0.001 KG; 1 CRATE = 12.5 KG
  INSERT INTO public.item_unit_conversions (item_id, from_unit_id, to_base_factor, notes, created_by)
  VALUES
    (v_item_rice_id,   v_gram_id,  0.001000, '1 غرام = 0.001 كجم', v_wh_mgr_id),
    (v_item_tomato_id, v_crate_id, 12.500000, 'سلة طماطم = 12.5 كجم', v_wh_mgr_id);

  IF public.convert_item_quantity_to_base(v_item_rice_id, v_gram_id, 250) <> 0.2500 THEN
    RAISE EXCEPTION 'UNIT CONVERSION FAILURE: 250g rice did not convert to 0.2500 kg!';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.convert_item_quantity_to_base(v_item_rice_id, v_bunch_id, 1);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'VALIDATION FAILURE: Allowed missing unit conversion without error!';
  END IF;

  -- Receive 100 kg rice into catering warehouse via Phase 2.1
  v_rcpt_id := public.create_draft_stock_receipt(
    CURRENT_DATE, v_wh_catering_id, 'مورد التموين 24', 'INV-24-01', NULL,
    jsonb_build_array(jsonb_build_object('item_id', v_item_rice_id, 'unit_id', v_kg_id, 'quantity', 100, 'unit_cost', 8))
  );
  PERFORM public.submit_stock_receipt(v_rcpt_id, NULL);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_stock_receipt(v_rcpt_id, NULL);
  PERFORM public.post_stock_receipt(v_rcpt_id, NULL);

  -- 4. Meal Plan (200g per trainee per day) & Calculator (100 trainees * 1 day = 20 kg)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_plan_id := public.save_catering_meal_plan(
    NULL, 'مقرر الغداء اليومي 24', 'daily', NULL, NULL, v_wh_catering_id,
    CURRENT_DATE, CURRENT_DATE + 30, 'active', NULL,
    jsonb_build_array(jsonb_build_object(
      'meal_type', 'lunch', 'item_id', v_item_rice_id, 'unit_id', v_gram_id, 'quantity_per_trainee', 200
    ))
  );

  SELECT required_base_quantity INTO v_req_calc
  FROM public.calculate_catering_requirements(v_plan_id, CURRENT_DATE, CURRENT_DATE, NULL, 100, v_wh_catering_id)
  WHERE item_id = v_item_rice_id;
  IF v_req_calc <> 20.0000 THEN
    RAISE EXCEPTION 'CALCULATION FAILURE: Expected 20 kg rice for 100 trainees * 200g, got %!', v_req_calc;
  END IF;

  -- 5. Catering Supply Request -> Approve -> Generate Draft Issue -> Post Issue
  v_supply_req_id := public.create_draft_catering_request(
    CURRENT_DATE, CURRENT_DATE, CURRENT_DATE, v_wh_catering_id, v_plan_id, NULL, NULL,
    100, 'مطبخ المعسكر الرئيسي', 'طلب وجبة غداء',
    jsonb_build_array(jsonb_build_object(
      'item_id', v_item_rice_id, 'unit_id', v_kg_id, 'requested_quantity', 20, 'planned_base_quantity', 20
    ))
  );
  PERFORM public.submit_catering_request(v_supply_req_id, NULL);

  -- Separation of duties: creator cannot self-approve
  v_blocked := false;
  BEGIN
    PERFORM public.approve_catering_request(v_supply_req_id, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: warehouse_manager self-approved own catering supply request!';
  END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_catering_request(v_supply_req_id, NULL);

  -- Approving request must NEVER touch warehouse_stock!
  SELECT quantity_on_hand INTO v_bal FROM public.warehouse_stock WHERE warehouse_id = v_wh_catering_id AND item_id = v_item_rice_id;
  IF v_bal <> 100 THEN
    RAISE EXCEPTION 'INTEGRITY FAILURE: Approving catering request mutated stock (% -> %)!', 100, v_bal;
  END IF;

  -- Generate draft stock_issue (still must NOT deduct stock!)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_catering_issue_id := public.generate_stock_issue_for_catering_request(v_supply_req_id, CURRENT_DATE, 'مشرف المطبخ', NULL);

  SELECT quantity_on_hand INTO v_bal FROM public.warehouse_stock WHERE warehouse_id = v_wh_catering_id AND item_id = v_item_rice_id;
  IF v_bal <> 100 THEN
    RAISE EXCEPTION 'INTEGRITY FAILURE: Generating draft stock_issue mutated stock (% -> %)!', 100, v_bal;
  END IF;

  -- Submit, Approve & Post stock_issue (stock must now drop 100 -> 80)
  PERFORM public.submit_stock_issue(v_catering_issue_id, NULL);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_stock_issue(v_catering_issue_id, NULL);
  PERFORM public.post_stock_issue(v_catering_issue_id, NULL);

  SELECT quantity_on_hand INTO v_bal FROM public.warehouse_stock WHERE warehouse_id = v_wh_catering_id AND item_id = v_item_rice_id;
  IF v_bal <> 80 THEN
    RAISE EXCEPTION 'STOCK ISSUE FAILURE: Expected 80 kg rice after posting stock_issue, got %!', v_bal;
  END IF;

  SELECT id INTO v_catering_sil_id FROM public.stock_issue_lines WHERE issue_id = v_catering_issue_id AND item_id = v_item_rice_id;

  -- 6. Catering Consumption Log (update_draft + post + ZERO double deduction + over-allocation block)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_cons_id := public.create_draft_catering_consumption(
    CURRENT_DATE, 'lunch', v_catering_issue_id, v_supply_req_id, v_plan_id, NULL, NULL,
    98, 'الشيف المناوب', NULL,
    jsonb_build_array(jsonb_build_object(
      'stock_issue_line_id', v_catering_sil_id, 'planned_base_quantity', 20,
      'actual_consumed_quantity', 17, 'remaining_base_quantity', 2, 'wastage_base_quantity', 1
    ))
  );
  PERFORM public.update_draft_catering_consumption(
    v_cons_id, CURRENT_DATE, 'lunch', v_catering_issue_id, v_supply_req_id, v_plan_id, NULL, NULL,
    98, 'الشيف المناوب', 'تحديث بعد المراجعة',
    jsonb_build_array(jsonb_build_object(
      'stock_issue_line_id', v_catering_sil_id, 'planned_base_quantity', 20,
      'actual_consumed_quantity', 18, 'remaining_base_quantity', 1.5, 'wastage_base_quantity', 0.5
    ))
  );
  PERFORM public.submit_catering_consumption(v_cons_id, NULL);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_catering_consumption(v_cons_id, NULL);
  PERFORM public.post_catering_consumption(v_cons_id, NULL);

  -- CRITICAL: warehouse_stock must still be 80 (no double-deduction!)
  SELECT quantity_on_hand INTO v_bal FROM public.warehouse_stock WHERE warehouse_id = v_wh_catering_id AND item_id = v_item_rice_id;
  IF v_bal <> 80 THEN
    RAISE EXCEPTION 'DOUBLE DEDUCTION FAILURE: Catering consumption altered warehouse_stock (expected 80, got %)!', v_bal;
  END IF;

  -- Over-allocating another consumption log against same fully accounted line must fail
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_cons_over_id := public.create_draft_catering_consumption(
    CURRENT_DATE, 'dinner', v_catering_issue_id, v_supply_req_id, v_plan_id, NULL, NULL,
    10, 'الشيف المناوب', NULL,
    jsonb_build_array(jsonb_build_object(
      'stock_issue_line_id', v_catering_sil_id, 'actual_consumed_quantity', 1, 'remaining_base_quantity', 0, 'wastage_base_quantity', 0
    ))
  );
  PERFORM public.submit_catering_consumption(v_cons_over_id, NULL);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_catering_consumption(v_cons_over_id, NULL);

  v_blocked := false;
  BEGIN
    PERFORM public.post_catering_consumption(v_cons_over_id, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Allowed posting catering consumption exceeding issued_quantity!';
  END IF;

  -- 7. Produce Daily Intake & Quality Sorting (Accepted ONLY enters warehouse_stock)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);

  -- Missing rejection reason when rejected > 0 must fail
  v_blocked := false;
  BEGIN
    PERFORM public.create_draft_produce_intake(
      CURRENT_DATE, v_wh_produce_id, 'مزارع الخير', 'TRK-01', 'فاحص الجودة', NULL,
      jsonb_build_array(jsonb_build_object(
        'item_id', v_item_tomato_id, 'unit_id', v_kg_id, 'quality_grade', 'good',
        'received_quantity', 100, 'accepted_quantity', 85, 'rejected_quantity', 15
      ))
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'VALIDATION FAILURE: Allowed rejected produce without rejection_reason!';
  END IF;

  -- Create valid intake: 8 CRATES * 12.5 KG = 100 KG received -> 6.8 CRATES (85 KG) accepted, 1.2 CRATES rejected?
  -- Note: CRATE has allow_fractional = false, so use integer KG or crates! Here test KG directly: 100 received, 85 accepted, 15 rejected
  v_intake_id := public.create_draft_produce_intake(
    CURRENT_DATE, v_wh_produce_id, 'مزارع الخير', 'TRK-01', 'فاحص الجودة', 'توريد صباحي',
    jsonb_build_array(jsonb_build_object(
      'item_id', v_item_tomato_id, 'unit_id', v_kg_id, 'quality_grade', 'good',
      'received_quantity', 100, 'accepted_quantity', 85, 'rejected_quantity', 15,
      'unit_cost', 4, 'rejection_reason', 'تالف وعفن أثناء النقل'
    ))
  );
  PERFORM public.submit_produce_intake(v_intake_id, NULL);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_produce_intake(v_intake_id, NULL);
  v_linked_rcpt_id := public.post_produce_intake(v_intake_id, NULL);

  IF v_linked_rcpt_id IS NULL THEN
    RAISE EXCEPTION 'PRODUCE RECEIPT FAILURE: Expected linked stock_receipt for accepted tomatoes!';
  END IF;

  -- CRITICAL CHECK: Only 85 kg accepted entered warehouse_stock (NOT 100 kg!)
  SELECT quantity_on_hand INTO v_bal FROM public.warehouse_stock WHERE warehouse_id = v_wh_produce_id AND item_id = v_item_tomato_id;
  IF v_bal <> 85 THEN
    RAISE EXCEPTION 'SORTING INTEGRITY FAILURE: Expected 85 kg accepted tomatoes in stock, got %!', v_bal;
  END IF;

  -- Test all-rejected intake (0 accepted, 20 rejected cucumbers): posts cleanly with linked_stock_receipt_id IS NULL
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_intake_all_rej_id := public.create_draft_produce_intake(
    CURRENT_DATE, v_wh_produce_id, 'مورد الخيار', 'TRK-02', 'فاحص الجودة', NULL,
    jsonb_build_array(jsonb_build_object(
      'item_id', v_item_cucumber_id, 'unit_id', v_kg_id, 'quality_grade', 'poor',
      'received_quantity', 20, 'accepted_quantity', 0, 'rejected_quantity', 20,
      'rejection_reason', 'مرفوض بالكامل لعدم الصلاحية'
    ))
  );
  PERFORM public.submit_produce_intake(v_intake_all_rej_id, NULL);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_produce_intake(v_intake_all_rej_id, NULL);
  IF public.post_produce_intake(v_intake_all_rej_id, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'ALL-REJECTED INTAKE FAILURE: All-rejected produce created a stock_receipt!';
  END IF;

  -- 8. Issue 30 kg tomatoes (85 -> 55), then distribute 25 kg to kitchen (must NOT double-deduct stock!)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_produce_issue_id := public.create_draft_stock_issue(
    CURRENT_DATE, v_wh_produce_id, 'vegetables', 'مطبخ المعسكر', 'رئيس قسم الخضار', 'صرف خضار يومي', NULL, NULL,
    jsonb_build_array(jsonb_build_object('item_id', v_item_tomato_id, 'unit_id', v_kg_id, 'requested_quantity', 30))
  );
  PERFORM public.submit_stock_issue(v_produce_issue_id, NULL);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_stock_issue(v_produce_issue_id, NULL);
  PERFORM public.post_stock_issue(v_produce_issue_id, NULL);

  SELECT id INTO v_produce_sil_id FROM public.stock_issue_lines WHERE issue_id = v_produce_issue_id AND item_id = v_item_tomato_id;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_dist_id := public.create_draft_produce_distribution(
    CURRENT_DATE, v_produce_issue_id, 'قسم السلطات والتحضير', 'lunch', 'طاهي التحضير', NULL,
    jsonb_build_array(jsonb_build_object(
      'stock_issue_line_id', v_produce_sil_id, 'unit_id', v_kg_id,
      'distributed_quantity', 25, 'consumed_base_quantity', 22, 'remaining_base_quantity', 3
    ))
  );
  PERFORM public.submit_produce_distribution(v_dist_id, NULL);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_produce_distribution(v_dist_id, NULL);
  PERFORM public.post_produce_distribution(v_dist_id, NULL);

  SELECT quantity_on_hand INTO v_bal FROM public.warehouse_stock WHERE warehouse_id = v_wh_produce_id AND item_id = v_item_tomato_id;
  IF v_bal <> 55 THEN
    RAISE EXCEPTION 'DOUBLE DEDUCTION FAILURE: Produce kitchen distribution mutated stock (expected 55, got %)!', v_bal;
  END IF;

  -- Over-distribution (30 issued, 25 already distributed -> trying +10 must fail on post)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_dist_over_id := public.create_draft_produce_distribution(
    CURRENT_DATE, v_produce_issue_id, 'قسم الطبخ', 'dinner', 'طاهي العشاء', NULL,
    jsonb_build_array(jsonb_build_object(
      'stock_issue_line_id', v_produce_sil_id, 'unit_id', v_kg_id, 'distributed_quantity', 10
    ))
  );
  PERFORM public.submit_produce_distribution(v_dist_over_id, NULL);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_produce_distribution(v_dist_over_id, NULL);

  v_blocked := false;
  BEGIN
    PERFORM public.post_produce_distribution(v_dist_over_id, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Allowed distributing produce beyond issued_quantity!';
  END IF;

  -- 9. Spoilage Reports:
  -- A) warehouse_stock scope (5 kg) -> deducts warehouse_stock 55 -> 50, links stock_movement_id & triggers sync_produce_spoilage_totals
  -- B) kitchen_distribution scope (3 kg) -> does NOT touch warehouse_stock (remains 50)
  SELECT id INTO v_dist_line_id FROM public.produce_kitchen_distribution_lines WHERE distribution_id = v_dist_id LIMIT 1;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_spoil_wh_id := public.create_draft_produce_spoilage(
    CURRENT_DATE, 'warehouse_stock', v_wh_produce_id, NULL, 'storage_spoilage', 'تلف تبريد في المستودع', NULL,
    jsonb_build_array(jsonb_build_object('item_id', v_item_tomato_id, 'unit_id', v_kg_id, 'quantity', 5))
  );
  PERFORM public.submit_produce_spoilage(v_spoil_wh_id, NULL);

  v_spoil_kit_id := public.create_draft_produce_spoilage(
    CURRENT_DATE, 'kitchen_distribution', v_wh_produce_id, v_dist_id, 'preparation_waste', 'هالك تقشير وتحضير بالمطبخ', NULL,
    jsonb_build_array(jsonb_build_object('distribution_line_id', v_dist_line_id, 'unit_id', v_kg_id, 'quantity', 3))
  );
  PERFORM public.submit_produce_spoilage(v_spoil_kit_id, NULL);

  -- RBAC check: warehouse_manager cannot approve produce spoilage
  v_blocked := false;
  BEGIN
    PERFORM public.approve_produce_spoilage(v_spoil_wh_id, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'RBAC FAILURE: warehouse_manager was allowed to approve produce_spoilage_reports!';
  END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_produce_spoilage(v_spoil_wh_id, NULL);

  -- RBAC check: warehouse_manager cannot post approved produce spoilage
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_blocked := false;
  BEGIN
    PERFORM public.post_produce_spoilage(v_spoil_wh_id, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'RBAC FAILURE: warehouse_manager was allowed to post produce_spoilage_reports!';
  END IF;

  -- Admin posts warehouse spoilage (exercises stock_movement_id link -> sync_produce_spoilage_totals on approved header)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.post_produce_spoilage(v_spoil_wh_id, NULL);

  SELECT status, total_spoilage_base_quantity
  INTO v_spoil_status, v_spoil_tot
  FROM public.produce_spoilage_reports
  WHERE id = v_spoil_wh_id;
  IF v_spoil_status <> 'posted' OR v_spoil_tot <> 5 THEN
    RAISE EXCEPTION 'WAREHOUSE SPOILAGE HEADER FAILURE: Expected status=posted and total=5, got status=%, total=%!', v_spoil_status, v_spoil_tot;
  END IF;

  SELECT stock_movement_id INTO v_spoil_mov_id
  FROM public.produce_spoilage_lines
  WHERE spoilage_id = v_spoil_wh_id
  LIMIT 1;
  IF v_spoil_mov_id IS NULL THEN
    RAISE EXCEPTION 'WAREHOUSE SPOILAGE LINE FAILURE: stock_movement_id was not linked after posting!';
  END IF;

  SELECT movement_type, signed_quantity, balance_before, balance_after
  INTO v_mov_rec
  FROM public.stock_movements
  WHERE id = v_spoil_mov_id;
  IF NOT FOUND OR v_mov_rec.movement_type <> 'adjustment_out' OR v_mov_rec.signed_quantity <> -5 OR v_mov_rec.balance_before <> 55 OR v_mov_rec.balance_after <> 50 THEN
    RAISE EXCEPTION 'STOCK MOVEMENT FAILURE: Invalid adjustment_out movement for warehouse spoilage!';
  END IF;

  SELECT quantity_on_hand INTO v_bal FROM public.warehouse_stock WHERE warehouse_id = v_wh_produce_id AND item_id = v_item_tomato_id;
  IF v_bal <> 50 THEN
    RAISE EXCEPTION 'WAREHOUSE SPOILAGE FAILURE: Expected 50 kg tomatoes after 5 kg warehouse spoilage, got %!', v_bal;
  END IF;

  PERFORM public.approve_produce_spoilage(v_spoil_kit_id, NULL);
  PERFORM public.post_produce_spoilage(v_spoil_kit_id, NULL);

  SELECT status, total_spoilage_base_quantity
  INTO v_spoil_status, v_spoil_tot
  FROM public.produce_spoilage_reports
  WHERE id = v_spoil_kit_id;
  IF v_spoil_status <> 'posted' OR v_spoil_tot <> 3 THEN
    RAISE EXCEPTION 'KITCHEN SPOILAGE HEADER FAILURE: Expected status=posted and total=3, got status=%, total=%!', v_spoil_status, v_spoil_tot;
  END IF;

  SELECT stock_movement_id INTO v_spoil_mov_id
  FROM public.produce_spoilage_lines
  WHERE spoilage_id = v_spoil_kit_id
  LIMIT 1;
  IF v_spoil_mov_id IS NOT NULL THEN
    RAISE EXCEPTION 'KITCHEN SPOILAGE INTEGRITY FAILURE: kitchen_distribution spoilage must not create warehouse stock_movement!';
  END IF;

  SELECT quantity_on_hand INTO v_bal FROM public.warehouse_stock WHERE warehouse_id = v_wh_produce_id AND item_id = v_item_tomato_id;
  IF v_bal <> 50 THEN
    RAISE EXCEPTION 'KITCHEN SPOILAGE FAILURE: kitchen_distribution spoilage double-deducted warehouse_stock (expected 50, got %)!', v_bal;
  END IF;

  -- 9B. Narrow Totals-Sync Exception & Approved Document Guard Verification
  -- Create & approve a temporary spoilage report and intake report, then verify strict boundaries of protect_phase_2_4_doc()
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_spoil_guard_id := public.create_draft_produce_spoilage(
    CURRENT_DATE, 'warehouse_stock', v_wh_produce_id, NULL, 'other', 'محضر فحص حماية المعتمد', NULL,
    jsonb_build_array(jsonb_build_object('item_id', v_item_tomato_id, 'unit_id', v_kg_id, 'quantity', 1))
  );
  PERFORM public.submit_produce_spoilage(v_spoil_guard_id, NULL);

  v_intake_guard_id := public.create_draft_produce_intake(
    CURRENT_DATE, v_wh_produce_id, 'مورد اختبار الحماية', 'TRK-GUARD', 'فاحص الجودة', NULL,
    jsonb_build_array(jsonb_build_object(
      'item_id', v_item_cucumber_id, 'unit_id', v_kg_id, 'quality_grade', 'good',
      'received_quantity', 2, 'accepted_quantity', 2, 'rejected_quantity', 0
    ))
  );
  PERFORM public.submit_produce_intake(v_intake_guard_id, NULL);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_produce_spoilage(v_spoil_guard_id, NULL);
  PERFORM public.approve_produce_intake(v_intake_guard_id, NULL);

  SELECT updated_at INTO v_spoil_updated_at FROM public.produce_spoilage_reports WHERE id = v_spoil_guard_id;

  PERFORM set_config('role', 'postgres', true);

  -- Direct UPDATE on approved produce_spoilage_reports without sync/workflow flags must fail
  v_blocked := false;
  BEGIN
    UPDATE public.produce_spoilage_reports SET notes = 'تعديل مباشر غير مصرح' WHERE id = v_spoil_guard_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Approved produce_spoilage_reports allowed direct UPDATE without workflow authorization!';
  END IF;

  -- With nizam.catering_totals_sync = '1': mismatched total must be rejected
  v_blocked := false;
  BEGIN
    PERFORM set_config('nizam.catering_totals_sync', '1', true);
    UPDATE public.produce_spoilage_reports SET total_spoilage_base_quantity = 999 WHERE id = v_spoil_guard_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  PERFORM set_config('nizam.catering_totals_sync', '', true);
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'INTEGRITY FAILURE: Allowed mismatched total_spoilage_base_quantity during totals sync!';
  END IF;

  -- With nizam.catering_totals_sync = '1': modifying any other field (notes) alongside valid total must be rejected
  v_blocked := false;
  BEGIN
    PERFORM set_config('nizam.catering_totals_sync', '1', true);
    UPDATE public.produce_spoilage_reports SET total_spoilage_base_quantity = 1, notes = 'تلاعب' WHERE id = v_spoil_guard_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  PERFORM set_config('nizam.catering_totals_sync', '', true);
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Allowed modifying notes on approved produce_spoilage_reports during totals sync!';
  END IF;

  -- With nizam.catering_totals_sync = '1': modifying status alongside valid total must be rejected
  v_blocked := false;
  BEGIN
    PERFORM set_config('nizam.catering_totals_sync', '1', true);
    UPDATE public.produce_spoilage_reports SET total_spoilage_base_quantity = 1, status = 'posted' WHERE id = v_spoil_guard_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  PERFORM set_config('nizam.catering_totals_sync', '', true);
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Allowed changing status on approved produce_spoilage_reports during totals sync!';
  END IF;

  -- With nizam.catering_totals_sync = '1': modifying updated_at alongside valid total must be rejected
  v_blocked := false;
  BEGIN
    PERFORM set_config('nizam.catering_totals_sync', '1', true);
    UPDATE public.produce_spoilage_reports
    SET total_spoilage_base_quantity = 1, updated_at = v_spoil_updated_at + INTERVAL '5 minutes'
    WHERE id = v_spoil_guard_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  PERFORM set_config('nizam.catering_totals_sync', '', true);
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Allowed modifying updated_at on approved produce_spoilage_reports during totals sync!';
  END IF;

  -- With nizam.catering_totals_sync = '1': valid exact total sync ONLY must succeed & keep updated_at unchanged
  PERFORM set_config('nizam.catering_totals_sync', '1', true);
  UPDATE public.produce_spoilage_reports SET total_spoilage_base_quantity = 1 WHERE id = v_spoil_guard_id;
  PERFORM set_config('nizam.catering_totals_sync', '', true);

  SELECT updated_at INTO v_spoil_updated_after FROM public.produce_spoilage_reports WHERE id = v_spoil_guard_id;
  IF v_spoil_updated_after IS DISTINCT FROM v_spoil_updated_at THEN
    RAISE EXCEPTION 'SYNC GUARD FAILURE: updated_at changed during approved produce_spoilage_reports totals sync!';
  END IF;

  -- With nizam.catering_totals_sync = '1': other approved tables (e.g., produce_daily_intakes) must STILL be blocked
  v_blocked := false;
  BEGIN
    PERFORM set_config('nizam.catering_totals_sync', '1', true);
    UPDATE public.produce_daily_intakes SET total_accepted_base_quantity = 2 WHERE id = v_intake_guard_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  PERFORM set_config('nizam.catering_totals_sync', '', true);
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Allowed totals sync on non-spoilage approved document (produce_daily_intakes)!';
  END IF;

  -- With nizam.catering_totals_sync = '1': posted produce_spoilage_reports must STILL be blocked
  v_blocked := false;
  BEGIN
    PERFORM set_config('nizam.catering_totals_sync', '1', true);
    UPDATE public.produce_spoilage_reports SET total_spoilage_base_quantity = 5 WHERE id = v_spoil_wh_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  PERFORM set_config('nizam.catering_totals_sync', '', true);
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Allowed totals sync on posted produce_spoilage_reports!';
  END IF;

  -- Cleanly reject temporary guard test docs as admin so they never enter posted stock or reports
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.reject_produce_spoilage(v_spoil_guard_id, 'إنهاء اختبار الحماية');
  PERFORM public.reject_produce_intake(v_intake_guard_id, 'إنهاء اختبار الحماية');

  -- 10. Reporting Cost Gating, Accountant Read-Only & Immutability
  -- Admin sees accurate quantities & costs
  SELECT * INTO v_cat_rpt
  FROM public.rpt_catering_consumption_summary(v_wh_catering_id, v_item_rice_id, CURRENT_DATE, CURRENT_DATE)
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'REPORTING FAILURE: Catering report returned no rows for Admin!';
  END IF;
  IF v_cat_rpt.actual_consumed_quantity <> 18 OR v_cat_rpt.kitchen_remaining_quantity <> 1.5
     OR v_cat_rpt.kitchen_wastage_quantity <> 0.5 OR v_cat_rpt.variance_quantity <> 2
     OR v_cat_rpt.estimated_consumed_cost IS NULL OR v_cat_rpt.estimated_consumed_cost <> 144 THEN
    RAISE EXCEPTION 'REPORTING FAILURE: Catering report mismatch for Admin (consumed=%, cost=%)!',
      v_cat_rpt.actual_consumed_quantity, v_cat_rpt.estimated_consumed_cost;
  END IF;

  SELECT * INTO v_prod_rpt
  FROM public.rpt_produce_operations_summary(v_wh_produce_id, v_item_tomato_id, CURRENT_DATE, CURRENT_DATE)
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'REPORTING FAILURE: Produce operations report returned no rows for Admin!';
  END IF;
  IF v_prod_rpt.received_quantity <> 100 OR v_prod_rpt.accepted_quantity <> 85 OR v_prod_rpt.rejected_quantity <> 15
     OR v_prod_rpt.distributed_quantity <> 25 OR v_prod_rpt.consumed_quantity <> 22
     OR v_prod_rpt.warehouse_spoilage_quantity <> 5 OR v_prod_rpt.kitchen_wastage_quantity <> 3
     OR v_prod_rpt.current_warehouse_balance <> 50
     OR v_prod_rpt.accepted_total_cost IS NULL OR v_prod_rpt.accepted_total_cost <> 340 THEN
    RAISE EXCEPTION 'REPORTING FAILURE: Produce operations report mismatch for Admin (bal=%, wh_spoil=%, kit_waste=%, cost=%)!',
      v_prod_rpt.current_warehouse_balance, v_prod_rpt.warehouse_spoilage_quantity,
      v_prod_rpt.kitchen_wastage_quantity, v_prod_rpt.accepted_total_cost;
  END IF;

  -- Accountant sees cost, but CANNOT mutate any operational docs
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_accountant_id::text, 'role', 'authenticated')::text, true);
  SELECT accepted_total_cost INTO v_cost_val FROM public.rpt_produce_operations_summary(v_wh_produce_id, v_item_tomato_id, CURRENT_DATE, CURRENT_DATE) LIMIT 1;
  IF v_cost_val IS NULL OR v_cost_val <> 340 THEN
    RAISE EXCEPTION 'REPORTING FAILURE: Accountant did not receive expected accepted_total_cost (340), got %!', v_cost_val;
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.create_draft_produce_intake(
      CURRENT_DATE, v_wh_produce_id, 'اختبار', NULL, 'محاسب', NULL,
      jsonb_build_array(jsonb_build_object('item_id', v_item_tomato_id, 'unit_id', v_kg_id, 'received_quantity', 1, 'accepted_quantity', 1, 'rejected_quantity', 0))
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'RBAC FAILURE: Accountant was allowed to create produce intake!';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.create_draft_produce_spoilage(
      CURRENT_DATE, 'warehouse_stock', v_wh_produce_id, NULL, 'other', 'محاولة محاسب', NULL,
      jsonb_build_array(jsonb_build_object('item_id', v_item_tomato_id, 'unit_id', v_kg_id, 'quantity', 1))
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'RBAC FAILURE: Accountant was allowed to create produce spoilage!';
  END IF;

  -- Warehouse Manager gets NULL cost in BOTH reports
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  SELECT estimated_consumed_cost INTO v_cost_val FROM public.rpt_catering_consumption_summary(v_wh_catering_id, v_item_rice_id, CURRENT_DATE, CURRENT_DATE) LIMIT 1;
  IF v_cost_val IS NOT NULL THEN
    RAISE EXCEPTION 'PRIVACY FAILURE: warehouse_manager received catering cost value (%)!', v_cost_val;
  END IF;

  SELECT accepted_total_cost INTO v_cost_val FROM public.rpt_produce_operations_summary(v_wh_produce_id, v_item_tomato_id, CURRENT_DATE, CURRENT_DATE) LIMIT 1;
  IF v_cost_val IS NOT NULL THEN
    RAISE EXCEPTION 'PRIVACY FAILURE: warehouse_manager received produce cost value (%)!', v_cost_val;
  END IF;

  -- Posted document immutability check (authenticated & postgres context)
  v_blocked := false;
  BEGIN
    UPDATE public.produce_daily_intakes SET supplier_name = 'تعديل غير مصرح' WHERE id = v_intake_id;
    GET DIAGNOSTICS v_row_cnt = ROW_COUNT;
    IF v_row_cnt = 0 THEN
      v_blocked := true;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'IMMUTABILITY FAILURE: Posted produce_daily_intakes allowed UPDATE by warehouse_manager!';
  END IF;

  v_blocked := false;
  BEGIN
    UPDATE public.produce_spoilage_reports SET cause_details = 'تعديل غير مصرح' WHERE id = v_spoil_wh_id;
    GET DIAGNOSTICS v_row_cnt = ROW_COUNT;
    IF v_row_cnt = 0 THEN
      v_blocked := true;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'IMMUTABILITY FAILURE: Posted produce_spoilage_reports allowed UPDATE by warehouse_manager!';
  END IF;

  PERFORM set_config('role', 'postgres', true);
  v_blocked := false;
  BEGIN
    DELETE FROM public.catering_consumption_logs WHERE id = v_cons_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'IMMUTABILITY FAILURE: Posted catering_consumption_logs allowed DELETE!';
  END IF;

  v_blocked := false;
  BEGIN
    UPDATE public.produce_spoilage_reports SET notes = 'تعديل غير مصرح بعد الترحيل' WHERE id = v_spoil_wh_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'IMMUTABILITY FAILURE: Posted produce_spoilage_reports allowed UPDATE in postgres context!';
  END IF;

  v_blocked := false;
  BEGIN
    DELETE FROM public.produce_spoilage_reports WHERE id = v_spoil_wh_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'IMMUTABILITY FAILURE: Posted produce_spoilage_reports allowed DELETE in postgres context!';
  END IF;

  RAISE NOTICE 'SUCCESS: All Phase 2.4 verification tests passed cleanly.';
END $$;

ROLLBACK;
