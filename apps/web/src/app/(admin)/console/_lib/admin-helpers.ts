export interface AdminMeResponse {
  id: string;
  username: string;
  email: string;
  fullName: string;
  role: string;
  permissions: string[];
  totpEnabled: boolean;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  perPage: number;
}

export function getAdminInitials(name: string | undefined | null): string {
  if (!name || name.trim().length === 0) return 'OP';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]!.charAt(0)}${parts[parts.length - 1]!.charAt(0)}`.toUpperCase();
}

export function mapAdminStatusTone(
  status: string,
): 'success' | 'warning' | 'danger' | 'info' | 'brand' | 'neutral' {
  const s = status.trim().toLowerCase();
  if (['active', 'approved', 'completed', 'credited', 'settled', 'confirmed', 'ok', 'healthy', 'balanced'].includes(s)) {
    return 'success';
  }
  if (['pending', 'created', 'opened', 'tx_submitted', 'maker_approved', 'resubmit_required', 'pending_setup'].includes(s)) {
    return 'warning';
  }
  if (['rejected', 'failed', 'expired', 'blocked', 'suspended', 'disabled', 'closed', 'laps', 'cancelled', 'drift'].includes(s)) {
    return 'danger';
  }
  if (['processing', 'dispatching', 'manual_reconciliation', 'info'].includes(s)) {
    return 'info';
  }
  return 'neutral';
}

export function triggerAdminExport(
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

export function isValidStepDollars(raw: string, stepDollars: bigint): boolean {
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
