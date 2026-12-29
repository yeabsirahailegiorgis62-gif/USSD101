import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiRequestError } from '@/services/apiClient';
import { adminService } from '@/services/adminService';
import type {
  AdminAccessRequestItem,
  AdminActivationItem,
  AdminCustomerItem,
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

interface ActivationsPageProps {
  onPendingCountChange?: (count: number) => void;
}

export function ActivationsPage({
  onPendingCountChange,
}: ActivationsPageProps = {}) {
  const [items, setItems] = useState<AdminActivationItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [summary, setSummary] = useState({
    available: 0,
    activated: 0,
    expired: 0,
    revoked: 0,
  });
  const [customers, setCustomers] = useState<AdminCustomerItem[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [ttlHours, setTtlHours] = useState(24);
  const [userId, setUserId] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generated, setGenerated] = useState<AdminGeneratedActivation | null>(
    null,
  );
  const [generatedMeta, setGeneratedMeta] = useState<{
    email?: string;
    phoneNumber?: string;
    accountNumber?: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const [requests, setRequests] = useState<AdminAccessRequestItem[]>([]);
  const [requestMeta, setRequestMeta] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [requestSearch, setRequestSearch] = useState('');
  const [requestSummary, setRequestSummary] = useState({
    pending: 0,
    approved: 0,
    rejected: 0,
  });
  const [requestStatusFilter, setRequestStatusFilter] = useState('PENDING');
  const [isLoadingRequests, setIsLoadingRequests] = useState(true);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [requestNotice, setRequestNotice] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] =
    useState<AdminAccessRequestItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [isRejecting, setIsRejecting] = useState(false);

  const [revokeTarget, setRevokeTarget] = useState<AdminActivationItem | null>(
    null,
  );
  const [revokeReason, setRevokeReason] = useState('');
  const [revokeUserToo, setRevokeUserToo] = useState(false);
  const [isRevoking, setIsRevoking] = useState(false);
  const requestSeqRef = useRef(0);
  const activationSeqRef = useRef(0);

  const loadRequests = useCallback(
    async (page = 1, silent = false) => {
      const seq = ++requestSeqRef.current;
      if (!silent) {
        setIsLoadingRequests(true);
        setRequestError(null);
      }
      try {
        const res = await adminService.listAccessRequests({
          status: requestStatusFilter || undefined,
          search: requestSearch,
          page,
          limit: 20,
        });
        if (seq !== requestSeqRef.current) {
          return;
        }
        if (res.items.length === 0 && page > 1 && res.pagination.totalPages < page) {
          await loadRequests(res.pagination.totalPages, silent);
          return;
        }
        setRequests(res.items);
        setRequestMeta(res.pagination);
        setRequestSummary(res.summary);
        onPendingCountChange?.(res.summary.pending);
      } catch (err) {
        if (seq !== requestSeqRef.current) {
          return;
        }
        if (!silent) {
          setRequestError(
            err instanceof ApiRequestError
              ? err.message
              : 'Unable to load customer access requests.',
          );
        }
      } finally {
        if (seq === requestSeqRef.current && !silent) {
          setIsLoadingRequests(false);
        }
      }
    },
    [requestStatusFilter, requestSearch, onPendingCountChange],
  );

  const load = useCallback(
    async (page = 1, silent = false) => {
      const seq = ++activationSeqRef.current;
      if (!silent) {
        setIsLoading(true);
        setError(null);
      }
      try {
        const res = await adminService.listActivations({
          search,
          status: statusFilter,
          page,
          limit: 20,
        });
        if (seq !== activationSeqRef.current) {
          return;
        }
        if (res.items.length === 0 && page > 1 && res.pagination.totalPages < page) {
          await load(res.pagination.totalPages, silent);
          return;
        }
        setItems(res.items);
        setMeta(res.pagination);
        if (res.summary) {
          setSummary(res.summary);
        }
      } catch (err) {
        if (seq !== activationSeqRef.current) {
          return;
        }
        if (!silent) {
          setError(
            err instanceof ApiRequestError
              ? err.message
              : 'Unable to load activation records.',
          );
        }
      } finally {
        if (seq === activationSeqRef.current && !silent) {
          setIsLoading(false);
        }
      }
    },
    [search, statusFilter],
  );

  useEffect(() => {
    void load(1, false);
  }, [load]);

  useEffect(() => {
    void loadRequests(1, false);
  }, [loadRequests]);

  useEffect(() => {
    const refreshSilently = () => {
      if (document.visibilityState === 'hidden') {
        return;
      }
      void loadRequests(requestMeta.page, true);
      void load(meta.page, true);
    };

    const interval = window.setInterval(refreshSilently, 5000);
    window.addEventListener('focus', refreshSilently);
    document.addEventListener('visibilitychange', refreshSilently);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshSilently);
      document.removeEventListener('visibilitychange', refreshSilently);
    };
  }, [loadRequests, load, requestMeta.page, meta.page]);

  const reloadCustomersDropdown = useCallback(() => {
    void adminService
      .listCustomers({ limit: 100 })
      .then((res) => setCustomers(res.items))
      .catch(() => {
        // Non-blocking: optional binding selector
      });
  }, []);

  useEffect(() => {
    reloadCustomersDropdown();
  }, [reloadCustomersDropdown]);

  async function handleGenerate(event: FormEvent) {
    event.preventDefault();
    setIsGenerating(true);
    setError(null);
    setCopiedCode(false);
    setGeneratedMeta(null);
    try {
      const created = await adminService.generateActivation({
        ttlHours,
        ...(userId.trim() ? { userId: userId.trim() } : {}),
      });
      setGenerated(created);
      setUserId('');
      await load(1, false);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to generate activation code.',
      );
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleApproveRequest(req: AdminAccessRequestItem) {
    setApprovingId(req.id);
    setRequestError(null);
    setRequestNotice(null);
    setCopiedCode(false);
    try {
      const res = await adminService.approveAccessRequest(req.id, { ttlHours });
      setGenerated(res.activation);
      setGeneratedMeta({
        email: res.email,
        phoneNumber: res.phoneNumber,
        accountNumber: res.accountNumber,
      });
      setRequestNotice(
        `Activation key ${res.activation.activationCode} issued for ${res.email} (Mobile: ${res.phoneNumber}). Share it with the customer.`,
      );
      await Promise.all([load(1, true), loadRequests(requestMeta.page, true)]);
      reloadCustomersDropdown();
    } catch (err) {
      setRequestError(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to approve request and issue activation key.',
      );
    } finally {
      setApprovingId(null);
    }
  }

  async function handleRejectRequest() {
    if (!rejectTarget) {
      return;
    }
    setIsRejecting(true);
    setRequestError(null);
    setRequestNotice(null);
    const rejectedEmail = rejectTarget.email;
    try {
      await adminService.rejectAccessRequest(rejectTarget.id, {
        reason: rejectReason.trim() || 'Declined from Admin Dashboard',
      });
      setRejectTarget(null);
      setRejectReason('');
      setRequestNotice(`Access request declined for ${rejectedEmail}.`);
      await loadRequests(requestMeta.page, true);
    } catch (err) {
      setRequestError(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to reject access request.',
      );
    } finally {
      setIsRejecting(false);
    }
  }

  async function handleCopyGeneratedCode(code: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        setCopiedCode(true);
      }
    } catch {
      // Clipboard unavailable in restricted browser contexts
    }
  }

  async function handleRevoke() {
    if (!revokeTarget) {
      return;
    }
    setIsRevoking(true);
    setError(null);
    try {
      await adminService.revokeActivation(revokeTarget.id, {
        reason: revokeReason.trim() || 'Revoked from Admin Dashboard',
        revokeUser: revokeUserToo,
      });
      setRevokeTarget(null);
      setRevokeReason('');
      await load(meta.page);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to revoke activation.',
      );
    } finally {
      setIsRevoking(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Status Summary KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { key: 'AVAILABLE', label: 'Unused (Available)', count: summary.available, cls: 'text-blue-700' },
          { key: 'ACTIVATED', label: 'Activated', count: summary.activated, cls: 'text-emerald-700' },
          { key: 'EXPIRED', label: 'Expired', count: summary.expired, cls: 'text-amber-700' },
          { key: 'REVOKED', label: 'Revoked', count: summary.revoked, cls: 'text-red-700' },
        ].map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={() =>
              setStatusFilter((prev) => (prev === card.key ? '' : card.key))
            }
            className={`text-left rounded-xl bg-white border p-3.5 transition-colors ${
              statusFilter === card.key
                ? 'border-blue-600 ring-1 ring-blue-600'
                : 'border-slate-200 hover:bg-slate-50'
            }`}
          >
            <p className="text-[11px] font-medium text-slate-500">{card.label}</p>
            <p className={`text-xl font-semibold tabular-nums mt-0.5 ${card.cls}`}>
              {card.count}
            </p>
          </button>
        ))}
      </div>

      {/* Generate Code Form */}
      <form
        onSubmit={handleGenerate}
        className="rounded-xl bg-white border border-slate-200 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label
              htmlFor="act-ttl"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Validity (Hours)
            </label>
            <input
              id="act-ttl"
              type="number"
              min={1}
              max={720}
              value={ttlHours}
              onChange={(e) => setTtlHours(Number(e.target.value) || 24)}
              className="w-32 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="w-full sm:flex-1 min-w-0">
            <label
              htmlFor="act-user-id"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Target Customer (Optional)
            </label>
            <select
              id="act-user-id"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="">Unbound — valid for any eligible customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName} ({c.email || c.phoneNumber}) &mdash; {c.activationStatus}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={isGenerating}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium"
          >
            {isGenerating ? 'Generating...' : 'Generate Activation Code'}
          </button>
        </div>

        {generated && (
          <div
            data-testid="generated-activation-banner"
            className="rounded-lg bg-emerald-50 border border-emerald-200 p-3.5 flex flex-wrap items-center justify-between gap-3"
          >
            <div>
              <p className="text-xs font-medium text-emerald-800">
                Single-Use Activation Code (shown once — only hash is stored):
              </p>
              <p className="text-lg font-mono font-bold text-emerald-950 tracking-wider mt-0.5">
                {generated.activationCode}
              </p>
              {generatedMeta && (
                <p className="text-xs text-emerald-900 mt-0.5">
                  Customer: {generatedMeta.email} &middot; Mobile:{' '}
                  <span className="font-mono">{generatedMeta.phoneNumber}</span>{' '}
                  &middot; Account:{' '}
                  <span className="font-mono">{generatedMeta.accountNumber}</span>
                </p>
              )}
              <p className="text-[11px] text-emerald-700">
                Expires {formatDateTime(generated.expiresAt)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyGeneratedCode(generated.activationCode)}
                className="px-3 py-1.5 rounded-md bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
              >
                {copiedCode ? 'Copied' : 'Copy Code'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setGenerated(null);
                  setGeneratedMeta(null);
                }}
                className="px-3 py-1.5 rounded-md bg-white border border-emerald-300 text-xs font-medium text-emerald-800"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
      </form>

      {/* Customer Email Access Requests Queue */}
      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Customer Access Requests
              </h2>
              <p className="text-xs text-slate-500">
                Approve email requests from new customers to issue a single-use activation key.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {[
                { key: 'PENDING', label: `Pending (${requestSummary.pending})` },
                { key: 'APPROVED', label: `Approved (${requestSummary.approved})` },
                { key: 'REJECTED', label: `Rejected (${requestSummary.rejected})` },
                { key: '', label: 'All' },
              ].map((tab) => (
                <button
                  key={tab.label}
                  type="button"
                  onClick={() => setRequestStatusFilter(tab.key)}
                  className={`px-2.5 py-1 rounded-md border font-medium transition-colors ${
                    requestStatusFilter === tab.key
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => void loadRequests(requestMeta.page, false)}
                className="px-2.5 py-1 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-medium"
              >
                Refresh
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              aria-label="Search customer access requests"
              placeholder="Search requester email, name, mobile, or device..."
              value={requestSearch}
              onChange={(e) => setRequestSearch(e.target.value)}
              className="w-full sm:max-w-sm rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
        </div>

        {requestError && (
          <div className="p-3 border-b border-slate-200">
            <ErrorBanner
              message={requestError}
              onRetry={() => void loadRequests(requestMeta.page, false)}
            />
          </div>
        )}

        {requestNotice && !requestError && (
          <div className="mx-4 mt-3 rounded-lg bg-blue-50 border border-blue-200 px-3.5 py-2.5 text-xs text-blue-800 flex items-center justify-between gap-2">
            <span>{requestNotice}</span>
            <button
              type="button"
              onClick={() => setRequestNotice(null)}
              className="text-[11px] font-medium underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {isLoadingRequests ? (
          <LoadingState label="Loading access requests..." />
        ) : requests.length === 0 ? (
          <EmptyState
            title="No access requests"
            description="New email requests submitted from the customer portal will appear here."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                  <tr>
                    <th className="px-4 py-2.5">Requester Email</th>
                    <th className="px-4 py-2.5">Name / Mobile</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Requested</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {requests.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {req.email}
                        {req.installationId && (
                          <p className="text-[11px] font-mono text-slate-400">
                            Device: {req.installationId.slice(0, 12)}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <p className="font-medium">{req.fullName}</p>
                        <p className="text-slate-500">
                          {req.user?.phoneNumber || req.phoneNumber || 'Auto-assigned on approval'}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={req.status} />
                        {req.rejectionReason && (
                          <p className="text-[11px] text-red-600 mt-1">
                            {req.rejectionReason}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-500">
                        {formatDateTime(req.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {req.status === 'PENDING' ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={approvingId === req.id}
                              onClick={() => void handleApproveRequest(req)}
                              className="px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-medium"
                            >
                              {approvingId === req.id
                                ? 'Issuing...'
                                : 'Issue Activation Key'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectReason('');
                                setRejectTarget(req);
                              }}
                              className="px-2.5 py-1.5 rounded-md border border-slate-200 text-red-600 hover:bg-red-50 font-medium"
                            >
                              Reject
                            </button>
                          </div>
                        ) : req.user ? (
                          <span className="text-slate-500">
                            Customer: {req.user.activationStatus}
                          </span>
                        ) : (
                          <span className="text-slate-400">Reviewed</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationBar
              meta={requestMeta}
              onPageChange={(p) => void loadRequests(p, false)}
            />
          </>
        )}
      </div>

      {/* Filters */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 flex flex-wrap items-center gap-3">
        <input
          type="search"
          placeholder="Search customer, phone, or installation ID..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full sm:flex-1 min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <select
          aria-label="Filter activation status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">All Statuses</option>
          <option value="AVAILABLE">AVAILABLE (Unused)</option>
          <option value="ACTIVATED">ACTIVATED</option>
          <option value="USED">USED</option>
          <option value="EXPIRED">EXPIRED</option>
          <option value="REVOKED">REVOKED</option>
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load(meta.page)} />}

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        {isLoading ? (
          <LoadingState />
        ) : items.length === 0 ? (
          <EmptyState title="No activation records found" />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                  <tr>
                    <th className="px-4 py-3">Code Status</th>
                    <th className="px-4 py-3">Customer / User</th>
                    <th className="px-4 py-3">Installation</th>
                    <th className="px-4 py-3">Activated / Revoked</th>
                    <th className="px-4 py-3">Expires</th>
                    <th className="px-4 py-3">Created</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {items.map((act) => (
                    <tr key={act.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3">
                        <StatusBadge status={act.status} />
                      </td>
                      <td className="px-4 py-3">
                        {act.user ? (
                          <div>
                            <p className="font-medium text-slate-900">
                              {act.user.fullName}{' '}
                              <span className="text-[10px] font-normal text-slate-500">
                                ({act.user.activationStatus})
                              </span>
                            </p>
                            <p className="text-slate-500">
                              {act.user.email
                                ? `${act.user.email} · ${act.user.phoneNumber}`
                                : act.user.phoneNumber}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">Unused / Unbound</span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600">
                        {act.installationId ? act.installationId.slice(0, 12) : '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {act.revokedAt ? (
                          <span className="text-red-700">
                            Revoked {formatDateTime(act.revokedAt)}
                            {act.revokedReason ? ` (${act.revokedReason})` : ''}
                          </span>
                        ) : act.activatedAt ? (
                          <span className="text-emerald-700">
                            Activated {formatDateTime(act.activatedAt)}
                          </span>
                        ) : (
                          <span className="text-slate-400">Not redeemed</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {formatDateTime(act.expiresAt)}
                      </td>
                      <td className="px-4 py-3 text-slate-500">
                        {formatDateTime(act.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {(act.status === 'AVAILABLE' ||
                          act.status === 'GENERATED' ||
                          act.status === 'USED' ||
                          act.status === 'ACTIVATED') && (
                          <button
                            type="button"
                            onClick={() => {
                              setRevokeReason('');
                              setRevokeUserToo(false);
                              setRevokeTarget(act);
                            }}
                            className="font-medium text-red-600 hover:text-red-800"
                          >
                            Revoke
                          </button>
                        )}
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

      {revokeTarget && (
        <AdminModal
          title="Revoke Activation Code"
          onClose={() => setRevokeTarget(null)}
        >
          <div className="space-y-4 text-sm">
            <p className="text-xs text-slate-600">
              Revoking code <code>{revokeTarget.id}</code> prevents any future use.
            </p>
            <div>
              <label
                htmlFor="revoke-reason"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Reason
              </label>
              <input
                id="revoke-reason"
                type="text"
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                placeholder="Revocation reason..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            {revokeTarget.user && (
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={revokeUserToo}
                  onChange={(e) => setRevokeUserToo(e.target.checked)}
                />
                Also revoke customer {revokeTarget.user.fullName}'s activation and sessions
              </label>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRevokeTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isRevoking}
                onClick={() => void handleRevoke()}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium"
              >
                {isRevoking ? 'Revoking...' : 'Confirm Revoke'}
              </button>
            </div>
          </div>
        </AdminModal>
      )}
      {rejectTarget && (
        <AdminModal
          title="Reject Access Request"
          onClose={() => setRejectTarget(null)}
        >
          <div className="space-y-4 text-sm">
            <p className="text-xs text-slate-600">
              Decline activation request from <strong>{rejectTarget.email}</strong>.
            </p>
            <div>
              <label
                htmlFor="reject-reason"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Reason
              </label>
              <input
                id="reject-reason"
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Reason for declining request..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isRejecting}
                onClick={() => void handleRejectRequest()}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium"
              >
                {isRejecting ? 'Rejecting...' : 'Confirm Reject'}
              </button>
            </div>
          </div>
        </AdminModal>
      )}
    </div>
  );
}

