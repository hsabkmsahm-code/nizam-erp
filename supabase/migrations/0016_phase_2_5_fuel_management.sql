-- ============================================================================
-- Nizam ERP - Migration 0016: Phase 2.5 Fuel Management (إدارة المحروقات)
-- Scope: Fuel Tanks (1:1 linked to fuel warehouses), Fuel Consumers (Vehicles &
--        Generators), Tanker Receipts with DB-isolated Costs, Atomic Fuel
--        Dispensing Orders (1:1 stock_issues + zero double-deduction + pump
--        meter concurrency lock + immutable pump history), Physical Dip Logs
--        with optional stock_counts reconciliation, Safety Reserve & Anomaly
--        Detection, Strict SoD, RLS & Explicit Grants.
-- Prerequisite: Builds strictly on 0001..0015 (zero modifications to 0001..0015).
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. Register Phase 2.5 Fuel Permissions (Strictly mapped to the 3 existing roles)
-- ============================================================================
INSERT INTO public.permissions (code, module, name_ar, description_ar)
VALUES
  ('fuel.view',                    'fuel', 'عرض لوحة وأرصدة المحروقات',          'الاطلاع على خزانات الوقود وحالاتها ومؤشرات الاستهلاك والتنبيهات.'),
  ('fuel.tanks.manage',            'fuel', 'إدارة خزانات الوقود',                'إنشاء وتحديث بطاقات خزانات المحروقات وربطها بمستودعات الوقود وتحديد السعات.'),
  ('fuel.consumers.manage',        'fuel', 'إدارة المستهلكين (الآليات والمولدات)', 'إنشاء وتحديث بيانات الآليات والمولدات والوحدات المستهلكة ومعدلات الاستهلاك المتوقعة.'),
  ('fuel.tanker_receipts.view',    'fuel', 'عرض محاضر استلام صهاريج الوقود',     'الاطلاع على محاضر استلام وتفريغ الصهاريج في الخزانات.'),
  ('fuel.tanker_receipts.create',  'fuel', 'إنشاء وتعديل محاضر استلام الصهاريج',  'إنشاء مسودات محاضر استلام الصهاريج وتعديلها قبل الإرسال.'),
  ('fuel.tanker_receipts.submit',  'fuel', 'إرسال محاضر استلام الصهاريج للاعتماد','إرسال محاضر استلام الصهاريج للمراجعة والاعتماد.'),
  ('fuel.tanker_receipts.approve', 'fuel', 'اعتماد ورفض محاضر استلام الصهاريج',  'مراجعة محاضر استلام الصهاريج واعتمادها أو رفضها (مع تطبيق فصل المهام).'),
  ('fuel.tanker_receipts.post',    'fuel', 'ترحيل استلام الصهاريج للمخزون',      'ترحيل محاضر استلام الصهاريج المعتمدة وإنشاء سند استلام مخزني مرتبط.'),
  ('fuel.costs.view',              'fuel', 'عرض تكاليف وفواتير المحروقات',       'الاطلاع على أسعار اللتر وفواتير وتكاليف توريد المحروقات (حصري للإدارة والحسابات).'),
  ('fuel.costs.manage',            'fuel', 'إدارة وتحديث تكاليف المحروقات',      'تسجيل وتحديث تكلفة اللتر وفاتورة المورد لمحاضر استلام الصهاريج.'),
  ('fuel.dispensing.view',         'fuel', 'عرض أوامر صرف المحروقات',           'الاطلاع على أوامر صرف الوقود وقراءات العدادات والانحرافات.'),
  ('fuel.dispensing.create',       'fuel', 'إنشاء وتعديل أوامر صرف المحروقات',   'إنشاء مسودات أوامر صرف الوقود للآليات والمولدات والأقسام.'),
  ('fuel.dispensing.submit',       'fuel', 'إرسال أوامر صرف المحروقات للاعتماد', 'إرسال أوامر صرف الوقود للمراجعة والاعتماد.'),
  ('fuel.dispensing.approve',      'fuel', 'اعتماد ورفض أوامر صرف المحروقات',   'اعتماد أو رفض أوامر صرف المحروقات مع الالتزام بفصل المهام.'),
  ('fuel.dispensing.post',         'fuel', 'ترحيل صرف المحروقات وتحديث العدادات', 'ترحيل أمر الصرف الذري وإنشاء سند صرف مخزني وتحديث عداد المضخة والمستهلك.'),
  ('fuel.dip_logs.view',           'fuel', 'عرض سجل قياس الأعماق (Dip Logs)',   'الاطلاع على قراءات القياس الفعلي للخزانات والفروقات الدفترية.'),
  ('fuel.dip_logs.create',         'fuel', 'تسجيل قياس الأعماق الفعلي للخزانات', 'تسجيل قراءات العصا/المقياس الفعلي للخزانات ومقارنتها بالرصيد الدفتري.'),
  ('fuel.dip_logs.reconcile',      'fuel', 'توليد محضر جرد وتسوية من قياس العمق', 'إنشاء مسودة محضر جرد مخزني (stock_counts) لتسوية فروقات قياس الخزان.'),
  ('fuel.reports.view',            'fuel', 'عرض تقارير المحروقات والانحرافات',    'الاطلاع على تقارير حركة الخزانات، تحليل الآليات والمولدات، وتنبيهات الاستهلاك الشاذ.')
ON CONFLICT (code) DO UPDATE SET
  module = EXCLUDED.module,
  name_ar = EXCLUDED.name_ar,
  description_ar = EXCLUDED.description_ar;

-- Grant department.fuel.view to accountant (0003 only granted accounting & general_admin)
-- and map all Phase 2.5 permissions strictly across the 3 existing roles.
WITH role_map AS (SELECT id, code FROM public.roles),
     perm_map AS (SELECT id, code FROM public.permissions)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM role_map r
JOIN perm_map p ON (
  (r.code = 'admin' AND (p.code LIKE 'fuel.%' OR p.code = 'department.fuel.view'))
  OR (r.code = 'warehouse_manager' AND p.code IN (
    'department.fuel.view',
    'fuel.view',
    'fuel.tanks.manage',
    'fuel.consumers.manage',
    'fuel.tanker_receipts.view',
    'fuel.tanker_receipts.create',
    'fuel.tanker_receipts.submit',
    'fuel.dispensing.view',
    'fuel.dispensing.create',
    'fuel.dispensing.submit',
    'fuel.dip_logs.view',
    'fuel.dip_logs.create',
    'fuel.dip_logs.reconcile',
    'fuel.reports.view'
  ))
  OR (r.code = 'accountant' AND p.code IN (
    'department.fuel.view',
    'fuel.view',
    'fuel.tanker_receipts.view',
    'fuel.costs.view',
    'fuel.costs.manage',
    'fuel.dispensing.view',
    'fuel.dip_logs.view',
    'fuel.reports.view'
  ))
)
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- ============================================================================
-- 2. Sequences & Phase 2.5 Tables
-- ============================================================================
CREATE SEQUENCE IF NOT EXISTS public.fuel_tanker_receipt_number_seq START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.fuel_dispensing_number_seq START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.fuel_dip_log_number_seq START 1 INCREMENT 1;

-- 2.1 Fuel Tanks (1:1 linked to warehouses with warehouse_type = 'fuel')
CREATE TABLE IF NOT EXISTS public.fuel_tanks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID UNIQUE NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  tank_code TEXT UNIQUE NOT NULL,
  name_ar TEXT NOT NULL,
  fuel_item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  tank_kind TEXT NOT NULL DEFAULT 'ground_main'
    CHECK (tank_kind IN ('ground_main', 'overhead', 'mobile_tank', 'generator_day_tank')),
  capacity_liters NUMERIC(18, 4) NOT NULL CHECK (capacity_liters > 0),
  safety_reserve_liters NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (safety_reserve_liters >= 0),
  warning_level_liters NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (warning_level_liters >= 0),
  critical_alert_liters NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (critical_alert_liters >= 0),
  pump_meter_reading NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (pump_meter_reading >= 0),
  last_dip_liters NUMERIC(18, 4) CHECK (last_dip_liters IS NULL OR last_dip_liters >= 0),
  last_dip_at TIMESTAMPTZ,
  location_notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (safety_reserve_liters <= capacity_liters),
  CHECK (warning_level_liters <= capacity_liters),
  CHECK (critical_alert_liters <= warning_level_liters)
);

-- 2.2 Fuel Consumers (Vehicles, Generators, Equipment, Departments)
CREATE TABLE IF NOT EXISTS public.fuel_consumers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consumer_code TEXT UNIQUE NOT NULL,
  name_ar TEXT NOT NULL,
  consumer_type TEXT NOT NULL
    CHECK (consumer_type IN ('vehicle', 'generator', 'heavy_equipment', 'camp_facility')),
  plate_or_serial_no TEXT,
  fuel_item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  department_code TEXT REFERENCES public.departments(code) ON DELETE SET NULL,
  cost_center_id UUID,
  meter_type TEXT NOT NULL DEFAULT 'odometer_km'
    CHECK (meter_type IN ('odometer_km', 'hour_meter', 'no_meter')),
  last_meter_reading NUMERIC(18, 4) CHECK (last_meter_reading IS NULL OR last_meter_reading >= 0),
  last_dispensed_at TIMESTAMPTZ,
  tank_capacity_liters NUMERIC(18, 4) CHECK (tank_capacity_liters IS NULL OR tank_capacity_liters > 0),
  max_single_fill_liters NUMERIC(18, 4) CHECK (max_single_fill_liters IS NULL OR max_single_fill_liters > 0),
  expected_consumption_rate NUMERIC(18, 4) CHECK (expected_consumption_rate IS NULL OR expected_consumption_rate > 0),
  tolerance_percent NUMERIC(5, 2) NOT NULL DEFAULT 25.00 CHECK (tolerance_percent >= 0 AND tolerance_percent <= 200),
  assigned_operator_name TEXT,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    max_single_fill_liters IS NULL
    OR tank_capacity_liters IS NULL
    OR max_single_fill_liters <= tank_capacity_liters
  )
);

-- Conditionally attach FK to public.cost_centers if 0006 has been applied
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'cost_centers'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_fuel_consumers_cost_center'
      AND conrelid = 'public.fuel_consumers'::regclass
  ) THEN
    ALTER TABLE public.fuel_consumers
      ADD CONSTRAINT fk_fuel_consumers_cost_center
      FOREIGN KEY (cost_center_id) REFERENCES public.cost_centers(id) ON DELETE SET NULL;
  END IF;
END $$;

-- 2.3 Fuel Tanker Receipts (No cost columns here — costs isolated in 2.4)
CREATE TABLE IF NOT EXISTS public.fuel_tanker_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number TEXT UNIQUE NOT NULL,
  receipt_date DATE NOT NULL,
  fuel_tank_id UUID NOT NULL REFERENCES public.fuel_tanks(id) ON DELETE RESTRICT,
  fuel_item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  supplier_name TEXT NOT NULL,
  tanker_plate_no TEXT,
  driver_name TEXT,
  seal_number TEXT,
  delivery_note_no TEXT,
  quantity_liters NUMERIC(18, 4) NOT NULL CHECK (quantity_liters > 0),
  dip_before_liters NUMERIC(18, 4) CHECK (dip_before_liters IS NULL OR dip_before_liters >= 0),
  dip_after_liters NUMERIC(18, 4) CHECK (dip_after_liters IS NULL OR dip_after_liters >= 0),
  density_reading NUMERIC(10, 4) CHECK (density_reading IS NULL OR density_reading > 0),
  temperature_c NUMERIC(6, 2),
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'posted', 'rejected')),
  linked_stock_receipt_id UUID UNIQUE REFERENCES public.stock_receipts(id) ON DELETE RESTRICT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_name TEXT NOT NULL,
  submitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ,
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  rejected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT,
  posted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  posted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2.4 Fuel Tanker Receipt Costs (1:1 DB-isolated financial table — hidden from warehouse_manager)
CREATE TABLE IF NOT EXISTS public.fuel_tanker_receipt_costs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tanker_receipt_id UUID UNIQUE NOT NULL REFERENCES public.fuel_tanker_receipts(id) ON DELETE CASCADE,
  unit_cost NUMERIC(18, 4) CHECK (unit_cost IS NULL OR unit_cost >= 0),
  total_cost NUMERIC(18, 4) CHECK (total_cost IS NULL OR total_cost >= 0),
  supplier_invoice_no TEXT,
  cost_notes TEXT,
  entered_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((unit_cost IS NULL AND total_cost IS NULL) OR (unit_cost IS NOT NULL AND total_cost IS NOT NULL))
);

-- 2.5 Fuel Dispensing Orders (Single atomic stock_issues creation upon post)
CREATE TABLE IF NOT EXISTS public.fuel_dispensing_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT UNIQUE NOT NULL,
  dispense_date DATE NOT NULL,
  fuel_tank_id UUID NOT NULL REFERENCES public.fuel_tanks(id) ON DELETE RESTRICT,
  fuel_item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  dispense_mode TEXT NOT NULL DEFAULT 'normal_fill'
    CHECK (dispense_mode IN ('normal_fill', 'emergency_fill', 'bulk_department')),
  pump_meter_before NUMERIC(18, 4) NOT NULL CHECK (pump_meter_before >= 0),
  pump_meter_after NUMERIC(18, 4) NOT NULL CHECK (pump_meter_after >= 0),
  is_pump_meter_reset BOOLEAN NOT NULL DEFAULT false,
  pump_reset_reason TEXT,
  total_liters NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (total_liters >= 0),
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'posted', 'rejected')),
  linked_stock_issue_id UUID UNIQUE REFERENCES public.stock_issues(id) ON DELETE RESTRICT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_name TEXT NOT NULL,
  submitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ,
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  rejected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT,
  posted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  posted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2.6 Fuel Dispensing Lines
CREATE TABLE IF NOT EXISTS public.fuel_dispensing_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.fuel_dispensing_orders(id) ON DELETE CASCADE,
  line_no INT NOT NULL CHECK (line_no >= 1),
  consumer_id UUID REFERENCES public.fuel_consumers(id) ON DELETE RESTRICT,
  recipient_name TEXT NOT NULL,
  requested_liters NUMERIC(18, 4) NOT NULL CHECK (requested_liters > 0),
  dispensed_liters NUMERIC(18, 4) NOT NULL CHECK (dispensed_liters > 0),
  previous_meter_reading NUMERIC(18, 4) CHECK (previous_meter_reading IS NULL OR previous_meter_reading >= 0),
  current_meter_reading NUMERIC(18, 4) CHECK (current_meter_reading IS NULL OR current_meter_reading >= 0),
  meter_delta NUMERIC(18, 4) CHECK (meter_delta IS NULL OR meter_delta >= 0),
  is_meter_reset BOOLEAN NOT NULL DEFAULT false,
  meter_reset_reason TEXT,
  actual_consumption_rate NUMERIC(18, 4),
  expected_consumption_rate NUMERIC(18, 4),
  is_anomalous BOOLEAN NOT NULL DEFAULT false,
  anomaly_reason TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (order_id, line_no)
);

-- 2.7 Immutable Pump Meter History Ledger
CREATE TABLE IF NOT EXISTS public.fuel_pump_meter_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fuel_tank_id UUID NOT NULL REFERENCES public.fuel_tanks(id) ON DELETE RESTRICT,
  dispensing_order_id UUID REFERENCES public.fuel_dispensing_orders(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (event_type IN ('initial', 'dispense_post', 'meter_reset')),
  reading_before NUMERIC(18, 4) NOT NULL CHECK (reading_before >= 0),
  reading_after NUMERIC(18, 4) NOT NULL CHECK (reading_after >= 0),
  delta_liters NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (delta_liters >= 0),
  reason TEXT,
  recorded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  recorded_by_name TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2.8 Fuel Tank Physical Dip Logs (Separated from stock_counts & stock_movements)
CREATE TABLE IF NOT EXISTS public.fuel_tank_dip_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dip_number TEXT UNIQUE NOT NULL,
  dip_date DATE NOT NULL,
  fuel_tank_id UUID NOT NULL REFERENCES public.fuel_tanks(id) ON DELETE RESTRICT,
  dip_height_cm NUMERIC(10, 2) CHECK (dip_height_cm IS NULL OR dip_height_cm >= 0),
  measured_liters NUMERIC(18, 4) NOT NULL CHECK (measured_liters >= 0),
  book_balance_liters NUMERIC(18, 4) NOT NULL CHECK (book_balance_liters >= 0),
  variance_liters NUMERIC(18, 4) NOT NULL,
  variance_reason TEXT,
  recorded_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  recorded_by_name TEXT NOT NULL,
  linked_stock_count_id UUID UNIQUE REFERENCES public.stock_counts(id) ON DELETE RESTRICT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Search & Performance Indexes
CREATE INDEX IF NOT EXISTS idx_fuel_tanks_item ON public.fuel_tanks(fuel_item_id, is_active);
CREATE INDEX IF NOT EXISTS idx_fuel_consumers_item ON public.fuel_consumers(fuel_item_id, is_active);
CREATE INDEX IF NOT EXISTS idx_fuel_consumers_type ON public.fuel_consumers(consumer_type, is_active);
CREATE INDEX IF NOT EXISTS idx_fuel_tanker_receipts_status_date ON public.fuel_tanker_receipts(status, receipt_date DESC);
CREATE INDEX IF NOT EXISTS idx_fuel_tanker_receipts_tank ON public.fuel_tanker_receipts(fuel_tank_id, receipt_date DESC);
CREATE INDEX IF NOT EXISTS idx_fuel_dispensing_status_date ON public.fuel_dispensing_orders(status, dispense_date DESC);
CREATE INDEX IF NOT EXISTS idx_fuel_dispensing_tank ON public.fuel_dispensing_orders(fuel_tank_id, dispense_date DESC);
CREATE INDEX IF NOT EXISTS idx_fuel_dispensing_lines_order ON public.fuel_dispensing_lines(order_id, line_no);
CREATE INDEX IF NOT EXISTS idx_fuel_dispensing_lines_consumer ON public.fuel_dispensing_lines(consumer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fuel_pump_history_tank ON public.fuel_pump_meter_history(fuel_tank_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_fuel_dip_logs_tank_date ON public.fuel_tank_dip_logs(fuel_tank_id, dip_date DESC);

-- ============================================================================
-- 3. Validation, Stock Capacity Guard & Immutability Triggers
-- ============================================================================

-- 3.1 Validate Fuel Tanks & Protect Pump Meter Reading
CREATE OR REPLACE FUNCTION public.validate_fuel_tank()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wh RECORD;
  v_item RECORD;
  v_unit_code TEXT;
  v_curr_stock NUMERIC(18, 4);
  v_has_history BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.fuel_tanker_receipts WHERE fuel_tank_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.fuel_dispensing_orders WHERE fuel_tank_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.fuel_tank_dip_logs WHERE fuel_tank_id = OLD.id) THEN
      RAISE EXCEPTION 'لا يمكن حذف خزان وقود مرتبط بمستندات أو قراءات؛ قم بإيقافه بدلاً من ذلك.';
    END IF;
    RETURN OLD;
  END IF;

  NEW.tank_code := UPPER(TRIM(NEW.tank_code));
  NEW.name_ar := TRIM(NEW.name_ar);
  IF NEW.tank_code = '' OR NEW.name_ar = '' THEN
    RAISE EXCEPTION 'رمز الخزان واسمه العربي حقول إلزامية.';
  END IF;

  SELECT id, warehouse_type, is_active INTO v_wh
  FROM public.warehouses
  WHERE id = NEW.warehouse_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'المستودع المرتبط بالخزان غير موجود.';
  END IF;
  IF v_wh.warehouse_type <> 'fuel' THEN
    RAISE EXCEPTION 'يجب ربط خزان الوقود بمستودع من نوع محروقات (fuel) فقط.';
  END IF;
  IF TG_OP = 'INSERT' AND NOT v_wh.is_active THEN
    RAISE EXCEPTION 'لا يمكن ربط خزان جديد بمستودع موقوف.';
  END IF;

  SELECT i.id, i.base_unit_id, i.is_active INTO v_item
  FROM public.items i
  WHERE i.id = NEW.fuel_item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'صنف الوقود المحدد غير موجود.';
  END IF;
  IF TG_OP = 'INSERT' AND NOT v_item.is_active THEN
    RAISE EXCEPTION 'صنف الوقود المحدد موقوف.';
  END IF;

  SELECT code INTO v_unit_code FROM public.measure_units WHERE id = v_item.base_unit_id;
  IF v_unit_code IS DISTINCT FROM 'LITER' THEN
    RAISE EXCEPTION 'يجب أن تكون الوحدة الأساسية لصنف الوقود هي اللتر (LITER).';
  END IF;

  IF NEW.capacity_liters <= 0 THEN
    RAISE EXCEPTION 'السعة الاستيعابية للخزان يجب أن تكون أكبر من الصفر.';
  END IF;
  IF NEW.safety_reserve_liters < 0 OR NEW.safety_reserve_liters > NEW.capacity_liters THEN
    RAISE EXCEPTION 'احتياطي الأمان يجب أن يكون بين الصفر والسعة الاستيعابية للخزان.';
  END IF;
  IF NEW.warning_level_liters < 0 OR NEW.warning_level_liters > NEW.capacity_liters THEN
    RAISE EXCEPTION 'حد التنبيه التشغيلي يجب أن يكون بين الصفر والسعة الاستيعابية للخزان.';
  END IF;
  IF NEW.critical_alert_liters < 0 OR NEW.critical_alert_liters > NEW.warning_level_liters THEN
    RAISE EXCEPTION 'الحد الحرج يجب أن يكون بين الصفر وحد التنبيه التشغيلي.';
  END IF;

  SELECT COALESCE(ws.quantity_on_hand, 0) INTO v_curr_stock
  FROM public.warehouse_stock ws
  WHERE ws.warehouse_id = NEW.warehouse_id AND ws.item_id = NEW.fuel_item_id;
  v_curr_stock := COALESCE(v_curr_stock, 0);

  IF NEW.capacity_liters < v_curr_stock THEN
    RAISE EXCEPTION 'لا يمكن تخفيض السعة الاستيعابية للخزان (%) إلى أقل من الرصيد الفعلي الحالي (% لتر).',
      NEW.capacity_liters, v_curr_stock;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.warehouse_id IS DISTINCT FROM OLD.warehouse_id THEN
      RAISE EXCEPTION 'لا يمكن تغيير المستودع المرتبط بالخزان بعد إنشائه.';
    END IF;

    IF NEW.fuel_item_id IS DISTINCT FROM OLD.fuel_item_id THEN
      SELECT (
        EXISTS (SELECT 1 FROM public.warehouse_stock WHERE warehouse_id = OLD.warehouse_id AND quantity_on_hand > 0)
        OR EXISTS (SELECT 1 FROM public.stock_movements WHERE warehouse_id = OLD.warehouse_id)
        OR EXISTS (SELECT 1 FROM public.fuel_tanker_receipts WHERE fuel_tank_id = OLD.id)
        OR EXISTS (SELECT 1 FROM public.fuel_dispensing_orders WHERE fuel_tank_id = OLD.id)
        OR EXISTS (SELECT 1 FROM public.fuel_tank_dip_logs WHERE fuel_tank_id = OLD.id)
      ) INTO v_has_history;
      IF v_has_history THEN
        RAISE EXCEPTION 'لا يمكن تغيير نوع الوقود لخزان لديه رصيد أو حركات أو مستندات مسجلة.';
      END IF;
    END IF;

    IF NEW.pump_meter_reading IS DISTINCT FROM OLD.pump_meter_reading
       AND current_setting('nizam.fuel_meter_tx', true) IS DISTINCT FROM 'authorized' THEN
      RAISE EXCEPTION 'يُحظر تعديل قراءة عداد المضخة يدوياً؛ يتحدث العداد تلقائياً عند ترحيل أوامر صرف المحروقات المعتمدة فقط.';
    END IF;

    IF (NEW.last_dip_liters IS DISTINCT FROM OLD.last_dip_liters OR NEW.last_dip_at IS DISTINCT FROM OLD.last_dip_at)
       AND current_setting('nizam.fuel_dip_tx', true) IS DISTINCT FROM 'authorized' THEN
      RAISE EXCEPTION 'تتحدث بيانات آخر قياس فعلي للخزان عبر تسجيل سجل قياس الأعماق (Dip Log) فقط.';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_fuel_tank ON public.fuel_tanks;
CREATE TRIGGER trg_validate_fuel_tank
  BEFORE INSERT OR UPDATE OR DELETE ON public.fuel_tanks
  FOR EACH ROW EXECUTE FUNCTION public.validate_fuel_tank();

CREATE OR REPLACE FUNCTION public.log_initial_fuel_pump_meter()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_name TEXT;
BEGIN
  SELECT COALESCE(p.full_name, 'النظام') INTO v_actor_name
  FROM public.profiles p
  WHERE p.id = NEW.created_by;
  v_actor_name := COALESCE(v_actor_name, 'النظام');

  PERFORM set_config('nizam.fuel_meter_tx', 'authorized', true);
  INSERT INTO public.fuel_pump_meter_history (
    fuel_tank_id, dispensing_order_id, event_type,
    reading_before, reading_after, delta_liters, reason,
    recorded_by, recorded_by_name
  )
  VALUES (
    NEW.id, NULL, 'initial',
    NEW.pump_meter_reading, NEW.pump_meter_reading, 0, 'القراءة الافتتاحية لعداد مضخة الخزان عند التأسيس',
    NEW.created_by, v_actor_name
  );
  PERFORM set_config('nizam.fuel_meter_tx', '', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_log_initial_fuel_pump_meter ON public.fuel_tanks;
CREATE TRIGGER trg_log_initial_fuel_pump_meter
  AFTER INSERT ON public.fuel_tanks
  FOR EACH ROW EXECUTE FUNCTION public.log_initial_fuel_pump_meter();

-- 3.2 DB-Level Fuel Tank Stock Guard on public.warehouse_stock
-- Enforces item match & max capacity across ALL stock entry points
-- (0008 receipts, 0010 transfers/counts, 0016 tanker receipts & dispensing).
-- Canonical lock order: caller mutates/locks warehouse_stock BEFORE this trigger locks fuel_tanks.
CREATE OR REPLACE FUNCTION public.enforce_fuel_tank_stock_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wh_type TEXT;
  v_wh_name TEXT;
  v_tank RECORD;
BEGIN
  SELECT warehouse_type, name_ar INTO v_wh_type, v_wh_name
  FROM public.warehouses
  WHERE id = NEW.warehouse_id;

  IF NOT FOUND OR v_wh_type <> 'fuel' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_tank
  FROM public.fuel_tanks
  WHERE warehouse_id = NEW.warehouse_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'لا يمكن تسجيل أي حركة مخزنية على مستودع المحروقات (%) قبل ربطه ببطاقة خزان وقود مهيأة.',
      COALESCE(v_wh_name, NEW.warehouse_id::text);
  END IF;

  IF NOT v_tank.is_active AND (TG_OP = 'INSERT' OR NEW.quantity_on_hand > OLD.quantity_on_hand) THEN
    RAISE EXCEPTION 'خزان الوقود (%) موقوف حالياً ولا يسمح بإدخال كميات جديدة إليه.', v_tank.name_ar;
  END IF;

  IF NEW.item_id <> v_tank.fuel_item_id THEN
    RAISE EXCEPTION 'الصنف المختار لا يطابق نوع الوقود المعتمد للخزان (%).', v_tank.name_ar;
  END IF;

  IF NEW.quantity_on_hand > v_tank.capacity_liters THEN
    RAISE EXCEPTION 'الرصيد الناتج (% لتر) يتجاوز السعة الاستيعابية القصوى للخزان (%) البالغة (% لتر).',
      NEW.quantity_on_hand, v_tank.name_ar, v_tank.capacity_liters;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_fuel_tank_stock_guard ON public.warehouse_stock;
CREATE TRIGGER trg_enforce_fuel_tank_stock_guard
  BEFORE INSERT OR UPDATE ON public.warehouse_stock
  FOR EACH ROW EXECUTE FUNCTION public.enforce_fuel_tank_stock_guard();

-- 3.3 Protect fuel_consumers
CREATE OR REPLACE FUNCTION public.validate_fuel_consumer()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item RECORD;
  v_unit_code TEXT;
  v_has_history BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.fuel_dispensing_lines WHERE consumer_id = OLD.id) THEN
      RAISE EXCEPTION 'لا يمكن حذف مستهلك مرتبط بأوامر صرف محروقات؛ يمكنك إيقافه فقط.';
    END IF;
    RETURN OLD;
  END IF;

  NEW.consumer_code := UPPER(TRIM(NEW.consumer_code));
  NEW.name_ar := TRIM(NEW.name_ar);
  IF NEW.consumer_code = '' OR NEW.name_ar = '' THEN
    RAISE EXCEPTION 'رمز المستهلك واسمه العربي حقول إلزامية.';
  END IF;

  SELECT i.id, i.base_unit_id, i.is_active INTO v_item FROM public.items i WHERE i.id = NEW.fuel_item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'صنف الوقود المحدد للمستهلك غير موجود.';
  END IF;
  IF TG_OP = 'INSERT' AND NOT v_item.is_active THEN
    RAISE EXCEPTION 'صنف الوقود المحدد للمستهلك موقوف.';
  END IF;

  SELECT code INTO v_unit_code FROM public.measure_units WHERE id = v_item.base_unit_id;
  IF v_unit_code IS DISTINCT FROM 'LITER' THEN
    RAISE EXCEPTION 'يجب أن يكون نوع الوقود المحدد للمستهلك بوحدة اللتر (LITER).';
  END IF;

  IF NEW.department_code IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.departments WHERE code = NEW.department_code) THEN
      RAISE EXCEPTION 'القسم المحدد غير موجود.';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.fuel_item_id IS DISTINCT FROM OLD.fuel_item_id THEN
      SELECT EXISTS (SELECT 1 FROM public.fuel_dispensing_lines WHERE consumer_id = OLD.id) INTO v_has_history;
      IF v_has_history THEN
        RAISE EXCEPTION 'لا يمكن تغيير نوع الوقود لمستهلك لديه عمليات صرف سابقة.';
      END IF;
    END IF;
    IF (NEW.last_meter_reading IS DISTINCT FROM OLD.last_meter_reading OR NEW.last_dispensed_at IS DISTINCT FROM OLD.last_dispensed_at)
       AND current_setting('nizam.fuel_consumer_tx', true) IS DISTINCT FROM 'authorized' THEN
      RAISE EXCEPTION 'تتحدث قراءة عداد المستهلك وتاريخ آخر تعبئة تلقائياً عند ترحيل أوامر الصرف فقط.';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_fuel_consumer ON public.fuel_consumers;
CREATE TRIGGER trg_validate_fuel_consumer
  BEFORE INSERT OR UPDATE OR DELETE ON public.fuel_consumers
  FOR EACH ROW EXECUTE FUNCTION public.validate_fuel_consumer();

-- 3.4 Immutable Pump Meter History Protection
CREATE OR REPLACE FUNCTION public.protect_fuel_pump_meter_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    RAISE EXCEPTION 'سجل قراءات عداد المضخة تاريخي غير قابل للتعديل أو الحذف.';
  END IF;
  IF current_setting('nizam.fuel_meter_tx', true) IS DISTINCT FROM 'authorized' THEN
    RAISE EXCEPTION 'يُسجّل تاريخ عداد المضخة تلقائياً فقط عند إنشاء الخزان أو ترحيل أوامر الصرف.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_fuel_pump_meter_history ON public.fuel_pump_meter_history;
CREATE TRIGGER trg_protect_fuel_pump_meter_history
  BEFORE INSERT OR UPDATE OR DELETE ON public.fuel_pump_meter_history
  FOR EACH ROW EXECUTE FUNCTION public.protect_fuel_pump_meter_history();

-- 3.5 Tanker Receipts & Dispensing Orders Workflow Protection
CREATE OR REPLACE FUNCTION public.protect_fuel_tanker_receipts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wf TEXT;
BEGIN
  v_wf := current_setting('nizam.fuel_workflow', true);

  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('pending_approval', 'approved', 'posted') THEN
      RAISE EXCEPTION 'لا يمكن حذف محضر استلام صهريج مرسل للاعتماد أو معتمد أو مرحّل.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(TRIM(NEW.receipt_number), '') = '' THEN
      NEW.receipt_number := 'FTK-' || to_char(NEW.receipt_date, 'YYYY') || '-' || lpad(nextval('public.fuel_tanker_receipt_number_seq')::text, 5, '0');
    END IF;
    IF v_wf IS DISTINCT FROM 'create_authorized' THEN
      NEW.status := 'draft';
      NEW.linked_stock_receipt_id := NULL;
      NEW.submitted_by := NULL; NEW.submitted_at := NULL;
      NEW.approved_by := NULL;  NEW.approved_by_name := NULL; NEW.approved_at := NULL;
      NEW.rejected_by := NULL;  NEW.rejected_at := NULL;      NEW.rejection_reason := NULL;
      NEW.posted_by := NULL;    NEW.posted_at := NULL;
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF OLD.status = 'posted' THEN
    RAISE EXCEPTION 'محاضر استلام الصهاريج المرحلة محمية بالكامل ولا يمكن تعديلها أو حذفها.';
  END IF;

  IF OLD.status IN ('pending_approval', 'approved') AND v_wf IS DISTINCT FROM 'workflow_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تعديل محضر استلام صهريج قيد الاعتماد أو معتمد خارج إجراءات النظام.';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     AND v_wf IS DISTINCT FROM 'workflow_authorized'
     AND v_wf IS DISTINCT FROM 'update_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تغيير حالة محضر استلام الصهريج مباشرة.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_fuel_tanker_receipts ON public.fuel_tanker_receipts;
CREATE TRIGGER trg_protect_fuel_tanker_receipts
  BEFORE INSERT OR UPDATE OR DELETE ON public.fuel_tanker_receipts
  FOR EACH ROW EXECUTE FUNCTION public.protect_fuel_tanker_receipts();

CREATE OR REPLACE FUNCTION public.protect_fuel_tanker_receipt_costs()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_receipt_id UUID;
  v_status TEXT;
BEGIN
  v_receipt_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.tanker_receipt_id ELSE NEW.tanker_receipt_id END;
  SELECT status INTO v_status FROM public.fuel_tanker_receipts WHERE id = v_receipt_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'محضر استلام الصهريج المرتبط بالتكلفة غير موجود.';
  END IF;
  IF TG_OP = 'DELETE' AND v_status = 'posted' THEN
    RAISE EXCEPTION 'لا يمكن حذف تكلفة محضر استلام صهريج مرحّل.';
  END IF;
  IF TG_OP <> 'DELETE' THEN
    IF NEW.unit_cost IS NULL THEN
      NEW.total_cost := NULL;
    ELSE
      IF NEW.unit_cost < 0 THEN
        RAISE EXCEPTION 'سعر اللتر لا يمكن أن يكون سالباً.';
      END IF;
      SELECT ROUND(quantity_liters * NEW.unit_cost, 4) INTO NEW.total_cost
      FROM public.fuel_tanker_receipts
      WHERE id = NEW.tanker_receipt_id;
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_fuel_tanker_receipt_costs ON public.fuel_tanker_receipt_costs;
CREATE TRIGGER trg_protect_fuel_tanker_receipt_costs
  BEFORE INSERT OR UPDATE OR DELETE ON public.fuel_tanker_receipt_costs
  FOR EACH ROW EXECUTE FUNCTION public.protect_fuel_tanker_receipt_costs();

CREATE OR REPLACE FUNCTION public.protect_fuel_dispensing_orders()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wf TEXT;
  v_sync TEXT;
BEGIN
  v_wf := current_setting('nizam.fuel_workflow', true);
  v_sync := current_setting('nizam.fuel_totals_sync', true);

  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('pending_approval', 'approved', 'posted') THEN
      RAISE EXCEPTION 'لا يمكن حذف أمر صرف محروقات مرسل للاعتماد أو معتمد أو مرحّل.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(TRIM(NEW.order_number), '') = '' THEN
      NEW.order_number := 'FDS-' || to_char(NEW.dispense_date, 'YYYY') || '-' || lpad(nextval('public.fuel_dispensing_number_seq')::text, 5, '0');
    END IF;
    IF v_wf IS DISTINCT FROM 'create_authorized' THEN
      NEW.status := 'draft';
      NEW.linked_stock_issue_id := NULL;
      NEW.submitted_by := NULL; NEW.submitted_at := NULL;
      NEW.approved_by := NULL;  NEW.approved_by_name := NULL; NEW.approved_at := NULL;
      NEW.rejected_by := NULL;  NEW.rejected_at := NULL;      NEW.rejection_reason := NULL;
      NEW.posted_by := NULL;    NEW.posted_at := NULL;
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF OLD.status = 'posted' THEN
    RAISE EXCEPTION 'أوامر صرف المحروقات المرحلة محمية بالكامل ولا يمكن تعديلها أو حذفها.';
  END IF;

  IF v_sync = '1' THEN
    IF OLD.status NOT IN ('draft', 'rejected') THEN
      RAISE EXCEPTION 'لا يمكن تعديل مجاميع أمر صرف محروقات غير مسودة.';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF OLD.status IN ('pending_approval', 'approved') AND v_wf IS DISTINCT FROM 'workflow_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تعديل أمر صرف محروقات قيد الاعتماد أو معتمد خارج إجراءات النظام.';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     AND v_wf IS DISTINCT FROM 'workflow_authorized'
     AND v_wf IS DISTINCT FROM 'update_authorized' THEN
    RAISE EXCEPTION 'لا يمكن تغيير حالة أمر صرف المحروقات مباشرة.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_fuel_dispensing_orders ON public.fuel_dispensing_orders;
CREATE TRIGGER trg_protect_fuel_dispensing_orders
  BEFORE INSERT OR UPDATE OR DELETE ON public.fuel_dispensing_orders
  FOR EACH ROW EXECUTE FUNCTION public.protect_fuel_dispensing_orders();

CREATE OR REPLACE FUNCTION public.protect_fuel_dispensing_lines()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order_id UUID;
  v_status TEXT;
BEGIN
  v_order_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.order_id ELSE NEW.order_id END;
  SELECT status INTO v_status FROM public.fuel_dispensing_orders WHERE id = v_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'أمر صرف المحروقات المرتبط غير موجود.';
  END IF;
  IF v_status IN ('pending_approval', 'approved', 'posted') THEN
    RAISE EXCEPTION 'لا يمكن تعديل أو حذف أسطر أمر صرف محروقات مرسل للاعتماد أو معتمد أو مرحّل.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  IF NEW.requested_liters <= 0 OR NEW.dispensed_liters <= 0 THEN
    RAISE EXCEPTION 'يجب أن تكون الكميات المطلوبة والمصروفة أكبر من الصفر.';
  END IF;
  IF COALESCE(TRIM(NEW.recipient_name), '') = '' THEN
    RAISE EXCEPTION 'اسم المستلم في سطر الصرف مطلوب.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_fuel_dispensing_lines ON public.fuel_dispensing_lines;
CREATE TRIGGER trg_protect_fuel_dispensing_lines
  BEFORE INSERT OR UPDATE OR DELETE ON public.fuel_dispensing_lines
  FOR EACH ROW EXECUTE FUNCTION public.protect_fuel_dispensing_lines();

CREATE OR REPLACE FUNCTION public.sync_fuel_dispensing_totals()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order_id UUID;
  v_status TEXT;
  v_tot NUMERIC(18, 4);
BEGIN
  v_order_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.order_id ELSE NEW.order_id END;
  SELECT status INTO v_status FROM public.fuel_dispensing_orders WHERE id = v_order_id;
  IF NOT FOUND OR v_status NOT IN ('draft', 'rejected') THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(SUM(dispensed_liters), 0) INTO v_tot
  FROM public.fuel_dispensing_lines
  WHERE order_id = v_order_id;

  PERFORM set_config('nizam.fuel_totals_sync', '1', true);
  UPDATE public.fuel_dispensing_orders
  SET total_liters = v_tot
  WHERE id = v_order_id;
  PERFORM set_config('nizam.fuel_totals_sync', '', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_fuel_dispensing_totals ON public.fuel_dispensing_lines;
CREATE TRIGGER trg_sync_fuel_dispensing_totals
  AFTER INSERT OR UPDATE OR DELETE ON public.fuel_dispensing_lines
  FOR EACH ROW EXECUTE FUNCTION public.sync_fuel_dispensing_totals();

-- 3.6 Protect Dip Logs (Append-only measurements; only linked_stock_count_id can be attached once)
CREATE OR REPLACE FUNCTION public.protect_fuel_tank_dip_logs()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'سجلات قياس الأعماق للخزانات غير قابلة للحذف لحماية سجل المراجعة.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF current_setting('nizam.fuel_dip_tx', true) IS DISTINCT FROM 'authorized' THEN
      RAISE EXCEPTION 'تُنشأ سجلات قياس الأعماق عبر إجراء النظام المعتمد فقط.';
    END IF;
    IF COALESCE(TRIM(NEW.dip_number), '') = '' THEN
      NEW.dip_number := 'DIP-' || to_char(NEW.dip_date, 'YYYY') || '-' || lpad(nextval('public.fuel_dip_log_number_seq')::text, 5, '0');
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE only allowed when attaching linked_stock_count_id via authorized reconciliation RPC
  IF current_setting('nizam.fuel_dip_tx', true) IS DISTINCT FROM 'authorized' THEN
    RAISE EXCEPTION 'سجلات قياس الأعماق غير قابلة للتعديل المباشر.';
  END IF;
  IF NEW.dip_date IS DISTINCT FROM OLD.dip_date
     OR NEW.fuel_tank_id IS DISTINCT FROM OLD.fuel_tank_id
     OR NEW.measured_liters IS DISTINCT FROM OLD.measured_liters
     OR NEW.book_balance_liters IS DISTINCT FROM OLD.book_balance_liters
     OR NEW.variance_liters IS DISTINCT FROM OLD.variance_liters THEN
    RAISE EXCEPTION 'لا يمكن تعديل القيم التاريخية لقياس العمق بعد تسجيله.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_fuel_tank_dip_logs ON public.fuel_tank_dip_logs;
CREATE TRIGGER trg_protect_fuel_tank_dip_logs
  BEFORE INSERT OR UPDATE OR DELETE ON public.fuel_tank_dip_logs
  FOR EACH ROW EXECUTE FUNCTION public.protect_fuel_tank_dip_logs();

-- ============================================================================
-- 4. Transactional RPCs (SoD, Concurrency Locks, Zero Double-Deduction)
-- ============================================================================

-- 4.1 Workflow Readiness & Separation of Duties Diagnostic RPC (For UI Guidance)
CREATE OR REPLACE FUNCTION public.get_fuel_workflow_readiness()
RETURNS TABLE (
  can_create_tanker_receipt BOOLEAN,
  can_approve_tanker_receipt BOOLEAN,
  can_post_tanker_receipt BOOLEAN,
  can_create_dispensing BOOLEAN,
  can_approve_dispensing BOOLEAN,
  can_post_dispensing BOOLEAN,
  can_view_costs BOOLEAN,
  can_manage_costs BOOLEAN,
  other_approvers_exist BOOLEAN,
  other_approvers_count INT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID;
  v_other_cnt INT := 0;
BEGIN
  v_actor_id := auth.uid();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'يجب تسجيل الدخول لتنفيذ هذه العملية.';
  END IF;

  SELECT COUNT(*)::INT INTO v_other_cnt
  FROM public.profiles p
  WHERE p.id <> v_actor_id
    AND p.is_active = true
    AND p.role_code = 'admin';

  RETURN QUERY
  SELECT
    public.has_permission('fuel.tanker_receipts.create'),
    public.has_permission('fuel.tanker_receipts.approve'),
    public.has_permission('fuel.tanker_receipts.post'),
    public.has_permission('fuel.dispensing.create'),
    public.has_permission('fuel.dispensing.approve'),
    public.has_permission('fuel.dispensing.post'),
    public.has_permission('fuel.costs.view'),
    public.has_permission('fuel.costs.manage'),
    (v_other_cnt > 0),
    v_other_cnt;
END;
$$;

-- 4.2 Fuel Tank & Consumer Master Data RPCs
CREATE OR REPLACE FUNCTION public.save_fuel_tank(
  p_tank_id UUID DEFAULT NULL,
  p_warehouse_id UUID DEFAULT NULL,
  p_tank_code TEXT DEFAULT NULL,
  p_name_ar TEXT DEFAULT NULL,
  p_fuel_item_id UUID DEFAULT NULL,
  p_tank_kind TEXT DEFAULT 'ground_main',
  p_capacity_liters NUMERIC DEFAULT NULL,
  p_safety_reserve_liters NUMERIC DEFAULT 0,
  p_warning_level_liters NUMERIC DEFAULT 0,
  p_critical_alert_liters NUMERIC DEFAULT 0,
  p_initial_pump_meter NUMERIC DEFAULT 0,
  p_location_notes TEXT DEFAULT NULL,
  p_is_active BOOLEAN DEFAULT true
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_id UUID;
  v_code TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.tanks.manage') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إدارة خزانات الوقود.';
  END IF;

  IF p_tank_id IS NULL THEN
    IF p_warehouse_id IS NULL OR p_fuel_item_id IS NULL OR p_capacity_liters IS NULL THEN
      RAISE EXCEPTION 'المستودع وصنف الوقود والسعة الاستيعابية حقول إلزامية.';
    END IF;
    INSERT INTO public.fuel_tanks (
      warehouse_id, tank_code, name_ar, fuel_item_id, tank_kind,
      capacity_liters, safety_reserve_liters, warning_level_liters, critical_alert_liters,
      pump_meter_reading, location_notes, is_active, created_by
    )
    VALUES (
      p_warehouse_id, TRIM(COALESCE(p_tank_code, '')), TRIM(COALESCE(p_name_ar, '')),
      p_fuel_item_id, COALESCE(NULLIF(TRIM(p_tank_kind), ''), 'ground_main'),
      p_capacity_liters, COALESCE(p_safety_reserve_liters, 0),
      COALESCE(p_warning_level_liters, 0), COALESCE(p_critical_alert_liters, 0),
      COALESCE(p_initial_pump_meter, 0),
      NULLIF(TRIM(COALESCE(p_location_notes, '')), ''),
      COALESCE(p_is_active, true), v_actor.actor_id
    )
    RETURNING id, tank_code INTO v_id, v_code;
  ELSE
    UPDATE public.fuel_tanks
    SET tank_code = COALESCE(NULLIF(TRIM(p_tank_code), ''), tank_code),
        name_ar = COALESCE(NULLIF(TRIM(p_name_ar), ''), name_ar),
        fuel_item_id = COALESCE(p_fuel_item_id, fuel_item_id),
        tank_kind = COALESCE(NULLIF(TRIM(p_tank_kind), ''), tank_kind),
        capacity_liters = COALESCE(p_capacity_liters, capacity_liters),
        safety_reserve_liters = COALESCE(p_safety_reserve_liters, safety_reserve_liters),
        warning_level_liters = COALESCE(p_warning_level_liters, warning_level_liters),
        critical_alert_liters = COALESCE(p_critical_alert_liters, critical_alert_liters),
        location_notes = CASE WHEN p_location_notes IS NULL THEN location_notes ELSE NULLIF(TRIM(p_location_notes), '') END,
        is_active = COALESCE(p_is_active, is_active)
    WHERE id = p_tank_id
    RETURNING id, tank_code INTO v_id, v_code;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'خزان الوقود المحدد غير موجود.';
    END IF;
  END IF;

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    CASE WHEN p_tank_id IS NULL THEN 'fuel_tank.create' ELSE 'fuel_tank.update' END,
    'fuel_tanks', v_id, 'fuel',
    jsonb_build_object('tank_code', v_code, 'capacity_liters', p_capacity_liters)
  );

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_fuel_consumer(
  p_consumer_id UUID DEFAULT NULL,
  p_consumer_code TEXT DEFAULT NULL,
  p_name_ar TEXT DEFAULT NULL,
  p_consumer_type TEXT DEFAULT 'vehicle',
  p_plate_or_serial_no TEXT DEFAULT NULL,
  p_fuel_item_id UUID DEFAULT NULL,
  p_department_code TEXT DEFAULT NULL,
  p_cost_center_id UUID DEFAULT NULL,
  p_meter_type TEXT DEFAULT 'odometer_km',
  p_initial_meter_reading NUMERIC DEFAULT NULL,
  p_tank_capacity_liters NUMERIC DEFAULT NULL,
  p_max_single_fill_liters NUMERIC DEFAULT NULL,
  p_expected_consumption_rate NUMERIC DEFAULT NULL,
  p_tolerance_percent NUMERIC DEFAULT 25.00,
  p_assigned_operator_name TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_is_active BOOLEAN DEFAULT true
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_id UUID;
  v_code TEXT;
  v_dept TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.consumers.manage') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إدارة الآليات والمولدات المستهلكة للوقود.';
  END IF;

  v_dept := NULLIF(TRIM(COALESCE(p_department_code, '')), '');

  IF p_consumer_id IS NULL THEN
    IF p_fuel_item_id IS NULL THEN
      RAISE EXCEPTION 'صنف الوقود للمستهلك مطلوب.';
    END IF;
    INSERT INTO public.fuel_consumers (
      consumer_code, name_ar, consumer_type, plate_or_serial_no,
      fuel_item_id, department_code, cost_center_id, meter_type,
      last_meter_reading, tank_capacity_liters, max_single_fill_liters,
      expected_consumption_rate, tolerance_percent, assigned_operator_name,
      notes, is_active, created_by
    )
    VALUES (
      TRIM(COALESCE(p_consumer_code, '')), TRIM(COALESCE(p_name_ar, '')),
      COALESCE(NULLIF(TRIM(p_consumer_type), ''), 'vehicle'),
      NULLIF(TRIM(COALESCE(p_plate_or_serial_no, '')), ''),
      p_fuel_item_id, v_dept, p_cost_center_id,
      COALESCE(NULLIF(TRIM(p_meter_type), ''), 'odometer_km'),
      p_initial_meter_reading, p_tank_capacity_liters, p_max_single_fill_liters,
      p_expected_consumption_rate, COALESCE(p_tolerance_percent, 25.00),
      NULLIF(TRIM(COALESCE(p_assigned_operator_name, '')), ''),
      NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      COALESCE(p_is_active, true), v_actor.actor_id
    )
    RETURNING id, consumer_code INTO v_id, v_code;
  ELSE
    UPDATE public.fuel_consumers
    SET consumer_code = COALESCE(NULLIF(TRIM(p_consumer_code), ''), consumer_code),
        name_ar = COALESCE(NULLIF(TRIM(p_name_ar), ''), name_ar),
        consumer_type = COALESCE(NULLIF(TRIM(p_consumer_type), ''), consumer_type),
        plate_or_serial_no = CASE WHEN p_plate_or_serial_no IS NULL THEN plate_or_serial_no ELSE NULLIF(TRIM(p_plate_or_serial_no), '') END,
        fuel_item_id = COALESCE(p_fuel_item_id, fuel_item_id),
        department_code = v_dept,
        cost_center_id = p_cost_center_id,
        meter_type = COALESCE(NULLIF(TRIM(p_meter_type), ''), meter_type),
        tank_capacity_liters = p_tank_capacity_liters,
        max_single_fill_liters = p_max_single_fill_liters,
        expected_consumption_rate = p_expected_consumption_rate,
        tolerance_percent = COALESCE(p_tolerance_percent, tolerance_percent),
        assigned_operator_name = CASE WHEN p_assigned_operator_name IS NULL THEN assigned_operator_name ELSE NULLIF(TRIM(p_assigned_operator_name), '') END,
        notes = CASE WHEN p_notes IS NULL THEN notes ELSE NULLIF(TRIM(p_notes), '') END,
        is_active = COALESCE(p_is_active, is_active)
    WHERE id = p_consumer_id
    RETURNING id, consumer_code INTO v_id, v_code;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'المستهلك المحدد غير موجود.';
    END IF;
  END IF;

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    CASE WHEN p_consumer_id IS NULL THEN 'fuel_consumer.create' ELSE 'fuel_consumer.update' END,
    'fuel_consumers', v_id, 'fuel',
    jsonb_build_object('consumer_code', v_code, 'consumer_type', p_consumer_type)
  );

  RETURN v_id;
END;
$$;

-- 4.3 Transfer Between Fuel Tanks (Safe wrapper around Phase 2.2 stock_transfers)
CREATE OR REPLACE FUNCTION public.transfer_between_fuel_tanks(
  p_transfer_date DATE,
  p_from_tank_id UUID,
  p_to_tank_id UUID,
  p_quantity_liters NUMERIC,
  p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from_tank RECORD;
  v_to_tank RECORD;
  v_unit_id UUID;
  v_from_bal NUMERIC(18, 4);
  v_to_bal NUMERIC(18, 4);
  v_transfer_id UUID;
BEGIN
  PERFORM public.inv_require_active_actor();
  IF NOT public.has_permission('inventory.transfers.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إنشاء تحويلات بين خزانات الوقود.';
  END IF;
  IF p_from_tank_id IS NULL OR p_to_tank_id IS NULL OR p_from_tank_id = p_to_tank_id THEN
    RAISE EXCEPTION 'يجب اختيار خزانين مختلفين للتحويل.';
  END IF;
  IF p_quantity_liters IS NULL OR p_quantity_liters <= 0 THEN
    RAISE EXCEPTION 'كمية التحويل باللتر يجب أن تكون أكبر من الصفر.';
  END IF;

  SELECT * INTO v_from_tank FROM public.fuel_tanks WHERE id = p_from_tank_id;
  IF NOT FOUND OR NOT v_from_tank.is_active THEN
    RAISE EXCEPTION 'الخزان المصدر غير موجود أو موقوف.';
  END IF;

  SELECT * INTO v_to_tank FROM public.fuel_tanks WHERE id = p_to_tank_id;
  IF NOT FOUND OR NOT v_to_tank.is_active THEN
    RAISE EXCEPTION 'الخزان الوجهة غير موجود أو موقوف.';
  END IF;

  IF v_from_tank.fuel_item_id <> v_to_tank.fuel_item_id THEN
    RAISE EXCEPTION 'لا يمكن التحويل بين خزانين يحملان نوعي وقود مختلفين.';
  END IF;

  SELECT COALESCE(quantity_on_hand, 0) INTO v_from_bal
  FROM public.warehouse_stock
  WHERE warehouse_id = v_from_tank.warehouse_id AND item_id = v_from_tank.fuel_item_id;
  v_from_bal := COALESCE(v_from_bal, 0);

  IF v_from_bal < p_quantity_liters THEN
    RAISE EXCEPTION 'الرصيد المتاح في الخزان المصدر (% لتر) أقل من كمية التحويل المطلوبة (% لتر).',
      v_from_bal, p_quantity_liters;
  END IF;

  SELECT COALESCE(quantity_on_hand, 0) INTO v_to_bal
  FROM public.warehouse_stock
  WHERE warehouse_id = v_to_tank.warehouse_id AND item_id = v_to_tank.fuel_item_id;
  v_to_bal := COALESCE(v_to_bal, 0);

  IF (v_to_bal + p_quantity_liters) > v_to_tank.capacity_liters THEN
    RAISE EXCEPTION 'كمية التحويل ستتجاوز السعة الاستيعابية القصوى للخزان الوجهة (% لتر).',
      v_to_tank.capacity_liters;
  END IF;

  SELECT base_unit_id INTO v_unit_id FROM public.items WHERE id = v_from_tank.fuel_item_id;

  v_transfer_id := public.create_draft_stock_transfer(
    p_transfer_date,
    v_from_tank.warehouse_id,
    v_to_tank.warehouse_id,
    COALESCE(NULLIF(TRIM(COALESCE(p_notes, '')), ''), 'تحويل وقود من ' || v_from_tank.name_ar || ' إلى ' || v_to_tank.name_ar),
    jsonb_build_array(
      jsonb_build_object(
        'item_id', v_from_tank.fuel_item_id,
        'unit_id', v_unit_id,
        'quantity', p_quantity_liters,
        'notes', 'تحويل مباشر بين خزانات المحروقات'
      )
    )
  );

  RETURN v_transfer_id;
END;
$$;

-- 4.4 Fuel Tanker Receipts Lifecycle RPCs
CREATE OR REPLACE FUNCTION public.create_draft_fuel_tanker_receipt(
  p_receipt_date DATE,
  p_fuel_tank_id UUID,
  p_supplier_name TEXT,
  p_tanker_plate_no TEXT DEFAULT NULL,
  p_driver_name TEXT DEFAULT NULL,
  p_seal_number TEXT DEFAULT NULL,
  p_delivery_note_no TEXT DEFAULT NULL,
  p_quantity_liters NUMERIC DEFAULT NULL,
  p_dip_before_liters NUMERIC DEFAULT NULL,
  p_dip_after_liters NUMERIC DEFAULT NULL,
  p_density_reading NUMERIC DEFAULT NULL,
  p_temperature_c NUMERIC DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_unit_cost NUMERIC DEFAULT NULL,
  p_supplier_invoice_no TEXT DEFAULT NULL,
  p_cost_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_tank RECORD;
  v_curr_bal NUMERIC(18, 4);
  v_receipt_id UUID;
  v_receipt_no TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.tanker_receipts.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إنشاء محاضر استلام صهاريج الوقود.';
  END IF;
  IF p_receipt_date IS NULL THEN
    RAISE EXCEPTION 'تاريخ محضر استلام الصهريج مطلوب.';
  END IF;
  IF COALESCE(TRIM(p_supplier_name), '') = '' THEN
    RAISE EXCEPTION 'اسم المورد أو جهة التوريد مطلوب.';
  END IF;
  IF p_quantity_liters IS NULL OR p_quantity_liters <= 0 THEN
    RAISE EXCEPTION 'الكمية المستلمة باللتر يجب أن تكون أكبر من الصفر.';
  END IF;

  SELECT * INTO v_tank FROM public.fuel_tanks WHERE id = p_fuel_tank_id;
  IF NOT FOUND OR NOT v_tank.is_active THEN
    RAISE EXCEPTION 'خزان الوقود المحدد غير موجود أو موقوف.';
  END IF;

  SELECT COALESCE(quantity_on_hand, 0) INTO v_curr_bal
  FROM public.warehouse_stock
  WHERE warehouse_id = v_tank.warehouse_id AND item_id = v_tank.fuel_item_id;
  v_curr_bal := COALESCE(v_curr_bal, 0);

  IF (v_curr_bal + p_quantity_liters) > v_tank.capacity_liters THEN
    RAISE EXCEPTION 'الكمية المطلوب استلامها (% لتر) مع الرصيد الحالي (% لتر) تتجاوز سعة الخزان القصوى (% لتر).',
      p_quantity_liters, v_curr_bal, v_tank.capacity_liters;
  END IF;

  IF p_unit_cost IS NOT NULL AND NOT public.has_permission('fuel.costs.manage') THEN
    RAISE EXCEPTION 'غير مصرح لك بإدخال أسعار أو تكاليف المحروقات؛ يتولى المحاسب أو المدير العام تسعيرها.';
  END IF;

  PERFORM set_config('nizam.fuel_workflow', 'create_authorized', true);
  INSERT INTO public.fuel_tanker_receipts (
    receipt_number, receipt_date, fuel_tank_id, fuel_item_id,
    supplier_name, tanker_plate_no, driver_name, seal_number, delivery_note_no,
    quantity_liters, dip_before_liters, dip_after_liters, density_reading, temperature_c,
    notes, status, created_by, created_by_name
  )
  VALUES (
    '', p_receipt_date, p_fuel_tank_id, v_tank.fuel_item_id,
    TRIM(p_supplier_name),
    NULLIF(TRIM(COALESCE(p_tanker_plate_no, '')), ''),
    NULLIF(TRIM(COALESCE(p_driver_name, '')), ''),
    NULLIF(TRIM(COALESCE(p_seal_number, '')), ''),
    NULLIF(TRIM(COALESCE(p_delivery_note_no, '')), ''),
    p_quantity_liters, p_dip_before_liters, p_dip_after_liters, p_density_reading, p_temperature_c,
    NULLIF(TRIM(COALESCE(p_notes, '')), ''),
    'draft', v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, receipt_number INTO v_receipt_id, v_receipt_no;
  PERFORM set_config('nizam.fuel_workflow', '', true);

  IF (p_unit_cost IS NOT NULL OR NULLIF(TRIM(COALESCE(p_supplier_invoice_no, '')), '') IS NOT NULL)
     AND public.has_permission('fuel.costs.manage') THEN
    INSERT INTO public.fuel_tanker_receipt_costs (
      tanker_receipt_id, unit_cost, supplier_invoice_no, cost_notes, entered_by
    )
    VALUES (
      v_receipt_id, p_unit_cost,
      NULLIF(TRIM(COALESCE(p_supplier_invoice_no, '')), ''),
      NULLIF(TRIM(COALESCE(p_cost_notes, '')), ''),
      v_actor.actor_id
    );
  END IF;

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'fuel_tanker_receipt.create', 'fuel_tanker_receipts', v_receipt_id, 'fuel',
    jsonb_build_object('receipt_number', v_receipt_no, 'tank_id', p_fuel_tank_id, 'quantity_liters', p_quantity_liters)
  );

  RETURN v_receipt_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_draft_fuel_tanker_receipt(
  p_receipt_id UUID,
  p_receipt_date DATE,
  p_fuel_tank_id UUID,
  p_supplier_name TEXT,
  p_tanker_plate_no TEXT DEFAULT NULL,
  p_driver_name TEXT DEFAULT NULL,
  p_seal_number TEXT DEFAULT NULL,
  p_delivery_note_no TEXT DEFAULT NULL,
  p_quantity_liters NUMERIC DEFAULT NULL,
  p_dip_before_liters NUMERIC DEFAULT NULL,
  p_dip_after_liters NUMERIC DEFAULT NULL,
  p_density_reading NUMERIC DEFAULT NULL,
  p_temperature_c NUMERIC DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_unit_cost NUMERIC DEFAULT NULL,
  p_supplier_invoice_no TEXT DEFAULT NULL,
  p_cost_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_tank RECORD;
  v_curr_bal NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.tanker_receipts.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل محاضر استلام صهاريج الوقود.';
  END IF;

  SELECT * INTO v_rec FROM public.fuel_tanker_receipts WHERE id = p_receipt_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'محضر استلام الصهريج غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل محضر استلام صهريج بعد إرساله للاعتماد أو ترحيله.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط تعديل المسودة.';
  END IF;
  IF p_receipt_date IS NULL OR COALESCE(TRIM(p_supplier_name), '') = '' OR p_quantity_liters IS NULL OR p_quantity_liters <= 0 THEN
    RAISE EXCEPTION 'تاريخ الاستلام واسم المورد والكمية باللتر حقول إلزامية.';
  END IF;

  SELECT * INTO v_tank FROM public.fuel_tanks WHERE id = p_fuel_tank_id;
  IF NOT FOUND OR NOT v_tank.is_active THEN
    RAISE EXCEPTION 'خزان الوقود المحدد غير موجود أو موقوف.';
  END IF;

  SELECT COALESCE(quantity_on_hand, 0) INTO v_curr_bal
  FROM public.warehouse_stock
  WHERE warehouse_id = v_tank.warehouse_id AND item_id = v_tank.fuel_item_id;
  v_curr_bal := COALESCE(v_curr_bal, 0);

  IF (v_curr_bal + p_quantity_liters) > v_tank.capacity_liters THEN
    RAISE EXCEPTION 'الكمية المعدلة (% لتر) مع الرصيد الحالي (% لتر) تتجاوز سعة الخزان (% لتر).',
      p_quantity_liters, v_curr_bal, v_tank.capacity_liters;
  END IF;

  PERFORM set_config('nizam.fuel_workflow', 'update_authorized', true);
  UPDATE public.fuel_tanker_receipts
  SET receipt_date = p_receipt_date,
      fuel_tank_id = p_fuel_tank_id,
      fuel_item_id = v_tank.fuel_item_id,
      supplier_name = TRIM(p_supplier_name),
      tanker_plate_no = NULLIF(TRIM(COALESCE(p_tanker_plate_no, '')), ''),
      driver_name = NULLIF(TRIM(COALESCE(p_driver_name, '')), ''),
      seal_number = NULLIF(TRIM(COALESCE(p_seal_number, '')), ''),
      delivery_note_no = NULLIF(TRIM(COALESCE(p_delivery_note_no, '')), ''),
      quantity_liters = p_quantity_liters,
      dip_before_liters = p_dip_before_liters,
      dip_after_liters = p_dip_after_liters,
      density_reading = p_density_reading,
      temperature_c = p_temperature_c,
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_receipt_id;
  PERFORM set_config('nizam.fuel_workflow', '', true);

  IF public.has_permission('fuel.costs.manage') THEN
    IF p_unit_cost IS NOT NULL OR NULLIF(TRIM(COALESCE(p_supplier_invoice_no, '')), '') IS NOT NULL THEN
      INSERT INTO public.fuel_tanker_receipt_costs (
        tanker_receipt_id, unit_cost, supplier_invoice_no, cost_notes, entered_by
      )
      VALUES (
        p_receipt_id, p_unit_cost,
        NULLIF(TRIM(COALESCE(p_supplier_invoice_no, '')), ''),
        NULLIF(TRIM(COALESCE(p_cost_notes, '')), ''),
        v_actor.actor_id
      )
      ON CONFLICT (tanker_receipt_id) DO UPDATE
        SET unit_cost = EXCLUDED.unit_cost,
            supplier_invoice_no = EXCLUDED.supplier_invoice_no,
            cost_notes = EXCLUDED.cost_notes,
            entered_by = v_actor.actor_id;
    ELSE
      -- Recalculate if cost already exists with new quantity_liters
      UPDATE public.fuel_tanker_receipt_costs
      SET unit_cost = unit_cost
      WHERE tanker_receipt_id = p_receipt_id;
    END IF;
  ELSE
    UPDATE public.fuel_tanker_receipt_costs
    SET unit_cost = unit_cost
    WHERE tanker_receipt_id = p_receipt_id;
  END IF;

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'fuel_tanker_receipt.update', 'fuel_tanker_receipts', p_receipt_id, 'fuel',
    jsonb_build_object('receipt_number', v_rec.receipt_number, 'quantity_liters', p_quantity_liters)
  );

  RETURN p_receipt_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_fuel_tanker_receipt_cost(
  p_receipt_id UUID,
  p_unit_cost NUMERIC,
  p_supplier_invoice_no TEXT DEFAULT NULL,
  p_cost_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_cost_id UUID;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.costs.manage') THEN
    RAISE EXCEPTION 'غير مصرح لك بتسجيل أو تعديل تكاليف وفواتير المحروقات.';
  END IF;

  SELECT * INTO v_rec FROM public.fuel_tanker_receipts WHERE id = p_receipt_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'محضر استلام الصهريج غير موجود.';
  END IF;
  IF p_unit_cost IS NOT NULL AND p_unit_cost < 0 THEN
    RAISE EXCEPTION 'سعر اللتر لا يمكن أن يكون سالباً.';
  END IF;

  INSERT INTO public.fuel_tanker_receipt_costs (
    tanker_receipt_id, unit_cost, supplier_invoice_no, cost_notes, entered_by
  )
  VALUES (
    p_receipt_id,
    p_unit_cost,
    NULLIF(TRIM(COALESCE(p_supplier_invoice_no, '')), ''),
    NULLIF(TRIM(COALESCE(p_cost_notes, '')), ''),
    v_actor.actor_id
  )
  ON CONFLICT (tanker_receipt_id) DO UPDATE
    SET unit_cost = EXCLUDED.unit_cost,
        supplier_invoice_no = EXCLUDED.supplier_invoice_no,
        cost_notes = EXCLUDED.cost_notes,
        entered_by = v_actor.actor_id
  RETURNING id INTO v_cost_id;

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'fuel_tanker_receipt_cost.set', 'fuel_tanker_receipt_costs', v_cost_id, 'fuel',
    jsonb_build_object(
      'tanker_receipt_id', p_receipt_id,
      'receipt_number', v_rec.receipt_number,
      'unit_cost', p_unit_cost,
      'supplier_invoice_no', NULLIF(TRIM(COALESCE(p_supplier_invoice_no, '')), '')
    )
  );

  RETURN v_cost_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_fuel_tanker_receipt(
  p_receipt_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.tanker_receipts.submit') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إرسال محاضر استلام الصهاريج للاعتماد.';
  END IF;

  SELECT * INTO v_rec FROM public.fuel_tanker_receipts WHERE id = p_receipt_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'محضر استلام الصهريج غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'يمكن إرسال المحضر للاعتماد من حالة مسودة أو مرفوض فقط.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ المحضر أو المدير فقط إرساله للاعتماد.';
  END IF;

  PERFORM set_config('nizam.fuel_workflow', 'workflow_authorized', true);
  UPDATE public.fuel_tanker_receipts
  SET status = 'pending_approval',
      submitted_by = v_actor.actor_id,
      submitted_at = now(),
      rejection_reason = NULL
  WHERE id = p_receipt_id;
  PERFORM set_config('nizam.fuel_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'fuel_tanker_receipt.submit', 'fuel_tanker_receipts', p_receipt_id, 'fuel',
    jsonb_build_object('receipt_number', v_rec.receipt_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), ''))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_fuel_tanker_receipt(
  p_receipt_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.tanker_receipts.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية اعتماد محاضر استلام صهاريج الوقود.';
  END IF;

  SELECT * INTO v_rec FROM public.fuel_tanker_receipts WHERE id = p_receipt_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'محضر استلام الصهريج غير موجود.';
  END IF;
  IF v_rec.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'يمكن اعتماد محاضر استلام الصهاريج المرسلة للاعتماد فقط.';
  END IF;
  IF v_rec.created_by = v_actor.actor_id THEN
    RAISE EXCEPTION 'لا يسمح لمنشئ محضر الاستلام باعتماده بنفسه (فصل المهام).';
  END IF;

  PERFORM set_config('nizam.fuel_workflow', 'workflow_authorized', true);
  UPDATE public.fuel_tanker_receipts
  SET status = 'approved',
      approved_by = v_actor.actor_id,
      approved_by_name = v_actor.actor_name,
      approved_at = now()
  WHERE id = p_receipt_id;
  PERFORM set_config('nizam.fuel_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'fuel_tanker_receipt.approve', 'fuel_tanker_receipts', p_receipt_id, 'fuel',
    jsonb_build_object('receipt_number', v_rec.receipt_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), ''))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_fuel_tanker_receipt(
  p_receipt_id UUID,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.tanker_receipts.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية رفض محاضر استلام صهاريج الوقود.';
  END IF;

  v_reason := TRIM(COALESCE(p_reason, ''));
  IF v_reason = '' THEN
    RAISE EXCEPTION 'يجب توضيح سبب الرفض.';
  END IF;

  SELECT * INTO v_rec FROM public.fuel_tanker_receipts WHERE id = p_receipt_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'محضر استلام الصهريج غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('pending_approval', 'approved') THEN
    RAISE EXCEPTION 'يمكن رفض المحاضر المرسلة للاعتماد أو المعتمدة قبل الترحيل فقط.';
  END IF;

  PERFORM set_config('nizam.fuel_workflow', 'workflow_authorized', true);
  UPDATE public.fuel_tanker_receipts
  SET status = 'rejected',
      rejected_by = v_actor.actor_id,
      rejected_at = now(),
      rejection_reason = v_reason
  WHERE id = p_receipt_id;
  PERFORM set_config('nizam.fuel_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'fuel_tanker_receipt.reject', 'fuel_tanker_receipts', p_receipt_id, 'fuel',
    jsonb_build_object('receipt_number', v_rec.receipt_number, 'reason', v_reason)
  );
END;
$$;

-- Atomic Post Tanker Receipt -> Creates 1 stock_receipt + 1 warehouse_stock upsert + 1 stock_movements row
-- Note: Stock-side receipt lines intentionally leave unit_cost = NULL so fuel costs remain isolated
-- exclusively in fuel_tanker_receipt_costs (never exposed to warehouse_manager via inventory.receipts.view).
CREATE OR REPLACE FUNCTION public.post_fuel_tanker_receipt(
  p_receipt_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_tank RECORD;
  v_wh RECORD;
  v_item RECORD;
  v_stock_receipt_id UUID;
  v_stock_receipt_no TEXT;
  v_stock_line_id UUID;
  v_before NUMERIC(18, 4);
  v_after NUMERIC(18, 4);
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.tanker_receipts.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل محاضر استلام صهاريج الوقود.';
  END IF;

  SELECT * INTO v_rec FROM public.fuel_tanker_receipts WHERE id = p_receipt_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'محضر استلام الصهريج غير موجود.';
  END IF;
  IF v_rec.status = 'posted' OR v_rec.linked_stock_receipt_id IS NOT NULL THEN
    RAISE EXCEPTION 'تم ترحيل محضر استلام الصهريج مسبقاً ولا يمكن إعادة ترحيله.';
  END IF;
  IF v_rec.status <> 'approved' THEN
    RAISE EXCEPTION 'لا يمكن ترحيل محضر استلام غير معتمد؛ يجب اعتماده أولاً.';
  END IF;
  IF v_rec.created_by = v_actor.actor_id THEN
    RAISE EXCEPTION 'لا يسمح لمنشئ محضر الاستلام بترحيله بنفسه (فصل المهام).';
  END IF;

  -- Fetch tank & warehouse metadata without locking fuel_tanks before warehouse_stock
  SELECT id, warehouse_id, fuel_item_id, name_ar, capacity_liters, is_active
  INTO v_tank
  FROM public.fuel_tanks
  WHERE id = v_rec.fuel_tank_id;
  IF NOT FOUND OR NOT v_tank.is_active THEN
    RAISE EXCEPTION 'خزان الوقود المحدد موقوف أو غير موجود.';
  END IF;
  IF v_tank.fuel_item_id <> v_rec.fuel_item_id THEN
    RAISE EXCEPTION 'نوع الوقود في المحضر لا يطابق نوع الوقود المعتمد في الخزان.';
  END IF;

  SELECT id, is_active INTO v_wh FROM public.warehouses WHERE id = v_tank.warehouse_id;
  IF NOT FOUND OR NOT v_wh.is_active THEN
    RAISE EXCEPTION 'مستودع الوقود المرتبط بالخزان موقوف أو غير موجود.';
  END IF;

  SELECT id, base_unit_id, is_active INTO v_item FROM public.items WHERE id = v_rec.fuel_item_id;
  IF NOT FOUND OR NOT v_item.is_active THEN
    RAISE EXCEPTION 'صنف الوقود المحدد موقوف أو غير موجود.';
  END IF;

  -- 1) Create linked stock_receipt in 'draft', insert line, then post (honors 0008 protect_stock_receipts & sync triggers)
  PERFORM set_config('nizam.receipt_workflow', 'create_authorized', true);
  INSERT INTO public.stock_receipts (
    receipt_number, receipt_date, warehouse_id, source_name, source_reference,
    notes, status, created_by, created_by_name, approved_by, approved_at
  )
  VALUES (
    '', v_rec.receipt_date, v_tank.warehouse_id, v_rec.supplier_name,
    v_rec.receipt_number || COALESCE(' / ' || v_rec.delivery_note_no, ''),
    'سند استلام مخزني آلي لمحضر استلام صهريج رقم ' || v_rec.receipt_number,
    'draft', v_rec.created_by, v_rec.created_by_name, v_rec.approved_by, v_rec.approved_at
  )
  RETURNING id, receipt_number INTO v_stock_receipt_id, v_stock_receipt_no;
  PERFORM set_config('nizam.receipt_workflow', '', true);

  INSERT INTO public.stock_receipt_lines (
    receipt_id, line_no, item_id, unit_id, quantity, unit_cost, variant_label, notes
  )
  VALUES (
    v_stock_receipt_id, 1, v_rec.fuel_item_id, v_item.base_unit_id, v_rec.quantity_liters,
    NULL, NULL, 'تفريغ صهريج في ' || v_tank.name_ar
  )
  RETURNING id INTO v_stock_line_id;

  -- 2) Lock & update warehouse_stock FIRST (triggers trg_enforce_fuel_tank_stock_guard locking fuel_tanks)
  SELECT quantity_on_hand INTO v_before
  FROM public.warehouse_stock
  WHERE warehouse_id = v_tank.warehouse_id AND item_id = v_rec.fuel_item_id
  FOR UPDATE;
  v_before := COALESCE(v_before, 0);

  PERFORM set_config('nizam.stock_tx', 'authorized', true);
  INSERT INTO public.warehouse_stock (warehouse_id, item_id, quantity_on_hand, last_movement_at)
  VALUES (v_tank.warehouse_id, v_rec.fuel_item_id, v_rec.quantity_liters, now())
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
    '', v_rec.fuel_item_id, v_tank.warehouse_id, 'receipt_in',
    'stock_receipt', v_stock_receipt_id, v_stock_line_id, v_stock_receipt_no,
    v_item.base_unit_id, v_rec.quantity_liters, v_rec.quantity_liters, NULL, NULL,
    v_before, v_after, v_rec.receipt_date, v_actor.actor_id, v_actor.actor_name
  );
  PERFORM set_config('nizam.stock_tx', '', true);

  PERFORM set_config('nizam.receipt_workflow', 'workflow_authorized', true);
  UPDATE public.stock_receipts
  SET status = 'posted',
      posted_by = v_actor.actor_id,
      posted_at = now()
  WHERE id = v_stock_receipt_id;
  PERFORM set_config('nizam.receipt_workflow', '', true);

  PERFORM set_config('nizam.fuel_workflow', 'workflow_authorized', true);
  UPDATE public.fuel_tanker_receipts
  SET status = 'posted',
      linked_stock_receipt_id = v_stock_receipt_id,
      posted_by = v_actor.actor_id,
      posted_at = now()
  WHERE id = p_receipt_id;
  PERFORM set_config('nizam.fuel_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'fuel_tanker_receipt.post', 'fuel_tanker_receipts', p_receipt_id, 'fuel',
    jsonb_build_object(
      'receipt_number', v_rec.receipt_number,
      'linked_stock_receipt_id', v_stock_receipt_id,
      'linked_stock_receipt_number', v_stock_receipt_no,
      'tank_id', v_rec.fuel_tank_id,
      'quantity_liters', v_rec.quantity_liters,
      'balance_before', v_before,
      'balance_after', v_after,
      'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')
    )
  );

  RETURN v_stock_receipt_id;
END;
$$;

-- 4.5 Fuel Dispensing Orders Lifecycle RPCs
CREATE OR REPLACE FUNCTION public._build_fuel_dispensing_lines(
  p_order_id UUID,
  p_fuel_item_id UUID,
  p_lines JSONB
)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_line JSONB;
  v_idx INT := 0;
  v_consumer_id UUID;
  v_consumer RECORD;
  v_recipient TEXT;
  v_req_l NUMERIC(18, 4);
  v_disp_l NUMERIC(18, 4);
  v_prev_m NUMERIC(18, 4);
  v_curr_m NUMERIC(18, 4);
  v_delta NUMERIC(18, 4);
  v_is_reset BOOLEAN;
  v_reset_reason TEXT;
  v_actual_rate NUMERIC(18, 4);
  v_expected_rate NUMERIC(18, 4);
  v_is_anom BOOLEAN;
  v_anom_reason TEXT;
  v_line_notes TEXT;
  v_max_allowed NUMERIC(18, 4);
BEGIN
  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_idx := v_idx + 1;
    v_consumer_id := NULLIF(TRIM(COALESCE(v_line->>'consumer_id', '')), '')::UUID;
    v_recipient := TRIM(COALESCE(v_line->>'recipient_name', ''));
    v_req_l := (v_line->>'requested_liters')::NUMERIC(18, 4);
    v_disp_l := COALESCE(NULLIF(TRIM(COALESCE(v_line->>'dispensed_liters', '')), '')::NUMERIC(18, 4), v_req_l);
    v_curr_m := NULLIF(TRIM(COALESCE(v_line->>'current_meter_reading', '')), '')::NUMERIC(18, 4);
    v_is_reset := COALESCE((v_line->>'is_meter_reset')::BOOLEAN, false);
    v_reset_reason := NULLIF(TRIM(COALESCE(v_line->>'meter_reset_reason', '')), '');
    v_line_notes := NULLIF(TRIM(COALESCE(v_line->>'notes', '')), '');

    IF v_req_l IS NULL OR v_req_l <= 0 OR v_disp_l IS NULL OR v_disp_l <= 0 THEN
      RAISE EXCEPTION 'الكمية باللتر في السطر (%) يجب أن تكون أكبر من الصفر.', v_idx;
    END IF;
    IF v_disp_l > v_req_l THEN
      RAISE EXCEPTION 'الكمية المصروفة في السطر (%) لا يمكن أن تتجاوز الكمية المطلوبة.', v_idx;
    END IF;

    v_prev_m := NULL;
    v_delta := NULL;
    v_actual_rate := NULL;
    v_expected_rate := NULL;
    v_is_anom := false;
    v_anom_reason := NULL;

    IF v_consumer_id IS NOT NULL THEN
      SELECT * INTO v_consumer FROM public.fuel_consumers WHERE id = v_consumer_id;
      IF NOT FOUND OR NOT v_consumer.is_active THEN
        RAISE EXCEPTION 'المستهلك المحدد في السطر (%) غير موجود أو موقوف.', v_idx;
      END IF;
      IF v_consumer.fuel_item_id <> p_fuel_item_id THEN
        RAISE EXCEPTION 'نوع الوقود للمستهلك (%) لا يطابق نوع الوقود في الخزان.', v_consumer.name_ar;
      END IF;

      IF v_recipient = '' THEN
        v_recipient := COALESCE(NULLIF(TRIM(COALESCE(v_consumer.assigned_operator_name, '')), ''), v_consumer.name_ar);
      END IF;

      -- Check single-fill ceiling against max_single_fill_liters or tank_capacity_liters
      v_max_allowed := COALESCE(v_consumer.max_single_fill_liters, v_consumer.tank_capacity_liters);
      IF v_max_allowed IS NOT NULL AND v_disp_l > v_max_allowed THEN
        RAISE EXCEPTION 'الكمية المصروفة (% لتر) للمستهلك (%) تتجاوز الحد الأقصى للتعبئة الواحدة (% لتر).',
          v_disp_l, v_consumer.name_ar, v_max_allowed;
      END IF;

      v_prev_m := v_consumer.last_meter_reading;
      v_expected_rate := v_consumer.expected_consumption_rate;

      IF v_consumer.meter_type <> 'no_meter' THEN
        IF v_curr_m IS NULL THEN
          RAISE EXCEPTION 'يجب إدخال قراءة العداد الحالية للمستهلك (%).', v_consumer.name_ar;
        END IF;

        IF v_prev_m IS NOT NULL THEN
          IF v_curr_m < v_prev_m THEN
            IF NOT v_is_reset THEN
              RAISE EXCEPTION 'قراءة العداد الحالية (%) أقل من القراءة السابقة (%) للمستهلك (%)؛ فعّل خيار تصفير/تغيير العداد مع ذكر السبب.',
                v_curr_m, v_prev_m, v_consumer.name_ar;
            END IF;
            IF v_reset_reason IS NULL THEN
              RAISE EXCEPTION 'يجب ذكر سبب تصفير أو تغيير عداد المستهلك (%).', v_consumer.name_ar;
            END IF;
            v_delta := v_curr_m;
          ELSE
            v_delta := v_curr_m - v_prev_m;
          END IF;

          IF v_delta > 0 THEN
            -- For vehicles (km): expected_consumption_rate = liters per 100 km -> actual = (dispensed / km) * 100
            -- For generators (hours): expected_consumption_rate = liters per hour -> actual = dispensed / hours
            IF v_consumer.meter_type = 'odometer_km' THEN
              v_actual_rate := ROUND((v_disp_l / v_delta) * 100.0, 4);
            ELSE
              v_actual_rate := ROUND((v_disp_l / v_delta), 4);
            END IF;

            IF v_expected_rate IS NOT NULL
               AND v_actual_rate > ROUND(v_expected_rate * (1.0 + (v_consumer.tolerance_percent / 100.0)), 4) THEN
              v_is_anom := true;
              v_anom_reason := format(
                'معدل الاستهلاك الفعلي (%s) تجاوز الحد المسموح (%s مع هامش %s%%)',
                v_actual_rate, v_expected_rate, v_consumer.tolerance_percent
              );
            END IF;
          ELSIF v_delta = 0 AND NOT v_is_reset AND v_prev_m > 0 THEN
            v_is_anom := true;
            v_anom_reason := 'تعبئة متكررة دون تحرك عداد الآلية أو المولد (فرق العداد = 0).';
          END IF;
        END IF;
      END IF;
    ELSE
      IF v_recipient = '' THEN
        RAISE EXCEPTION 'يجب تحديد المستهلك أو إدخال اسم المستلم في السطر (%).', v_idx;
      END IF;
    END IF;

    INSERT INTO public.fuel_dispensing_lines (
      order_id, line_no, consumer_id, recipient_name,
      requested_liters, dispensed_liters, previous_meter_reading, current_meter_reading,
      meter_delta, is_meter_reset, meter_reset_reason,
      actual_consumption_rate, expected_consumption_rate, is_anomalous, anomaly_reason, notes
    )
    VALUES (
      p_order_id, v_idx, v_consumer_id, v_recipient,
      v_req_l, v_disp_l, v_prev_m, v_curr_m,
      v_delta, v_is_reset, v_reset_reason,
      v_actual_rate, v_expected_rate, v_is_anom, v_anom_reason, v_line_notes
    );
  END LOOP;

  RETURN v_idx;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_draft_fuel_dispensing_order(
  p_dispense_date DATE,
  p_fuel_tank_id UUID,
  p_dispense_mode TEXT DEFAULT 'normal_fill',
  p_pump_meter_before NUMERIC DEFAULT NULL,
  p_pump_meter_after NUMERIC DEFAULT NULL,
  p_is_pump_meter_reset BOOLEAN DEFAULT false,
  p_pump_reset_reason TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_lines JSONB DEFAULT '[]'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_tank RECORD;
  v_order_id UUID;
  v_order_no TEXT;
  v_lines_cnt INT;
  v_before_m NUMERIC(18, 4);
  v_after_m NUMERIC(18, 4);
  v_sum_l NUMERIC(18, 4) := 0;
  v_line JSONB;
  v_reset_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.dispensing.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إنشاء أوامر صرف المحروقات.';
  END IF;
  IF p_dispense_date IS NULL THEN
    RAISE EXCEPTION 'تاريخ أمر صرف المحروقات مطلوب.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'يجب أن يحتوي أمر الصرف على بند واحد على الأقل.';
  END IF;

  SELECT * INTO v_tank FROM public.fuel_tanks WHERE id = p_fuel_tank_id;
  IF NOT FOUND OR NOT v_tank.is_active THEN
    RAISE EXCEPTION 'خزان الوقود المحدد غير موجود أو موقوف.';
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_sum_l := v_sum_l + COALESCE(
      NULLIF(TRIM(COALESCE(v_line->>'dispensed_liters', '')), '')::NUMERIC(18, 4),
      (v_line->>'requested_liters')::NUMERIC(18, 4),
      0
    );
  END LOOP;

  v_before_m := COALESCE(p_pump_meter_before, v_tank.pump_meter_reading);
  v_reset_reason := NULLIF(TRIM(COALESCE(p_pump_reset_reason, '')), '');

  IF COALESCE(p_is_pump_meter_reset, false) THEN
    IF v_reset_reason IS NULL THEN
      RAISE EXCEPTION 'يجب ذكر سبب تصفير أو استبدال عداد المضخة.';
    END IF;
    v_after_m := COALESCE(p_pump_meter_after, v_sum_l);
    IF v_after_m < 0 THEN
      RAISE EXCEPTION 'قراءة عداد المضخة بعد التصفير لا يمكن أن تكون سالبة.';
    END IF;
  ELSE
    v_after_m := COALESCE(p_pump_meter_after, v_before_m + v_sum_l);
    IF v_after_m < v_before_m THEN
      RAISE EXCEPTION 'قراءة عداد المضخة بعد الصرف (%) لا يمكن أن تقل عن القراءة السابقة (%) دون تفعيل تصفير العداد.',
        v_after_m, v_before_m;
    END IF;
    IF ABS((v_after_m - v_before_m) - v_sum_l) > 0.01 THEN
      RAISE EXCEPTION 'الفرق في عداد المضخة (% لتر) لا يطابق إجمالي اللترات المصروفة في الأمر (% لتر).',
        (v_after_m - v_before_m), v_sum_l;
    END IF;
  END IF;

  PERFORM set_config('nizam.fuel_workflow', 'create_authorized', true);
  INSERT INTO public.fuel_dispensing_orders (
    order_number, dispense_date, fuel_tank_id, fuel_item_id, dispense_mode,
    pump_meter_before, pump_meter_after, is_pump_meter_reset, pump_reset_reason,
    notes, status, created_by, created_by_name
  )
  VALUES (
    '', p_dispense_date, p_fuel_tank_id, v_tank.fuel_item_id,
    COALESCE(NULLIF(TRIM(p_dispense_mode), ''), 'normal_fill'),
    v_before_m, v_after_m, COALESCE(p_is_pump_meter_reset, false), v_reset_reason,
    NULLIF(TRIM(COALESCE(p_notes, '')), ''),
    'draft', v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, order_number INTO v_order_id, v_order_no;
  PERFORM set_config('nizam.fuel_workflow', '', true);

  v_lines_cnt := public._build_fuel_dispensing_lines(v_order_id, v_tank.fuel_item_id, p_lines);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'fuel_dispensing.create', 'fuel_dispensing_orders', v_order_id, 'fuel',
    jsonb_build_object('order_number', v_order_no, 'tank_id', p_fuel_tank_id, 'lines_count', v_lines_cnt, 'total_liters', v_sum_l)
  );

  RETURN v_order_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_draft_fuel_dispensing_order(
  p_order_id UUID,
  p_dispense_date DATE,
  p_fuel_tank_id UUID,
  p_dispense_mode TEXT DEFAULT 'normal_fill',
  p_pump_meter_before NUMERIC DEFAULT NULL,
  p_pump_meter_after NUMERIC DEFAULT NULL,
  p_is_pump_meter_reset BOOLEAN DEFAULT false,
  p_pump_reset_reason TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_lines JSONB DEFAULT '[]'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_tank RECORD;
  v_lines_cnt INT;
  v_before_m NUMERIC(18, 4);
  v_after_m NUMERIC(18, 4);
  v_sum_l NUMERIC(18, 4) := 0;
  v_line JSONB;
  v_reset_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.dispensing.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل أوامر صرف المحروقات.';
  END IF;

  SELECT * INTO v_rec FROM public.fuel_dispensing_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'أمر صرف المحروقات غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل أمر صرف بعد إرساله للاعتماد أو ترحيله.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ الأمر أو المدير فقط تعديل المسودة.';
  END IF;
  IF p_dispense_date IS NULL OR p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1 THEN
    RAISE EXCEPTION 'تاريخ الصرف وبنود الصرف مطلوبة.';
  END IF;

  SELECT * INTO v_tank FROM public.fuel_tanks WHERE id = p_fuel_tank_id;
  IF NOT FOUND OR NOT v_tank.is_active THEN
    RAISE EXCEPTION 'خزان الوقود المحدد غير موجود أو موقوف.';
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_sum_l := v_sum_l + COALESCE(
      NULLIF(TRIM(COALESCE(v_line->>'dispensed_liters', '')), '')::NUMERIC(18, 4),
      (v_line->>'requested_liters')::NUMERIC(18, 4),
      0
    );
  END LOOP;

  v_before_m := COALESCE(p_pump_meter_before, v_tank.pump_meter_reading);
  v_reset_reason := NULLIF(TRIM(COALESCE(p_pump_reset_reason, '')), '');

  IF COALESCE(p_is_pump_meter_reset, false) THEN
    IF v_reset_reason IS NULL THEN
      RAISE EXCEPTION 'يجب ذكر سبب تصفير أو استبدال عداد المضخة.';
    END IF;
    v_after_m := COALESCE(p_pump_meter_after, v_sum_l);
  ELSE
    v_after_m := COALESCE(p_pump_meter_after, v_before_m + v_sum_l);
    IF v_after_m < v_before_m OR ABS((v_after_m - v_before_m) - v_sum_l) > 0.01 THEN
      RAISE EXCEPTION 'قراءات عداد المضخة لا تتطابق مع إجمالي اللترات المصروفة (% لتر).', v_sum_l;
    END IF;
  END IF;

  PERFORM set_config('nizam.fuel_workflow', 'update_authorized', true);
  UPDATE public.fuel_dispensing_orders
  SET dispense_date = p_dispense_date,
      fuel_tank_id = p_fuel_tank_id,
      fuel_item_id = v_tank.fuel_item_id,
      dispense_mode = COALESCE(NULLIF(TRIM(p_dispense_mode), ''), 'normal_fill'),
      pump_meter_before = v_before_m,
      pump_meter_after = v_after_m,
      is_pump_meter_reset = COALESCE(p_is_pump_meter_reset, false),
      pump_reset_reason = v_reset_reason,
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      status = 'draft',
      rejection_reason = NULL
  WHERE id = p_order_id;
  PERFORM set_config('nizam.fuel_workflow', '', true);

  DELETE FROM public.fuel_dispensing_lines WHERE order_id = p_order_id;
  v_lines_cnt := public._build_fuel_dispensing_lines(p_order_id, v_tank.fuel_item_id, p_lines);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'fuel_dispensing.update', 'fuel_dispensing_orders', p_order_id, 'fuel',
    jsonb_build_object('order_number', v_rec.order_number, 'lines_count', v_lines_cnt, 'total_liters', v_sum_l)
  );

  RETURN p_order_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_fuel_dispensing_order(
  p_order_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_cnt INT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.dispensing.submit') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إرسال أوامر صرف المحروقات للاعتماد.';
  END IF;

  SELECT * INTO v_rec FROM public.fuel_dispensing_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'أمر صرف المحروقات غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'يمكن إرسال الأمر للاعتماد من حالة مسودة أو مرفوض فقط.';
  END IF;
  IF v_rec.created_by <> v_actor.actor_id AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'يمكن لمنشئ الأمر أو المدير فقط إرساله للاعتماد.';
  END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.fuel_dispensing_lines WHERE order_id = p_order_id;
  IF v_cnt < 1 OR v_rec.total_liters <= 0 THEN
    RAISE EXCEPTION 'لا يمكن إرسال أمر صرف خالٍ من البنود أو الكميات.';
  END IF;

  PERFORM set_config('nizam.fuel_workflow', 'workflow_authorized', true);
  UPDATE public.fuel_dispensing_orders
  SET status = 'pending_approval',
      submitted_by = v_actor.actor_id,
      submitted_at = now(),
      rejection_reason = NULL
  WHERE id = p_order_id;
  PERFORM set_config('nizam.fuel_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'fuel_dispensing.submit', 'fuel_dispensing_orders', p_order_id, 'fuel',
    jsonb_build_object('order_number', v_rec.order_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), ''))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_fuel_dispensing_order(
  p_order_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.dispensing.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية اعتماد أوامر صرف المحروقات.';
  END IF;

  SELECT * INTO v_rec FROM public.fuel_dispensing_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'أمر صرف المحروقات غير موجود.';
  END IF;
  IF v_rec.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'يمكن اعتماد أوامر الصرف المرسلة للاعتماد فقط.';
  END IF;
  IF v_rec.created_by = v_actor.actor_id THEN
    RAISE EXCEPTION 'لا يسمح لمنشئ أمر الصرف باعتماده بنفسه (فصل المهام).';
  END IF;

  PERFORM set_config('nizam.fuel_workflow', 'workflow_authorized', true);
  UPDATE public.fuel_dispensing_orders
  SET status = 'approved',
      approved_by = v_actor.actor_id,
      approved_by_name = v_actor.actor_name,
      approved_at = now()
  WHERE id = p_order_id;
  PERFORM set_config('nizam.fuel_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'fuel_dispensing.approve', 'fuel_dispensing_orders', p_order_id, 'fuel',
    jsonb_build_object('order_number', v_rec.order_number, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), ''))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_fuel_dispensing_order(
  p_order_id UUID,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.dispensing.approve') THEN
    RAISE EXCEPTION 'لا تملك صلاحية رفض أوامر صرف المحروقات.';
  END IF;

  v_reason := TRIM(COALESCE(p_reason, ''));
  IF v_reason = '' THEN
    RAISE EXCEPTION 'يجب توضيح سبب الرفض.';
  END IF;

  SELECT * INTO v_rec FROM public.fuel_dispensing_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'أمر صرف المحروقات غير موجود.';
  END IF;
  IF v_rec.status NOT IN ('pending_approval', 'approved') THEN
    RAISE EXCEPTION 'يمكن رفض الأوامر المرسلة للاعتماد أو المعتمدة قبل الترحيل فقط.';
  END IF;

  PERFORM set_config('nizam.fuel_workflow', 'workflow_authorized', true);
  UPDATE public.fuel_dispensing_orders
  SET status = 'rejected',
      rejected_by = v_actor.actor_id,
      rejected_at = now(),
      rejection_reason = v_reason
  WHERE id = p_order_id;
  PERFORM set_config('nizam.fuel_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'fuel_dispensing.reject', 'fuel_dispensing_orders', p_order_id, 'fuel',
    jsonb_build_object('order_number', v_rec.order_number, 'reason', v_reason)
  );
END;
$$;

-- Atomic Post Fuel Dispensing Order:
-- 1) Creates ONE stock_issues + stock_issue_lines + ONE stock_movements deduction per line
-- 2) Enforces safety_reserve_liters unless dispense_mode = 'emergency_fill'
-- 3) Enforces pump_meter_before = current tank pump_meter_reading (concurrency lock)
-- 4) Records fuel_pump_meter_history and updates fuel_consumers last_meter_reading
CREATE OR REPLACE FUNCTION public.post_fuel_dispensing_order(
  p_order_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_rec RECORD;
  v_tank_wh_id UUID;
  v_tank RECORD;
  v_wh RECORD;
  v_item RECORD;
  v_ws_before NUMERIC(18, 4);
  v_running_before NUMERIC(18, 4);
  v_running_after NUMERIC(18, 4);
  v_stock_issue_id UUID;
  v_stock_issue_no TEXT;
  v_issue_line_id UUID;
  v_line RECORD;
  v_cons RECORD;
  v_first_recipient TEXT;
  v_line_count INT := 0;
  v_sum_dispensed NUMERIC(18, 4) := 0;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.dispensing.post') THEN
    RAISE EXCEPTION 'لا تملك صلاحية ترحيل أوامر صرف المحروقات.';
  END IF;

  SELECT * INTO v_rec FROM public.fuel_dispensing_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'أمر صرف المحروقات غير موجود.';
  END IF;
  IF v_rec.status = 'posted' OR v_rec.linked_stock_issue_id IS NOT NULL THEN
    RAISE EXCEPTION 'تم ترحيل أمر الصرف مسبقاً ولا يمكن إعادة ترحيله أو تكرار الخصم.';
  END IF;
  IF v_rec.status <> 'approved' THEN
    RAISE EXCEPTION 'لا يمكن ترحيل أمر صرف غير معتمد؛ يجب اعتماده أولاً.';
  END IF;
  IF v_rec.created_by = v_actor.actor_id THEN
    RAISE EXCEPTION 'لا يسمح لمنشئ أمر الصرف بترحيله بنفسه (فصل المهام).';
  END IF;

  -- Read tank warehouse_id BEFORE locking fuel_tanks so we preserve canonical lock order:
  -- warehouse_stock -> fuel_tanks (via trg_enforce_fuel_tank_stock_guard)
  SELECT warehouse_id INTO v_tank_wh_id FROM public.fuel_tanks WHERE id = v_rec.fuel_tank_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'خزان الوقود غير موجود.';
  END IF;

  SELECT id, is_active INTO v_wh FROM public.warehouses WHERE id = v_tank_wh_id;
  IF NOT FOUND OR NOT v_wh.is_active THEN
    RAISE EXCEPTION 'مستودع الوقود المرتبط بالخزان موقوف أو غير موجود.';
  END IF;

  SELECT id, base_unit_id, is_active INTO v_item FROM public.items WHERE id = v_rec.fuel_item_id;
  IF NOT FOUND OR NOT v_item.is_active THEN
    RAISE EXCEPTION 'صنف الوقود المحدد موقوف أو غير موجود.';
  END IF;

  -- Lock warehouse_stock FIRST
  SELECT quantity_on_hand INTO v_ws_before
  FROM public.warehouse_stock
  WHERE warehouse_id = v_tank_wh_id AND item_id = v_rec.fuel_item_id
  FOR UPDATE;
  v_ws_before := COALESCE(v_ws_before, 0);

  -- Now lock fuel_tanks
  SELECT * INTO v_tank FROM public.fuel_tanks WHERE id = v_rec.fuel_tank_id FOR UPDATE;
  IF NOT v_tank.is_active THEN
    RAISE EXCEPTION 'خزان الوقود (%) موقوف حالياً.', v_tank.name_ar;
  END IF;
  IF v_tank.fuel_item_id <> v_rec.fuel_item_id THEN
    RAISE EXCEPTION 'نوع الوقود في الأمر لا يطابق صنف الوقود المعتمد في الخزان.';
  END IF;

  -- Concurrency pump meter verification
  IF v_rec.pump_meter_before IS DISTINCT FROM v_tank.pump_meter_reading THEN
    RAISE EXCEPTION 'قراءة عداد المضخة المبدئية في هذا الأمر (%) لم تعد مطابقة للقراءة الحالية للخزان (%) نتيجة ترحيل أمر آخر. يجب رفض الأمر وتحديث القراءة قبل الترحيل.',
      v_rec.pump_meter_before, v_tank.pump_meter_reading;
  END IF;

  SELECT COUNT(*), COALESCE(SUM(dispensed_liters), 0), MIN(recipient_name)
  INTO v_line_count, v_sum_dispensed, v_first_recipient
  FROM public.fuel_dispensing_lines
  WHERE order_id = p_order_id;

  IF v_line_count < 1 OR v_sum_dispensed <= 0 THEN
    RAISE EXCEPTION 'لا يمكن ترحيل أمر صرف خالٍ من البنود.';
  END IF;

  IF NOT v_rec.is_pump_meter_reset THEN
    IF v_rec.pump_meter_after < v_rec.pump_meter_before
       OR ABS((v_rec.pump_meter_after - v_rec.pump_meter_before) - v_sum_dispensed) > 0.01 THEN
      RAISE EXCEPTION 'الفرق بين قراءة عداد المضخة بعد وقبل الصرف لا يطابق إجمالي اللترات المصروفة (% لتر).', v_sum_dispensed;
    END IF;
  ELSIF COALESCE(TRIM(v_rec.pump_reset_reason), '') = '' THEN
    RAISE EXCEPTION 'سبب تصفير عداد المضخة مفقود.';
  END IF;

  IF v_ws_before < v_sum_dispensed THEN
    RAISE EXCEPTION 'الرصيد المتاح في الخزان (%) هو (% لتر) فقط، وهو أقل من الكمية المطلوب صرفها (% لتر).',
      v_tank.name_ar, v_ws_before, v_sum_dispensed;
  END IF;

  IF v_rec.dispense_mode <> 'emergency_fill'
     AND (v_ws_before - v_sum_dispensed) < v_tank.safety_reserve_liters THEN
    RAISE EXCEPTION 'لا يمكن الصرف لأن الرصيد المتبقي (% لتر) سينخفض دون احتياطي الأمان للخزان (% لتر). استخدم وضع الصرف الطارئ عند الضرورة المعتمدة.',
      (v_ws_before - v_sum_dispensed), v_tank.safety_reserve_liters;
  END IF;

  -- Lock consumers deterministically (ORDER BY id ASC) before modifying balances/meters
  PERFORM c.id
  FROM public.fuel_consumers c
  WHERE c.id IN (
    SELECT DISTINCT fdl.consumer_id
    FROM public.fuel_dispensing_lines fdl
    WHERE fdl.order_id = p_order_id AND fdl.consumer_id IS NOT NULL
  )
  ORDER BY c.id ASC
  FOR UPDATE;

  -- Create ONE linked stock_issues header in 'draft'
  PERFORM set_config('nizam.issue_workflow', 'create_authorized', true);
  INSERT INTO public.stock_issues (
    issue_number, issue_date, warehouse_id, department_code, beneficiary_name,
    recipient_name, issue_reason, reference_request_no, notes, status,
    created_by, created_by_name, approved_by, approved_by_name, approved_at
  )
  VALUES (
    '', v_rec.dispense_date, v_tank_wh_id, 'fuel',
    'قسم المحروقات — ' || v_tank.name_ar,
    COALESCE(v_first_recipient, 'مستخدمو المحروقات'),
    'صرف وقود بموجب أمر محروقات رقم ' || v_rec.order_number,
    v_rec.order_number,
    COALESCE(v_rec.notes, 'صرف محروقات مرتبط آلياً بأمر ' || v_rec.order_number),
    'draft',
    v_rec.created_by, v_rec.created_by_name,
    v_rec.approved_by, v_rec.approved_by_name, v_rec.approved_at
  )
  RETURNING id, issue_number INTO v_stock_issue_id, v_stock_issue_no;
  PERFORM set_config('nizam.issue_workflow', '', true);

  PERFORM set_config('nizam.stock_tx', 'authorized', true);
  PERFORM set_config('nizam.issue_workflow', 'workflow_authorized', true);

  v_running_before := v_ws_before;

  FOR v_line IN
    SELECT fdl.*
    FROM public.fuel_dispensing_lines fdl
    WHERE fdl.order_id = p_order_id
    ORDER BY fdl.line_no ASC
  LOOP
    -- Validate consumer state at post time & update odometer
    IF v_line.consumer_id IS NOT NULL THEN
      SELECT * INTO v_cons FROM public.fuel_consumers WHERE id = v_line.consumer_id;
      IF NOT FOUND OR NOT v_cons.is_active THEN
        RAISE EXCEPTION 'المستهلك في السطر (%) موقوف أو غير موجود.', v_line.line_no;
      END IF;
      IF v_cons.meter_type <> 'no_meter' AND v_line.current_meter_reading IS NOT NULL THEN
        IF v_cons.last_meter_reading IS NOT NULL
           AND v_line.current_meter_reading < v_cons.last_meter_reading
           AND NOT v_line.is_meter_reset THEN
          RAISE EXCEPTION 'قراءة العداد الحالية للمستهلك (%) أصبحت أقل من آخر قراءة مسجلة (%) بعد ترحيل أمر آخر.',
            v_cons.name_ar, v_cons.last_meter_reading;
        END IF;

        PERFORM set_config('nizam.fuel_consumer_tx', 'authorized', true);
        UPDATE public.fuel_consumers
        SET last_meter_reading = v_line.current_meter_reading,
            last_dispensed_at = now()
        WHERE id = v_line.consumer_id;
        PERFORM set_config('nizam.fuel_consumer_tx', '', true);
      ELSE
        PERFORM set_config('nizam.fuel_consumer_tx', 'authorized', true);
        UPDATE public.fuel_consumers
        SET last_dispensed_at = now()
        WHERE id = v_line.consumer_id;
        PERFORM set_config('nizam.fuel_consumer_tx', '', true);
      END IF;
    END IF;

    INSERT INTO public.stock_issue_lines (
      issue_id, line_no, item_id, unit_id,
      requested_quantity, approved_quantity, issued_quantity, variant_label, notes
    )
    VALUES (
      v_stock_issue_id, v_line.line_no, v_rec.fuel_item_id, v_item.base_unit_id,
      v_line.dispensed_liters, v_line.dispensed_liters, v_line.dispensed_liters,
      NULL, 'المستلم: ' || v_line.recipient_name
    )
    RETURNING id INTO v_issue_line_id;

    v_running_after := v_running_before - v_line.dispensed_liters;

    INSERT INTO public.stock_movements (
      movement_number, item_id, warehouse_id, movement_type,
      document_type, document_id, source_line_id, document_number,
      unit_id, quantity, signed_quantity, unit_cost, total_cost,
      balance_before, balance_after, movement_date, created_by, created_by_name
    )
    VALUES (
      '', v_rec.fuel_item_id, v_tank_wh_id, 'issue_out',
      'stock_issue', v_stock_issue_id, v_issue_line_id, v_stock_issue_no,
      v_item.base_unit_id, v_line.dispensed_liters, -v_line.dispensed_liters, NULL, NULL,
      v_running_before, v_running_after, v_rec.dispense_date, v_actor.actor_id, v_actor.actor_name
    );

    v_running_before := v_running_after;
  END LOOP;

  -- Single warehouse_stock deduction (triggers trg_enforce_fuel_tank_stock_guard)
  UPDATE public.warehouse_stock
  SET quantity_on_hand = v_running_after,
      last_movement_at = now()
  WHERE warehouse_id = v_tank_wh_id AND item_id = v_rec.fuel_item_id;

  UPDATE public.stock_issues
  SET status = 'posted',
      posted_by = v_actor.actor_id,
      posted_at = now()
  WHERE id = v_stock_issue_id;

  PERFORM set_config('nizam.stock_tx', '', true);
  PERFORM set_config('nizam.issue_workflow', '', true);

  -- Update pump meter reading & append immutable pump history
  PERFORM set_config('nizam.fuel_meter_tx', 'authorized', true);
  UPDATE public.fuel_tanks
  SET pump_meter_reading = v_rec.pump_meter_after
  WHERE id = v_rec.fuel_tank_id;

  INSERT INTO public.fuel_pump_meter_history (
    fuel_tank_id, dispensing_order_id, event_type,
    reading_before, reading_after, delta_liters, reason,
    recorded_by, recorded_by_name
  )
  VALUES (
    v_rec.fuel_tank_id, v_rec.id,
    CASE WHEN v_rec.is_pump_meter_reset THEN 'meter_reset' ELSE 'dispense_post' END,
    v_rec.pump_meter_before, v_rec.pump_meter_after, v_sum_dispensed,
    CASE WHEN v_rec.is_pump_meter_reset THEN v_rec.pump_reset_reason ELSE 'صرف أمر محروقات ' || v_rec.order_number END,
    v_actor.actor_id, v_actor.actor_name
  );
  PERFORM set_config('nizam.fuel_meter_tx', '', true);

  PERFORM set_config('nizam.fuel_workflow', 'workflow_authorized', true);
  UPDATE public.fuel_dispensing_orders
  SET status = 'posted',
      linked_stock_issue_id = v_stock_issue_id,
      posted_by = v_actor.actor_id,
      posted_at = now()
  WHERE id = p_order_id;
  PERFORM set_config('nizam.fuel_workflow', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'fuel_dispensing.post', 'fuel_dispensing_orders', p_order_id, 'fuel',
    jsonb_build_object(
      'order_number', v_rec.order_number,
      'linked_stock_issue_id', v_stock_issue_id,
      'linked_stock_issue_number', v_stock_issue_no,
      'total_liters', v_sum_dispensed,
      'balance_before', v_ws_before,
      'balance_after', v_running_after,
      'pump_meter_before', v_rec.pump_meter_before,
      'pump_meter_after', v_rec.pump_meter_after,
      'notes', NULLIF(TRIM(COALESCE(p_notes, '')), '')
    )
  );

  RETURN v_stock_issue_id;
END;
$$;

-- 4.6 Physical Dip Logs & Optional Stock Count Reconciliation RPCs
CREATE OR REPLACE FUNCTION public.record_fuel_tank_dip_log(
  p_dip_date DATE,
  p_fuel_tank_id UUID,
  p_dip_height_cm NUMERIC DEFAULT NULL,
  p_measured_liters NUMERIC DEFAULT NULL,
  p_variance_reason TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_tank RECORD;
  v_book_bal NUMERIC(18, 4);
  v_variance NUMERIC(18, 4);
  v_reason TEXT;
  v_dip_id UUID;
  v_dip_no TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.dip_logs.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية تسجيل قراءات القياس الفعلي للخزانات.';
  END IF;
  IF p_dip_date IS NULL OR p_measured_liters IS NULL OR p_measured_liters < 0 THEN
    RAISE EXCEPTION 'تاريخ القياس والكمية المقاسة الفعلية باللتر حقول مطلوبة.';
  END IF;

  SELECT * INTO v_tank FROM public.fuel_tanks WHERE id = p_fuel_tank_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'خزان الوقود غير موجود.';
  END IF;

  SELECT COALESCE(ws.quantity_on_hand, 0) INTO v_book_bal
  FROM public.warehouse_stock ws
  WHERE ws.warehouse_id = v_tank.warehouse_id AND ws.item_id = v_tank.fuel_item_id;
  v_book_bal := COALESCE(v_book_bal, 0);

  v_variance := p_measured_liters - v_book_bal;
  v_reason := NULLIF(TRIM(COALESCE(p_variance_reason, '')), '');
  IF ABS(v_variance) > 0.01 AND v_reason IS NULL THEN
    RAISE EXCEPTION 'يوجد فرق (% لتر) بين القياس الفعلي والرصيد الدفتري؛ يجب توضيح سبب الفرق.', v_variance;
  END IF;

  PERFORM set_config('nizam.fuel_dip_tx', 'authorized', true);
  INSERT INTO public.fuel_tank_dip_logs (
    dip_number, dip_date, fuel_tank_id, dip_height_cm,
    measured_liters, book_balance_liters, variance_liters, variance_reason,
    recorded_by, recorded_by_name, notes
  )
  VALUES (
    '', p_dip_date, p_fuel_tank_id, p_dip_height_cm,
    p_measured_liters, v_book_bal, v_variance, v_reason,
    v_actor.actor_id, v_actor.actor_name,
    NULLIF(TRIM(COALESCE(p_notes, '')), '')
  )
  RETURNING id, dip_number INTO v_dip_id, v_dip_no;

  UPDATE public.fuel_tanks
  SET last_dip_liters = p_measured_liters,
      last_dip_at = now()
  WHERE id = p_fuel_tank_id;
  PERFORM set_config('nizam.fuel_dip_tx', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'fuel_dip_log.create', 'fuel_tank_dip_logs', v_dip_id, 'fuel',
    jsonb_build_object(
      'dip_number', v_dip_no,
      'tank_id', p_fuel_tank_id,
      'measured_liters', p_measured_liters,
      'book_balance_liters', v_book_bal,
      'variance_liters', v_variance
    )
  );

  RETURN v_dip_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_stock_count_from_fuel_dip_log(p_dip_log_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_dip RECORD;
  v_tank RECORD;
  v_item RECORD;
  v_ws RECORD;
  v_sys_qty NUMERIC(18, 4);
  v_mov_cnt BIGINT;
  v_count_id UUID;
  v_count_no TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.inv_require_active_actor();
  IF NOT public.has_permission('fuel.dip_logs.reconcile')
     OR NOT public.has_permission('inventory.counts.create') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إنشاء محضر جرد وتسوية من قياس الخزان.';
  END IF;

  SELECT * INTO v_dip FROM public.fuel_tank_dip_logs WHERE id = p_dip_log_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'سجل قياس عمق الخزان غير موجود.';
  END IF;
  IF v_dip.linked_stock_count_id IS NOT NULL THEN
    RAISE EXCEPTION 'تم إنشاء محضر جرد وتسوية مرتبط بهذا القياس مسبقاً.';
  END IF;
  IF v_dip.variance_liters = 0 THEN
    RAISE EXCEPTION 'لا يوجد فرق بين القياس الفعلي والرصيد الدفتري يستدعي التسوية.';
  END IF;

  SELECT * INTO v_tank FROM public.fuel_tanks WHERE id = v_dip.fuel_tank_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'خزان الوقود غير موجود.';
  END IF;
  IF v_dip.measured_liters > v_tank.capacity_liters THEN
    RAISE EXCEPTION 'الكمية المقاسة (% لتر) تتجاوز سعة الخزان القصوى (% لتر).',
      v_dip.measured_liters, v_tank.capacity_liters;
  END IF;

  SELECT id, base_unit_id INTO v_item FROM public.items WHERE id = v_tank.fuel_item_id;

  SELECT quantity_on_hand, last_movement_at INTO v_ws
  FROM public.warehouse_stock
  WHERE warehouse_id = v_tank.warehouse_id AND item_id = v_tank.fuel_item_id;
  v_sys_qty := COALESCE(v_ws.quantity_on_hand, 0);

  SELECT COUNT(*) INTO v_mov_cnt
  FROM public.stock_movements
  WHERE warehouse_id = v_tank.warehouse_id AND item_id = v_tank.fuel_item_id;

  PERFORM set_config('nizam.count_workflow', 'create_authorized', true);
  INSERT INTO public.stock_counts (
    count_number, warehouse_id, count_start_date, counted_by, counted_by_name,
    status, notes, created_by, created_by_name
  )
  VALUES (
    '', v_tank.warehouse_id, v_dip.dip_date, v_actor.actor_id, v_actor.actor_name,
    'in_progress',
    'محضر جرد وتسوية ناتج عن قياس العمق الفعلي رقم ' || v_dip.dip_number || ' للخزان ' || v_tank.name_ar,
    v_actor.actor_id, v_actor.actor_name
  )
  RETURNING id, count_number INTO v_count_id, v_count_no;
  PERFORM set_config('nizam.count_workflow', '', true);

  PERFORM set_config('nizam.count_workflow', 'snapshot_authorized', true);
  INSERT INTO public.stock_count_lines (
    count_id, line_no, item_id, unit_id, system_quantity, counted_quantity,
    variance_reason, notes, snapshot_taken_at, snapshot_movement_at, snapshot_movement_count
  )
  VALUES (
    v_count_id, 1, v_tank.fuel_item_id, v_item.base_unit_id,
    v_sys_qty, v_dip.measured_liters,
    COALESCE(v_dip.variance_reason, 'فرق قياس فعلي عبر قياس العمق رقم ' || v_dip.dip_number),
    v_dip.notes, now(), v_ws.last_movement_at, v_mov_cnt
  );
  PERFORM set_config('nizam.count_workflow', '', true);

  PERFORM set_config('nizam.fuel_dip_tx', 'authorized', true);
  UPDATE public.fuel_tank_dip_logs
  SET linked_stock_count_id = v_count_id
  WHERE id = p_dip_log_id;
  PERFORM set_config('nizam.fuel_dip_tx', '', true);

  INSERT INTO public.audit_logs (
    actor_id, actor_name, actor_role, action, entity_type, entity_id, department_code, details
  )
  VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.role_code,
    'fuel_dip_log.create_stock_count', 'fuel_tank_dip_logs', p_dip_log_id, 'fuel',
    jsonb_build_object(
      'dip_number', v_dip.dip_number,
      'stock_count_id', v_count_id,
      'stock_count_number', v_count_no
    )
  );

  RETURN v_count_id;
END;
$$;

-- ============================================================================
-- 5. Query & Analytical Reporting RPCs (DB-Level Cost Masking for Non-Cost Roles)
-- ============================================================================

-- 5.1 Live Tank Status, Fill %, Reserve & Alerts
CREATE OR REPLACE FUNCTION public.get_fuel_tank_status_and_alerts()
RETURNS TABLE (
  tank_id UUID,
  tank_code TEXT,
  tank_name_ar TEXT,
  warehouse_id UUID,
  warehouse_code TEXT,
  fuel_item_id UUID,
  fuel_item_code TEXT,
  fuel_item_name_ar TEXT,
  tank_kind TEXT,
  capacity_liters NUMERIC(18, 4),
  current_liters NUMERIC(18, 4),
  fill_percent NUMERIC(6, 2),
  safety_reserve_liters NUMERIC(18, 4),
  warning_level_liters NUMERIC(18, 4),
  critical_alert_liters NUMERIC(18, 4),
  usable_liters_above_reserve NUMERIC(18, 4),
  pump_meter_reading NUMERIC(18, 4),
  last_dip_liters NUMERIC(18, 4),
  last_dip_at TIMESTAMPTZ,
  alert_status TEXT,
  is_active BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT (
    public.has_permission('fuel.view')
    OR public.has_permission('dashboard.view')
    OR public.is_admin()
  ) THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على حالة خزانات المحروقات.';
  END IF;

  RETURN QUERY
  SELECT
    ft.id,
    ft.tank_code,
    ft.name_ar,
    ft.warehouse_id,
    w.code,
    ft.fuel_item_id,
    i.code,
    i.name_ar,
    ft.tank_kind,
    ft.capacity_liters,
    COALESCE(ws.quantity_on_hand, 0)::NUMERIC(18, 4),
    ROUND(
      CASE WHEN ft.capacity_liters > 0
           THEN LEAST(GREATEST((COALESCE(ws.quantity_on_hand, 0) / ft.capacity_liters) * 100.0, 0), 100)
           ELSE 0
      END, 2
    )::NUMERIC(6, 2),
    ft.safety_reserve_liters,
    ft.warning_level_liters,
    ft.critical_alert_liters,
    GREATEST(COALESCE(ws.quantity_on_hand, 0) - ft.safety_reserve_liters, 0)::NUMERIC(18, 4),
    ft.pump_meter_reading,
    ft.last_dip_liters,
    ft.last_dip_at,
    CASE
      WHEN COALESCE(ws.quantity_on_hand, 0) <= ft.safety_reserve_liters AND ft.safety_reserve_liters > 0 THEN 'reserve_reached'
      WHEN COALESCE(ws.quantity_on_hand, 0) <= ft.critical_alert_liters THEN 'critical'
      WHEN COALESCE(ws.quantity_on_hand, 0) <= ft.warning_level_liters THEN 'warning'
      ELSE 'healthy'
    END::TEXT,
    ft.is_active
  FROM public.fuel_tanks ft
  JOIN public.warehouses w ON w.id = ft.warehouse_id
  JOIN public.items i ON i.id = ft.fuel_item_id
  LEFT JOIN public.warehouse_stock ws
    ON ws.warehouse_id = ft.warehouse_id AND ws.item_id = ft.fuel_item_id
  ORDER BY ft.tank_code ASC;
END;
$$;

-- 5.2 Tanker Receipts List with DB-Level Cost Masking
CREATE OR REPLACE FUNCTION public.list_fuel_tanker_receipts_with_costs(p_status TEXT DEFAULT NULL)
RETURNS TABLE (
  id UUID,
  receipt_number TEXT,
  receipt_date DATE,
  fuel_tank_id UUID,
  tank_code TEXT,
  tank_name_ar TEXT,
  fuel_item_id UUID,
  fuel_item_name_ar TEXT,
  supplier_name TEXT,
  tanker_plate_no TEXT,
  driver_name TEXT,
  seal_number TEXT,
  delivery_note_no TEXT,
  quantity_liters NUMERIC(18, 4),
  dip_before_liters NUMERIC(18, 4),
  dip_after_liters NUMERIC(18, 4),
  density_reading NUMERIC(10, 4),
  temperature_c NUMERIC(6, 2),
  notes TEXT,
  status TEXT,
  linked_stock_receipt_id UUID,
  linked_stock_receipt_number TEXT,
  created_by UUID,
  created_by_name TEXT,
  approved_by_name TEXT,
  rejection_reason TEXT,
  posted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ,
  unit_cost NUMERIC(18, 4),
  total_cost NUMERIC(18, 4),
  supplier_invoice_no TEXT,
  cost_notes TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_can_view_costs BOOLEAN;
BEGIN
  IF NOT (public.has_permission('fuel.tanker_receipts.view') OR public.is_admin()) THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على محاضر استلام صهاريج الوقود.';
  END IF;

  v_can_view_costs := public.has_permission('fuel.costs.view') OR public.is_admin();

  RETURN QUERY
  SELECT
    ftr.id,
    ftr.receipt_number,
    ftr.receipt_date,
    ftr.fuel_tank_id,
    ft.tank_code,
    ft.name_ar,
    ftr.fuel_item_id,
    i.name_ar,
    ftr.supplier_name,
    ftr.tanker_plate_no,
    ftr.driver_name,
    ftr.seal_number,
    ftr.delivery_note_no,
    ftr.quantity_liters,
    ftr.dip_before_liters,
    ftr.dip_after_liters,
    ftr.density_reading,
    ftr.temperature_c,
    ftr.notes,
    ftr.status,
    ftr.linked_stock_receipt_id,
    sr.receipt_number,
    ftr.created_by,
    ftr.created_by_name,
    ftr.approved_by_name,
    ftr.rejection_reason,
    ftr.posted_at,
    ftr.created_at,
    CASE WHEN v_can_view_costs THEN frc.unit_cost ELSE NULL END,
    CASE WHEN v_can_view_costs THEN frc.total_cost ELSE NULL END,
    CASE WHEN v_can_view_costs THEN frc.supplier_invoice_no ELSE NULL END,
    CASE WHEN v_can_view_costs THEN frc.cost_notes ELSE NULL END
  FROM public.fuel_tanker_receipts ftr
  JOIN public.fuel_tanks ft ON ft.id = ftr.fuel_tank_id
  JOIN public.items i ON i.id = ftr.fuel_item_id
  LEFT JOIN public.stock_receipts sr ON sr.id = ftr.linked_stock_receipt_id
  LEFT JOIN public.fuel_tanker_receipt_costs frc ON frc.tanker_receipt_id = ftr.id
  WHERE (p_status IS NULL OR p_status = 'all' OR ftr.status = p_status)
  ORDER BY ftr.receipt_date DESC, ftr.created_at DESC;
END;
$$;

-- 5.3 Tank Ledger Report (Opening + Inbound + Transfers + Dispensed + Adjustments + Closing + Cost if authorized)
CREATE OR REPLACE FUNCTION public.rpt_fuel_tank_ledger(
  p_tank_id UUID DEFAULT NULL,
  p_from_date DATE DEFAULT NULL,
  p_to_date DATE DEFAULT NULL
)
RETURNS TABLE (
  tank_id UUID,
  tank_code TEXT,
  tank_name_ar TEXT,
  fuel_item_name_ar TEXT,
  opening_liters NUMERIC(18, 4),
  receipts_in_liters NUMERIC(18, 4),
  transfers_in_liters NUMERIC(18, 4),
  dispensed_out_liters NUMERIC(18, 4),
  transfers_out_liters NUMERIC(18, 4),
  net_adjustments_liters NUMERIC(18, 4),
  closing_liters NUMERIC(18, 4),
  tanker_receipts_cost NUMERIC(18, 4)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_can_view_costs BOOLEAN;
BEGIN
  IF NOT (public.has_permission('fuel.reports.view') OR public.is_admin()) THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على تقارير حركة خزانات المحروقات.';
  END IF;

  v_can_view_costs := public.has_permission('fuel.costs.view') OR public.is_admin();

  RETURN QUERY
  WITH tank_scope AS (
    SELECT
      ft.id AS t_id,
      ft.tank_code AS t_code,
      ft.name_ar AS t_name_ar,
      ft.warehouse_id AS t_wh_id,
      ft.fuel_item_id AS t_item_id,
      i.name_ar AS t_item_name_ar
    FROM public.fuel_tanks ft
    JOIN public.items i ON i.id = ft.fuel_item_id
    WHERE (p_tank_id IS NULL OR ft.id = p_tank_id)
  ),
  mov_agg AS (
    SELECT
      ts.t_id,
      COALESCE(SUM(sm.signed_quantity) FILTER (WHERE p_from_date IS NOT NULL AND sm.movement_date < p_from_date), 0) AS open_l,
      COALESCE(SUM(sm.quantity) FILTER (
        WHERE sm.movement_type = 'receipt_in'
          AND (p_from_date IS NULL OR sm.movement_date >= p_from_date)
          AND (p_to_date IS NULL OR sm.movement_date <= p_to_date)
      ), 0) AS rcv_l,
      COALESCE(SUM(sm.quantity) FILTER (
        WHERE sm.movement_type = 'transfer_in'
          AND (p_from_date IS NULL OR sm.movement_date >= p_from_date)
          AND (p_to_date IS NULL OR sm.movement_date <= p_to_date)
      ), 0) AS trf_in_l,
      COALESCE(SUM(sm.quantity) FILTER (
        WHERE sm.movement_type = 'issue_out'
          AND (p_from_date IS NULL OR sm.movement_date >= p_from_date)
          AND (p_to_date IS NULL OR sm.movement_date <= p_to_date)
      ), 0) AS iss_l,
      COALESCE(SUM(sm.quantity) FILTER (
        WHERE sm.movement_type = 'transfer_out'
          AND (p_from_date IS NULL OR sm.movement_date >= p_from_date)
          AND (p_to_date IS NULL OR sm.movement_date <= p_to_date)
      ), 0) AS trf_out_l,
      COALESCE(SUM(sm.signed_quantity) FILTER (
        WHERE sm.movement_type IN ('adjustment_in', 'adjustment_out', 'return_in')
          AND (p_from_date IS NULL OR sm.movement_date >= p_from_date)
          AND (p_to_date IS NULL OR sm.movement_date <= p_to_date)
      ), 0) AS adj_l
    FROM tank_scope ts
    LEFT JOIN public.stock_movements sm
      ON sm.warehouse_id = ts.t_wh_id AND sm.item_id = ts.t_item_id
    GROUP BY ts.t_id
  ),
  cost_agg AS (
    SELECT
      ftr.fuel_tank_id AS c_tank_id,
      SUM(frc.total_cost) AS sum_cost
    FROM public.fuel_tanker_receipts ftr
    JOIN public.fuel_tanker_receipt_costs frc ON frc.tanker_receipt_id = ftr.id
    WHERE ftr.status = 'posted'
      AND frc.total_cost IS NOT NULL
      AND (p_from_date IS NULL OR ftr.receipt_date >= p_from_date)
      AND (p_to_date IS NULL OR ftr.receipt_date <= p_to_date)
    GROUP BY ftr.fuel_tank_id
  )
  SELECT
    ts.t_id,
    ts.t_code,
    ts.t_name_ar,
    ts.t_item_name_ar,
    ma.open_l::NUMERIC(18, 4),
    ma.rcv_l::NUMERIC(18, 4),
    ma.trf_in_l::NUMERIC(18, 4),
    ma.iss_l::NUMERIC(18, 4),
    ma.trf_out_l::NUMERIC(18, 4),
    ma.adj_l::NUMERIC(18, 4),
    (ma.open_l + ma.rcv_l + ma.trf_in_l - ma.iss_l - ma.trf_out_l + ma.adj_l)::NUMERIC(18, 4),
    CASE WHEN v_can_view_costs THEN ca.sum_cost ELSE NULL END
  FROM tank_scope ts
  JOIN mov_agg ma ON ma.t_id = ts.t_id
  LEFT JOIN cost_agg ca ON ca.c_tank_id = ts.t_id
  ORDER BY ts.t_code ASC;
END;
$$;

-- 5.4 Fuel Consumer Analytics Report
CREATE OR REPLACE FUNCTION public.rpt_fuel_consumer_analytics(
  p_consumer_type TEXT DEFAULT NULL,
  p_from_date DATE DEFAULT NULL,
  p_to_date DATE DEFAULT NULL
)
RETURNS TABLE (
  consumer_id UUID,
  consumer_code TEXT,
  consumer_name_ar TEXT,
  consumer_type TEXT,
  fuel_item_name_ar TEXT,
  meter_type TEXT,
  fill_count BIGINT,
  total_liters_dispensed NUMERIC(18, 4),
  total_meter_delta NUMERIC(18, 4),
  avg_consumption_rate NUMERIC(18, 4),
  expected_consumption_rate NUMERIC(18, 4),
  anomaly_count BIGINT,
  estimated_cost NUMERIC(18, 4)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_can_view_costs BOOLEAN;
BEGIN
  IF NOT (public.has_permission('fuel.reports.view') OR public.is_admin()) THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على تقارير استهلاك الآليات والمولدات.';
  END IF;

  v_can_view_costs := public.has_permission('fuel.costs.view') OR public.is_admin();

  RETURN QUERY
  WITH latest_cost AS (
    SELECT DISTINCT ON (ftr.fuel_item_id)
      ftr.fuel_item_id AS lc_item_id,
      frc.unit_cost AS lc_unit_cost
    FROM public.fuel_tanker_receipts ftr
    JOIN public.fuel_tanker_receipt_costs frc ON frc.tanker_receipt_id = ftr.id
    WHERE ftr.status = 'posted' AND frc.unit_cost IS NOT NULL
    ORDER BY ftr.fuel_item_id, ftr.receipt_date DESC, ftr.posted_at DESC
  ),
  line_agg AS (
    SELECT
      fc.id AS fc_id,
      COUNT(fdl.id) AS cnt_fills,
      COALESCE(SUM(fdl.dispensed_liters), 0) AS sum_liters,
      COALESCE(SUM(fdl.meter_delta), 0) AS sum_delta,
      COUNT(fdl.id) FILTER (WHERE fdl.is_anomalous) AS cnt_anom
    FROM public.fuel_consumers fc
    LEFT JOIN public.fuel_dispensing_lines fdl ON fdl.consumer_id = fc.id
    LEFT JOIN public.fuel_dispensing_orders fdo
      ON fdo.id = fdl.order_id
      AND fdo.status = 'posted'
      AND (p_from_date IS NULL OR fdo.dispense_date >= p_from_date)
      AND (p_to_date IS NULL OR fdo.dispense_date <= p_to_date)
    WHERE (p_consumer_type IS NULL OR p_consumer_type = 'all' OR fc.consumer_type = p_consumer_type)
    GROUP BY fc.id
  )
  SELECT
    fc.id,
    fc.consumer_code,
    fc.name_ar,
    fc.consumer_type,
    i.name_ar,
    fc.meter_type,
    COALESCE((
      SELECT COUNT(*)
      FROM public.fuel_dispensing_lines fdl2
      JOIN public.fuel_dispensing_orders fdo2 ON fdo2.id = fdl2.order_id
      WHERE fdl2.consumer_id = fc.id
        AND fdo2.status = 'posted'
        AND (p_from_date IS NULL OR fdo2.dispense_date >= p_from_date)
        AND (p_to_date IS NULL OR fdo2.dispense_date <= p_to_date)
    ), 0)::BIGINT,
    COALESCE((
      SELECT SUM(fdl2.dispensed_liters)
      FROM public.fuel_dispensing_lines fdl2
      JOIN public.fuel_dispensing_orders fdo2 ON fdo2.id = fdl2.order_id
      WHERE fdl2.consumer_id = fc.id
        AND fdo2.status = 'posted'
        AND (p_from_date IS NULL OR fdo2.dispense_date >= p_from_date)
        AND (p_to_date IS NULL OR fdo2.dispense_date <= p_to_date)
    ), 0)::NUMERIC(18, 4),
    COALESCE((
      SELECT SUM(fdl2.meter_delta)
      FROM public.fuel_dispensing_lines fdl2
      JOIN public.fuel_dispensing_orders fdo2 ON fdo2.id = fdl2.order_id
      WHERE fdl2.consumer_id = fc.id
        AND fdo2.status = 'posted'
        AND (p_from_date IS NULL OR fdo2.dispense_date >= p_from_date)
        AND (p_to_date IS NULL OR fdo2.dispense_date <= p_to_date)
    ), 0)::NUMERIC(18, 4),
    (
      SELECT CASE
        WHEN COALESCE(SUM(fdl2.meter_delta), 0) > 0 AND fc.meter_type = 'odometer_km'
          THEN ROUND((SUM(fdl2.dispensed_liters) / SUM(fdl2.meter_delta)) * 100.0, 4)
        WHEN COALESCE(SUM(fdl2.meter_delta), 0) > 0
          THEN ROUND((SUM(fdl2.dispensed_liters) / SUM(fdl2.meter_delta)), 4)
        ELSE NULL
      END
      FROM public.fuel_dispensing_lines fdl2
      JOIN public.fuel_dispensing_orders fdo2 ON fdo2.id = fdl2.order_id
      WHERE fdl2.consumer_id = fc.id
        AND fdo2.status = 'posted'
        AND (p_from_date IS NULL OR fdo2.dispense_date >= p_from_date)
        AND (p_to_date IS NULL OR fdo2.dispense_date <= p_to_date)
    )::NUMERIC(18, 4),
    fc.expected_consumption_rate,
    COALESCE((
      SELECT COUNT(*)
      FROM public.fuel_dispensing_lines fdl2
      JOIN public.fuel_dispensing_orders fdo2 ON fdo2.id = fdl2.order_id
      WHERE fdl2.consumer_id = fc.id
        AND fdo2.status = 'posted'
        AND fdl2.is_anomalous = true
        AND (p_from_date IS NULL OR fdo2.dispense_date >= p_from_date)
        AND (p_to_date IS NULL OR fdo2.dispense_date <= p_to_date)
    ), 0)::BIGINT,
    CASE
      WHEN v_can_view_costs AND lc.lc_unit_cost IS NOT NULL THEN
        ROUND(COALESCE((
          SELECT SUM(fdl2.dispensed_liters)
          FROM public.fuel_dispensing_lines fdl2
          JOIN public.fuel_dispensing_orders fdo2 ON fdo2.id = fdl2.order_id
          WHERE fdl2.consumer_id = fc.id
            AND fdo2.status = 'posted'
            AND (p_from_date IS NULL OR fdo2.dispense_date >= p_from_date)
            AND (p_to_date IS NULL OR fdo2.dispense_date <= p_to_date)
        ), 0) * lc.lc_unit_cost, 4)
      ELSE NULL
    END
  FROM public.fuel_consumers fc
  JOIN public.items i ON i.id = fc.fuel_item_id
  LEFT JOIN latest_cost lc ON lc.lc_item_id = fc.fuel_item_id
  WHERE (p_consumer_type IS NULL OR p_consumer_type = 'all' OR fc.consumer_type = p_consumer_type)
  ORDER BY fc.consumer_code ASC;
END;
$$;

-- 5.5 Anomalous Fuel Consumption & Dip Variance Report
CREATE OR REPLACE FUNCTION public.rpt_fuel_anomalies(
  p_from_date DATE DEFAULT NULL,
  p_to_date DATE DEFAULT NULL
)
RETURNS TABLE (
  source_kind TEXT,
  doc_number TEXT,
  event_date DATE,
  subject_name_ar TEXT,
  metric_value NUMERIC(18, 4),
  expected_value NUMERIC(18, 4),
  reason_ar TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT (public.has_permission('fuel.reports.view') OR public.is_admin()) THEN
    RAISE EXCEPTION 'غير مصرح لك بالاطلاع على تقارير الشذوذ والانحرافات للمحروقات.';
  END IF;

  RETURN QUERY
  SELECT
    'consumption_anomaly'::TEXT,
    fdo.order_number,
    fdo.dispense_date,
    fc.name_ar || ' (' || fc.consumer_code || ')',
    fdl.actual_consumption_rate,
    fdl.expected_consumption_rate,
    COALESCE(fdl.anomaly_reason, 'تجاوز معدل الاستهلاك المتوقع')
  FROM public.fuel_dispensing_lines fdl
  JOIN public.fuel_dispensing_orders fdo ON fdo.id = fdl.order_id
  JOIN public.fuel_consumers fc ON fc.id = fdl.consumer_id
  WHERE fdo.status = 'posted'
    AND fdl.is_anomalous = true
    AND (p_from_date IS NULL OR fdo.dispense_date >= p_from_date)
    AND (p_to_date IS NULL OR fdo.dispense_date <= p_to_date)
  UNION ALL
  SELECT
    'dip_variance'::TEXT,
    dl.dip_number,
    dl.dip_date,
    ft.name_ar || ' (' || ft.tank_code || ')',
    dl.variance_liters,
    dl.book_balance_liters,
    COALESCE(dl.variance_reason, 'فرق بين القياس الفعلي والرصيد الدفتري')
  FROM public.fuel_tank_dip_logs dl
  JOIN public.fuel_tanks ft ON ft.id = dl.fuel_tank_id
  WHERE ABS(dl.variance_liters) > 0.01
    AND (p_from_date IS NULL OR dl.dip_date >= p_from_date)
    AND (p_to_date IS NULL OR dl.dip_date <= p_to_date)
  UNION ALL
  SELECT
    'pump_meter_reset'::TEXT,
    COALESCE(fdo.order_number, ft.tank_code),
    pmh.recorded_at::DATE,
    ft.name_ar || ' (' || ft.tank_code || ')',
    pmh.reading_after,
    pmh.reading_before,
    COALESCE(pmh.reason, 'تصفير عداد المضخة')
  FROM public.fuel_pump_meter_history pmh
  JOIN public.fuel_tanks ft ON ft.id = pmh.fuel_tank_id
  LEFT JOIN public.fuel_dispensing_orders fdo ON fdo.id = pmh.dispensing_order_id
  WHERE pmh.event_type = 'meter_reset'
    AND (p_from_date IS NULL OR pmh.recorded_at::DATE >= p_from_date)
    AND (p_to_date IS NULL OR pmh.recorded_at::DATE <= p_to_date)
  ORDER BY 3 DESC, 2 DESC;
END;
$$;

-- ============================================================================
-- 6. Row Level Security (RLS) & Explicit Least-Privilege Grants
-- ============================================================================
ALTER TABLE public.fuel_tanks                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fuel_consumers            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fuel_tanker_receipts      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fuel_tanker_receipt_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fuel_dispensing_orders    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fuel_dispensing_lines     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fuel_pump_meter_history   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fuel_tank_dip_logs        ENABLE ROW LEVEL SECURITY;

-- Fuel Tanks
DROP POLICY IF EXISTS "Fuel viewers read fuel tanks" ON public.fuel_tanks;
CREATE POLICY "Fuel viewers read fuel tanks" ON public.fuel_tanks
  FOR SELECT TO authenticated
  USING (public.has_permission('fuel.view') OR public.is_admin());

DROP POLICY IF EXISTS "Fuel managers manage fuel tanks" ON public.fuel_tanks;
CREATE POLICY "Fuel managers manage fuel tanks" ON public.fuel_tanks
  FOR ALL TO authenticated
  USING (public.has_permission('fuel.tanks.manage') OR public.is_admin())
  WITH CHECK (public.has_permission('fuel.tanks.manage') OR public.is_admin());

-- Fuel Consumers
DROP POLICY IF EXISTS "Fuel viewers read fuel consumers" ON public.fuel_consumers;
CREATE POLICY "Fuel viewers read fuel consumers" ON public.fuel_consumers
  FOR SELECT TO authenticated
  USING (public.has_permission('fuel.view') OR public.is_admin());

DROP POLICY IF EXISTS "Fuel managers manage fuel consumers" ON public.fuel_consumers;
CREATE POLICY "Fuel managers manage fuel consumers" ON public.fuel_consumers
  FOR ALL TO authenticated
  USING (public.has_permission('fuel.consumers.manage') OR public.is_admin())
  WITH CHECK (public.has_permission('fuel.consumers.manage') OR public.is_admin());

-- Tanker Receipts
DROP POLICY IF EXISTS "Tanker viewers read receipts" ON public.fuel_tanker_receipts;
CREATE POLICY "Tanker viewers read receipts" ON public.fuel_tanker_receipts
  FOR SELECT TO authenticated
  USING (public.has_permission('fuel.tanker_receipts.view') OR public.is_admin());

DROP POLICY IF EXISTS "Creators insert draft tanker receipts" ON public.fuel_tanker_receipts;
CREATE POLICY "Creators insert draft tanker receipts" ON public.fuel_tanker_receipts
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_permission('fuel.tanker_receipts.create')
    AND created_by = auth.uid()
    AND status = 'draft'
  );

DROP POLICY IF EXISTS "Creators update draft tanker receipts" ON public.fuel_tanker_receipts;
CREATE POLICY "Creators update draft tanker receipts" ON public.fuel_tanker_receipts
  FOR UPDATE TO authenticated
  USING (
    status IN ('draft', 'rejected')
    AND (created_by = auth.uid() OR public.is_admin())
    AND public.has_permission('fuel.tanker_receipts.create')
  )
  WITH CHECK (
    status IN ('draft', 'rejected')
    AND (created_by = auth.uid() OR public.is_admin())
    AND public.has_permission('fuel.tanker_receipts.create')
  );

DROP POLICY IF EXISTS "Creators delete draft tanker receipts" ON public.fuel_tanker_receipts;
CREATE POLICY "Creators delete draft tanker receipts" ON public.fuel_tanker_receipts
  FOR DELETE TO authenticated
  USING (
    status = 'draft'
    AND (created_by = auth.uid() OR public.is_admin())
    AND public.has_permission('fuel.tanker_receipts.create')
  );

-- Tanker Receipt Costs (STRICT DB-Level Isolation: ONLY fuel.costs.view / fuel.costs.manage / admin)
DROP POLICY IF EXISTS "Cost viewers read tanker costs" ON public.fuel_tanker_receipt_costs;
CREATE POLICY "Cost viewers read tanker costs" ON public.fuel_tanker_receipt_costs
  FOR SELECT TO authenticated
  USING (public.has_permission('fuel.costs.view') OR public.is_admin());

DROP POLICY IF EXISTS "Cost managers write tanker costs" ON public.fuel_tanker_receipt_costs;
CREATE POLICY "Cost managers write tanker costs" ON public.fuel_tanker_receipt_costs
  FOR ALL TO authenticated
  USING (public.has_permission('fuel.costs.manage') OR public.is_admin())
  WITH CHECK (public.has_permission('fuel.costs.manage') OR public.is_admin());

-- Dispensing Orders & Lines
DROP POLICY IF EXISTS "Dispensing viewers read orders" ON public.fuel_dispensing_orders;
CREATE POLICY "Dispensing viewers read orders" ON public.fuel_dispensing_orders
  FOR SELECT TO authenticated
  USING (public.has_permission('fuel.dispensing.view') OR public.is_admin());

DROP POLICY IF EXISTS "Creators insert draft dispensing orders" ON public.fuel_dispensing_orders;
CREATE POLICY "Creators insert draft dispensing orders" ON public.fuel_dispensing_orders
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_permission('fuel.dispensing.create')
    AND created_by = auth.uid()
    AND status = 'draft'
  );

DROP POLICY IF EXISTS "Creators update draft dispensing orders" ON public.fuel_dispensing_orders;
CREATE POLICY "Creators update draft dispensing orders" ON public.fuel_dispensing_orders
  FOR UPDATE TO authenticated
  USING (
    status IN ('draft', 'rejected')
    AND (created_by = auth.uid() OR public.is_admin())
    AND public.has_permission('fuel.dispensing.create')
  )
  WITH CHECK (
    status IN ('draft', 'rejected')
    AND (created_by = auth.uid() OR public.is_admin())
    AND public.has_permission('fuel.dispensing.create')
  );

DROP POLICY IF EXISTS "Creators delete draft dispensing orders" ON public.fuel_dispensing_orders;
CREATE POLICY "Creators delete draft dispensing orders" ON public.fuel_dispensing_orders
  FOR DELETE TO authenticated
  USING (
    status = 'draft'
    AND (created_by = auth.uid() OR public.is_admin())
    AND public.has_permission('fuel.dispensing.create')
  );

DROP POLICY IF EXISTS "Dispensing viewers read lines" ON public.fuel_dispensing_lines;
CREATE POLICY "Dispensing viewers read lines" ON public.fuel_dispensing_lines
  FOR SELECT TO authenticated
  USING (public.has_permission('fuel.dispensing.view') OR public.is_admin());

DROP POLICY IF EXISTS "Creators manage draft dispensing lines" ON public.fuel_dispensing_lines;
CREATE POLICY "Creators manage draft dispensing lines" ON public.fuel_dispensing_lines
  FOR ALL TO authenticated
  USING (
    public.has_permission('fuel.dispensing.create')
    AND EXISTS (
      SELECT 1 FROM public.fuel_dispensing_orders fdo
      WHERE fdo.id = order_id AND fdo.status IN ('draft', 'rejected') AND (fdo.created_by = auth.uid() OR public.is_admin())
    )
  )
  WITH CHECK (
    public.has_permission('fuel.dispensing.create')
    AND EXISTS (
      SELECT 1 FROM public.fuel_dispensing_orders fdo
      WHERE fdo.id = order_id AND fdo.status IN ('draft', 'rejected') AND (fdo.created_by = auth.uid() OR public.is_admin())
    )
  );

-- Pump Meter History (Read-only via RLS)
DROP POLICY IF EXISTS "Fuel viewers read pump meter history" ON public.fuel_pump_meter_history;
CREATE POLICY "Fuel viewers read pump meter history" ON public.fuel_pump_meter_history
  FOR SELECT TO authenticated
  USING (public.has_permission('fuel.view') OR public.has_permission('fuel.dispensing.view') OR public.is_admin());

-- Dip Logs (Read-only via RLS; inserts/reconcile-links exclusively via SECURITY DEFINER RPCs)
DROP POLICY IF EXISTS "Dip log viewers read dip logs" ON public.fuel_tank_dip_logs;
CREATE POLICY "Dip log viewers read dip logs" ON public.fuel_tank_dip_logs
  FOR SELECT TO authenticated
  USING (public.has_permission('fuel.dip_logs.view') OR public.is_admin());

-- Explicit Grants (Lock down PUBLIC and anon completely)
REVOKE ALL ON TABLE
  public.fuel_tanks,
  public.fuel_consumers,
  public.fuel_tanker_receipts,
  public.fuel_tanker_receipt_costs,
  public.fuel_dispensing_orders,
  public.fuel_dispensing_lines,
  public.fuel_pump_meter_history,
  public.fuel_tank_dip_logs
FROM PUBLIC, anon;

REVOKE ALL ON SEQUENCE
  public.fuel_tanker_receipt_number_seq,
  public.fuel_dispensing_number_seq,
  public.fuel_dip_log_number_seq
FROM PUBLIC, anon;

GRANT USAGE, SELECT ON SEQUENCE
  public.fuel_tanker_receipt_number_seq,
  public.fuel_dispensing_number_seq,
  public.fuel_dip_log_number_seq
TO authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.fuel_tanks,
  public.fuel_consumers,
  public.fuel_tanker_receipts,
  public.fuel_tanker_receipt_costs,
  public.fuel_dispensing_orders,
  public.fuel_dispensing_lines
TO authenticated, service_role;

GRANT SELECT ON TABLE
  public.fuel_pump_meter_history,
  public.fuel_tank_dip_logs
TO authenticated, service_role;

-- Explicit RPC Grants
REVOKE ALL ON FUNCTION public.get_fuel_workflow_readiness() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_fuel_tank(UUID, UUID, TEXT, TEXT, UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_fuel_consumer(UUID, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.transfer_between_fuel_tanks(DATE, UUID, UUID, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_draft_fuel_tanker_receipt(DATE, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_fuel_tanker_receipt(UUID, DATE, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_fuel_tanker_receipt_cost(UUID, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_fuel_tanker_receipt(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_fuel_tanker_receipt(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_fuel_tanker_receipt(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_fuel_tanker_receipt(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._build_fuel_dispensing_lines(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_draft_fuel_dispensing_order(DATE, UUID, TEXT, NUMERIC, NUMERIC, BOOLEAN, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_draft_fuel_dispensing_order(UUID, DATE, UUID, TEXT, NUMERIC, NUMERIC, BOOLEAN, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_fuel_dispensing_order(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_fuel_dispensing_order(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_fuel_dispensing_order(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_fuel_dispensing_order(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_fuel_tank_dip_log(DATE, UUID, NUMERIC, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_stock_count_from_fuel_dip_log(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_fuel_tank_status_and_alerts() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_fuel_tanker_receipts_with_costs(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpt_fuel_tank_ledger(UUID, DATE, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpt_fuel_consumer_analytics(TEXT, DATE, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpt_fuel_anomalies(DATE, DATE) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_fuel_workflow_readiness() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_fuel_tank(UUID, UUID, TEXT, TEXT, UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_fuel_consumer(UUID, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, UUID, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.transfer_between_fuel_tanks(DATE, UUID, UUID, NUMERIC, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_draft_fuel_tanker_receipt(DATE, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, NUMERIC, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_fuel_tanker_receipt(UUID, DATE, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, NUMERIC, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_fuel_tanker_receipt_cost(UUID, NUMERIC, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_fuel_tanker_receipt(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_fuel_tanker_receipt(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_fuel_tanker_receipt(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_fuel_tanker_receipt(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_draft_fuel_dispensing_order(DATE, UUID, TEXT, NUMERIC, NUMERIC, BOOLEAN, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_draft_fuel_dispensing_order(UUID, DATE, UUID, TEXT, NUMERIC, NUMERIC, BOOLEAN, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_fuel_dispensing_order(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_fuel_dispensing_order(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_fuel_dispensing_order(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.post_fuel_dispensing_order(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_fuel_tank_dip_log(DATE, UUID, NUMERIC, NUMERIC, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_stock_count_from_fuel_dip_log(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_fuel_tank_status_and_alerts() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_fuel_tanker_receipts_with_costs(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpt_fuel_tank_ledger(UUID, DATE, DATE) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpt_fuel_consumer_analytics(TEXT, DATE, DATE) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpt_fuel_anomalies(DATE, DATE) TO authenticated, service_role;

COMMIT;
