import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { accountsService } from '@/services/accountsService';
import { ApiRequestError } from '@/services/apiClient';
import { authService } from '@/services/authService';
import { useAppStore } from '@/store/useAppStore';
import type { AccountSummary } from '@/types/api.types';

interface SettingsPlaceholderScreenProps {
  onBack: () => void;
}

function formatEtbBalance(amount: string, currency = 'ETB'): string {
  const safe = /^\d+(\.\d{1,2})?$/.test(amount.trim()) ? amount.trim() : '0.00';
  const [rawInt = '0', rawFrac = '00'] = safe.split('.');
  const grouped = rawInt.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${currency} ${grouped}.${rawFrac.padEnd(2, '0').slice(0, 2)}`;
}

function formatInputDecimal(amount: string): string {
  const safe = /^\d+(\.\d{1,2})?$/.test(amount.trim()) ? amount.trim() : '0.00';
  const [rawInt = '0', rawFrac = ''] = safe.split('.');
  return `${rawInt}.${rawFrac.padEnd(2, '0').slice(0, 2)}`;
}

function formatAccountType(type: AccountSummary['accountType']): string {
  return type === 'CURRENT' ? 'Current Account' : 'Saving Account';
}

export function SettingsPlaceholderScreen({
  onBack,
}: SettingsPlaceholderScreenProps) {
  const { user, updateUser, logoutApplication } = useAppStore();

  // Setting 1: Demo Account Holder Name
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Setting 2: Demo Account Balance (ledger-safe target balance)
  const [accounts, setAccounts] = useState<AccountSummary[]>([]);
  const [isLoadingAccounts, setIsLoadingAccounts] = useState(true);
  const [accountsLoadError, setAccountsLoadError] = useState<string | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [newBalanceInput, setNewBalanceInput] = useState('');
  const [reason, setReason] = useState('');
  const [isSavingBalance, setIsSavingBalance] = useState(false);
  const [balanceNotice, setBalanceNotice] = useState<string | null>(null);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const draftBalanceKeyRef = useRef<string | null>(null);

  // Security: Change Demo PIN
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [isChangingPin, setIsChangingPin] = useState(false);
  const [pinNotice, setPinNotice] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);

  useEffect(() => {
    setFullName(user?.fullName ?? '');
  }, [user?.fullName]);

  const selectedAccount = useMemo(
    () => accounts.find((acc) => acc.id === selectedAccountId) ?? accounts[0] ?? null,
    [accounts, selectedAccountId],
  );

  const loadAccounts = useCallback(async () => {
    setIsLoadingAccounts(true);
    setAccountsLoadError(null);
    try {
      const list = await accountsService.listMyAccounts();
      setAccounts(list);
      setSelectedAccountId((prev) => {
        const chosen = list.find((a) => a.id === prev) ?? list[0];
        if (chosen) {
          setNewBalanceInput(formatInputDecimal(chosen.balance));
          return chosen.id;
        }
        return '';
      });
    } catch (err) {
      setAccountsLoadError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to load accounts.',
      );
    } finally {
      setIsLoadingAccounts(false);
    }
  }, []);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  async function handleSaveOwnerName(event: FormEvent) {
    event.preventDefault();
    setProfileNotice(null);
    setProfileError(null);

    const trimmed = fullName.trim().replace(/\s+/g, ' ');
    if (/[\x00-\x1F\x7F]/.test(trimmed)) {
      setProfileError('Owner name contains invalid characters.');
      return;
    }
    if (trimmed.length < 2 || trimmed.length > 80) {
      setProfileError('Owner name must be between 2 and 80 characters.');
      return;
    }

    setIsSavingProfile(true);
    try {
      const updated = await authService.updateProfile({ fullName: trimmed });
      updateUser(updated);
      setFullName(updated.fullName);
      setProfileNotice('Account holder name saved.');
    } catch (err) {
      setProfileError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to update account holder name.',
      );
    } finally {
      setIsSavingProfile(false);
    }
  }

  function handleCancelOwnerName() {
    setFullName(user?.fullName ?? '');
    setProfileError(null);
    setProfileNotice(null);
  }

  async function handleSaveBalance(event: FormEvent) {
    event.preventDefault();
    setBalanceNotice(null);
    setBalanceError(null);

    if (!selectedAccount) {
      setBalanceError('Select an account.');
      return;
    }

    const raw = newBalanceInput.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
      setBalanceError(
        'Enter a valid non-negative balance (up to 2 decimal places).',
      );
      return;
    }
    if (Number(raw) > 999_999_999.99) {
      setBalanceError('New balance exceeds allowed limit (ETB 999,999,999.99).');
      return;
    }
    const normalizedInput = (() => {
      const [intPart = '0', fracPart = ''] = raw.split('.');
      return `${String(Number(intPart))}.${fracPart.padEnd(2, '0').slice(0, 2)}`;
    })();
    const [curInt = '0', curFrac = '00'] = selectedAccount.balance.split('.');
    const normalizedCurrent = `${String(Number(curInt))}.${curFrac.padEnd(2, '0').slice(0, 2)}`;
    if (normalizedInput === normalizedCurrent) {
      setBalanceError('New balance matches the current balance.');
      return;
    }

    const cleanReason = reason.trim();
    if (/[\x00-\x1F\x7F]/.test(cleanReason)) {
      setBalanceError('Adjustment reason contains invalid characters.');
      return;
    }

    if (!draftBalanceKeyRef.current) {
      draftBalanceKeyRef.current =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `bal-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }

    setIsSavingBalance(true);
    try {
      const res = await accountsService.setOwnDemoBalance(selectedAccount.id, {
        newBalance: raw,
        ...(cleanReason ? { reason: cleanReason } : {}),
        idempotencyKey: draftBalanceKeyRef.current,
      });
      draftBalanceKeyRef.current = null;
      setReason('');
      setNewBalanceInput(res.resultingBalance);
      setAccounts((prev) =>
        prev.map((acc) =>
          acc.id === selectedAccount.id
            ? { ...acc, balance: res.resultingBalance }
            : acc,
        ),
      );
      setBalanceNotice(
        `Balance saved (${res.referenceNumber}: ${res.adjustmentType} ${formatEtbBalance(res.amount, res.currency)}). Current balance: ${formatEtbBalance(res.resultingBalance, res.currency)}.`,
      );
      await loadAccounts();
    } catch (err) {
      setBalanceError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to update balance.',
      );
    } finally {
      setIsSavingBalance(false);
    }
  }

  function handleCancelBalance() {
    draftBalanceKeyRef.current = null;
    setNewBalanceInput(selectedAccount ? formatInputDecimal(selectedAccount.balance) : '');
    setReason('');
    setBalanceError(null);
    setBalanceNotice(null);
  }

  async function handleChangePin(event: FormEvent) {
    event.preventDefault();
    setPinNotice(null);
    setPinError(null);
    if (!/^\d{4}$/.test(currentPin) || !/^\d{4}$/.test(newPin)) {
      setPinError('Current and new PINs must each be 4 digits.');
      return;
    }
    if (currentPin === newPin) {
      setPinError('New PIN must be different from your current PIN.');
      return;
    }
    if (newPin !== confirmPin) {
      setPinError('New PIN confirmation does not match.');
      return;
    }

    setIsChangingPin(true);
    try {
      await authService.changePin({ currentPin, newPin });
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setPinNotice('PIN updated successfully.');
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setPinError(err.message);
      } else {
        setPinError('Unable to update PIN.');
      }
    } finally {
      setIsChangingPin(false);
    }
  }

  function handleCancelPinChange() {
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setPinError(null);
    setPinNotice(null);
  }

  return (
    <section
      aria-label="Settings"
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
        <h1 className="text-lg font-semibold text-white">Settings</h1>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y px-5 pt-4 pb-8 space-y-4">
        {/* Setting 1: Edit Account Holder Name */}
        <form
          onSubmit={handleSaveOwnerName}
          className="rounded-2xl bg-neutral-900/80 border border-neutral-800/80 p-4 space-y-3"
        >
          <div>
            <h2 className="text-sm font-medium text-white">
              Account Holder Name
            </h2>
            <p className="text-[11px] text-neutral-400 mt-0.5">
              Current name:{' '}
              <span className="text-neutral-200 font-medium">
                {user?.fullName ?? '—'}
              </span>
            </p>
          </div>
          <input
            aria-label="Account holder name"
            type="text"
            maxLength={80}
            value={fullName}
            onChange={(e) => {
              setFullName(e.target.value);
              setProfileNotice(null);
              setProfileError(null);
            }}
            placeholder="Enter account holder full name"
            className="w-full rounded-xl bg-black border border-neutral-800 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-cbe-callGreen"
          />
          {profileError && (
            <p role="alert" className="text-xs text-red-400">
              {profileError}
            </p>
          )}
          {profileNotice && (
            <p className="text-xs text-emerald-400">{profileNotice}</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleCancelOwnerName}
              disabled={isSavingProfile}
              className="rounded-xl bg-neutral-800 hover:bg-neutral-700 disabled:opacity-60 border border-neutral-700 py-2.5 text-xs font-semibold text-neutral-200 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSavingProfile}
              className="rounded-xl bg-cbe-callGreen hover:bg-emerald-600 disabled:opacity-60 py-2.5 text-xs font-semibold text-white transition-colors"
            >
              {isSavingProfile ? 'Saving...' : 'Save Owner Name'}
            </button>
          </div>
        </form>

        {/* Setting 2: Edit Account Balance (Ledger-Backed) */}
        <form
          onSubmit={handleSaveBalance}
          className="rounded-2xl bg-neutral-900/80 border border-neutral-800/80 p-4 space-y-3"
        >
          <div>
            <h2 className="text-sm font-medium text-white">
              Account Balance
            </h2>
            <p className="text-[11px] text-neutral-400 mt-0.5">
              Set a new account balance. Changes record an immutable adjustment ledger entry without creating transfer receipts.
            </p>
          </div>

          {isLoadingAccounts && accounts.length === 0 ? (
            <p className="text-xs text-neutral-400">Loading accounts...</p>
          ) : accountsLoadError && accounts.length === 0 ? (
            <div className="space-y-2">
              <p role="alert" className="text-xs text-red-400">
                {accountsLoadError}
              </p>
              <button
                type="button"
                onClick={() => void loadAccounts()}
                className="rounded-lg border border-neutral-700 px-3 py-1.5 text-xs text-neutral-200 hover:bg-neutral-800"
              >
                Retry Loading Accounts
              </button>
            </div>
          ) : (
            <>
              <select
                aria-label="Select account"
                value={selectedAccount?.id ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value;
                  const nextAcc = accounts.find((a) => a.id === nextId);
                  draftBalanceKeyRef.current = null;
                  setSelectedAccountId(nextId);
                  setNewBalanceInput(nextAcc ? formatInputDecimal(nextAcc.balance) : '');
                  setBalanceError(null);
                  setBalanceNotice(null);
                }}
                className="w-full rounded-xl bg-black border border-neutral-800 px-3 py-2.5 text-xs text-white focus:outline-none focus:border-cbe-callGreen"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {formatAccountType(acc.accountType)} ({acc.accountNumber.slice(-4)}) &mdash;{' '}
                    {formatEtbBalance(acc.balance, acc.currency)}
                  </option>
                ))}
              </select>

              {selectedAccount && (
                <div className="rounded-xl bg-black/70 border border-neutral-800 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="text-neutral-400">Current Balance</p>
                    <p className="text-[11px] text-neutral-500 tabular-nums">
                      {selectedAccount.accountNumber}
                    </p>
                  </div>
                  <p
                    data-testid="current-account-balance"
                    className="text-sm font-semibold text-emerald-400 tabular-nums"
                  >
                    {formatEtbBalance(
                      selectedAccount.balance,
                      selectedAccount.currency,
                    )}
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <label
                  htmlFor="settings-new-balance"
                  className="block text-[11px] text-neutral-400"
                >
                  New Balance ({selectedAccount?.currency ?? 'ETB'})
                </label>
                <input
                  id="settings-new-balance"
                  aria-label="New account balance"
                  type="text"
                  inputMode="decimal"
                  placeholder="e.g. 30000.00"
                  value={newBalanceInput}
                  onChange={(e) => {
                    draftBalanceKeyRef.current = null;
                    setNewBalanceInput(e.target.value);
                    setBalanceError(null);
                    setBalanceNotice(null);
                  }}
                  className="w-full rounded-xl bg-black border border-neutral-800 px-3.5 py-2.5 text-sm text-white tabular-nums focus:outline-none focus:border-cbe-callGreen"
                />
              </div>

              <input
                aria-label="Adjustment reason"
                type="text"
                maxLength={200}
                placeholder="Note (optional, e.g. Balance adjustment)"
                value={reason}
                onChange={(e) => {
                  draftBalanceKeyRef.current = null;
                  setReason(e.target.value);
                  setBalanceError(null);
                }}
                className="w-full rounded-xl bg-black border border-neutral-800 px-3.5 py-2 text-xs text-white focus:outline-none focus:border-cbe-callGreen"
              />
            </>
          )}

          {balanceError && (
            <p role="alert" className="text-xs text-red-400">
              {balanceError}
            </p>
          )}
          {balanceNotice && (
            <p className="text-xs text-emerald-400">{balanceNotice}</p>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleCancelBalance}
              disabled={isSavingBalance || !selectedAccount}
              className="rounded-xl bg-neutral-800 hover:bg-neutral-700 disabled:opacity-60 border border-neutral-700 py-2.5 text-xs font-semibold text-neutral-200 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSavingBalance || !selectedAccount}
              className="rounded-xl bg-cbe-callGreen hover:bg-emerald-600 disabled:opacity-60 py-2.5 text-xs font-semibold text-white transition-colors"
            >
              {isSavingBalance ? 'Saving Balance...' : 'Save Balance'}
            </button>
          </div>
        </form>

        {/* Change PIN */}
        <form
          onSubmit={handleChangePin}
          className="rounded-2xl bg-neutral-900/80 border border-neutral-800/80 p-4 space-y-2.5"
        >
          <h2 className="text-sm font-medium text-white">Change PIN</h2>
          <div className="grid grid-cols-3 gap-2">
            <input
              aria-label="Current PIN"
              type="password"
              inputMode="numeric"
              maxLength={4}
              placeholder="Current"
              value={currentPin}
              onChange={(e) =>
                setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 4))
              }
              className="rounded-xl bg-black border border-neutral-800 px-2.5 py-2 text-center text-xs text-white focus:outline-none focus:border-cbe-callGreen"
            />
            <input
              aria-label="New PIN"
              type="password"
              inputMode="numeric"
              maxLength={4}
              placeholder="New"
              value={newPin}
              onChange={(e) =>
                setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))
              }
              className="rounded-xl bg-black border border-neutral-800 px-2.5 py-2 text-center text-xs text-white focus:outline-none focus:border-cbe-callGreen"
            />
            <input
              aria-label="Confirm New PIN"
              type="password"
              inputMode="numeric"
              maxLength={4}
              placeholder="Confirm"
              value={confirmPin}
              onChange={(e) =>
                setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))
              }
              className="rounded-xl bg-black border border-neutral-800 px-2.5 py-2 text-center text-xs text-white focus:outline-none focus:border-cbe-callGreen"
            />
          </div>
          {pinError && (
            <p role="alert" className="text-xs text-red-400">
              {pinError}
            </p>
          )}
          {pinNotice && <p className="text-xs text-emerald-400">{pinNotice}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleCancelPinChange}
              disabled={isChangingPin}
              className="rounded-xl bg-neutral-800 hover:bg-neutral-700 disabled:opacity-60 border border-neutral-700 py-2.5 text-xs font-semibold text-neutral-200 transition-colors"
            >
              Cancel PIN Edit
            </button>
            <button
              type="submit"
              disabled={isChangingPin}
              className="rounded-xl bg-neutral-800 hover:bg-neutral-700 disabled:opacity-60 border border-neutral-700 py-2.5 text-xs font-semibold text-white transition-colors"
            >
              {isChangingPin ? 'Updating PIN...' : 'Update PIN'}
            </button>
          </div>
        </form>

        {/* Logout & Security Notice */}
        <button
          type="button"
          onClick={() => void logoutApplication()}
          className="w-full rounded-2xl bg-red-950/60 hover:bg-red-950 border border-red-900/70 py-3 text-xs font-semibold text-red-300 transition-colors"
        >
          Logout
        </button>

        <div className="rounded-2xl bg-neutral-900/50 border border-neutral-800/60 p-4">
          <p className="text-xs font-medium text-neutral-300">
            Security Notice
          </p>
          <p className="text-xs text-neutral-500 mt-1 leading-relaxed">
            Never enter real personal banking credentials or live PINs.
          </p>
        </div>
      </div>
    </section>
  );
}
