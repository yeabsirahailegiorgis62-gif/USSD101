import type { ApiErrorPayload, ApiResponse } from '@/types/api.types';
import { resolveApiBaseUrl } from '@/utils/apiBaseUrl';

const TOKEN_STORAGE_KEY = 'cbe_sim_access_token';

export class ApiRequestError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = 'ApiRequestError';
    this.statusCode = statusCode;
  }
}

export function isConnectionError(error: unknown): boolean {
  if (!(error instanceof ApiRequestError)) {
    return false;
  }
  return (
    error.statusCode === 0 ||
    error.statusCode === 502 ||
    error.statusCode === 503 ||
    error.statusCode === 504
  );
}

let unauthorizedHandler: (() => void) | null = null;

export function registerUnauthorizedHandler(handler: () => void): void {
  unauthorizedHandler = handler;
}

export function getStoredAccessToken(): string | null {
  try {
    return (
      window.sessionStorage.getItem(TOKEN_STORAGE_KEY) ||
      window.localStorage.getItem(TOKEN_STORAGE_KEY)
    );
  } catch {
    return null;
  }
}

export function setStoredAccessToken(token: string | null): void {
  try {
    if (token) {
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  authenticated?: boolean;
  skipUnauthorizedHook?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
  timeoutMessage?: string;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const {
    method = 'GET',
    body,
    authenticated = false,
    skipUnauthorizedHook = false,
    signal,
    timeoutMs,
    timeoutMessage,
  } = options;

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (authenticated) {
    const token = getStoredAccessToken();
    if (!token) {
      throw new ApiRequestError('Authentication required', 401);
    }
    headers.Authorization = `Bearer ${token}`;
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const apiBaseUrl = resolveApiBaseUrl();

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  let requestSignal = signal;
  let onExternalAbort: (() => void) | undefined;

  if (timeoutMs && timeoutMs > 0) {
    const controller = new AbortController();
    timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    if (signal) {
      if (signal.aborted) {
        controller.abort();
      } else {
        onExternalAbort = () => controller.abort();
        signal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }
    requestSignal = controller.signal;
  }

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${normalizedPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: requestSignal,
    });
  } catch (err) {
    if (timedOut) {
      throw new ApiRequestError(
        timeoutMessage ||
          'Unable to connect to the server. Check your internet connection or retry in a moment.',
        0,
      );
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new ApiRequestError(
      'Unable to connect to the server. Check your internet connection or retry in a moment.',
      0,
    );
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
    if (signal && onExternalAbort) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }

  const payload = (await response.json().catch(() => null)) as
    | ApiResponse<T>
    | ApiErrorPayload
    | null;

  if (!response.ok) {
    if (response.status === 401 && authenticated && !skipUnauthorizedHook) {
      setStoredAccessToken(null);
      unauthorizedHandler?.();
    }
    if (
      (response.status === 502 ||
        response.status === 503 ||
        response.status === 504) &&
      (!payload || !('message' in payload))
    ) {
      throw new ApiRequestError(
        'Server is starting up or temporarily unreachable. Please try again in a moment.',
        response.status,
      );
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

