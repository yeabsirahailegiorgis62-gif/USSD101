import type { SimulatedMessage } from '@/types/api.types';
import { apiRequest } from './apiClient';

export const messagesService = {
  listMessages(): Promise<SimulatedMessage[]> {
    return apiRequest<SimulatedMessage[]>('/messages', {
      authenticated: true,
    });
  },

  markAsRead(messageId: string): Promise<SimulatedMessage> {
    return apiRequest<SimulatedMessage>(`/messages/${messageId}/read`, {
      method: 'PATCH',
      authenticated: true,
    });
  },
};

