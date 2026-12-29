import { useState, type FormEvent } from 'react';
import { ApiRequestError } from '@/services/apiClient';
import { adminService } from '@/services/adminService';
import { useAdminAuth } from './AdminAuthContext';

export function AdminLoginPage() {
  const { setSignedInAdmin, authNotice, clearAuthNotice } = useAdminAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    clearAuthNotice();

    if (!email.trim() || !password) {
      setError('Administrator email and password are required.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await adminService.login(email, password);
      setPassword('');
      setSignedInAdmin(result.admin);
    } catch (err) {
      setPassword('');
      if (err instanceof ApiRequestError) {
        setError(err.message);
      } else {
        setError('Unable to reach administration authentication service.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0b1324] flex flex-col items-center justify-center px-4 py-8 text-slate-900">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-8">
        <div className="mb-6">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-blue-50 border border-blue-200 text-[11px] font-semibold uppercase tracking-wider text-blue-700 mb-3">
            Private Administration Console
          </div>
          <h1 className="text-xl font-semibold text-slate-900">
            CBE USSD Admin Portal
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Sign in with your provisioned <code className="text-xs bg-slate-100 px-1 py-0.5 rounded">ACTIVATION_ADMIN</code> credentials.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="admin-email"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Administrator Email
            </label>
            <input
              id="admin-email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError(null);
              }}
              placeholder="admin@cbe-ussd.local"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="admin-password"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Password
            </label>
            <input
              id="admin-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(null);
              }}
              placeholder="••••••••••••"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            />
          </div>

          {authNotice && !error && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-800">
              {authNotice}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-medium text-sm py-2.5 transition-colors"
          >
            {isSubmitting ? 'Signing in...' : 'Sign In to Admin Console'}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span>Role-based access enforced</span>
          <a
            href="/"
            className="text-blue-600 hover:text-blue-800 font-medium"
          >
            Mobile Banking Portal &rarr;
          </a>
        </div>
      </div>
    </div>
  );
}
