import { AccountType } from '@prisma/client';
import { UssdMenuOption } from './ussd.types';

export const SUPPORTED_USSD_CODE = '*889#';

export const INITIAL_MENU_OPTIONS: readonly UssdMenuOption[] = [
  { key: '1', label: 'Login' },
  { key: '2', label: 'Exit' },
] as const;

export const MAIN_MENU_OPTIONS: readonly UssdMenuOption[] = [
  { key: '1', label: 'My Account' },
  { key: '2', label: 'Transfer to CBE Account' },
  { key: '3', label: 'Beneficiary' },
  { key: '4', label: 'Own Account Transfer' },
  { key: '5', label: 'CBE Fast Loan' },
  { key: '6', label: 'ATM Cash Out' },
  { key: '7', label: 'Airtime' },
  { key: '8', label: 'Other Transfers' },
  { key: '9', label: 'CBEBirr' },
  { key: '10', label: 'Next' },
] as const;

export const MY_ACCOUNT_OPTIONS: readonly UssdMenuOption[] = [
  { key: '1', label: 'Balance Inquiry' },
  { key: '2', label: 'Mini Statement' },
  { key: '3', label: 'Account Details' },
  { key: '4', label: 'Back' },
] as const;

export const BENEFICIARY_MENU_OPTIONS: readonly UssdMenuOption[] = [
  { key: '1', label: 'View Beneficiaries' },
  { key: '2', label: 'Back' },
] as const;

export const OTHER_SERVICES_OPTIONS: readonly UssdMenuOption[] = [
  { key: '1', label: 'CBE Birr' },
  { key: '2', label: 'Help' },
  { key: '3', label: 'Back' },
] as const;

export function formatAccountTypeLabel(accountType: AccountType): string {
  return accountType === AccountType.CURRENT
    ? 'Current Account'
    : 'Saving Account';
}

export function formatAccountOptionLabel(
  accountNumber: string,
  accountType: AccountType,
): string {
  const last4 = accountNumber.slice(-4);
  return `${formatAccountTypeLabel(accountType)}-${last4}`;
}

/**
 * Formats a Prisma Decimal string (e.g., "25000.00") into "ETB 25,000.00"
 * without floating-point arithmetic.
 */
export function formatEtbAmount(decimalString: string, currency = 'ETB'): string {
  const [rawInt = '0', rawFrac = '00'] = decimalString.split('.');
  const groupedInt = rawInt.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const paddedFrac = rawFrac.padEnd(2, '0').slice(0, 2);
  return `${currency} ${groupedInt}.${paddedFrac}`;
}

export function formatPromptAmount(decimalString: string): string {
  const [rawInt = '0', rawFrac = '00'] = decimalString.split('.');
  const padded = rawFrac.padEnd(2, '0').slice(0, 2);
  return padded === '00' ? rawInt : `${rawInt}.${padded}`;
}

export function formatFeeShort(decimalString: string): string {
  const [rawInt = '0', rawFrac = '00'] = decimalString.split('.');
  const padded = rawFrac.padEnd(2, '0').slice(0, 2);
  return padded === '00' ? `${rawInt}.0` : `${rawInt}.${padded}`;
}

