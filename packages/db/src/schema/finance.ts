import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { ledgerTransactions } from './ledger.js';
import { adminUsers, otpChallenges, users } from './users.js';

export const DEPOSIT_INTENT_STATUSES = [
  'created',
  'opened',
  'tx_submitted',
  'confirmed',
  'credited',
  'failed',
  'expired',
  'rejected',
] as const;
export type DepositIntentStatus = (typeof DEPOSIT_INTENT_STATUSES)[number];

export const TOPUP_TYPES = ['investment', 'zero'] as const;
export type TopupType = (typeof TOPUP_TYPES)[number];

export const INCOME_TYPES = ['roi_income', 'level_income', 'salary_income'] as const;
export type IncomeType = (typeof INCOME_TYPES)[number];

export const INCOME_STATUSES = ['completed', 'laps'] as const;
export type IncomeStatus = (typeof INCOME_STATUSES)[number];

export const WITHDRAWAL_STATUSES = [
  'requested',
  'maker_approved',
  'final_approved',
  'dispatching',
  'settled',
  'manual_reconciliation',
  'rejected',
  'cancelled',
] as const;
export type WithdrawalStatus = (typeof WITHDRAWAL_STATUSES)[number];

export const APPROVAL_STATUSES = ['pending', 'approved', 'rejected', 'expired', 'cancelled'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const approvalRequests = pgTable(
  'approval_requests',
  {
    id: uuid('id').primaryKey(),
    actionType: text('action_type').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    payloadHash: text('payload_hash').notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
    makerAdminId: uuid('maker_admin_id')
      .notNull()
      .references(() => adminUsers.id),
    checkerAdminId: uuid('checker_admin_id').references(() => adminUsers.id),
    checkerTotpDigest: text('checker_totp_digest'),
    reason: text('reason'),
    rejectionReason: text('rejection_reason'),
    status: text('status').$type<ApprovalStatus>().notNull().default('pending'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_approval_requests_status').on(t.status, t.createdAt),
    index('idx_approval_requests_target').on(t.targetType, t.targetId),
    check('ck_approval_payload_hash', sql`${t.payloadHash} ~ '^[0-9a-f]{64}$'`),
    check(
      'ck_approval_maker_ne_checker',
      sql`${t.checkerAdminId} IS NULL OR ${t.checkerAdminId} <> ${t.makerAdminId}`,
    ),
    check(
      'ck_approval_status',
      sql`${t.status} IN ('pending', 'approved', 'rejected', 'expired', 'cancelled')`,
    ),
  ],
);

export const plans = pgTable(
  'plans',
  {
    id: uuid('id').primaryKey(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    version: integer('version').notNull().default(1),
    planType: text('plan_type').$type<TopupType>().notNull().default('investment'),
    currency: text('currency').notNull().default('USDT'),
    minAmount: numeric('min_amount', { precision: 20, scale: 6 }).notNull().default('100'),
    maxAmount: numeric('max_amount', { precision: 20, scale: 6 }),
    stepAmount: numeric('step_amount', { precision: 20, scale: 6 }).notNull().default('100'),
    tenureDays: integer('tenure_days'),
    yieldRateBps: numeric('yield_rate_bps', { precision: 12, scale: 6 }).notNull().default('700'),
    closingDay: smallint('closing_day').notNull().default(11),
    cappingMultiplier: numeric('capping_multiplier', { precision: 8, scale: 4 }).default('3'),
    activationFeeAmount: numeric('activation_fee_amount', { precision: 20, scale: 6 })
      .notNull()
      .default('0'),
    rulesJson: jsonb('rules_json').$type<Record<string, unknown>>().notNull().default({}),
    approvalRequestId: uuid('approval_request_id').references(() => approvalRequests.id),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_plans_code_version').on(t.code, t.version),
    check('ck_plans_type', sql`${t.planType} IN ('investment', 'zero')`),
    check('ck_plans_status', sql`${t.status} IN ('draft', 'active', 'retired')`),
    check('ck_plans_amounts', sql`${t.minAmount} >= 0 AND ${t.stepAmount} >= 0`),
    check('ck_plans_yield_non_neg', sql`${t.yieldRateBps} >= 0`),
    check('ck_plans_closing_day', sql`${t.closingDay} BETWEEN 1 AND 28`),
    check('ck_plans_activation_fee', sql`${t.activationFeeAmount} >= 0`),
  ],
);

export const levelIncomeRules = pgTable(
  'level_income_rules',
  {
    id: uuid('id').primaryKey(),
    planId: uuid('plan_id')
      .notNull()
      .references(() => plans.id),
    levelDepth: smallint('level_depth').notNull(),
    ratePct: numeric('rate_pct', { precision: 8, scale: 4 }).notNull(),
    minDirectRequired: smallint('min_direct_required').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    approvalRequestId: uuid('approval_request_id').references(() => approvalRequests.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_level_rule_plan_depth').on(t.planId, t.levelDepth),
    check('ck_level_rule_depth', sql`${t.levelDepth} BETWEEN 1 AND 20`),
    check('ck_level_rule_rate', sql`${t.ratePct} >= 0 AND ${t.ratePct} <= 100`),
    check('ck_level_rule_min_direct', sql`${t.minDirectRequired} >= 0`),
  ],
);

export const salarySlabs = pgTable(
  'salary_slabs',
  {
    id: uuid('id').primaryKey(),
    slabCode: text('slab_code').notNull().unique(),
    targetBusiness: numeric('target_business', { precision: 20, scale: 6 }).notNull(),
    powerCapPct: numeric('power_cap_pct', { precision: 5, scale: 2 }).notNull().default('70'),
    weakerMinPct: numeric('weaker_min_pct', { precision: 5, scale: 2 }).notNull().default('30'),
    monthlyRewardPct: numeric('monthly_reward_pct', { precision: 6, scale: 4 })
      .notNull()
      .default('2'),
    monthlyRewardAmount: numeric('monthly_reward_amount', { precision: 20, scale: 6 }).notNull(),
    isActive: boolean('is_active').notNull().default(true),
    approvalRequestId: uuid('approval_request_id').references(() => approvalRequests.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('ck_salary_slab_target', sql`${t.targetBusiness} > 0`),
    check('ck_salary_slab_ratio', sql`${t.powerCapPct} + ${t.weakerMinPct} = 100`),
    check('ck_salary_slab_reward', sql`${t.monthlyRewardAmount} > 0 AND ${t.monthlyRewardPct} >= 0`),
  ],
);

export const commissionRuns = pgTable(
  'commission_runs',
  {
    id: uuid('id').primaryKey(),
    runKey: text('run_key').notNull().unique(),
    runType: text('run_type').$type<IncomeType>().notNull(),
    periodMonth: date('period_month', { mode: 'string' }).notNull(),
    cutoffAt: timestamp('cutoff_at', { withTimezone: true }).notNull(),
    isDryRun: boolean('is_dry_run').notNull().default(false),
    cursorLastId: uuid('cursor_last_id'),
    processedCount: integer('processed_count').notNull().default(0),
    creditedCount: integer('credited_count').notNull().default(0),
    lapsedCount: integer('lapsed_count').notNull().default(0),
    totalCreditedAmount: numeric('total_credited_amount', { precision: 20, scale: 6 })
      .notNull()
      .default('0'),
    status: text('status').notNull().default('running'),
    errorMessage: text('error_message'),
    triggeredByAdminId: uuid('triggered_by_admin_id').references(() => adminUsers.id),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [
    index('idx_commission_runs_type_period').on(t.runType, t.periodMonth),
    check('ck_commission_run_type', sql`${t.runType} IN ('roi_income', 'level_income', 'salary_income')`),
    check('ck_commission_run_status', sql`${t.status} IN ('running', 'completed', 'failed', 'cancelled')`),
  ],
);

export const topups = pgTable(
  'topups',
  {
    id: uuid('id').primaryKey(),
    idempotencyKey: text('idempotency_key').unique(),
    fundedByUserId: uuid('funded_by_user_id').references(() => users.id),
    targetUserId: uuid('target_user_id')
      .notNull()
      .references(() => users.id),
    planId: uuid('plan_id')
      .notNull()
      .references(() => plans.id),
    topupType: text('topup_type').$type<TopupType>().notNull(),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull(),
    activationFee: numeric('activation_fee', { precision: 20, scale: 6 }).notNull().default('0'),
    currency: text('currency').notNull().default('USDT'),
    paymentType: text('payment_type').notNull().default('fund_wallet'),
    status: text('status').notNull().default('completed'),
    remark: text('remark'),
    byAdminId: uuid('by_admin_id').references(() => adminUsers.id),
    fundingTxId: uuid('funding_tx_id').references(() => ledgerTransactions.id),
    subscriptionId: uuid('subscription_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_topups_pending_target')
      .on(t.targetUserId)
      .where(sql`${t.status} = 'pending'`),
    index('idx_topups_target_created').on(t.targetUserId, t.createdAt),
    index('idx_topups_funded_by').on(t.fundedByUserId),
    check('ck_topups_type', sql`${t.topupType} IN ('investment', 'zero')`),
    check('ck_topups_status', sql`${t.status} IN ('pending', 'completed', 'rejected', 'cancelled')`),
    check(
      'ck_topups_amount_rule',
      sql`(${t.topupType} = 'zero' AND ${t.amount} >= 0) OR (${t.topupType} = 'investment' AND ${t.amount} >= 100 AND MOD(${t.amount}, 100) = 0)`,
    ),
    check('ck_topups_activation_fee', sql`${t.activationFee} >= 0`),
  ],
);

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    topupId: uuid('topup_id')
      .notNull()
      .unique()
      .references(() => topups.id),
    planId: uuid('plan_id')
      .notNull()
      .references(() => plans.id),
    currency: text('currency').notNull().default('USDT'),
    principalAmount: numeric('principal_amount', { precision: 20, scale: 6 }).notNull(),
    totalEarned: numeric('total_earned', { precision: 20, scale: 6 }).notNull().default('0'),
    maxEarningCap: numeric('max_earning_cap', { precision: 20, scale: 6 }),
    accrualRemainder: numeric('accrual_remainder', { precision: 28, scale: 18 })
      .notNull()
      .default('0'),
    nextAccrualOn: date('next_accrual_on', { mode: 'string' }).notNull(),
    planSnapshot: jsonb('plan_snapshot').$type<Record<string, unknown>>().notNull(),
    fundingTxId: uuid('funding_tx_id')
      .unique()
      .references(() => ledgerTransactions.id),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_subscriptions_accrual_due')
      .on(t.status, t.nextAccrualOn)
      .where(sql`${t.status} = 'active'`),
    index('idx_subscriptions_user').on(t.userId),
    check('ck_subscriptions_principal', sql`${t.principalAmount} >= 0`),
    check(
      'ck_subscriptions_cap',
      sql`${t.totalEarned} >= 0 AND (${t.maxEarningCap} IS NULL OR ${t.totalEarned} <= ${t.maxEarningCap})`,
    ),
    check('ck_subscriptions_remainder', sql`${t.accrualRemainder} >= 0`),
    check('ck_subscriptions_status', sql`${t.status} IN ('active', 'capped', 'matured', 'cancelled')`),
  ],
);

export const incomeRecords = pgTable(
  'income_records',
  {
    id: uuid('id').primaryKey(),
    idempotencyKey: text('idempotency_key').unique(),
    incomeType: text('income_type').$type<IncomeType>().notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    fromUserId: uuid('from_user_id').references(() => users.id),
    subscriptionId: uuid('subscription_id').references(() => subscriptions.id),
    commissionRunId: uuid('commission_run_id').references(() => commissionRuns.id),
    level: smallint('level'),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull(),
    status: text('status').$type<IncomeStatus>().notNull().default('completed'),
    periodMonth: date('period_month', { mode: 'string' }).notNull(),
    remark: text('remark'),
    ledgerTxId: uuid('ledger_tx_id').references(() => ledgerTransactions.id),
    creditedAt: timestamp('credited_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_income_user_type_credited').on(t.userId, t.incomeType, t.creditedAt),
    index('idx_income_period_type').on(t.periodMonth, t.incomeType),
    check('ck_income_type', sql`${t.incomeType} IN ('roi_income', 'level_income', 'salary_income')`),
    check('ck_income_status', sql`${t.status} IN ('completed', 'laps')`),
    check('ck_income_amount_non_neg', sql`${t.amount} >= 0`),
    check('ck_income_level', sql`${t.level} IS NULL OR ${t.level} BETWEEN 1 AND 20`),
  ],
);

export const roiCompoundingRequests = pgTable(
  'roi_compounding_requests',
  {
    id: uuid('id').primaryKey(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    incomeRecordId: uuid('income_record_id')
      .notNull()
      .unique()
      .references(() => incomeRecords.id),
    periodMonth: date('period_month', { mode: 'string' }).notNull(),
    periodEnd: date('period_end', { mode: 'string' }).notNull(),
    originalTopupAmount: numeric('original_topup_amount', { precision: 20, scale: 6 }).notNull(),
    roiAvailableAmount: numeric('roi_available_amount', { precision: 20, scale: 6 }).notNull(),
    compoundedAmount: numeric('compounded_amount', { precision: 20, scale: 6 }).notNull(),
    status: text('status').notNull().default('completed'),
    remark: text('remark'),
    ledgerTxId: uuid('ledger_tx_id').references(() => ledgerTransactions.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_compounding_user_period').on(t.userId, t.periodMonth),
    check('ck_compounding_status', sql`${t.status} IN ('completed', 'rejected', 'cancelled')`),
    check(
      'ck_compounding_amounts',
      sql`${t.compoundedAmount} > 0 AND ${t.compoundedAmount} <= ${t.roiAvailableAmount}`,
    ),
  ],
);

export const depositAddresses = pgTable(
  'deposit_addresses',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    chainId: integer('chain_id').notNull().default(56),
    derivationIndex: bigint('derivation_index', { mode: 'bigint' }).notNull(),
    addressLower: text('address_lower').notNull(),
    addressEip55: text('address_eip55').notNull(),
    xpubFingerprint: text('xpub_fingerprint').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_deposit_addr_user_chain').on(t.userId, t.chainId),
    unique('uq_deposit_addr_chain_index').on(t.chainId, t.derivationIndex),
    unique('uq_deposit_addr_chain_lower').on(t.chainId, t.addressLower),
    check('ck_deposit_addr_lower', sql`${t.addressLower} ~ '^0x[0-9a-f]{40}$'`),
    check('ck_deposit_addr_eip55', sql`${t.addressEip55} ~ '^0x[0-9a-fA-F]{40}$'`),
    check('ck_deposit_addr_index_non_neg', sql`${t.derivationIndex} >= 0`),
  ],
);

export const adminReceiverAddresses = pgTable(
  'admin_receiver_addresses',
  {
    id: uuid('id').primaryKey(),
    chainId: integer('chain_id').notNull().default(56),
    token: text('token').notNull().default('USDT'),
    addressLower: text('address_lower').notNull(),
    addressEip55: text('address_eip55').notNull(),
    label: text('label'),
    attestationSig: text('attestation_sig'),
    isActive: boolean('is_active').notNull().default(true),
    approvalRequestId: uuid('approval_request_id').references(() => approvalRequests.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_admin_receiver_chain_token_addr').on(t.chainId, t.token, t.addressLower),
    check('ck_admin_receiver_addr_lower', sql`${t.addressLower} ~ '^0x[0-9a-f]{40}$'`),
  ],
);

export const onchainTransferEvents = pgTable(
  'onchain_transfer_events',
  {
    id: uuid('id').primaryKey(),
    chainId: integer('chain_id').notNull().default(56),
    blockNumber: bigint('block_number', { mode: 'bigint' }).notNull(),
    blockHash: text('block_hash').notNull(),
    txHash: text('tx_hash').notNull(),
    logIndex: integer('log_index').notNull(),
    tokenContract: text('token_contract').notNull(),
    fromAddr: text('from_addr').notNull(),
    toAddr: text('to_addr').notNull(),
    amountRaw: numeric('amount_raw', { precision: 78, scale: 0 }).notNull(),
    matchedKind: text('matched_kind'),
    matchedId: uuid('matched_id'),
    finalizedAt: timestamp('finalized_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_onchain_event_chain_tx_log').on(t.chainId, t.txHash, t.logIndex),
    index('idx_onchain_to_addr').on(t.chainId, t.toAddr, t.blockNumber),
    index('idx_onchain_unmatched').on(t.chainId, t.id).where(sql`${t.matchedKind} IS NULL`),
    check('ck_onchain_tx_hash', sql`${t.txHash} ~ '^0x[0-9a-f]{64}$'`),
    check('ck_onchain_token_lower', sql`${t.tokenContract} ~ '^0x[0-9a-f]{40}$'`),
    check('ck_onchain_from_lower', sql`${t.fromAddr} ~ '^0x[0-9a-f]{40}$'`),
    check('ck_onchain_to_lower', sql`${t.toAddr} ~ '^0x[0-9a-f]{40}$'`),
    check('ck_onchain_amount_raw_pos', sql`${t.amountRaw} > 0`),
    check('ck_onchain_log_index_non_neg', sql`${t.logIndex} >= 0`),
  ],
);

export const bscScannerCursors = pgTable(
  'bsc_scanner_cursors',
  {
    chainId: integer('chain_id').notNull(),
    providerName: text('provider_name').notNull(),
    lastFinalizedBlock: bigint('last_finalized_block', { mode: 'bigint' }).notNull().default(0n),
    lastBlockHash: text('last_block_hash'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'pk_bsc_scanner_cursors', columns: [t.chainId, t.providerName] }),
  ],
);

export const usdtDepositIntents = pgTable(
  'usdt_deposit_intents',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    depositAddressId: uuid('deposit_address_id')
      .notNull()
      .references(() => depositAddresses.id),
    chainId: integer('chain_id').notNull().default(56),
    expectedAmount: numeric('expected_amount', { precision: 20, scale: 6 }).notNull(),
    expectedAmountRaw: numeric('expected_amount_raw', { precision: 78, scale: 0 }).notNull(),
    receivedAmountRaw: numeric('received_amount_raw', { precision: 78, scale: 0 }),
    onchainEventId: uuid('onchain_event_id').references(() => onchainTransferEvents.id),
    txHash: text('tx_hash'),
    walletProvider: text('wallet_provider'),
    tokenHint: text('token_hint').default('USDT-BEP20'),
    status: text('status').$type<DepositIntentStatus>().notNull().default('created'),
    mismatchDetail: text('mismatch_detail'),
    confirmingSince: timestamp('confirming_since', { withTimezone: true }),
    ledgerTxId: uuid('ledger_tx_id').references(() => ledgerTransactions.id),
    legacyRef: text('legacy_ref'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_deposit_intent_onchain_event')
      .on(t.onchainEventId)
      .where(sql`${t.onchainEventId} IS NOT NULL`),
    uniqueIndex('uq_deposit_intent_chain_tx_hash')
      .on(t.chainId, t.txHash)
      .where(sql`${t.txHash} IS NOT NULL`),
    index('idx_deposit_intents_user_created').on(t.userId, t.createdAt),
    index('idx_deposit_intents_status_expires').on(t.status, t.expiresAt),
    check(
      'ck_deposit_intent_status',
      sql`${t.status} IN ('created', 'opened', 'tx_submitted', 'confirmed', 'credited', 'failed', 'expired', 'rejected')`,
    ),
    check('ck_deposit_intent_expiry', sql`${t.expiresAt} > ${t.createdAt}`),
    check(
      'ck_deposit_intent_amount',
      sql`${t.expectedAmount} >= 10 AND MOD(${t.expectedAmount}, 10) = 0`,
    ),
    check('ck_deposit_intent_raw_pos', sql`${t.expectedAmountRaw} > 0`),
    check(
      'ck_deposit_intent_tx_hash',
      sql`${t.txHash} IS NULL OR ${t.txHash} ~ '^0x[0-9a-f]{64}$'`,
    ),
  ],
);

export const manualFundRequests = pgTable(
  'manual_fund_requests',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    rail: text('rail').notNull().default('manual_bep20'),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull(),
    referenceTxHash: text('reference_tx_hash'),
    slipObjectKey: text('slip_object_key'),
    slipKeyVersion: smallint('slip_key_version'),
    status: text('status').notNull().default('pending'),
    remark: text('remark'),
    makerAdminId: uuid('maker_admin_id').references(() => adminUsers.id),
    checkerAdminId: uuid('checker_admin_id').references(() => adminUsers.id),
    ledgerTxId: uuid('ledger_tx_id').references(() => ledgerTransactions.id),
    actionAt: timestamp('action_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_manual_fund_rail_tx_hash')
      .on(t.rail, t.referenceTxHash)
      .where(sql`${t.referenceTxHash} IS NOT NULL`),
    index('idx_manual_fund_status_created').on(t.status, t.createdAt),
    check('ck_manual_fund_amount', sql`${t.amount} >= 100 AND MOD(${t.amount}, 10) = 0`),
    check('ck_manual_fund_status', sql`${t.status} IN ('pending', 'approved', 'rejected')`),
    check(
      'ck_manual_fund_maker_ne_checker',
      sql`${t.checkerAdminId} IS NULL OR ${t.makerAdminId} IS NULL OR ${t.checkerAdminId} <> ${t.makerAdminId}`,
    ),
  ],
);

export const fundTransfers = pgTable(
  'fund_transfers',
  {
    id: uuid('id').primaryKey(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => users.id),
    grossAmount: numeric('gross_amount', { precision: 20, scale: 6 }).notNull(),
    feeAmount: numeric('fee_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    netAmount: numeric('net_amount', { precision: 20, scale: 6 }).notNull(),
    currency: text('currency').notNull().default('USDT'),
    status: text('status').notNull().default('completed'),
    remark: text('remark'),
    ledgerTxId: uuid('ledger_tx_id').references(() => ledgerTransactions.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_fund_transfers_sender').on(t.senderId, t.createdAt),
    index('idx_fund_transfers_recipient').on(t.recipientId, t.createdAt),
    check(
      'ck_fund_transfers_invariant',
      sql`${t.senderId} <> ${t.recipientId} AND ${t.netAmount} > 0 AND ${t.feeAmount} >= 0 AND ${t.grossAmount} = ${t.netAmount} + ${t.feeAmount}`,
    ),
  ],
);

export const incomeTransfers = pgTable(
  'income_transfers',
  {
    id: uuid('id').primaryKey(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => users.id),
    toAccountType: text('to_account_type').notNull().default('member_working'),
    grossAmount: numeric('gross_amount', { precision: 20, scale: 6 }).notNull(),
    feeAmount: numeric('fee_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    netAmount: numeric('net_amount', { precision: 20, scale: 6 }).notNull(),
    currency: text('currency').notNull().default('USDT'),
    balanceAfterSender: numeric('balance_after_sender', { precision: 20, scale: 6 }),
    otpChallengeId: uuid('otp_challenge_id').references(() => otpChallenges.id),
    status: text('status').notNull().default('completed'),
    remark: text('remark'),
    ledgerTxId: uuid('ledger_tx_id').references(() => ledgerTransactions.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_income_transfers_cooldown').on(t.senderId, t.recipientId, t.createdAt),
    index('idx_income_transfers_recipient').on(t.recipientId, t.createdAt),
    check(
      'ck_income_transfers_to_acct',
      sql`${t.toAccountType} IN ('member_fund', 'member_working')`,
    ),
    check(
      'ck_income_transfers_invariant',
      sql`${t.senderId} <> ${t.recipientId} AND ${t.netAmount} > 0 AND ${t.feeAmount} >= 0 AND ${t.grossAmount} = ${t.netAmount} + ${t.feeAmount}`,
    ),
  ],
);

export const memberPayoutAddresses = pgTable(
  'member_payout_addresses',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    chainId: integer('chain_id').notNull().default(56),
    token: text('token').notNull().default('USDT'),
    addressLower: text('address_lower').notNull(),
    addressEip55: text('address_eip55').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    verifiedOtpId: uuid('verified_otp_id').references(() => otpChallenges.id),
    cooldownUntil: timestamp('cooldown_until', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_member_payout_active')
      .on(t.userId, t.chainId, t.token)
      .where(sql`${t.isActive} = true`),
    check('ck_member_payout_addr_lower', sql`${t.addressLower} ~ '^0x[0-9a-f]{40}$'`),
    check(
      'ck_member_payout_no_burn_or_usdt',
      sql`${t.addressLower} NOT IN ('0x0000000000000000000000000000000000000000', '0x000000000000000000000000000000000000dead', '0x55d398326f99059ff775485246999027b3197955')`,
    ),
  ],
);

export const withdrawalRequests = pgTable(
  'withdrawal_requests',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    chainId: integer('chain_id').notNull().default(56),
    currency: text('currency').notNull().default('USDT'),
    grossAmount: numeric('gross_amount', { precision: 20, scale: 6 }).notNull(),
    feeAmount: numeric('fee_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    netAmount: numeric('net_amount', { precision: 20, scale: 6 }).notNull(),
    netAmountRaw: numeric('net_amount_raw', { precision: 78, scale: 0 }).notNull(),
    destinationMasked: text('destination_masked').notNull(),
    destinationEnc: text('destination_enc').notNull(),
    destinationHash: text('destination_hash').notNull(),
    keyVersion: smallint('key_version').notNull().default(1),
    approvalRequestId: uuid('approval_request_id').references(() => approvalRequests.id),
    status: text('status').$type<WithdrawalStatus>().notNull().default('requested'),
    makerAdminId: uuid('maker_admin_id').references(() => adminUsers.id),
    checkerAdminId: uuid('checker_admin_id').references(() => adminUsers.id),
    checkerTotpDigest: text('checker_totp_digest'),
    payoutTxHash: text('payout_tx_hash'),
    payoutLogIndex: integer('payout_log_index'),
    onchainEventId: uuid('onchain_event_id').references(() => onchainTransferEvents.id),
    holdLedgerTxId: uuid('hold_ledger_tx_id').references(() => ledgerTransactions.id),
    settleLedgerTxId: uuid('settle_ledger_tx_id').references(() => ledgerTransactions.id),
    remark: text('remark'),
    periodMonth: date('period_month', { mode: 'string' }).notNull(),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_withdrawal_chain_tx_log')
      .on(t.chainId, t.payoutTxHash, t.payoutLogIndex)
      .where(sql`${t.payoutTxHash} IS NOT NULL`),
    index('idx_withdrawal_user_period').on(t.userId, t.periodMonth),
    index('idx_withdrawal_status_created').on(t.status, t.createdAt),
    check(
      'ck_withdrawal_status',
      sql`${t.status} IN ('requested', 'maker_approved', 'final_approved', 'dispatching', 'settled', 'manual_reconciliation', 'rejected', 'cancelled')`,
    ),
    check(
      'ck_withdrawal_amounts',
      sql`${t.grossAmount} > 0 AND ${t.feeAmount} >= 0 AND ${t.netAmount} > 0 AND ${t.grossAmount} = ${t.netAmount} + ${t.feeAmount}`,
    ),
    check('ck_withdrawal_net_raw_pos', sql`${t.netAmountRaw} > 0`),
    check('ck_withdrawal_dest_hash', sql`${t.destinationHash} ~ '^[0-9a-f]{64}$'`),
    check(
      'ck_withdrawal_maker_ne_checker',
      sql`${t.checkerAdminId} IS NULL OR ${t.makerAdminId} IS NULL OR ${t.checkerAdminId} <> ${t.makerAdminId}`,
    ),
  ],
);
