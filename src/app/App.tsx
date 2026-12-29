import { useEffect, useState } from 'react';
import { AndroidShell } from '@/components/AndroidShell';
import { BottomNav } from '@/components/BottomNav';
import { AccountInfoPlaceholderScreen } from '@/features/accounts/AccountInfoPlaceholderScreen';
import { ActivationScreen } from '@/features/activation/ActivationScreen';
import { AdminApp } from '@/features/admin/AdminApp';
import { PinLoginScreen } from '@/features/authentication/PinLoginScreen';
import { PinSetupScreen } from '@/features/authentication/PinSetupScreen';
import { DialerScreen } from '@/features/dialer/DialerScreen';
import { MessagesScreen } from '@/features/messages/MessagesScreen';
import { SettingsPlaceholderScreen } from '@/features/settings/SettingsPlaceholderScreen';
import { AppStoreProvider, useAppStore } from '@/store/useAppStore';

function AppRouter() {
  const { route, activeTab, overlay, setActiveTab, setOverlay } = useAppStore();

  if (route === 'BOOTING') {
    return (
      <main className="flex-1 flex flex-col items-center justify-center bg-black">
        <span
          aria-label="Loading application"
          className="w-7 h-7 rounded-full border-2 border-neutral-800 border-t-cbe-callGreen animate-spin"
        />
      </main>
    );
  }

  if (route === 'ACTIVATION') {
    return <ActivationScreen />;
  }

  if (route === 'PIN_SETUP') {
    return <PinSetupScreen />;
  }

  if (route === 'PIN_AUTH') {
    return <PinLoginScreen />;
  }

  if (overlay === 'settings') {
    return <SettingsPlaceholderScreen onBack={() => setOverlay('none')} />;
  }

  if (overlay === 'account_info') {
    return <AccountInfoPlaceholderScreen onBack={() => setOverlay('none')} />;
  }

  return (
    <>
      <div className="flex-1 flex flex-col min-h-0">
        {activeTab === 'phone' ? (
          <DialerScreen />
        ) : (
          <MessagesScreen />
        )}
      </div>
      <BottomNav activeTab={activeTab} onSelectTab={setActiveTab} />
    </>
  );
}

export function App() {
  const [isAdminRoute, setIsAdminRoute] = useState(() =>
    window.location.pathname.startsWith('/admin'),
  );

  useEffect(() => {
    function onPopState() {
      setIsAdminRoute(window.location.pathname.startsWith('/admin'));
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  if (isAdminRoute) {
    return <AdminApp />;
  }

  return (
    <AppStoreProvider>
      <AndroidShell>
        <AppRouter />
      </AndroidShell>
    </AppStoreProvider>
  );
}
