import {ClipboardCheck, Info, Plus, Ruler} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {fuelService} from '@/src/services/fuelService';
import type {FuelTankDipLog, FuelTankStatusRow} from '@/src/types/erp';
import {formatLiters, formatNum, todayIso} from './fuelLabels';

export function FuelDipLogsPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const canCreateDip = hasPermission('fuel.dip_logs.create');
  const canReconcile =
    hasPermission('fuel.dip_logs.reconcile') && hasPermission('inventory.counts.create');

  const [dipLogs, setDipLogs] = useState<FuelTankDipLog[]>([]);
  const [tanks, setTanks] = useState<FuelTankStatusRow[]>([]);
  const [tankFilter, setTankFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reconcilingId, setReconcilingId] = useState<string | null>(null);

  // Record Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [dipDate, setDipDate] = useState(todayIso());
  const [fuelTankId, setFuelTankId] = useState('');
  const [dipHeightCm, setDipHeightCm] = useState('');
  const [measuredLiters, setMeasuredLiters] = useState('');
  const [varianceReason, setVarianceReason] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dipList, tankList] = await Promise.all([
        fuelService.fetchDipLogs(isDemoMode),
        fuelService.fetchTanksStatus(isDemoMode),
      ]);
      setDipLogs(dipList);
      setTanks(tankList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل سجل قياسات الأعماق.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeTanks = useMemo(() => tanks.filter((t) => t.isActive), [tanks]);
  const selectedTank = useMemo(
    () => activeTanks.find((t) => t.tankId === fuelTankId),
    [activeTanks, fuelTankId],
  );
  const previewVariance = useMemo(() => {
    if (!selectedTank || !measuredLiters.trim()) return 0;
    return Math.round((Number(measuredLiters) - selectedTank.currentLiters) * 10000) / 10000;
  }, [measuredLiters, selectedTank]);

  const openNew = () => {
    setDipDate(todayIso());
    setFuelTankId(activeTanks[0]?.tankId ?? '');
    setDipHeightCm('');
    setMeasuredLiters(activeTanks[0] ? String(activeTanks[0].currentLiters) : '');
    setVarianceReason('');
    setNotes('');
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    try {
      await fuelService.recordDipLog(
        isDemoMode,
        {
          dipDate,
          fuelTankId,
          dipHeightCm: dipHeightCm.trim() ? Number(dipHeightCm) : null,
          measuredLiters: Number(measuredLiters),
          varianceReason,
          notes,
        },
        user.id,
        user.fullName,
      );
      pushToast({type: 'success', title: 'تم توثيق قياس العمق الفعلي للخزان بنجاح.'});
      setModalOpen(false);
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر تسجيل القياس.'});
    } finally {
      setSaving(false);
    }
  };

  const handleCreateStockCount = async (dip: FuelTankDipLog) => {
    setReconcilingId(dip.id);
    try {
      await fuelService.createStockCountFromDipLog(isDemoMode, dip.id);
      pushToast({
        type: 'success',
        title: `تم فتح محضر جرد وتسوية في شاشة الجرد والتسويات المخزنية بناءً على القياس ${dip.dipNumber}.`,
      });
      await loadData();
    } catch (err) {
      pushToast({
        type: 'error',
        title: err instanceof Error ? err.message : 'تعذر إنشاء محضر الجرد والتسوية.',
      });
    } finally {
      setReconcilingId(null);
    }
  };

  const filtered = useMemo(
    () => (tankFilter === 'all' ? dipLogs : dipLogs.filter((d) => d.fuelTankId === tankFilter)),
    [dipLogs, tankFilter],
  );

  const columns = useMemo<DataTableColumn<FuelTankDipLog>[]>(
    () => [
      {
        key: 'num',
        header: 'رقم القياس',
        sortable: true,
        sortValue: (r) => r.dipNumber,
        render: (r) => (
          <div>
            <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
              {r.dipNumber}
            </div>
            <div className="text-xs text-slate-500">{r.dipDate}</div>
          </div>
        ),
      },
      {
        key: 'tank',
        header: 'الخزان وارتفاع العصا',
        render: (r) => (
          <div className="text-xs">
            <div className="font-medium text-slate-900 dark:text-slate-100">{r.tankNameAr}</div>
            <div className="text-slate-500">
              {r.dipHeightCm !== null ? `الارتفاع: ${formatNum(r.dipHeightCm, 2)} سم` : 'بدون ارتفاع مسجل'}
            </div>
          </div>
        ),
      },
      {
        key: 'balances',
        header: 'المقاس الفعلي / الدفتري',
        render: (r) => (
          <div className="tabular-nums text-xs">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              الفعلي: {formatLiters(r.measuredLiters)}
            </div>
            <div className="text-slate-500">الدفتري: {formatLiters(r.bookBalanceLiters)}</div>
          </div>
        ),
      },
      {
        key: 'variance',
        header: 'الفرق والتفسير',
        render: (r) => (
          <div className="text-xs">
            <StatusLabel
              tone={Math.abs(r.varianceLiters) <= 0.01 ? 'success' : r.varianceLiters < 0 ? 'error' : 'warning'}
              label={
                Math.abs(r.varianceLiters) <= 0.01
                  ? 'متطابق'
                  : `${r.varianceLiters > 0 ? '+' : ''}${formatLiters(r.varianceLiters)}`
              }
            />
            {r.varianceReason ? <p className="mt-1 text-slate-500">{r.varianceReason}</p> : null}
          </div>
        ),
      },
      {
        key: 'reconcile',
        header: 'التسوية المخزنية',
        align: 'end',
        render: (r) => {
          if (r.linkedStockCountNumber) {
            return (
              <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">
                محضر جرد: {r.linkedStockCountNumber}
              </span>
            );
          }
          if (Math.abs(r.varianceLiters) <= 0.01) {
            return <span className="text-xs text-slate-400">لا يلزم</span>;
          }
          if (!canReconcile) {
            return <span className="text-xs text-slate-400">بانتظار التسوية</span>;
          }
          return (
            <button
              type="button"
              disabled={reconcilingId === r.id}
              onClick={() => void handleCreateStockCount(r)}
              className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300"
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              <span>{reconcilingId === r.id ? 'جارٍ الفتح...' : 'إنشاء محضر جرد وتسوية'}</span>
            </button>
          );
        },
      },
    ],
    [canReconcile, reconcilingId],
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          سجل قياسات الأعماق الفعلية للخزانات
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          سجل رقابي منفصل لقراءات عصا القياس مقارنة بالرصيد الدفتري. لا تعدل هذه القراءات الرصيد المخزني مباشرة، ويمكن عند وجود فرق فتح محضر جرد وتسوية رسمي يمر بدورة الاعتماد والترحيل.
        </p>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
        <span>
          ضبط الحوكمة: قياس العمق يوثق حالة الخزان فقط ولا ينشئ أي حركة مخزنية. لتعديل الرصيد الدفتري الفعلي، استخدم زر <strong>إنشاء محضر جرد وتسوية</strong> ثم استكمل إرسال واعتماد وترحيل الجرد من وحدة الجرد والتسويات المخزنية.
        </span>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      ) : null}

      <DataTable
        rows={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        isLoading={loading}
        filterValue={tankFilter}
        onFilterChange={setTankFilter}
        filterOptions={[
          {value: 'all', label: 'جميع الخزانات'},
          ...tanks.map((t) => ({value: t.tankId, label: `${t.tankCode} — ${t.tankNameAr}`})),
        ]}
        searchPlaceholder="ابحث برقم القياس أو اسم الخزان أو الملاحظات..."
        searchFilter={(r, q) =>
          r.dipNumber.toLowerCase().includes(q) ||
          r.tankNameAr.toLowerCase().includes(q) ||
          (r.varianceReason || '').toLowerCase().includes(q)
        }
        toolbarExtra={
          canCreateDip ? (
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>تسجيل قياس عمق جديد</span>
            </button>
          ) : null
        }
      />

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title="تسجيل قياس عمق فعلي للخزان"
      >
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">تاريخ القياس</label>
              <input
                type="date"
                value={dipDate}
                onChange={(e) => setDipDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الخزان</label>
              <select
                value={fuelTankId}
                onChange={(e) => setFuelTankId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              >
                <option value="">اختر الخزان...</option>
                {activeTanks.map((t) => (
                  <option key={t.tankId} value={t.tankId}>
                    {t.tankNameAr} (الدفتري: {formatLiters(t.currentLiters)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                ارتفاع عصا القياس (سم) — اختياري
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={dipHeightCm}
                onChange={(e) => setDipHeightCm(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                الكمية المقاسة الفعلية (لتر)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={measuredLiters}
                onChange={(e) => setMeasuredLiters(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
          </div>

          {selectedTank ? (
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950">
              <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                <Ruler className="h-4 w-4 text-teal-600" />
                <span>الرصيد الدفتري الحالي: {formatLiters(selectedTank.currentLiters)}</span>
              </div>
              <span
                className={`tabular-nums font-semibold ${
                  Math.abs(previewVariance) <= 0.01
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                الفرق المتوقع: {previewVariance > 0 ? '+' : ''}
                {formatLiters(previewVariance)}
              </span>
            </div>
          ) : null}

          {Math.abs(previewVariance) > 0.01 ? (
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                سبب الفرق (إلزامي عند وجود فرق عن الدفتري)
              </label>
              <input
                type="text"
                value={varianceReason}
                onChange={(e) => setVarianceReason(e.target.value)}
                placeholder="مثال: تمدد حراري / تبخر / يحتاج مراجعة عداد..."
                className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-slate-900 dark:border-amber-800 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
          ) : null}

          <div>
            <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">ملاحظات</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {saving ? 'جارٍ الحفظ...' : 'حفظ سجل القياس'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
