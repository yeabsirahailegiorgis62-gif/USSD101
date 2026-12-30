import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError } from '@/services/apiClient';
import { adminService } from '@/services/adminService';
import type {
  AdminActivationItem,
  AdminGeneratedActivation,
  PaginationMeta,
} from '@/types/admin.types';
import {
  AdminModal,
  EmptyState,
  ErrorBanner,
  formatDateTime,
  LoadingState,
  PaginationBar,
  StatusBadge,
} from '../components/AdminUi';

const STATUS_LABELS: Record<string, string> = {
  AVAILABLE: 'Unused',
  ACTIVATED: 'Activated',
  EXPIRED: 'Expired',
  REVOKED: 'Revoked',
  USED: 'Activated',
  GENERATED: 'Unused',
};

function formatStatusLabel(status: string): string {
  return STATUS_LABELS[status.toUpperCase()] ?? status;
}

export function ActivationsPage() {
  const [items, setItems] = useState<AdminActivationItem[]>([]);
  const [summary, setSummary] = useState({
    available: 0,
    activated: 0,
    expired: 0,
    revoked: 0,
  });
  const [meta, setMeta] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [generatedCode, setGeneratedCode] =
    useState<AdminGeneratedActivation | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [revokeTarget, setRevokeTarget] = useState<AdminActivationItem | null>(
    null,
  );
  const [revokeReason, setRevokeReason] = useState('');
  const [isRevoking, setIsRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  const load = useCallback(
    async (page = 1) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await adminService.listActivations({
          search,
          status: statusFilter,
          page,
          limit: 20,
        });
        setItems(res.items);
        setMeta(res.pagination);
        if (res.summary) {
          setSummary(res.summary);
        }
      } catch (err) {
        setError(
          err instanceof ApiRequestError
            ? err.message
            : 'Unable to load activation codes.',
        );
      } finally {
        setIsLoading(false);
      }
    },
    [search, statusFilter],
  );

  useEffect(() => {
    void load(1);
  }, [load]);

  async function handleGenerate() {
    setGenerateError(null);
    setIsGenerating(true);
    try {
      const created = await adminService.generateActivation({ ttlHours: 24 });
      setGeneratedCode(created);
      setCopiedId(null);
      await load(1);
    } catch (err) {
      setGenerateError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to generate activation code.',
      );
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleCopyCode(text: string, id: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard API unavailable');
      }
    } catch {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        // Non-fatal fallback
      }
    }
    setCopiedId(id);
  }

  async function handleRevokeConfirm() {
    if (!revokeTarget) return;
    setIsRevoking(true);
    setRevokeError(null);
    try {
      await adminService.revokeActivation(revokeTarget.id, {
        reason: revokeReason.trim() || 'Revoked by administrator',
        revokeUser: revokeTarget.status === 'ACTIVATED',
      });
      setRevokeTarget(null);
      setRevokeReason('');
      await load(meta.page);
    } catch (err) {
      setRevokeError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to revoke activation.',
      );
    } finally {
      setIsRevoking(false);
    }
  }

  return (
    <div className="space-y-5">
      <p className="text-xs text-slate-500">
        Generate one-time 8-character activation codes (valid for 24 hours), copy codes, or revoke unused and active activations.
      </p>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">Unused</p>
          <p className="text-xl font-semibold text-blue-700 mt-1 tabular-nums">
            {summary.available}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">Activated</p>
          <p className="text-xl font-semibold text-emerald-700 mt-1 tabular-nums">
            {summary.activated}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">Expired</p>
          <p className="text-xl font-semibold text-slate-700 mt-1 tabular-nums">
            {summary.expired}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">Revoked</p>
          <p className="text-xl font-semibold text-red-700 mt-1 tabular-nums">
            {summary.revoked}
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Generate Activation Code
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Single-use 8-character code hashed in PostgreSQL and valid for 24 hours.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={isGenerating}
            className="rounded-lg bg-[#0464C5] hover:bg-blue-700 text-white text-sm font-medium px-4 py-2.5 transition-colors disabled:opacity-60 shrink-0"
          >
            {isGenerating ? 'Generating...' : 'Generate Activation Code'}
          </button>
        </div>

        {generateError && <ErrorBanner message={generateError} />}

        {generatedCode && (
          <div
            data-testid="generated-activation-banner"
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
                One-Time Activation Code Generated
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <code
                  data-testid="generated-activation-code"
                  className="text-lg font-mono font-bold tracking-widest text-slate-900 bg-white px-3.5 py-1.5 rounded-lg border border-emerald-200"
                >
                  {generatedCode.activationCode}
                </code>
              </div>
              <p className="text-[11px] text-emerald-800">
                Copy and share this code now. Expires{' '}
                {formatDateTime(generatedCode.expiresAt)} (24 hours).
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  void handleCopyCode(generatedCode.activationCode, generatedCode.id)
                }
                className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium transition-colors"
              >
                {copiedId === generatedCode.id ? 'Copied' : 'Copy Code'}
              </button>
              <button
                type="button"
                onClick={() => setGeneratedCode(null)}
                className="px-3 py-2 rounded-lg border border-emerald-300 text-emerald-900 text-xs font-medium hover:bg-emerald-100"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row gap-3 justify-between">
          <div className="flex flex-1 flex-wrap gap-2.5">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by activation ID or installation ID..."
              className="flex-1 min-w-[220px] rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by activation status"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">All Statuses</option>
              <option value="AVAILABLE">Unused</option>
              <option value="ACTIVATED">Activated</option>
              <option value="EXPIRED">Expired</option>
              <option value="REVOKED">Revoked</option>
            </select>
          </div>
          <button
            type="button"
            onClick={() => void load(meta.page)}
            className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 shrink-0"
          >
            Refresh
          </button>
        </div>

        {error && (
          <div className="p-4">
            <ErrorBanner message={error} onRetry={() => void load(meta.page)} />
          </div>
        )}

        {isLoading ? (
          <LoadingState label="Loading activation codes..." />
        ) : items.length === 0 ? (
          <EmptyState
            title="No activation codes found"
            description="Click Generate Activation Code above or clear filters."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 font-medium">Code ID</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Created</th>
                  <th className="px-4 py-3 font-medium">Expires</th>
                  <th className="px-4 py-3 font-medium">Activated At</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => {
                  const canRevoke =
                    item.status === 'AVAILABLE' || item.status === 'ACTIVATED';
                  const statusLabel = formatStatusLabel(item.status);

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-mono font-medium text-slate-900">
                          {item.id.slice(0, 8)}
                        </p>
                        {item.installationId && (
                          <p className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[200px]">
                            Device: {item.installationId.slice(0, 12)}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <StatusBadge status={statusLabel} />
                        </div>
                        {item.revokedReason && (
                          <p className="text-[11px] text-slate-500 mt-1 max-w-[200px] truncate">
                            {item.revokedReason}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        {formatDateTime(item.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        {formatDateTime(item.expiresAt)}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        {formatDateTime(item.activatedAt)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {canRevoke ? (
                          <button
                            type="button"
                            onClick={() => {
                              setRevokeError(null);
                              setRevokeReason('');
                              setRevokeTarget(item);
                            }}
                            className="px-2.5 py-1.5 rounded-md border border-red-200 bg-red-50 text-red-700 font-medium hover:bg-red-100"
                          >
                            {item.status === 'ACTIVATED'
                              ? 'Revoke Activation'
                              : 'Revoke Code'}
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <PaginationBar meta={meta} onPageChange={(p) => void load(p)} />
      </div>

      {revokeTarget && (
        <AdminModal
          title={
            revokeTarget.status === 'ACTIVATED'
              ? 'Revoke Active Activation'
              : 'Revoke Unused Activation Code'
          }
          onClose={() => setRevokeTarget(null)}
        >
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              {revokeTarget.status === 'ACTIVATED'
                ? `Revoke activation ${revokeTarget.id.slice(0, 8)}? The device will lose access as soon as it synchronizes with the backend.`
                : `Revoke unused activation code ${revokeTarget.id.slice(0, 8)}? It will immediately stop working.`}
            </p>
            <div>
              <label
                htmlFor="revoke-code-reason"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Reason
              </label>
              <input
                id="revoke-code-reason"
                type="text"
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                placeholder="Reason for revocation..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            {revokeError && <ErrorBanner message={revokeError} />}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRevokeTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isRevoking}
                onClick={() => void handleRevokeConfirm()}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium disabled:opacity-60"
              >
                {isRevoking ? 'Revoking...' : 'Confirm Revoke'}
              </button>
            </div>
          </div>
        </AdminModal>
      )}
    </div>
  );
}
