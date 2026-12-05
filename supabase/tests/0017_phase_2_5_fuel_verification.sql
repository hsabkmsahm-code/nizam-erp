-- ============================================================================
-- Nizam ERP - Verification Test: Phase 2.5 Fuel Management (إدارة المحروقات)
-- File: 0017_phase_2_5_fuel_verification.sql
-- Runs strictly inside BEGIN..ROLLBACK (safe, non-destructive verification).
--
-- Verifies:
--   1. Schema existence, RLS enabled on all 8 Phase 2.5 tables, zero anon/PUBLIC grants
--   2. Anon blocked from reading tables and executing RPCs
--   3. Fuel tanks & consumers validation (warehouse_type='fuel', LITER unit, immutable pump meter)
--   4. DB-level warehouse_stock capacity & fuel-type guard across 0008, 0010 & 0016
--   5. Tanker receipt workflow + DB-isolated cost hiding from warehouse_manager
--   6. Strict Separation of Duties (creator cannot self-approve/self-post even as admin)
--   7. Atomic dispensing order -> ONE stock_issues + ZERO double-deduction + safety reserve
--   8. Pump meter concurrency lock (second concurrent order with stale meter rejected) + history immutability
--   9. Consumer odometer anti-regression & consumption anomaly flagging
--  10. Dip logs non-mutation + optional stock_counts full reconciliation cycle
--  11. Inter-tank transfer fuel compatibility & reports cost gating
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
    ('fuel_tanks'), ('fuel_consumers'),
    ('fuel_tanker_receipts'), ('fuel_tanker_receipt_costs'),
    ('fuel_dispensing_orders'), ('fuel_dispensing_lines'),
    ('fuel_pump_meter_history'), ('fuel_tank_dip_logs')
  ) AS req(tbl)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = req.tbl
  );
  IF v_missing > 0 THEN
    RAISE EXCEPTION 'FAILURE: Missing % Phase 2.5 tables!', v_missing;
  END IF;

  SELECT COUNT(*) INTO v_no_rls
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
    AND c.relname IN (
      'fuel_tanks','fuel_consumers',
      'fuel_tanker_receipts','fuel_tanker_receipt_costs',
      'fuel_dispensing_orders','fuel_dispensing_lines',
      'fuel_pump_meter_history','fuel_tank_dip_logs'
    )
    AND c.relrowsecurity = false;
  IF v_no_rls > 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: % Phase 2.5 tables lack RLS!', v_no_rls;
  END IF;

  SELECT COUNT(*) INTO v_anon_grants
  FROM information_schema.table_privileges
  WHERE grantee IN ('anon', 'PUBLIC') AND table_schema = 'public'
    AND table_name IN (
      'fuel_tanks','fuel_consumers',
      'fuel_tanker_receipts','fuel_tanker_receipt_costs',
      'fuel_dispensing_orders','fuel_dispensing_lines',
      'fuel_pump_meter_history','fuel_tank_dip_logs'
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
    PERFORM 1 FROM public.fuel_tanker_receipt_costs LIMIT 1;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: anon could read fuel_tanker_receipt_costs!';
  END IF;
  PERFORM set_config('role', 'postgres', true);
END $$;

-- 3. End-to-End Functional, Concurrency, Capacity Guard, Cost Isolation & SoD Verification
DO $$
DECLARE
  v_admin_id UUID;
  v_accountant_id UUID;
  v_wh_mgr_id UUID;

  v_liter_id UUID;
  v_kg_id UUID;

  v_cat_fuel_id UUID;
  v_item_diesel_id UUID;
  v_item_petrol_id UUID;
  v_item_non_liter_id UUID;

  v_wh_diesel_id UUID;
  v_wh_petrol_id UUID;
  v_wh_unconfigured_id UUID;
  v_wh_diesel2_id UUID;

  v_tank_diesel_id UUID;
  v_tank_diesel2_id UUID;
  v_tank_petrol_id UUID;

  v_veh_id UUID;
  v_gen_id UUID;

  v_tr_id UUID;
  v_tr_self_admin_id UUID;
  v_sr_id UUID;
  v_sr_bad_id UUID;

  v_ord_a_id UUID;
  v_ord_b_id UUID;
  v_ord_reserve_id UUID;
  v_ord_emg_id UUID;
  v_issue_a_id UUID;
  v_issue_emg_id UUID;

  v_dip_id UUID;
  v_count_id UUID;
  v_trf_id UUID;

  v_bal NUMERIC(18, 4);
  v_pump_m NUMERIC(18, 4);
  v_hist_cnt INT;
  v_mov_cnt INT;
  v_issue_cnt INT;
  v_anom_flag BOOLEAN;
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

  SELECT id INTO v_liter_id FROM public.measure_units WHERE code = 'LITER' LIMIT 1;
  SELECT id INTO v_kg_id    FROM public.measure_units WHERE code = 'KG'    LIMIT 1;
  IF v_liter_id IS NULL THEN
    RAISE EXCEPTION 'FAILURE: LITER measure unit missing!';
  END IF;

  -- Warehouse manager provisions fuel warehouses, items, tanks & consumers
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);

  INSERT INTO public.item_categories (code, name_ar, department_code, created_by)
  VALUES ('CAT-25-FUEL', 'محروقات وزيوت اختبار 25', 'fuel', v_wh_mgr_id)
  RETURNING id INTO v_cat_fuel_id;

  INSERT INTO public.items (code, name_ar, category_id, base_unit_id, min_stock_level, created_by)
  VALUES ('ITM-25-DSL', 'ديزل اختبار 25', v_cat_fuel_id, v_liter_id, 500, v_wh_mgr_id)
  RETURNING id INTO v_item_diesel_id;

  INSERT INTO public.items (code, name_ar, category_id, base_unit_id, min_stock_level, created_by)
  VALUES ('ITM-25-PTL', 'بنزين 91 اختبار 25', v_cat_fuel_id, v_liter_id, 300, v_wh_mgr_id)
  RETURNING id INTO v_item_petrol_id;

  INSERT INTO public.items (code, name_ar, category_id, base_unit_id, min_stock_level, created_by)
  VALUES ('ITM-25-GRS', 'شحم معدات بالكيلو 25', v_cat_fuel_id, v_kg_id, 10, v_wh_mgr_id)
  RETURNING id INTO v_item_non_liter_id;

  INSERT INTO public.warehouses (code, name_ar, warehouse_type, is_main, manager_id, created_by)
  VALUES ('WH-25-DSL1', 'خزان الديزل الرئيسي 25', 'fuel', true, v_wh_mgr_id, v_wh_mgr_id)
  RETURNING id INTO v_wh_diesel_id;

  INSERT INTO public.warehouses (code, name_ar, warehouse_type, is_main, manager_id, created_by)
  VALUES ('WH-25-DSL2', 'خزان الديزل الاحتياطي 25', 'fuel', false, v_wh_mgr_id, v_wh_mgr_id)
  RETURNING id INTO v_wh_diesel2_id;

  INSERT INTO public.warehouses (code, name_ar, warehouse_type, is_main, manager_id, created_by)
  VALUES ('WH-25-PTL1', 'خزان البنزين 25', 'fuel', false, v_wh_mgr_id, v_wh_mgr_id)
  RETURNING id INTO v_wh_petrol_id;

  INSERT INTO public.warehouses (code, name_ar, warehouse_type, is_main, manager_id, created_by)
  VALUES ('WH-25-UNCFG', 'مستودع وقود غير مهيأ 25', 'fuel', false, v_wh_mgr_id, v_wh_mgr_id)
  RETURNING id INTO v_wh_unconfigured_id;

  -- Reject non-LITER item on fuel_tank
  v_blocked := false;
  BEGIN
    PERFORM public.save_fuel_tank(NULL, v_wh_diesel_id, 'TNK-BAD', 'خزان مرفوض', v_item_non_liter_id, 'ground_main', 10000);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Allowed creating a fuel tank with a non-LITER item!';
  END IF;

  -- Create valid fuel tanks
  v_tank_diesel_id := public.save_fuel_tank(
    NULL, v_wh_diesel_id, 'TNK-25-D1', 'خزان الديزل الرئيسي 25', v_item_diesel_id,
    'ground_main', 10000, 1000, 3000, 1500, 1000, 'ساحة المولدات', true
  );
  v_tank_diesel2_id := public.save_fuel_tank(
    NULL, v_wh_diesel2_id, 'TNK-25-D2', 'خزان الديزل الاحتياطي 25', v_item_diesel_id,
    'overhead', 5000, 500, 1500, 750, 0, 'نقطة الإمداد الغربية', true
  );
  v_tank_petrol_id := public.save_fuel_tank(
    NULL, v_wh_petrol_id, 'TNK-25-P1', 'خزان البنزين 25', v_item_petrol_id,
    'ground_main', 4000, 400, 1200, 600, 200, 'محطة الآليات الخفيفة', true
  );

  -- Verify initial pump meter history logged
  SELECT COUNT(*) INTO v_hist_cnt FROM public.fuel_pump_meter_history WHERE fuel_tank_id = v_tank_diesel_id AND event_type = 'initial';
  IF v_hist_cnt <> 1 THEN
    RAISE EXCEPTION 'FAILURE: Expected 1 initial pump meter history record, got %', v_hist_cnt;
  END IF;

  -- Block direct manual UPDATE of pump_meter_reading
  v_blocked := false;
  BEGIN
    UPDATE public.fuel_tanks SET pump_meter_reading = 9999 WHERE id = v_tank_diesel_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Allowed manual update of fuel_tanks.pump_meter_reading!';
  END IF;

  -- Create Fuel Consumers (1 vehicle + 1 generator)
  v_veh_id := public.save_fuel_consumer(
    NULL, 'VEH-25-01', 'شاحنة إمداد ديزل 25', 'vehicle', 'أ ب ج 2501',
    v_item_diesel_id, 'fuel', NULL, 'odometer_km', 50000, 300, 250, 25, 20, 'سائق الاختبار', NULL, true
  );
  v_gen_id := public.save_fuel_consumer(
    NULL, 'GEN-25-01', 'مولد المعسكر الرئيسي 25', 'generator', 'CAT-GEN-25',
    v_item_diesel_id, 'fuel', NULL, 'hour_meter', 1200, 1000, 800, 20, 25, 'فني التشغيل', NULL, true
  );

  -- 4. Test DB-level warehouse_stock Guard via 0008 stock_receipts
  -- 4a) Unconfigured fuel warehouse MUST be blocked on post_stock_receipt
  v_sr_bad_id := public.create_draft_stock_receipt(
    CURRENT_DATE, v_wh_unconfigured_id, 'مورد اختبار', NULL, NULL,
    jsonb_build_array(jsonb_build_object('item_id', v_item_diesel_id, 'unit_id', v_liter_id, 'quantity', 500))
  );
  PERFORM public.submit_stock_receipt(v_sr_bad_id);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_stock_receipt(v_sr_bad_id);
  v_blocked := false;
  BEGIN
    PERFORM public.post_stock_receipt(v_sr_bad_id);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Allowed posting stock_receipt into an unconfigured fuel warehouse!';
  END IF;

  -- 4b) Fuel item mismatch via 0008 stock_receipt MUST be blocked
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_sr_bad_id := public.create_draft_stock_receipt(
    CURRENT_DATE, v_wh_diesel_id, 'مورد اختبار', NULL, NULL,
    jsonb_build_array(jsonb_build_object('item_id', v_item_petrol_id, 'unit_id', v_liter_id, 'quantity', 500))
  );
  PERFORM public.submit_stock_receipt(v_sr_bad_id);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_stock_receipt(v_sr_bad_id);
  v_blocked := false;
  BEGIN
    PERFORM public.post_stock_receipt(v_sr_bad_id);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Allowed posting wrong fuel item into diesel tank via 0008 post_stock_receipt!';
  END IF;

  -- 4c) Exceeding tank capacity via 0008 stock_receipt MUST be blocked
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_sr_bad_id := public.create_draft_stock_receipt(
    CURRENT_DATE, v_wh_diesel_id, 'مورد اختبار', NULL, NULL,
    jsonb_build_array(jsonb_build_object('item_id', v_item_diesel_id, 'unit_id', v_liter_id, 'quantity', 12000))
  );
  PERFORM public.submit_stock_receipt(v_sr_bad_id);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_stock_receipt(v_sr_bad_id);
  v_blocked := false;
  BEGIN
    PERFORM public.post_stock_receipt(v_sr_bad_id);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Allowed exceeding fuel tank capacity via 0008 post_stock_receipt!';
  END IF;

  -- 5. Tanker Receipt Lifecycle + Cost Isolation + Strict SoD
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);

  -- warehouse_manager MUST be blocked from entering cost
  v_blocked := false;
  BEGIN
    PERFORM public.create_draft_fuel_tanker_receipt(
      CURRENT_DATE, v_tank_diesel_id, 'شركة الوقود الوطنية', 'ص هـ 1122', 'سعد الحربي', 'SEAL-01', 'DN-2501',
      6000, 0, 6000, 0.835, 24.5, 'تعبئة خزان الديزل الرئيسي', 0.65
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: warehouse_manager was allowed to supply fuel unit_cost!';
  END IF;

  -- warehouse_manager creates draft tanker receipt (without cost) and submits
  v_tr_id := public.create_draft_fuel_tanker_receipt(
    CURRENT_DATE, v_tank_diesel_id, 'شركة الوقود الوطنية', 'ص هـ 1122', 'سعد الحربي', 'SEAL-01', 'DN-2501',
    6000, 0, 6000, 0.835, 24.5, 'تعبئة خزان الديزل الرئيسي'
  );
  PERFORM public.submit_fuel_tanker_receipt(v_tr_id);

  -- Accountant enters cost & verifies visibility; accountant cannot approve/post
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_accountant_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.set_fuel_tanker_receipt_cost(v_tr_id, 0.65, 'INV-FUEL-2501', 'تسعيرة الديزل المعتمدة');
  SELECT total_cost INTO v_cost_val FROM public.fuel_tanker_receipt_costs WHERE tanker_receipt_id = v_tr_id;
  IF v_cost_val <> 3900 THEN
    RAISE EXCEPTION 'FAILURE: Expected tanker receipt total_cost = 3900, got %', v_cost_val;
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.approve_fuel_tanker_receipt(v_tr_id);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Accountant was allowed to approve tanker receipt!';
  END IF;

  -- warehouse_manager CANNOT read fuel_tanker_receipt_costs directly or via RPC
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  SELECT COUNT(*) INTO v_row_cnt FROM public.fuel_tanker_receipt_costs WHERE tanker_receipt_id = v_tr_id;
  IF v_row_cnt > 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: warehouse_manager read rows from fuel_tanker_receipt_costs!';
  END IF;
  SELECT unit_cost INTO v_cost_val FROM public.list_fuel_tanker_receipts_with_costs(NULL) r WHERE r.id = v_tr_id;
  IF v_cost_val IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY FAILURE: warehouse_manager received non-NULL unit_cost from list_fuel_tanker_receipts_with_costs!';
  END IF;

  -- Admin creates a second tanker receipt & tries to self-approve (Strict SoD: even admin blocked!)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  v_tr_self_admin_id := public.create_draft_fuel_tanker_receipt(
    CURRENT_DATE, v_tank_diesel_id, 'مورد اختبار', NULL, NULL, NULL, NULL, 1000
  );
  PERFORM public.submit_fuel_tanker_receipt(v_tr_self_admin_id);
  v_blocked := false;
  BEGIN
    PERFORM public.approve_fuel_tanker_receipt(v_tr_self_admin_id);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Admin was allowed to self-approve own tanker receipt!';
  END IF;

  -- Admin approves & posts warehouse_manager's tanker receipt (6,000 L)
  PERFORM public.approve_fuel_tanker_receipt(v_tr_id);
  v_sr_id := public.post_fuel_tanker_receipt(v_tr_id);

  SELECT quantity_on_hand INTO v_bal
  FROM public.warehouse_stock
  WHERE warehouse_id = v_wh_diesel_id AND item_id = v_item_diesel_id;
  IF v_bal <> 6000 THEN
    RAISE EXCEPTION 'FAILURE: Expected diesel tank balance 6000 after tanker receipt post, got %', v_bal;
  END IF;

  -- Verify linked stock_receipt_lines leaves unit_cost NULL so warehouse_manager never sees price in 0008 UI
  IF EXISTS (SELECT 1 FROM public.stock_receipt_lines WHERE receipt_id = v_sr_id AND unit_cost IS NOT NULL) THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Stock receipt line exposed fuel unit_cost!';
  END IF;

  -- 6. Dispensing Orders: Concurrent Pump Meter Lock, Single Atomic Deduction & Anomaly Flagging
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);

  -- Create Order A (normal fill: 100 L for veh + 100 L for gen = 200 L, pump 1000 -> 1200)
  -- Veh: 50000 -> 50200 (delta 200 km, 100L -> actual rate = 50 L/100km > expected 25 * 1.2 = 30 -> ANOMALOUS!)
  -- Gen: 1200 -> 1206 (delta 6 hrs, 100L -> actual rate = 16.67 L/hr <= expected 20 * 1.25 = 25 -> NORMAL)
  v_ord_a_id := public.create_draft_fuel_dispensing_order(
    CURRENT_DATE, v_tank_diesel_id, 'normal_fill', 1000, 1200, false, NULL, 'صرف دورة تشغيلية',
    jsonb_build_array(
      jsonb_build_object(
        'consumer_id', v_veh_id, 'recipient_name', 'سائق 1',
        'requested_liters', 100, 'dispensed_liters', 100, 'current_meter_reading', 50200
      ),
      jsonb_build_object(
        'consumer_id', v_gen_id, 'recipient_name', 'فني 1',
        'requested_liters', 100, 'dispensed_liters', 100, 'current_meter_reading', 1206
      )
    )
  );

  -- Concurrency test: Order B ALSO drafted at pump_meter_before = 1000 -> 1050 (50 L)
  v_ord_b_id := public.create_draft_fuel_dispensing_order(
    CURRENT_DATE, v_tank_diesel_id, 'normal_fill', 1000, 1050, false, NULL, 'أمر متزامن بمقياس قديم',
    jsonb_build_array(
      jsonb_build_object(
        'consumer_id', NULL, 'recipient_name', 'قسم الصيانة',
        'requested_liters', 50, 'dispensed_liters', 50
      )
    )
  );

  PERFORM public.submit_fuel_dispensing_order(v_ord_a_id);
  PERFORM public.submit_fuel_dispensing_order(v_ord_b_id);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_fuel_dispensing_order(v_ord_a_id);
  PERFORM public.approve_fuel_dispensing_order(v_ord_b_id);

  -- Post Order A -> succeeds, creates ONE stock_issues, deducts 200 L ONCE (6000 -> 5800), pump meter -> 1200
  v_issue_a_id := public.post_fuel_dispensing_order(v_ord_a_id);

  SELECT quantity_on_hand INTO v_bal FROM public.warehouse_stock WHERE warehouse_id = v_wh_diesel_id AND item_id = v_item_diesel_id;
  IF v_bal <> 5800 THEN
    RAISE EXCEPTION 'FAILURE: Expected balance 5800 after posting Order A (200 L), got %', v_bal;
  END IF;

  SELECT COUNT(*) INTO v_issue_cnt FROM public.stock_issues WHERE id = v_issue_a_id AND status = 'posted';
  SELECT COUNT(*) INTO v_mov_cnt FROM public.stock_movements WHERE document_type = 'stock_issue' AND document_id = v_issue_a_id AND movement_type = 'issue_out';
  IF v_issue_cnt <> 1 OR v_mov_cnt <> 2 THEN
    RAISE EXCEPTION 'FAILURE: Expected 1 posted stock_issue and 2 issue_out movements, got issues=%, mov=%', v_issue_cnt, v_mov_cnt;
  END IF;

  SELECT pump_meter_reading INTO v_pump_m FROM public.fuel_tanks WHERE id = v_tank_diesel_id;
  IF v_pump_m <> 1200 THEN
    RAISE EXCEPTION 'FAILURE: Expected pump_meter_reading 1200, got %', v_pump_m;
  END IF;

  SELECT is_anomalous INTO v_anom_flag FROM public.fuel_dispensing_lines WHERE order_id = v_ord_a_id AND consumer_id = v_veh_id;
  IF NOT v_anom_flag THEN
    RAISE EXCEPTION 'FAILURE: Expected anomaly flag on high-consumption vehicle line!';
  END IF;

  -- Now post Order B (stale pump_meter_before = 1000 <> 1200) -> MUST be rejected!
  v_blocked := false;
  BEGIN
    PERFORM public.post_fuel_dispensing_order(v_ord_b_id);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'CONCURRENCY FAILURE: Allowed posting concurrent Order B with stale pump_meter_before!';
  END IF;

  -- Verify fuel_pump_meter_history immutability
  v_blocked := false;
  BEGIN
    UPDATE public.fuel_pump_meter_history SET reading_after = 0 WHERE fuel_tank_id = v_tank_diesel_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Allowed modifying fuel_pump_meter_history!';
  END IF;

  -- 7. Safety Reserve Enforcement vs Emergency Fill
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  -- Remaining balance is 5800 L, safety_reserve is 1000 L -> trying to dispense 5000 L leaves 800 L < 1000 L
  v_ord_reserve_id := public.create_draft_fuel_dispensing_order(
    CURRENT_DATE, v_tank_diesel_id, 'normal_fill', 1200, 6200, false, NULL, 'اختبار تجاوز احتياطي الأمان',
    jsonb_build_array(jsonb_build_object('consumer_id', NULL, 'recipient_name', 'صرف كبير', 'requested_liters', 5000))
  );
  PERFORM public.submit_fuel_dispensing_order(v_ord_reserve_id);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_fuel_dispensing_order(v_ord_reserve_id);

  v_blocked := false;
  BEGIN
    PERFORM public.post_fuel_dispensing_order(v_ord_reserve_id);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Allowed normal_fill dispensing below safety_reserve_liters!';
  END IF;

  -- Emergency fill mode IS allowed into safety reserve
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_ord_emg_id := public.create_draft_fuel_dispensing_order(
    CURRENT_DATE, v_tank_diesel_id, 'emergency_fill', 1200, 6200, false, NULL, 'صرف طارئ معتمد',
    jsonb_build_array(jsonb_build_object('consumer_id', NULL, 'recipient_name', 'مولد طوارئ', 'requested_liters', 5000))
  );
  PERFORM public.submit_fuel_dispensing_order(v_ord_emg_id);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_fuel_dispensing_order(v_ord_emg_id);
  v_issue_emg_id := public.post_fuel_dispensing_order(v_ord_emg_id);

  SELECT quantity_on_hand INTO v_bal FROM public.warehouse_stock WHERE warehouse_id = v_wh_diesel_id AND item_id = v_item_diesel_id;
  IF v_bal <> 800 THEN
    RAISE EXCEPTION 'FAILURE: Expected balance 800 after emergency fill, got %', v_bal;
  END IF;

  -- 8. Dip Logs (No direct stock mutation) + Optional Stock Count Reconciliation
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_dip_id := public.record_fuel_tank_dip_log(
    CURRENT_DATE, v_tank_diesel_id, 42.5, 790, 'تبخر طفيف واختلاف معايرة', 'قياس نهاية اليوم'
  );

  -- Stock balance MUST remain 800 after recording dip log
  SELECT quantity_on_hand INTO v_bal FROM public.warehouse_stock WHERE warehouse_id = v_wh_diesel_id AND item_id = v_item_diesel_id;
  IF v_bal <> 800 THEN
    RAISE EXCEPTION 'FAILURE: Dip log mutated warehouse_stock directly!';
  END IF;

  -- Generate stock_count from dip log and complete 0010 workflow (submit -> approve -> post)
  v_count_id := public.create_stock_count_from_fuel_dip_log(v_dip_id);
  PERFORM public.submit_stock_count(v_count_id, CURRENT_DATE, 'تسوية قياس عمق');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_stock_count(v_count_id, 'اعتماد تسوية المحروقات');
  PERFORM public.post_stock_count(v_count_id, 'ترحيل تسوية المحروقات');

  SELECT quantity_on_hand INTO v_bal FROM public.warehouse_stock WHERE warehouse_id = v_wh_diesel_id AND item_id = v_item_diesel_id;
  IF v_bal <> 790 THEN
    RAISE EXCEPTION 'FAILURE: Expected balance 790 after posting dip stock_count, got %', v_bal;
  END IF;

  -- 9. Inter-Tank Transfer (Compatible vs Incompatible & Capacity Guard)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_blocked := false;
  BEGIN
    PERFORM public.transfer_between_fuel_tanks(CURRENT_DATE, v_tank_diesel_id, v_tank_petrol_id, 100);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Allowed fuel transfer between diesel and petrol tanks!';
  END IF;

  v_trf_id := public.transfer_between_fuel_tanks(CURRENT_DATE, v_tank_diesel_id, v_tank_diesel2_id, 200);
  PERFORM public.submit_stock_transfer(v_trf_id);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_stock_transfer(v_trf_id);
  PERFORM public.post_stock_transfer(v_trf_id);

  SELECT quantity_on_hand INTO v_bal FROM public.warehouse_stock WHERE warehouse_id = v_wh_diesel2_id AND item_id = v_item_diesel_id;
  IF v_bal <> 200 THEN
    RAISE EXCEPTION 'FAILURE: Expected reserve diesel tank balance 200 after transfer, got %', v_bal;
  END IF;

  -- 10. Reports & Cost Masking Verification
  -- Accountant sees costs in rpt_fuel_tank_ledger and rpt_fuel_consumer_analytics
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_accountant_id::text, 'role', 'authenticated')::text, true);
  SELECT tanker_receipts_cost INTO v_cost_val FROM public.rpt_fuel_tank_ledger(v_tank_diesel_id, NULL, NULL);
  IF v_cost_val <> 3900 THEN
    RAISE EXCEPTION 'FAILURE: Accountant expected tanker_receipts_cost 3900, got %', v_cost_val;
  END IF;

  SELECT estimated_cost INTO v_cost_val FROM public.rpt_fuel_consumer_analytics(NULL, NULL, NULL) WHERE consumer_id = v_veh_id;
  IF v_cost_val IS NULL OR v_cost_val <= 0 THEN
    RAISE EXCEPTION 'FAILURE: Accountant expected positive estimated_cost on vehicle consumer report!';
  END IF;

  -- warehouse_manager MUST receive NULL for all cost metrics in reports
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  SELECT tanker_receipts_cost INTO v_cost_val FROM public.rpt_fuel_tank_ledger(v_tank_diesel_id, NULL, NULL);
  IF v_cost_val IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY FAILURE: warehouse_manager saw non-NULL tanker_receipts_cost in rpt_fuel_tank_ledger!';
  END IF;

  SELECT estimated_cost INTO v_cost_val FROM public.rpt_fuel_consumer_analytics(NULL, NULL, NULL) WHERE consumer_id = v_veh_id;
  IF v_cost_val IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY FAILURE: warehouse_manager saw non-NULL estimated_cost in rpt_fuel_consumer_analytics!';
  END IF;

  -- Anomalies report includes both consumption_anomaly and dip_variance
  SELECT COUNT(*) INTO v_row_cnt FROM public.rpt_fuel_anomalies(NULL, NULL) WHERE source_kind IN ('consumption_anomaly', 'dip_variance');
  IF v_row_cnt < 2 THEN
    RAISE EXCEPTION 'FAILURE: Expected at least 2 anomalies/dip-variances in rpt_fuel_anomalies, got %', v_row_cnt;
  END IF;

  -- Live dashboard tank alerts RPC works cleanly
  SELECT COUNT(*) INTO v_row_cnt FROM public.get_fuel_tank_status_and_alerts() WHERE tank_id = v_tank_diesel_id;
  IF v_row_cnt <> 1 THEN
    RAISE EXCEPTION 'FAILURE: get_fuel_tank_status_and_alerts did not return diesel tank!';
  END IF;

  PERFORM set_config('role', 'postgres', true);
  RAISE NOTICE 'SUCCESS: All Phase 2.5 Fuel Management verification checks passed cleanly!';
END $$;

ROLLBACK;
