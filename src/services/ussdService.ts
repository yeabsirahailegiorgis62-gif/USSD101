import type {
  BackendUssdCancelResult,
  BackendUssdResponse,
} from '@/types/api.types';
import { apiRequest } from './apiClient';

export const ussdService = {
  startSession(code: string, signal?: AbortSignal): Promise<BackendUssdResponse> {
    return apiRequest<BackendUssdResponse>('/ussd/session/start', {
      method: 'POST',
      authenticated: true,
      body: { code: code.trim() },
      signal,
    });
  },

  submitInput(
    sessionId: string,
    input: string,
    signal?: AbortSignal,
  ): Promise<BackendUssdResponse> {
    return apiRequest<BackendUssdResponse>('/ussd/session/input', {
      method: 'POST',
      authenticated: true,
      body: { sessionId, input },
      signal,
    });
  },

  cancelSession(sessionId: string): Promise<BackendUssdCancelResult> {
    return apiRequest<BackendUssdCancelResult>('/ussd/session/cancel', {
      method: 'POST',
      authenticated: true,
      body: { sessionId },
    });
  },
};

