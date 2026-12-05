-- ============================================================================
-- Nizam ERP - Draft Verification Test: Phase 2.2 Issues, Transfers & Counts
-- Runs inside BEGIN..ROLLBACK (safe, non-destructive verification).
-- Tests:
--   1. Schema, RLS, anon lock-down, triggers, direction-aware stock_movements key
--   2. Stock Issues: over-issue rejection, no negative stock, separation of duties,
--      accountant read-only, duplicate post rejection, posted immutability
--   3. Stock Transfers: same-warehouse block, atomic rollback on failure,
--      two-sided balance update & dual transfer_out/transfer_in movements
--   4. Stock Counts & Adjustments: non-mutating count entry, surplus & shortage
--      adjustments (adjustment_in/adjustment_out), stale snapshot rejection
--   5. Stock movements immutability, RBAC across 3 roles, audit_logs completeness
-- ============================================================================

BEGIN;

-- 1. Verify tables, RLS, anon lock-down, unique key, and protection triggers
DO $$
DECLARE
  v_missing INT;
  v_no_rls INT;
  v_anon_grants INT;
  v_uq_ok BOOLEAN;
  v_trg_cnt INT;
BEGIN
  SELECT COUNT(*) INTO v_missing
  FROM (VALUES
    ('stock_issues'), ('stock_issue_lines'),
    ('stock_transfers'), ('stock_transfer_lines'),
    ('stock_counts'), ('stock_count_lines')
  ) AS req(tbl)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = req.tbl
  );
  IF v_missing > 0 THEN
    RAISE EXCEPTION 'Missing % required Phase 2.2 tables!', v_missing;
  END IF;

  SELECT COUNT(*) INTO v_no_rls
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
    AND c.relname IN ('stock_issues','stock_issue_lines','stock_transfers','stock_transfer_lines','stock_counts','stock_count_lines')
    AND c.relrowsecurity = false;
  IF v_no_rls > 0 THEN
    RAISE EXCEPTION '% Phase 2.2 tables do not have RLS enabled!', v_no_rls;
  END IF;

  SELECT COUNT(*) INTO v_anon_grants
  FROM information_schema.table_privileges
  WHERE grantee IN ('anon', 'PUBLIC') AND table_schema = 'public'
    AND table_name IN ('stock_issues','stock_issue_lines','stock_transfers','stock_transfer_lines','stock_counts','stock_count_lines');
  IF v_anon_grants > 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Found % grants to anon/PUBLIC!', v_anon_grants;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'stock_movements'
      AND con.contype = 'u'
      AND (
        SELECT array_agg(att.attname::text ORDER BY u.ord)
        FROM unnest(con.conkey) WITH ORDINALITY AS u(attnum, ord)
        JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = u.attnum
      ) = ARRAY['document_type', 'source_line_id', 'movement_type']
  ) INTO v_uq_ok;
  IF NOT v_uq_ok THEN
    RAISE EXCEPTION 'FAILURE: stock_movements is missing UNIQUE (document_type, source_line_id, movement_type)!';
  END IF;

  SELECT COUNT(*) INTO v_trg_cnt
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND NOT t.tgisinternal
    AND t.tgenabled IN ('O', 'A')
    AND (
      (c.relname = 'stock_issues' AND t.tgname = 'trg_protect_stock_issues')
      OR (c.relname = 'stock_transfers' AND t.tgname = 'trg_protect_stock_transfers')
      OR (c.relname = 'stock_counts' AND t.tgname = 'trg_protect_stock_counts')
    );
  IF v_trg_cnt <> 3 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Expected 3 enabled protection triggers, found %!', v_trg_cnt;
  END IF;
END $$;

-- 2. Test anon role is completely blocked
DO $$
DECLARE
  v_blocked BOOLEAN;
BEGIN
  PERFORM set_config('role', 'anon', true);

  v_blocked := false;
  BEGIN
    PERFORM 1 FROM public.stock_issues LIMIT 1;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: anon could query stock_issues!';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.create_draft_stock_transfer(CURRENT_DATE, gen_random_uuid(), gen_random_uuid(), NULL, '[]'::jsonb);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: anon could execute create_draft_stock_transfer!';
  END IF;

  PERFORM set_config('role', 'postgres', true);
END $$;

-- 3. Full Functional, Concurrency/Stale, RBAC, Immutability & Audit Simulation
DO $$
DECLARE
  v_admin_id UUID;
  v_accountant_id UUID;
  v_wh_mgr_id UUID;

  v_wh_src_id UUID;
  v_wh_dst_id UUID;
  v_cat_id UUID;
  v_kg_unit_id UUID;
  v_piece_unit_id UUID;
  v_item_rice_id UUID;
  v_item_blanket_id UUID;

  v_rcpt_id UUID;
  v_issue_over_id UUID;
  v_issue_ok_id UUID;
  v_trf_bad_id UUID;
  v_trf_ok_id UUID;
  v_cnt_stale_id UUID;
  v_cnt_ok_id UUID;
  v_rcpt_stale_id UUID;

  v_qty NUMERIC(18, 4);
  v_qty2 NUMERIC(18, 4);
  v_cnt INT;
  v_row_count INT;
  v_blocked BOOLEAN;
  v_err_msg TEXT;
  v_line_id UUID;
  v_before_text TEXT;
  v_after_text TEXT;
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

  -- Setup test warehouses, category, items, and initial stock via Phase 2.1 Receipt
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);

  INSERT INTO public.warehouses (code, name_ar, warehouse_type, is_main, manager_id, created_by)
  VALUES ('WH-22-MAIN', 'مستودع الإمداد الرئيسي 22', 'general', true, v_wh_mgr_id, v_wh_mgr_id)
  RETURNING id INTO v_wh_src_id;

  INSERT INTO public.warehouses (code, name_ar, warehouse_type, is_main, manager_id, created_by)
  VALUES ('WH-22-SUB', 'مستودع التوزيع الفرعي 22', 'catering', false, v_wh_mgr_id, v_wh_mgr_id)
  RETURNING id INTO v_wh_dst_id;

  INSERT INTO public.item_categories (code, name_ar, department_code, created_by)
  VALUES ('CAT-22-TEST', 'تصنيف اختباري 22', 'catering', v_wh_mgr_id)
  RETURNING id INTO v_cat_id;

  INSERT INTO public.items (code, name_ar, category_id, base_unit_id, min_stock_level, created_by)
  VALUES ('ITM-22-RICE', 'أرز بسمتي 22', v_cat_id, v_kg_unit_id, 20.0000, v_wh_mgr_id)
  RETURNING id INTO v_item_rice_id;

  INSERT INTO public.items (code, name_ar, category_id, base_unit_id, min_stock_level, created_by)
  VALUES ('ITM-22-BLANKET', 'بطانية صوف 22', v_cat_id, v_piece_unit_id, 10.0000, v_wh_mgr_id)
  RETURNING id INTO v_item_blanket_id;

  -- Receive 100 KG Rice & 50 Pieces Blanket into WH-22-MAIN
  v_rcpt_id := public.create_draft_stock_receipt(
    CURRENT_DATE, v_wh_src_id, 'إمداد اختباري', 'DN-22-INIT', NULL,
    jsonb_build_array(
      jsonb_build_object('item_id', v_item_rice_id, 'unit_id', v_kg_unit_id, 'quantity', 100),
      jsonb_build_object('item_id', v_item_blanket_id, 'unit_id', v_piece_unit_id, 'quantity', 50)
    )
  );
  PERFORM public.submit_stock_receipt(v_rcpt_id, NULL);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_stock_receipt(v_rcpt_id, NULL);
  PERFORM public.post_stock_receipt(v_rcpt_id, NULL);

  -- ==========================================================================
  -- A. STOCK ISSUES TESTS
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);

  -- A1. Create over-issue (150 KG > 100 KG available) & valid issue (30 KG)
  v_issue_over_id := public.create_draft_stock_issue(
    CURRENT_DATE, v_wh_src_id, 'catering', 'مطبخ المعسكر', 'رئيس الطهاة', 'تشغيل يومي', 'REQ-22-01', NULL,
    jsonb_build_array(jsonb_build_object('item_id', v_item_rice_id, 'unit_id', v_kg_unit_id, 'requested_quantity', 150))
  );
  PERFORM public.submit_stock_issue(v_issue_over_id, NULL);

  -- A2. Separation of duties: Warehouse Manager cannot approve own issue
  v_blocked := false;
  BEGIN
    PERFORM public.approve_stock_issue(v_issue_over_id, 'اعتماد ذاتي');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Warehouse manager approved own stock_issue!';
  END IF;

  -- A3. Accountant can READ stock_issue, MUST NOT create or approve/post
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_accountant_id::text, 'role', 'authenticated')::text, true);
  SELECT COUNT(*) INTO v_cnt FROM public.stock_issues WHERE id = v_issue_over_id;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'FAILURE: Accountant could not read stock_issues!';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.create_draft_stock_issue(
      CURRENT_DATE, v_wh_src_id, 'catering', 'غير مصرح', 'غير مصرح', 'غير مصرح', NULL, NULL,
      jsonb_build_array(jsonb_build_object('item_id', v_item_rice_id, 'unit_id', v_kg_unit_id, 'requested_quantity', 5))
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Accountant could create stock_issue!';
  END IF;

  -- A4. Admin approves over-issue, then posting MUST FAIL (prevents negative stock!)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_stock_issue(v_issue_over_id, NULL);

  v_blocked := false;
  BEGIN
    PERFORM public.post_stock_issue(v_issue_over_id, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Over-issue (150 > 100) was posted and created negative stock!';
  END IF;

  -- Verify stock stayed 100
  SELECT quantity_on_hand INTO v_qty FROM public.warehouse_stock WHERE warehouse_id = v_wh_src_id AND item_id = v_item_rice_id;
  IF v_qty <> 100 THEN
    RAISE EXCEPTION 'FAILURE: Rice stock changed after failed over-issue, got %', v_qty;
  END IF;

  -- A5. Warehouse manager creates valid issue (30 KG rice), Admin approves 25 KG & posts
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_issue_ok_id := public.create_draft_stock_issue(
    CURRENT_DATE, v_wh_src_id, 'catering', 'مطبخ الدورة 14', 'مساعد التموين', 'صرف وجبات', 'REQ-22-02', NULL,
    jsonb_build_array(jsonb_build_object('item_id', v_item_rice_id, 'unit_id', v_kg_unit_id, 'requested_quantity', 30))
  );
  PERFORM public.submit_stock_issue(v_issue_ok_id, NULL);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  -- Cannot post before approval
  v_blocked := false;
  BEGIN
    PERFORM public.post_stock_issue(v_issue_ok_id, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Unapproved stock_issue was posted!';
  END IF;

  SELECT id INTO v_line_id FROM public.stock_issue_lines WHERE issue_id = v_issue_ok_id LIMIT 1;
  PERFORM public.approve_stock_issue(
    v_issue_ok_id, 'اعتماد 25 كجم',
    jsonb_build_array(jsonb_build_object('line_id', v_line_id, 'approved_quantity', 25))
  );
  PERFORM public.post_stock_issue(v_issue_ok_id, 'ترحيل الصرف');

  -- Duplicate post MUST fail
  v_blocked := false;
  BEGIN
    PERFORM public.post_stock_issue(v_issue_ok_id, 'ترحيل مكرر');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Duplicate post_stock_issue succeeded!';
  END IF;

  -- Balance should be 100 - 25 = 75
  SELECT quantity_on_hand INTO v_qty FROM public.warehouse_stock WHERE warehouse_id = v_wh_src_id AND item_id = v_item_rice_id;
  IF v_qty <> 75 THEN
    RAISE EXCEPTION 'FAILURE: Expected 75 rice after issue, got %', v_qty;
  END IF;

  -- Posted stock_issue immutability (1. authenticated RLS check, 2. postgres trigger check)
  SELECT beneficiary_name INTO v_before_text FROM public.stock_issues WHERE id = v_issue_ok_id;
  v_blocked := false;
  v_row_count := -1;
  BEGIN
    UPDATE public.stock_issues SET beneficiary_name = 'تلاعب' WHERE id = v_issue_ok_id;
    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    IF v_row_count = 0 THEN v_blocked := true; END IF;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked OR v_row_count > 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Posted stock_issue was modified in authenticated context!';
  END IF;

  PERFORM set_config('role', 'postgres', true);
  v_blocked := false;
  v_err_msg := NULL;
  BEGIN
    UPDATE public.stock_issues SET beneficiary_name = 'تلاعب_مالك' WHERE id = v_issue_ok_id;
  EXCEPTION WHEN OTHERS THEN
    v_err_msg := SQLERRM;
    v_blocked := true;
  END;
  IF NOT v_blocked OR POSITION('المرحلة محمية' IN COALESCE(v_err_msg, '')) = 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: protect_stock_issues trigger did not block posted UPDATE under postgres role!';
  END IF;
  SELECT beneficiary_name INTO v_after_text FROM public.stock_issues WHERE id = v_issue_ok_id;
  IF v_after_text IS DISTINCT FROM v_before_text THEN
    RAISE EXCEPTION 'SECURITY FAILURE: stock_issue beneficiary_name changed!';
  END IF;

  PERFORM set_config('role', 'authenticated', true);

  -- ==========================================================================
  -- B. STOCK TRANSFERS TESTS
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);

  -- B1. Same-warehouse transfer MUST FAIL
  v_blocked := false;
  BEGIN
    PERFORM public.create_draft_stock_transfer(
      CURRENT_DATE, v_wh_src_id, v_wh_src_id, 'تحويل لنفس المستودع',
      jsonb_build_array(jsonb_build_object('item_id', v_item_rice_id, 'unit_id', v_kg_unit_id, 'quantity', 10))
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Same-warehouse transfer was allowed!';
  END IF;

  -- B2. Two-line transfer where Line 1 succeeds (20 KG rice) and Line 2 fails (999 blankets > 50)
  --     MUST rollback BOTH lines completely!
  v_trf_bad_id := public.create_draft_stock_transfer(
    CURRENT_DATE, v_wh_src_id, v_wh_dst_id, 'تحويل فاشل جزئياً',
    jsonb_build_array(
      jsonb_build_object('item_id', v_item_rice_id, 'unit_id', v_kg_unit_id, 'quantity', 20),
      jsonb_build_object('item_id', v_item_blanket_id, 'unit_id', v_piece_unit_id, 'quantity', 999)
    )
  );
  PERFORM public.submit_stock_transfer(v_trf_bad_id, NULL);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_stock_transfer(v_trf_bad_id, NULL);

  v_blocked := false;
  BEGIN
    PERFORM public.post_stock_transfer(v_trf_bad_id, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Transfer exceeding source balance succeeded!';
  END IF;

  -- Verify ZERO change on source rice (still 75), destination rice (none/0), and ZERO movements for v_trf_bad_id
  SELECT quantity_on_hand INTO v_qty FROM public.warehouse_stock WHERE warehouse_id = v_wh_src_id AND item_id = v_item_rice_id;
  IF v_qty <> 75 THEN
    RAISE EXCEPTION 'ATOMICITY FAILURE: Source rice changed to % after failed transfer!', v_qty;
  END IF;
  SELECT COUNT(*) INTO v_cnt FROM public.stock_movements WHERE document_id = v_trf_bad_id;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'ATOMICITY FAILURE: Found % movements for rolled-back transfer!', v_cnt;
  END IF;

  -- B3. Valid transfer (30 KG rice from WH-22-MAIN to WH-22-SUB)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_trf_ok_id := public.create_draft_stock_transfer(
    CURRENT_DATE, v_wh_src_id, v_wh_dst_id, 'تغذية مستودع التموين الفرعي',
    jsonb_build_array(jsonb_build_object('item_id', v_item_rice_id, 'unit_id', v_kg_unit_id, 'quantity', 30))
  );
  PERFORM public.submit_stock_transfer(v_trf_ok_id, NULL);

  -- Self-approval blocked
  v_blocked := false;
  BEGIN
    PERFORM public.approve_stock_transfer(v_trf_ok_id, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Warehouse manager self-approved stock_transfer!';
  END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_stock_transfer(v_trf_ok_id, NULL);
  PERFORM public.post_stock_transfer(v_trf_ok_id, NULL);

  -- Check both balances: WH-22-MAIN = 75 - 30 = 45, WH-22-SUB = 30
  SELECT quantity_on_hand INTO v_qty  FROM public.warehouse_stock WHERE warehouse_id = v_wh_src_id AND item_id = v_item_rice_id;
  SELECT quantity_on_hand INTO v_qty2 FROM public.warehouse_stock WHERE warehouse_id = v_wh_dst_id AND item_id = v_item_rice_id;
  IF v_qty <> 45 OR v_qty2 <> 30 THEN
    RAISE EXCEPTION 'FAILURE: Transfer balances mismatch (src=%, dst=%)!', v_qty, v_qty2;
  END IF;

  -- Verify BOTH transfer_out and transfer_in exist for the single transfer line
  SELECT COUNT(*) INTO v_cnt
  FROM public.stock_movements
  WHERE document_type = 'stock_transfer'
    AND document_id = v_trf_ok_id
    AND movement_type IN ('transfer_out', 'transfer_in');
  IF v_cnt <> 2 THEN
    RAISE EXCEPTION 'FAILURE: Expected 2 transfer movements (out + in), found %!', v_cnt;
  END IF;

  -- ==========================================================================
  -- C. STOCK COUNTS & ADJUSTMENT RECONCILIATION TESTS
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);

  -- C1. Open count on WH-22-MAIN (Rice=45, Blanket=50)
  v_cnt_ok_id := public.open_stock_count(v_wh_src_id, CURRENT_DATE, 'جرد دوري اختباري');

  -- Record Surplus on Rice (+5 -> counted=50) and Shortage on Blanket (-4 -> counted=46)
  PERFORM public.save_stock_count_results(
    v_cnt_ok_id,
    jsonb_build_array(
      jsonb_build_object('item_id', v_item_rice_id,    'counted_quantity', 50, 'variance_reason', 'أكياس غير مضافة سابقاً'),
      jsonb_build_object('item_id', v_item_blanket_id, 'counted_quantity', 46, 'variance_reason', 'تالف ومفقود')
    )
  );

  -- Stock MUST NOT change merely from saving physical counts
  SELECT quantity_on_hand INTO v_qty FROM public.warehouse_stock WHERE warehouse_id = v_wh_src_id AND item_id = v_item_rice_id;
  IF v_qty <> 45 THEN
    RAISE EXCEPTION 'FAILURE: Stock modified before stock_count approval/posting (got %)!', v_qty;
  END IF;

  PERFORM public.submit_stock_count(v_cnt_ok_id, CURRENT_DATE, NULL);

  -- Self-approval blocked
  v_blocked := false;
  BEGIN
    PERFORM public.approve_stock_count(v_cnt_ok_id, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Counter/Warehouse manager approved own stock_count!';
  END IF;

  -- Also open a second count on WH-22-SUB (Rice=30) BEFORE a movement occurs, to test STALE rejection
  v_cnt_stale_id := public.open_stock_count(v_wh_dst_id, CURRENT_DATE, 'جرد متعارض');
  PERFORM public.save_stock_count_results(
    v_cnt_stale_id,
    jsonb_build_array(jsonb_build_object('item_id', v_item_rice_id, 'counted_quantity', 28, 'variance_reason', 'عجز'))
  );
  PERFORM public.submit_stock_count(v_cnt_stale_id, CURRENT_DATE, NULL);

  -- Approve & Post the VALID count on WH-22-MAIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_stock_count(v_cnt_ok_id, 'اعتماد تسوية الجرد');
  PERFORM public.post_stock_count(v_cnt_ok_id, 'ترحيل التسوية');

  -- Duplicate count post MUST fail
  v_blocked := false;
  BEGIN
    PERFORM public.post_stock_count(v_cnt_ok_id, 'ترحيل مكرر');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAILURE: Duplicate post_stock_count succeeded!';
  END IF;

  -- Verify WH-22-MAIN adjusted balances (Rice=50, Blanket=46) and adjustment_in / adjustment_out movements
  SELECT quantity_on_hand INTO v_qty  FROM public.warehouse_stock WHERE warehouse_id = v_wh_src_id AND item_id = v_item_rice_id;
  SELECT quantity_on_hand INTO v_qty2 FROM public.warehouse_stock WHERE warehouse_id = v_wh_src_id AND item_id = v_item_blanket_id;
  IF v_qty <> 50 OR v_qty2 <> 46 THEN
    RAISE EXCEPTION 'FAILURE: Post-count balances mismatch (rice=%, blanket=%)!', v_qty, v_qty2;
  END IF;

  SELECT COUNT(*) INTO v_cnt
  FROM public.stock_movements
  WHERE document_type = 'stock_count'
    AND document_id = v_cnt_ok_id
    AND (
      (movement_type = 'adjustment_in'  AND item_id = v_item_rice_id    AND balance_before = 45 AND signed_quantity = 5  AND balance_after = 50)
      OR
      (movement_type = 'adjustment_out' AND item_id = v_item_blanket_id AND balance_before = 50 AND signed_quantity = -4 AND balance_after = 46)
    );
  IF v_cnt <> 2 THEN
    RAISE EXCEPTION 'FAILURE: Expected 2 accurate adjustment movements (before/diff/after), found %!', v_cnt;
  END IF;

  -- C2. Stale Count Rejection Test: receive 5 KG Rice into WH-22-SUB while v_cnt_stale_id is pending/approved
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_rcpt_stale_id := public.create_draft_stock_receipt(
    CURRENT_DATE, v_wh_dst_id, 'توريد أثناء الجرد', 'DN-STALE', NULL,
    jsonb_build_array(jsonb_build_object('item_id', v_item_rice_id, 'unit_id', v_kg_unit_id, 'quantity', 5))
  );
  PERFORM public.submit_stock_receipt(v_rcpt_stale_id, NULL);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_stock_receipt(v_rcpt_stale_id, NULL);
  PERFORM public.post_stock_receipt(v_rcpt_stale_id, NULL); -- WH-22-SUB Rice is now 35

  PERFORM public.approve_stock_count(v_cnt_stale_id, 'اعتماد قبل اكتشاف التقادم');
  v_blocked := false;
  v_err_msg := NULL;
  BEGIN
    PERFORM public.post_stock_count(v_cnt_stale_id, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_err_msg := SQLERRM;
    v_blocked := true;
  END;
  IF NOT v_blocked OR POSITION('أصبحت قديمة' IN COALESCE(v_err_msg, '')) = 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Stale stock_count was posted or failed with unexpected message: %', v_err_msg;
  END IF;

  -- Verify WH-22-SUB remained 35 (stale adjustment NOT applied)
  SELECT quantity_on_hand INTO v_qty FROM public.warehouse_stock WHERE warehouse_id = v_wh_dst_id AND item_id = v_item_rice_id;
  IF v_qty <> 35 THEN
    RAISE EXCEPTION 'FAILURE: Stale count altered WH-22-SUB stock to %!', v_qty;
  END IF;

  -- ==========================================================================
  -- D. STOCK MOVEMENTS IMMUTABILITY & AUDIT LOGS
  -- ==========================================================================
  v_blocked := false;
  BEGIN
    UPDATE public.stock_movements SET quantity = 999 WHERE document_id = v_issue_ok_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: stock_movements UPDATE succeeded!';
  END IF;

  SELECT COUNT(*) INTO v_cnt
  FROM public.audit_logs
  WHERE (entity_id = v_issue_ok_id AND action IN ('stock_issue.create', 'stock_issue.submit', 'stock_issue.approve', 'stock_issue.post'))
     OR (entity_id = v_trf_ok_id   AND action IN ('stock_transfer.create', 'stock_transfer.submit', 'stock_transfer.approve', 'stock_transfer.post'))
     OR (entity_id = v_cnt_ok_id   AND action IN ('stock_count.open', 'stock_count.save', 'stock_count.submit', 'stock_count.approve', 'stock_count.post'));
  IF v_cnt <> 13 THEN
    RAISE EXCEPTION 'FAILURE: Expected 13 audit_logs lifecycle rows for Phase 2.2 docs, found %!', v_cnt;
  END IF;

  PERFORM set_config('role', 'postgres', true);
  RAISE NOTICE 'PHASE 2.2 ISSUES, TRANSFERS & COUNTS VERIFICATION PASSED.';
END $$;

ROLLBACK;
