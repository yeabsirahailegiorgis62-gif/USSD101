export interface AdminUser {
  id: string;
  fullName: string;
  email: string;
  role: 'ACTIVATION_ADMIN';
  activationStatus?: string;
}

export interface AdminLoginResult {
  accessToken: string;
  expiresAt: string;
  admin: AdminUser;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: PaginationMeta;
  summary?: {
    available: number;
    activated: number;
    expired: number;
    revoked: number;
  };
}

export interface AdminDashboardData {
  isSimulatedData: boolean;
  metrics: {
    totalCustomers: number;
    activeCustomers: number;
    inactiveCustomers: number;
    totalAccounts: number;
    totalSuccessfulTransfers: number;
    totalTransferValue: string;
    pendingAccessRequests?: number;
    currency: string;
  };
  recentAccessRequests?: Array<{
    id: string;
    email: string;
    fullName: string;
    phoneNumber: string | null;
    installationId: string | null;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    createdAt: string;
  }>;
  recentTransactions: Array<{
    id: string;
    referenceNumber: string;
    senderName: string;
    recipientName: string;
    recipientAccountNumber: string | null;
    amount: string;
    totalDebit: string;
    currency: string;
    transactionType: string;
    adjustmentActorRole?: 'ADMIN' | 'CUSTOMER' | 'SYSTEM' | null;
    adjustmentType?: 'CREDIT' | 'DEBIT' | null;
    status: string;
    createdAt: string;
    sourceAccount: { accountNumber: string };
    senderUser?: { fullName?: string; phoneNumber?: string } | null;
  }>;
  recentActivations: Array<{
    id: string;
    status: string;
    expiresAt: string;
    activatedAt: string | null;
    revokedAt: string | null;
    createdAt: string;
    user: { id: string; fullName: string; phoneNumber: string } | null;
  }>;
  recentMessages: Array<{
    id: string;
    sender: string;
    messageBody: string;
    messageType: string;
    isRead: boolean;
    createdAt: string;
    referenceNumber: string | null;
    user: { id: string; fullName: string; phoneNumber: string };
  }>;
}

export interface AdminCustomerItem {
  id: string;
  fullName: string;
  phoneNumber: string;
  email?: string | null;
  activationStatus: string;
  createdAt: string;
  updatedAt: string;
  _count: {
    accounts: number;
    sentTransactions: number;
  };
}

export interface AdminCustomerDetail {
  id: string;
  fullName: string;
  phoneNumber: string;
  email?: string | null;
  activationStatus: string;
  failedPinAttempts: number;
  lockedUntil: string | null;
  createdAt: string;
  accounts: Array<{
    id: string;
    accountNumber: string;
    accountType: string;
    balance: string;
    currency: string;
    isActive: boolean;
    createdAt: string;
  }>;
  activations: Array<{
    id: string;
    status: string;
    expiresAt: string;
    activatedAt: string | null;
    revokedAt: string | null;
    revokedReason: string | null;
    installationId: string | null;
    createdAt: string;
  }>;
  transactions: Array<{
    id: string;
    referenceNumber: string;
    direction: 'DEBIT' | 'CREDIT';
    sourceAccountNumber: string;
    senderName: string;
    recipientName: string;
    recipientAccountNumber: string | null;
    amount: string;
    totalDebit: string;
    currency: string;
    transactionType: string;
    adjustmentActorRole?: 'ADMIN' | 'CUSTOMER' | 'SYSTEM' | null;
    status: string;
    reason: string | null;
    createdAt: string;
  }>;
  messages: Array<{
    id: string;
    sender: string;
    messageBody: string;
    messageType: string;
    isRead: boolean;
    createdAt: string;
  }>;
}

export interface AdminActivationItem {
  id: string;
  status: string;
  expiresAt: string;
  usedAt: string | null;
  activatedAt: string | null;
  revokedAt: string | null;
  revokedReason: string | null;
  installationId: string | null;
  createdByAdminId: string | null;
  createdAt: string;
  userId: string | null;
  user: {
    id: string;
    fullName: string;
    phoneNumber: string;
    email?: string | null;
    activationStatus: string;
  } | null;
}

export interface AdminAccessRequestItem {
  id: string;
  email: string;
  fullName: string;
  phoneNumber: string | null;
  installationId: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  userId: string | null;
  activationId: string | null;
  reviewedByAdminId: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  user: {
    id: string;
    fullName: string;
    phoneNumber: string;
    email?: string | null;
    activationStatus: string;
  } | null;
}

export interface AdminAccessRequestsResult {
  items: AdminAccessRequestItem[];
  pagination: PaginationMeta;
  summary: {
    pending: number;
    approved: number;
    rejected: number;
  };
}

export interface AdminApprovedAccessRequest {
  requestId: string;
  email: string;
  fullName: string;
  phoneNumber: string;
  accountNumber: string;
  activation: AdminGeneratedActivation;
}

export interface AdminGeneratedActivation {
  id: string;
  status: string;
  expiresAt: string;
  userId: string | null;
  createdAt: string;
  activationCode: string;
}

export interface AdminAccountItem {
  id: string;
  accountNumber: string;
  accountType: string;
  balance: string;
  currency: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    fullName: string;
    phoneNumber: string;
    activationStatus: string;
  };
}

export interface AdminAccountDetail extends AdminAccountItem {
  ledgerEntries: Array<{
    id: string;
    entryType: 'DEBIT' | 'CREDIT';
    amount: string;
    currency: string;
    createdAt: string;
    transaction: {
      id: string;
      referenceNumber: string;
      transactionType: string;
      reason: string | null;
      status: string;
    };
  }>;
  adjustments: Array<{
    id: string;
    adjustmentType: 'DEBIT' | 'CREDIT';
    actorRole: 'ADMIN' | 'CUSTOMER' | 'SYSTEM';
    actorUserId?: string | null;
    actorIdentifier?: string | null;
    amount: string;
    previousBalance: string;
    resultingBalance: string;
    reason: string;
    idempotencyKey: string;
    createdAt: string;
    adminUser: {
      id: string;
      fullName: string;
      email: string | null;
    } | null;
    actorUser?: {
      id: string;
      fullName: string;
      email: string | null;
      phoneNumber: string;
    } | null;
  }>;
}

export interface AdminTransactionItem {
  id: string;
  referenceNumber: string;
  receiptReference: string | null;
  transactionType: string;
  destinationType?: 'REGISTERED' | 'EXTERNAL_DEMO';
  adjustmentType?: 'CREDIT' | 'DEBIT' | null;
  adjustmentActorRole?: 'ADMIN' | 'CUSTOMER' | 'SYSTEM' | null;
  adjustmentActorIdentifier?: string | null;
  status: string;
  amount: string;
  serviceCharge: string;
  vat: string;
  totalDebit: string;
  currency: string;
  reason: string | null;
  description?: string | null;
  senderName?: string | null;
  recipientName: string;
  recipientAccountNumber: string | null;
  createdAt: string;
  completedAt: string | null;
  sourceAccount: { id: string; accountNumber: string };
  senderUser: { id: string; phoneNumber: string } | null;
}

export interface AdminTransactionDetail {
  id: string;
  referenceNumber: string;
  transactionType: string;
  destinationType?: 'REGISTERED' | 'EXTERNAL_DEMO';
  status: string;
  amount: string;
  serviceCharge: string;
  vat: string;
  totalDebit: string;
  currency: string;
  reason: string | null;
  description: string | null;
  senderName?: string | null;
  recipientName: string;
  recipientAccountNumber: string | null;
  createdAt: string;
  completedAt: string | null;
  sourceAccount: { id: string; accountNumber: string; accountType: string };
  recipientAccount: { id: string; accountNumber: string; accountType: string } | null;
  senderUser: { id: string; phoneNumber: string } | null;
  recipientUser: { id: string; fullName: string; phoneNumber: string } | null;
  adjustment?: {
    adjustmentType: 'CREDIT' | 'DEBIT';
    actorRole: 'ADMIN' | 'CUSTOMER' | 'SYSTEM';
    actorIdentifier: string | null;
    previousBalance: string;
    resultingBalance: string;
  } | null;
  receipt: {
    id: string;
    receiptReference: string;
    receiptData: Record<string, unknown>;
    createdAt: string;
  } | null;
  ledgerEntries: Array<{
    id: string;
    entryType: 'DEBIT' | 'CREDIT';
    amount: string;
    currency: string;
    createdAt: string;
    account: { id: string; accountNumber: string };
  }>;
}

export interface AdminMessageItem {
  id: string;
  sender: string;
  messageBody: string;
  messageType: string;
  isRead: boolean;
  createdAt: string;
  referenceNumber: string | null;
  user: { id: string; fullName: string; phoneNumber: string };
}

export interface AdminAuditLogItem {
  id: string;
  adminUserId: string | null;
  adminIdentifier: string;
  actionType: string;
  targetType: string;
  targetId: string | null;
  outcome: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

