export const MISSING_HISTORICAL_SENDER_LABEL =
  'Historical sender not recorded';

export function sanitizePresentationText(
  value: string | null | undefined,
): string | null {
  if (typeof value !== 'string') {
    return value ?? null;
  }
  return value
    .replace(/^\[External Demo\]\s*/i, '')
    .replace(/\bDemo Settings Calibration\b/g, 'Settings Balance Update')
    .replace(/\bCustomer Demo Set Balance\b/g, 'Customer Settings Set Balance')
    .replace(/\bCustomer Demo\b/g, 'Customer Settings')
    .replace(
      /\bDemo account balance updated in Settings\b/g,
      'Account balance updated in Settings',
    )
    .replace(/\bExternal Demo Clearing Settlement\b/gi, 'Settlement Ledger')
    .replace(/\bCBE DEMO\b/g, 'CBE')
    .trim();
}

/**
 * Returns the immutable historical sender snapshot if recorded, or an explicit
 * non-fabricated placeholder instead of falling back to a mutable profile name.
 */
export function resolveHistoricalSenderName(
  senderName: string | null | undefined,
): string {
  if (typeof senderName === 'string' && senderName.trim().length > 0) {
    return sanitizePresentationText(senderName.trim()) ?? MISSING_HISTORICAL_SENDER_LABEL;
  }
  return MISSING_HISTORICAL_SENDER_LABEL;
}

/**
 * Ensures returned receipt payloads never leave `fromOwnerName` blank on
 * legacy records without inventing or querying a mutable current user profile.
 */
export function normalizeReceiptHistoricalSender<T>(
  receiptData: T,
  senderName: string | null | undefined,
): T {
  if (
    !receiptData ||
    typeof receiptData !== 'object' ||
    Array.isArray(receiptData)
  ) {
    return receiptData;
  }

  const record = { ...(receiptData as Record<string, unknown>) };
  delete record.simulatorLabel;
  delete record.toDestinationLabel;

  const snapshotSender =
    typeof senderName === 'string' && senderName.trim().length > 0
      ? senderName.trim()
      : null;
  const existingOwner =
    typeof record.fromOwnerName === 'string' &&
    record.fromOwnerName.trim().length > 0
      ? record.fromOwnerName.trim()
      : null;

  return {
    ...record,
    fromOwnerName:
      resolveHistoricalSenderName(snapshotSender ?? existingOwner),
  } as T;
}

