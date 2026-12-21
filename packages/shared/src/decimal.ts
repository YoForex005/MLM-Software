import { Decimal } from 'decimal.js';

/**
 * Exact arbitrary-precision decimal and 18-decimal BEP20 wei math.
 * Member credits strictly truncate using ROUND_DOWN — zero binary IEEE-754 drift.
 */
Decimal.set({ precision: 40, rounding: Decimal.ROUND_DOWN });

export const VantoraDecimal = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_DOWN,
});

export type DecimalInput = string | number | bigint | Decimal;

export const EXACT_6DP_REGEX = /^\d+(\.\d{1,6})?$/;
export const EXACT_18DP_REGEX = /^\d+(\.\d{1,18})?$/;
export const SIGNED_DECIMAL_REGEX = /^-?\d+(\.\d+)?$/;

const BPS_DIVISOR = new VantoraDecimal('10000');
const WEI_PER_MICRO_6 = 10n ** 12n; // 10^18 / 10^6
const MICROS_PER_UNIT_6 = 1_000_000n;
const ZERO_6DP = '0.000000';
const ZERO_18DP = '0.000000000000000000';

function parseFiniteDecimal(value: DecimalInput): Decimal {
  if (typeof value === 'bigint') {
    return new VantoraDecimal(value.toString());
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new RangeError(`Non-finite numeric value: ${String(value)}`);
    }
    return new VantoraDecimal(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0 || !SIGNED_DECIMAL_REGEX.test(trimmed)) {
      throw new RangeError(`Invalid decimal string: "${value}"`);
    }
    return new VantoraDecimal(trimmed);
  }
  if (!value.isFinite()) {
    throw new RangeError('Non-finite Decimal instance');
  }
  return new VantoraDecimal(value);
}

function addThousandsSeparators(integerDigits: string): string {
  return integerDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Truncates any finite decimal strictly toward zero (ROUND_DOWN) to exactly 6 decimal places.
 * Normalizes "-0.000000" to "0.000000".
 */
export function toFixed6Down(value: DecimalInput): string {
  const truncated = parseFiniteDecimal(value).toDecimalPlaces(6, VantoraDecimal.ROUND_DOWN);
  const formatted = truncated.toFixed(6, VantoraDecimal.ROUND_DOWN);
  return formatted === '-0.000000' ? ZERO_6DP : formatted;
}

/**
 * Converts an unsigned exact decimal string (<= 6 fractional digits) to 18-decimal raw wei BigInt.
 * Pure string/BigInt arithmetic — zero floating-point conversion.
 */
export function toRawWei18(amount6dp: string): bigint {
  const trimmed = amount6dp.trim();
  if (!EXACT_6DP_REGEX.test(trimmed)) {
    throw new RangeError(`Invalid unsigned 6dp amount for raw wei conversion: "${amount6dp}"`);
  }
  const [integerPart = '0', fractionPart = ''] = trimmed.split('.');
  const paddedFraction = fractionPart.padEnd(6, '0');
  const microUnits = BigInt(`${integerPart}${paddedFraction}`);
  return microUnits * WEI_PER_MICRO_6;
}

/**
 * Converts an unsigned 18-decimal raw wei BigInt into a ROUND_DOWN 6dp ledger credit
 * and the exact remaining sub-micro-unit dust in raw wei (0 <= dustWei < 10^12).
 */
export function fromRawWei18Down(rawWei: bigint): { credited6dp: string; dustWei: bigint } {
  if (rawWei < 0n) {
    throw new RangeError(`Raw wei amount must be non-negative: ${rawWei.toString()}`);
  }
  const microUnits = rawWei / WEI_PER_MICRO_6;
  const dustWei = rawWei % WEI_PER_MICRO_6;
  const whole = microUnits / MICROS_PER_UNIT_6;
  const fraction = (microUnits % MICROS_PER_UNIT_6).toString().padStart(6, '0');
  return {
    credited6dp: `${whole.toString()}.${fraction}`,
    dustWei,
  };
}

/**
 * Formats a 6dp monetary amount for KPI summary cards at 2 decimal places (ROUND_DOWN),
 * e.g. "12480.000000" -> "$12,480.00". Never rounds credit upward.
 */
export function formatCurrencySummary(amount6dp: DecimalInput, symbol = '$'): string {
  const dec = parseFiniteDecimal(amount6dp).toDecimalPlaces(2, VantoraDecimal.ROUND_DOWN);
  const fixed = dec.toFixed(2, VantoraDecimal.ROUND_DOWN);
  const isNegative = fixed.startsWith('-') && fixed !== '-0.00';
  const absFixed = fixed.startsWith('-') ? fixed.slice(1) : fixed;
  const [integerPart = '0', fractionPart = '00'] = absFixed.split('.');
  const formattedAbs = `${symbol}${addThousandsSeparators(integerPart)}.${fractionPart}`;
  return isNegative ? `-${formattedAbs}` : formattedAbs;
}

/**
 * Formats a 6dp monetary amount at exact 6 decimal places (ROUND_DOWN)
 * for hover tooltips and ledger statements.
 */
export function formatExactDecimal(
  amount6dp: DecimalInput,
  options?: { readonly group?: boolean },
): string {
  const fixed = toFixed6Down(amount6dp);
  const group = options?.group ?? true;
  if (!group) {
    return fixed;
  }
  const isNegative = fixed.startsWith('-');
  const absFixed = isNegative ? fixed.slice(1) : fixed;
  const [integerPart = '0', fractionPart = '000000'] = absFixed.split('.');
  const grouped = `${addThousandsSeparators(integerPart)}.${fractionPart}`;
  return isNegative ? `-${grouped}` : grouped;
}

/**
 * Calculates yield payout with exact 18dp accrual remainder accumulation and ROUND_DOWN 6dp credit.
 * Mirrors SQL/worker rule: exact = principal * (rateBps / 10000) + remainder.
 * If remainingCap6dp is provided and exact exceeds the cap, credit is clamped and remainder resets to 0.
 * Conservation invariant: credit6dp + newRemainder18dp === exact18dp (when uncapped).
 */
export function calculateYieldDown(
  principal6dp: string,
  rateBps: string | number,
  remainder18dp: string = '0',
  remainingCap6dp?: string,
): { credit6dp: string; newRemainder18dp: string; exact18dp: string } {
  const principalStr = principal6dp.trim();
  if (!EXACT_6DP_REGEX.test(principalStr)) {
    throw new RangeError(`Invalid unsigned 6dp principal: "${principal6dp}"`);
  }

  const rateDec = parseFiniteDecimal(rateBps);
  if (rateDec.isNegative()) {
    throw new RangeError(`Yield rateBps must be non-negative: ${String(rateBps)}`);
  }

  const remainderStr = remainder18dp.trim();
  if (!EXACT_18DP_REGEX.test(remainderStr)) {
    throw new RangeError(`Invalid unsigned 18dp remainder: "${remainder18dp}"`);
  }

  const principal = new VantoraDecimal(principalStr);
  const remainder = new VantoraDecimal(remainderStr);

  // Multiply before dividing by 10000 (exact base-10 arithmetic)
  const exactTotal = principal.mul(rateDec).div(BPS_DIVISOR).plus(remainder);
  const exact18dp = exactTotal.toFixed(18, VantoraDecimal.ROUND_DOWN);
  const exactTruncated18 = new VantoraDecimal(exact18dp);

  if (remainingCap6dp !== undefined) {
    const capStr = remainingCap6dp.trim();
    if (!EXACT_6DP_REGEX.test(capStr)) {
      throw new RangeError(`Invalid unsigned 6dp remainingCap: "${remainingCap6dp}"`);
    }
    const capDec = new VantoraDecimal(capStr);
    if (exactTruncated18.greaterThanOrEqualTo(capDec)) {
      const cappedCredit = capDec.toFixed(6, VantoraDecimal.ROUND_DOWN);
      return {
        credit6dp: cappedCredit === '-0.000000' ? ZERO_6DP : cappedCredit,
        newRemainder18dp: ZERO_18DP,
        exact18dp,
      };
    }
  }

  const creditDec = exactTruncated18.toDecimalPlaces(6, VantoraDecimal.ROUND_DOWN);
  const newRemainderDec = exactTruncated18.minus(creditDec);

  return {
    credit6dp: creditDec.toFixed(6, VantoraDecimal.ROUND_DOWN),
    newRemainder18dp: newRemainderDec.toFixed(18, VantoraDecimal.ROUND_DOWN),
    exact18dp,
  };
}

/**
 * Exact decimal modulo check (avoids IEEE-754 bugs like 10.03 % 0.01 !== 0).
 */
export function isMultipleOf(amount6dp: string, step: number | string): boolean {
  const amount = parseFiniteDecimal(amount6dp);
  const stepDec = parseFiniteDecimal(step);
  if (stepDec.lessThanOrEqualTo(0)) {
    throw new RangeError(`Step must be strictly positive: ${String(step)}`);
  }
  return amount.mod(stepDec).isZero();
}

/**
 * Compares two finite decimal values (-1 if a < b, 0 if equal, 1 if a > b).
 */
export function compareDecimals(a: DecimalInput, b: DecimalInput): -1 | 0 | 1 {
  const result = parseFiniteDecimal(a).comparedTo(parseFiniteDecimal(b));
  if (result < 0) return -1;
  if (result > 0) return 1;
  return 0;
}

/**
 * Exact addition returning a ROUND_DOWN 6dp decimal string.
 */
export function addDecimals6(a: DecimalInput, b: DecimalInput): string {
  return toFixed6Down(parseFiniteDecimal(a).plus(parseFiniteDecimal(b)));
}

/**
 * Exact subtraction returning a ROUND_DOWN 6dp decimal string.
 */
export function subDecimals6(a: DecimalInput, b: DecimalInput): string {
  return toFixed6Down(parseFiniteDecimal(a).minus(parseFiniteDecimal(b)));
}
