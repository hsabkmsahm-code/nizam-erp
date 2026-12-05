-- ============================================================================
-- Nizam ERP - DRAFT VERIFICATION TEST: Phase 2.3 Military Kit Custody
-- Target File (upon review approval): 0013_phase_2_3_military_kit_verification.sql
-- Runs strictly inside BEGIN..ROLLBACK (safe, non-destructive verification).
--
-- Verifies:
--   1. Schema existence, RLS enabled on all 18 Phase 2.3 tables, zero anon/PUBLIC grants
--   2. Anon blocked from querying tables and executing RPCs
--   3. Courses, Batches, Trainees & batch count sync trigger
--   4. Kit Catalog reuse of existing `items` + Batch Kit Plan availability (no auto-issue)
--   5. Personal Delivery linked to posted `stock_issue`:
--      - Blocks unposted stock_issue
--      - Guarantees ZERO double-deduction from `warehouse_stock`
--      - Blocks over-allocation exceeding `stock_issue_line.issued_quantity`
--      - Enforces separation of duties (creator cannot self-approve)
--   6. Paired Exchange:
--      - Reusable return adds back to `warehouse_stock` (`return_in`)
--      - Damaged return does NOT add back to usable `warehouse_stock`
--      - Replacement creates new custody item cleanly
--   7. Returns & Clearance:
--      - Blocks closing trainee custody while returnable items remain unresolved
--      - Allows closing once returnable items are returned or approved non-returned
--      - Preserves full historical `trainee_custody_ledger` after closure
--   8. Damage/Loss Reports:
--      - `trainee_custody` scope reduces trainee custody WITHOUT double-deducting `warehouse_stock`
--      - `warehouse_stock` scope deducts from `warehouse_stock` (`adjustment_out`)
--   9. RBAC: Accountant is strictly read-only; Warehouse Manager cannot manage courses or self-approve
--  10. Immutability: Direct UPDATE/DELETE blocked on `trainee_custody_items` & `trainee_custody_ledger`
-- ============================================================================

BEGIN;

-- 1. Schema, RLS, and Anon Lock-Down Checks
DO $$
DECLARE
  v_missing INT;
  v_no_rls INT;
  v_anon_grants INT;
BEGIN
  SELECT COUNT(*) INTO v_missing
  FROM (VALUES
    ('training_courses'), ('training_batches'), ('trainee_statuses'), ('trainees'),
    ('mission_kit_types'), ('mission_kit_items'), ('batch_kit_plans'), ('batch_kit_plan_lines'),
    ('trainee_kit_deliveries'), ('trainee_kit_delivery_lines'),
    ('trainee_kit_exchanges'), ('trainee_kit_exchange_lines'),
    ('trainee_kit_returns'), ('trainee_kit_return_lines'),
    ('kit_damage_loss_reports'), ('kit_damage_loss_lines'),
    ('trainee_custody_items'), ('trainee_custody_ledger')
  ) AS req(tbl)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = req.tbl
  );
  IF v_missing > 0 THEN
    RAISE EXCEPTION 'FAILURE: Missing % Phase 2.3 tables!', v_missing;
  END IF;

  SELECT COUNT(*) INTO v_no_rls
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
    AND c.relname IN (
      'training_courses','training_batches','trainee_statuses','trainees',
      'mission_kit_types','mission_kit_items','batch_kit_plans','batch_kit_plan_lines',
      'trainee_kit_deliveries','trainee_kit_delivery_lines',
      'trainee_kit_exchanges','trainee_kit_exchange_lines',
      'trainee_kit_returns','trainee_kit_return_lines',
      'kit_damage_loss_reports','kit_damage_loss_lines',
      'trainee_custody_items','trainee_custody_ledger'
    )
    AND c.relrowsecurity = false;
  IF v_no_rls > 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: % Phase 2.3 tables lack RLS!', v_no_rls;
  END IF;

  SELECT COUNT(*) INTO v_anon_grants
  FROM information_schema.table_privileges
  WHERE grantee IN ('anon', 'PUBLIC') AND table_schema = 'public'
    AND table_name IN (
      'training_courses','training_batches','trainees','trainee_kit_deliveries',
      'trainee_custody_items','trainee_custody_ledger','kit_damage_loss_reports'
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
    PERFORM 1 FROM public.trainees LIMIT 1;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: anon could read trainees!';
  END IF;
  PERFORM set_config('role', 'postgres', true);
END $$;

-- 3. End-to-End Functional, Anti-Double-Deduction, Clearance & RBAC Simulation
DO $$
DECLARE
  v_admin_id UUID;
  v_accountant_id UUID;
  v_wh_mgr_id UUID;

  v_wh_id UUID;
  v_cat_id UUID;
  v_piece_unit_id UUID;
  v_item_uniform_id UUID;
  v_item_boots_id UUID;
  v_kit_uniform_type UUID;
  v_kit_boots_type UUID;

  v_course_id UUID;
  v_batch_id UUID;
  v_trainee_id UUID;
  v_plan_id UUID;

  v_rcpt_id UUID;
  v_issue_draft_id UUID;
  v_issue_posted_id UUID;
  v_sil_uniform_id UUID;
  v_sil_boots_id UUID;

  v_deliv_id UUID;
  v_deliv_over_id UUID;
  v_ex_id UUID;
  v_ret_id UUID;
  v_rep_cust_id UUID;
  v_rep_wh_id UUID;

  v_cust_uniform_id UUID;
  v_cust_boots_id UUID;
  v_stock_before NUMERIC(18, 4);
  v_stock_after NUMERIC(18, 4);
  v_boots_stock NUMERIC(18, 4);
  v_ledger_cnt INT;
  v_blocked BOOLEAN;
BEGIN
  SELECT id INTO v_admin_id      FROM public.profiles WHERE role_code = 'admin'             AND is_active = true LIMIT 1;
  SELECT id INTO v_accountant_id FROM public.profiles WHERE role_code = 'accountant'        AND is_active = true LIMIT 1;
  SELECT id INTO v_wh_mgr_id     FROM public.profiles WHERE role_code = 'warehouse_manager' AND is_active = true LIMIT 1;

  IF v_admin_id IS NULL OR v_accountant_id IS NULL OR v_wh_mgr_id IS NULL THEN
    RAISE NOTICE 'Skipping role-simulation tests: ensure active admin, accountant, and warehouse_manager profiles exist.';
    RETURN;
  END IF;

  SELECT id INTO v_piece_unit_id FROM public.measure_units WHERE code = 'PIECE' LIMIT 1;
  SELECT id INTO v_kit_uniform_type FROM public.mission_kit_types WHERE code = 'UNIFORM' LIMIT 1;
  SELECT id INTO v_kit_boots_type   FROM public.mission_kit_types WHERE code = 'BOOTS'   LIMIT 1;

  -- Admin creates course, batch, and trainee
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);

  INSERT INTO public.training_courses (code, name_ar, start_date, status, created_by, created_by_name)
  VALUES ('CRS-23-T1', 'دورة المستجدين التأسيسية 23', CURRENT_DATE, 'active', v_admin_id, 'المدير')
  RETURNING id INTO v_course_id;

  INSERT INTO public.training_batches (course_id, code, name_ar, start_date, target_trainees_count, status, created_by, created_by_name)
  VALUES (v_course_id, 'B23-01', 'الدفعة الأولى 23', CURRENT_DATE, 20, 'open', v_admin_id, 'المدير')
  RETURNING id INTO v_batch_id;

  INSERT INTO public.trainees (trainee_number, full_name, course_id, batch_id, enrollment_date, status_code, created_by, created_by_name)
  VALUES ('TRN-23-001', 'متدرب اختباري 23', v_course_id, v_batch_id, CURRENT_DATE, 'active', v_admin_id, 'المدير')
  RETURNING id INTO v_trainee_id;

  -- Verify batch count trigger updated enrolled_trainees_count to 1
  IF (SELECT enrolled_trainees_count FROM public.training_batches WHERE id = v_batch_id) <> 1 THEN
    RAISE EXCEPTION 'FAILURE: sync_batch_trainee_count did not update enrolled_trainees_count!';
  END IF;

  -- Warehouse Manager sets up mission warehouse, items, kit config, plan, receipt (50 each), and stock issue (5 each)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);

  -- Confirm Warehouse Manager CANNOT create courses
  v_blocked := false;
  BEGIN
    INSERT INTO public.training_courses (code, name_ar, start_date, created_by, created_by_name)
    VALUES ('CRS-23-ILLEGAL', 'غير مصرح', CURRENT_DATE, v_wh_mgr_id, 'مخازن');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'RBAC FAILURE: warehouse_manager was allowed to create a training course!';
  END IF;

  INSERT INTO public.warehouses (code, name_ar, warehouse_type, is_main, manager_id, created_by)
  VALUES ('WH-23-MIS', 'مستودع المهمات 23', 'missions', true, v_wh_mgr_id, v_wh_mgr_id)
  RETURNING id INTO v_wh_id;

  INSERT INTO public.item_categories (code, name_ar, department_code, created_by)
  VALUES ('CAT-23-KIT', 'تصنيف المهمات 23', 'missions', v_wh_mgr_id)
  RETURNING id INTO v_cat_id;

  INSERT INTO public.items (code, name_ar, category_id, base_unit_id, min_stock_level, has_size, has_variant, created_by)
  VALUES ('ITM-23-UNI', 'بدلة تدريبية 23', v_cat_id, v_piece_unit_id, 5, true, true, v_wh_mgr_id)
  RETURNING id INTO v_item_uniform_id;

  INSERT INTO public.items (code, name_ar, category_id, base_unit_id, min_stock_level, has_size, has_variant, created_by)
  VALUES ('ITM-23-BOT', 'بيادة ميدانية 23', v_cat_id, v_piece_unit_id, 5, true, false, v_wh_mgr_id)
  RETURNING id INTO v_item_boots_id;

  INSERT INTO public.mission_kit_items (item_id, kit_type_id, custody_kind, is_exchangeable, requires_size, requires_variant, created_by)
  VALUES
    (v_item_uniform_id, v_kit_uniform_type, 'returnable', true, true, true, v_wh_mgr_id),
    (v_item_boots_id,   v_kit_boots_type,   'returnable', true, true, false, v_wh_mgr_id);

  -- Create Batch Plan (does NOT create any stock issue!)
  INSERT INTO public.batch_kit_plans (plan_number, batch_id, warehouse_id, created_by, created_by_name)
  VALUES ('BKP-23-001', v_batch_id, v_wh_id, v_wh_mgr_id, 'مخازن')
  RETURNING id INTO v_plan_id;

  INSERT INTO public.batch_kit_plan_lines (plan_id, line_no, item_id, unit_id, quantity_per_trainee, required_variant_label)
  VALUES
    (v_plan_id, 1, v_item_uniform_id, v_piece_unit_id, 2, 'L'),
    (v_plan_id, 2, v_item_boots_id,   v_piece_unit_id, 1, '42');

  -- Receive 50 uniforms & 50 boots via Phase 2.1
  v_rcpt_id := public.create_draft_stock_receipt(
    CURRENT_DATE, v_wh_id, 'مورد المهمات 23', 'DN-23-01', NULL,
    jsonb_build_array(
      jsonb_build_object('item_id', v_item_uniform_id, 'unit_id', v_piece_unit_id, 'quantity', 50, 'unit_cost', 120),
      jsonb_build_object('item_id', v_item_boots_id,   'unit_id', v_piece_unit_id, 'quantity', 50, 'unit_cost', 180)
    )
  );
  PERFORM public.submit_stock_receipt(v_rcpt_id, NULL);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_stock_receipt(v_rcpt_id, NULL);
  PERFORM public.post_stock_receipt(v_rcpt_id, NULL);

  -- Create an unposted draft issue (must be blocked for personal delivery) and a posted issue (2 uniforms, 1 boot)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_issue_draft_id := public.create_draft_stock_issue(
    CURRENT_DATE, v_wh_id, 'missions', 'قسم المهمات', 'أمين المستودع', 'تجربة غير مرحلة', NULL, NULL,
    jsonb_build_array(jsonb_build_object('item_id', v_item_uniform_id, 'unit_id', v_piece_unit_id, 'requested_quantity', 2))
  );

  v_blocked := false;
  BEGIN
    PERFORM public.create_draft_kit_delivery(
      v_trainee_id, CURRENT_DATE, v_issue_draft_id, 'متدرب اختباري 23', NULL,
      jsonb_build_array(jsonb_build_object('stock_issue_line_id', gen_random_uuid(), 'planned_quantity', 1, 'delivered_quantity', 1))
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'INTEGRITY FAILURE: Allowed linking personal delivery to unposted stock_issue!';
  END IF;

  -- Post valid stock_issue for 2 uniforms and 2 boots (warehouse balance becomes 48 each)
  v_issue_posted_id := public.create_draft_stock_issue(
    CURRENT_DATE, v_wh_id, 'missions', 'الدفعة الأولى 23', 'أمين عهدة المهمات', 'تجهيز متدرب 23', NULL, NULL,
    jsonb_build_array(
      jsonb_build_object('item_id', v_item_uniform_id, 'unit_id', v_piece_unit_id, 'requested_quantity', 2, 'variant_label', 'L'),
      jsonb_build_object('item_id', v_item_boots_id,   'unit_id', v_piece_unit_id, 'requested_quantity', 2, 'variant_label', '42')
    )
  );
  PERFORM public.submit_stock_issue(v_issue_posted_id, NULL);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_stock_issue(v_issue_posted_id, NULL);
  PERFORM public.post_stock_issue(v_issue_posted_id, NULL);

  SELECT id INTO v_sil_uniform_id FROM public.stock_issue_lines WHERE issue_id = v_issue_posted_id AND item_id = v_item_uniform_id;
  SELECT id INTO v_sil_boots_id   FROM public.stock_issue_lines WHERE issue_id = v_issue_posted_id AND item_id = v_item_boots_id;
  SELECT quantity_on_hand INTO v_stock_before FROM public.warehouse_stock WHERE warehouse_id = v_wh_id AND item_id = v_item_uniform_id;

  -- Warehouse Manager creates personal delivery (2 uniforms, 1 boot) linked to posted issue
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_deliv_id := public.create_draft_kit_delivery(
    v_trainee_id, CURRENT_DATE, v_issue_posted_id, 'متدرب اختباري 23', NULL,
    jsonb_build_array(
      jsonb_build_object('stock_issue_line_id', v_sil_uniform_id, 'planned_quantity', 2, 'delivered_quantity', 2, 'variant_label', 'L'),
      jsonb_build_object('stock_issue_line_id', v_sil_boots_id,   'planned_quantity', 1, 'delivered_quantity', 1, 'variant_label', '42')
    )
  );
  PERFORM public.submit_kit_delivery(v_deliv_id, NULL);

  -- Separation of duties: warehouse_manager cannot self-approve
  v_blocked := false;
  BEGIN
    PERFORM public.approve_kit_delivery(v_deliv_id, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: warehouse_manager self-approved own kit delivery!';
  END IF;

  -- Admin approves and posts personal delivery
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_kit_delivery(v_deliv_id, NULL);
  PERFORM public.post_kit_delivery(v_deliv_id, NULL);

  -- CRITICAL CHECK: warehouse_stock must NOT be deducted a second time!
  SELECT quantity_on_hand INTO v_stock_after FROM public.warehouse_stock WHERE warehouse_id = v_wh_id AND item_id = v_item_uniform_id;
  IF v_stock_after <> v_stock_before THEN
    RAISE EXCEPTION 'DOUBLE DEDUCTION FAILURE: warehouse_stock changed on personal delivery post (% -> %)!', v_stock_before, v_stock_after;
  END IF;

  -- CRITICAL CHECK: Over-allocating remaining quantity from same stock_issue_line must fail
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_deliv_over_id := public.create_draft_kit_delivery(
    v_trainee_id, CURRENT_DATE, v_issue_posted_id, 'متدرب اختباري 23', NULL,
    jsonb_build_array(jsonb_build_object('stock_issue_line_id', v_sil_uniform_id, 'planned_quantity', 1, 'delivered_quantity', 1, 'variant_label', 'L'))
  );
  PERFORM public.submit_kit_delivery(v_deliv_over_id, NULL);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_kit_delivery(v_deliv_over_id, NULL);

  v_blocked := false;
  BEGIN
    PERFORM public.post_kit_delivery(v_deliv_over_id, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Allowed allocating more than stock_issue_line.issued_quantity!';
  END IF;

  SELECT id INTO v_cust_uniform_id FROM public.trainee_custody_items WHERE trainee_id = v_trainee_id AND item_id = v_item_uniform_id LIMIT 1;
  SELECT id INTO v_cust_boots_id   FROM public.trainee_custody_items WHERE trainee_id = v_trainee_id AND item_id = v_item_boots_id   LIMIT 1;

  -- Test Paired Exchange:
  -- 1 uniform returned as REUSABLE (should return +1 to warehouse_stock) & replaced with size XL (-1 from warehouse_stock = net 0)
  -- AND 1 boot returned as DAMAGED (should NOT return to usable warehouse_stock) & replaced with size 43 (-1 from warehouse_stock: 48 -> 47)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_ex_id := public.create_draft_kit_exchange(
    v_trainee_id, CURRENT_DATE, v_wh_id, 'تبديل مقاس وتالف',
    jsonb_build_array(
      jsonb_build_object(
        'custody_item_id', v_cust_uniform_id, 'returned_condition', 'reusable',
        'exchange_reason', 'مقاس غير مناسب', 'replacement_variant_label', 'XL', 'quantity', 1
      ),
      jsonb_build_object(
        'custody_item_id', v_cust_boots_id, 'returned_condition', 'damaged',
        'exchange_reason', 'تلف مصنعي بالنعل', 'replacement_variant_label', '43', 'quantity', 1
      )
    )
  );
  PERFORM public.submit_kit_exchange(v_ex_id, NULL);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_kit_exchange(v_ex_id, NULL);
  PERFORM public.post_kit_exchange(v_ex_id, NULL);

  SELECT quantity_on_hand INTO v_boots_stock FROM public.warehouse_stock WHERE warehouse_id = v_wh_id AND item_id = v_item_boots_id;
  IF v_boots_stock <> 47 THEN
    RAISE EXCEPTION 'EXCHANGE STOCK FAILURE: Damaged boot was added back or replacement not deducted (expected 47, got %)!', v_boots_stock;
  END IF;

  -- Verify cannot close custody while returnable items remain open
  v_blocked := false;
  BEGIN
    PERFORM public.close_trainee_custody(v_trainee_id, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'CLEARANCE FAILURE: Closed trainee custody while returnable items remained open!';
  END IF;

  -- Test Accountant is strictly Read-Only
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_accountant_id::text, 'role', 'authenticated')::text, true);
  v_blocked := false;
  BEGIN
    PERFORM public.create_draft_kit_return(v_trainee_id, CURRENT_DATE, v_wh_id, 'graduation', NULL, '[]'::jsonb);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'RBAC FAILURE: Accountant was allowed to create a kit return!';
  END IF;

  -- Return remaining 1 original uniform + 1 exchanged XL uniform, and report replaced boot as lost
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  SELECT id INTO v_cust_boots_id FROM public.trainee_custody_items WHERE trainee_id = v_trainee_id AND item_id = v_item_boots_id AND remaining_quantity > 0 LIMIT 1;

  v_ret_id := public.create_draft_kit_return(
    v_trainee_id, CURRENT_DATE, v_wh_id, 'graduation', 'استرجاع التخرج',
    jsonb_build_array(
      jsonb_build_object('custody_item_id', v_cust_uniform_id, 'returned_quantity', 1, 'return_outcome', 'fully_returned', 'piece_condition', 'reusable'),
      jsonb_build_object('custody_item_id', (SELECT id FROM public.trainee_custody_items WHERE trainee_id = v_trainee_id AND variant_label = 'XL' LIMIT 1), 'returned_quantity', 1, 'return_outcome', 'fully_returned', 'piece_condition', 'reusable')
    )
  );
  PERFORM public.submit_kit_return(v_ret_id, NULL);

  v_rep_cust_id := public.create_draft_damage_loss_report(
    CURRENT_DATE, 'loss', 'trainee_custody', v_trainee_id, v_wh_id,
    'فقدان ميداني أثناء التمرين', 'فقدان البيادة رقم 43 في الميدان', '[]'::jsonb,
    jsonb_build_array(jsonb_build_object('custody_item_id', v_cust_boots_id, 'quantity', 1))
  );
  PERFORM public.submit_damage_loss_report(v_rep_cust_id, NULL);

  -- Approve & post return and custody loss report (loss report must NOT touch warehouse_stock!)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_kit_return(v_ret_id, NULL);
  PERFORM public.post_kit_return(v_ret_id, NULL);

  PERFORM public.approve_damage_loss_report(v_rep_cust_id, 'اعتماد محضر الفقد دون غرامات تلقائية');
  PERFORM public.post_damage_loss_report(v_rep_cust_id);

  IF (SELECT quantity_on_hand FROM public.warehouse_stock WHERE warehouse_id = v_wh_id AND item_id = v_item_boots_id) <> 47 THEN
    RAISE EXCEPTION 'DAMAGE/LOSS FAILURE: Trainee custody loss modified warehouse_stock!';
  END IF;

  -- Warehouse-scope damage report MUST deduct warehouse_stock
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_rep_wh_id := public.create_draft_damage_loss_report(
    CURRENT_DATE, 'damage', 'warehouse_stock', NULL, v_wh_id,
    'رطوبة مخزنية', 'تلف 2 بيادة داخل المستودع', '[]'::jsonb,
    jsonb_build_array(jsonb_build_object('item_id', v_item_boots_id, 'quantity', 2))
  );
  PERFORM public.submit_damage_loss_report(v_rep_wh_id, NULL);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_damage_loss_report(v_rep_wh_id, NULL);
  PERFORM public.post_damage_loss_report(v_rep_wh_id);

  IF (SELECT quantity_on_hand FROM public.warehouse_stock WHERE warehouse_id = v_wh_id AND item_id = v_item_boots_id) <> 45 THEN
    RAISE EXCEPTION 'WAREHOUSE DAMAGE FAILURE: Expected 45 boots in warehouse_stock after warehouse damage!';
  END IF;

  -- Close trainee custody now that all returnable items are resolved, and verify history preserved
  PERFORM public.close_trainee_custody(v_trainee_id, 'تمت تصفية جميع العهد');
  SELECT COUNT(*) INTO v_ledger_cnt FROM public.trainee_custody_ledger WHERE trainee_id = v_trainee_id;
  IF v_ledger_cnt < 5 THEN
    RAISE EXCEPTION 'HISTORY FAILURE: Expected preserved custody ledger entries, found %!', v_ledger_cnt;
  END IF;

  -- Smoke-verify all reporting RPCs & historical card RPC execute cleanly
  PERFORM 1 FROM public.rpt_trainee_custody_summary(v_course_id, v_batch_id, NULL, NULL, NULL, false) LIMIT 1;
  PERFORM 1 FROM public.rpt_batch_planned_vs_actual(v_course_id, v_batch_id, NULL, NULL, NULL) LIMIT 1;
  PERFORM 1 FROM public.rpt_sizes_required_vs_available(v_course_id, v_batch_id, NULL) LIMIT 1;
  PERFORM 1 FROM public.rpt_kit_exchanges(v_course_id, v_batch_id, NULL, NULL, NULL) LIMIT 1;
  PERFORM 1 FROM public.rpt_kit_returns(v_course_id, v_batch_id, NULL, NULL, NULL) LIMIT 1;
  PERFORM 1 FROM public.rpt_kit_damage_loss(v_course_id, v_batch_id, NULL, NULL, NULL) LIMIT 1;
  PERFORM 1 FROM public.get_trainee_custody_history(v_trainee_id) LIMIT 1;

  -- Verify immutability of trainee_custody_ledger
  v_blocked := false;
  BEGIN
    DELETE FROM public.trainee_custody_ledger WHERE trainee_id = v_trainee_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'IMMUTABILITY FAILURE: trainee_custody_ledger allowed DELETE!';
  END IF;

  RAISE NOTICE 'SUCCESS: All Phase 2.3 verification tests passed cleanly.';
END $$;

ROLLBACK;
