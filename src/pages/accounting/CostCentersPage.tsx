import {Edit3, Info, Plus} from 'lucide-react';
import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {DEPARTMENTS_CATALOG} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {accountingService, isAccountingModuleUnavailableError} from '@/src/services/accountingService';
import type {CostCenter, DepartmentCode} from '@/src/types/erp';

export function CostCentersPage() {
  const {isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [centers, setCenters] = useState<CostCenter[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CostCenter | null>(null);
  const [code, setCode] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [descriptionAr, setDescriptionAr] = useState('');
  const [departmentCode, setDepartmentCode] = useState<DepartmentCode | ''>('');
  const [parentId, setParentId] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [allowPosting, setAllowPosting] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const canManage = hasPermission('accounting.cost_centers.manage');
  const isModuleUnavailable = Boolean(error && isAccountingModuleUnavailableError(error));

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await accountingService.fetchCostCenters(isDemoMode);
      setCenters(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل مراكز التكلفة.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setNameAr('');
    setDescriptionAr('');
    setDepartmentCode('');
    setParentId('');
    setIsActive(true);
    setAllowPosting(true);
    setModalOpen(true);
  };

  const openEdit = (row: CostCenter) => {
    setEditing(row);
    setCode(row.code);
    setNameAr(row.nameAr);
    setDescriptionAr(row.descriptionAr || '');
    setDepartmentCode(row.departmentCode || '');
    setParentId(row.parentId || '');
    setIsActive(row.isActive);
    setAllowPosting(row.allowPosting);
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !nameAr.trim()) {
      pushToast({type: 'warning', title: 'يرجى إدخال رمز واسم مركز التكلفة.'});
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        code,
        nameAr,
        descriptionAr,
        departmentCode,
        parentId: parentId || null,
        isActive,
        allowPosting,
      };
      if (editing) {
        await accountingService.updateCostCenter(isDemoMode, editing.id, payload);
        pushToast({type: 'success', title: 'تم تحديث مركز التكلفة بنجاح'});
      } else {
        await accountingService.createCostCenter(isDemoMode, payload);
        pushToast({type: 'success', title: 'تم إنشاء مركز التكلفة بنجاح'});
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ مركز التكلفة',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const filtered =
    statusFilter === 'all'
      ? centers
      : centers.filter((c) => (statusFilter === 'active' ? c.isActive : !c.isActive));

  const columns: DataTableColumn<CostCenter>[] = [
    {
      key: 'code',
      header: 'الرمز',
      sortable: true,
      sortValue: (row) => row.code,
      render: (row) => <span className="font-mono text-xs font-semibold">{row.code}</span>,
    },
    {
      key: 'nameAr',
      header: 'اسم المركز',
      sortable: true,
      sortValue: (row) => row.nameAr,
      render: (row) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">{row.nameAr}</p>
          {row.descriptionAr ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{row.descriptionAr}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'departmentCode',
      header: 'القسم المرتبط',
      render: (row) => (
        <span className="text-xs text-slate-700 dark:text-slate-300">
          {row.departmentCode ? DEPARTMENTS_CATALOG[row.departmentCode]?.nameAr || row.departmentCode : 'عام'}
        </span>
      ),
    },
    {
      key: 'parentId',
      header: 'المركز الأب',
      render: (row) => {
        const parent = row.parentId ? centers.find((c) => c.id === row.parentId) : null;
        return (
          <span className="text-xs text-slate-600 dark:text-slate-400">
            {parent ? `${parent.code} — ${parent.nameAr}` : 'رئيسي'}
          </span>
        );
      },
    },
    {
      key: 'allowPosting',
      header: 'تخصيص الإيرادات والمصروفات',
      render: (row) => (
        <span className="text-xs text-slate-600 dark:text-slate-400">
          {row.allowPosting ? 'يسمح بالتخصيص المباشر' : 'مركز تجميعي فقط'}
        </span>
      ),
    },
    {
      key: 'isActive',
      header: 'الحالة',
      render: (row) => (
        <StatusLabel tone={row.isActive ? 'success' : 'error'} label={row.isActive ? 'نشط' : 'موقوف'} />
      ),
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'إجراءات',
            render: (row: CostCenter) => (
              <button
                type="button"
                onClick={() => openEdit(row)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Edit3 className="h-3 w-3" />
                <span>تعديل</span>
              </button>
            ),
          } satisfies DataTableColumn<CostCenter>,
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">مراكز التكلفة</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            تصنيف المصروفات والإيرادات حسب الأقسام الثمانية ومواقع التشغيل مع دعم الهيكل الهرمي لمراكز التكلفة.
          </p>
        </div>

        {canManage && !isModuleUnavailable ? (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Plus className="h-4 w-4" />
            <span>إضافة مركز تكلفة</span>
          </button>
        ) : null}
      </div>

      {error ? (
        isModuleUnavailable ? (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3.5 text-xs text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
            <div>
              <p className="font-semibold">وحدة الحسابات غير مفعلة حالياً</p>
              <p className="mt-0.5 leading-relaxed text-amber-900/90 dark:text-amber-200/90">{error}</p>
            </div>
          </div>
        ) : (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </div>
        )
      ) : null}

      <DataTable
        rows={filtered}
        columns={columns}
        rowKey={(row) => row.id}
        isLoading={loading}
        searchPlaceholder="ابحث برمز أو اسم مركز التكلفة..."
        searchFilter={(row, q) =>
          row.code.toLowerCase().includes(q) || row.nameAr.toLowerCase().includes(q)
        }
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        filterOptions={[
          {value: 'all', label: 'الكل'},
          {value: 'active', label: 'نشط'},
          {value: 'inactive', label: 'موقوف'},
        ]}
        emptyTitle="لا توجد مراكز تكلفة مسجلة"
        emptyDescription="أضف مراكز التكلفة وربطها بالأقسام الثمانية لتحميل المصروفات والإيرادات بدقة."
      />

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `تعديل مركز التكلفة (${editing.code})` : 'إنشاء مركز تكلفة جديد'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                رمز المركز
              </label>
              <input
                type="text"
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                placeholder="مثال: CC-FUEL"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm uppercase dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                اسم المركز
              </label>
              <input
                type="text"
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                القسم المرتبط (من الأقسام الثمانية)
              </label>
              <select
                value={departmentCode}
                onChange={(e) => setDepartmentCode(e.target.value as DepartmentCode | '')}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">عام (غير مخصص لقسم محدد)</option>
                {Object.values(DEPARTMENTS_CATALOG).map((dept) => (
                  <option key={dept.code} value={dept.code}>
                    {dept.nameAr}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                المركز الأب (اختياري)
              </label>
              <select
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">مركز رئيسي (بدون أب)</option>
                {centers
                  .filter((c) => c.id !== editing?.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.nameAr}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              الوصف (اختياري)
            </label>
            <textarea
              rows={2}
              value={descriptionAr}
              onChange={(e) => setDescriptionAr(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap gap-6">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={allowPosting}
                onChange={(e) => setAllowPosting(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              <span>يقبل تخصيص المصروفات والإيرادات في القيود</span>
            </label>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              <span>المركز نشط</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
            >
              {submitting ? 'جارٍ الحفظ...' : 'حفظ مركز التكلفة'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
