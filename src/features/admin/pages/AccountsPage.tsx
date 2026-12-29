import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiRequestError } from '@/services/apiClient';
import { adminService } from '@/services/adminService';
import type {
  AdminAccountDetail,
  AdminAccountItem,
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

export function AccountsPage() {
  const [items, setItems] = useState<AdminAccountItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [search, setSearch] = useState('');
  const [isActiveFilter, setIsActiveFilter] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [detail, setDetail] = useState<AdminAccountDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [adjType, setAdjType] = useState<'CREDIT' | 'DEBIT'>('CREDIT');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [adjError, setAdjError] = useState<string | null>(null);
  const [adjSuccess, setAdjSuccess] = useState<string | null>(null);
  const draftIdempotencyKeyRef = useRef<string | null>(null);

  const load = useCallback(
    async (page = 1) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await adminService.listAccounts({
          search,
          isActive: isActiveFilter,
          page,
          limit: 20,
        });
        setItems(res.items);
        setMeta(res.pagination);
      } catch (err) {
        setError(
          err instanceof ApiRequestError
            ? err.message
            : 'Unable to load accounts.',
        );
      } finally {
        setIsLoading(false);
      }
    },
    [search, isActiveFilter],
  );

  useEffect(() => {
    void load(1);
  }, [load]);

  async function openDetail(id: string) {
    setLoadingDetail(true);
    setAdjError(null);
    setAdjSuccess(null);
    setAdjAmount('');
    setAdjReason('');
    draftIdempotencyKeyRef.current = null;
    try {
      const d = await adminService.getAccount(id);
      setDetail(d);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to load account details.',
      );
    } finally {
      setLoadingDetail(false);
    }
  }

  async function handleAdjustment(event: FormEvent) {
    event.preventDefault();
    if (!detail) {
      return;
    }
    setAdjError(null);
    setAdjSuccess(null);

    if (!/^\d+(\.\d{1,2})?$/.test(adjAmount.trim())) {
      setAdjError('Enter a valid positive amount with up to 2 decimal places.');
      return;
    }
    if (!adjReason.trim()) {
      setAdjError('An audit reason is required for balance adjustments.');
      return;
    }

    if (!draftIdempotencyKeyRef.current) {
      draftIdempotencyKeyRef.current =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `adj-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }
    const idempotencyKey = draftIdempotencyKeyRef.current;

    setIsAdjusting(true);
    try {
      await adminService.adjustAccount(detail.id, {
        adjustmentType: adjType,
        amount: adjAmount.trim(),
        reason: adjReason.trim(),
        idempotencyKey,
      });
      draftIdempotencyKeyRef.current = null;
      setAdjAmount('');
      setAdjReason('');
      setAdjSuccess('Audited adjustment committed with ledger and audit entries.');
      const refreshed = await adminService.getAccount(detail.id);
      setDetail(refreshed);
      await load(meta.page);
    } catch (err) {
      setAdjError(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to execute audited adjustment.',
      );
    } finally {
      setIsAdjusting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-white border border-slate-200 p-4 flex flex-wrap items-center gap-3">
        <input
          type="search"
          placeholder="Search account number, owner name, or phone..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full sm:flex-1 min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <select
          aria-label="Filter account status"
          value={isActiveFilter}
          onChange={(e) => setIsActiveFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">All Accounts</option>
          <option value="true">Active Only</option>
          <option value="false">Inactive Only</option>
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load(meta.page)} />}

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        {isLoading ? (
          <LoadingState />
        ) : items.length === 0 ? (
          <EmptyState title="No accounts found" />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                  <tr>
                    <th className="px-4 py-3">Account Number</th>
                    <th className="px-4 py-3">Owner</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Balance</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Created</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {items.map((acc) => (
                    <tr key={acc.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 font-mono font-medium text-slate-900">
                        {acc.accountNumber}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">
                          {acc.user.fullName}
                        </p>
                        <p className="text-slate-500">{acc.user.phoneNumber}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {acc.accountType === 'EXTERNAL_CLEARING'
                          ? 'SETTLEMENT'
                          : acc.accountType}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900 tabular-nums">
                        {formatEtb(acc.balance, acc.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={acc.isActive ? 'ACTIVE' : 'INACTIVE'} />
                      </td>
                      <td className="px-4 py-3 text-slate-500">
                        {formatDateTime(acc.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void openDetail(acc.id)}
                          className="font-medium text-blue-600 hover:text-blue-800"
                        >
                          Ledger &amp; Adjust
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
        <AdminModal title="Account Details" onClose={() => {}}>
          <LoadingState label="Loading account ledger..." />
        </AdminModal>
      )}

      {detail && !loadingDetail && (
        <AdminModal
          title={`Account ${detail.accountNumber}`}
          onClose={() => setDetail(null)}
        >
          <div className="space-y-5 text-xs">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 flex flex-wrap justify-between gap-3">
              <div>
                <p className="font-semibold text-slate-900 text-sm">
                  {detail.user.fullName} ({detail.user.phoneNumber})
                </p>
                <p className="text-slate-500 mt-0.5">
                  {detail.accountType === 'EXTERNAL_CLEARING'
                    ? 'SETTLEMENT'
                    : detail.accountType}{' '}
                  &middot; Created {formatDateTime(detail.createdAt)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] uppercase text-slate-500">
                  Current Balance
                </p>
                <p className="text-lg font-bold text-slate-900 tabular-nums">
                  {formatEtb(detail.balance, detail.currency)}
                </p>
              </div>
            </div>

            {/* Audited Balance Adjustment Form */}
            {detail.accountType === 'EXTERNAL_CLEARING' ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
                System-controlled settlement ledger account. Balances update strictly via automated double-entry transfers and cannot be manually adjusted.
              </div>
            ) : (
            <form
              onSubmit={handleAdjustment}
              className="rounded-lg border border-slate-200 p-4 space-y-3"
            >
              <h4 className="text-xs font-semibold uppercase text-slate-700">
                Audited Balance Adjustment
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  aria-label="Adjustment type"
                  value={adjType}
                  onChange={(e) => {
                    draftIdempotencyKeyRef.current = null;
                    setAdjType(e.target.value as 'CREDIT' | 'DEBIT');
                  }}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
                >
                  <option value="CREDIT">CREDIT (+)</option>
                  <option value="DEBIT">DEBIT (-)</option>
                </select>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Amount (e.g. 500.00)"
                  value={adjAmount}
                  onChange={(e) => {
                    draftIdempotencyKeyRef.current = null;
                    setAdjAmount(e.target.value);
                  }}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  placeholder="Mandatory audit reason"
                  value={adjReason}
                  onChange={(e) => {
                    draftIdempotencyKeyRef.current = null;
                    setAdjReason(e.target.value);
                  }}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              {adjError && <ErrorBanner message={adjError} />}
              {adjSuccess && (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-700">
                  {adjSuccess}
                </div>
              )}
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isAdjusting}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-medium"
                >
                  {isAdjusting
                    ? 'Committing...'
                    : 'Execute Audited Adjustment'}
                </button>
              </div>
            </form>
            )}

            {/* Immutable Ledger Entries */}
            <div>
              <h4 className="font-semibold uppercase text-slate-500 mb-2">
                Immutable Ledger Entries ({detail.ledgerEntries.length})
              </h4>
              {detail.ledgerEntries.length === 0 ? (
                <p className="text-slate-500">No ledger entries recorded.</p>
              ) : (
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {detail.ledgerEntries.map((le) => (
                    <div
                      key={le.id}
                      className="px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div>
                        <StatusBadge status={le.entryType} />{' '}
                        <span className="font-mono text-slate-700 ml-1">
                          {le.transaction.referenceNumber}
                        </span>
                        <span className="text-slate-500 ml-2">
                          {le.transaction.reason ?? le.transaction.transactionType}
                        </span>
                      </div>
                      <span className="font-semibold tabular-nums text-slate-900">
                        {formatEtb(le.amount, le.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Adjustment History */}
            {detail.adjustments.length > 0 && (
              <div>
                <h4 className="font-semibold uppercase text-slate-500 mb-2">
                  Adjustment History ({detail.adjustments.length})
                </h4>
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {detail.adjustments.map((adj) => {
                    const actorLabel =
                      adj.actorRole === 'ADMIN'
                        ? adj.adminUser?.email ??
                          adj.adminUser?.fullName ??
                          adj.actorIdentifier ??
                          'Administrator'
                        : adj.actorRole === 'SYSTEM'
                          ? 'System'
                          : adj.actorUser?.fullName ??
                            adj.actorIdentifier ??
                            'Customer';
                    return (
                      <div key={adj.id} className="px-3 py-2 space-y-0.5">
                        <div className="flex justify-between font-medium">
                          <span>
                            {adj.adjustmentType} {formatEtb(adj.amount)} &middot;{' '}
                            {adj.reason}
                            <span
                              className={`ml-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                adj.actorRole === 'ADMIN'
                                  ? 'bg-blue-100 text-blue-800'
                                  : adj.actorRole === 'SYSTEM'
                                    ? 'bg-purple-100 text-purple-800'
                                    : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {adj.actorRole}
                            </span>
                          </span>
                          <span className="text-slate-500">
                            {formatDateTime(adj.createdAt)}
                          </span>
                        </div>
                        <p className="text-slate-500">
                          Balance: {formatEtb(adj.previousBalance)} &rarr;{' '}
                          {formatEtb(adj.resultingBalance)} &middot; By{' '}
                          {actorLabel}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </AdminModal>
      )}
    </div>
  );
}

