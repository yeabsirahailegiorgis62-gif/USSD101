import { useState, type FormEvent } from 'react';
import { ApiRequestError } from '@/services/apiClient';
import { authService } from '@/services/authService';
import { useAppStore } from '@/store/useAppStore';

export function PinSetupScreen() {
  const { phoneNumber, pinSetupToken, handlePinConfigured, goToActivation } =
    useAppStore();

  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (!pinSetupToken) {
      setError('PIN setup token missing or expired. Re-activate installation.');
      return;
    }

    if (!/^\d{4}$/.test(pin)) {
      setError('Enter a 4-digit numeric PIN.');
      return;
    }

    if (pin !== confirmPin) {
      setError('PIN entries do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      await authService.setupPin({
        phoneNumber,
        pin,
        pinSetupToken,
      });
      handlePinConfigured(phoneNumber);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError(err.message);
      } else {
        setError('Unable to configure PIN.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex-1 flex flex-col justify-between px-6 py-8 overflow-y-auto">
      <div className="space-y-6 my-auto">
        <div className="space-y-2">
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Create Banking PIN
          </h1>
          <p className="text-sm text-neutral-400">
            Set a 4-digit PIN to protect access. Never use a real bank PIN.
          </p>
          {phoneNumber && (
            <div className="rounded-xl bg-neutral-900 border border-neutral-800 px-3.5 py-2.5 text-xs text-neutral-300">
              Your Mobile Banking number:{' '}
              <span className="font-semibold text-white tabular-nums">
                {phoneNumber}
              </span>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="setup-pin"
              className="block text-xs font-medium text-neutral-300"
            >
              4-Digit PIN
            </label>
            <input
              id="setup-pin"
              type="password"
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              autoComplete="new-password"
              placeholder="••••"
              value={pin}
              onChange={(e) => {
                setPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                setError(null);
              }}
              className="w-full rounded-xl bg-neutral-900 border border-neutral-800 px-4 py-3 text-lg tracking-[0.5em] text-center text-white placeholder:text-neutral-600 focus:outline-none focus:border-cbe-callGreen"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="confirm-pin"
              className="block text-xs font-medium text-neutral-300"
            >
              Confirm 4-Digit PIN
            </label>
            <input
              id="confirm-pin"
              type="password"
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              autoComplete="new-password"
              placeholder="••••"
              value={confirmPin}
              onChange={(e) => {
                setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                setError(null);
              }}
              className="w-full rounded-xl bg-neutral-900 border border-neutral-800 px-4 py-3 text-lg tracking-[0.5em] text-center text-white placeholder:text-neutral-600 focus:outline-none focus:border-cbe-callGreen"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-red-950/50 border border-red-900/70 px-3.5 py-2.5 text-xs text-red-300"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-cbe-callGreen hover:bg-emerald-600 active:scale-[0.99] disabled:opacity-60 py-3.5 text-sm font-semibold text-white transition"
          >
            {isSubmitting ? 'Saving PIN...' : 'Save PIN'}
          </button>
        </form>

        <div className="text-center">
          <button
            type="button"
            onClick={() => goToActivation()}
            className="text-xs text-neutral-400 hover:text-white underline underline-offset-4"
          >
            Back to Activation
          </button>
        </div>
      </div>
    </main>
  );
}

