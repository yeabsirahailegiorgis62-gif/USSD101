import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError } from '@/services/apiClient';
import { adminService } from '@/services/adminService';
import type { AdminAuditLogItem, PaginationMeta } from '@/types/admin.types';
import {
  EmptyState,
  ErrorBanner,
  formatDateTime,
  LoadingState,
  PaginationBar,
  StatusBadge,
} from '../components/AdminUi';

export function AuditLogsPage() {
  const [items, setItems] = useState<AdminAuditLogItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [search, setSearch] = useState('');
  const [outcome, setOutcome] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (page = 1) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await adminService.listAuditLogs({
          search,
          outcome,
          page,
          limit: 20,
        });
        setItems(res.items);
        setMeta(res.pagination);
      } catch (err) {
        setError(
          err instanceof ApiRequestError
            ? err.message
            : 'Unable to load audit logs.',
        );
      } finally {
        setIsLoading(false);
      }
    },
    [search, outcome],
  );

  useEffect(() => {
    void load(1);
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-white border border-slate-200 p-4 flex flex-wrap items-center gap-3">
        <input
          type="search"
          placeholder="Search admin identifier, action type, or target..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full sm:flex-1 min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <select
          aria-label="Filter outcome"
          value={outcome}
          onChange={(e) => setOutcome(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">All Outcomes</option>
          <option value="SUCCESS">SUCCESS</option>
          <option value="FAILURE">FAILURE</option>
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load(meta.page)} />}

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        {isLoading ? (
          <LoadingState />
        ) : items.length === 0 ? (
          <EmptyState title="No administrative audit logs found" />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Administrator</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Target</th>
                    <th className="px-4 py-3">Outcome</th>
                    <th className="px-4 py-3">Metadata</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {items.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/60 align-top">
                      <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {log.adminIdentifier}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-800">
                        {log.actionType}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {log.targetType}
                        {log.targetId ? ` (${log.targetId.slice(0, 8)})` : ''}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={log.outcome} />
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-600 max-w-xs break-all">
                        {log.metadata ? JSON.stringify(log.metadata) : '—'}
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

