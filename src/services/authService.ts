import type { AuthSessionResult, UserProfile } from '@/types/api.types';
import { apiRequest, setStoredAccessToken } from './apiClient';

export const authService = {
  async login(params: {
    email: string;
    password: string;
  }): Promise<AuthSessionResult> {
    const result = await apiRequest<AuthSessionResult>('/auth/login', {
      method: 'POST',
      authenticated: false,
      timeoutMs: 65_000,
      timeoutMessage:
        'Unable to connect. Please check your internet connection and try again.',
      body: {
        email: params.email.trim().toLowerCase(),
        password: params.password,
      },
    });
    setStoredAccessToken(result.accessToken);
    return result;
  },

  getProfile(skipUnauthorizedHook = false): Promise<UserProfile> {
    return apiRequest<UserProfile>('/users/me', {
      authenticated: true,
      skipUnauthorizedHook,
    });
  },

  updateProfile(params: { fullName: string }): Promise<UserProfile> {
    return apiRequest<UserProfile>('/users/me', {
      method: 'PATCH',
      authenticated: true,
      body: { fullName: params.fullName.trim() },
    });
  },

  changePin(params: {
    currentPin: string;
    newPin: string;
  }): Promise<{ changed: boolean; revokedOtherSessions?: number }> {
    return apiRequest<{ changed: boolean; revokedOtherSessions?: number }>(
      '/auth/pin/change',
      {
        method: 'POST',
        authenticated: true,
        body: params,
      },
    );
  },

  async logout(): Promise<void> {
    try {
      await apiRequest<{ loggedOut: boolean }>('/auth/logout', {
        method: 'POST',
        authenticated: true,
        skipUnauthorizedHook: true,
      });
    } finally {
      setStoredAccessToken(null);
    }
  },
};

