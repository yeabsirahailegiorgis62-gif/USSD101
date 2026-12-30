import { useState, type FormEvent } from 'react';
import { ApiRequestError } from '@/services/apiClient';
import { activationService } from '@/services/activationService';
import { useAppStore } from '@/store/useAppStore';
import { ETHIOPIAN_MOBILE_REGEX, normalizeEthiopianPhone } from '@/utils/phone';

export function ActivationScreen() {
  const {
    installationId,
    phoneNumber: storedPhone,
    sessionNotice,
    clearSessionNotice,
    handleActivated,
    goToPinAuth,
  } = useAppStore();

  const [phoneNumber, setPhoneNumber] = useState(storedPhone || '');
  const [activationCode, setActivationCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    clearSessionNotice();

    const normalizedPhone = normalizeEthiopianPhone(phoneNumber);
    const normalizedCode = activationCode.trim().toUpperCase();

    if (!ETHIOPIAN_MOBILE_REGEX.test(normalizedPhone)) {
      setError('Enter a valid phone number starting with 09 or 07 (10 digits).');
      return;
    }

    if (!normalizedCode) {
      setError('Enter the activation code provided by your administrator.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await activationService.activate({
        phoneNumber: normalizedPhone,
        activationCode: normalizedCode,
        installationId,
      });

      handleActivated({
        phoneNumber: result.phoneNumber ?? normalizedPhone,
        pinSetupToken: result.pinSetupToken,
        hasPin: result.hasPin,
      });
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError(err.message);
      } else {
        setError('Unable to verify activation. Please check your connection and try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex-1 flex flex-col justify-between bg-slate-950 text-white px-5 py-8 overflow-y-auto">
      <div className="w-full max-w-sm mx-auto my-auto space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-[#0464C5] flex items-center justify-center shadow-lg shadow-blue-950/50">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="currentColor"
              className="w-7 h-7 text-white"
            >
              <path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.61 21 3 13.39 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01l-2.2 2.2Z" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Phone</h1>
          <p className="text-sm text-slate-400">
            Enter your phone number and administrator activation code to continue.
          </p>
        </div>

        {sessionNotice && (
          <div
            role="status"
            className="rounded-xl bg-amber-950/60 border border-amber-700/60 px-4 py-3 text-xs text-amber-200"
          >
            {sessionNotice}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 space-y-4 shadow-xl"
          noValidate
        >
          <div>
            <label
              htmlFor="activation-phone"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Phone Number
            </label>
            <input
              id="activation-phone"
              name="phoneNumber"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="09XXXXXXXX"
              disabled={isSubmitting}
              className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3.5 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:opacity-60"
            />
          </div>

          <div>
            <label
              htmlFor="activation-code"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Activation Code
            </label>
            <input
              id="activation-code"
              name="activationCode"
              type="text"
              autoCapitalize="characters"
              autoComplete="one-time-code"
              value={activationCode}
              onChange={(e) => setActivationCode(e.target.value.toUpperCase())}
              placeholder="CBE-XXXX-XXXX"
              disabled={isSubmitting}
              className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3.5 py-3 text-sm font-mono tracking-wider text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:opacity-60"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-red-950/70 border border-red-800/70 px-3.5 py-2.5 text-xs text-red-200"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-[#0464C5] hover:bg-blue-500 active:bg-blue-700 py-3 px-4 text-sm font-semibold text-white transition-colors disabled:opacity-60"
          >
            {isSubmitting ? 'Activating...' : 'Activate'}
          </button>
        </form>

        <div className="text-center">
          <button
            type="button"
            onClick={() => {
              clearSessionNotice();
              goToPinAuth(normalizeEthiopianPhone(phoneNumber) || phoneNumber);
            }}
            className="text-xs font-medium text-blue-400 hover:text-blue-300 transition-colors"
          >
            Already activated? Sign in with PIN
          </button>
        </div>
      </div>
    </div>
  );
}
