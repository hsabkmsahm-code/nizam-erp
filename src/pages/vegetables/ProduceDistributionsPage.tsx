import {CheckCircle2, Edit3, Eye, Plus, Send, ShieldCheck, XCircle} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {DataTable, type DataTableColumn} from '@/src/components/ui/DataTable';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {cateringService} from '@/src/services/cateringService';
import type {
  MealType,
  ProduceKitchenDistribution,
  UnallocatedProduceIssueLine,
} from '@/src/types/erp';
import {
  MEAL_TYPE_LABELS,
  PHASE24_STATUS_META,
  formatQty,
  todayIso,
} from '@/src/pages/catering/cateringLabels';

interface DraftDistLine {
  stockIssueLineId: string;
  itemNameAr: string;
  unitId: string;
  unitNameAr: string;
  maxAvailable: number;
  distributedQuantity: string;
  consumedBaseQuantity: string;
  remainingBaseQuantity: string;
  notes: string;
}

export function ProduceDistributionsPage() {
  const {user, isDemoMode, hasPermission} = useAuth();
  const {pushToast} = useToast();

  const [distributions, setDistributions] = useState<ProduceKitchenDistribution[]>([]);
  const [unallocatedLines, setUnallocatedLines] = useState<UnallocatedProduceIssueLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');

  // Create / Edit Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<ProduceKitchenDistribution | null>(null);
  const [distributionDate, setDistributionDate] = useState(todayIso());
  const [stockIssueId, setStockIssueId] = useState('');
  const [targetKitchenSection, setTargetKitchenSection] = useState('قسم تجهيز السلطات والخضار');
  const [mealType, setMealType] = useState<MealType>('lunch');
  const [recipientName, setRecipientName] = useState('');
  const [notes, setNotes] = useState('');
  const [draftLines, setDraftLines] = useState<DraftDistLine[]>([]);
  const [savingDraft, setSavingDraft] = useState(false);

  // Detail & Workflow
  const [detailDoc, setDetailDoc] = useState<ProduceKitchenDistribution | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const canCreate = hasPermission('vegetables.distributions.create');
  const canSubmit = hasPermission('vegetables.distributions.submit');
  const canApprove = hasPermission('vegetables.distributions.approve');
  const canPost = hasPermission('vegetables.distributions.post');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [distList, unallocList] = await Promise.all([
        cateringService.fetchProduceDistributions(isDemoMode),
        cateringService.fetchUnallocatedProduceIssues(isDemoMode),
      ]);
      setDistributions(distList);
      setUnallocatedLines(unallocList);
      setDetailDoc((prev) => (prev ? distList.find((d) => d.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل محاضر التوزيع على المطبخ.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const availableIssues = useMemo(() => {
    const map = new Map<
      string,
      {
        stockIssueId: string;
        issueNumber: string;
        issueDate: string;
        warehouseNameAr: string;
        lines: UnallocatedProduceIssueLine[];
      }
    >();
    for (const l of unallocatedLines) {
      const cur = map.get(l.stockIssueId);
      if (cur) cur.lines.push(l);
      else
        map.set(l.stockIssueId, {
          stockIssueId: l.stockIssueId,
          issueNumber: l.issueNumber,
          issueDate: l.issueDate,
          warehouseNameAr: l.warehouseNameAr,
          lines: [l],
        });
    }
    return Array.from(map.values());
  }, [unallocatedLines]);

  const populateForIssue = useCallback(
    (issueId: string) => {
      const grp = availableIssues.find((g) => g.stockIssueId === issueId);
      if (!grp) {
        setDraftLines([]);
        return;
      }
      setDraftLines(
        grp.lines.map((l) => ({
          stockIssueLineId: l.stockIssueLineId,
          itemNameAr: l.itemNameAr,
          unitId: l.unitId,
          unitNameAr: l.unitNameAr,
          maxAvailable: l.remainingToAllocate,
          distributedQuantity: String(l.remainingToAllocate),
          consumedBaseQuantity: String(l.remainingToAllocate),
          remainingBaseQuantity: '0',
          notes: '',
        })),
      );
    },
    [availableIssues],
  );

  const openNew = () => {
    setEditingDoc(null);
    setDistributionDate(todayIso());
    const firstId = availableIssues[0]?.stockIssueId ?? '';
    setStockIssueId(firstId);
    setTargetKitchenSection('قسم تجهيز السلطات والخضار');
    setMealType('lunch');
    setRecipientName('');
    setNotes('');
    if (firstId) populateForIssue(firstId);
    else setDraftLines([]);
    setEditorOpen(true);
  };

  const openEdit = (doc: ProduceKitchenDistribution) => {
    setEditingDoc(doc);
    setDistributionDate(doc.distributionDate);
    setStockIssueId(doc.stockIssueId);
    setTargetKitchenSection(doc.targetKitchenSection);
    setMealType(doc.mealType);
    setRecipientName(doc.recipientName);
    setNotes(doc.notes ?? '');
    setDraftLines(
      doc.lines.map((l) => ({
        stockIssueLineId: l.stockIssueLineId,
        itemNameAr: l.itemNameAr,
        unitId: l.unitId,
        unitNameAr: l.unitNameAr,
        maxAvailable: l.distributedBaseQuantity,
        distributedQuantity: String(l.distributedQuantity),
        consumedBaseQuantity: String(l.consumedBaseQuantity),
        remainingBaseQuantity: String(l.remainingBaseQuantity),
        notes: l.notes ?? '',
      })),
    );
    setEditorOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !stockIssueId || draftLines.length === 0) {
      pushToast({type: 'error', title: 'يجب اختيار سند صرف مرحّل للخضار والفواكه.'});
      return;
    }
    if (!targetKitchenSection.trim() || !recipientName.trim()) {
      pushToast({type: 'error', title: 'يجب تحديد قسم المطبخ واسم المستلم.'});
      return;
    }

    for (const l of draftLines) {
      const d = Number(l.distributedQuantity) || 0;
      const c = Number(l.consumedBaseQuantity) || 0;
      const r = Number(l.remainingBaseQuantity) || 0;
      if (d <= 0 || c < 0 || r < 0 || c + r > d + 0.0001) {
        pushToast({
          type: 'error',
          title: `تحقق من كميات التوزيع والمستهلك والمتبقي للصنف (${l.itemNameAr}).`,
        });
        return;
      }
      if (d > l.maxAvailable + 0.0001) {
        pushToast({
          type: 'error',
          title: `الكمية الموزعة للصنف (${l.itemNameAr}) تتجاوز الرصيد المتاح من سند الصرف (${formatQty(l.maxAvailable)}).`,
        });
        return;
      }
    }

    setSavingDraft(true);
    try {
      await cateringService.saveProduceDistribution(
        isDemoMode,
        {
          distributionId: editingDoc?.id,
          distributionDate,
          stockIssueId,
          targetKitchenSection,
          mealType,
          recipientName,
          notes,
          lines: draftLines.map((l) => ({
            stockIssueLineId: l.stockIssueLineId,
            unitId: l.unitId,
            distributedQuantity: Number(l.distributedQuantity),
            consumedBaseQuantity: Number(l.consumedBaseQuantity) || 0,
            remainingBaseQuantity: Number(l.remainingBaseQuantity) || 0,
            notes: l.notes,
          })),
        },
        user.id,
        user.fullName,
      );
      pushToast({type: 'success', title: 'تم حفظ محضر التوزيع على المطبخ بنجاح.'});
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر حفظ المحضر.'});
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSubmit = async (doc: ProduceKitchenDistribution) => {
    setActionBusy(true);
    try {
      await cateringService.submitProduceDistribution(isDemoMode, doc.id);
      pushToast({type: 'success', title: `تم إرسال محضر التوزيع ${doc.distributionNumber} للاعتماد.`});
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر إرسال المحضر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprove = async (doc: ProduceKitchenDistribution) => {
    if (!user) return;
    setActionBusy(true);
    try {
      await cateringService.approveProduceDistribution(isDemoMode, doc.id, user.id, user.fullName);
      pushToast({type: 'success', title: `تم اعتماد محضر التوزيع ${doc.distributionNumber}.`});
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر اعتماد المحضر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailDoc) return;
    setActionBusy(true);
    try {
      await cateringService.rejectProduceDistribution(isDemoMode, detailDoc.id, rejectReason);
      pushToast({type: 'success', title: 'تم رفض محضر التوزيع مع توثيق السبب.'});
      setRejectOpen(false);
      setRejectReason('');
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر رفض المحضر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const handlePost = async (doc: ProduceKitchenDistribution) => {
    setActionBusy(true);
    try {
      await cateringService.postProduceDistribution(isDemoMode, doc.id);
      pushToast({
        type: 'success',
        title: `تم ترحيل محضر التوزيع ${doc.distributionNumber} دون خصم مزدوج للمخزون.`,
      });
      await loadData();
    } catch (err) {
      pushToast({type: 'error', title: err instanceof Error ? err.message : 'تعذر ترحيل المحضر.'});
    } finally {
      setActionBusy(false);
    }
  };

  const filtered = useMemo(
    () => (statusFilter === 'all' ? distributions : distributions.filter((d) => d.status === statusFilter)),
    [distributions, statusFilter],
  );

  const columns = useMemo<DataTableColumn<ProduceKitchenDistribution>[]>(
    () => [
      {
        key: 'num',
        header: 'رقم التوزيع',
        sortable: true,
        sortValue: (r) => r.distributionNumber,
        render: (r) => (
          <div>
            <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
              {r.distributionNumber}
            </div>
            <div className="text-xs text-slate-500">{r.distributionDate}</div>
          </div>
        ),
      },
      {
        key: 'issue',
        header: 'سند الصرف والقسم',
        render: (r) => (
          <div className="text-xs">
            <div className="font-mono font-medium text-teal-700 dark:text-teal-400">
              {r.stockIssueNumber}
            </div>
            <div className="text-slate-500">
              {r.targetKitchenSection} • {MEAL_TYPE_LABELS[r.mealType]}
            </div>
          </div>
        ),
      },
      {
        key: 'recipient',
        header: 'المستلم',
        render: (r) => <span className="text-xs font-medium">{r.recipientName}</span>,
      },
      {
        key: 'totals',
        header: 'الموزع / المستهلك',
        render: (r) => (
          <div className="tabular-nums text-xs">
            <div>موزع: {formatQty(r.totalDistributedBaseQuantity)}</div>
            <div className="text-slate-500">مستهلك: {formatQty(r.totalConsumedBaseQuantity)}</div>
          </div>
        ),
      },
      {
        key: 'status',
        header: 'الحالة',
        render: (r) => (
          <StatusLabel
            tone={PHASE24_STATUS_META[r.status].tone}
            label={PHASE24_STATUS_META[r.status].label}
          />
        ),
      },
      {
        key: 'actions',
        header: 'إجراءات',
        align: 'end',
        render: (r) => (
          <button
            type="button"
            onClick={() => setDetailDoc(r)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>عرض / إجراء</span>
          </button>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          توزيع الخضار والفواكه على أقسام المطبخ
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          يتم توزيع الكميات المصروفة بسند صرف مخزني مرحّل على أقسام المطبخ ومتابعة المستهلك والمتبقي بدون إعادة خصم للمخزون.
        </p>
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
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        filterOptions={[
          {value: 'all', label: 'الكل'},
          {value: 'draft', label: 'مسودة'},
          {value: 'pending_approval', label: 'بانتظار الاعتماد'},
          {value: 'approved', label: 'معتمد'},
          {value: 'posted', label: 'مرحّل'},
          {value: 'rejected', label: 'مرفوض'},
        ]}
        searchPlaceholder="ابحث برقم المحضر أو سند الصرف أو القسم..."
        searchFilter={(r, q) =>
          r.distributionNumber.toLowerCase().includes(q) ||
          r.stockIssueNumber.toLowerCase().includes(q) ||
          r.targetKitchenSection.toLowerCase().includes(q)
        }
        toolbarExtra={
          canCreate ? (
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>محضر توزيع جديد</span>
            </button>
          ) : null
        }
      />

      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingDoc ? `تعديل ${editingDoc.distributionNumber}` : 'إنشاء محضر توزيع على المطبخ'}
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                سند الصرف المرحّل
              </label>
              {editingDoc ? (
                <input
                  type="text"
                  disabled
                  value={`${editingDoc.stockIssueNumber} (${editingDoc.warehouseNameAr})`}
                  className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                />
              ) : (
                <select
                  value={stockIssueId}
                  onChange={(e) => {
                    setStockIssueId(e.target.value);
                    populateForIssue(e.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  required
                >
                  <option value="">اختر سند صرف مرحّل...</option>
                  {availableIssues.map((iss) => (
                    <option key={iss.stockIssueId} value={iss.stockIssueId}>
                      {iss.issueNumber} — {iss.warehouseNameAr} ({iss.issueDate})
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">التاريخ</label>
              <input
                type="date"
                value={distributionDate}
                onChange={(e) => setDistributionDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">الوجبة</label>
              <select
                value={mealType}
                onChange={(e) => setMealType(e.target.value as MealType)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {Object.entries(MEAL_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                قسم المطبخ المستفيد
              </label>
              <input
                type="text"
                value={targetKitchenSection}
                onChange={(e) => setTargetKitchenSection(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">اسم المستلم</label>
              <input
                type="text"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">ملاحظات</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          {draftLines.length === 0 ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              لا توجد سندات صرف خضار وفواكه مرحّلة متاحة للتوزيع حالياً.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2">الصنف (المتاح للتوزيع)</th>
                    <th className="px-3 py-2">الكمية الموزعة</th>
                    <th className="px-3 py-2">المستهلك بالمطبخ</th>
                    <th className="px-3 py-2">المتبقي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {draftLines.map((ln) => (
                    <tr key={ln.stockIssueLineId}>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{ln.itemNameAr}</div>
                        <div className="tabular-nums text-slate-500">
                          المتاح: {formatQty(ln.maxAvailable)} {ln.unitNameAr}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          step="0.0001"
                          min="0.0001"
                          value={ln.distributedQuantity}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev.map((x) =>
                                x.stockIssueLineId === ln.stockIssueLineId
                                  ? {...x, distributedQuantity: e.target.value}
                                  : x,
                              ),
                            )
                          }
                          className="w-28 rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          required
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          step="0.0001"
                          min="0"
                          value={ln.consumedBaseQuantity}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev.map((x) =>
                                x.stockIssueLineId === ln.stockIssueLineId
                                  ? {...x, consumedBaseQuantity: e.target.value}
                                  : x,
                              ),
                            )
                          }
                          className="w-28 rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          required
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          step="0.0001"
                          min="0"
                          value={ln.remainingBaseQuantity}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev.map((x) =>
                                x.stockIssueLineId === ln.stockIssueLineId
                                  ? {...x, remainingBaseQuantity: e.target.value}
                                  : x,
                              ),
                            )
                          }
                          className="w-28 rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          required
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingDraft || draftLines.length === 0}
              className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {savingDraft ? 'جارٍ الحفظ...' : 'حفظ المسودة'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(detailDoc)}
        onClose={() => setDetailDoc(null)}
        title={detailDoc ? `محضر التوزيع ${detailDoc.distributionNumber}` : ''}
        maxWidthClass="max-w-3xl"
      >
        {detailDoc ? (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
              <div className="space-y-1">
                <div>
                  <span className="text-slate-500">القسم:</span>{' '}
                  <strong className="text-slate-900 dark:text-slate-100">{detailDoc.targetKitchenSection}</strong>
                  {' • '}
                  <span className="text-slate-500">المستلم:</span>{' '}
                  <strong className="text-slate-900 dark:text-slate-100">{detailDoc.recipientName}</strong>
                </div>
                <div className="text-slate-500">
                  سند الصرف: <span className="font-mono">{detailDoc.stockIssueNumber}</span> •{' '}
                  {MEAL_TYPE_LABELS[detailDoc.mealType]}
                </div>
              </div>
              <StatusLabel
                tone={PHASE24_STATUS_META[detailDoc.status].tone}
                label={PHASE24_STATUS_META[detailDoc.status].label}
              />
            </div>

            {detailDoc.rejectionReason ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                <strong>سبب الرفض:</strong> {detailDoc.rejectionReason}
              </div>
            ) : null}

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-3 py-2">الصنف</th>
                    <th className="px-3 py-2">الموزع</th>
                    <th className="px-3 py-2">المستهلك</th>
                    <th className="px-3 py-2">المتبقي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailDoc.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                        {l.itemNameAr}
                      </td>
                      <td className="px-3 py-2 tabular-nums font-semibold">
                        {formatQty(l.distributedBaseQuantity)} {l.baseUnitNameAr}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{formatQty(l.consumedBaseQuantity)}</td>
                      <td className="px-3 py-2 tabular-nums">{formatQty(l.remainingBaseQuantity)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              {(detailDoc.status === 'draft' || detailDoc.status === 'rejected') && canCreate ? (
                <button
                  type="button"
                  onClick={() => {
                    const t = detailDoc;
                    setDetailDoc(null);
                    openEdit(t);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>تعديل المسودة</span>
                </button>
              ) : null}

              {(detailDoc.status === 'draft' || detailDoc.status === 'rejected') && canSubmit ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleSubmit(detailDoc)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>إرسال للاعتماد</span>
                </button>
              ) : null}

              {detailDoc.status === 'pending_approval' && canApprove ? (
                <>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => setRejectOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/50 dark:text-red-400"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    <span>رفض</span>
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy || detailDoc.createdBy === user?.id}
                    onClick={() => void handleApprove(detailDoc)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>اعتماد</span>
                  </button>
                </>
              ) : null}

              {detailDoc.status === 'approved' && canPost ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handlePost(detailDoc)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>ترحيل التوزيع</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal isOpen={rejectOpen} onClose={() => setRejectOpen(false)} title="سبب رفض محضر التوزيع">
        <form onSubmit={handleReject} className="space-y-4 text-xs">
          <textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="اذكر سبب الرفض..."
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            required
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={actionBusy}
              className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              تأكيد الرفض
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
