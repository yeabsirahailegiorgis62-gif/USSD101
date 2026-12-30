import type {
  ActivateResult,
  CredentialSyncResult,
  InstallationStatusResult,
  VerifyActivationResult,
} from '@/types/api.types';
import { ApiRequestError, apiRequest } from './apiClient';

function normalizeActivationCode(code: string): string {
  return code.replace(/[\s-]+/g, '').trim().toUpperCase();
}

export const activationService = {
  getInstallationStatus(installationId: string): Promise<InstallationStatusResult> {
    const query = encodeURIComponent(installationId);
    return apiRequest<InstallationStatusResult>(
      `/activation/installation-status?installationId=${query}`,
    );
  },

  verifyCode(activationCode: string): Promise<VerifyActivationResult> {
    return apiRequest<VerifyActivationResult>('/activation/verify', {
      method: 'POST',
      body: {
        activationCode: normalizeActivationCode(activationCode),
      },
    });
  },

  async activate(params: {
    activationCode: string;
    installationId: string;
  }): Promise<ActivateResult> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 65000);
    try {
      return await apiRequest<ActivateResult>('/activation/activate', {
        method: 'POST',
        body: {
          activationCode: normalizeActivationCode(params.activationCode),
          installationId: params.installationId,
        },
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new ApiRequestError(
          'Activation server timed out. Check your connection or retry in a moment.',
          0,
        );
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
    }
  },

  async syncCredentialStatus(params: {
    activationCredential: string;
    installationId: string;
  }): Promise<CredentialSyncResult> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 30000);
    try {
      return await apiRequest<CredentialSyncResult>(
        '/activation/credential-status',
        {
          method: 'POST',
          body: params,
          signal: controller.signal,
        },
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new ApiRequestError('Connection timed out while checking status.', 0);
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
    }
  },
};
