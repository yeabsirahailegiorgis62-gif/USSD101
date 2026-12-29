import type { PinVerifyResult, UserProfile } from '@/types/api.types';
import { apiRequest, setStoredAccessToken } from './apiClient';

export const authService = {
  setupPin(params: {
    phoneNumber: string;
    pin: string;
    pinSetupToken: string;
  }): Promise<UserProfile> {
    return apiRequest<UserProfile>('/auth/pin/setup', {
      method: 'POST',
      body: params,
    });
  },

  async verifyPin(params: {
    phoneNumber?: string;
    email?: string;
    pin: string;
  }): Promise<PinVerifyResult> {
    const result = await apiRequest<PinVerifyResult>('/auth/pin/verify', {
      method: 'POST',
      body: params,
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

