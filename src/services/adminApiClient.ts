import type { ApiErrorPayload, ApiResponse } from '@/types/api.types';
import { resolveApiBaseUrl } from '@/utils/apiBaseUrl';
import { ApiRequestError } from './apiClient';

const ADMIN_TOKEN_STORAGE_KEY = 'cbe_admin_access_token';

let adminUnauthorizedHandler: (() => void) | null = null;

export function registerAdminUnauthorizedHandler(handler: () => void): void {
  adminUnauthorizedHandler = handler;
}

export function getStoredAdminToken(): string | null {
  try {
    return window.sessionStorage.getItem(ADMIN_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredAdminToken(token: string | null): void {
  try {
    if (token) {
      window.sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

interface AdminRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH';
  body?: unknown;
  authenticated?: boolean;
  skipUnauthorizedHook?: boolean;
}

export async function adminApiRequest<T>(
  path: string,
  options: AdminRequestOptions = {},
): Promise<T> {
  const {
    method = 'GET',
    body,
    authenticated = true,
    skipUnauthorizedHook = false,
  } = options;

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (authenticated) {
    const token = getStoredAdminToken();
    if (!token) {
      throw new ApiRequestError('Administrator authentication required', 401);
    }
    headers.Authorization = `Bearer ${token}`;
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const apiBaseUrl = resolveApiBaseUrl();
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${normalizedPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiRequestError(
      'Unable to reach administration backend server. Ensure the backend service is running and reachable.',
      0,
    );
  }

  const payload = (await response.json().catch(() => null)) as
    | ApiResponse<T>
    | ApiErrorPayload
    | null;

  if (!response.ok) {
    if (
      (response.status === 401 || response.status === 403) &&
      authenticated &&
      !skipUnauthorizedHook
    ) {
      if (response.status === 401) {
        setStoredAdminToken(null);
        adminUnauthorizedHandler?.();
      }
    }
    const message =
      payload && 'message' in payload && typeof payload.message === 'string'
        ? payload.message
        : `Request failed with status ${response.status}`;
    throw new ApiRequestError(message, response.status);
  }

  if (!payload || !('data' in payload)) {
    throw new ApiRequestError('Unexpected server response format', response.status);
  }

  return payload.data;
}

