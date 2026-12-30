export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
}

export interface ApiErrorPayload {
  success: false;
  statusCode: number;
  message: string;
  timestamp: string;
}

export type ActivationStatus =
  | 'UNACTIVATED'
  | 'PENDING'
  | 'GENERATED'
  | 'AVAILABLE'
  | 'USED'
  | 'ACTIVATED'
  | 'EXPIRED'
  | 'REVOKED'
  | 'SUSPENDED';

export interface InstallationStatusResult {
  isActivated: boolean;
  activationStatus: ActivationStatus;
  hasPin: boolean;
  phoneNumber: string | null;
}

export interface VerifyActivationResult {
  valid: boolean;
  activationId: string;
  status: ActivationStatus;
  expiresAt: string;
}

export interface ActivateResult {
  id: string;
  status: ActivationStatus;
  usedAt: string;
  activatedAt: string;
  expiresAt: string;
  installationId: string | null;
  userId: string;
  activationCredential: string;
  accessToken?: string;
  sessionExpiresAt?: string;
  pinSetupToken?: string;
  hasPin?: boolean;
  phoneNumber?: string;
  fullName?: string;
  user?: UserProfile;
}

export interface CredentialSyncResult {
  active: boolean;
  status: ActivationStatus | 'INVALID';
  activationId?: string;
  reason?: string;
  user?: UserProfile;
}

export interface AccountSummary {
  id: string;
  accountNumber: string;
  accountType: 'SAVING' | 'CURRENT';
  balance: string;
  currency: string;
  isActive: boolean;
}

export interface UserProfile {
  id: string;
  fullName: string;
  phoneNumber: string;
  role: 'DEMO_USER' | 'ACTIVATION_ADMIN';
  activationStatus: ActivationStatus;
  accounts?: AccountSummary[];
}

export interface PinVerifyResult {
  accessToken: string;
  expiresAt: string;
  user: UserProfile;
}

export type BackendUssdScreenType = 'MENU' | 'INPUT' | 'MESSAGE' | 'END';
export type BackendUssdInputType = 'NUMERIC' | 'DECIMAL' | 'TEXT' | 'PIN' | 'NONE';

export interface BackendUssdMenuOption {
  key: string;
  label: string;
}

export interface BackendUssdScreen {
  type: BackendUssdScreenType;
  title: string;
  message: string;
  options?: BackendUssdMenuOption[];
  inputType: BackendUssdInputType;
  maxLength?: number;
  errorMessage?: string;
}

export interface BackendUssdResponse {
  sessionId: string;
  status: string;
  screen: BackendUssdScreen;
  expiresAt: string;
}

export interface BackendUssdCancelResult {
  sessionId: string;
  status: string;
  message: string;
}

export interface SimulatedMessage {
  id: string;
  sender: string;
  messageBody: string;
  messageType: string;
  isRead: boolean;
  transactionId: string | null;
  referenceNumber: string | null;
  createdAt: string;
}

export interface TransactionReceiptData {
  simulatorLabel?: string;
  destinationType?: 'REGISTERED' | 'EXTERNAL_DEMO';
  isExternalRecipient?: boolean;
  toDestinationLabel?: string;
  referenceNumber: string;
  receiptReference: string;
  date: string;
  fromOwnerName?: string;
  fromAccountLabel: string;
  fromAccountNumber: string;
  toRecipientName: string;
  toAccountNumber: string;
  amount: string;
  serviceCharge: string;
  vat: string;
  disasterRecovery?: string;
  totalDebit: string;
  currency: string;
  reason: string;
  status: string;
}

export interface TransactionReceipt {
  transactionId: string;
  referenceNumber: string;
  receiptReference: string;
  receiptData: TransactionReceiptData;
  createdAt: string;
}

export interface CustomerDemoAdjustmentResult {
  referenceNumber: string;
  accountId: string;
  accountNumber: string;
  adjustmentType: 'CREDIT' | 'DEBIT';
  amount: string;
  previousBalance?: string;
  resultingBalance: string;
  currency: string;
  reason: string;
  idempotentReplay: boolean;
}

