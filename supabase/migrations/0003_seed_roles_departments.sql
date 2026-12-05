-- Nizam ERP - Migration 0003: Idempotent Seed for Roles, Permissions, and 8 Departments

-- 1. Seed 3 Core Roles
INSERT INTO public.roles (code, name_ar, description_ar, is_system)
VALUES
  ('admin', 'المدير العام', 'صلاحيات كاملة للاطلاع على جميع الأقسام وإدارة المستخدمين والصلاحيات واعتماد الطلبات ومراجعة سجل التدقيق.', true),
  ('accountant', 'مسؤول الحسابات', 'إدارة العمليات المحاسبية، مراجعة المصروفات والإيرادات، القيود والتقارير المالية، وطلبات الاعتماد المالي.', true),
  ('warehouse_manager', 'مسؤول المخازن', 'إدارة الأصناف والمستودعات، تسجيل الوارد والمنصرف والتحويلات والجرد، ومتابعة الأرصدة وطلبات الشراء والصرف.', true)
ON CONFLICT (code) DO UPDATE SET
  name_ar = EXCLUDED.name_ar,
  description_ar = EXCLUDED.description_ar;

-- 2. Seed 8 ERP Departments
INSERT INTO public.departments (code, name_ar, description_ar, sort_order)
VALUES
  ('general_admin', 'الإدارة العامة', 'الإشراف التنفيذي، القرارات الإدارية، ومتابعة الأداء المؤسسي العام.', 1),
  ('accounting', 'الحسابات', 'القيود اليومية، الخزينة والصندوق، المصروفات والإيرادات، والتقارير المالية.', 2),
  ('warehouses', 'المخازن', 'المستودعات الرئيسية والفرعية، حركة الأصناف، الجرد، والحدود الدنيا للمخزون.', 3),
  ('missions', 'المهمات', 'إدارة المهمات التشغيلية والعهد الميدانية وتكاليف التنفيذ.', 4),
  ('catering', 'التموين', 'تخطيط الإعاشة، وجبات التموين، ومخزون المواد الغذائية الجافة.', 5),
  ('housing', 'الإسكان', 'إدارة الوحدات السكنية، التسكين، الصيانة، ومرافق الإقامة.', 6),
  ('vegetables', 'الخضار', 'توريد وتوزيع الخضار والفواكه الطازجة وضبط الهدر اليومي.', 7),
  ('fuel', 'المحروقات', 'خزانات الوقود، منصرف الآليات، قراءات العدادات، والتنبيهات التشغيلية.', 8)
ON CONFLICT (code) DO UPDATE SET
  name_ar = EXCLUDED.name_ar,
  description_ar = EXCLUDED.description_ar,
  sort_order = EXCLUDED.sort_order;

-- 3. Seed Granular Permissions
INSERT INTO public.permissions (code, module, name_ar, description_ar)
VALUES
  ('dashboard.view', 'dashboard', 'عرض لوحة التحكم', 'الاطلاع على المؤشرات الرئيسية وملخص الأقسام.'),
  ('department.general_admin.view', 'general_admin', 'الاطلاع على الإدارة العامة', 'عرض بيانات قسم الإدارة العامة.'),
  ('department.accounting.view', 'accounting', 'الاطلاع على الحسابات', 'عرض السجلات والقيود والتقارير المحاسبية.'),
  ('department.accounting.manage', 'accounting', 'إدارة العمليات المحاسبية', 'إنشاء ومراجعة القيود والسندات المالية.'),
  ('department.warehouses.view', 'warehouses', 'الاطلاع على المخازن', 'عرض الأصناف والأرصدة وحركات المستودع.'),
  ('department.warehouses.manage', 'warehouses', 'إدارة المخازن والأصناف', 'تسجيل الوارد والمنصرف والتحويلات والجرد.'),
  ('department.missions.view', 'missions', 'الاطلاع على المهمات', 'عرض ملفات المهمات التشغيلية.'),
  ('department.catering.view', 'catering', 'الاطلاع على التموين', 'عرض بيانات قسم التموين والإعاشة.'),
  ('department.housing.view', 'housing', 'الاطلاع على الإسكان', 'عرض بيانات الوحدات السكنية والتسكين.'),
  ('department.vegetables.view', 'vegetables', 'الاطلاع على الخضار', 'عرض توريد وتوزيع الخضار الطازجة.'),
  ('department.fuel.view', 'fuel', 'الاطلاع على المحروقات', 'عرض أرصدة الوقود ومنصرف الآليات.'),
  ('approvals.request', 'approvals', 'إنشاء طلبات شراء وصرف', 'تقديم طلبات الاعتماد التشغيلي والمالي.'),
  ('approvals.decide', 'approvals', 'اعتماد أو رفض الطلبات', 'اتخاذ قرار الاعتماد النهائي للطلبات المعلقة.'),
  ('reports.view', 'reports', 'عرض التقارير', 'الاطلاع على التقارير المالية والتشغيلية.'),
  ('users.manage', 'users', 'إدارة المستخدمين والصلاحيات', 'إنشاء حسابات الموظفين وتعيين الأدوار والصلاحيات.'),
  ('audit.view', 'audit', 'متابعة سجل العمليات', 'عرض سجل التدقيق الأمني والتشغيلي الكامل.'),
  ('settings.manage', 'settings', 'إدارة إعدادات النظام', 'ضبط تفضيلات النظام والتكاملات.')
ON CONFLICT (code) DO UPDATE SET
  module = EXCLUDED.module,
  name_ar = EXCLUDED.name_ar,
  description_ar = EXCLUDED.description_ar;

-- 4. Map Permissions to Roles
WITH role_map AS (
  SELECT id, code FROM public.roles
),
perm_map AS (
  SELECT id, code FROM public.permissions
)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM role_map r
JOIN perm_map p ON (
  -- Admin gets all permissions
  (r.code = 'admin')
  OR
  -- Accountant permissions
  (r.code = 'accountant' AND p.code IN (
    'dashboard.view',
    'department.accounting.view',
    'department.accounting.manage',
    'department.general_admin.view',
    'approvals.request',
    'reports.view'
  ))
  OR
  -- Warehouse Manager permissions
  (r.code = 'warehouse_manager' AND p.code IN (
    'dashboard.view',
    'department.warehouses.view',
    'department.warehouses.manage',
    'department.catering.view',
    'department.vegetables.view',
    'department.fuel.view',
    'department.missions.view',
    'approvals.request',
    'reports.view'
  ))
)
ON CONFLICT (role_id, permission_id) DO NOTHING;
