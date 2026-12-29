import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError } from '@/services/apiClient';
import { adminService } from '@/services/adminService';
import type { AdminDashboardData } from '@/types/admin.types';
import {
  EmptyState,
  ErrorBanner,
  formatDateTime,
  formatEtb,
  LoadingState,
  StatusBadge,
} from '../components/AdminUi';

interface OverviewPageProps {
  onOpenActivations?: () => void;
  onPendingCountChange?: (count: number) => void;
}

export function OverviewPage({
  onOpenActivations,
  onPendingCountChange,
}: OverviewPageProps = {}) {
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setIsLoading(true);
      setError(null);
    }
    try {
      const res = await adminService.getDashboard();
      setData(res);
      onPendingCountChange?.(res.metrics.pendingAccessRequests ?? 0);
    } catch (err) {
      if (!silent) {
        setError(
          err instanceof ApiRequestError
            ? err.message
            : 'Failed to load dashboard overview.',
        );
      }
    } finally {
      if (!silent) {
        setIsLoading(false);
      }
    }
  }, [onPendingCountChange]);

  useEffect(() => {
    void load(false);
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        void load(true);
      }
    }, 10000);
    const onFocus = () => {
      if (document.visibilityState !== 'hidden') {
        void load(true);
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [load]);

  if (isLoading) {
    return <LoadingState label="Loading metrics..." />;
  }

  if (error || !data) {
    return <ErrorBanner message={error ?? 'No data returned'} onRetry={() => void load()} />;
  }

  const m = data.metrics;
  const pendingRequests = data.recentAccessRequests ?? [];
  const pendingRequestCount = m.pendingAccessRequests ?? pendingRequests.length;
  const statCards = [
    { label: 'Total Customers', value: String(m.totalCustomers) },
    { label: 'Active Customers', value: String(m.activeCustomers), accent: 'text-emerald-700' },
    { label: 'Suspended / Inactive', value: String(m.inactiveCustomers), accent: 'text-amber-700' },
    { label: 'Accounts', value: String(m.totalAccounts) },
    { label: 'Successful Transfers', value: String(m.totalSuccessfulTransfers) },
    {
      label: 'Transfer Value',
      value: formatEtb(m.totalTransferValue, m.currency),
      accent: 'text-blue-700',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500">
          Live operational snapshot across customers, accounts, activations, and transactions.
        </p>
        <button
          type="button"
          onClick={() => void load()}
          className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      {pendingRequestCount > 0 && (
        <div
          data-testid="overview-pending-requests-banner"
          className="rounded-xl bg-amber-50 border border-amber-200 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="space-y-1">
            <p className="text-sm font-semibold text-amber-950">
              {pendingRequestCount} Pending Customer Activation Request
              {pendingRequestCount === 1 ? '' : 's'}
            </p>
            <p className="text-xs text-amber-800">
              {pendingRequests
                .slice(0, 3)
                .map((r) => `${r.fullName} (${r.email})`)
                .join(' · ')}
            </p>
          </div>
          {onOpenActivations && (
            <button
              type="button"
              onClick={onOpenActivations}
              className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
            >
              Review &amp; Issue Activation Keys &rarr;
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {statCards.map((card) => (
          <div
            key={card.label}
            className="rounded-xl bg-white border border-slate-200 p-4 shadow-sm"
          >
            <p className="text-xs font-medium text-slate-500">{card.label}</p>
            <p className={`text-2xl font-semibold mt-1 tabular-nums ${card.accent ?? 'text-slate-900'}`}>
              {card.value}
            </p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Transactions */}
        <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70">
            <h2 className="text-sm font-semibold text-slate-900">
              Recent Transactions
            </h2>
          </div>
          {data.recentTransactions.length === 0 ? (
            <EmptyState title="No transactions yet" />
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recentTransactions.map((tx) => (
                <div
                  key={tx.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">
                      {tx.referenceNumber} &middot; {tx.recipientName}
                    </p>
                    <p className="text-slate-500 mt-0.5">
                      From{' '}
                      {tx.senderName || 'Historical sender not recorded'}{' '}
                      &middot; {formatDateTime(tx.createdAt)}
                    </p>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <p className="font-semibold text-slate-900 tabular-nums">
                      {formatEtb(tx.amount, tx.currency)}
                    </p>
                    <StatusBadge status={tx.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Activations */}
        <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70">
            <h2 className="text-sm font-semibold text-slate-900">
              Recent Activation Activity
            </h2>
          </div>
          {data.recentActivations.length === 0 ? (
            <EmptyState title="No activation records yet" />
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recentActivations.map((act) => (
                <div
                  key={act.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">
                      {act.user?.fullName ?? 'Unbound Activation Code'}
                    </p>
                    <p className="text-slate-500 mt-0.5">
                      {act.user?.phoneNumber ?? act.id.slice(0, 8)} &middot;{' '}
                      {formatDateTime(act.createdAt)}
                    </p>
                  </div>
                  <StatusBadge status={act.status} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent In-App Messages */}
      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70">
          <h2 className="text-sm font-semibold text-slate-900">
            Recent In-App Messages
          </h2>
        </div>
        {data.recentMessages.length === 0 ? (
          <EmptyState title="No notifications yet" />
        ) : (
          <div className="divide-y divide-slate-100">
            {data.recentMessages.map((msg) => (
              <div
                key={msg.id}
                className="px-4 py-3 flex items-start justify-between gap-4 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">
                    {msg.sender} &rarr; {msg.user.fullName} ({msg.user.phoneNumber})
                  </p>
                  <p className="text-slate-600 mt-1 line-clamp-2">
                    {msg.messageBody.replace(/\n+/g, ' ')}
                  </p>
                </div>
                <div className="text-right shrink-0 space-y-1">
                  <StatusBadge status={msg.isRead ? 'COMPLETED' : 'AVAILABLE'} />
                  <p className="text-[11px] text-slate-400">
                    {formatDateTime(msg.createdAt)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

