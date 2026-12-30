export const ETHIOPIAN_MOBILE_REGEX = /^0[79]\d{8}$/;

/**
 * Normalizes Ethiopian mobile phone input (+251..., 251..., 9.../7..., spaced/dashed)
 * into canonical 10-digit 09XXXXXXXX / 07XXXXXXXX format.
 */
export function normalizeEthiopianPhone(raw: string): string {
  const compact = raw.replace(/[\s()-]+/g, '').trim();
  if (/^\+251[79]\d{8}$/.test(compact)) {
    return `0${compact.slice(4)}`;
  }
  if (/^251[79]\d{8}$/.test(compact)) {
    return `0${compact.slice(3)}`;
  }
  if (/^[79]\d{8}$/.test(compact)) {
    return `0${compact}`;
  }
  return compact;
}

export function transformEthiopianPhone({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  return normalizeEthiopianPhone(trimmed);
}

