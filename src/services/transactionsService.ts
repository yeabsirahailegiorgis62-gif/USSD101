import type { TransactionReceipt } from '@/types/api.types';
import { apiRequest } from './apiClient';

export const transactionsService = {
  getReceipt(transactionId: string): Promise<TransactionReceipt> {
    return apiRequest<TransactionReceipt>(
      `/transactions/${transactionId}/receipt`,
      { authenticated: true },
    );
  },
};

