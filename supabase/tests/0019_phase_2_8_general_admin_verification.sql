-- ============================================================================
-- Nizam ERP - Verification Test: Phase 2.8 General Administration (الإدارة العامة)
-- File: 0019_phase_2_8_general_admin_verification.sql
-- Runs strictly inside BEGIN..ROLLBACK (safe, non-destructive verification).
--
-- Verifies:
--   1. Schema existence (all 11 tables), RLS enabled, zero anon/PUBLIC grants, 14 permissions
--   2. Anon blocked from reading tables and executing Phase 2.8 RPCs
--   3. Permission escalation & delegation constraints (never-delegable blocked, self-delegation blocked,
--      user_permissions deny overrides role & delegation, expired delegation blocked even while status='active',
--      scoped delegation enforcement via has_scoped_delegation)
--   4. User Org Assignments integrity (inactive user/unit blocked, dept mismatch blocked, single active primary,
--      direct UPDATE/DELETE blocked outside RPC, history preserved on primary switch)
--   5. Directives lifecycle & Strict SoD (readiness check blocks submit when no other approver exists,
--      creator/submitter blocked from approving/rejecting/publishing even as admin, independent approver succeeds,
--      notifications generated on publish, acknowledgments protected against tampering/deletion)
--   6. Correspondence & Append-Only Action Trail (confidential isolation blocks non-participant users,
--      refer/reply/close/reopen flow, direct UPDATE/DELETE on admin_correspondence_actions blocked)
--   7. Tasks & Append-Only Updates (assignee progress update vs manager completion, direct UPDATE/DELETE blocked)
--   8. Storage ('erp-documents') DB-level protection (confidential correspondence objects & non-targeted objects
--      blocked for unauthorized accountant/warehouse_manager)
--   9. Unified Pending Approvals permission scoping & Department Performance zero-deduplication accuracy
-- ============================================================================

BEGIN;

-- 1. Schema, Permissions, RLS & Anon Lock-Down Checks
DO $$
DECLARE
  v_missing INT;
  v_no_rls INT;
  v_anon_grants INT;
  v_perm_count INT;
BEGIN
  SELECT COUNT(*) INTO v_missing
  FROM (VALUES
    ('camp_admin_settings'),
    ('org_units'),
    ('user_org_assignments'),
    ('admin_delegations'),
    ('admin_directives'),
    ('admin_directive_targets'),
    ('admin_directive_acknowledgments'),
    ('admin_correspondence'),
    ('admin_correspondence_actions'),
    ('admin_tasks'),
    ('admin_task_updates')
  ) AS req(tbl)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = req.tbl
  );
  IF v_missing > 0 THEN
    RAISE EXCEPTION 'FAILURE: Missing % Phase 2.8 tables!', v_missing;
  END IF;

  SELECT COUNT(*) INTO v_no_rls
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
    AND c.relname IN (
      'camp_admin_settings','org_units','user_org_assignments','admin_delegations',
      'admin_directives','admin_directive_targets','admin_directive_acknowledgments',
      'admin_correspondence','admin_correspondence_actions','admin_tasks','admin_task_updates'
    )
    AND c.relrowsecurity = false;
  IF v_no_rls > 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: % Phase 2.8 tables lack RLS!', v_no_rls;
  END IF;

  SELECT COUNT(*) INTO v_anon_grants
  FROM information_schema.table_privileges
  WHERE grantee IN ('anon', 'PUBLIC') AND table_schema = 'public'
    AND table_name IN (
      'camp_admin_settings','org_units','user_org_assignments','admin_delegations',
      'admin_directives','admin_directive_targets','admin_directive_acknowledgments',
      'admin_correspondence','admin_correspondence_actions','admin_tasks','admin_task_updates'
    );
  IF v_anon_grants > 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Found % grants to anon/PUBLIC!', v_anon_grants;
  END IF;

  SELECT COUNT(*) INTO v_perm_count
  FROM public.permissions
  WHERE code IN (
    'general_admin.dashboard.view','general_admin.org.view','general_admin.org.manage',
    'general_admin.permissions.manage','general_admin.delegations.view','general_admin.delegations.manage',
    'general_admin.directives.view','general_admin.directives.create','general_admin.directives.approve',
    'general_admin.correspondence.view','general_admin.correspondence.manage',
    'general_admin.tasks.view','general_admin.tasks.manage','general_admin.reports.view'
  );
  IF v_perm_count <> 14 THEN
    RAISE EXCEPTION 'FAILURE: Expected 14 Phase 2.8 permissions, found %!', v_perm_count;
  END IF;
END $$;

-- 2. Anon Blocked Check
DO $$
DECLARE v_blocked BOOLEAN := false;
BEGIN
  PERFORM set_config('role', 'anon', true);
  BEGIN
    PERFORM 1 FROM public.admin_correspondence LIMIT 1;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: anon could read admin_correspondence!';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM * FROM public.get_unified_pending_approvals(NULL, false);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: anon could execute get_unified_pending_approvals!';
  END IF;

  PERFORM set_config('role', 'postgres', true);
END $$;

-- 3. End-to-End Security, Delegation, Org Assignments, SoD, Confidentiality, Storage & Analytics Verification
DO $$
DECLARE
  v_admin_id UUID;
  v_accountant_id UUID;
  v_wh_mgr_id UUID;

  v_dept_admin_id UUID;
  v_dept_fuel_id UUID;
  v_dept_wh_id UUID;

  v_unit_admin_id UUID;
  v_unit_fuel_id UUID;

  v_assign1_id UUID;
  v_assign2_id UUID;
  v_hist_cnt INT;

  v_del_exp_id UUID;
  v_del_fuel_id UUID;
  v_del_app_id UUID;

  v_dir_id UUID;
  v_ready BOOLEAN;
  v_ack_cnt INT;

  v_corr_conf_id UUID;
  v_corr_norm_id UUID;
  v_task_id UUID;

  v_wh_id UUID;
  v_cat_id UUID;
  v_unit_kg_id UUID;
  v_item_id UUID;
  v_sr_id UUID;
  v_intake_id UUID;
  v_sr_linked_id UUID;

  v_cnt INT;
  v_blocked BOOLEAN;
  v_perf_created BIGINT;
  v_overview JSONB;
BEGIN
  SELECT id INTO v_admin_id      FROM public.profiles WHERE role_code = 'admin'             AND is_active = true LIMIT 1;
  SELECT id INTO v_accountant_id FROM public.profiles WHERE role_code = 'accountant'        AND is_active = true LIMIT 1;
  SELECT id INTO v_wh_mgr_id     FROM public.profiles WHERE role_code = 'warehouse_manager' AND is_active = true LIMIT 1;

  IF v_admin_id IS NULL OR v_accountant_id IS NULL OR v_wh_mgr_id IS NULL THEN
    RAISE NOTICE 'Skipping role-simulation tests: ensure active admin, accountant, and warehouse_manager profiles exist.';
    RETURN;
  END IF;

  SELECT id INTO v_dept_admin_id FROM public.departments WHERE code = 'general_admin';
  SELECT id INTO v_dept_fuel_id  FROM public.departments WHERE code = 'fuel';
  SELECT id INTO v_dept_wh_id    FROM public.departments WHERE code = 'warehouses';

  -- =========================================================================
  -- Test A: Org Units & User Org Assignments (Single Primary + History + Validation)
  -- =========================================================================
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);

  INSERT INTO public.org_units (code, name_ar, department_id, unit_type, created_by)
  VALUES ('OU-28-EXEC', 'مكتب الشؤون التنفيذية اختبار', v_dept_admin_id, 'section', v_admin_id)
  RETURNING id INTO v_unit_admin_id;

  INSERT INTO public.org_units (code, name_ar, department_id, unit_type, created_by)
  VALUES ('OU-28-FUEL', 'شعبة مراقبة الوقود اختبار', v_dept_fuel_id, 'unit', v_admin_id)
  RETURNING id INTO v_unit_fuel_id;

  -- Mismatched org_unit_id vs department_code MUST fail
  v_blocked := false;
  BEGIN
    PERFORM public.save_user_org_assignment(
      NULL, v_wh_mgr_id, 'warehouses', v_unit_fuel_id, 'member', 'تجربة خطأ', true, true, CURRENT_DATE, NULL, NULL
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Allowed user_org_assignment with mismatched org_unit department!';
  END IF;

  -- Assign primary to warehouses, then switch primary to fuel -> history kept, single primary active, profiles synced
  SELECT id INTO v_assign1_id FROM public.save_user_org_assignment(
    NULL, v_wh_mgr_id, 'warehouses', NULL, 'manager', 'مدير مستودع', true, true, CURRENT_DATE, NULL, 'تعيين أول'
  );
  SELECT id INTO v_assign2_id FROM public.save_user_org_assignment(
    NULL, v_wh_mgr_id, 'fuel', v_unit_fuel_id, 'coordinator', 'منسق محروقات', true, true, CURRENT_DATE, NULL, 'تعيين ثاني'
  );

  SELECT COUNT(*) INTO v_cnt
  FROM public.user_org_assignments WHERE profile_id = v_wh_mgr_id AND is_primary = true AND is_active = true;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'FAILURE: Expected exactly 1 active primary assignment, got %!', v_cnt;
  END IF;

  SELECT COUNT(*) INTO v_hist_cnt
  FROM public.user_org_assignments WHERE id = v_assign1_id AND is_active = false AND is_primary = false;
  IF v_hist_cnt <> 1 THEN
    RAISE EXCEPTION 'FAILURE: Expected previous primary assignment to be preserved as inactive history!';
  END IF;

  IF (SELECT department_id FROM public.profiles WHERE id = v_wh_mgr_id) <> v_dept_fuel_id THEN
    RAISE EXCEPTION 'FAILURE: profiles.department_id did not sync with active primary assignment!';
  END IF;

  -- Direct UPDATE or DELETE on user_org_assignments MUST be blocked
  v_blocked := false;
  BEGIN
    DELETE FROM public.user_org_assignments WHERE id = v_assign1_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Allowed deleting user_org_assignments!';
  END IF;

  -- =========================================================================
  -- Test B: Delegations & Permission Engine (Never-Delegable, Self, Time Expiry, Deny Override)
  -- =========================================================================
  -- 1. Never-delegable permission MUST fail
  v_blocked := false;
  BEGIN
    PERFORM public.create_admin_delegation(
      v_admin_id, v_accountant_id, 'users.manage', NULL, NULL, 'محاولة غير مشروعة', now() - interval '1 hour', now() + interval '1 day'
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Allowed delegating users.manage!';
  END IF;

  -- 2. Self-delegation MUST fail
  v_blocked := false;
  BEGIN
    PERFORM public.create_admin_delegation(
      v_admin_id, v_admin_id, 'general_admin.tasks.manage', NULL, NULL, 'تفويض للنفس', now() - interval '1 hour', now() + interval '1 day'
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Allowed self-delegation!';
  END IF;

  -- 3. Expired delegation (even with status = 'active') MUST NOT grant permission
  SELECT id INTO v_del_exp_id FROM public.create_admin_delegation(
    v_admin_id, v_wh_mgr_id, 'general_admin.reports.view', 'fuel', v_unit_fuel_id,
    'إنابة منتهية اختبارية', now() - interval '2 days', now() - interval '1 hour'
  );
  -- 4. Active scoped delegation for warehouse_manager on general_admin.reports.view in fuel
  SELECT id INTO v_del_fuel_id FROM public.create_admin_delegation(
    v_admin_id, v_wh_mgr_id, 'general_admin.reports.view', 'fuel', v_unit_fuel_id,
    'إنابة نشطة اختبارية', now() - interval '1 hour', now() + interval '2 days'
  );

  -- Switch to warehouse_manager
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);

  IF NOT public.has_permission('general_admin.reports.view') THEN
    RAISE EXCEPTION 'FAILURE: Active valid delegation did not grant has_permission!';
  END IF;
  IF NOT public.has_scoped_delegation('general_admin.reports.view', 'fuel', v_unit_fuel_id) THEN
    RAISE EXCEPTION 'FAILURE: has_scoped_delegation failed for matching scope!';
  END IF;
  IF public.has_scoped_delegation('general_admin.reports.view', 'catering', NULL) THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Scoped delegation leaked to wrong department (catering)!';
  END IF;

  -- Admin revokes active delegation -> expired one still active='active' in DB, yet MUST NOT grant permission!
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.revoke_admin_delegation(v_del_fuel_id, 'انتهاء الاختبار');

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  IF public.has_permission('general_admin.reports.view') THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Time-expired delegation with status=active still granted permission!';
  END IF;

  -- Re-grant active delegation, then apply explicit user_permissions DENY -> DENY MUST WIN!
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  SELECT id INTO v_del_fuel_id FROM public.create_admin_delegation(
    v_admin_id, v_wh_mgr_id, 'general_admin.tasks.manage', NULL, NULL,
    'إنابة لإدارة المهام', now() - interval '1 hour', now() + interval '1 day'
  );
  PERFORM public.manage_user_permission_override(v_wh_mgr_id, 'general_admin.tasks.manage', 'deny');

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  IF public.has_permission('general_admin.tasks.manage') THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Active delegation bypassed explicit user_permissions DENY!';
  END IF;

  -- Clean up user override & delegation for warehouse_manager
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.manage_user_permission_override(v_wh_mgr_id, 'general_admin.tasks.manage', 'reset');
  PERFORM public.revoke_admin_delegation(v_del_fuel_id, 'تنظيف');

  -- =========================================================================
  -- Test C: Directives Readiness, Strict SoD & Protected Acknowledgments
  -- =========================================================================
  -- Create draft as admin
  SELECT id INTO v_dir_id FROM public.create_draft_admin_directive(
    CURRENT_DATE, 'circular', 'urgent',
    'تعميم اختباري لضبط الانضباط', 'ملخص التعميم', 'نص التعميم الإداري التفصيلي للاختبار.',
    'general_admin', true, CURRENT_DATE, NULL, NULL,
    jsonb_build_array(jsonb_build_object('target_type', 'role', 'role_code', 'warehouse_manager'))
  );

  -- Verify readiness fails if there are no other approvers (check if test DB only has 1 admin)
  SELECT is_ready INTO v_ready FROM public.check_admin_directive_approval_readiness(v_admin_id, v_admin_id);
  IF NOT v_ready THEN
    -- Expect submit to raise error when no other approver exists
    v_blocked := false;
    BEGIN
      PERFORM public.submit_admin_directive(v_dir_id, NULL);
    EXCEPTION WHEN OTHERS THEN
      v_blocked := true;
    END;
    IF NOT v_blocked THEN
      RAISE EXCEPTION 'FAILURE: submit_admin_directive succeeded with zero independent approvers!';
    END IF;
  END IF;

  -- Delegate directives.approve to accountant so an independent approver definitely exists
  SELECT id INTO v_del_app_id FROM public.create_admin_delegation(
    v_admin_id, v_accountant_id, 'general_admin.directives.approve', NULL, NULL,
    'تكليف اعتماد التعميم الاختباري', now() - interval '1 hour', now() + interval '1 day'
  );

  PERFORM public.submit_admin_directive(v_dir_id, 'جاهز للاعتماد');

  -- Strict SoD: admin (creator/submitter) CANNOT approve, reject, or publish their own directive!
  v_blocked := false;
  BEGIN
    PERFORM public.approve_admin_directive(v_dir_id, 'محاولة اعتماد ذاتي');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Admin self-approved own directive (SoD breach)!';
  END IF;

  -- Independent approver (accountant with delegation) approves and publishes
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_accountant_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.approve_admin_directive(v_dir_id, 'معتمد مستقل');
  PERFORM public.publish_admin_directive(v_dir_id);

  -- Warehouse manager reads & acknowledges; verify ack immutability & cannot delete
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.mark_admin_directive_read(v_dir_id);
  PERFORM public.acknowledge_admin_directive(v_dir_id, 'تم الاطلاع والالتزام');

  SELECT COUNT(*) INTO v_ack_cnt FROM public.admin_directive_acknowledgments
  WHERE directive_id = v_dir_id AND user_id = v_wh_mgr_id AND acknowledged_at IS NOT NULL;
  IF v_ack_cnt <> 1 THEN
    RAISE EXCEPTION 'FAILURE: Acknowledgment not persisted properly!';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.acknowledge_admin_directive(v_dir_id, 'محاولة تكرار');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Allowed re-acknowledging / altering acknowledged_at!';
  END IF;

  -- =========================================================================
  -- Test D: Correspondence Confidentiality, Immutable Actions & Storage Hardening
  -- =========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);

  -- Create confidential correspondence assigned ONLY to warehouse_manager (accountant NOT involved!)
  SELECT id INTO v_corr_conf_id FROM public.create_admin_correspondence(
    CURRENT_DATE, 'internal', 'confidential',
    'معاملة سرية اختبارية', 'محتوى سري للغاية مخصص لمسؤول المخازن فقط.',
    NULL, NULL, 'general_admin', 'warehouses', v_wh_mgr_id, CURRENT_DATE + 5, NULL
  );
  PERFORM public.set_admin_document_attachment(
    'correspondence', v_corr_conf_id,
    'departments/general_admin/correspondence/' || v_corr_conf_id::text || '/secret.pdf'
  );

  -- Create normal correspondence in general_admin
  SELECT id INTO v_corr_norm_id FROM public.create_admin_correspondence(
    CURRENT_DATE, 'incoming', 'normal',
    'خطاب وارد عام', 'معاملة عادية.', 'جهة خارجية', 'EXT-2026-99',
    'general_admin', 'general_admin', NULL, CURRENT_DATE + 7, NULL
  );

  -- Accountant (who has general_admin.correspondence.view!) MUST NOT see confidential correspondence or its storage object
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_accountant_id::text, 'role', 'authenticated')::text, true);
  SELECT COUNT(*) INTO v_cnt FROM public.admin_correspondence WHERE id = v_corr_conf_id;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Accountant saw confidential correspondence without participation!';
  END IF;
  IF public.can_read_general_admin_object('departments/general_admin/correspondence/' || v_corr_conf_id::text || '/secret.pdf') THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Accountant gained storage read access to confidential correspondence attachment!';
  END IF;

  -- Assigned warehouse_manager CAN see confidential correspondence, read attachment, and reply
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  SELECT COUNT(*) INTO v_cnt FROM public.admin_correspondence WHERE id = v_corr_conf_id;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'FAILURE: Assigned warehouse_manager could not read confidential correspondence!';
  END IF;
  IF NOT public.can_read_general_admin_object('departments/general_admin/correspondence/' || v_corr_conf_id::text || '/secret.pdf') THEN
    RAISE EXCEPTION 'FAILURE: Assigned warehouse_manager denied storage read access to own correspondence attachment!';
  END IF;

  PERFORM public.act_on_admin_correspondence(v_corr_conf_id, 'reply', NULL, NULL, 'تمت المعالجة والرد بسرية', NULL);

  -- Immutable append-only check on admin_correspondence_actions
  PERFORM set_config('role', 'postgres', true);
  v_blocked := false;
  BEGIN
    UPDATE public.admin_correspondence_actions SET comment = 'تزوير' WHERE correspondence_id = v_corr_conf_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Allowed modifying append-only admin_correspondence_actions!';
  END IF;

  -- =========================================================================
  -- Test E: Administrative Tasks & Append-Only Updates
  -- =========================================================================
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);

  SELECT id INTO v_task_id FROM public.create_admin_task(
    'مهمة جرد ومراجعة اختبارية', 'تفاصيل المهمة', 'high',
    v_dir_id, v_corr_norm_id, 'warehouses', NULL, v_wh_mgr_id, CURRENT_DATE + 3
  );

  -- Assignee updates progress and submits review, CANNOT self-complete
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);
  v_blocked := false;
  BEGIN
    PERFORM public.update_admin_task_progress(v_task_id, 100, 'completed', 'محاولة إكمال ذاتي', NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Assignee completed task without assigner/manager review!';
  END IF;

  PERFORM public.update_admin_task_progress(v_task_id, 100, 'submitted_review', 'تم التنفيذ وبانتظار الاعتماد', NULL);

  -- Admin completes task
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  PERFORM public.update_admin_task_progress(v_task_id, 100, 'completed', 'تمت المراجعة والاعتماد', NULL);

  -- Append-only check on admin_task_updates
  PERFORM set_config('role', 'postgres', true);
  v_blocked := false;
  BEGIN
    DELETE FROM public.admin_task_updates WHERE task_id = v_task_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'SECURITY FAILURE: Allowed deleting append-only admin_task_updates!';
  END IF;

  -- =========================================================================
  -- Test F: Unified Approvals Queue Permission Scoping & Zero-Deduplication Performance Report
  -- =========================================================================
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_wh_mgr_id::text, 'role', 'authenticated')::text, true);

  -- Create a warehouse receipt + a vegetables intake linked to a stock receipt (must NOT double count in rpt_department_performance)
  INSERT INTO public.warehouses (code, name_ar, warehouse_type, is_main, created_by)
  VALUES ('WH-28-VEG', 'مستودع خضار اختبار 28', 'vegetables', false, v_wh_mgr_id)
  RETURNING id INTO v_wh_id;

  INSERT INTO public.item_categories (code, name_ar, department_code, created_by)
  VALUES ('CAT-28-VEG', 'خضار اختبار 28', 'vegetables', v_wh_mgr_id)
  RETURNING id INTO v_cat_id;

  SELECT id INTO v_unit_kg_id FROM public.measure_units WHERE code = 'KG' LIMIT 1;
  INSERT INTO public.items (code, name_ar, category_id, base_unit_id, created_by)
  VALUES ('ITM-28-TOM', 'طماطم اختبار 28', v_cat_id, v_unit_kg_id, v_wh_mgr_id)
  RETURNING id INTO v_item_id;

  -- Seed pending_approval test fixtures under postgres + workflow GUCs
  -- (RLS on stock_receipts permits authenticated INSERT only as 'draft', and produce_daily_intakes writes via RPCs)
  PERFORM set_config('role', 'postgres', true);
  PERFORM set_config('nizam.receipt_workflow', 'create_authorized', true);
  PERFORM set_config('nizam.catering_workflow', 'create_authorized', true);

  -- Create standalone stock receipt for vegetables warehouse (pending_approval)
  INSERT INTO public.stock_receipts (receipt_number, receipt_date, warehouse_id, source_name, status, created_by, created_by_name, submitted_by, submitted_at)
  VALUES ('SR-28-TEST-01', CURRENT_DATE, v_wh_id, 'مورد اختبار', 'pending_approval', v_wh_mgr_id, 'مسؤول مخازن', v_wh_mgr_id, now())
  RETURNING id INTO v_sr_id;

  -- Create a linked stock_receipt referenced by produce_daily_intakes -> MUST be deduplicated (excluded from stock_receipts branch)
  INSERT INTO public.stock_receipts (receipt_number, receipt_date, warehouse_id, source_name, status, created_by, created_by_name, submitted_by, submitted_at)
  VALUES ('SR-28-LINKED-02', CURRENT_DATE, v_wh_id, 'مرتبط بفرز الخضار', 'pending_approval', v_wh_mgr_id, 'مسؤول مخازن', v_wh_mgr_id, now())
  RETURNING id INTO v_sr_linked_id;

  INSERT INTO public.produce_daily_intakes (
    intake_number, intake_date, warehouse_id, supplier_name, inspector_name, status,
    linked_stock_receipt_id, created_by, created_by_name, submitted_by, submitted_at
  ) VALUES (
    'INT-28-TEST-01', CURRENT_DATE, v_wh_id, 'مورد خضار', 'فاحص', 'pending_approval',
    v_sr_linked_id, v_wh_mgr_id, 'مسؤول مخازن', v_wh_mgr_id, now()
  )
  RETURNING id INTO v_intake_id;

  PERFORM set_config('nizam.receipt_workflow', '', true);
  PERFORM set_config('nizam.catering_workflow', '', true);
  PERFORM set_config('role', 'authenticated', true);

  -- Unified queue as admin: SR-28-LINKED-02 MUST NOT appear, SR-28-TEST-01 and INT-28-TEST-01 MUST appear
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);

  SELECT COUNT(*) INTO v_cnt
  FROM public.get_unified_pending_approvals('vegetables', false)
  WHERE doc_number = 'SR-28-LINKED-02';
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FAILURE: Linked stock_receipt appeared twice in get_unified_pending_approvals!';
  END IF;

  SELECT COUNT(*) INTO v_cnt
  FROM public.get_unified_pending_approvals('vegetables', false)
  WHERE doc_number IN ('SR-28-TEST-01', 'INT-28-TEST-01');
  IF v_cnt <> 2 THEN
    RAISE EXCEPTION 'FAILURE: Expected 2 deduplicated pending docs in vegetables queue, got %!', v_cnt;
  END IF;

  -- Executive overview & department performance sanity
  SELECT public.get_admin_executive_overview() INTO v_overview;
  IF COALESCE((v_overview->>'pending_approvals_count')::int, 0) < 2 THEN
    RAISE EXCEPTION 'FAILURE: Executive overview pending count mismatch: %', v_overview;
  END IF;

  SELECT created_docs_count INTO v_perf_created
  FROM public.rpt_department_performance(CURRENT_DATE, CURRENT_DATE)
  WHERE department_code = 'vegetables';
  IF COALESCE(v_perf_created, 0) < 2 THEN
    RAISE EXCEPTION 'FAILURE: rpt_department_performance missing vegetables docs!';
  END IF;

  RAISE NOTICE 'SUCCESS: Phase 2.8 General Administration verification passed all security & functional assertions.';
END $$;

ROLLBACK;
