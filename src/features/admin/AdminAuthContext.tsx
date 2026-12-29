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
  getStoredAdminToken,
  registerAdminUnauthorizedHandler,
  setStoredAdminToken,
} from '@/services/adminApiClient';
import { adminService } from '@/services/adminService';
import type { AdminUser } from '@/types/admin.types';

interface AdminAuthContextValue {
  admin: AdminUser | null;
  isCheckingAuth: boolean;
  authNotice: string | null;
  setSignedInAdmin: (admin: AdminUser) => void;
  logoutAdmin: () => Promise<void>;
  clearAuthNotice: () => void;
}

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  useEffect(() => {
    registerAdminUnauthorizedHandler(() => {
      setAdmin(null);
      setAuthNotice('Your administrator session expired. Please sign in again.');
    });

    async function verifySession() {
      const token = getStoredAdminToken();
      if (!token) {
        setIsCheckingAuth(false);
        return;
      }

      try {
        const profile = await adminService.getMe(true);
        setAdmin(profile);
      } catch {
        setStoredAdminToken(null);
        setAdmin(null);
      } finally {
        setIsCheckingAuth(false);
      }
    }

    void verifySession();
  }, []);

  const setSignedInAdmin = useCallback((user: AdminUser) => {
    setAdmin(user);
    setAuthNotice(null);
  }, []);

  const logoutAdmin = useCallback(async () => {
    await adminService.logout();
    setAdmin(null);
    setAuthNotice('Signed out of administrator console.');
  }, []);

  const clearAuthNotice = useCallback(() => {
    setAuthNotice(null);
  }, []);

  const value = useMemo(
    () => ({
      admin,
      isCheckingAuth,
      authNotice,
      setSignedInAdmin,
      logoutAdmin,
      clearAuthNotice,
    }),
    [
      admin,
      isCheckingAuth,
      authNotice,
      setSignedInAdmin,
      logoutAdmin,
      clearAuthNotice,
    ],
  );

  return (
    <AdminAuthContext.Provider value={value}>
      {children}
    </AdminAuthContext.Provider>
  );
}

export function useAdminAuth(): AdminAuthContextValue {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) {
    throw new Error('useAdminAuth must be used inside AdminAuthProvider');
  }
  return ctx;
}

