import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ApiRequestError,
  getStoredAccessToken,
  isConnectionError,
  registerUnauthorizedHandler,
  setStoredAccessToken,
} from '@/services/apiClient';
import { authService } from '@/services/authService';
import type { AuthSessionResult, UserProfile } from '@/types/api.types';
import {
  isStoredSessionTokenUsable,
  readSecureItem,
  removeSecureItem,
  saveSecureItem,
} from '@/utils/secureStorage';

export type AppRoute = 'BOOTING' | 'LOGIN' | 'DIALER';
export type BottomTab = 'phone' | 'messages';
export type DialerOverlay = 'none' | 'settings' | 'account_info';

const ACCESS_TOKEN_SECURE_KEY = 'cbe_sim_access_token';
const CACHED_USER_KEY = 'cbe_sim_cached_user';

function parseCachedUser(raw: string | null): UserProfile | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as UserProfile;
    if (parsed && parsed.id && parsed.activationStatus) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

interface AppStoreValue {
  route: AppRoute;
  activeTab: BottomTab;
  overlay: DialerOverlay;
  phoneNumber: string;
  user: UserProfile | null;
  sessionNotice: string | null;
  setActiveTab: (tab: BottomTab) => void;
  setOverlay: (overlay: DialerOverlay) => void;
  clearSessionNotice: () => void;
  handleLoginSuccess: (result: AuthSessionResult) => Promise<void>;
  updateUser: (user: UserProfile) => void;
  logoutApplication: () => Promise<void>;
}

const AppStoreContext = createContext<AppStoreValue | null>(null);

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<AppRoute>('BOOTING');
  const [activeTab, setActiveTab] = useState<BottomTab>('phone');
  const [overlay, setOverlay] = useState<DialerOverlay>('none');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const syncInFlightRef = useRef<Promise<boolean> | null>(null);

  const clearSessionState = useCallback(async (notice?: string) => {
    setStoredAccessToken(null);
    setUser(null);
    setOverlay('none');
    await Promise.all([
      removeSecureItem(ACCESS_TOKEN_SECURE_KEY),
      removeSecureItem(CACHED_USER_KEY),
    ]);
    setSessionNotice(notice ?? null);
    setRoute('LOGIN');
  }, []);

  const syncAuthenticatedSession = useCallback(async (): Promise<boolean> => {
    const activeToken =
      getStoredAccessToken() || (await readSecureItem(ACCESS_TOKEN_SECURE_KEY));
    if (!activeToken) {
      return false;
    }

    if (!getStoredAccessToken()) {
      setStoredAccessToken(activeToken);
    }

    if (syncInFlightRef.current) {
      return syncInFlightRef.current;
    }

    const task = (async () => {
      try {
        const profile = await authService.getProfile(true);
        if (profile.activationStatus !== 'ACTIVATED') {
          await clearSessionState(
            'This account is suspended. Please contact an administrator.',
          );
          return false;
        }
        setUser(profile);
        await saveSecureItem(CACHED_USER_KEY, JSON.stringify(profile));
        return true;
      } catch (err) {
        if (
          err instanceof ApiRequestError &&
          (err.statusCode === 401 || err.statusCode === 403)
        ) {
          await clearSessionState(
            err.statusCode === 403
              ? 'This account is suspended. Please contact an administrator.'
              : 'Your session expired or was revoked. Please sign in again.',
          );
          return false;
        }
        if (isConnectionError(err)) {
          // Offline or Render waking up: preserve existing local authenticated session
          return true;
        }
        return true;
      } finally {
        syncInFlightRef.current = null;
      }
    })();

    syncInFlightRef.current = task;
    return task;
  }, [clearSessionState]);

  const resolveStartupState = useCallback(async () => {
    const [secureToken, cachedUserRaw] = await Promise.all([
      readSecureItem(ACCESS_TOKEN_SECURE_KEY),
      readSecureItem(CACHED_USER_KEY),
    ]);

    const activeToken = getStoredAccessToken() || secureToken;
    if (!activeToken || !isStoredSessionTokenUsable(activeToken)) {
      await clearSessionState();
      return;
    }

    if (!getStoredAccessToken()) {
      setStoredAccessToken(activeToken);
    }

    const cachedProfile = parseCachedUser(cachedUserRaw);
    if (cachedProfile && cachedProfile.activationStatus === 'ACTIVATED') {
      setUser(cachedProfile);
      setSessionNotice(null);
      setRoute('DIALER');
      void syncAuthenticatedSession();
      return;
    }

    try {
      const profile = await authService.getProfile(true);
      if (profile.activationStatus !== 'ACTIVATED') {
        await clearSessionState(
          'This account is suspended. Please contact an administrator.',
        );
        return;
      }
      setUser(profile);
      await Promise.all([
        saveSecureItem(ACCESS_TOKEN_SECURE_KEY, activeToken),
        saveSecureItem(CACHED_USER_KEY, JSON.stringify(profile)),
      ]);
      setSessionNotice(null);
      setRoute('DIALER');
    } catch (err) {
      if (isConnectionError(err) && cachedProfile) {
        setUser(cachedProfile);
        setSessionNotice(null);
        setRoute('DIALER');
        return;
      }
      await clearSessionState();
    }
  }, [clearSessionState, syncAuthenticatedSession]);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      void clearSessionState(
        'Session expired or revoked. Please sign in again.',
      );
    });

    void resolveStartupState();
  }, [clearSessionState, resolveStartupState]);

  // Synchronize session status when network returns or app comes back to foreground
  useEffect(() => {
    if (route !== 'DIALER') {
      return undefined;
    }

    const triggerSync = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }
      if (document.visibilityState === 'hidden') {
        return;
      }
      void syncAuthenticatedSession();
    };

    window.addEventListener('online', triggerSync);
    window.addEventListener('focus', triggerSync);
    document.addEventListener('visibilitychange', triggerSync);
    const interval = window.setInterval(triggerSync, 30000);

    return () => {
      window.removeEventListener('online', triggerSync);
      window.removeEventListener('focus', triggerSync);
      document.removeEventListener('visibilitychange', triggerSync);
      window.clearInterval(interval);
    };
  }, [route, syncAuthenticatedSession]);

  const handleLoginSuccess = useCallback(async (result: AuthSessionResult) => {
    setStoredAccessToken(result.accessToken);
    setUser(result.user);
    setSessionNotice(null);
    setActiveTab('phone');
    setOverlay('none');
    await Promise.all([
      saveSecureItem(ACCESS_TOKEN_SECURE_KEY, result.accessToken),
      saveSecureItem(CACHED_USER_KEY, JSON.stringify(result.user)),
    ]);
    setRoute('DIALER');
  }, []);

  const updateUser = useCallback((profile: UserProfile) => {
    setUser(profile);
    void saveSecureItem(CACHED_USER_KEY, JSON.stringify(profile));
  }, []);

  const logoutApplication = useCallback(async () => {
    try {
      await authService.logout();
    } finally {
      await clearSessionState('Logged out. Sign in to continue.');
    }
  }, [clearSessionState]);

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  const value = useMemo<AppStoreValue>(
    () => ({
      route,
      activeTab,
      overlay,
      phoneNumber: user?.phoneNumber ?? '',
      user,
      sessionNotice,
      setActiveTab,
      setOverlay,
      clearSessionNotice,
      handleLoginSuccess,
      updateUser,
      logoutApplication,
    }),
    [
      route,
      activeTab,
      overlay,
      user,
      sessionNotice,
      clearSessionNotice,
      handleLoginSuccess,
      updateUser,
      logoutApplication,
    ],
  );

  return (
    <AppStoreContext.Provider value={value}>{children}</AppStoreContext.Provider>
  );
}

export function useAppStore(): AppStoreValue {
  const ctx = useContext(AppStoreContext);
  if (!ctx) {
    throw new Error('useAppStore must be used inside AppStoreProvider');
  }
  return ctx;
}
