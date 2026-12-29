import { useCallback, useEffect, useState } from 'react';
import { adminService } from '@/services/adminService';
import { AdminAuthProvider, useAdminAuth } from './AdminAuthContext';
import { AdminLayout, type AdminSection } from './AdminLayout';
import { AdminLoginPage } from './AdminLoginPage';
import { AccountsPage } from './pages/AccountsPage';
import { ActivationsPage } from './pages/ActivationsPage';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { CustomersPage } from './pages/CustomersPage';
import { MessagesPage } from './pages/MessagesPage';
import { OverviewPage } from './pages/OverviewPage';
import { TransactionsPage } from './pages/TransactionsPage';

function resolveSectionFromPath(pathname: string): AdminSection {
  if (pathname.startsWith('/admin/customers')) return 'customers';
  if (pathname.startsWith('/admin/activations')) return 'activations';
  if (pathname.startsWith('/admin/accounts')) return 'accounts';
  if (pathname.startsWith('/admin/transactions')) return 'transactions';
  if (pathname.startsWith('/admin/messages')) return 'messages';
  if (pathname.startsWith('/admin/audit-logs')) return 'audit-logs';
  return 'overview';
}

function AdminRouter() {
  const { admin, isCheckingAuth } = useAdminAuth();
  const [section, setSection] = useState<AdminSection>(() =>
    resolveSectionFromPath(window.location.pathname),
  );
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);

  const refreshPendingRequestsCount = useCallback(async () => {
    if (!admin) {
      setPendingRequestsCount(0);
      return;
    }
    try {
      const res = await adminService.listAccessRequests({
        status: 'PENDING',
        page: 1,
        limit: 1,
      });
      setPendingRequestsCount(res.summary.pending ?? 0);
    } catch {
      // Non-blocking badge refresh
    }
  }, [admin]);

  useEffect(() => {
    function handlePopState() {
      setSection(resolveSectionFromPath(window.location.pathname));
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (!admin) {
      setPendingRequestsCount(0);
      return undefined;
    }
    void refreshPendingRequestsCount();
    if (section === 'overview' || section === 'activations') {
      return undefined;
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        void refreshPendingRequestsCount();
      }
    }, 10000);
    const onFocus = () => {
      if (document.visibilityState !== 'hidden') {
        void refreshPendingRequestsCount();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [admin, section, refreshPendingRequestsCount]);

  const navigate = useCallback((nextSection: AdminSection, path: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState(null, '', path);
    }
    setSection(nextSection);
  }, []);

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-[#0b1324] flex items-center justify-center text-slate-300 text-sm">
        Verifying administrator session...
      </div>
    );
  }

  if (!admin) {
    return <AdminLoginPage />;
  }

  return (
    <AdminLayout
      activeSection={section}
      pendingRequestsCount={pendingRequestsCount}
      onNavigate={navigate}
    >
      {section === 'overview' && (
        <OverviewPage
          onOpenActivations={() => navigate('activations', '/admin/activations')}
          onPendingCountChange={setPendingRequestsCount}
        />
      )}
      {section === 'customers' && <CustomersPage />}
      {section === 'activations' && (
        <ActivationsPage onPendingCountChange={setPendingRequestsCount} />
      )}
      {section === 'accounts' && <AccountsPage />}
      {section === 'transactions' && <TransactionsPage />}
      {section === 'messages' && <MessagesPage />}
      {section === 'audit-logs' && <AuditLogsPage />}
    </AdminLayout>
  );
}

export function AdminApp() {
  return (
    <div className="admin-light-theme">
      <AdminAuthProvider>
        <AdminRouter />
      </AdminAuthProvider>
    </div>
  );
}

