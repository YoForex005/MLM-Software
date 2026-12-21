export type DecimalString = string;

export interface MemberMeResponse {
  id: string;
  memberCode: string;
  fullName: string;
  email: string;
  mobileNo: string;
  status: string;
  rank: string;
  joinedAt: string;
  activationDate: string | null;
  sponsorCode: string | null;
  sponsorName: string | null;
  payoutAddress: string | null;
  payoutAddressCooldownUntil: string | null;
  hasTransactionPassword: boolean;
  transactionPasswordLockedUntil: string | null;
  transactionPasswordFailedAttempts: number;
  totpEnabled: boolean;
  fundWalletBalance: DecimalString;
  workingWalletBalance: DecimalString;
  escrowBalance: DecimalString;
  impersonation: {
    active: boolean;
    sessionId: string;
    adminEmail?: string;
    reason?: string;
    expiresAt: string;
  } | null;
  activePopup: {
    id: string;
    title: string;
    imageUrl: string;
    updatedAt: string;
  } | null;
}

export function getInitials(name: string | undefined | null, fallback = 'VM'): string {
  if (!name || name.trim().length === 0) return fallback;
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]!.charAt(0)}${parts[parts.length - 1]!.charAt(0)}`.toUpperCase();
}

/**
 * Pure string-to-minor-unit (6 dp) BigInt parser so financial validations
 * and previews never touch IEEE-754 floating-point math.
 */
export function parseDecimalToMicros(raw: string): bigint | null {
  const cleaned = raw.trim().replaceAll(',', '').replaceAll('$', '');
  if (!/^-?\d+(?:\.\d{1,6})?$/.test(cleaned)) {
    return null;
  }
  const negative = cleaned.startsWith('-');
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const [wholePart = '0', fracPart = ''] = unsigned.split('.');
  const paddedFrac = fracPart.padEnd(6, '0');
  const micros = BigInt(wholePart) * 1_000_000n + BigInt(paddedFrac);
  return negative ? -micros : micros;
}

export function formatMicrosToExact6(micros: bigint): string {
  const negative = micros < 0n;
  const abs = negative ? -micros : micros;
  const whole = abs / 1_000_000n;
  const frac = (abs % 1_000_000n).toString().padStart(6, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${frac}`;
}

export function formatMicrosToUsd2(micros: bigint): string {
  const negative = micros < 0n;
  const abs = negative ? -micros : micros;
  const whole = abs / 1_000_000n;
  const cents = ((abs % 1_000_000n) / 10_000n).toString().padStart(2, '0');
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '−' : ''}$${grouped}.${cents}`;
}

export function computePercentOfMicros(base: bigint, pctBps: bigint): bigint {
  return (base * pctBps) / 10_000n;
}

export function isMultipleOfStep(raw: string, stepDollars: bigint): boolean {
  const micros = parseDecimalToMicros(raw);
  if (micros === null || micros <= 0n) return false;
  return micros % (stepDollars * 1_000_000n) === 0n;
}

export function isValidBep20Address(raw: string): boolean {
  return /^0x[a-fA-F0-9]{40}$/.test(raw.trim());
}

export function isValidTxHash(raw: string): boolean {
  return /^0x[a-fA-F0-9]{64}$/.test(raw.trim());
}

export function triggerExportDownload(
  basePath: string,
  params: Record<string, string | number | undefined>,
  format: 'csv' | 'xlsx' | 'pdf',
): void {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && String(v).trim().length > 0) {
      query.set(k, String(v).trim());
    }
  }
  query.set('export', format);
  if (typeof window !== 'undefined') {
    window.open(`${basePath}?${query.toString()}`, '_blank', 'noopener,noreferrer');
  }
}

export function computeCapPercent(earnedRaw: string, maxCapRaw: string): number {
  const earned = parseDecimalToMicros(earnedRaw);
  const cap = parseDecimalToMicros(maxCapRaw);
  if (earned === null || cap === null || cap <= 0n) return 0;
  const pct = Number((earned * 100n) / cap);
  return Math.max(0, Math.min(100, pct));
}

export function mapStatusTone(status: string): 'success' | 'warning' | 'danger' | 'info' | 'brand' | 'neutral' {
  const s = status.trim().toLowerCase();
  if (['active', 'approved', 'completed', 'credited', 'settled', 'confirmed'].includes(s)) return 'success';
  if (['pending', 'created', 'opened', 'tx_submitted', 'maker_approved', 'resubmit_required', 'pending_setup'].includes(s)) return 'warning';
  if (['rejected', 'failed', 'expired', 'blocked', 'suspended', 'closed', 'laps', 'cancelled'].includes(s)) return 'danger';
  if (['processing', 'dispatching', 'info', 'manual_reconciliation'].includes(s)) return 'info';
  return 'neutral';
}

export function formatIncomeType(raw: string): string {
  const key = raw.trim().toLowerCase();
  if (key === 'roi_income') return 'ROI Income';
  if (key === 'level_income') return 'Level Income';
  if (key === 'salary_income') return 'Salary Income';
  if (!key) return '—';
  return raw
    .trim()
    .replaceAll('_', ' ')
    .replace(/\broi\b/gi, 'ROI')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  perPage: number;
}
