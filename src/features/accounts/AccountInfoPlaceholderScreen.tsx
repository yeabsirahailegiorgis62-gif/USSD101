import { useEffect, useState } from 'react';
import { accountsService } from '@/services/accountsService';
import { authService } from '@/services/authService';
import { useAppStore } from '@/store/useAppStore';
import type { AccountSummary } from '@/types/api.types';

interface AccountInfoPlaceholderScreenProps {
  onBack: () => void;
}

function formatBalance(amount: string, currency = 'ETB'): string {
  const [rawInt = '0', rawFrac = '00'] = amount.split('.');
  const grouped = rawInt.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${currency} ${grouped}.${rawFrac.padEnd(2, '0').slice(0, 2)}`;
}

export function AccountInfoPlaceholderScreen({
  onBack,
}: AccountInfoPlaceholderScreenProps) {
  const { user, updateUser } = useAppStore();
  const [accounts, setAccounts] = useState<AccountSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void Promise.all([
      authService
        .getProfile(true)
        .then((profile) => {
          if (active) {
            updateUser(profile);
          }
        })
        .catch(() => {}),
      accountsService
        .listMyAccounts()
        .then((list) => {
          if (active) {
            setAccounts(list);
          }
        })
        .catch(() => {}),
    ]).finally(() => {
      if (active) {
        setIsLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [updateUser]);

  return (
    <section
      aria-label="Account information"
      className="flex-1 min-h-0 flex flex-col bg-black overflow-hidden"
    >
      <header className="shrink-0 flex items-center gap-3 px-5 pt-3 pb-4 border-b border-neutral-900 bg-black">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to dialer"
          className="p-2 -ml-2 rounded-full text-neutral-300 hover:bg-neutral-900 active:bg-neutral-800 transition-colors"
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
        <h1 className="text-lg font-semibold text-white">Account Information</h1>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y px-5 pt-4 pb-8 space-y-4">
        <div className="rounded-2xl bg-neutral-900/80 border border-neutral-800/80 p-4 space-y-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-neutral-500">
              Account Holder
            </p>
            <p className="text-sm font-medium text-white mt-0.5">
              {user?.fullName ?? 'Account Holder'}
            </p>
          </div>
          <div className="border-t border-neutral-800 pt-3">
            <p className="text-[11px] uppercase tracking-wider text-neutral-500">
              Mobile Number
            </p>
            <p className="text-sm font-medium text-white mt-0.5 tabular-nums">
              {user?.phoneNumber ?? '—'}
            </p>
          </div>
          <div className="border-t border-neutral-800 pt-3">
            <p className="text-[11px] uppercase tracking-wider text-neutral-500">
              Account Status
            </p>
            <p className="text-xs font-medium text-emerald-400 mt-0.5">
              {user?.activationStatus ?? 'ACTIVATED'}
            </p>
          </div>
          {user?.email && (
            <div className="border-t border-neutral-800 pt-3">
              <p className="text-[11px] uppercase tracking-wider text-neutral-500">
                Email Address
              </p>
              <p className="text-sm font-medium text-white mt-0.5 break-all">
                {user.email}
              </p>
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-neutral-900/80 border border-neutral-800/80 p-4 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
            Accounts
          </h2>
          {isLoading ? (
            <p className="text-xs text-neutral-500">Loading accounts...</p>
          ) : accounts.length === 0 ? (
            <p className="text-xs text-neutral-500">No accounts found.</p>
          ) : (
            <div className="divide-y divide-neutral-800">
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-medium text-white tabular-nums">
                      {acc.accountNumber}
                    </p>
                    <p className="text-neutral-400">
                      {acc.accountType} &middot;{' '}
                      {acc.isActive ? 'Active' : 'Inactive'}
                    </p>
                  </div>
                  <p className="font-semibold text-emerald-400 tabular-nums">
                    {formatBalance(acc.balance, acc.currency)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
