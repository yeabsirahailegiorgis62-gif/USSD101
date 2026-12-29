import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiRequestError } from '@/services/apiClient';
import { messagesService } from '@/services/messagesService';
import { transactionsService } from '@/services/transactionsService';
import type { SimulatedMessage, TransactionReceipt } from '@/types/api.types';
import {
  normalizeMessageDisplay,
  normalizeMessageSenderLabel,
  tokenizeMessageLinks,
} from '@/utils/messageFormatting';

function formatShortTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDetailHeaderTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: 'short',
  });
}

function formatDateDivider(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

function formatReceiptDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function MessagesScreen() {
  const [messages, setMessages] = useState<SimulatedMessage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'inbox' | 'thread' | 'detail'>(
    'inbox',
  );
  const [selectedMessage, setSelectedMessage] =
    useState<SimulatedMessage | null>(null);
  const [receipt, setReceipt] = useState<TransactionReceipt | null>(null);
  const [isLoadingReceipt, setIsLoadingReceipt] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState(false);

  const loadMessages = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const items = await messagesService.listMessages();
      setMessages(items);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to load messages.',
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  const unreadCount = useMemo(
    () => messages.filter((m) => !m.isRead).length,
    [messages],
  );

  // Thread messages sorted oldest-to-newest so scrolling down reaches latest
  const threadMessages = useMemo(
    () => [...messages].reverse(),
    [messages],
  );

  async function markThreadRead(itemsToMark: SimulatedMessage[]) {
    const unread = itemsToMark.filter((m) => !m.isRead);
    if (unread.length === 0) {
      return;
    }
    await Promise.allSettled(
      unread.map((m) => messagesService.markAsRead(m.id)),
    );
    setMessages((prev) =>
      prev.map((m) => (m.isRead ? m : { ...m, isRead: true })),
    );
  }

  async function openThread() {
    setViewMode('thread');
    await markThreadRead(messages);
  }

  async function handleOpenDetail(msg: SimulatedMessage) {
    setSelectedMessage(msg);
    setReceipt(null);
    setCopiedNotice(false);
    setViewMode('detail');

    if (!msg.isRead) {
      try {
        await messagesService.markAsRead(msg.id);
        setMessages((prev) =>
          prev.map((m) => (m.id === msg.id ? { ...m, isRead: true } : m)),
        );
        setSelectedMessage({ ...msg, isRead: true });
      } catch {
        // Non-blocking
      }
    }
  }

  async function handleViewReceipt(transactionId: string) {
    setIsLoadingReceipt(true);
    try {
      const data = await transactionsService.getReceipt(transactionId);
      setReceipt(data);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to load transaction receipt.',
      );
    } finally {
      setIsLoadingReceipt(false);
    }
  }

  async function handleCopyText(text: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedNotice(true);
        window.setTimeout(() => setCopiedNotice(false), 2000);
      }
    } catch {
      // Clipboard unavailable in restricted context
    }
  }

  // Reference Full-Screen Message Detail View ("View all >")
  if (viewMode === 'detail' && selectedMessage) {
    return (
      <section
        aria-label="Message details"
        className="flex-1 min-h-0 flex flex-col bg-black overflow-hidden"
      >
        <header className="shrink-0 flex items-center gap-3 px-4 pt-3 pb-3 border-b border-neutral-900 bg-black">
          <button
            type="button"
            aria-label="Back to conversation"
            onClick={() => {
              setSelectedMessage(null);
              setReceipt(null);
              setViewMode('thread');
            }}
            className="p-2 -ml-2 rounded-full text-neutral-200 hover:bg-neutral-900 active:bg-neutral-800 transition-colors shrink-0"
          >
            <svg
              className="w-5 h-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M19 12H5" />
              <path d="m12 19-7-7 7-7" />
            </svg>
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-semibold text-white truncate">
              {normalizeMessageSenderLabel(selectedMessage.sender)}
            </h1>
            <p className="text-xs text-neutral-400">
              {formatDetailHeaderTime(selectedMessage.createdAt)}
            </p>
          </div>
        </header>

        <div
          data-testid="message-detail-scroll"
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y px-5 pt-4 pb-10 space-y-5"
        >
          <div className="text-[15px] leading-relaxed text-neutral-100 whitespace-pre-line break-words [overflow-wrap:anywhere] select-text">
            {tokenizeMessageLinks(
              normalizeMessageDisplay(selectedMessage.messageBody),
            ).map((segment, index) => {
              if (segment.type === 'receipt-link') {
                return selectedMessage.transactionId ? (
                  <button
                    key={index}
                    type="button"
                    onClick={() =>
                      void handleViewReceipt(selectedMessage.transactionId!)
                    }
                    className="inline text-left text-[#6ea8fe] underline underline-offset-2 break-all"
                  >
                    {segment.value}
                  </button>
                ) : (
                  <span
                    key={index}
                    className="text-[#6ea8fe] underline underline-offset-2 break-all"
                  >
                    {segment.value}
                  </span>
                );
              }
              if (segment.type === 'feedback-link') {
                return (
                  <span
                    key={index}
                    className="text-[#6ea8fe] underline underline-offset-2 break-all"
                  >
                    {segment.value}
                  </span>
                );
              }
              return <span key={index}>{segment.value}</span>;
            })}
          </div>

          {selectedMessage.transactionId && !receipt && (
            <button
              type="button"
              disabled={isLoadingReceipt}
              onClick={() =>
                void handleViewReceipt(selectedMessage.transactionId!)
              }
              className="w-full rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 py-3 text-sm font-medium text-cbe-callGreen transition-colors"
            >
              {isLoadingReceipt
                ? 'Loading Receipt...'
                : 'View Receipt'}
            </button>
          )}

          {receipt && (
            <div
              data-testid="transaction-receipt-card"
              className="rounded-2xl bg-[#18181b] border border-neutral-800 border-t-[3px] border-t-[#7b2cbf] overflow-hidden text-xs text-neutral-200 break-words [overflow-wrap:anywhere]"
            >
              <div className="px-4 pt-4 pb-3 border-b border-neutral-800/80 text-center space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
                  Commercial Bank of Ethiopia
                </p>
                <p className="text-xs text-neutral-400">Transaction Receipt</p>
                <p className="pt-1 text-xl font-bold tracking-tight text-white tabular-nums">
                  {receipt.receiptData.currency} {receipt.receiptData.amount}
                </p>
              </div>

              <dl className="divide-y divide-neutral-800/70 px-4">
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-neutral-400 shrink-0">
                    Transaction status
                  </dt>
                  <dd className="font-semibold text-emerald-400 text-right">
                    {receipt.receiptData.status}
                  </dd>
                </div>

                <div className="py-2.5 flex items-start justify-between gap-3">
                  <dt className="text-neutral-400 shrink-0">From</dt>
                  <dd className="text-right space-y-0.5 min-w-0">
                    {receipt.receiptData.fromOwnerName && (
                      <p className="font-medium text-white">
                        {receipt.receiptData.fromOwnerName}
                      </p>
                    )}
                    <p className="text-neutral-300 tabular-nums">
                      {receipt.receiptData.fromAccountLabel} &middot;{' '}
                      {receipt.receiptData.fromAccountNumber}
                    </p>
                  </dd>
                </div>

                <div className="py-2.5 flex items-start justify-between gap-3">
                  <dt className="text-neutral-400 shrink-0">To</dt>
                  <dd className="text-right space-y-0.5 min-w-0">
                    <p className="font-medium text-white">
                      {receipt.receiptData.toRecipientName}
                    </p>
                    <p className="text-neutral-300 tabular-nums">
                      {receipt.receiptData.toAccountNumber}
                    </p>
                  </dd>
                </div>

                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-neutral-400 shrink-0">Date</dt>
                  <dd className="text-neutral-100 text-right tabular-nums">
                    {formatReceiptDateTime(receipt.receiptData.date)}
                  </dd>
                </div>

                <div className="py-2.5 flex items-start justify-between gap-3">
                  <dt className="text-neutral-400 shrink-0">Reference</dt>
                  <dd className="text-right space-y-0.5 min-w-0">
                    <p className="font-mono font-medium text-white">
                      {receipt.referenceNumber}
                    </p>
                    <p className="text-[11px] font-mono text-neutral-400">
                      Receipt: {receipt.receiptReference}
                    </p>
                  </dd>
                </div>

                {receipt.receiptData.reason && (
                  <div className="py-2.5 flex items-start justify-between gap-3">
                    <dt className="text-neutral-400 shrink-0">Reason</dt>
                    <dd className="text-neutral-200 text-right">
                      {receipt.receiptData.reason}
                    </dd>
                  </div>
                )}

                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-neutral-400 shrink-0">Service Charge</dt>
                  <dd className="text-neutral-200 text-right tabular-nums">
                    {receipt.receiptData.currency}{' '}
                    {receipt.receiptData.serviceCharge}
                  </dd>
                </div>

                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-neutral-400 shrink-0">VAT (15%)</dt>
                  <dd className="text-neutral-200 text-right tabular-nums">
                    {receipt.receiptData.currency} {receipt.receiptData.vat}
                  </dd>
                </div>

                {(() => {
                  const drVal =
                    receipt.receiptData.disasterRecovery ??
                    (
                      Math.max(
                        0,
                        Math.round(
                          (Number(receipt.receiptData.totalDebit) -
                            Number(receipt.receiptData.amount) -
                            Number(receipt.receiptData.serviceCharge) -
                            Number(receipt.receiptData.vat)) *
                            100,
                        ),
                      ) / 100
                    ).toFixed(2);
                  return Number(drVal) > 0 ? (
                    <div className="py-2.5 flex items-center justify-between gap-3">
                      <dt className="text-neutral-400 shrink-0">
                        Disaster Recovery (5%)
                      </dt>
                      <dd className="text-neutral-200 text-right tabular-nums">
                        {receipt.receiptData.currency} {drVal}
                      </dd>
                    </div>
                  ) : null;
                })()}

                <div className="py-2.5 flex items-center justify-between gap-3 font-semibold text-white">
                  <dt className="shrink-0">Total</dt>
                  <dd className="text-right tabular-nums">
                    {receipt.receiptData.currency}{' '}
                    {receipt.receiptData.totalDebit}
                  </dd>
                </div>
              </dl>

              <div className="px-4 py-2.5 bg-neutral-900/70 border-t border-neutral-800/80 text-center text-[11px] text-neutral-400">
                Thank you for banking with Commercial Bank of Ethiopia.
              </div>
            </div>
          )}
        </div>

        <footer className="shrink-0 border-t border-neutral-900 bg-black px-6 py-2.5 flex items-center justify-around">
          <button
            type="button"
            onClick={() => void handleCopyText(selectedMessage.messageBody)}
            className="flex flex-col items-center gap-0.5 text-[11px] text-neutral-300 hover:text-white py-1 px-4"
          >
            <span>{copiedNotice ? 'Copied' : 'Copy text'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedMessage(null);
              setReceipt(null);
              setViewMode('thread');
            }}
            className="flex flex-col items-center gap-0.5 text-[11px] text-neutral-300 hover:text-white py-1 px-4"
          >
            <span>Back to thread</span>
          </button>
        </footer>
      </section>
    );
  }

  // Reference CBE Conversation Thread View (rounded dark cards + "View all >")
  if (viewMode === 'thread') {
    return (
      <section
        aria-label="CBE conversation"
        className="flex-1 min-h-0 flex flex-col bg-black overflow-hidden"
      >
        <header className="shrink-0 flex items-center justify-between gap-2 px-4 pt-3 pb-3 border-b border-neutral-900 bg-black">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              aria-label="Back to conversations"
              onClick={() => setViewMode('inbox')}
              className="p-2 -ml-2 rounded-full text-neutral-200 hover:bg-neutral-900 active:bg-neutral-800 transition-colors shrink-0"
            >
              <svg
                className="w-5 h-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M19 12H5" />
                <path d="m12 19-7-7 7-7" />
              </svg>
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-white truncate">
                CBE
              </h1>
              <p className="text-[11px] text-neutral-400">
                Mobile banking notifications
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadMessages()}
            className="text-xs text-neutral-400 hover:text-white px-2 py-1 shrink-0"
          >
            Refresh
          </button>
        </header>

        <div
          data-testid="messages-thread-scroll"
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y px-4 pt-3 pb-10 space-y-4"
        >
          {threadMessages.length === 0 ? (
            <div className="py-16 text-center text-xs text-neutral-500">
              No messages yet.
            </div>
          ) : (
            threadMessages.map((msg, idx) => {
              const prevMsg = threadMessages[idx - 1];
              const showDateDivider =
                !prevMsg ||
                formatDateDivider(msg.createdAt) !==
                  formatDateDivider(prevMsg.createdAt);

              return (
                <div key={msg.id} className="space-y-3">
                  {showDateDivider && (
                    <div className="text-center text-[11px] text-neutral-400 py-1">
                      {formatDateDivider(msg.createdAt)}
                    </div>
                  )}

                  <div className="flex items-end gap-2 max-w-[92%]">
                    <div className="flex-1 min-w-0 rounded-2xl bg-[#222222] border border-neutral-800/80 px-4 pt-3.5 pb-2.5 text-[14px] leading-relaxed text-neutral-100">
                      <p className="whitespace-pre-line break-words [overflow-wrap:anywhere]">
                        {tokenizeMessageLinks(
                          normalizeMessageDisplay(msg.messageBody),
                        ).map((segment, index) =>
                          segment.type === 'text' ? (
                            <span key={index}>{segment.value}</span>
                          ) : (
                            <span
                              key={index}
                              className="text-[#6ea8fe] underline underline-offset-2 break-all"
                            >
                              {segment.value}
                            </span>
                          ),
                        )}
                      </p>

                      <button
                        type="button"
                        onClick={() => void handleOpenDetail(msg)}
                        className="mt-3 pt-2.5 border-t border-neutral-700/60 w-full flex items-center justify-between text-xs font-medium text-neutral-200 hover:text-white"
                      >
                        <span>View all</span>
                        <span aria-hidden="true">&gt;</span>
                      </button>
                    </div>
                    <span className="text-[11px] text-neutral-500 tabular-nums shrink-0 pb-1">
                      {formatShortTime(msg.createdAt)}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    );
  }

  // Reference Inbox Conversation List View
  const latestMessage = messages[0] ?? null;

  return (
    <section
      aria-label="Messages inbox"
      className="flex-1 min-h-0 flex flex-col bg-black overflow-hidden"
    >
      <header className="shrink-0 flex items-center justify-between px-5 pt-4 pb-3 border-b border-neutral-900 bg-black">
        <div>
          <h1 className="text-lg font-semibold text-white">Messages</h1>
          {unreadCount > 0 && (
            <p className="text-xs text-neutral-400 mt-0.5">
              {unreadCount} unread message{unreadCount === 1 ? '' : 's'}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => void loadMessages()}
          className="text-xs text-neutral-400 hover:text-white transition-colors"
        >
          Refresh
        </button>
      </header>

      <div
        data-testid="messages-inbox-scroll"
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y px-4 pt-3 pb-10 space-y-3"
      >
        {error && (
          <div
            role="alert"
            className="rounded-xl bg-red-950/50 border border-red-900/70 px-3.5 py-2.5 text-xs text-red-300"
          >
            {error}
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center justify-center py-20">
            <span
              aria-label="Loading messages"
              className="w-6 h-6 rounded-full border-2 border-neutral-800 border-t-cbe-callGreen animate-spin"
            />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center px-4 py-16">
            <div className="w-12 h-12 rounded-2xl bg-neutral-900 border border-neutral-800 flex items-center justify-center text-neutral-400 mb-4">
              <svg
                className="w-6 h-6"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
            </div>
            <h2 className="text-sm font-medium text-neutral-200 mb-1">
              No messages yet
            </h2>
            <p className="text-xs text-neutral-500 max-w-[260px] leading-relaxed">
              Banking SMS notifications will appear here after you complete a
              USSD transfer.
            </p>
          </div>
        ) : (
          <>
            {unreadCount > 0 && (
              <div className="rounded-2xl bg-neutral-900/70 border border-neutral-800/80 py-5 px-4 text-center space-y-2.5">
                <p className="text-lg font-medium text-white">
                  {unreadCount} unread message{unreadCount === 1 ? '' : 's'}
                </p>
                <button
                  type="button"
                  onClick={() => void openThread()}
                  className="px-5 py-1.5 rounded-full bg-neutral-800 hover:bg-neutral-700 text-xs font-medium text-white transition-colors"
                >
                  View
                </button>
              </div>
            )}

            {latestMessage && (
              <button
                type="button"
                onClick={() => void openThread()}
                className="w-full text-left rounded-2xl bg-[#181818] hover:bg-[#222222] border border-neutral-800/70 p-3.5 flex items-center gap-3 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white truncate">
                      {normalizeMessageSenderLabel(latestMessage.sender)}
                    </span>
                    <span className="text-[11px] text-neutral-400 tabular-nums shrink-0">
                      {formatShortTime(latestMessage.createdAt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-1">
                    <p className="text-xs text-neutral-400 line-clamp-2 break-words">
                      {normalizeMessageDisplay(latestMessage.messageBody).replace(/\n+/g, ' ')}
                    </p>
                    {unreadCount > 0 && (
                      <span className="w-5 h-5 rounded-full bg-amber-600 text-[11px] font-semibold text-white flex items-center justify-center shrink-0">
                        {unreadCount}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
