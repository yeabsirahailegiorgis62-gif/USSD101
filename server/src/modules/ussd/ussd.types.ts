export type UssdScreenType = 'MENU' | 'INPUT' | 'MESSAGE' | 'END';

export type UssdScreenInputType = 'NUMERIC' | 'DECIMAL' | 'TEXT' | 'PIN' | 'NONE';

export interface UssdMenuOption {
  key: string;
  label: string;
}

export interface UssdScreenPayload {
  type: UssdScreenType;
  title: string;
  message: string;
  options?: UssdMenuOption[];
  inputType: UssdScreenInputType;
  maxLength?: number;
  errorMessage?: string;
}

export type UssdStateId =
  | 'INITIAL_MENU'
  | 'PIN_INPUT'
  | 'MAIN_MENU'
  | 'MY_ACCOUNT'
  | 'ACCOUNT_SELECTION'
  | 'BALANCE_RESULT'
  | 'MINI_STATEMENT'
  | 'ACCOUNT_DETAILS'
  | 'BENEFICIARY_MENU'
  | 'BENEFICIARY_LIST'
  | 'BENEFICIARY_DETAILS'
  | 'OTHER_SERVICES'
  | 'OTHER_SERVICE_INFO'
  | 'SERVICE_PLACEHOLDER'
  | 'TRANSFER_SOURCE_ACCOUNT'
  | 'TRANSFER_RECIPIENT_INPUT'
  | 'TRANSFER_RECIPIENT_NAME_INPUT'
  | 'TRANSFER_AMOUNT_INPUT'
  | 'TRANSFER_REASON_INPUT'
  | 'TRANSFER_PIN_INPUT'
  | 'TRANSFER_SUCCESS'
  | 'TRANSFER_FAILED'
  | 'TRANSFER_CANCELLED';

export type AccountFlowType =
  | 'BALANCE_INQUIRY'
  | 'MINI_STATEMENT'
  | 'ACCOUNT_DETAILS';

export interface TransferReceiptDraft {
  referenceNumber: string;
  receiptReference: string;
  isExternal?: boolean;
  dateText: string;
  sourceOwnerName: string;
  sourceAccountLabel: string;
  recipientName: string;
  recipientAccountNumber: string;
  amountFormatted: string;
  amountDecimal: string;
  serviceChargeDecimal: string;
  vatDecimal: string;
  serviceChargeFormatted: string;
  vatFormatted: string;
  totalDebitFormatted: string;
  reason: string;
}

export interface UssdDraftData {
  accountFlow?: AccountFlowType;
  selectedAccountId?: string;
  selectedBeneficiaryId?: string;
  placeholderTitle?: string;
  otherServiceTopic?: 'CBE_BIRR' | 'HELP';
  transferSourceAccountId?: string;
  transferSourceAccountLabel?: string;
  transferSourceOwnerName?: string;
  transferRecipientAccountNumber?: string;
  transferRecipientAccountLabel?: string;
  transferRecipientHasAccountType?: boolean;
  transferDestinationType?: 'REGISTERED' | 'EXTERNAL_DEMO';
  transferRecipientName?: string;
  transferAmount?: string;
  transferReason?: string;
  pendingTransferId?: string;
  pendingIdempotencyKey?: string;
  lastTransferReceipt?: TransferReceiptDraft;
  lastTransferError?: string;
}

export interface UssdResponsePayload {
  sessionId: string;
  status: string;
  screen: UssdScreenPayload;
  expiresAt: string;
}
