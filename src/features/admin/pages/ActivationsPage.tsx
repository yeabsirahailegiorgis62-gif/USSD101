import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiRequestError } from '@/services/apiClient';
import { adminService } from '@/services/adminService';
import type {
  AdminActivationItem,
  AdminGeneratedActivation,
  PaginationMeta,
} from '@/types/admin.types';
import { ETHIOPIAN_MOBILE_REGEX, normalizeEthiopianPhone } from '@/utils/phone';
import {
  AdminModal,
  EmptyState,
  ErrorBanner,
  formatDateTime,
  LoadingState,
  PaginationBar,
  StatusBadge,
} from '../components/AdminUi';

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

  const [phoneInput, setPhoneInput] = useState('');
  const [fullNameInput, setFullNameInput] = useState('');
  const [ttlHours, setTtlHours] = useState('24');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [generatedCode, setGeneratedCode] = useState<AdminGeneratedActivation | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [revokeTarget, setRevokeTarget] = useState<AdminActivationItem | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [isRevoking, setIsRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  const [deactivateTarget, setDeactivateTarget] = useState<{
    userId: string;
    phoneNumber: string;
    fullName: string;
  } | null>(null);
  const [deactivateReason, setDeactivateReason] = useState('');
  const [isDeactivating, setIsDeactivating] = useState(false);
  const [deactivateError, setDeactivateError] = useState<string | null>(null);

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
            : 'Unable to load activation records.',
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

  async function handleGenerate(event: FormEvent) {
    event.preventDefault();
    setGenerateError(null);

    const normalizedPhone = normalizeEthiopianPhone(phoneInput);
    if (!ETHIOPIAN_MOBILE_REGEX.test(normalizedPhone)) {
      setGenerateError(
        'Enter a valid Ethiopian mobile number starting with 09 or 07 (10 digits).',
      );
      return;
    }

    const parsedTtl = Number.parseInt(ttlHours, 10);
    if (!Number.isInteger(parsedTtl) || parsedTtl < 1 || parsedTtl > 720) {
      setGenerateError('Validity period must be between 1 and 720 hours.');
      return;
    }

    setIsGenerating(true);
    try {
      const created = await adminService.generateActivation({
        phoneNumber: normalizedPhone,
        ...(fullNameInput.trim() ? { fullName: fullNameInput.trim() } : {}),
        ttlHours: parsedTtl,
      });
      setGeneratedCode(created);
      setCopiedId(null);
      setPhoneInput('');
      setFullNameInput('');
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
      await navigator.clipboard?.writeText(text);
      setCopiedId(id);
    } catch {
      setCopiedId(id);
    }
  }

  async function handleRevokeConfirm() {
    if (!revokeTarget) return;
    setIsRevoking(true);
    setRevokeError(null);
    try {
      await adminService.revokeActivation(revokeTarget.id, {
        reason: revokeReason.trim() || 'Revoked by administrator',
        revokeUser: false,
      });
      setRevokeTarget(null);
      setRevokeReason('');
      await load(meta.page);
    } catch (err) {
      setRevokeError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to revoke activation code.',
      );
    } finally {
      setIsRevoking(false);
    }
  }

  async function handleDeactivateConfirm() {
    if (!deactivateTarget) return;
    setIsDeactivating(true);
    setDeactivateError(null);
    try {
      await adminService.deactivateCustomer(deactivateTarget.userId, {
        reason: deactivateReason.trim() || 'Deactivated by administrator',
      });
      setDeactivateTarget(null);
      setDeactivateReason('');
      await load(meta.page);
    } catch (err) {
      setDeactivateError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to deactivate customer account.',
      );
    } finally {
      setIsDeactivating(false);
    }
  }

  return (
    <div className="space-y-5">
      <p className="text-xs text-slate-500">
        Generate single-use phone activation codes, revoke unused codes, or deactivate active customer accounts.
      </p>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">Available Codes</p>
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
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Generate Activation Code
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Codes are single-use, bound to the target phone number, and hashed before database storage.
          </p>
        </div>

        <form
          onSubmit={handleGenerate}
          className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
          noValidate
        >
          <div>
            <label
              htmlFor="admin-activation-phone"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Phone Number
            </label>
            <input
              id="admin-activation-phone"
              type="tel"
              inputMode="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="09XXXXXXXX"
              disabled={isGenerating}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="admin-activation-fullname"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Customer Name (Optional)
            </label>
            <input
              id="admin-activation-fullname"
              type="text"
              value={fullNameInput}
              onChange={(e) => setFullNameInput(e.target.value)}
              placeholder="e.g. Abebe Bikila"
              disabled={isGenerating}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="admin-activation-ttl"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Expiration (Hours)
            </label>
            <input
              id="admin-activation-ttl"
              type="number"
              min={1}
              max={720}
              value={ttlHours}
              onChange={(e) => setTtlHours(e.target.value)}
              disabled={isGenerating}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <button
            type="submit"
            disabled={isGenerating}
            className="w-full rounded-lg bg-[#0464C5] hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 transition-colors disabled:opacity-60"
          >
            {isGenerating ? 'Generating...' : 'Generate Activation Code'}
          </button>
        </form>

        {generateError && <ErrorBanner message={generateError} />}

        {generatedCode && (
          <div
            data-testid="generated-activation-banner"
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
                Activation Code Ready
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <code
                  data-testid="generated-activation-code"
                  className="text-lg font-mono font-bold text-slate-900 bg-white px-3 py-1 rounded-lg border border-emerald-200"
                >
                  {generatedCode.activationCode}
                </code>
                <span className="text-xs text-slate-700">
                  Phone:{' '}
                  <strong className="font-mono">
                    {generatedCode.phoneNumber ?? '—'}
                  </strong>
                  {generatedCode.intendedFullName
                    ? ` (${generatedCode.intendedFullName})`
                    : ''}
                </span>
              </div>
              <p className="text-[11px] text-emerald-800">
                Share this code directly with the customer. Expires{' '}
                {formatDateTime(generatedCode.expiresAt)}. Shown once only.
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
              placeholder="Search by phone number, customer name, or activation ID..."
              className="flex-1 min-w-[220px] rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by activation status"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">All Statuses</option>
              <option value="AVAILABLE">AVAILABLE</option>
              <option value="ACTIVATED">ACTIVATED</option>
              <option value="EXPIRED">EXPIRED</option>
              <option value="REVOKED">REVOKED</option>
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
          <LoadingState label="Loading activation records..." />
        ) : items.length === 0 ? (
          <EmptyState
            title="No activation records found"
            description="Generate an activation code above or clear active filters."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 font-medium">Phone Number</th>
                  <th className="px-4 py-3 font-medium">Code Status</th>
                  <th className="px-4 py-3 font-medium">Account Status</th>
                  <th className="px-4 py-3 font-medium">Expires</th>
                  <th className="px-4 py-3 font-medium">Activated At</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => {
                  const displayPhone =
                    item.phoneNumber ?? item.user?.phoneNumber ?? '—';
                  const displayName =
                    item.user?.fullName ?? item.intendedFullName ?? null;
                  const canRevoke = item.status === 'AVAILABLE';
                  const canDeactivate =
                    item.user?.activationStatus === 'ACTIVATED';

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-mono font-medium text-slate-900">
                          {displayPhone}
                        </p>
                        {displayName && (
                          <p className="text-slate-500 mt-0.5">{displayName}</p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={item.status} />
                        {item.revokedReason && (
                          <p className="text-[11px] text-slate-500 mt-1 max-w-[200px] truncate">
                            {item.revokedReason}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {item.user ? (
                          <StatusBadge status={item.user.activationStatus} />
                        ) : (
                          <span className="text-slate-400">Unclaimed</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        {formatDateTime(item.expiresAt)}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        {formatDateTime(item.activatedAt)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        {canRevoke && (
                          <button
                            type="button"
                            onClick={() => {
                              setRevokeError(null);
                              setRevokeReason('');
                              setRevokeTarget(item);
                            }}
                            className="px-2.5 py-1.5 rounded-md border border-red-200 bg-red-50 text-red-700 font-medium hover:bg-red-100"
                          >
                            Revoke Code
                          </button>
                        )}
                        {canDeactivate && item.user && (
                          <button
                            type="button"
                            onClick={() => {
                              setDeactivateError(null);
                              setDeactivateReason('');
                              setDeactivateTarget({
                                userId: item.user!.id,
                                phoneNumber: item.user!.phoneNumber,
                                fullName: item.user!.fullName,
                              });
                            }}
                            className="px-2.5 py-1.5 rounded-md bg-red-600 text-white font-medium hover:bg-red-700"
                          >
                            Deactivate
                          </button>
                        )}
                        {!canRevoke && !canDeactivate && (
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
          title="Revoke Unused Activation Code"
          onClose={() => setRevokeTarget(null)}
        >
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Revoke the unused activation code for{' '}
              <strong className="font-mono text-slate-900">
                {revokeTarget.phoneNumber ?? 'this phone number'}
              </strong>
              ? The code will immediately stop working.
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
                placeholder="Reason for revoking code..."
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

      {deactivateTarget && (
        <AdminModal
          title="Deactivate Customer Account"
          onClose={() => setDeactivateTarget(null)}
        >
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Deactivate{' '}
              <strong className="text-slate-900">{deactivateTarget.fullName}</strong>{' '}
              (<span className="font-mono">{deactivateTarget.phoneNumber}</span>)? All active sessions and USSD sessions will be terminated immediately, and the phone will require a new activation code to re-activate.
            </p>
            <div>
              <label
                htmlFor="deactivate-account-reason"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Reason
              </label>
              <input
                id="deactivate-account-reason"
                type="text"
                value={deactivateReason}
                onChange={(e) => setDeactivateReason(e.target.value)}
                placeholder="Reason for deactivation..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            {deactivateError && <ErrorBanner message={deactivateError} />}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeactivateTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeactivating}
                onClick={() => void handleDeactivateConfirm()}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium disabled:opacity-60"
              >
                {isDeactivating ? 'Deactivating...' : 'Confirm Deactivate'}
              </button>
            </div>
          </div>
        </AdminModal>
      )}
    </div>
  );
}
