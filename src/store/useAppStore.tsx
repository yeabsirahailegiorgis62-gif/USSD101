import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  getStoredAccessToken,
  registerUnauthorizedHandler,
  setStoredAccessToken,
} from '@/services/apiClient';
import { activationService } from '@/services/activationService';
import { authService } from '@/services/authService';
import type { UserProfile } from '@/types/api.types';
import { ETHIOPIAN_MOBILE_REGEX, normalizeEthiopianPhone } from '@/utils/phone';

export type AppRoute =
  | 'BOOTING'
  | 'ACTIVATION'
  | 'PIN_SETUP'
  | 'PIN_AUTH'
  | 'DIALER';

export type BottomTab = 'phone' | 'messages';
export type DialerOverlay = 'none' | 'settings' | 'account_info';

const INSTALLATION_ID_KEY = 'cbe_sim_installation_id';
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
  handleActivated: (params: {
    phoneNumber: string;
    pinSetupToken?: string;
    hasPin?: boolean;
  }) => void;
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

  const resolveStartupState = useCallback(
    async (expiredNotice?: string) => {
      // 1. Validate existing session token with backend (never trust storage alone)
      const token = getStoredAccessToken();
      if (token) {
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
        } catch {
          setStoredAccessToken(null);
        }
      }

      // 2. Check backend installation activation status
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
              (token ? 'Your session expired or was revoked. Please enter your PIN.' : null),
          );
          setRoute('PIN_AUTH');
          return;
        }
      } catch {
        // Fallback to activation screen if backend status check fails
      }

      setUser(null);
      setSessionNotice(expiredNotice ?? null);
      setRoute('ACTIVATION');
    },
    [installationId],
  );

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setUser(null);
      setOverlay('none');
      void resolveStartupState('Session expired or revoked. Please verify your PIN.');
    });

    void resolveStartupState();
  }, [resolveStartupState]);

  const handleActivated = useCallback(
    (params: { phoneNumber: string; pinSetupToken?: string; hasPin?: boolean }) => {
      const normalized = normalizeEthiopianPhone(params.phoneNumber);
      setPhoneNumber(normalized);
      setStoredPhone(normalized);
      if (params.hasPin || !params.pinSetupToken) {
        setPinSetupToken(null);
        setStoredPinSetupToken(null);
        setSessionNotice('Account activated. Enter your PIN to unlock the dialer.');
        setRoute('PIN_AUTH');
        return;
      }
      setPinSetupToken(params.pinSetupToken);
      setStoredPinSetupToken(params.pinSetupToken);
      setSessionNotice(null);
      setRoute('PIN_SETUP');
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
    setRoute('DIALER');
  }, []);

  const updateUser = useCallback((profile: UserProfile) => {
    setUser(profile);
  }, []);

  const lockApplication = useCallback(async () => {
    await authService.logout();
    setUser(null);
    setOverlay('none');
    setSessionNotice('Application locked. Enter your PIN to continue.');
    setRoute('PIN_AUTH');
  }, []);

  const logoutApplication = useCallback(async () => {
    await authService.logout();
    setUser(null);
    setOverlay('none');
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

  const goToActivation = useCallback((notice?: string) => {
    setSessionNotice(notice ?? null);
    setRoute('ACTIVATION');
  }, []);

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

