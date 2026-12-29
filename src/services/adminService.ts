import type {
  AdminAccessRequestsResult,
  AdminAccountDetail,
  AdminAccountItem,
  AdminActivationItem,
  AdminApprovedAccessRequest,
  AdminAuditLogItem,
  AdminCustomerDetail,
  AdminCustomerItem,
  AdminDashboardData,
  AdminGeneratedActivation,
  AdminLoginResult,
  AdminMessageItem,
  AdminTransactionDetail,
  AdminTransactionItem,
  AdminUser,
  PaginatedResult,
} from '@/types/admin.types';
import { adminApiRequest, setStoredAdminToken } from './adminApiClient';

function toQueryString(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && String(v).trim() !== '') {
      sp.set(k, String(v).trim());
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : '';
}

export const adminService = {
  async login(email: string, password: string): Promise<AdminLoginResult> {
    const result = await adminApiRequest<AdminLoginResult>('/admin/auth/login', {
      method: 'POST',
      authenticated: false,
      body: { email: email.trim(), password },
    });
    setStoredAdminToken(result.accessToken);
    return result;
  },

  getMe(skipUnauthorizedHook = false): Promise<AdminUser> {
    return adminApiRequest<AdminUser>('/admin/auth/me', {
      skipUnauthorizedHook,
    });
  },

  async logout(): Promise<void> {
    try {
      await adminApiRequest<{ loggedOut: boolean }>('/admin/auth/logout', {
        method: 'POST',
        skipUnauthorizedHook: true,
      });
    } finally {
      setStoredAdminToken(null);
    }
  },

  getDashboard(): Promise<AdminDashboardData> {
    return adminApiRequest<AdminDashboardData>('/admin/dashboard');
  },

  listCustomers(params: {
    search?: string;
    status?: string;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResult<AdminCustomerItem>> {
    return adminApiRequest(`/admin/customers${toQueryString(params)}`);
  },

  getCustomer(id: string): Promise<AdminCustomerDetail> {
    return adminApiRequest(`/admin/customers/${id}`);
  },

  updateCustomerStatus(
    id: string,
    payload: { status: 'ACTIVATED' | 'SUSPENDED'; reason: string },
  ) {
    return adminApiRequest(`/admin/customers/${id}/status`, {
      method: 'PATCH',
      body: payload,
    });
  },

  listActivations(params: {
    search?: string;
    status?: string;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResult<AdminActivationItem>> {
    return adminApiRequest(`/admin/activations${toQueryString(params)}`);
  },

  generateActivation(payload: {
    userId?: string;
    ttlHours?: number;
  }): Promise<AdminGeneratedActivation> {
    return adminApiRequest('/admin/activations/generate', {
      method: 'POST',
      body: payload,
    });
  },

  revokeActivation(
    id: string,
    payload: { reason?: string; revokeUser?: boolean },
  ) {
    return adminApiRequest(`/admin/activations/${id}/revoke`, {
      method: 'POST',
      body: payload,
    });
  },

  listAccessRequests(params: {
    search?: string;
    status?: string;
    page?: number;
    limit?: number;
  }): Promise<AdminAccessRequestsResult> {
    return adminApiRequest(`/admin/access-requests${toQueryString(params)}`);
  },

  approveAccessRequest(
    id: string,
    payload: { ttlHours?: number; initialBalance?: string } = {},
  ): Promise<AdminApprovedAccessRequest> {
    return adminApiRequest(`/admin/access-requests/${id}/approve`, {
      method: 'POST',
      body: payload,
    });
  },

  rejectAccessRequest(id: string, payload: { reason?: string } = {}) {
    return adminApiRequest(`/admin/access-requests/${id}/reject`, {
      method: 'POST',
      body: payload,
    });
  },

  listAccounts(params: {
    search?: string;
    isActive?: string;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResult<AdminAccountItem>> {
    return adminApiRequest(`/admin/accounts${toQueryString(params)}`);
  },

  getAccount(id: string): Promise<AdminAccountDetail> {
    return adminApiRequest(`/admin/accounts/${id}`);
  },

  adjustAccount(
    id: string,
    payload: {
      adjustmentType: 'CREDIT' | 'DEBIT';
      amount: string;
      reason: string;
      idempotencyKey: string;
    },
  ) {
    return adminApiRequest(`/admin/accounts/${id}/adjust`, {
      method: 'POST',
      body: payload,
    });
  },

  listTransactions(params: {
    search?: string;
    status?: string;
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResult<AdminTransactionItem>> {
    return adminApiRequest(`/admin/transactions${toQueryString(params)}`);
  },

  getTransaction(id: string): Promise<AdminTransactionDetail> {
    return adminApiRequest(`/admin/transactions/${id}`);
  },

  listMessages(params: {
    search?: string;
    isRead?: string;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResult<AdminMessageItem>> {
    return adminApiRequest(`/admin/messages${toQueryString(params)}`);
  },

  listAuditLogs(params: {
    search?: string;
    actionType?: string;
    outcome?: string;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResult<AdminAuditLogItem>> {
    return adminApiRequest(`/admin/audit-logs${toQueryString(params)}`);
  },
};

