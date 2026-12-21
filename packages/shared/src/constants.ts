/**
 * Locked product, blockchain, upload, security, and pagination constants
 * aligned to architecture.md v3.0 and functional-parity-ajaraa.md v2.0.
 */

export const BSC_CHAIN_ID = 56 as const;
export const BSC_USDT_CONTRACT = '0x55d398326f99059ff775485246999027b3197955' as const;
export const BSC_USDT_DECIMALS = 18 as const;
export const BSC_ERC20_TRANSFER_TOPIC0 =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef' as const;

export const DEFAULT_CURRENCY = 'USDT' as const;
export const LEDGER_DECIMAL_PLACES = 6 as const;
export const REMAINDER_DECIMAL_PLACES = 18 as const;

export const NEW_MEMBER_PREFIX = 'VNT' as const;
export const LEGACY_MEMBER_PREFIX = 'MFX' as const;

export const MANUAL_SLIP_MAX_BYTES = 5 * 1024 * 1024;
export const MANUAL_SLIP_PROXY_MAX_BYTES = 15 * 1024 * 1024;
export const MANUAL_SLIP_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export const POPUP_MAX_BYTES = 2 * 1024 * 1024;
export const POPUP_ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const POPUP_WIDTH = 600 as const;
export const POPUP_HEIGHT = 450 as const;

export const INCOME_P2P_COOLDOWN_SECONDS = 300 as const;
export const ROI_COMPOUNDING_WINDOW_DAYS = 5 as const;
export const ROI_DEFAULT_MONTHLY_RATE_BPS = '700.000000' as const;
export const ROI_DEFAULT_CLOSING_DAY = 11 as const;
export const SALARY_DEFAULT_PAYOUT_DAY = 7 as const;
export const MAX_LEVEL_INCOME_DEPTH = 20 as const;
export const MAX_SPONSOR_PATH_DEPTH = 400 as const;
export const SYSTEM_ACCOUNT_SHARD_COUNT = 32 as const;

export const SUPPORT_MESSAGE_MAX_CHARS = 2000 as const;
export const PAYOUT_ADDRESS_COOLDOWN_HOURS = 48 as const;
export const USDT_DEPOSIT_INTENT_TTL_MINUTES = 10 as const;

export const OTP_TTL_MINUTES = 10 as const;
export const OTP_RESEND_COOLDOWN_SECONDS = 60 as const;
export const OTP_MAX_ATTEMPTS = 5 as const;
export const TXN_PASSWORD_MAX_ATTEMPTS = 5 as const;
export const ACTIVATION_CODE_MAX_ATTEMPTS = 5 as const;
export const ACTIVATION_CODE_TTL_HOURS = 24 as const;

export const IMPERSONATION_HANDOFF_TTL_SECONDS = 30 as const;
export const IMPERSONATION_SESSION_TTL_MINUTES = 15 as const;
export const IMPERSONATION_END_PATH = '/api/v1/auth/impersonation/end' as const;
export const REFRESH_GRACE_WINDOW_SECONDS = 15 as const;
export const P2P_LOOKUP_RATE_LIMIT_PER_MIN = 15 as const;

export const MIN_INVESTMENT_TOPUP = 100 as const;
export const STEP_INVESTMENT_TOPUP = 100 as const;
export const MIN_MANUAL_FUND = 100 as const;
export const STEP_MANUAL_FUND = 10 as const;
export const MIN_USDT_DEPOSIT = 10 as const;
export const STEP_USDT_DEPOSIT = 10 as const;
export const MIN_FUND_TRANSFER = 10 as const;
export const STEP_FUND_TRANSFER = 10 as const;
export const MIN_INCOME_TRANSFER = '0.01' as const;
export const MAX_INCOME_TRANSFER = '10000000.00' as const;
export const STEP_INCOME_TRANSFER = '0.01' as const;
export const MIN_WITHDRAWAL = 10 as const;
export const STEP_WITHDRAWAL = 1 as const;
export const DEFAULT_WITHDRAWAL_FEE_PCT = '0.000000' as const;

export const VISIBLE_TREE_LEVELS = [2, 3, 4, 5, 6] as const;
export const PER_PAGE_OPTIONS = [25, 50, 100, 250] as const;
export type PerPageOption = (typeof PER_PAGE_OPTIONS)[number];
export const MAX_PAGE_SIZE = 250 as const;

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as const;
export const DEAD_ADDRESS = '0x000000000000000000000000000000000000dead' as const;

/**
 * Canonical lowercase EVM addresses that must never be accepted as payout targets.
 * Covers zero/burn addresses, standard EVM precompiles, native sentinel, and BSC USDT contract.
 */
export const BURN_AND_FORBIDDEN_EVM_ADDRESSES: ReadonlySet<string> = new Set<string>([
  ZERO_ADDRESS,
  DEAD_ADDRESS,
  '0x0000000000000000000000000000000000000001',
  '0x0000000000000000000000000000000000000002',
  '0x0000000000000000000000000000000000000003',
  '0x0000000000000000000000000000000000000004',
  '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
  BSC_USDT_CONTRACT,
]);

export const COOKIE_NAMES = {
  theme: 'vantora_theme',
  memberAccessProd: '__Host-vnt_m_at',
  memberRefreshProd: '__Host-vnt_m_rt',
  memberDeviceProd: '__Host-vnt_d',
  memberImpersonationProd: '__Host-vnt_m_imp',
  adminAccessProd: '__Host-vnt_a_at',
  adminRefreshProd: '__Host-vnt_a_rt',
  memberAccessDev: 'vnt_m_at',
  memberRefreshDev: 'vnt_m_rt',
  memberDeviceDev: 'vnt_d',
  memberImpersonationDev: 'vnt_m_imp',
  adminAccessDev: 'vnt_a_at',
  adminRefreshDev: 'vnt_a_rt',
} as const;

export const ERROR_CODES = {
  IDEMPOTENCY_PAYLOAD_MISMATCH: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
  INSUFFICIENT_FUNDS: 'INSUFFICIENT_FUNDS',
  IMPERSONATION_READ_ONLY: 'IMPERSONATION_READ_ONLY',
  REFRESH_IN_PROGRESS: 'REFRESH_IN_PROGRESS',
  FORBIDDEN_PAYOUT_ADDRESS: 'FORBIDDEN_PAYOUT_ADDRESS',
  TXN_PASSWORD_LOCKED: 'TXN_PASSWORD_LOCKED',
  OTP_LOCKED: 'OTP_LOCKED',
  OTP_INVALID: 'OTP_INVALID',
  COOLDOWN_ACTIVE: 'COOLDOWN_ACTIVE',
  COMPOUNDING_WINDOW_CLOSED: 'COMPOUNDING_WINDOW_CLOSED',
  COMPOUNDING_BLOCKED_BY_WITHDRAWAL: 'COMPOUNDING_BLOCKED_BY_WITHDRAWAL',
  UNPROCESSED_LEG_EVENTS: 'UNPROCESSED_LEG_EVENTS',
} as const;
export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
