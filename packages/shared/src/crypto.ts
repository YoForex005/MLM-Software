import { v7 as uuidv7, validate as uuidValidate, version as uuidVersion } from 'uuid';

import { BURN_AND_FORBIDDEN_EVM_ADDRESSES } from './constants.js';

export const EVM_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;

/**
 * Matches spreadsheet formula injection triggers (OWASP CWE-1236):
 * - Leading =, +, -, @, \t, \r, \n
 * - Leading ASCII/Unicode whitespace or BOM followed by any trigger
 * - Full-width Unicode formula triggers: ＝ (U+FF1D), ＋ (U+FF0B), － (U+FF0D), ＠ (U+FF20)
 */
const SPREADSHEET_FORMULA_TRIGGER_REGEX =
  /^[\s\u00A0\uFEFF]*[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20]|^[\t\r\n]/;

/**
 * Returns true when `addr` is syntactically a 20-byte EVM address (`0x` + 40 hex chars).
 */
export function isValidEvmAddress(addr: string): boolean {
  return typeof addr === 'string' && EVM_ADDRESS_REGEX.test(addr);
}

/**
 * Validates and normalizes an EVM address strictly to canonical lowercase `0x...`.
 * Rejects whitespace, missing prefix, wrong length, and non-hex characters.
 */
export function normalizeEvmAddress(addr: string): string {
  if (!isValidEvmAddress(addr)) {
    throw new RangeError(`Invalid EVM address: "${String(addr)}"`);
  }
  return addr.toLowerCase();
}

/**
 * Returns true (fail-closed) when `addr` is malformed, a burn/precompile/token contract address,
 * or matches any known platform deposit/receiver address.
 */
export function isForbiddenPayoutAddress(
  addr: string,
  platformDepositAddresses?: ReadonlySet<string>,
): boolean {
  let normalized: string;
  try {
    normalized = normalizeEvmAddress(addr);
  } catch {
    return true;
  }

  if (BURN_AND_FORBIDDEN_EVM_ADDRESSES.has(normalized)) {
    return true;
  }

  if (platformDepositAddresses !== undefined && platformDepositAddresses.size > 0) {
    if (platformDepositAddresses.has(normalized)) {
      return true;
    }
    for (const candidate of platformDepositAddresses) {
      if (candidate.toLowerCase() === normalized) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Neutralizes spreadsheet formula injection (OWASP CWE-1236) by prefixing triggering
 * strings with a single quote (`'`). Safe to use for both XLSX and CSV cell writers.
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }

  let text: string;
  if (typeof value === 'string') {
    text = value;
  } else if (value instanceof Date) {
    text = value.toISOString();
  } else if (
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    typeof value === 'boolean'
  ) {
    text = String(value);
  } else {
    try {
      text = JSON.stringify(value) ?? '';
    } catch {
      text = String(value);
    }
  }

  if (SPREADSHEET_FORMULA_TRIGGER_REGEX.test(text)) {
    return `'${text}`;
  }
  return text;
}

/**
 * Masks a person's full name for rate-limited P2P receiver lookup,
 * e.g. "Rahul Sharma" -> "R*** S***".
 * Uses Unicode code-point iteration so surrogate pairs are never split.
 */
export function maskPersonName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter((part) => part.length > 0);
  if (parts.length === 0) {
    return '';
  }
  return parts
    .map((part) => {
      const firstChar = Array.from(part)[0] ?? '';
      return `${firstChar}***`;
    })
    .join(' ');
}

/**
 * Generates a time-ordered UUIDv7 string for all primary keys and idempotent job IDs.
 */
export function newUuidV7(): string {
  return uuidv7();
}

/**
 * Validates that a string is a strictly well-formed UUIDv7 identifier.
 */
export function isUuidV7(value: string): boolean {
  return typeof value === 'string' && uuidValidate(value) && uuidVersion(value) === 7;
}
