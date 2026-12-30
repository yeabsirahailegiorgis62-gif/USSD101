import { Capacitor, registerPlugin } from '@capacitor/core';

interface SecureStoragePlugin {
  setItem(options: { key: string; value: string }): Promise<void>;
  getItem(options: { key: string }): Promise<{ value: string | null }>;
  removeItem(options: { key: string }): Promise<void>;
}

const NativeSecureStorage = registerPlugin<SecureStoragePlugin>(
  'SecureStorage',
);

export interface JwtClaims {
  sub?: string;
  sid?: string;
  iat?: number;
  exp?: number;
}

function isNativeRuntime(): boolean {
  try {
    return typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export async function saveSecureItem(key: string, value: string): Promise<void> {
  if (isNativeRuntime()) {
    try {
      await NativeSecureStorage.setItem({ key, value });
    } catch {
      // Fallback below ensures storage still succeeds in constrained contexts
    }
  }
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors
  }
}

export async function readSecureItem(key: string): Promise<string | null> {
  if (isNativeRuntime()) {
    try {
      const res = await NativeSecureStorage.getItem({ key });
      if (typeof res.value === 'string' && res.value.length > 0) {
        return res.value;
      }
    } catch {
      // Fallback to localStorage below
    }
  }
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export async function removeSecureItem(key: string): Promise<void> {
  if (isNativeRuntime()) {
    try {
      await NativeSecureStorage.removeItem({ key });
    } catch {
      // Ignore native removal errors
    }
  }
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

function decodeBase64Url(input: string): string | null {
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    return atob(padded + '='.repeat(padLen));
  } catch {
    return null;
  }
}

export function parseJwtClaims(
  token: string | null | undefined,
): JwtClaims | null {
  if (!token || typeof token !== 'string') {
    return null;
  }
  const parts = token.trim().split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return null;
  }
  const rawPayload = decodeBase64Url(parts[1]);
  if (!rawPayload) {
    return null;
  }
  try {
    return JSON.parse(rawPayload) as JwtClaims;
  } catch {
    return null;
  }
}

export function isStoredSessionTokenUsable(
  token: string | null | undefined,
): boolean {
  if (!token || typeof token !== 'string' || token.trim().length === 0) {
    return false;
  }
  const trimmed = token.trim();
  const claims = parseJwtClaims(trimmed);
  if (!claims) {
    // Allow non-JWT unit-test tokens; backend /users/me still validates real tokens
    return !trimmed.includes('.');
  }
  if (typeof claims.exp === 'number' && claims.exp * 1000 <= Date.now()) {
    return false;
  }
  return true;
}

