import type {
  AccessRequestResult,
  AccessRequestStatusResult,
  ActivateResult,
  InstallationStatusResult,
  VerifyActivationResult,
} from '@/types/api.types';
import { apiRequest } from './apiClient';

export const activationService = {
  getInstallationStatus(installationId: string): Promise<InstallationStatusResult> {
    const query = encodeURIComponent(installationId);
    return apiRequest<InstallationStatusResult>(
      `/activation/installation-status?installationId=${query}`,
    );
  },

  requestAccess(params: {
    email: string;
    fullName?: string;
    phoneNumber?: string;
    installationId?: string;
  }): Promise<AccessRequestResult> {
    return apiRequest<AccessRequestResult>('/activation/request', {
      method: 'POST',
      body: {
        email: params.email.trim().toLowerCase(),
        ...(params.fullName?.trim() ? { fullName: params.fullName.trim() } : {}),
        ...(params.phoneNumber?.trim()
          ? { phoneNumber: params.phoneNumber.trim() }
          : {}),
        ...(params.installationId?.trim()
          ? { installationId: params.installationId.trim() }
          : {}),
      },
    });
  },

  getRequestStatus(params: {
    email?: string;
    installationId?: string;
  }): Promise<AccessRequestStatusResult> {
    const sp = new URLSearchParams();
    if (params.email?.trim()) {
      sp.set('email', params.email.trim().toLowerCase());
    }
    if (params.installationId?.trim()) {
      sp.set('installationId', params.installationId.trim());
    }
    return apiRequest<AccessRequestStatusResult>(
      `/activation/request-status?${sp.toString()}`,
    );
  },

  verifyCode(activationCode: string): Promise<VerifyActivationResult> {
    return apiRequest<VerifyActivationResult>('/activation/verify', {
      method: 'POST',
      body: { activationCode: activationCode.trim() },
    });
  },

  activate(params: {
    activationCode: string;
    phoneNumber?: string;
    email?: string;
    installationId: string;
  }): Promise<ActivateResult> {
    return apiRequest<ActivateResult>('/activation/activate', {
      method: 'POST',
      body: {
        activationCode: params.activationCode.trim(),
        ...(params.phoneNumber?.trim()
          ? { phoneNumber: params.phoneNumber.trim() }
          : {}),
        ...(params.email?.trim()
          ? { email: params.email.trim().toLowerCase() }
          : {}),
        installationId: params.installationId,
      },
    });
  },
};

