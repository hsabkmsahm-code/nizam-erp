import {Edit3, FolderTree, Lock, Package, Plus, Ruler, Warehouse as WarehouseIcon} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {FilterTabs} from '@/src/components/ui/FilterTabs';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {DEPARTMENTS_CATALOG} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {erpDataService, type DirectoryRecipient} from '@/src/services/erpDataService';
import {inventoryService} from '@/src/services/inventoryService';
import type {
  DepartmentCode,
  InventoryItem,
  ItemCategory,
  MeasureUnit,
  Warehouse,
  WarehouseType,
} from '@/src/types/erp';

type CatalogTab = 'items' | 'warehouses' | 'categories' | 'units';

const WAREHOUSE_TYPE_LABELS: Record<WarehouseType, string> = {
  general: 'عام / مركزي',
  catering: 'تموين وإعاشة',
  missions: 'مهمات وتجهيزات',
  vegetables: 'خضار وطازج',
  fuel: 'محروقات',
  maintenance: 'صيانة وإسكان',
};

export function InventoryCatalogPage() {
  const {isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const canManageWarehouses = hasPermission('inventory.warehouses.manage');
  const canManageItems = hasPermission('inventory.items.manage');

  const [activeTab, setActiveTab] = useState<CatalogTab>('items');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [categories, setCategories] = useState<ItemCategory[]>([]);
  const [units, setUnits] = useState<MeasureUnit[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [directoryUsers, setDirectoryUsers] = useState<DirectoryRecipient[]>([]);

  // Filter states
  const [statusFilter, setStatusFilter] = useState('all');

  // Modals
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [whModalOpen, setWhModalOpen] = useState(false);
  const [editingWh, setEditingWh] = useState<Warehouse | null>(null);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<ItemCategory | null>(null);
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<MeasureUnit | null>(null);
  const [saving, setSaving] = useState(false);

  // Item Form State
  const [itemCode, setItemCode] = useState('');
  const [itemNameAr, setItemNameAr] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [itemCatId, setItemCatId] = useState('');
  const [itemUnitId, setItemUnitId] = useState('');
  const [itemMinStock, setItemMinStock] = useState('0');
  const [itemHasSize, setItemHasSize] = useState(false);
  const [itemHasVariant, setItemHasVariant] = useState(false);
  const [itemActive, setItemActive] = useState(true);

  // Warehouse Form State
  const [whCode, setWhCode] = useState('');
  const [whNameAr, setWhNameAr] = useState('');
  const [whType, setWhType] = useState<WarehouseType>('general');
  const [whParentId, setWhParentId] = useState('');
  const [whIsMain, setWhIsMain] = useState(false);
  const [whManagerId, setWhManagerId] = useState('');
  const [whLocationNotes, setWhLocationNotes] = useState('');
  const [whActive, setWhActive] = useState(true);

  // Category Form State
  const [catCode, setCatCode] = useState('');
  const [catNameAr, setCatNameAr] = useState('');
  const [catParentId, setCatParentId] = useState('');
  const [catDeptCode, setCatDeptCode] = useState<DepartmentCode | ''>('');
  const [catDesc, setCatDesc] = useState('');
  const [catActive, setCatActive] = useState(true);

  // Unit Form State
  const [unitCode, setUnitCode] = useState('');
  const [unitNameAr, setUnitNameAr] = useState('');
  const [unitSymbol, setUnitSymbol] = useState('');
  const [unitFractional, setUnitFractional] = useState(false);
  const [unitActive, setUnitActive] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [whs, cats, uns, itms, dir] = await Promise.all([
        inventoryService.fetchWarehouses(isDemoMode),
        inventoryService.fetchCategories(isDemoMode),
        inventoryService.fetchUnits(isDemoMode),
        inventoryService.fetchItems(isDemoMode),
        erpDataService.fetchMessageDirectory(isDemoMode).catch(() => []),
      ]);
      setWarehouses(whs);
      setCategories(cats);
      setUnits(uns);
      setItems(itms);
      setDirectoryUsers(dir);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات المستودعات ودليل الأصناف.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Open Modals
  const openCreateItem = () => {
    setEditingItem(null);
    setItemCode('');
    setItemNameAr('');
    setItemDesc('');
    setItemCatId(categories.find((c) => c.isActive)?.id || '');
    setItemUnitId(units.find((u) => u.isActive)?.id || '');
    setItemMinStock('0');
    setItemHasSize(false);
    setItemHasVariant(false);
    setItemActive(true);
    setItemModalOpen(true);
  };

  const openEditItem = (row: InventoryItem) => {
    setEditingItem(row);
    setItemCode(row.code);
    setItemNameAr(row.nameAr);
    setItemDesc(row.description || '');
    setItemCatId(row.categoryId);
    setItemUnitId(row.baseUnitId);
    setItemMinStock(String(row.minStockLevel));
    setItemHasSize(row.hasSize);
    setItemHasVariant(row.hasVariant);
    setItemActive(row.isActive);
    setItemModalOpen(true);
  };

  const openCreateWh = () => {
    setEditingWh(null);
    setWhCode('');
    setWhNameAr('');
    setWhType('general');
    setWhParentId('');
    setWhIsMain(false);
    setWhManagerId('');
    setWhLocationNotes('');
    setWhActive(true);
    setWhModalOpen(true);
  };

  const openEditWh = (row: Warehouse) => {
    setEditingWh(row);
    setWhCode(row.code);
    setWhNameAr(row.nameAr);
    setWhType(row.warehouseType);
    setWhParentId(row.parentId || '');
    setWhIsMain(row.isMain);
    setWhManagerId(row.managerId || '');
    setWhLocationNotes(row.locationNotes || '');
    setWhActive(row.isActive);
    setWhModalOpen(true);
  };

  const openCreateCat = () => {
    setEditingCat(null);
    setCatCode('');
    setCatNameAr('');
    setCatParentId('');
    setCatDeptCode('');
    setCatDesc('');
    setCatActive(true);
    setCatModalOpen(true);
  };

  const openEditCat = (row: ItemCategory) => {
    setEditingCat(row);
    setCatCode(row.code);
    setCatNameAr(row.nameAr);
    setCatParentId(row.parentId || '');
    setCatDeptCode(row.departmentCode || '');
    setCatDesc(row.descriptionAr || '');
    setCatActive(row.isActive);
    setCatModalOpen(true);
  };

  const openCreateUnit = () => {
    setEditingUnit(null);
    setUnitCode('');
    setUnitNameAr('');
    setUnitSymbol('');
    setUnitFractional(false);
    setUnitActive(true);
    setUnitModalOpen(true);
  };

  const openEditUnit = (row: MeasureUnit) => {
    setEditingUnit(row);
    setUnitCode(row.code);
    setUnitNameAr(row.nameAr);
    setUnitSymbol(row.symbol || '');
    setUnitFractional(row.allowFractional);
    setUnitActive(row.isActive);
    setUnitModalOpen(true);
  };

  // Submit Handlers
  const handleSaveItem = async (e: FormEvent) => {
    e.preventDefault();
    const minLevel = Number(itemMinStock);
    if (Number.isNaN(minLevel) || minLevel < 0) {
      pushToast({type: 'warning', title: 'الحد الأدنى للمخزون يجب أن يكون رقماً صفراً أو موجباً.'});
      return;
    }
    if (!itemCatId || !itemUnitId) {
      pushToast({type: 'warning', title: 'يرجى اختيار التصنيف ووحدة القياس الأساسية.'});
      return;
    }

    setSaving(true);
    try {
      const payload = {
        code: itemCode,
        nameAr: itemNameAr,
        description: itemDesc,
        categoryId: itemCatId,
        baseUnitId: itemUnitId,
        minStockLevel: minLevel,
        hasSize: itemHasSize,
        hasVariant: itemHasVariant,
        isActive: itemActive,
      };
      if (editingItem) {
        await inventoryService.updateItem(isDemoMode, editingItem.id, payload);
        pushToast({type: 'success', title: 'تم تحديث بطاقة الصنف بنجاح'});
      } else {
        await inventoryService.createItem(isDemoMode, payload);
        pushToast({type: 'success', title: 'تمت إضافة الصنف إلى الدليل'});
      }
      setItemModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ الصنف',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveWh = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: whCode,
        nameAr: whNameAr,
        warehouseType: whType,
        parentId: whParentId || null,
        isMain: whIsMain,
        managerId: whManagerId || null,
        locationNotes: whLocationNotes,
        isActive: whActive,
      };
      if (editingWh) {
        await inventoryService.updateWarehouse(isDemoMode, editingWh.id, payload);
        pushToast({type: 'success', title: 'تم تحديث بيانات المستودع'});
      } else {
        await inventoryService.createWarehouse(isDemoMode, payload);
        pushToast({type: 'success', title: 'تم إنشاء المستودع بنجاح'});
      }
      setWhModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ المستودع',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCat = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: catCode,
        nameAr: catNameAr,
        parentId: catParentId || null,
        departmentCode: catDeptCode,
        descriptionAr: catDesc,
        isActive: catActive,
      };
      if (editingCat) {
        await inventoryService.updateCategory(isDemoMode, editingCat.id, payload);
        pushToast({type: 'success', title: 'تم تحديث التصنيف'});
      } else {
        await inventoryService.createCategory(isDemoMode, payload);
        pushToast({type: 'success', title: 'تم إنشاء التصنيف بنجاح'});
      }
      setCatModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ التصنيف',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveUnit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: unitCode,
        nameAr: unitNameAr,
        symbol: unitSymbol,
        allowFractional: unitFractional,
        isActive: unitActive,
      };
      if (editingUnit) {
        await inventoryService.updateUnit(isDemoMode, editingUnit.id, payload);
        pushToast({type: 'success', title: 'تم تحديث وحدة القياس'});
      } else {
        await inventoryService.createUnit(isDemoMode, payload);
        pushToast({type: 'success', title: 'تمت إضافة وحدة القياس'});
      }
      setUnitModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ وحدة القياس',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const filterActiveStatus = <T extends {isActive: boolean}>(list: T[]) => {
    if (statusFilter === 'active') return list.filter((r) => r.isActive);
    if (statusFilter === 'inactive') return list.filter((r) => !r.isActive);
    return list;
  };

  const filteredItems = useMemo(() => filterActiveStatus(items), [items, statusFilter]);
  const filteredWarehouses = useMemo(() => filterActiveStatus(warehouses), [warehouses, statusFilter]);
  const filteredCategories = useMemo(() => filterActiveStatus(categories), [categories, statusFilter]);
  const filteredUnits = useMemo(() => filterActiveStatus(units), [units, statusFilter]);

  const itemColumns: DataTableColumn<InventoryItem>[] = [
    {
      key: 'code',
      header: 'رمز الصنف',
      sortable: true,
      sortValue: (r) => r.code,
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">{r.code}</span>
      ),
    },
    {
      key: 'nameAr',
      header: 'اسم الصنف',
      sortable: true,
      sortValue: (r) => r.nameAr,
      render: (r) => (
        <div>
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{r.nameAr}</p>
          {(r.hasSize || r.hasVariant) ? (
            <p className="text-[11px] text-teal-700 dark:text-teal-400">
              {[r.hasSize ? 'يدعم المقاسات' : '', r.hasVariant ? 'يدعم الأنواع' : ''].filter(Boolean).join(' · ')}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'category',
      header: 'التصنيف',
      render: (r) => <span className="text-xs text-slate-700 dark:text-slate-300">{r.categoryNameAr}</span>,
    },
    {
      key: 'unit',
      header: 'الوحدة الأساسية',
      render: (r) => (
        <span className="text-xs text-slate-700 dark:text-slate-300">
          {r.baseUnitNameAr} · {r.allowFractional ? 'يقبل كسور' : 'عدد صحيح'}
        </span>
      ),
    },
    {
      key: 'minStockLevel',
      header: 'الحد الأدنى',
      align: 'end',
      render: (r) => (
        <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
          {r.minStockLevel > 0 ? r.minStockLevel.toLocaleString('en-US') : '—'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (r) => (
        <StatusLabel tone={r.isActive ? 'success' : 'error'} label={r.isActive ? 'نشط' : 'موقوف'} />
      ),
    },
    ...(canManageItems
      ? [
          {
            key: 'actions',
            header: 'إجراءات',
            render: (r: InventoryItem) => (
              <button
                type="button"
                onClick={() => openEditItem(r)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>تعديل</span>
              </button>
            ),
          },
        ]
      : []),
  ];

  const warehouseColumns: DataTableColumn<Warehouse>[] = [
    {
      key: 'code',
      header: 'الرمز',
      sortable: true,
      sortValue: (r) => r.code,
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">{r.code}</span>
      ),
    },
    {
      key: 'nameAr',
      header: 'اسم المستودع',
      sortable: true,
      sortValue: (r) => r.nameAr,
      render: (r) => (
        <div>
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{r.nameAr}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {r.isMain ? 'مستودع رئيسي' : r.parentNameAr ? `فرعي يتبع: ${r.parentNameAr}` : 'مستودع فرعي'}
          </p>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'النوع التشغيلي',
      render: (r) => <span className="text-xs text-slate-700 dark:text-slate-300">{WAREHOUSE_TYPE_LABELS[r.warehouseType]}</span>,
    },
    {
      key: 'manager',
      header: 'المسؤول',
      render: (r) => <span className="text-xs text-slate-600 dark:text-slate-400">{r.managerName || '—'}</span>,
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (r) => (
        <StatusLabel tone={r.isActive ? 'success' : 'error'} label={r.isActive ? 'نشط' : 'موقوف'} />
      ),
    },
    ...(canManageWarehouses
      ? [
          {
            key: 'actions',
            header: 'إجراءات',
            render: (r: Warehouse) => (
              <button
                type="button"
                onClick={() => openEditWh(r)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>تعديل</span>
              </button>
            ),
          },
        ]
      : []),
  ];

  const categoryColumns: DataTableColumn<ItemCategory>[] = [
    {
      key: 'code',
      header: 'الرمز',
      sortable: true,
      sortValue: (r) => r.code,
      render: (r) => <span className="font-mono text-xs font-semibold">{r.code}</span>,
    },
    {
      key: 'nameAr',
      header: 'اسم التصنيف',
      sortable: true,
      sortValue: (r) => r.nameAr,
      render: (r) => (
        <div>
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{r.nameAr}</p>
          {r.parentNameAr ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">يتبع: {r.parentNameAr}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'department',
      header: 'القسم المرتبط',
      render: (r) => (
        <span className="text-xs text-slate-600 dark:text-slate-400">
          {r.departmentCode ? DEPARTMENTS_CATALOG[r.departmentCode]?.nameAr || r.departmentCode : 'عام'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (r) => (
        <StatusLabel tone={r.isActive ? 'success' : 'error'} label={r.isActive ? 'نشط' : 'موقوف'} />
      ),
    },
    ...(canManageItems
      ? [
          {
            key: 'actions',
            header: 'إجراءات',
            render: (r: ItemCategory) => (
              <button
                type="button"
                onClick={() => openEditCat(r)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>تعديل</span>
              </button>
            ),
          },
        ]
      : []),
  ];

  const unitColumns: DataTableColumn<MeasureUnit>[] = [
    {
      key: 'code',
      header: 'الرمز',
      sortable: true,
      sortValue: (r) => r.code,
      render: (r) => <span className="font-mono text-xs font-semibold">{r.code}</span>,
    },
    {
      key: 'nameAr',
      header: 'اسم الوحدة',
      render: (r) => <span className="text-sm font-medium text-slate-900 dark:text-slate-100">{r.nameAr}</span>,
    },
    {
      key: 'symbol',
      header: 'الاختصار',
      render: (r) => <span className="text-xs text-slate-600 dark:text-slate-400">{r.symbol || '—'}</span>,
    },
    {
      key: 'fractional',
      header: 'الكسور العشرية',
      render: (r) => (
        <span className="text-xs text-slate-700 dark:text-slate-300">
          {r.allowFractional ? 'تقبل الكسور (مثل 2.5)' : 'أعداد صحيحة فقط'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (r) => (
        <StatusLabel tone={r.isActive ? 'success' : 'error'} label={r.isActive ? 'نشط' : 'موقوف'} />
      ),
    },
    ...(canManageItems
      ? [
          {
            key: 'actions',
            header: 'إجراءات',
            render: (r: MeasureUnit) => (
              <button
                type="button"
                onClick={() => openEditUnit(r)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>تعديل</span>
              </button>
            ),
          },
        ]
      : []),
  ];

  const tabs: {key: CatalogTab; label: string; count: number; icon: typeof Package}[] = [
    {key: 'items', label: 'دليل الأصناف', count: items.length, icon: Package},
    {key: 'warehouses', label: 'المستودعات', count: warehouses.length, icon: WarehouseIcon},
    {key: 'categories', label: 'تصنيفات الأصناف', count: categories.length, icon: FolderTree},
    {key: 'units', label: 'وحدات القياس', count: units.length, icon: Ruler},
  ];

  const renderPrimaryAction = () => {
    if (activeTab === 'items' && canManageItems) {
      return (
        <button
          type="button"
          onClick={openCreateItem}
          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
        >
          <Plus className="h-4 w-4" />
          <span>إضافة صنف</span>
        </button>
      );
    }
    if (activeTab === 'warehouses' && canManageWarehouses) {
      return (
        <button
          type="button"
          onClick={openCreateWh}
          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
        >
          <Plus className="h-4 w-4" />
          <span>إضافة مستودع</span>
        </button>
      );
    }
    if (activeTab === 'categories' && canManageItems) {
      return (
        <button
          type="button"
          onClick={openCreateCat}
          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
        >
          <Plus className="h-4 w-4" />
          <span>إضافة تصنيف</span>
        </button>
      );
    }
    if (activeTab === 'units' && canManageItems) {
      return (
        <button
          type="button"
          onClick={openCreateUnit}
          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
        >
          <Plus className="h-4 w-4" />
          <span>إضافة وحدة قياس</span>
        </button>
      );
    }
    return null;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            المستودعات ودليل الأصناف
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            إعداد المستودعات الرئيسية والفرعية، التصنيفات الشجرية، وحدات القياس، وبطاقات الأصناف القابلة للتوسعة.
          </p>
        </div>

        <div className="flex items-center gap-2">{renderPrimaryAction()}</div>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      <FilterTabs<CatalogTab>
        ariaLabel="أقسام دليل المخازن"
        variant="bordered"
        value={activeTab}
        onChange={setActiveTab}
        options={tabs.map((tab) => {
          const Icon = tab.icon;
          return {
            value: tab.key,
            label: tab.label,
            icon: <Icon className="h-3.5 w-3.5" />,
            badge: tab.count,
          };
        })}
      />

      {activeTab === 'items' ? (
        <DataTable
          rows={filteredItems}
          columns={itemColumns}
          rowKey={(r) => r.id}
          isLoading={loading}
          searchPlaceholder="ابحث برمز أو اسم الصنف أو التصنيف..."
          searchFilter={(r, q) =>
            r.code.toLowerCase().includes(q) ||
            r.nameAr.toLowerCase().includes(q) ||
            r.categoryNameAr.toLowerCase().includes(q)
          }
          filterValue={statusFilter}
          onFilterChange={setStatusFilter}
          filterOptions={[
            {value: 'all', label: 'الكل'},
            {value: 'active', label: 'نشط'},
            {value: 'inactive', label: 'موقوف'},
          ]}
          emptyTitle="لا توجد أصناف مسجلة"
          emptyDescription="أضف أصناف التموين والمهمات والخضار والمحروقات لتتمكن من إصدار سندات الاستلام المخزني."
        />
      ) : null}

      {activeTab === 'warehouses' ? (
        <DataTable
          rows={filteredWarehouses}
          columns={warehouseColumns}
          rowKey={(r) => r.id}
          isLoading={loading}
          searchPlaceholder="ابحث برمز أو اسم المستودع..."
          searchFilter={(r, q) =>
            r.code.toLowerCase().includes(q) || r.nameAr.toLowerCase().includes(q)
          }
          filterValue={statusFilter}
          onFilterChange={setStatusFilter}
          filterOptions={[
            {value: 'all', label: 'الكل'},
            {value: 'active', label: 'نشط'},
            {value: 'inactive', label: 'موقوف'},
          ]}
          emptyTitle="لا توجد مستودعات مسجلة"
          emptyDescription="ابدأ بتعريف المستودع المركزي والمستودعات الفرعية للأقسام."
        />
      ) : null}

      {activeTab === 'categories' ? (
        <DataTable
          rows={filteredCategories}
          columns={categoryColumns}
          rowKey={(r) => r.id}
          isLoading={loading}
          searchPlaceholder="ابحث برمز أو اسم التصنيف..."
          searchFilter={(r, q) =>
            r.code.toLowerCase().includes(q) || r.nameAr.toLowerCase().includes(q)
          }
          filterValue={statusFilter}
          onFilterChange={setStatusFilter}
          filterOptions={[
            {value: 'all', label: 'الكل'},
            {value: 'active', label: 'نشط'},
            {value: 'inactive', label: 'موقوف'},
          ]}
          emptyTitle="لا توجد تصنيفات مسجلة"
          emptyDescription="أنشئ تصنيفات الأصناف (مثل التموين، المهمات، الخضار، المحروقات)."
        />
      ) : null}

      {activeTab === 'units' ? (
        <DataTable
          rows={filteredUnits}
          columns={unitColumns}
          rowKey={(r) => r.id}
          isLoading={loading}
          searchPlaceholder="ابحث برمز أو اسم الوحدة..."
          searchFilter={(r, q) =>
            r.code.toLowerCase().includes(q) || r.nameAr.toLowerCase().includes(q)
          }
          filterValue={statusFilter}
          onFilterChange={setStatusFilter}
          filterOptions={[
            {value: 'all', label: 'الكل'},
            {value: 'active', label: 'نشط'},
            {value: 'inactive', label: 'موقوف'},
          ]}
          emptyTitle="لا توجد وحدات قياس"
          emptyDescription="أضف وحدات القياس المعتمدة في المعسكر."
        />
      ) : null}

      {/* Item Modal */}
      <Modal
        isOpen={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        title={editingItem ? `تعديل الصنف (${editingItem.code})` : 'إضافة صنف جديد'}
        description="بطاقة الصنف موحدة عبر المستودعات وتحدد وحدة القياس والحد الأدنى للتنبيه وخصائص المقاس/النوع."
      >
        <form onSubmit={handleSaveItem} className="space-y-4">
          {editingItem?.usedInMovements ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                تم قفل حقل وحدة القياس الأساسية لوجود حركات مخزنية مرحّلة على هذا الصنف.
              </span>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                رمز الصنف
              </label>
              <input
                type="text"
                dir="ltr"
                value={itemCode}
                onChange={(e) => setItemCode(e.target.value)}
                required
                placeholder="ITM-1001"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                اسم الصنف بالعربية
              </label>
              <input
                type="text"
                value={itemNameAr}
                onChange={(e) => setItemNameAr(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                التصنيف
              </label>
              <select
                value={itemCatId}
                onChange={(e) => setItemCatId(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">اختر التصنيف...</option>
                {categories
                  .filter((c) => c.isActive || c.id === itemCatId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.nameAr}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                وحدة القياس الأساسية
              </label>
              <select
                value={itemUnitId}
                disabled={Boolean(editingItem?.usedInMovements)}
                onChange={(e) => setItemUnitId(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">اختر الوحدة...</option>
                {units
                  .filter((u) => u.isActive || u.id === itemUnitId)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nameAr} ({u.allowFractional ? 'يقبل كسور' : 'عدد صحيح'})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الحد الأدنى للتنبيه (0 = بدون تنبيه)
              </label>
              <input
                type="number"
                dir="ltr"
                min="0"
                step="0.0001"
                value={itemMinStock}
                onChange={(e) => setItemMinStock(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div className="flex flex-col justify-end gap-2 pb-1">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={itemHasSize}
                  onChange={(e) => setItemHasSize(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span>يدعم المقاسات (مهمات وتجهيزات)</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={itemHasVariant}
                  onChange={(e) => setItemHasVariant(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span>يدعم الأنواع / المواصفات الإضافية</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={itemActive}
                  onChange={(e) => setItemActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span>الصنف نشط</span>
              </label>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              وصف الصنف (اختياري)
            </label>
            <textarea
              rows={2}
              value={itemDesc}
              onChange={(e) => setItemDesc(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setItemModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
            >
              {saving ? 'جارٍ الحفظ...' : editingItem ? 'حفظ التعديلات' : 'إضافة الصنف'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Warehouse Modal */}
      <Modal
        isOpen={whModalOpen}
        onClose={() => setWhModalOpen(false)}
        title={editingWh ? `تعديل المستودع (${editingWh.code})` : 'إضافة مستودع جديد'}
        description="تنظيم المستودعات الرئيسية والفرعية عبر أقسام المعسكر."
      >
        <form onSubmit={handleSaveWh} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                رمز المستودع
              </label>
              <input
                type="text"
                dir="ltr"
                value={whCode}
                onChange={(e) => setWhCode(e.target.value)}
                required
                placeholder="WH-CAT-01"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                اسم المستودع
              </label>
              <input
                type="text"
                value={whNameAr}
                onChange={(e) => setWhNameAr(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                النوع التشغيلي
              </label>
              <select
                value={whType}
                onChange={(e) => setWhType(e.target.value as WarehouseType)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {Object.entries(WAREHOUSE_TYPE_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                المستودع الأب (اختياري)
              </label>
              <select
                value={whParentId}
                onChange={(e) => setWhParentId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">مستودع مستقل / رئيسي</option>
                {warehouses
                  .filter((w) => w.id !== editingWh?.id)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.nameAr}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                أمين / مسؤول المستودع (اختياري)
              </label>
              <select
                value={whManagerId}
                onChange={(e) => setWhManagerId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">غير محدد</option>
                {directoryUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.roleNameAr})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col justify-end gap-2 pb-1">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={whIsMain}
                  onChange={(e) => setWhIsMain(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span>مستودع رئيسي</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={whActive}
                  onChange={(e) => setWhActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span>المستودع نشط</span>
              </label>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              الموقع والملاحظات (اختياري)
            </label>
            <textarea
              rows={2}
              value={whLocationNotes}
              onChange={(e) => setWhLocationNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setWhModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
            >
              {saving ? 'جارٍ الحفظ...' : editingWh ? 'حفظ التعديلات' : 'إنشاء المستودع'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Category Modal */}
      <Modal
        isOpen={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title={editingCat ? `تعديل التصنيف (${editingCat.code})` : 'إضافة تصنيف أصناف'}
      >
        <form onSubmit={handleSaveCat} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                رمز التصنيف
              </label>
              <input
                type="text"
                dir="ltr"
                value={catCode}
                onChange={(e) => setCatCode(e.target.value)}
                required
                placeholder="CAT-FOOD"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                اسم التصنيف
              </label>
              <input
                type="text"
                value={catNameAr}
                onChange={(e) => setCatNameAr(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                التصنيف الأب (اختياري)
              </label>
              <select
                value={catParentId}
                onChange={(e) => setCatParentId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">تصنيف رئيسي</option>
                {categories
                  .filter((c) => c.id !== editingCat?.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.nameAr}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                القسم المرتبط (اختياري)
              </label>
              <select
                value={catDeptCode}
                onChange={(e) => setCatDeptCode(e.target.value as DepartmentCode | '')}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">عام</option>
                {Object.values(DEPARTMENTS_CATALOG).map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.nameAr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={catActive}
              onChange={(e) => setCatActive(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-teal-700"
            />
            <span>التصنيف نشط</span>
          </label>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              الوصف (اختياري)
            </label>
            <textarea
              rows={2}
              value={catDesc}
              onChange={(e) => setCatDesc(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setCatModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
            >
              {saving ? 'جارٍ الحفظ...' : editingCat ? 'حفظ التعديلات' : 'إنشاء التصنيف'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Unit Modal */}
      <Modal
        isOpen={unitModalOpen}
        onClose={() => setUnitModalOpen(false)}
        title={editingUnit ? `تعديل وحدة القياس (${editingUnit.code})` : 'إضافة وحدة قياس'}
      >
        <form onSubmit={handleSaveUnit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الرمز
              </label>
              <input
                type="text"
                dir="ltr"
                value={unitCode}
                onChange={(e) => setUnitCode(e.target.value)}
                required
                placeholder="TON"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                اسم الوحدة
              </label>
              <input
                type="text"
                value={unitNameAr}
                onChange={(e) => setUnitNameAr(e.target.value)}
                required
                placeholder="طن"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الاختصار
              </label>
              <input
                type="text"
                value={unitSymbol}
                onChange={(e) => setUnitSymbol(e.target.value)}
                placeholder="طن"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={unitFractional}
                onChange={(e) => setUnitFractional(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              <span>تقبل الكسور العشرية (مناسب للأوزان والسوائل مثل كجم ولتر)</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={unitActive}
                onChange={(e) => setUnitActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              <span>الوحدة نشطة</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setUnitModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
            >
              {saving ? 'جارٍ الحفظ...' : editingUnit ? 'حفظ التعديلات' : 'إضافة الوحدة'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
