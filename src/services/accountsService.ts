import type {
  AccountSummary,
  CustomerDemoAdjustmentResult,
} from '@/types/api.types';
import { apiRequest } from './apiClient';

export const accountsService = {
  listMyAccounts(): Promise<AccountSummary[]> {
    return apiRequest<AccountSummary[]>('/accounts', {
      authenticated: true,
    });
  },

  adjustOwnDemoBalance(
    accountId: string,
    params: {
      adjustmentType: 'CREDIT' | 'DEBIT';
      amount: string;
      reason: string;
      idempotencyKey: string;
    },
  ): Promise<CustomerDemoAdjustmentResult> {
    return apiRequest<CustomerDemoAdjustmentResult>(
      `/accounts/${accountId}/demo-adjustment`,
      {
        method: 'POST',
        authenticated: true,
        body: params,
      },
    );
  },

  setOwnDemoBalance(
    accountId: string,
    params: {
      newBalance: string;
      reason?: string;
      idempotencyKey: string;
    },
  ): Promise<CustomerDemoAdjustmentResult> {
    return apiRequest<CustomerDemoAdjustmentResult>(
      `/accounts/${accountId}/demo-balance`,
      {
        method: 'PATCH',
        authenticated: true,
        body: params,
      },
    );
  },
};

