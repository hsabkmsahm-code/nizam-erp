-- ============================================================================
-- Nizam ERP - Phase 2.3 Patch Fix: Damage & Loss Reports + Safe RECORD Usage
-- File: supabase/drafts/phase_2_3_fix_damage_loss_report.sql
--
-- Fixes:
--   1. public.create_draft_damage_loss_report:
--      Replaces unsafe `v_trainee RECORD` with typed `v_course_id UUID := NULL`
--      and `v_batch_id UUID := NULL` so `warehouse_stock` scope never raises:
--      `ERROR: 55000: record "v_trainee" is not assigned yet`.
--   2. public.update_draft_damage_loss_report:
--      Applies the exact same fix for updating draft/rejected damage/loss reports.
--   3. Other Phase 2.3 functions with potential unassigned RECORD edge cases:
--      - public.post_damage_loss_report (`v_ws` -> typed `v_ws_id UUID := NULL`)
--      - public.create_draft_kit_exchange (`v_mki` -> typed `v_is_exchangeable BOOLEAN`)
--      - public.update_draft_kit_exchange (`v_mki` -> typed `v_is_exchangeable BOOLEAN`)
--      - public.post_kit_exchange (`v_ws` -> typed `v_ws_id UUID := NULL`, split `NOT FOUND` check on `v_rep_sil`)
--      - public.update_draft_kit_delivery & public.post_kit_delivery (split `NOT FOUND` check on `v_issue`)
--   4. public.rpt_sizes_required_vs_available:
--      Qualifies `dbv.item_id`/`dbv.v_label` and `pbi.item_id`/`pbi.v_label` inside `all_keys` CTE
--      to eliminate ambiguous column reference against `RETURNS TABLE (item_id UUID, ...)`.
--
-- Safe to apply directly on an already-migrated Supabase database without
-- re-running 0012 or touching existing data, RLS policies, or permissions.
-- ============================================================================

BEGIN;

-- 1. Fix create_draft_damage_loss_report
CREATE OR REPLACE FUNCTION public.create_draft_damage_loss_report(
  p_report_date DATE,
  p_report_type TEXT,
  p_report_scope TEXT,
  p_trainee_id UUID,
  p_warehouse_id UUID,
  p_reason TEXT,
  p_description TEXT,
  p_attachment_paths JSONB,
  p_lines JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_course_id UUID := NULL;
  v_batch_id UUID := NULL;
  v_rep_id UUID;
  v_rep_no TEXT;
  v_line JSONB;
  v_idx INT := 0;
  v_cust RECORD;
  v_item RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.damage_loss.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إعداد محاضر التالف والمفقود.';
  END IF;

  IF p_report_date IS NULL OR COALESCE(TRIM(p_reason), '') = '' OR COALESCE(TRIM(p_description), '') = '' THEN
    RAISE EXCEPTION 'تاريخ البلاغ وسبب البلاغ والوصف حقول مطلوبة.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي المحضر على سطر واحد على الأقل.';
  END IF;

  IF p_report_scope = 'trainee_custody' THEN
    IF p_trainee_id IS NULL THEN
      RAISE EXCEPTION 'يجب تحديد المتدرب عند إعداد محضر تالف أو مفقود لعهدة متدرب.';
    END IF;
    SELECT course_id, batch_id
    INTO v_course_id, v_batch_id
    FROM public.trainees
    WHERE id = p_trainee_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'المتدرب المرتبط بالبلاغ غير موجود.';
    END IF;
  ELSIF p_report_scope = 'warehouse_stock' THEN
    v_course_id := NULL;
    v_batch_id := NULL;
    IF p_warehouse_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.warehouses WHERE id = p_warehouse_id AND is_active = true) THEN
      RAISE EXCEPTION 'المستودع المرتبط ببلاغ تلف المخزون غير موجود أو موقوف.';
    END IF;
  ELSE
    RAISE EXCEPTION 'نطاق البلاغ غير صالح.';
  END IF;

  PERFORM set_config('nizam.mission_workflow', 'create_authorized', true);
  INSERT INTO public.kit_damage_loss_reports (
    report_number, report_date, report_type, report_scope,
    trainee_id, course_id, batch_id, warehouse_id,
    reason, description, attachment_paths, status, created_by, created_by_name
  )
  VALUES (
    '', p_report_date, p_report_type, p_report_scope,
    CASE WHEN p_report_scope = 'trainee_custody' THEN p_trainee_id ELSE NULL END,
    v_course_id,
    v_batch_id,
    p_warehouse_id,
    TRIM(p_reason), TRIM(p_description), COALESCE(p_attachment_paths, '[]'::jsonb),
    'draft', v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, report_number INTO v_rep_id, v_rep_no;
  PERFORM set_config('nizam.mission_workflow', '', true);

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    IF COALESCE((v_line->>'quantity')::NUMERIC(18, 4), 0) <= 0 THEN
      RAISE EXCEPTION 'الكمية المبلغ عنها في السطر (%) يجب أن تكون أكبر من صفر.', v_idx;
    END IF;

    IF p_report_scope = 'trainee_custody' THEN
      SELECT * INTO v_cust FROM public.trainee_custody_items
      WHERE id = (v_line->>'custody_item_id')::UUID AND trainee_id = p_trainee_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'سجل العهدة لا يتبع المتدرب.'; END IF;
      IF (v_line->>'quantity')::NUMERIC(18, 4) > v_cust.remaining_quantity THEN
        RAISE EXCEPTION 'الكمية المبلغ عنها تتجاوز المتبقي في عهدة المتدرب (%).', v_cust.remaining_quantity;
      END IF;
      INSERT INTO public.kit_damage_loss_lines (report_id, line_no, custody_item_id, item_id, unit_id, variant_label, quantity, notes)
      VALUES (v_rep_id, v_idx, v_cust.id, v_cust.item_id, v_cust.unit_id, v_cust.variant_label, (v_line->>'quantity')::NUMERIC(18, 4), NULLIF(TRIM(COALESCE(v_line->>'notes', '')), ''));
    ELSE
      SELECT * INTO v_item FROM public.items WHERE id = (v_line->>'item_id')::UUID;
      IF NOT FOUND THEN RAISE EXCEPTION 'الصنف غير موجود.'; END IF;
      INSERT INTO public.kit_damage_loss_lines (report_id, line_no, custody_item_id, item_id, unit_id, variant_label, quantity, notes)
      VALUES (v_rep_id, v_idx, NULL, v_item.id, v_item.base_unit_id, NULLIF(TRIM(COALESCE(v_line->>'variant_label', '')), ''), (v_line->>'quantity')::NUMERIC(18, 4), NULLIF(TRIM(COALESCE(v_line->>'notes', '')), ''));
    END IF;
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'damage_loss.create', 'kit_damage_loss_reports', v_rep_id, 'missions',
          jsonb_build_object('report_number', v_rep_no, 'report_type', p_report_type, 'report_scope', p_report_scope, 'lines_count', v_idx));

  RETURN v_rep_id;
END;
$$;

-- 2. Fix update_draft_damage_loss_report
CREATE OR REPLACE FUNCTION public.update_draft_damage_loss_report(
  p_report_id UUID,
  p_report_date DATE,
  p_report_type TEXT,
  p_report_scope TEXT,
  p_trainee_id UUID,
  p_warehouse_id UUID,
  p_reason TEXT,
  p_description TEXT,
  p_attachment_paths JSONB,
  p_lines JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_course_id UUID := NULL;
  v_batch_id UUID := NULL;
  v_line JSONB;
  v_idx INT := 0;
  v_cust RECORD;
  v_item RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.damage_loss.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل محاضر التالف والمفقود.';
  END IF;

  SELECT * INTO v_rec FROM public.kit_damage_loss_reports WHERE id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'المحضر غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل المحضر إلا في حالة مسودة أو مرفوض.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمعد المحضر أو المدير فقط تعديله.';
  END IF;

  IF p_report_date IS NULL OR COALESCE(TRIM(p_reason), '') = '' OR COALESCE(TRIM(p_description), '') = '' THEN
    RAISE EXCEPTION 'تاريخ البلاغ وسبب البلاغ والوصف حقول مطلوبة.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي المحضر على سطر واحد على الأقل.';
  END IF;

  IF p_report_scope = 'trainee_custody' THEN
    IF p_trainee_id IS NULL THEN
      RAISE EXCEPTION 'يجب تحديد المتدرب عند إعداد محضر تالف أو مفقود لعهدة متدرب.';
    END IF;
    SELECT course_id, batch_id
    INTO v_course_id, v_batch_id
    FROM public.trainees
    WHERE id = p_trainee_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'المتدرب المرتبط بالبلاغ غير موجود.';
    END IF;
  ELSIF p_report_scope = 'warehouse_stock' THEN
    v_course_id := NULL;
    v_batch_id := NULL;
    IF p_warehouse_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.warehouses WHERE id = p_warehouse_id AND is_active = true) THEN
      RAISE EXCEPTION 'المستودع المرتبط ببلاغ تلف المخزون غير موجود أو موقوف.';
    END IF;
  ELSE
    RAISE EXCEPTION 'نطاق البلاغ غير صالح.';
  END IF;

  PERFORM set_config('nizam.mission_workflow', 'update_authorized', true);
  UPDATE public.kit_damage_loss_reports
  SET report_date = p_report_date,
      report_type = p_report_type,
      report_scope = p_report_scope,
      trainee_id = CASE WHEN p_report_scope = 'trainee_custody' THEN p_trainee_id ELSE NULL END,
      course_id = v_course_id,
      batch_id = v_batch_id,
      warehouse_id = p_warehouse_id,
      reason = TRIM(p_reason),
      description = TRIM(p_description),
      attachment_paths = COALESCE(p_attachment_paths, '[]'::jsonb),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_report_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  DELETE FROM public.kit_damage_loss_lines WHERE report_id = p_report_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    IF COALESCE((v_line->>'quantity')::NUMERIC(18, 4), 0) <= 0 THEN
      RAISE EXCEPTION 'الكمية المبلغ عنها في السطر (%) يجب أن تكون أكبر من صفر.', v_idx;
    END IF;

    IF p_report_scope = 'trainee_custody' THEN
      SELECT * INTO v_cust FROM public.trainee_custody_items
      WHERE id = (v_line->>'custody_item_id')::UUID AND trainee_id = p_trainee_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'سجل العهدة لا يتبع المتدرب.'; END IF;
      IF (v_line->>'quantity')::NUMERIC(18, 4) > v_cust.remaining_quantity THEN
        RAISE EXCEPTION 'الكمية المبلغ عنها تتجاوز المتبقي في عهدة المتدرب (%).', v_cust.remaining_quantity;
      END IF;
      INSERT INTO public.kit_damage_loss_lines (report_id, line_no, custody_item_id, item_id, unit_id, variant_label, quantity, notes)
      VALUES (p_report_id, v_idx, v_cust.id, v_cust.item_id, v_cust.unit_id, v_cust.variant_label, (v_line->>'quantity')::NUMERIC(18, 4), NULLIF(TRIM(COALESCE(v_line->>'notes', '')), ''));
    ELSE
      SELECT * INTO v_item FROM public.items WHERE id = (v_line->>'item_id')::UUID;
      IF NOT FOUND THEN RAISE EXCEPTION 'الصنف غير موجود.'; END IF;
      INSERT INTO public.kit_damage_loss_lines (report_id, line_no, custody_item_id, item_id, unit_id, variant_label, quantity, notes)
      VALUES (p_report_id, v_idx, NULL, v_item.id, v_item.base_unit_id, NULLIF(TRIM(COALESCE(v_line->>'variant_label', '')), ''), (v_line->>'quantity')::NUMERIC(18, 4), NULLIF(TRIM(COALESCE(v_line->>'notes', '')), ''));
    END IF;
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'damage_loss.update', 'kit_damage_loss_reports', p_report_id, 'missions',
          jsonb_build_object('report_number', v_rec.report_number, 'lines_count', v_idx));
END;
$$;

-- 3. Fix potential unassigned RECORD in post_damage_loss_report (`v_ws`)
CREATE OR REPLACE FUNCTION public.post_damage_loss_report(p_report_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_line RECORD;
  v_cust RECORD;
  v_ws_id UUID := NULL;
  v_before NUMERIC(18, 4) := 0;
  v_after NUMERIC(18, 4);
  v_mov_id UUID;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.damage_loss.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل وإغلاق محاضر التالف والمفقود.';
  END IF;

  SELECT * INTO v_rec FROM public.kit_damage_loss_reports WHERE id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'المحضر غير موجود.'; END IF;
  IF v_rec.status = 'posted' THEN RAISE EXCEPTION 'تم ترحيل وإغلاق المحضر مسبقاً.'; END IF;
  IF v_rec.status <> 'approved' THEN RAISE EXCEPTION 'يجب اعتماد المحضر من المدير قبل الترحيل.'; END IF;

  PERFORM set_config('nizam.stock_tx', 'authorized', true);
  PERFORM set_config('nizam.custody_tx', 'authorized', true);
  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);

  FOR v_line IN
    SELECT * FROM public.kit_damage_loss_lines WHERE report_id = p_report_id ORDER BY line_no ASC
  LOOP
    IF v_rec.report_scope = 'trainee_custody' THEN
      SELECT * INTO v_cust FROM public.trainee_custody_items WHERE id = v_line.custody_item_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'سجل العهدة المرتبط بالسطر غير موجود.'; END IF;
      IF v_line.quantity > v_cust.remaining_quantity THEN
        RAISE EXCEPTION 'الكمية المبلغ عنها (%) تتجاوز المتبقي في عهدة المتدرب (%).', v_line.quantity, v_cust.remaining_quantity;
      END IF;

      IF v_rec.report_type = 'damage' THEN
        UPDATE public.trainee_custody_items
        SET damaged_quantity = damaged_quantity + v_line.quantity,
            clearance_status = CASE WHEN (original_quantity - (returned_quantity + exchanged_out_quantity + damaged_quantity + v_line.quantity + lost_quantity)) = 0 THEN 'fully_returned' ELSE 'partial_return' END,
            last_event_at = now()
        WHERE id = v_cust.id;
      ELSE
        UPDATE public.trainee_custody_items
        SET lost_quantity = lost_quantity + v_line.quantity,
            clearance_status = CASE WHEN (original_quantity - (returned_quantity + exchanged_out_quantity + damaged_quantity + lost_quantity + v_line.quantity)) = 0 THEN 'fully_returned' ELSE 'partial_return' END,
            last_event_at = now()
        WHERE id = v_cust.id;
      END IF;

      INSERT INTO public.trainee_custody_ledger (
        entry_number, trainee_id, course_id, batch_id, custody_item_id,
        event_type, document_type, document_id, source_line_id, document_number,
        item_id, unit_id, variant_label, quantity, signed_custody_delta,
        condition_label, stock_movement_id, event_date, notes, created_by, created_by_name
      )
      VALUES (
        '', v_rec.trainee_id, v_rec.course_id, v_rec.batch_id, v_cust.id,
        v_rec.report_type, 'kit_damage_loss_report', v_rec.id, v_line.id, v_rec.report_number,
        v_line.item_id, v_line.unit_id, v_line.variant_label, v_line.quantity, -v_line.quantity,
        v_rec.report_type, NULL, v_rec.report_date, v_rec.reason, v_actor.actor_id, v_actor.actor_name
      );
    ELSE
      -- warehouse_stock scope: deduct atomically from warehouse_stock
      v_ws_id := NULL;
      v_before := 0;
      SELECT id, quantity_on_hand INTO v_ws_id, v_before
      FROM public.warehouse_stock
      WHERE warehouse_id = v_rec.warehouse_id AND item_id = v_line.item_id
      FOR UPDATE;
      v_before := COALESCE(v_before, 0);
      IF v_ws_id IS NULL OR v_before < v_line.quantity THEN
        RAISE EXCEPTION 'رصيد المستودع (%) أقل من كمية التلف/الفقد المسجلة (%).', v_before, v_line.quantity;
      END IF;
      v_after := v_before - v_line.quantity;

      UPDATE public.warehouse_stock SET quantity_on_hand = v_after, last_movement_at = now() WHERE id = v_ws_id;

      INSERT INTO public.stock_movements (
        movement_number, item_id, warehouse_id, movement_type,
        document_type, document_id, source_line_id, document_number,
        unit_id, quantity, signed_quantity, unit_cost, total_cost,
        balance_before, balance_after, movement_date, created_by, created_by_name
      )
      VALUES (
        '', v_line.item_id, v_rec.warehouse_id, 'adjustment_out',
        'kit_damage_loss_report', v_rec.id, v_line.id, v_rec.report_number,
        v_line.unit_id, v_line.quantity, -v_line.quantity, NULL, NULL,
        v_before, v_after, v_rec.report_date, v_actor.actor_id, v_actor.actor_name
      )
      RETURNING id INTO v_mov_id;

      UPDATE public.kit_damage_loss_lines SET stock_movement_id = v_mov_id WHERE id = v_line.id;
    END IF;
  END LOOP;

  UPDATE public.kit_damage_loss_reports
  SET status = 'posted', posted_by = v_actor.actor_id, posted_at = now(), closed_at = now()
  WHERE id = p_report_id;

  PERFORM set_config('nizam.stock_tx', '', true);
  PERFORM set_config('nizam.custody_tx', '', true);
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'damage_loss.post', 'kit_damage_loss_reports', p_report_id, 'missions',
          jsonb_build_object('report_number', v_rec.report_number, 'report_scope', v_rec.report_scope, 'report_type', v_rec.report_type));
END;
$$;

-- 4. Fix potential unassigned RECORD checks in kit delivery & kit exchange RPCs
CREATE OR REPLACE FUNCTION public.update_draft_kit_delivery(
  p_delivery_id UUID,
  p_delivery_date DATE,
  p_stock_issue_id UUID,
  p_recipient_name TEXT,
  p_notes TEXT,
  p_lines JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_issue RECORD;
  v_line JSONB;
  v_idx INT := 0;
  v_sil RECORD;
  v_mki RECORD;
  v_planned NUMERIC(18, 4);
  v_delivered NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.deliveries.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل محاضر التسليم الشخصي.';
  END IF;

  SELECT * INTO v_rec FROM public.trainee_kit_deliveries WHERE id = p_delivery_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التسليم غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل محضر التسليم إلا في حالة مسودة أو مرفوض.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط تعديله.';
  END IF;

  SELECT * INTO v_issue FROM public.stock_issues WHERE id = p_stock_issue_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الصرف المخزني المرجعي غير موجود.';
  END IF;
  IF v_issue.status <> 'posted' THEN
    RAISE EXCEPTION 'يجب أن يكون سند الصرف المخزني المرجعي مرحّلاً.';
  END IF;
  IF p_delivery_date IS NULL OR COALESCE(TRIM(p_recipient_name), '') = '' THEN
    RAISE EXCEPTION 'تاريخ التسليم واسم المستلم حقول مطلوبة.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي محضر التسليم على سطر واحد على الأقل.';
  END IF;

  PERFORM set_config('nizam.mission_workflow', 'update_authorized', true);
  UPDATE public.trainee_kit_deliveries
  SET delivery_date = p_delivery_date,
      warehouse_id = v_issue.warehouse_id,
      stock_issue_id = v_issue.id,
      recipient_name = TRIM(p_recipient_name),
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_delivery_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  DELETE FROM public.trainee_kit_delivery_lines WHERE delivery_id = p_delivery_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    SELECT sil.*, u.allow_fractional
    INTO v_sil
    FROM public.stock_issue_lines sil
    JOIN public.measure_units u ON u.id = sil.unit_id
    WHERE sil.id = (v_line->>'stock_issue_line_id')::UUID
      AND sil.issue_id = p_stock_issue_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'سطر سند الصرف المحدد لا يتبع سند الصرف المرجعي.';
    END IF;

    SELECT * INTO v_mki FROM public.mission_kit_items WHERE item_id = v_sil.item_id AND is_active = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'الصنف في السطر (%) غير مفعّل ضمن دليل المهمات والتجهيزات.', v_idx;
    END IF;

    v_planned := (v_line->>'planned_quantity')::NUMERIC(18, 4);
    v_delivered := (v_line->>'delivered_quantity')::NUMERIC(18, 4);
    IF v_planned <= 0 OR v_delivered <= 0 THEN
      RAISE EXCEPTION 'الكميات في السطر (%) يجب أن تكون موجبة.', v_idx;
    END IF;
    IF NOT v_sil.allow_fractional AND (v_planned <> trunc(v_planned) OR v_delivered <> trunc(v_delivered)) THEN
      RAISE EXCEPTION 'وحدة القياس للصنف في السطر (%) لا تقبل الكسور العشرية.', v_idx;
    END IF;
    IF v_mki.requires_size AND COALESCE(NULLIF(TRIM(COALESCE(v_line->>'variant_label', '')), ''), v_sil.variant_label, '') = '' THEN
      RAISE EXCEPTION 'الصنف في السطر (%) يتطلب تحديد المقاس.', v_idx;
    END IF;

    INSERT INTO public.trainee_kit_delivery_lines (
      delivery_id, line_no, stock_issue_line_id, item_id, unit_id,
      variant_label, custody_kind, planned_quantity, delivered_quantity,
      delivery_condition, delivered_date, notes
    )
    VALUES (
      p_delivery_id, v_idx, v_sil.id, v_sil.item_id, v_sil.unit_id,
      COALESCE(NULLIF(TRIM(COALESCE(v_line->>'variant_label', '')), ''), v_sil.variant_label),
      v_mki.custody_kind, v_planned, v_delivered,
      COALESCE(NULLIF(TRIM(COALESCE(v_line->>'delivery_condition', '')), ''), v_mki.default_condition),
      p_delivery_date,
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_delivery.update', 'trainee_kit_deliveries', p_delivery_id, 'missions',
          jsonb_build_object('delivery_number', v_rec.delivery_number, 'lines_count', v_idx));
END;
$$;

CREATE OR REPLACE FUNCTION public.post_kit_delivery(p_delivery_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_issue RECORD;
  v_line RECORD;
  v_sil RECORD;
  v_already_allocated NUMERIC(18, 4);
  v_custody_id UUID;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.deliveries.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل محاضر التسليم للعهد.';
  END IF;

  SELECT * INTO v_rec FROM public.trainee_kit_deliveries WHERE id = p_delivery_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر التسليم غير موجود.'; END IF;
  IF v_rec.status = 'posted' THEN RAISE EXCEPTION 'تم ترحيل محضر التسليم مسبقاً.'; END IF;
  IF v_rec.status <> 'approved' THEN RAISE EXCEPTION 'يجب اعتماد محضر التسليم قبل ترحيله.'; END IF;

  SELECT * INTO v_issue FROM public.stock_issues WHERE id = v_rec.stock_issue_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سند الصرف المرتبط غير موجود؛ لا يمكن تثبيت العهدة.';
  END IF;
  IF v_issue.status <> 'posted' THEN
    RAISE EXCEPTION 'سند الصرف المرتبط غير مرحّل؛ لا يمكن تثبيت العهدة قبل ترحيل سند الصرف المخزني.';
  END IF;

  PERFORM set_config('nizam.custody_tx', 'authorized', true);
  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);

  FOR v_line IN
    SELECT * FROM public.trainee_kit_delivery_lines
    WHERE delivery_id = p_delivery_id
    ORDER BY stock_issue_line_id ASC, line_no ASC
  LOOP
    SELECT * INTO v_sil FROM public.stock_issue_lines
    WHERE id = v_line.stock_issue_line_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'سطر سند الصرف المرتبط غير موجود.';
    END IF;

    SELECT COALESCE((
      SELECT SUM(dl.delivered_quantity)
      FROM public.trainee_kit_delivery_lines dl
      JOIN public.trainee_kit_deliveries d ON d.id = dl.delivery_id
      WHERE dl.stock_issue_line_id = v_line.stock_issue_line_id
        AND d.status = 'posted'
    ), 0) + COALESCE((
      SELECT SUM(el.quantity)
      FROM public.trainee_kit_exchange_lines el
      JOIN public.trainee_kit_exchanges e ON e.id = el.exchange_id
      WHERE el.replacement_stock_issue_line_id = v_line.stock_issue_line_id
        AND e.status = 'posted'
    ), 0)
    INTO v_already_allocated;

    IF v_already_allocated + v_line.delivered_quantity > v_sil.issued_quantity THEN
      RAISE EXCEPTION 'الكمية المسلمة تتجاوز الكمية المصروفة فعلاً في سند الصرف (المصروف: %، المخصص سابقاً: %، المطلوب الآن: %).',
        v_sil.issued_quantity, v_already_allocated, v_line.delivered_quantity;
    END IF;

    INSERT INTO public.trainee_custody_items (
      trainee_id, course_id, batch_id, delivery_id, delivery_line_id,
      stock_issue_id, stock_issue_line_id, warehouse_id, item_id, unit_id,
      variant_label, custody_kind, delivery_condition, original_quantity,
      clearance_status, delivered_date, last_event_at
    )
    VALUES (
      v_rec.trainee_id, v_rec.course_id, v_rec.batch_id, v_rec.id, v_line.id,
      v_rec.stock_issue_id, v_line.stock_issue_line_id, v_rec.warehouse_id, v_line.item_id, v_line.unit_id,
      v_line.variant_label, v_line.custody_kind, v_line.delivery_condition, v_line.delivered_quantity,
      CASE WHEN v_line.custody_kind = 'consumable' THEN 'consumable_exempt' ELSE 'open' END,
      v_line.delivered_date, now()
    )
    RETURNING id INTO v_custody_id;

    INSERT INTO public.trainee_custody_ledger (
      entry_number, trainee_id, course_id, batch_id, custody_item_id,
      event_type, document_type, document_id, source_line_id, document_number,
      item_id, unit_id, variant_label, quantity, signed_custody_delta,
      condition_label, stock_movement_id, event_date, notes, created_by, created_by_name
    )
    VALUES (
      '', v_rec.trainee_id, v_rec.course_id, v_rec.batch_id, v_custody_id,
      'delivery', 'trainee_kit_delivery', v_rec.id, v_line.id, v_rec.delivery_number,
      v_line.item_id, v_line.unit_id, v_line.variant_label, v_line.delivered_quantity, v_line.delivered_quantity,
      v_line.delivery_condition, NULL, v_line.delivered_date, v_line.notes, v_actor.actor_id, v_actor.actor_name
    );
  END LOOP;

  UPDATE public.trainee_kit_deliveries
  SET status = 'posted', posted_by = v_actor.actor_id, posted_at = now()
  WHERE id = p_delivery_id;

  PERFORM set_config('nizam.custody_tx', '', true);
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_delivery.post', 'trainee_kit_deliveries', p_delivery_id, 'missions',
          jsonb_build_object('delivery_number', v_rec.delivery_number, 'stock_issue_id', v_rec.stock_issue_id, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

CREATE OR REPLACE FUNCTION public.create_draft_kit_exchange(
  p_trainee_id UUID,
  p_exchange_date DATE,
  p_warehouse_id UUID,
  p_notes TEXT,
  p_lines JSONB,
  p_replacement_stock_issue_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_trainee RECORD;
  v_wh RECORD;
  v_ex_id UUID;
  v_ex_no TEXT;
  v_line JSONB;
  v_idx INT := 0;
  v_cust RECORD;
  v_is_exchangeable BOOLEAN := NULL;
  v_rep_item RECORD;
  v_qty NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.exchanges.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إنشاء محاضر الاستبدال.';
  END IF;

  SELECT * INTO v_trainee FROM public.trainees WHERE id = p_trainee_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'المتدرب غير موجود.'; END IF;
  IF v_trainee.custody_closed THEN RAISE EXCEPTION 'عهدة المتدرب مغلقة نهائياً.'; END IF;

  SELECT * INTO v_wh FROM public.warehouses WHERE id = p_warehouse_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'المستودع المحدد غير موجود أو موقوف.'; END IF;
  IF p_exchange_date IS NULL OR p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'تاريخ الاستبدال وسطرا واحدا على الأقل حقول إلزامية.';
  END IF;

  PERFORM set_config('nizam.mission_workflow', 'create_authorized', true);
  INSERT INTO public.trainee_kit_exchanges (
    exchange_number, trainee_id, course_id, batch_id, exchange_date,
    warehouse_id, replacement_stock_issue_id, responsible_by, responsible_by_name,
    status, notes, created_by, created_by_name
  )
  VALUES (
    '', v_trainee.id, v_trainee.course_id, v_trainee.batch_id, p_exchange_date,
    p_warehouse_id, p_replacement_stock_issue_id, v_actor.actor_id, v_actor.actor_name,
    'draft', NULLIF(TRIM(COALESCE(p_notes, '')), ''), v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, exchange_number INTO v_ex_id, v_ex_no;
  PERFORM set_config('nizam.mission_workflow', '', true);

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    SELECT * INTO v_cust FROM public.trainee_custody_items
    WHERE id = (v_line->>'custody_item_id')::UUID AND trainee_id = p_trainee_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'سجل العهدة المحدد للاستبدال لا يتبع هذا المتدرب.'; END IF;

    v_is_exchangeable := NULL;
    SELECT is_exchangeable INTO v_is_exchangeable FROM public.mission_kit_items WHERE item_id = v_cust.item_id;
    IF FOUND AND COALESCE(v_is_exchangeable, true) = false THEN
      RAISE EXCEPTION 'هذا الصنف غير مصرح باستبداله وفق إعدادات دليل المهمات.';
    END IF;

    v_qty := (v_line->>'quantity')::NUMERIC(18, 4);
    IF v_qty <= 0 OR v_qty > v_cust.remaining_quantity THEN
      RAISE EXCEPTION 'كمية الاستبدال يجب أن تكون موجبة ولا تتجاوز المتبقي في العهدة (%).', v_cust.remaining_quantity;
    END IF;

    SELECT i.*, u.allow_fractional INTO v_rep_item
    FROM public.items i
    JOIN public.measure_units u ON u.id = i.base_unit_id
    WHERE i.id = COALESCE(NULLIF(TRIM(COALESCE(v_line->>'replacement_item_id', '')), '')::UUID, v_cust.item_id)
      AND i.is_active = true;
    IF NOT FOUND THEN RAISE EXCEPTION 'الصنف البديل غير موجود أو موقوف.'; END IF;

    INSERT INTO public.trainee_kit_exchange_lines (
      exchange_id, line_no, custody_item_id, returned_item_id, old_variant_label,
      returned_condition, exchange_reason, replacement_item_id, replacement_unit_id,
      replacement_variant_label, replacement_stock_issue_line_id, quantity, notes
    )
    VALUES (
      v_ex_id, v_idx, v_cust.id, v_cust.item_id, v_cust.variant_label,
      v_line->>'returned_condition', TRIM(v_line->>'exchange_reason'),
      v_rep_item.id, v_rep_item.base_unit_id,
      NULLIF(TRIM(COALESCE(v_line->>'replacement_variant_label', '')), ''),
      NULLIF(TRIM(COALESCE(v_line->>'replacement_stock_issue_line_id', '')), '')::UUID,
      v_qty,
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_exchange.create', 'trainee_kit_exchanges', v_ex_id, 'missions',
          jsonb_build_object('exchange_number', v_ex_no, 'trainee_id', p_trainee_id, 'lines_count', v_idx));

  RETURN v_ex_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_draft_kit_exchange(
  p_exchange_id UUID,
  p_exchange_date DATE,
  p_warehouse_id UUID,
  p_notes TEXT,
  p_lines JSONB,
  p_replacement_stock_issue_id UUID DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_wh RECORD;
  v_line JSONB;
  v_idx INT := 0;
  v_cust RECORD;
  v_is_exchangeable BOOLEAN := NULL;
  v_rep_item RECORD;
  v_qty NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.exchanges.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل محاضر الاستبدال.';
  END IF;

  SELECT * INTO v_rec FROM public.trainee_kit_exchanges WHERE id = p_exchange_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستبدال غير موجود.'; END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل محضر الاستبدال إلا في حالة مسودة أو مرفوض.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط تعديله.';
  END IF;

  SELECT * INTO v_wh FROM public.warehouses WHERE id = p_warehouse_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'المستودع المحدد غير موجود أو موقوف.'; END IF;
  IF p_exchange_date IS NULL OR p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'تاريخ الاستبدال وسطرا واحدا على الأقل حقول إلزامية.';
  END IF;

  PERFORM set_config('nizam.mission_workflow', 'update_authorized', true);
  UPDATE public.trainee_kit_exchanges
  SET exchange_date = p_exchange_date,
      warehouse_id = p_warehouse_id,
      replacement_stock_issue_id = p_replacement_stock_issue_id,
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_exchange_id;
  PERFORM set_config('nizam.mission_workflow', '', true);

  DELETE FROM public.trainee_kit_exchange_lines WHERE exchange_id = p_exchange_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    SELECT * INTO v_cust FROM public.trainee_custody_items
    WHERE id = (v_line->>'custody_item_id')::UUID AND trainee_id = v_rec.trainee_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'سجل العهدة المحدد للاستبدال لا يتبع هذا المتدرب.'; END IF;

    v_is_exchangeable := NULL;
    SELECT is_exchangeable INTO v_is_exchangeable FROM public.mission_kit_items WHERE item_id = v_cust.item_id;
    IF FOUND AND COALESCE(v_is_exchangeable, true) = false THEN
      RAISE EXCEPTION 'هذا الصنف غير مصرح باستبداله وفق إعدادات دليل المهمات.';
    END IF;

    v_qty := (v_line->>'quantity')::NUMERIC(18, 4);
    IF v_qty <= 0 OR v_qty > v_cust.remaining_quantity THEN
      RAISE EXCEPTION 'كمية الاستبدال يجب أن تكون موجبة ولا تتجاوز المتبقي في العهدة (%).', v_cust.remaining_quantity;
    END IF;

    SELECT i.*, u.allow_fractional INTO v_rep_item
    FROM public.items i
    JOIN public.measure_units u ON u.id = i.base_unit_id
    WHERE i.id = COALESCE(NULLIF(TRIM(COALESCE(v_line->>'replacement_item_id', '')), '')::UUID, v_cust.item_id)
      AND i.is_active = true;
    IF NOT FOUND THEN RAISE EXCEPTION 'الصنف البديل غير موجود أو موقوف.'; END IF;

    INSERT INTO public.trainee_kit_exchange_lines (
      exchange_id, line_no, custody_item_id, returned_item_id, old_variant_label,
      returned_condition, exchange_reason, replacement_item_id, replacement_unit_id,
      replacement_variant_label, replacement_stock_issue_line_id, quantity, notes
    )
    VALUES (
      p_exchange_id, v_idx, v_cust.id, v_cust.item_id, v_cust.variant_label,
      v_line->>'returned_condition', TRIM(v_line->>'exchange_reason'),
      v_rep_item.id, v_rep_item.base_unit_id,
      NULLIF(TRIM(COALESCE(v_line->>'replacement_variant_label', '')), ''),
      NULLIF(TRIM(COALESCE(v_line->>'replacement_stock_issue_line_id', '')), '')::UUID,
      v_qty,
      NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_exchange.update', 'trainee_kit_exchanges', p_exchange_id, 'missions',
          jsonb_build_object('exchange_number', v_rec.exchange_number, 'lines_count', v_idx));
END;
$$;

CREATE OR REPLACE FUNCTION public.post_kit_exchange(p_exchange_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_line RECORD;
  v_cust RECORD;
  v_ws_id UUID := NULL;
  v_before NUMERIC(18, 4) := 0;
  v_after NUMERIC(18, 4);
  v_ret_mov_id UUID;
  v_iss_mov_id UUID;
  v_new_cust_id UUID;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('missions.exchanges.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل محاضر الاستبدال.';
  END IF;

  SELECT * INTO v_rec FROM public.trainee_kit_exchanges WHERE id = p_exchange_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'محضر الاستبدال غير موجود.'; END IF;
  IF v_rec.status = 'posted' THEN RAISE EXCEPTION 'تم ترحيل محضر الاستبدال مسبقاً.'; END IF;
  IF v_rec.status <> 'approved' THEN RAISE EXCEPTION 'يجب اعتماد محضر الاستبدال قبل ترحيله.'; END IF;

  PERFORM set_config('nizam.stock_tx', 'authorized', true);
  PERFORM set_config('nizam.custody_tx', 'authorized', true);
  PERFORM set_config('nizam.mission_workflow', 'workflow_authorized', true);

  FOR v_line IN
    SELECT * FROM public.trainee_kit_exchange_lines WHERE exchange_id = p_exchange_id ORDER BY line_no ASC
  LOOP
    SELECT * INTO v_cust FROM public.trainee_custody_items WHERE id = v_line.custody_item_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'سجل العهدة المرتبط بالاستبدال غير موجود.'; END IF;
    IF v_cust.remaining_quantity < v_line.quantity THEN
      RAISE EXCEPTION 'الكمية المتبقية في العهدة (%) أقل من الكمية المطلوب استبدالها (%).', v_cust.remaining_quantity, v_line.quantity;
    END IF;

    v_ret_mov_id := NULL;
    v_iss_mov_id := NULL;

    -- Step 1: Handle returned old piece
    IF v_line.returned_condition = 'reusable' THEN
      v_before := 0;
      SELECT quantity_on_hand INTO v_before FROM public.warehouse_stock
      WHERE warehouse_id = v_rec.warehouse_id AND item_id = v_line.returned_item_id FOR UPDATE;
      v_before := COALESCE(v_before, 0);

      INSERT INTO public.warehouse_stock (warehouse_id, item_id, quantity_on_hand, last_movement_at)
      VALUES (v_rec.warehouse_id, v_line.returned_item_id, v_line.quantity, now())
      ON CONFLICT (warehouse_id, item_id) DO UPDATE
        SET quantity_on_hand = public.warehouse_stock.quantity_on_hand + EXCLUDED.quantity_on_hand,
            last_movement_at = now()
      RETURNING quantity_on_hand INTO v_after;

      INSERT INTO public.stock_movements (
        movement_number, item_id, warehouse_id, movement_type,
        document_type, document_id, source_line_id, document_number,
        unit_id, quantity, signed_quantity, unit_cost, total_cost,
        balance_before, balance_after, movement_date, created_by, created_by_name
      )
      VALUES (
        '', v_line.returned_item_id, v_rec.warehouse_id, 'return_in',
        'trainee_kit_exchange', v_rec.id, v_line.id, v_rec.exchange_number,
        v_cust.unit_id, v_line.quantity, v_line.quantity, NULL, NULL,
        v_before, v_after, v_rec.exchange_date, v_actor.actor_id, v_actor.actor_name
      )
      RETURNING id INTO v_ret_mov_id;
    END IF;

    -- Update old custody position
    UPDATE public.trainee_custody_items
    SET exchanged_out_quantity = exchanged_out_quantity + v_line.quantity,
        clearance_status = CASE
          WHEN (original_quantity - (returned_quantity + exchanged_out_quantity + v_line.quantity + damaged_quantity + lost_quantity)) = 0
          THEN 'fully_returned' ELSE 'partial_return'
        END,
        last_event_at = now()
    WHERE id = v_cust.id;

    INSERT INTO public.trainee_custody_ledger (
      entry_number, trainee_id, course_id, batch_id, custody_item_id,
      event_type, document_type, document_id, source_line_id, document_number,
      item_id, unit_id, variant_label, quantity, signed_custody_delta,
      condition_label, stock_movement_id, event_date, notes, created_by, created_by_name
    )
    VALUES (
      '', v_rec.trainee_id, v_rec.course_id, v_rec.batch_id, v_cust.id,
      'exchange_return', 'trainee_kit_exchange', v_rec.id, v_line.id, v_rec.exchange_number,
      v_line.returned_item_id, v_cust.unit_id, v_line.old_variant_label, v_line.quantity, -v_line.quantity,
      v_line.returned_condition, v_ret_mov_id, v_rec.exchange_date, v_line.exchange_reason, v_actor.actor_id, v_actor.actor_name
    );

    -- Step 2: Handle replacement piece
    IF v_line.replacement_stock_issue_line_id IS NULL THEN
      v_ws_id := NULL;
      v_before := 0;
      SELECT id, quantity_on_hand INTO v_ws_id, v_before
      FROM public.warehouse_stock
      WHERE warehouse_id = v_rec.warehouse_id AND item_id = v_line.replacement_item_id
      FOR UPDATE;
      v_before := COALESCE(v_before, 0);
      IF v_ws_id IS NULL OR v_before < v_line.quantity THEN
        RAISE EXCEPTION 'الرصيد المتاح للصنف البديل في المستودع (%) أقل من المطلوب للاستبدال (%).', v_before, v_line.quantity;
      END IF;
      v_after := v_before - v_line.quantity;

      UPDATE public.warehouse_stock
      SET quantity_on_hand = v_after, last_movement_at = now()
      WHERE id = v_ws_id;

      INSERT INTO public.stock_movements (
        movement_number, item_id, warehouse_id, movement_type,
        document_type, document_id, source_line_id, document_number,
        unit_id, quantity, signed_quantity, unit_cost, total_cost,
        balance_before, balance_after, movement_date, created_by, created_by_name
      )
      VALUES (
        '', v_line.replacement_item_id, v_rec.warehouse_id, 'issue_out',
        'trainee_kit_exchange', v_rec.id, v_line.id, v_rec.exchange_number,
        v_line.replacement_unit_id, v_line.quantity, -v_line.quantity, NULL, NULL,
        v_before, v_after, v_rec.exchange_date, v_actor.actor_id, v_actor.actor_name
      )
      RETURNING id INTO v_iss_mov_id;
    ELSE
      -- Verify linked posted stock_issue_line has sufficient unallocated balance (no double deduction)
      DECLARE
        v_rep_sil RECORD;
        v_rep_allocated NUMERIC(18, 4);
      BEGIN
        SELECT sil.*, si.status AS issue_status INTO v_rep_sil
        FROM public.stock_issue_lines sil
        JOIN public.stock_issues si ON si.id = sil.issue_id
        WHERE sil.id = v_line.replacement_stock_issue_line_id
        FOR UPDATE OF sil;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'سند الصرف المرتبط بالقطعة البديلة غير موجود.';
        END IF;
        IF v_rep_sil.issue_status <> 'posted' THEN
          RAISE EXCEPTION 'سند الصرف المرتبط بالقطعة البديلة غير مرحّل.';
        END IF;

        SELECT COALESCE((
          SELECT SUM(dl.delivered_quantity) FROM public.trainee_kit_delivery_lines dl
          JOIN public.trainee_kit_deliveries d ON d.id = dl.delivery_id
          WHERE dl.stock_issue_line_id = v_line.replacement_stock_issue_line_id AND d.status = 'posted'
        ), 0) + COALESCE((
          SELECT SUM(el.quantity) FROM public.trainee_kit_exchange_lines el
          JOIN public.trainee_kit_exchanges e ON e.id = el.exchange_id
          WHERE el.replacement_stock_issue_line_id = v_line.replacement_stock_issue_line_id AND e.status = 'posted'
        ), 0) INTO v_rep_allocated;

        IF v_rep_allocated + v_line.quantity > v_rep_sil.issued_quantity THEN
          RAISE EXCEPTION 'الكمية البديلة المطلوبة تتجاوز المتاح غير المخصص في سطر سند الصرف المرتبط.';
        END IF;
      END;
    END IF;

    UPDATE public.trainee_kit_exchange_lines
    SET return_movement_id = v_ret_mov_id,
        issue_movement_id = v_iss_mov_id
    WHERE id = v_line.id;

    INSERT INTO public.trainee_custody_items (
      trainee_id, course_id, batch_id, source_exchange_id, source_exchange_line_id,
      stock_issue_id, stock_issue_line_id, warehouse_id, item_id, unit_id,
      variant_label, custody_kind, delivery_condition, original_quantity,
      clearance_status, delivered_date, last_event_at
    )
    VALUES (
      v_rec.trainee_id, v_rec.course_id, v_rec.batch_id, v_rec.id, v_line.id,
      v_rec.replacement_stock_issue_id, v_line.replacement_stock_issue_line_id,
      v_rec.warehouse_id, v_line.replacement_item_id, v_line.replacement_unit_id,
      v_line.replacement_variant_label, v_cust.custody_kind, 'new', v_line.quantity,
      CASE WHEN v_cust.custody_kind = 'consumable' THEN 'consumable_exempt' ELSE 'open' END,
      v_rec.exchange_date, now()
    )
    RETURNING id INTO v_new_cust_id;

    INSERT INTO public.trainee_custody_ledger (
      entry_number, trainee_id, course_id, batch_id, custody_item_id,
      event_type, document_type, document_id, source_line_id, document_number,
      item_id, unit_id, variant_label, quantity, signed_custody_delta,
      condition_label, stock_movement_id, event_date, notes, created_by, created_by_name
    )
    VALUES (
      '', v_rec.trainee_id, v_rec.course_id, v_rec.batch_id, v_new_cust_id,
      'exchange_issue', 'trainee_kit_exchange', v_rec.id, v_line.id, v_rec.exchange_number,
      v_line.replacement_item_id, v_line.replacement_unit_id, v_line.replacement_variant_label,
      v_line.quantity, v_line.quantity, 'new', v_iss_mov_id, v_rec.exchange_date,
      v_line.exchange_reason, v_actor.actor_id, v_actor.actor_name
    );
  END LOOP;

  UPDATE public.trainee_kit_exchanges
  SET status = 'posted', posted_by = v_actor.actor_id, posted_at = now()
  WHERE id = p_exchange_id;

  PERFORM set_config('nizam.stock_tx', '', true);
  PERFORM set_config('nizam.custody_tx', '', true);
  PERFORM set_config('nizam.mission_workflow', '', true);

  INSERT INTO public.audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details)
  VALUES (v_actor.actor_id, v_actor.actor_name, v_actor.role_code, 'kit_exchange.post', 'trainee_kit_exchanges', p_exchange_id, 'missions',
          jsonb_build_object('exchange_number', v_rec.exchange_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')));
END;
$$;

-- 5. Fix ambiguous `item_id` inside `all_keys` CTE in rpt_sizes_required_vs_available
CREATE OR REPLACE FUNCTION public.rpt_sizes_required_vs_available(
  p_course_id UUID DEFAULT NULL,
  p_batch_id UUID DEFAULT NULL,
  p_item_id UUID DEFAULT NULL
)
RETURNS TABLE (
  item_id UUID,
  item_code TEXT,
  item_name_ar TEXT,
  variant_label TEXT,
  planned_quantity NUMERIC(18, 4),
  delivered_quantity NUMERIC(18, 4),
  warehouse_total_stock NUMERIC(18, 4)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_permission('missions.reports.view') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على تقرير المقاسات.';
  END IF;

  RETURN QUERY
  WITH delivered_by_variant AS (
    SELECT ci.item_id, COALESCE(ci.variant_label, 'غير محدد') AS v_label, SUM(ci.original_quantity) AS qty
    FROM public.trainee_custody_items ci
    WHERE (p_course_id IS NULL OR ci.course_id = p_course_id)
      AND (p_batch_id IS NULL OR ci.batch_id = p_batch_id)
      AND (p_item_id IS NULL OR ci.item_id = p_item_id)
    GROUP BY ci.item_id, COALESCE(ci.variant_label, 'غير محدد')
  ),
  planned_by_item AS (
    SELECT
      bpl.item_id,
      COALESCE(bpl.required_variant_label, 'حسب مقاس المتدرب') AS v_label,
      SUM(bpl.quantity_per_trainee * GREATEST(b.enrolled_trainees_count, b.target_trainees_count)) AS qty
    FROM public.batch_kit_plan_lines bpl
    JOIN public.batch_kit_plans bp ON bp.id = bpl.plan_id
    JOIN public.training_batches b ON b.id = bp.batch_id
    WHERE (p_course_id IS NULL OR b.course_id = p_course_id)
      AND (p_batch_id IS NULL OR b.id = p_batch_id)
      AND (p_item_id IS NULL OR bpl.item_id = p_item_id)
    GROUP BY bpl.item_id, COALESCE(bpl.required_variant_label, 'حسب مقاس المتدرب')
  ),
  all_keys AS (
    SELECT dbv.item_id, dbv.v_label FROM delivered_by_variant dbv
    UNION
    SELECT pbi.item_id, pbi.v_label FROM planned_by_item pbi
  )
  SELECT
    i.id,
    i.code,
    i.name_ar,
    ak.v_label,
    COALESCE(pi.qty, 0)::NUMERIC(18, 4),
    COALESCE(dv.qty, 0)::NUMERIC(18, 4),
    COALESCE((SELECT SUM(ws.quantity_on_hand) FROM public.warehouse_stock ws WHERE ws.item_id = i.id), 0)::NUMERIC(18, 4)
  FROM all_keys ak
  JOIN public.items i ON i.id = ak.item_id
  LEFT JOIN planned_by_item pi ON pi.item_id = ak.item_id AND pi.v_label = ak.v_label
  LEFT JOIN delivered_by_variant dv ON dv.item_id = ak.item_id AND dv.v_label = ak.v_label
  ORDER BY i.code ASC, ak.v_label ASC;
END;
$$;

-- Re-affirm least-privilege EXECUTE grants matching 0012
REVOKE ALL ON FUNCTION public.create_draft_damage_loss_report(DATE, TEXT, TEXT, UUID, UUID, TEXT, TEXT, JSONB, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_damage_loss_report(UUID, DATE, TEXT, TEXT, UUID, UUID, TEXT, TEXT, JSONB, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_damage_loss_report(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_kit_delivery(UUID, DATE, UUID, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_kit_delivery(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_draft_kit_exchange(UUID, DATE, UUID, TEXT, JSONB, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_kit_exchange(UUID, DATE, UUID, TEXT, JSONB, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_kit_exchange(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpt_sizes_required_vs_available(UUID, UUID, UUID) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_draft_damage_loss_report(DATE, TEXT, TEXT, UUID, UUID, TEXT, TEXT, JSONB, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_damage_loss_report(UUID, DATE, TEXT, TEXT, UUID, UUID, TEXT, TEXT, JSONB, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_damage_loss_report(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_kit_delivery(UUID, DATE, UUID, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_kit_delivery(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_draft_kit_exchange(UUID, DATE, UUID, TEXT, JSONB, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_kit_exchange(UUID, DATE, UUID, TEXT, JSONB, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_kit_exchange(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpt_sizes_required_vs_available(UUID, UUID, UUID) TO authenticated, service_role;

COMMIT;
