import { useState, type FormEvent } from 'react';
import { ApiRequestError } from '@/services/apiClient';
import { authService } from '@/services/authService';
import { useAppStore } from '@/store/useAppStore';
import { ETHIOPIAN_MOBILE_REGEX, normalizeEthiopianPhone } from '@/utils/phone';

export function PinLoginScreen() {
  const {
    phoneNumber: storedPhone,
    sessionNotice,
    clearSessionNotice,
    handleAuthenticated,
    goToActivation,
  } = useAppStore();

  const [phoneNumber, setPhoneNumber] = useState(storedPhone || '');
  const [pin, setPin] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    clearSessionNotice();

    const trimmed = phoneNumber.trim();
    if (!trimmed) {
      setError('Enter your 10-digit mobile number or registered email.');
      return;
    }

    let payload: { phoneNumber?: string; email?: string; pin: string };
    if (trimmed.includes('@')) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        setError('Enter a valid email address.');
        return;
      }
      payload = { email: trimmed.toLowerCase(), pin };
    } else {
      const normalizedPhone = normalizeEthiopianPhone(trimmed);
      if (ETHIOPIAN_MOBILE_REGEX.test(normalizedPhone)) {
        payload = { phoneNumber: normalizedPhone, pin };
      } else {
        setError('Enter a valid 10-digit mobile number (09... or 07...).');
        return;
      }
    }

    if (!/^\d{4}$/.test(pin)) {
      setError('Enter your 4-digit PIN.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await authService.verifyPin(payload);
      handleAuthenticated(result.user);
    } catch (err) {
      setPin('');
      if (err instanceof ApiRequestError) {
        setError(err.message);
      } else {
        setError('Unable to verify PIN. Check backend connection.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex-1 flex flex-col justify-between px-6 py-8 overflow-y-auto">
      <div className="space-y-6 my-auto">
        <div className="space-y-2">
          <div className="w-11 h-11 rounded-2xl bg-neutral-900 border border-neutral-800 flex items-center justify-center text-white">
            <svg
              className="w-5 h-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Unlock Dialer
          </h1>
          <p className="text-sm text-neutral-400">
            Verify your 4-digit PIN to open the mobile phone dialer.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="login-phone"
              className="block text-xs font-medium text-neutral-300"
            >
              Mobile Number or Email
            </label>
            <input
              id="login-phone"
              type="text"
              inputMode="email"
              autoComplete="username"
              placeholder="0912345678 or you@gmail.com"
              value={phoneNumber}
              onChange={(e) => {
                setPhoneNumber(e.target.value);
                setError(null);
              }}
              className="w-full rounded-xl bg-neutral-900 border border-neutral-800 px-4 py-3 text-base text-white placeholder:text-neutral-600 focus:outline-none focus:border-cbe-callGreen"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="login-pin"
              className="block text-xs font-medium text-neutral-300"
            >
              4-Digit PIN
            </label>
            <input
              id="login-pin"
              type="password"
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              autoFocus
              autoComplete="current-password"
              placeholder="••••"
              value={pin}
              onChange={(e) => {
                setPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                setError(null);
              }}
              className="w-full rounded-xl bg-neutral-900 border border-neutral-800 px-4 py-3 text-lg tracking-[0.5em] text-center text-white placeholder:text-neutral-600 focus:outline-none focus:border-cbe-callGreen"
            />
          </div>

          {sessionNotice && !error && (
            <div className="rounded-xl bg-neutral-900 border border-neutral-800 px-3.5 py-2.5 text-xs text-neutral-300">
              {sessionNotice}
            </div>
          )}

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
            {isSubmitting ? 'Verifying...' : 'Unlock'}
          </button>
        </form>

        <div className="pt-2 text-center">
          <button
            type="button"
            onClick={() => goToActivation()}
            className="text-xs text-neutral-400 hover:text-white underline underline-offset-4 transition-colors"
          >
            Activate a different installation
          </button>
        </div>
      </div>

      <p className="text-[11px] text-center text-neutral-600 pt-4">
        Offline environment. Never enter real banking credentials.
      </p>
    </main>
  );
}

