import {Mail, Send} from 'lucide-react';
import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {Modal} from '@/src/components/ui/Modal';
import {StatusLabel} from '@/src/components/ui/StatusLabel';
import {DEPARTMENTS_CATALOG} from '@/src/config/navigation';
import {useAuth} from '@/src/contexts/AuthContext';
import {useToast} from '@/src/contexts/ToastContext';
import {erpDataService, type DirectoryRecipient} from '@/src/services/erpDataService';
import type {DepartmentCode, MessageItem} from '@/src/types/erp';

interface MessagesPageProps {
  onUnreadCountChange: (count: number) => void;
}

export function MessagesPage({onUnreadCountChange}: MessagesPageProps) {
  const {user, isDemoMode} = useAuth();
  const {pushToast} = useToast();

  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [directory, setDirectory] = useState<DirectoryRecipient[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [sending, setSending] = useState(false);

  const [recipientId, setRecipientId] = useState('');
  const [departmentCode, setDepartmentCode] = useState<DepartmentCode | ''>('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [msgs, usersList] = await Promise.all([
        erpDataService.fetchMessages(isDemoMode, user.id),
        erpDataService.fetchMessageDirectory(isDemoMode).catch(() => []),
      ]);
      setMessages(msgs);
      setDirectory(usersList.filter((u) => u.id !== user.id));
      onUnreadCountChange(msgs.filter((m) => m.recipientId === user.id && !m.isRead).length);
      if (msgs.length > 0 && !selectedId) {
        setSelectedId(msgs[0].id);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'تعذر تحميل الرسائل.');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode, onUnreadCountChange, selectedId, user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSelectMessage = async (msg: MessageItem) => {
    setSelectedId(msg.id);
    if (user && msg.recipientId === user.id && !msg.isRead) {
      try {
        await erpDataService.markMessageRead(isDemoMode, msg.id);
        setMessages((prev) => {
          const next = prev.map((item) =>
            item.id === msg.id ? {...item, isRead: true, readAt: new Date().toISOString()} : item,
          );
          onUnreadCountChange(next.filter((m) => m.recipientId === user.id && !m.isRead).length);
          return next;
        });
      } catch {
        // Ignore non-blocking read-status sync errors
      }
    }
  };

  const handleComposeOpen = () => {
    setRecipientId(directory[0]?.id || '');
    setDepartmentCode('');
    setSubject('');
    setBody('');
    setComposeOpen(true);
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !recipientId || !subject.trim() || !body.trim()) {
      pushToast({
        type: 'warning',
        title: 'يرجى إكمال حقول الرسالة',
        description: 'حدد المستلم وأدخل الموضوع ونص الرسالة.',
      });
      return;
    }

    setSending(true);
    try {
      const sent = await erpDataService.sendMessage(isDemoMode, user, {
        recipientId,
        subject,
        body,
        departmentCode: departmentCode || null,
      });
      setMessages((prev) => [sent, ...prev]);
      setSelectedId(sent.id);
      setComposeOpen(false);
      pushToast({type: 'success', title: 'تم إرسال الرسالة الداخلية'});
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'تعذر إرسال الرسالة',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSending(false);
    }
  };

  const selectedMessage = messages.find((m) => m.id === selectedId) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">المراسلات الداخلية</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            تبادل الرسائل الرسمية المرتبطة بالأقسام بين مستخدمي المنشأة المعتمدين.
          </p>
        </div>
        <button
          type="button"
          onClick={handleComposeOpen}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600"
        >
          <Send className="h-4 w-4" />
          <span>رسالة جديدة</span>
        </button>
      </div>

      {loadError ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {loadError}
        </div>
      ) : null}

      {loading ? (
        <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
      ) : messages.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-14 text-center dark:border-slate-800 dark:bg-slate-900">
          <Mail className="h-8 w-8 text-slate-300 dark:text-slate-600" />
          <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">صندوق الرسائل فارغ</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            يمكنك بدء أول مراسلة رسمية عبر زر رسالة جديدة.
          </p>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white lg:col-span-5 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {messages.map((msg) => {
              const isSelected = msg.id === selectedId;
              return (
                <button
                  key={msg.id}
                  type="button"
                  onClick={() => void handleSelectMessage(msg)}
                  className={`block w-full p-4 text-right transition-colors ${
                    isSelected
                      ? 'bg-teal-50/70 dark:bg-teal-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {msg.senderId === user?.id ? `إلى: ${msg.recipientName}` : msg.senderName}
                    </span>
                    <StatusLabel
                      tone={msg.isRead ? 'neutral' : 'warning'}
                      label={msg.isRead ? 'مقروءة' : 'جديدة'}
                    />
                  </div>
                  <p className="mt-1 truncate text-sm font-medium text-slate-800 dark:text-slate-200">
                    {msg.subject}
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-slate-400">
                    {new Date(msg.createdAt).toLocaleString('ar-SA')}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            {selectedMessage ? (
              <div className="space-y-4">
                <div className="border-b border-slate-100 pb-4 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>من: {selectedMessage.senderName}</span>
                    <span aria-hidden="true">·</span>
                    <span>إلى: {selectedMessage.recipientName}</span>
                    {selectedMessage.departmentCode ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{DEPARTMENTS_CATALOG[selectedMessage.departmentCode]?.nameAr}</span>
                      </>
                    ) : null}
                  </div>
                  <h2 className="mt-2 text-lg font-bold text-slate-900 dark:text-slate-100">
                    {selectedMessage.subject}
                  </h2>
                  <p className="mt-1 font-mono text-xs text-slate-400">
                    {new Date(selectedMessage.createdAt).toLocaleString('ar-SA')}
                  </p>
                </div>
                <p className="whitespace-pre-line text-sm leading-7 text-slate-700 dark:text-slate-300">
                  {selectedMessage.body}
                </p>
              </div>
            ) : (
              <p className="py-12 text-center text-xs text-slate-500">اختر رسالة لعرض تفاصيلها.</p>
            )}
          </div>
        </div>
      )}

      <Modal
        isOpen={composeOpen}
        onClose={() => setComposeOpen(false)}
        title="إرسال رسالة داخلية"
        description="تُحفظ المراسلات في جدول messages مع التحقق من هوية المرسل."
      >
        <form onSubmit={handleSend} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                المستلم *
              </label>
              <select
                required
                value={recipientId}
                onChange={(e) => setRecipientId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {directory.length === 0 ? (
                  <option value="">لا يوجد مستخدمون آخرون متاحون</option>
                ) : (
                  directory.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.fullName} ({person.roleNameAr})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                القسم ذو الصلة
              </label>
              <select
                value={departmentCode}
                onChange={(e) => setDepartmentCode(e.target.value as DepartmentCode | '')}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">عام</option>
                {Object.values(DEPARTMENTS_CATALOG).map((dept) => (
                  <option key={dept.code} value={dept.code}>
                    {dept.nameAr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              الموضوع *
            </label>
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              نص الرسالة *
            </label>
            <textarea
              required
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setComposeOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={sending || directory.length === 0}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
            >
              {sending ? 'جارٍ الإرسال...' : 'إرسال الرسالة'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
