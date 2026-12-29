import type { UssdMenuOption } from './ussdEngine.types';

/**
 * Exact CBE *889# Main Menu labels and numbering observed in the reference recording.
 * Preserved verbatim for the initial implementation specification.
 */
export const CBE_MAIN_MENU_OPTIONS: readonly UssdMenuOption[] = [
  { key: '1', label: 'My Account', nextStateId: 'MY_ACCOUNT' },
  { key: '2', label: 'Transfer to CBE Account', nextStateId: 'TRANSFER_CBE_SOURCE' },
  { key: '3', label: 'Beneficiary', nextStateId: 'BENEFICIARY_MENU' },
  { key: '4', label: 'Own Account Transfer', nextStateId: 'OWN_TRANSFER_SOURCE' },
  { key: '5', label: 'CBE Fast Loan', nextStateId: 'FAST_LOAN' },
  { key: '6', label: 'ATM Cash Out', nextStateId: 'ATM_CASH_OUT' },
  { key: '7', label: 'Airtime', nextStateId: 'AIRTIME_MENU' },
  { key: '8', label: 'Other Transfers', nextStateId: 'OTHER_TRANSFERS' },
  { key: '9', label: 'CBEBirr', nextStateId: 'CBE_BIRR' },
  { key: '10', label: 'Next', nextStateId: 'MAIN_MENU_PAGE_2' },
] as const;

export const SUPPORTED_DEMO_USSD_CODE = '*889#';
export const DEFAULT_SESSION_TTL_MS = 120_000;

