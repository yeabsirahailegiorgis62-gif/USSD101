import { useState, type ReactNode } from 'react';
import { useAdminAuth } from './AdminAuthContext';

export type AdminSection =
  | 'overview'
  | 'customers'
  | 'activations'
  | 'accounts'
  | 'transactions'
  | 'messages'
  | 'audit-logs';

const NAV_ITEMS: Array<{ id: AdminSection; label: string; path: string }> = [
  { id: 'overview', label: 'Dashboard', path: '/admin' },
  { id: 'customers', label: 'Customers', path: '/admin/customers' },
  { id: 'activations', label: 'Activation Codes', path: '/admin/activations' },
  { id: 'accounts', label: 'Accounts & Ledger', path: '/admin/accounts' },
  { id: 'transactions', label: 'Transactions', path: '/admin/transactions' },
  { id: 'messages', label: 'Messages (SMS)', path: '/admin/messages' },
  { id: 'audit-logs', label: 'Audit Logs', path: '/admin/audit-logs' },
];

interface AdminLayoutProps {
  activeSection: AdminSection;
  pendingRequestsCount?: number;
  onNavigate: (section: AdminSection, path: string) => void;
  children: ReactNode;
}

export function AdminLayout({
  activeSection,
  pendingRequestsCount = 0,
  onNavigate,
  children,
}: AdminLayoutProps) {
  const { admin, logoutAdmin } = useAdminAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const activeTitle =
    NAV_ITEMS.find((item) => item.id === activeSection)?.label ?? 'Dashboard';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 bg-slate-950/50 z-30 lg:hidden"
        />
      )}

      {/* Dark Navy Sidebar */}
      <aside
        aria-label="Admin navigation"
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#0b1324] text-slate-200 flex flex-col transition-transform duration-150 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-5 py-5 border-b border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center text-sm font-bold">
              CA
            </div>
            <div>
              <p className="text-sm font-semibold text-white leading-tight">
                CBE USSD Admin
              </p>
              <p className="text-[11px] text-slate-400">
                Banking Operations
              </p>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const isActive = item.id === activeSection;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id, item.path);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <span>{item.label}</span>
                {item.id === 'activations' && pendingRequestsCount > 0 && (
                  <span
                    aria-label={`${pendingRequestsCount} pending activation requests`}
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                      isActive
                        ? 'bg-white text-blue-700'
                        : 'bg-amber-400 text-slate-950'
                    }`}
                  >
                    {pendingRequestsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 space-y-3">
          <div className="rounded-lg bg-slate-900/90 border border-slate-800 px-3 py-2.5">
            <p className="text-xs font-medium text-white truncate">
              {admin?.fullName ?? 'Administrator'}
            </p>
            <p className="text-[11px] text-slate-400 truncate">
              {admin?.email}
            </p>
            <p className="text-[10px] uppercase tracking-wider text-emerald-400 mt-1">
              {admin?.role}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logoutAdmin()}
            className="w-full rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 text-xs font-medium py-2 transition-colors"
          >
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Toggle navigation menu"
              onClick={() => setSidebarOpen((prev) => !prev)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>
            <h1 className="text-base sm:text-lg font-semibold text-slate-900">
              {activeTitle}
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium bg-slate-100 text-slate-700 border border-slate-200">
              Operations Console
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}

