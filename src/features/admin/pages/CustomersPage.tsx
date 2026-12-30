import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError } from '@/services/apiClient';
import { adminService } from '@/services/adminService';
import type {
  AdminCustomerDetail,
  AdminCustomerItem,
  PaginationMeta,
} from '@/types/admin.types';
import {
  AdminModal,
  EmptyState,
  ErrorBanner,
  formatDateTime,
  formatEtb,
  LoadingState,
  PaginationBar,
  StatusBadge,
} from '../components/AdminUi';

export function CustomersPage() {
  const [items, setItems] = useState<AdminCustomerItem[]>([]);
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

  const [selectedDetail, setSelectedDetail] =
    useState<AdminCustomerDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [statusModalTarget, setStatusModalTarget] =
    useState<AdminCustomerDetail | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [deactivateTarget, setDeactivateTarget] =
    useState<AdminCustomerDetail | null>(null);
  const [deactivateReason, setDeactivateReason] = useState('');
  const [isDeactivating, setIsDeactivating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(
    async (page = 1) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await adminService.listCustomers({
          search,
          status: statusFilter,
          page,
          limit: 20,
        });
        setItems(res.items);
        setMeta(res.pagination);
      } catch (err) {
        setError(
          err instanceof ApiRequestError
            ? err.message
            : 'Unable to load customers.',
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

  async function openDetail(id: string) {
    setLoadingDetail(true);
    setActionError(null);
    try {
      const detail = await adminService.getCustomer(id);
      setSelectedDetail(detail);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to load customer details.',
      );
    } finally {
      setLoadingDetail(false);
    }
  }

  async function handleStatusChange() {
    if (!statusModalTarget || !statusReason.trim()) {
      setActionError('A reason is required for status changes.');
      return;
    }

    const nextStatus =
      statusModalTarget.activationStatus === 'SUSPENDED'
        ? 'ACTIVATED'
        : 'SUSPENDED';

    setIsUpdatingStatus(true);
    setActionError(null);
    try {
      await adminService.updateCustomerStatus(statusModalTarget.id, {
        status: nextStatus,
        reason: statusReason.trim(),
      });
      const refreshed = await adminService.getCustomer(statusModalTarget.id);
      setSelectedDetail(refreshed);
      setStatusModalTarget(null);
      setStatusReason('');
      await load(meta.page);
    } catch (err) {
      setActionError(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to update customer status.',
      );
    } finally {
      setIsUpdatingStatus(false);
    }
  }

  async function handleDeactivateCustomer() {
    if (!deactivateTarget) {
      return;
    }

    setIsDeactivating(true);
    setActionError(null);
    try {
      await adminService.deactivateCustomer(deactivateTarget.id, {
        reason: deactivateReason.trim() || 'Deactivated by administrator',
      });
      const refreshed = await adminService.getCustomer(deactivateTarget.id);
      setSelectedDetail(refreshed);
      setDeactivateTarget(null);
      setDeactivateReason('');
      await load(meta.page);
    } catch (err) {
      setActionError(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to deactivate customer account.',
      );
    } finally {
      setIsDeactivating(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Search & Filters */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 flex flex-wrap items-center gap-3">
        <input
          type="search"
          placeholder="Search customer name, phone, or email..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full sm:flex-1 min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="">All Statuses</option>
          <option value="ACTIVATED">ACTIVATED</option>
          <option value="PENDING">PENDING</option>
          <option value="SUSPENDED">SUSPENDED</option>
          <option value="REVOKED">REVOKED</option>
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load(meta.page)} />}

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        {isLoading ? (
          <LoadingState />
        ) : items.length === 0 ? (
          <EmptyState
            title="No customers found"
            description="Try adjusting your search or status filter."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                  <tr>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Phone</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Accounts</th>
                    <th className="px-4 py-3">Created</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {c.fullName}
                        {c.email && (
                          <p className="text-xs font-normal text-slate-500">
                            {c.email}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-600">
                        {c.phoneNumber}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={c.activationStatus} />
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-600">
                        {c._count.accounts}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {formatDateTime(c.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void openDetail(c.id)}
                          className="text-xs font-medium text-blue-600 hover:text-blue-800"
                        >
                          Inspect
                        </button>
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

      {loadingDetail && (
        <AdminModal title="Customer Details" onClose={() => {}}>
          <LoadingState label="Loading customer dossier..." />
        </AdminModal>
      )}

      {selectedDetail && !loadingDetail && (
        <AdminModal
          title={`Customer: ${selectedDetail.fullName}`}
          onClose={() => setSelectedDetail(null)}
        >
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 rounded-lg p-3.5 border border-slate-200">
              <div>
                <p className="font-semibold text-slate-900">
                  {selectedDetail.fullName}
                </p>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {selectedDetail.phoneNumber}
                  {selectedDetail.email ? ` · ${selectedDetail.email}` : ''} &middot; Created{' '}
                  {formatDateTime(selectedDetail.createdAt)}
                </p>
              </div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <StatusBadge status={selectedDetail.activationStatus} />
                {(selectedDetail.activationStatus === 'ACTIVATED' ||
                  selectedDetail.activationStatus === 'SUSPENDED') && (
                  <button
                    type="button"
                    onClick={() => {
                      setActionError(null);
                      setStatusReason('');
                      setStatusModalTarget(selectedDetail);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium text-white ${
                      selectedDetail.activationStatus === 'SUSPENDED'
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-amber-600 hover:bg-amber-700'
                    }`}
                  >
                    {selectedDetail.activationStatus === 'SUSPENDED'
                      ? 'Reactivate Customer'
                      : 'Suspend Customer'}
                  </button>
                )}
                {selectedDetail.activationStatus !== 'REVOKED' && (
                  <button
                    type="button"
                    onClick={() => {
                      setActionError(null);
                      setDeactivateReason('');
                      setDeactivateTarget(selectedDetail);
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-red-600 hover:bg-red-700"
                  >
                    Deactivate Account
                  </button>
                )}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase text-slate-500 mb-2">
                Accounts ({selectedDetail.accounts.length})
              </h4>
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                {selectedDetail.accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="px-3.5 py-2.5 flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-medium text-slate-900 tabular-nums">
                        {acc.accountNumber} ({acc.accountType})
                      </p>
                      <p className="text-slate-500">
                        {acc.isActive ? 'Active' : 'Inactive'}
                      </p>
                    </div>
                    <p className="font-semibold text-slate-900 tabular-nums">
                      {formatEtb(acc.balance, acc.currency)}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase text-slate-500 mb-2">
                Recent Transactions ({selectedDetail.transactions.length})
              </h4>
              {selectedDetail.transactions.length === 0 ? (
                <p className="text-xs text-slate-500">No transactions recorded.</p>
              ) : (
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {selectedDetail.transactions.map((tx) => (
                    <div
                      key={tx.id}
                      className="px-3.5 py-2 flex items-center justify-between text-xs"
                    >
                      <div>
                        <p className="font-medium text-slate-900">
                          {tx.referenceNumber} &middot; {tx.direction} &middot;{' '}
                          {tx.recipientName}
                          {tx.adjustmentActorRole && (
                            <span className="ml-1.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                              {tx.adjustmentActorRole}
                            </span>
                          )}
                        </p>
                        <p className="text-slate-500">
                          {formatDateTime(tx.createdAt)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold tabular-nums">
                          {formatEtb(tx.amount, tx.currency)}
                        </p>
                        <StatusBadge status={tx.status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </AdminModal>
      )}

      {statusModalTarget && (
        <AdminModal
          title={
            statusModalTarget.activationStatus === 'SUSPENDED'
              ? 'Reactivate Customer'
              : 'Suspend Customer'
          }
          onClose={() => setStatusModalTarget(null)}
        >
          <div className="space-y-4 text-sm">
            <p className="text-slate-600 text-xs">
              This audited action updates{' '}
              <strong>{statusModalTarget.fullName}</strong> (
              {statusModalTarget.phoneNumber}). Suspending a customer revokes active
              sessions immediately while preserving all financial history.
            </p>
            <div>
              <label
                htmlFor="customer-status-reason"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Audit Reason
              </label>
              <input
                id="customer-status-reason"
                type="text"
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder="Reason for status change..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            {actionError && <ErrorBanner message={actionError} />}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStatusModalTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isUpdatingStatus}
                onClick={() => void handleStatusChange()}
                className={`px-4 py-2 rounded-lg text-xs font-medium text-white ${
                  statusModalTarget.activationStatus === 'SUSPENDED'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {isUpdatingStatus ? 'Applying...' : 'Confirm Status Change'}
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
              <strong className="text-slate-900">{deactivateTarget.fullName}</strong> (
              <span className="font-mono">{deactivateTarget.phoneNumber}</span>)? All
              active sessions will be terminated and a new activation code will be required to reactivate.
            </p>
            <div>
              <label
                htmlFor="customer-deactivate-reason"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Reason
              </label>
              <input
                id="customer-deactivate-reason"
                type="text"
                value={deactivateReason}
                onChange={(e) => setDeactivateReason(e.target.value)}
                placeholder="Reason for deactivation..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            {actionError && <ErrorBanner message={actionError} />}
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
                onClick={() => void handleDeactivateCustomer()}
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

