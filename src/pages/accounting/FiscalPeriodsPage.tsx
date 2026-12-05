import {Edit3, Info, Lock, Plus} from 'lucide-react';
import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {accountingService, isAccountingModuleUnavailableError} from '@/src/services/accountingService';
import type {FiscalPeriod} from '@/src/types/erp';

export function FiscalPeriodsPage() {
  const {isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FiscalPeriod | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [closeTarget, setCloseTarget] = useState<FiscalPeriod | null>(null);
  const [closeNotes, setCloseNotes] = useState('');

  const canManagePeriods = hasPermission('accounting.periods.manage');
  const isModuleUnavailable = Boolean(error && isAccountingModuleUnavailableError(error));

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await accountingService.fetchFiscalPeriods(isDemoMode);
      setPeriods(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الفترات المالية.');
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
    setName('');
    setStartDate('');
    setEndDate('');
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (row: FiscalPeriod) => {
    setEditing(row);
    setCode(row.code);
    setName(row.name);
    setStartDate(row.startDate);
    setEndDate(row.endDate);
    setNotes(row.notes || '');
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim() || !startDate || !endDate) {
      pushToast({type: 'warning', title: 'يرجى استكمال رمز واسم وتواريخ الفترة المالية.'});
      return;
    }
    if (endDate < startDate) {
      pushToast({type: 'warning', title: 'تاريخ النهاية يجب أن يساوي أو يلي تاريخ البداية.'});
      return;
    }

    setSubmitting(true);
    try {
      if (editing) {
        await accountingService.updateFiscalPeriod(isDemoMode, editing.id, {
          code,
          name,
          startDate,
          endDate,
          notes,
        });
        pushToast({type: 'success', title: 'تم تحديث الفترة المالية بنجاح'});
      } else {
        await accountingService.createFiscalPeriod(isDemoMode, {
          code,
          name,
          startDate,
          endDate,
          notes,
        });
        pushToast({type: 'success', title: 'تم إنشاء الفترة المالية بنجاح'});
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر حفظ الفترة المالية',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleClosePeriod = async (e: FormEvent) => {
    e.preventDefault();
    if (!closeTarget) return;
    setSubmitting(true);
    try {
      await accountingService.closeFiscalPeriod(isDemoMode, closeTarget.id, closeNotes);
      pushToast({
        type: 'success',
        title: `تم إغلاق الفترة المالية (${closeTarget.name})`,
        description: 'لن يُسمح بعد الآن بترحيل أي قيود جديدة ضمن هذه الفترة.',
      });
      setCloseTarget(null);
      setCloseNotes('');
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر إغلاق الفترة المالية',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = statusFilter === 'all' ? periods : periods.filter((p) => p.status === statusFilter);

  const columns: DataTableColumn<FiscalPeriod>[] = [
    {
      key: 'code',
      header: 'الرمز',
      sortable: true,
      sortValue: (row) => row.code,
      render: (row) => <span className="font-mono text-xs font-semibold">{row.code}</span>,
    },
    {
      key: 'name',
      header: 'اسم السنة / الفترة المالية',
      sortable: true,
      sortValue: (row) => row.name,
      render: (row) => <span className="font-medium text-slate-900 dark:text-slate-100">{row.name}</span>,
    },
    {
      key: 'startDate',
      header: 'تاريخ البداية',
      sortable: true,
      sortValue: (row) => row.startDate,
      render: (row) => <span className="font-mono text-xs">{row.startDate}</span>,
    },
    {
      key: 'endDate',
      header: 'تاريخ النهاية',
      sortable: true,
      sortValue: (row) => row.endDate,
      render: (row) => <span className="font-mono text-xs">{row.endDate}</span>,
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (row) => (
        <StatusLabel
          tone={row.status === 'open' ? 'success' : 'neutral'}
          label={row.status === 'open' ? 'مفتوحة' : 'مغلقة'}
        />
      ),
    },
    ...(canManagePeriods
      ? [
          {
            key: 'actions',
            header: 'إجراءات',
            render: (row: FiscalPeriod) =>
              row.status === 'open' ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEdit(row)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Edit3 className="h-3 w-3" />
                    <span>تعديل</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCloseTarget(row);
                      setCloseNotes('');
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                  >
                    <Lock className="h-3 w-3" />
                    <span>إغلاق الفترة</span>
                  </button>
                </div>
              ) : (
                <span className="text-xs text-slate-400">مغلقة نهائياً</span>
              ),
          } satisfies DataTableColumn<FiscalPeriod>,
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">الفترات والسنوات المالية</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            فترات مرنة تبدأ من أي تاريخ دون افتراض يناير، مع منع تداخل التواريخ ومنع الترحيل في الفترات المغلقة.
          </p>
        </div>

        {canManagePeriods && !isModuleUnavailable ? (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Plus className="h-4 w-4" />
            <span>إضافة فترة مالية</span>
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
        searchPlaceholder="ابحث برمز أو اسم الفترة..."
        searchFilter={(row, q) =>
          row.code.toLowerCase().includes(q) || row.name.toLowerCase().includes(q)
        }
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        filterOptions={[
          {value: 'all', label: 'الكل'},
          {value: 'open', label: 'مفتوحة'},
          {value: 'closed', label: 'مغلقة'},
        ]}
        emptyTitle="لا توجد فترات مالية مسجلة"
        emptyDescription="أضف السنة أو الفترة المالية الأولى للتمكن من إدخال وترحيل القيود اليومية."
      />

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'تعديل فترة مالية' : 'إنشاء فترة مالية جديدة'}
        description="تمنع قاعدة البيانات أي تداخل بين تواريخ الفترات المالية أو تغيير تواريخ فترة تحتوي قيوداً مرحلة."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                رمز الفترة
              </label>
              <input
                type="text"
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                placeholder="مثال: FY2026-2027"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm uppercase dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                اسم السنة / الفترة
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="مثال: السنة المالية 2026 - 2027"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاريخ البداية
              </label>
              <input
                type="date"
                dir="ltr"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاريخ النهاية
              </label>
              <input
                type="date"
                dir="ltr"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              ملاحظات (اختياري)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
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
              {submitting ? 'جارٍ الحفظ...' : 'حفظ الفترة المالية'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(closeTarget)}
        onClose={() => setCloseTarget(null)}
        title={`تأكيد إغلاق الفترة: ${closeTarget?.name || ''}`}
        description="بعد إغلاق الفترة، تمنع قاعدة البيانات إنشاء أو اعتماد أو ترحيل أو عكس أي قيود ضمنها."
      >
        <form onSubmit={handleClosePeriod} className="space-y-4">
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            سيتم التحقق من عدم وجود قيود معلقة أو معتمدة غير مرحلة داخل هذه الفترة قبل إتمام الإغلاق وتسجيله في سجل التدقيق.
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              ملاحظات الإغلاق (اختياري)
            </label>
            <textarea
              rows={2}
              value={closeNotes}
              onChange={(e) => setCloseNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setCloseTarget(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-amber-700 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
            >
              {submitting ? 'جارٍ الإغلاق...' : 'تأكيد إغلاق الفترة'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
