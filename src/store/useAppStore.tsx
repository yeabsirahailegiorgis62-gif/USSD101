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
  getStoredAccessToken,
  isConnectionError,
  registerUnauthorizedHandler,
  setStoredAccessToken,
} from '@/services/apiClient';
import { activationService } from '@/services/activationService';
import { authService } from '@/services/authService';
import type { ActivateResult, UserProfile } from '@/types/api.types';
import { ETHIOPIAN_MOBILE_REGEX, normalizeEthiopianPhone } from '@/utils/phone';
import {
  hasValidLocalCredentialEnvelope,
  parseCredentialClaims,
  readSecureItem,
  removeSecureItem,
  saveSecureItem,
} from '@/utils/secureStorage';

export type AppRoute =
  | 'BOOTING'
  | 'ACTIVATION'
  | 'PIN_SETUP'
  | 'PIN_AUTH'
  | 'DIALER';

export type BottomTab = 'phone' | 'messages';
export type DialerOverlay = 'none' | 'settings' | 'account_info';

const INSTALLATION_ID_KEY = 'cbe_sim_installation_id';
const ACTIVATION_CREDENTIAL_KEY = 'cbe_sim_activation_credential';
const ACCESS_TOKEN_SECURE_KEY = 'cbe_sim_access_token';
const CACHED_USER_KEY = 'cbe_sim_cached_user';
const SESSION_LOCKED_KEY = 'cbe_sim_session_locked';
const PIN_SETUP_TOKEN_KEY = 'cbe_sim_pin_setup_token';
const LAST_PHONE_KEY = 'cbe_sim_last_phone';

function getOrCreateInstallationId(): string {
  try {
    const existing = window.localStorage.getItem(INSTALLATION_ID_KEY);
    if (existing) {
      return existing;
    }
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `inst-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(INSTALLATION_ID_KEY, created);
    return created;
  } catch {
    return `inst-${Date.now()}`;
  }
}

function getStoredPinSetupToken(): string | null {
  try {
    return window.sessionStorage.getItem(PIN_SETUP_TOKEN_KEY);
  } catch {
    return null;
  }
}

function setStoredPinSetupToken(token: string | null): void {
  try {
    if (token) {
      window.sessionStorage.setItem(PIN_SETUP_TOKEN_KEY, token);
    } else {
      window.sessionStorage.removeItem(PIN_SETUP_TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function getStoredPhone(): string {
  try {
    return window.localStorage.getItem(LAST_PHONE_KEY) ?? '';
  } catch {
    return '';
  }
}

function setStoredPhone(phone: string): void {
  try {
    if (phone) {
      window.localStorage.setItem(LAST_PHONE_KEY, phone);
    }
  } catch {
    // Ignore storage errors
  }
}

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

function buildFallbackProfileFromCredential(credential: string): UserProfile | null {
  const claims = parseCredentialClaims(credential);
  if (!claims?.sub) return null;
  return {
    id: claims.sub,
    fullName: 'Mobile Banking User',
    phoneNumber: getStoredPhone() || '0900000000',
    role: 'DEMO_USER',
    activationStatus: 'ACTIVATED',
  };
}

interface AppStoreValue {
  route: AppRoute;
  activeTab: BottomTab;
  overlay: DialerOverlay;
  installationId: string;
  phoneNumber: string;
  user: UserProfile | null;
  pinSetupToken: string | null;
  sessionNotice: string | null;
  setActiveTab: (tab: BottomTab) => void;
  setOverlay: (overlay: DialerOverlay) => void;
  clearSessionNotice: () => void;
  goToPinAuth: (phone?: string, notice?: string) => void;
  goToActivation: (notice?: string) => void;
  handleActivated: (result: ActivateResult) => Promise<void>;
  handlePinConfigured: (phoneNumber: string) => void;
  handleAuthenticated: (user: UserProfile) => void;
  updateUser: (user: UserProfile) => void;
  lockApplication: () => Promise<void>;
  logoutApplication: () => Promise<void>;
}

const AppStoreContext = createContext<AppStoreValue | null>(null);

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [installationId] = useState<string>(() => getOrCreateInstallationId());
  const [route, setRoute] = useState<AppRoute>('BOOTING');
  const [activeTab, setActiveTab] = useState<BottomTab>('phone');
  const [overlay, setOverlay] = useState<DialerOverlay>('none');
  const [phoneNumber, setPhoneNumber] = useState<string>(() => getStoredPhone());
  const [user, setUser] = useState<UserProfile | null>(null);
  const [pinSetupToken, setPinSetupToken] = useState<string | null>(() =>
    getStoredPinSetupToken(),
  );
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const credentialRef = useRef<string | null>(null);
  const syncInFlightRef = useRef<Promise<boolean> | null>(null);

  const clearActivationArtifacts = useCallback(async (notice?: string) => {
    credentialRef.current = null;
    setStoredAccessToken(null);
    setStoredPinSetupToken(null);
    setPinSetupToken(null);
    setUser(null);
    setOverlay('none');
    await Promise.all([
      removeSecureItem(ACTIVATION_CREDENTIAL_KEY),
      removeSecureItem(ACCESS_TOKEN_SECURE_KEY),
      removeSecureItem(CACHED_USER_KEY),
      removeSecureItem(SESSION_LOCKED_KEY),
    ]);
    setSessionNotice(notice ?? null);
    setRoute('ACTIVATION');
  }, []);

  const syncActivationStatus = useCallback(
    async (explicitCredential?: string): Promise<boolean> => {
      const cred =
        explicitCredential ??
        credentialRef.current ??
        (await readSecureItem(ACTIVATION_CREDENTIAL_KEY));
      if (!cred) {
        return true;
      }

      if (syncInFlightRef.current) {
        return syncInFlightRef.current;
      }

      const task = (async () => {
        try {
          const result = await activationService.syncCredentialStatus({
            activationCredential: cred,
            installationId,
          });
          if (!result.active) {
            await clearActivationArtifacts(
              result.reason ||
                (result.status === 'REVOKED'
                  ? 'Activation has been revoked by an administrator.'
                  : 'Activation is no longer valid. Please enter a new activation code.'),
            );
            return false;
          }
          if (result.user) {
            setUser(result.user);
            setPhoneNumber(result.user.phoneNumber);
            setStoredPhone(result.user.phoneNumber);
            void saveSecureItem(CACHED_USER_KEY, JSON.stringify(result.user));
          }
          return true;
        } catch (err) {
          // Offline or server sleeping/unavailable: preserve local activation cleanly
          if (isConnectionError(err)) {
            return true;
          }
          return true;
        } finally {
          syncInFlightRef.current = null;
        }
      })();

      syncInFlightRef.current = task;
      return task;
    },
    [clearActivationArtifacts, installationId],
  );

  const resolveStartupState = useCallback(
    async (expiredNotice?: string) => {
      const [storedCred, cachedUserRaw, secureToken, lockedFlag] =
        await Promise.all([
          readSecureItem(ACTIVATION_CREDENTIAL_KEY),
          readSecureItem(CACHED_USER_KEY),
          readSecureItem(ACCESS_TOKEN_SECURE_KEY),
          readSecureItem(SESSION_LOCKED_KEY),
        ]);

      const activeToken = getStoredAccessToken() || secureToken;
      if (activeToken && !getStoredAccessToken()) {
        setStoredAccessToken(activeToken);
      }

      // 1. Offline-first check: saved signed activation credential opens immediately
      if (
        storedCred &&
        hasValidLocalCredentialEnvelope(storedCred, installationId)
      ) {
        credentialRef.current = storedCred;

        if (lockedFlag === '1') {
          setUser(null);
          setSessionNotice(expiredNotice ?? null);
          setRoute('PIN_AUTH');
          void syncActivationStatus(storedCred);
          return;
        }

        const cachedProfile =
          parseCachedUser(cachedUserRaw) ??
          buildFallbackProfileFromCredential(storedCred);
        if (cachedProfile) {
          setUser(cachedProfile);
          if (cachedProfile.phoneNumber) {
            setPhoneNumber(cachedProfile.phoneNumber);
            setStoredPhone(cachedProfile.phoneNumber);
          }
          setSessionNotice(null);
          setRoute('DIALER');
          // Synchronize non-blockingly when backend is reachable
          void syncActivationStatus(storedCred);
          return;
        }
      }

      // 2. Fallback for direct session token (e.g., pre-existing test / PIN login session)
      if (activeToken) {
        try {
          const profile = await authService.getProfile(true);
          if (profile.activationStatus === 'ACTIVATED') {
            setUser(profile);
            setPhoneNumber(profile.phoneNumber);
            setStoredPhone(profile.phoneNumber);
            setSessionNotice(null);
            setRoute('DIALER');
            return;
          }
        } catch (err) {
          if (!isConnectionError(err)) {
            setStoredAccessToken(null);
          }
        }
      }

      // 3. Fallback backend installation check if no local credential saved yet
      try {
        const status = await activationService.getInstallationStatus(installationId);
        if (status.isActivated) {
          if (status.phoneNumber) {
            setPhoneNumber(status.phoneNumber);
            setStoredPhone(status.phoneNumber);
          }

          if (!status.hasPin && getStoredPinSetupToken()) {
            setRoute('PIN_SETUP');
            return;
          }

          setSessionNotice(
            expiredNotice ??
              (activeToken
                ? 'Your session expired or was revoked. Please enter your PIN.'
                : null),
          );
          setRoute('PIN_AUTH');
          return;
        }
      } catch {
        // Fallback to activation screen if unactivated and unreachable
      }

      setUser(null);
      setSessionNotice(expiredNotice ?? null);
      setRoute('ACTIVATION');
    },
    [installationId, syncActivationStatus],
  );

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      void (async () => {
        if (credentialRef.current) {
          const stillActive = await syncActivationStatus();
          if (!stillActive) {
            return;
          }
        }
        setUser(null);
        setOverlay('none');
        void saveSecureItem(SESSION_LOCKED_KEY, '1');
        setSessionNotice('Session expired or revoked. Please verify your PIN.');
        setRoute('PIN_AUTH');
      })();
    });

    void resolveStartupState();
  }, [resolveStartupState, syncActivationStatus]);

  // Background activation sync when network reconnects or app returns to foreground
  useEffect(() => {
    if (route === 'BOOTING' || route === 'ACTIVATION') {
      return undefined;
    }

    const triggerSync = () => {
      if (
        typeof navigator !== 'undefined' &&
        navigator.onLine === false
      ) {
        return;
      }
      if (document.visibilityState === 'hidden') {
        return;
      }
      void syncActivationStatus();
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
  }, [route, syncActivationStatus]);

  const handleActivated = useCallback(
    async (result: ActivateResult) => {
      credentialRef.current = result.activationCredential;
      const tasks: Array<Promise<void>> = [
        saveSecureItem(ACTIVATION_CREDENTIAL_KEY, result.activationCredential),
        removeSecureItem(SESSION_LOCKED_KEY),
      ];

      if (result.phoneNumber) {
        const normalized = normalizeEthiopianPhone(result.phoneNumber);
        setPhoneNumber(normalized);
        setStoredPhone(normalized);
      }

      if (result.accessToken) {
        setStoredAccessToken(result.accessToken);
        tasks.push(saveSecureItem(ACCESS_TOKEN_SECURE_KEY, result.accessToken));
      }

      if (result.user) {
        setUser(result.user);
        tasks.push(saveSecureItem(CACHED_USER_KEY, JSON.stringify(result.user)));
      }

      await Promise.all(tasks);

      if (result.hasPin === false && result.pinSetupToken) {
        setPinSetupToken(result.pinSetupToken);
        setStoredPinSetupToken(result.pinSetupToken);
        setSessionNotice(null);
        setRoute('PIN_SETUP');
        return;
      }

      setPinSetupToken(null);
      setStoredPinSetupToken(null);
      setSessionNotice(null);
      setActiveTab('phone');
      setOverlay('none');
      setRoute('DIALER');
    },
    [],
  );

  const handlePinConfigured = useCallback((phone: string) => {
    setPhoneNumber(phone);
    setStoredPhone(phone);
    setPinSetupToken(null);
    setStoredPinSetupToken(null);
    setSessionNotice('PIN configured. Enter your PIN to unlock the dialer.');
    setRoute('PIN_AUTH');
  }, []);

  const handleAuthenticated = useCallback((profile: UserProfile) => {
    setUser(profile);
    setPhoneNumber(profile.phoneNumber);
    setStoredPhone(profile.phoneNumber);
    setSessionNotice(null);
    setActiveTab('phone');
    setOverlay('none');
    void removeSecureItem(SESSION_LOCKED_KEY);
    const token = getStoredAccessToken();
    if (token) {
      void saveSecureItem(ACCESS_TOKEN_SECURE_KEY, token);
    }
    void saveSecureItem(CACHED_USER_KEY, JSON.stringify(profile));
    setRoute('DIALER');
  }, []);

  const updateUser = useCallback((profile: UserProfile) => {
    setUser(profile);
    void saveSecureItem(CACHED_USER_KEY, JSON.stringify(profile));
  }, []);

  const lockApplication = useCallback(async () => {
    await authService.logout();
    setUser(null);
    setOverlay('none');
    await Promise.all([
      removeSecureItem(ACCESS_TOKEN_SECURE_KEY),
      saveSecureItem(SESSION_LOCKED_KEY, '1'),
    ]);
    setSessionNotice('Application locked. Enter your PIN to continue.');
    setRoute('PIN_AUTH');
  }, []);

  const logoutApplication = useCallback(async () => {
    await authService.logout();
    setUser(null);
    setOverlay('none');
    await Promise.all([
      removeSecureItem(ACCESS_TOKEN_SECURE_KEY),
      saveSecureItem(SESSION_LOCKED_KEY, '1'),
    ]);
    setSessionNotice('Logged out. Sign in with your PIN to continue.');
    setRoute('PIN_AUTH');
  }, []);

  const goToPinAuth = useCallback((phone?: string, notice?: string) => {
    if (phone) {
      const normalized = normalizeEthiopianPhone(phone);
      setPhoneNumber(normalized);
      if (ETHIOPIAN_MOBILE_REGEX.test(normalized)) {
        setStoredPhone(normalized);
      }
    }
    setSessionNotice(notice ?? null);
    setRoute('PIN_AUTH');
  }, []);

  const goToActivation = useCallback(
    (notice?: string) => {
      void clearActivationArtifacts(notice);
    },
    [clearActivationArtifacts],
  );

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  const value = useMemo<AppStoreValue>(
    () => ({
      route,
      activeTab,
      overlay,
      installationId,
      phoneNumber,
      user,
      pinSetupToken,
      sessionNotice,
      setActiveTab,
      setOverlay,
      clearSessionNotice,
      goToPinAuth,
      goToActivation,
      handleActivated,
      handlePinConfigured,
      handleAuthenticated,
      updateUser,
      lockApplication,
      logoutApplication,
    }),
    [
      route,
      activeTab,
      overlay,
      installationId,
      phoneNumber,
      user,
      pinSetupToken,
      sessionNotice,
      clearSessionNotice,
      goToPinAuth,
      goToActivation,
      handleActivated,
      handlePinConfigured,
      handleAuthenticated,
      updateUser,
      lockApplication,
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
