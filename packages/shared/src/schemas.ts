import { z } from 'zod';

import {
  MAX_INCOME_TRANSFER,
  MAX_LEVEL_INCOME_DEPTH,
  MIN_FUND_TRANSFER,
  MIN_INCOME_TRANSFER,
  MIN_INVESTMENT_TOPUP,
  MIN_MANUAL_FUND,
  MIN_USDT_DEPOSIT,
  MIN_WITHDRAWAL,
  PER_PAGE_OPTIONS,
  STEP_FUND_TRANSFER,
  STEP_INCOME_TRANSFER,
  STEP_INVESTMENT_TOPUP,
  STEP_MANUAL_FUND,
  STEP_USDT_DEPOSIT,
  STEP_WITHDRAWAL,
  SUPPORT_MESSAGE_MAX_CHARS,
} from './constants.js';
import {
  EVM_ADDRESS_REGEX,
  isForbiddenPayoutAddress,
  isUuidV7,
  normalizeEvmAddress,
} from './crypto.js';
import { compareDecimals, EXACT_6DP_REGEX, isMultipleOf, VantoraDecimal } from './decimal.js';
import {
  positionLegSchema,
  sortDirectionSchema,
  topupTypeSchema,
  walletProviderSchema,
} from './enums.js';

/**
 * Strict Zod v4 validation schemas for Member Portal and ops.* Admin API inputs.
 * Every object schema rejects unknown keys (.strict()) to block mass assignment.
 */

export const MEMBER_CODE_REGEX = /^(VNT|MFX)\d{1,20}$/;
export const LEGACY_MEMBER_CODE_REGEX = /^MFX\d{1,20}$/;
export const OTP_CODE_REGEX = /^\d{6}$/;
export const PHONE_REGEX = /^\+?[0-9]{7,15}$/;
export const PERIOD_MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
export const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9:._-]{8,128}$/;

export const uuidV7Schema = z.string().refine(isUuidV7, {
  message: 'Expected a valid UUIDv7 identifier',
});

export const memberCodeSchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .refine((value) => MEMBER_CODE_REGEX.test(value), {
    message: 'Member code must start with VNT or MFX followed by digits',
  });

export const legacyMemberCodeSchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .refine((value) => LEGACY_MEMBER_CODE_REGEX.test(value), {
    message: 'Legacy member code must start with MFX followed by digits',
  });

export const emailSchema = z
  .string()
  .trim()
  .max(254)
  .pipe(z.email('Enter a valid email address'))
  .transform((value) => value.toLowerCase());

export const phoneSchema = z
  .string()
  .trim()
  .regex(PHONE_REGEX, 'Mobile number must contain 7 to 15 digits with optional leading +');

export const evmAddressSchema = z
  .string()
  .regex(EVM_ADDRESS_REGEX, 'Expected a valid 0x-prefixed 40-hex EVM address')
  .transform(normalizeEvmAddress);

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(OTP_CODE_REGEX, 'Expected a 6-digit verification code');

export const totpCodeSchema = z
  .string()
  .trim()
  .regex(OTP_CODE_REGEX, 'Expected a 6-digit authenticator code');

export const idempotencyKeySchema = z
  .string()
  .trim()
  .regex(
    IDEMPOTENCY_KEY_REGEX,
    'Idempotency key must be 8-128 characters using letters, digits, :, ., _, or -',
  );

export const periodMonthSchema = z
  .string()
  .trim()
  .regex(PERIOD_MONTH_REGEX, 'Period month must use YYYY-MM format');

export const strongPasswordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters long')
  .max(128, 'Password must not exceed 128 characters')
  .refine((value) => /[a-z]/.test(value), 'Password must include a lowercase letter')
  .refine((value) => /[A-Z]/.test(value), 'Password must include an uppercase letter')
  .refine((value) => /[0-9]/.test(value), 'Password must include a number')
  .refine((value) => /[^A-Za-z0-9]/.test(value), 'Password must include a symbol');

export const exact6dpNonNegativeSchema = z
  .string()
  .trim()
  .regex(EXACT_6DP_REGEX, 'Amount must be an unsigned decimal with up to 6 decimal places');

export const exact6dpPositiveSchema = exact6dpNonNegativeSchema.refine(
  (value) => compareDecimals(value, '0') > 0,
  { message: 'Amount must be greater than zero' },
);

export const signupSchema = z
  .object({
    sponsorCode: memberCodeSchema,
    positionLeg: positionLegSchema,
    fullName: z.string().trim().min(2).max(120),
    mobileNo: phoneSchema,
    email: emailSchema,
    password: strongPasswordSchema,
    confirmPassword: z.string().min(1).max(128),
    turnstileToken: z.string().trim().min(1).max(2048).optional(),
  })
  .strict()
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });
export type SignupInput = z.infer<typeof signupSchema>;

export const signinSchema = z
  .object({
    identifier: z.string().trim().min(3).max(254),
    password: z.string().min(1).max(128),
    turnstileToken: z.string().trim().min(1).max(2048).optional(),
  })
  .strict();
export type SigninInput = z.infer<typeof signinSchema>;

/**
 * Legacy one-time setup Path A initiation.
 * Strictly keyed on MFX member_code ONLY (no email/phone fields, zero PII oracle).
 */
export const legacySetupRequestSchema = z
  .object({
    memberCode: legacyMemberCodeSchema,
    turnstileToken: z.string().trim().min(1).max(2048).optional(),
  })
  .strict();
export type LegacySetupRequestInput = z.infer<typeof legacySetupRequestSchema>;

export const legacySetupVerifySchema = z
  .object({
    memberCode: legacyMemberCodeSchema,
    otpCode: otpCodeSchema,
  })
  .strict();
export type LegacySetupVerifyInput = z.infer<typeof legacySetupVerifySchema>;

export const legacySetupCompleteSchema = z
  .object({
    setupToken: z.string().trim().min(16).max(256),
    newPassword: strongPasswordSchema,
    confirmPassword: z.string().min(1).max(128),
  })
  .strict()
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });
export type LegacySetupCompleteInput = z.infer<typeof legacySetupCompleteSchema>;

export const legacyActivateCodeSchema = z
  .object({
    memberCode: legacyMemberCodeSchema,
    activationCode: z.string().trim().min(16).max(128),
    newPassword: strongPasswordSchema,
    confirmPassword: z.string().min(1).max(128),
  })
  .strict()
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });
export type LegacyActivateCodeInput = z.infer<typeof legacyActivateCodeSchema>;

export const adminLoginSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1).max(128),
    totpCode: totpCodeSchema.optional(),
    recoveryCode: z.string().trim().min(8).max(64).optional(),
    turnstileToken: z.string().trim().min(1).max(2048).optional(),
  })
  .strict()
  .refine((data) => !(data.totpCode !== undefined && data.recoveryCode !== undefined), {
    message: 'Provide either a TOTP code or a recovery code, not both',
    path: ['recoveryCode'],
  });
export type AdminLoginInput = z.infer<typeof adminLoginSchema>;

export const createTopupSchema = z
  .object({
    beneficiaryMemberCode: memberCodeSchema,
    topupType: topupTypeSchema,
    amount: exact6dpNonNegativeSchema,
    idempotencyKey: idempotencyKeySchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.topupType === 'investment') {
      if (compareDecimals(data.amount, MIN_INVESTMENT_TOPUP) < 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['amount'],
          message: `Investment topup must be at least ${MIN_INVESTMENT_TOPUP}`,
        });
      } else if (!isMultipleOf(data.amount, STEP_INVESTMENT_TOPUP)) {
        ctx.addIssue({
          code: 'custom',
          path: ['amount'],
          message: `Investment topup must be a multiple of ${STEP_INVESTMENT_TOPUP}`,
        });
      }
    }
  });
export type CreateTopupInput = z.infer<typeof createTopupSchema>;

export const createManualFundSchema = z
  .object({
    amount: exact6dpPositiveSchema
      .refine(
        (value) => compareDecimals(value, MIN_MANUAL_FUND) >= 0,
        `Manual fund request must be at least ${MIN_MANUAL_FUND}`,
      )
      .refine(
        (value) => isMultipleOf(value, STEP_MANUAL_FUND),
        `Manual fund request must be a multiple of ${STEP_MANUAL_FUND}`,
      ),
    transactionId: z.string().trim().min(4).max(128),
    remark: z.string().trim().max(500).optional(),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();
export type CreateManualFundInput = z.infer<typeof createManualFundSchema>;

export const createUsdtIntentSchema = z
  .object({
    expectedAmount: exact6dpPositiveSchema
      .refine(
        (value) => compareDecimals(value, MIN_USDT_DEPOSIT) >= 0,
        `USDT deposit must be at least ${MIN_USDT_DEPOSIT}`,
      )
      .refine(
        (value) => isMultipleOf(value, STEP_USDT_DEPOSIT),
        `USDT deposit must be a multiple of ${STEP_USDT_DEPOSIT}`,
      ),
    walletProvider: walletProviderSchema.optional(),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();
export type CreateUsdtIntentInput = z.infer<typeof createUsdtIntentSchema>;

export const createFundTransferSchema = z
  .object({
    recipientMemberCode: memberCodeSchema,
    amount: exact6dpPositiveSchema
      .refine(
        (value) => compareDecimals(value, MIN_FUND_TRANSFER) >= 0,
        `Fund transfer must be at least ${MIN_FUND_TRANSFER}`,
      )
      .refine(
        (value) => isMultipleOf(value, STEP_FUND_TRANSFER),
        `Fund transfer must be a multiple of ${STEP_FUND_TRANSFER}`,
      ),
    transactionPassword: z.string().min(1).max(128),
    remark: z.string().trim().max(250).optional(),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();
export type CreateFundTransferInput = z.infer<typeof createFundTransferSchema>;

export const createIncomeTransferSchema = z
  .object({
    recipientMemberCode: memberCodeSchema,
    amount: exact6dpPositiveSchema
      .refine(
        (value) => compareDecimals(value, MIN_INCOME_TRANSFER) >= 0,
        `Income transfer must be at least ${MIN_INCOME_TRANSFER}`,
      )
      .refine(
        (value) => compareDecimals(value, MAX_INCOME_TRANSFER) <= 0,
        `Income transfer must not exceed ${MAX_INCOME_TRANSFER}`,
      )
      .refine(
        (value) => isMultipleOf(value, STEP_INCOME_TRANSFER),
        `Income transfer must be a multiple of ${STEP_INCOME_TRANSFER}`,
      ),
    otpChallengeId: uuidV7Schema,
    otpCode: otpCodeSchema,
    remark: z.string().trim().max(250).optional(),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();
export type CreateIncomeTransferInput = z.infer<typeof createIncomeTransferSchema>;

/**
 * Member withdrawal submission.
 * Destination address is strictly server-derived from the member's OTP-verified bound wallet.
 */
export const createWithdrawalSchema = z
  .object({
    amount: exact6dpPositiveSchema
      .refine(
        (value) => compareDecimals(value, MIN_WITHDRAWAL) >= 0,
        `Withdrawal must be at least ${MIN_WITHDRAWAL}`,
      )
      .refine(
        (value) => isMultipleOf(value, STEP_WITHDRAWAL),
        `Withdrawal must be a multiple of ${STEP_WITHDRAWAL}`,
      ),
    remark: z.string().trim().max(250).optional(),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();
export type CreateWithdrawalInput = z.infer<typeof createWithdrawalSchema>;

export const createCompoundingSchema = z
  .object({
    incomeRecordId: uuidV7Schema,
    periodMonth: periodMonthSchema,
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();
export type CreateCompoundingInput = z.infer<typeof createCompoundingSchema>;

export const bindPayoutWalletSchema = z
  .object({
    address: evmAddressSchema.refine(
      (address) => !isForbiddenPayoutAddress(address),
      'Burn, contract, or system addresses cannot be bound as payout destinations',
    ),
    otpChallengeId: uuidV7Schema,
    otpCode: otpCodeSchema,
  })
  .strict();
export type BindPayoutWalletInput = z.infer<typeof bindPayoutWalletSchema>;

const levelIncomeRuleSchema = z
  .object({
    levelDepth: z.number().int().min(1).max(MAX_LEVEL_INCOME_DEPTH),
    ratePct: exact6dpNonNegativeSchema.refine(
      (value) => compareDecimals(value, '100') <= 0,
      'Level rate percentage cannot exceed 100%',
    ),
    minDirectRequired: z.number().int().min(0).max(10000),
    isActive: z.boolean(),
  })
  .strict();

const salarySlabUpdateSchema = z
  .object({
    slabCode: z.string().trim().min(2).max(64),
    targetBusiness: exact6dpPositiveSchema,
    powerCapPct: exact6dpPositiveSchema.refine(
      (value) => compareDecimals(value, '100') < 0,
      'Power leg percentage must be below 100%',
    ),
    weakerMinPct: exact6dpPositiveSchema.refine(
      (value) => compareDecimals(value, '100') < 0,
      'Weaker leg percentage must be below 100%',
    ),
    monthlyRewardPct: exact6dpNonNegativeSchema.refine(
      (value) => compareDecimals(value, '100') <= 0,
      'Monthly reward percentage cannot exceed 100%',
    ),
    monthlyRewardAmount: exact6dpNonNegativeSchema,
    isActive: z.boolean(),
  })
  .strict()
  .refine(
    (data) =>
      compareDecimals(data.powerCapPct, '0') > 0 &&
      compareDecimals(data.weakerMinPct, '0') > 0 &&
      compareDecimals(data.powerCapPct, data.weakerMinPct) >= 0 &&
      new VantoraDecimal(data.powerCapPct).plus(data.weakerMinPct).equals(100),
    {
      message: 'powerCapPct + weakerMinPct must equal 100 with powerCapPct >= weakerMinPct',
      path: ['weakerMinPct'],
    },
  );

const planRuleUpdateSchema = z
  .object({
    planId: uuidV7Schema.optional(),
    code: z.string().trim().min(2).max(64),
    minAmount: exact6dpNonNegativeSchema,
    stepAmount: exact6dpPositiveSchema,
    yieldRateBps: exact6dpNonNegativeSchema.refine(
      (value) => compareDecimals(value, '10000') <= 0,
      'yieldRateBps cannot exceed 10000 bps (100%)',
    ),
    cappingMultiplier: exact6dpPositiveSchema.nullable(),
    activationFeeAmount: exact6dpNonNegativeSchema,
    tenureDays: z.number().int().min(1).max(3650).nullable(),
  })
  .strict();

export const updateCommissionRulesSchema = z
  .object({
    reason: z.string().trim().min(5).max(500),
    roiClosingDay: z.number().int().min(1).max(28).optional(),
    compoundingWindowDays: z.number().int().min(1).max(15).optional(),
    maxLevelIncomeDepth: z.number().int().min(1).max(MAX_LEVEL_INCOME_DEPTH).optional(),
    defaultWithdrawalFeePct: exact6dpNonNegativeSchema
      .refine(
        (value) => compareDecimals(value, '25') <= 0,
        'Default withdrawal fee percentage cannot exceed 25%',
      )
      .optional(),
    p2pIncomeCooldownSeconds: z.number().int().min(0).max(86400).optional(),
    planUpdates: z.array(planRuleUpdateSchema).max(50).optional(),
    levelIncomeRules: z.array(levelIncomeRuleSchema).max(MAX_LEVEL_INCOME_DEPTH).optional(),
    salarySlabs: z.array(salarySlabUpdateSchema).max(50).optional(),
  })
  .strict();
export type UpdateCommissionRulesInput = z.infer<typeof updateCommissionRulesSchema>;

export const supportMessageSchema = z
  .object({
    body: z.string().trim().min(1).max(SUPPORT_MESSAGE_MAX_CHARS),
    recipientMemberCode: memberCodeSchema.optional(),
  })
  .strict();
export type SupportMessageInput = z.infer<typeof supportMessageSchema>;

export const perPageSchema = z.coerce
  .number()
  .int()
  .refine((value): value is (typeof PER_PAGE_OPTIONS)[number] =>
    (PER_PAGE_OPTIONS as readonly number[]).includes(value),
  {
    message: `perPage must be one of ${PER_PAGE_OPTIONS.join(', ')}`,
  })
  .pipe(z.union([z.literal(25), z.literal(50), z.literal(100), z.literal(250)]));

export const paginationQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    perPage: perPageSchema.default(25),
    cursor: uuidV7Schema.optional(),
    sortBy: z.string().trim().min(1).max(64).optional(),
    sortDir: sortDirectionSchema.default('desc'),
    q: z.string().trim().max(120).optional(),
  })
  .strict();
export type PaginationQueryInput = z.infer<typeof paginationQuerySchema>;

/**
 * Helper to bind sortable report columns strictly to a static allowlist (CVE-2026-39356 defense).
 */
export function createSortColumnSchema<const T extends readonly [string, ...string[]]>(
  allowedColumns: T,
) {
  return z.enum(allowedColumns);
}
