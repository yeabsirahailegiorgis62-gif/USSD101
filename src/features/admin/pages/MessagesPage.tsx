import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError } from '@/services/apiClient';
import { adminService } from '@/services/adminService';
import type { AdminMessageItem, PaginationMeta } from '@/types/admin.types';
import {
  EmptyState,
  ErrorBanner,
  formatDateTime,
  LoadingState,
  PaginationBar,
  StatusBadge,
} from '../components/AdminUi';

export function MessagesPage() {
  const [items, setItems] = useState<AdminMessageItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [search, setSearch] = useState('');
  const [isRead, setIsRead] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (page = 1) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await adminService.listMessages({
          search,
          isRead,
          page,
          limit: 20,
        });
        setItems(res.items);
        setMeta(res.pagination);
      } catch (err) {
        setError(
          err instanceof ApiRequestError
            ? err.message
            : 'Unable to load messages.',
        );
      } finally {
        setIsLoading(false);
      }
    },
    [search, isRead],
  );

  useEffect(() => {
    void load(1);
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-white border border-slate-200 p-4 flex flex-wrap items-center gap-3">
        <input
          type="search"
          placeholder="Search message text, customer, or reference..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full sm:flex-1 min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <select
          aria-label="Filter read status"
          value={isRead}
          onChange={(e) => setIsRead(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">All Messages</option>
          <option value="false">Unread</option>
          <option value="true">Read</option>
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load(meta.page)} />}

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        {isLoading ? (
          <LoadingState />
        ) : items.length === 0 ? (
          <EmptyState title="No messages found" />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                  <tr>
                    <th className="px-4 py-3">Sender</th>
                    <th className="px-4 py-3">Recipient</th>
                    <th className="px-4 py-3">Content</th>
                    <th className="px-4 py-3">Reference</th>
                    <th className="px-4 py-3">Read</th>
                    <th className="px-4 py-3">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {items.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/60 align-top">
                      <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">
                        {m.sender}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <p className="font-medium text-slate-900">
                          {m.user.fullName}
                        </p>
                        <p className="text-slate-500">{m.user.phoneNumber}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-700 whitespace-pre-line max-w-md">
                        {m.messageBody}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap">
                        {m.referenceNumber ?? '—'}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={m.isRead ? 'COMPLETED' : 'AVAILABLE'} />
                      </td>
                      <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                        {formatDateTime(m.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationBar meta={meta} onPageChange={(p) => void load(p)} />
          </>
        )}
      </div>
    </div>
  );
}

