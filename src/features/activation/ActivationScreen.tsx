import { useState, type FormEvent } from 'react';
import { ApiRequestError, isConnectionError } from '@/services/apiClient';
import { activationService } from '@/services/activationService';
import { useAppStore } from '@/store/useAppStore';

export function ActivationScreen() {
  const {
    installationId,
    sessionNotice,
    clearSessionNotice,
    handleActivated,
  } = useAppStore();

  const [activationCode, setActivationCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<{
    message: string;
    kind: 'validation' | 'connection';
  } | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    clearSessionNotice();

    const normalizedCode = activationCode
      .replace(/[\s-]+/g, '')
      .trim()
      .toUpperCase();

    if (!/^[A-Z0-9]{8}$/.test(normalizedCode)) {
      setError({
        kind: 'validation',
        message: 'Enter your 8-character activation code.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await activationService.activate({
        activationCode: normalizedCode,
        installationId,
      });

      await handleActivated(result);
    } catch (err) {
      if (isConnectionError(err)) {
        setError({
          kind: 'connection',
          message:
            'Unable to connect to the activation server. Please check your internet connection or wait a moment for the server to wake up, then try again.',
        });
      } else if (err instanceof ApiRequestError) {
        setError({
          kind: 'validation',
          message: err.message,
        });
      } else {
        setError({
          kind: 'connection',
          message:
            'Connection error while contacting activation server. Please try again.',
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex-1 flex flex-col justify-center bg-slate-950 text-white px-5 py-8 overflow-y-auto">
      <div className="w-full max-w-sm mx-auto space-y-6">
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
            Enter your activation code to unlock the application.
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
              maxLength={12}
              value={activationCode}
              onChange={(e) => {
                setActivationCode(e.target.value.toUpperCase());
                setError(null);
              }}
              placeholder="A1B2C3D4"
              disabled={isSubmitting}
              className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3.5 py-3 text-base text-center font-mono tracking-[0.25em] text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:opacity-60"
            />
          </div>

          {error && (
            <div
              role="alert"
              data-error-kind={error.kind}
              className={`rounded-xl px-3.5 py-2.5 text-xs border ${
                error.kind === 'connection'
                  ? 'bg-amber-950/70 border-amber-700/70 text-amber-200'
                  : 'bg-red-950/70 border-red-800/70 text-red-200'
              }`}
            >
              {error.message}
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
      </div>
    </div>
  );
}
