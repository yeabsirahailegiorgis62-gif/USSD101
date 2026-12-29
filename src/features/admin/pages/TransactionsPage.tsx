import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError } from '@/services/apiClient';
import { adminService } from '@/services/adminService';
import type {
  AdminTransactionDetail,
  AdminTransactionItem,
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

export function TransactionsPage() {
  const [items, setItems] = useState<AdminTransactionItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [detail, setDetail] = useState<AdminTransactionDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const load = useCallback(
    async (page = 1) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await adminService.listTransactions({
          search,
          status,
          from: fromDate || undefined,
          to: toDate || undefined,
          page,
          limit: 20,
        });
        setItems(res.items);
        setMeta(res.pagination);
      } catch (err) {
        setError(
          err instanceof ApiRequestError
            ? err.message
            : 'Unable to load transactions.',
        );
      } finally {
        setIsLoading(false);
      }
    },
    [search, status, fromDate, toDate],
  );

  useEffect(() => {
    void load(1);
  }, [load]);

  async function openDetail(id: string) {
    setLoadingDetail(true);
    try {
      const d = await adminService.getTransaction(id);
      setDetail(d);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to load transaction details.',
      );
    } finally {
      setLoadingDetail(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-white border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <input
          type="search"
          placeholder="Search ref, sender, recipient..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <select
          aria-label="Filter transaction status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">All Statuses</option>
          <option value="SUCCESS">SUCCESS</option>
          <option value="COMPLETED">COMPLETED</option>
          <option value="PENDING">PENDING</option>
          <option value="FAILED">FAILED</option>
        </select>
        <input
          type="date"
          aria-label="From date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <input
          type="date"
          aria-label="To date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load(meta.page)} />}

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        {isLoading ? (
          <LoadingState />
        ) : items.length === 0 ? (
          <EmptyState title="No transactions found" />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                  <tr>
                    <th className="px-4 py-3">Reference</th>
                    <th className="px-4 py-3">Type / Actor</th>
                    <th className="px-4 py-3">Sender</th>
                    <th className="px-4 py-3">Recipient</th>
                    <th className="px-4 py-3">Amount</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {items.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 font-mono font-medium text-slate-900">
                        {tx.referenceNumber}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">
                          {tx.transactionType}
                        </p>
                        {tx.adjustmentActorRole ? (
                          <span className="inline-block mt-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                            {tx.adjustmentActorRole} &middot;{' '}
                            {tx.adjustmentType ?? 'ADJUST'}
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-500">
                            {tx.destinationType === 'EXTERNAL_DEMO'
                              ? 'Interbank / Transfer'
                              : 'Registered'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">
                          {tx.senderName ?? 'Historical sender not recorded'}
                        </p>
                        <p className="text-slate-500 font-mono">
                          {tx.sourceAccount.accountNumber}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">
                          {tx.recipientName}
                        </p>
                        <p className="text-slate-500 font-mono">
                          {tx.recipientAccountNumber ?? '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-semibold tabular-nums text-slate-900">
                        {formatEtb(tx.amount, tx.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={tx.status} />
                      </td>
                      <td className="px-4 py-3 text-slate-500">
                        {formatDateTime(tx.completedAt ?? tx.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void openDetail(tx.id)}
                          className="font-medium text-blue-600 hover:text-blue-800"
                        >
                          Receipt &amp; Ledger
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
        <AdminModal title="Transaction Details" onClose={() => {}}>
          <LoadingState label="Loading immutable transaction record..." />
        </AdminModal>
      )}

      {detail && !loadingDetail && (
        <AdminModal
          title={`Transaction ${detail.referenceNumber}`}
          onClose={() => setDetail(null)}
        >
          <div className="space-y-4 text-xs">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 break-words">
              <div>
                <p className="text-slate-500">Reference</p>
                <p className="font-mono font-semibold text-slate-900">
                  {detail.referenceNumber}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Status</p>
                <StatusBadge status={detail.status} />
              </div>
              <div>
                <p className="text-slate-500">Source Account</p>
                <p className="font-mono text-slate-900">
                  {detail.sourceAccount.accountNumber} (
                  {detail.senderName ?? 'Historical sender not recorded'})
                </p>
              </div>
              {detail.adjustment && (
                <div className="sm:col-span-2">
                  <p className="text-slate-500">Adjustment Actor &amp; Direction</p>
                  <p className="text-slate-900 font-medium">
                    {detail.adjustment.actorRole} (
                    {detail.adjustment.actorIdentifier ?? 'System'}) &middot;{' '}
                    {detail.adjustment.adjustmentType} (
                    {formatEtb(detail.adjustment.previousBalance, detail.currency)} &rarr;{' '}
                    {formatEtb(detail.adjustment.resultingBalance, detail.currency)})
                  </p>
                </div>
              )}
              <div>
                <p className="text-slate-500">Recipient</p>
                <p className="text-slate-900">
                  {detail.recipientName} ({detail.recipientAccountNumber ?? '—'})
                </p>
              </div>
              <div>
                <p className="text-slate-500">Amount / Charge / VAT</p>
                <p className="font-semibold text-slate-900 tabular-nums">
                  {formatEtb(detail.amount, detail.currency)} /{' '}
                  {formatEtb(detail.serviceCharge, detail.currency)} /{' '}
                  {formatEtb(detail.vat, detail.currency)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Total Debit</p>
                <p className="font-bold text-slate-900 tabular-nums">
                  {formatEtb(detail.totalDebit, detail.currency)}
                </p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-slate-500">Reason</p>
                <p className="text-slate-900">
                  {detail.reason ?? detail.description ?? '—'}
                </p>
              </div>
            </div>

            {detail.receipt && (
              <div className="rounded-lg border border-slate-200 p-3.5">
                <h4 className="font-semibold text-slate-700 mb-2">
                  Receipt ({detail.receipt.receiptReference})
                </h4>
                <pre className="bg-slate-900 text-slate-100 rounded-lg p-3 overflow-x-auto text-[11px]">
                  {JSON.stringify(detail.receipt.receiptData, null, 2)}
                </pre>
              </div>
            )}

            <div>
              <h4 className="font-semibold text-slate-700 mb-2">
                Ledger Entries ({detail.ledgerEntries.length})
              </h4>
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                {detail.ledgerEntries.map((le) => (
                  <div
                    key={le.id}
                    className="px-3 py-2 flex items-center justify-between"
                  >
                    <div>
                      <StatusBadge status={le.entryType} />{' '}
                      <span className="font-mono ml-2 text-slate-700">
                        {le.account.accountNumber}
                      </span>
                    </div>
                    <span className="font-semibold tabular-nums">
                      {formatEtb(le.amount, le.currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </AdminModal>
      )}
    </div>
  );
}

