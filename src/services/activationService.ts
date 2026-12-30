import type {
  ActivateResult,
  InstallationStatusResult,
  VerifyActivationResult,
} from '@/types/api.types';
import { normalizeEthiopianPhone } from '@/utils/phone';
import { apiRequest } from './apiClient';

export const activationService = {
  getInstallationStatus(installationId: string): Promise<InstallationStatusResult> {
    const query = encodeURIComponent(installationId);
    return apiRequest<InstallationStatusResult>(
      `/activation/installation-status?installationId=${query}`,
    );
  },

  verifyCode(
    activationCode: string,
    phoneNumber?: string,
  ): Promise<VerifyActivationResult> {
    return apiRequest<VerifyActivationResult>('/activation/verify', {
      method: 'POST',
      body: {
        activationCode: activationCode.trim().toUpperCase(),
        ...(phoneNumber?.trim()
          ? { phoneNumber: normalizeEthiopianPhone(phoneNumber) }
          : {}),
      },
    });
  },

  activate(params: {
    activationCode: string;
    phoneNumber: string;
    installationId: string;
  }): Promise<ActivateResult> {
    return apiRequest<ActivateResult>('/activation/activate', {
      method: 'POST',
      body: {
        activationCode: params.activationCode.trim().toUpperCase(),
        phoneNumber: normalizeEthiopianPhone(params.phoneNumber),
        installationId: params.installationId,
      },
    });
  },
};
