import { useState, type FormEvent } from 'react';
import { ApiRequestError, isConnectionError } from '@/services/apiClient';
import { authService } from '@/services/authService';
import { useAppStore } from '@/store/useAppStore';

export function LoginScreen() {
  const { sessionNotice, clearSessionNotice, handleLoginSuccess } = useAppStore();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<{
    message: string;
    kind: 'validation' | 'connection';
  } | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    clearSessionNotice();

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) {
      setError({
        kind: 'validation',
        message: 'Enter your email address.',
      });
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError({
        kind: 'validation',
        message: 'Enter a valid email address.',
      });
      return;
    }

    if (!password) {
      setError({
        kind: 'validation',
        message: 'Enter your password.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await authService.login({
        email: trimmedEmail,
        password,
      });
      setPassword('');
      await handleLoginSuccess(result);
    } catch (err) {
      if (isConnectionError(err) || !(err instanceof ApiRequestError)) {
        setError({
          kind: 'connection',
          message:
            'Unable to connect. Please check your internet connection and try again.',
        });
      } else if (err.statusCode === 401) {
        setError({
          kind: 'validation',
          message: 'Invalid email or password. Please try again.',
        });
      } else {
        setError({
          kind: 'validation',
          message: err.message,
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex-1 flex flex-col justify-center bg-slate-950 text-white px-5 py-8 overflow-y-auto">
      <div className="w-full max-w-sm mx-auto space-y-6">
        <div className="text-center space-y-2.5">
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
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-white">Phone</h1>
            <p className="text-sm text-slate-400">
              Sign in to access your phone and USSD services
            </p>
          </div>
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
              htmlFor="login-email"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Email Address
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError(null);
              }}
              placeholder="name@example.com"
              disabled={isSubmitting}
              className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3.5 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#0464C5] focus:border-[#0464C5] disabled:opacity-60"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError(null);
                }}
                placeholder="Enter your password"
                disabled={isSubmitting}
                className="w-full rounded-xl bg-slate-950 border border-slate-700 pl-3.5 pr-11 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#0464C5] focus:border-[#0464C5] disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                disabled={isSubmitting}
                className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-200 focus:outline-none disabled:opacity-50"
              >
                {showPassword ? (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="w-4 h-4"
                  >
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </svg>
                ) : (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="w-4 h-4"
                  >
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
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
            className="w-full rounded-xl bg-[#0464C5] hover:bg-blue-500 active:bg-blue-700 py-3 px-4 text-sm font-semibold text-white transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <>
                <span
                  aria-hidden="true"
                  className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin"
                />
                <span>Signing in...</span>
              </>
            ) : (
              'Login'
            )}
          </button>
        </form>
      </div>
    </div>
  );
}

