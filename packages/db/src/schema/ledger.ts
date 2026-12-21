import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  jsonb,
  numeric,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { xid8 } from './custom-types.js';
import { users } from './users.js';

export const ACCOUNT_OWNER_TYPES = ['member', 'system'] as const;
export type AccountOwnerType = (typeof ACCOUNT_OWNER_TYPES)[number];

export const ACCOUNT_CLASSES = ['asset', 'liability', 'equity', 'revenue', 'expense'] as const;
export type AccountClass = (typeof ACCOUNT_CLASSES)[number];

export const NORMAL_BALANCES = ['debit', 'credit'] as const;
export type NormalBalance = (typeof NORMAL_BALANCES)[number];

export const ENTRY_DIRECTIONS = ['debit', 'credit'] as const;
export type EntryDirection = (typeof ENTRY_DIRECTIONS)[number];

export const MEMBER_WALLET_TYPES = [
  'member_fund',
  'member_working',
  'member_locked_escrow',
] as const;
export type MemberWalletType = (typeof MEMBER_WALLET_TYPES)[number];

export const SYSTEM_ACCOUNT_TYPES = [
  'sys_yield_reserve',
  'sys_commission_pool',
  'sys_gateway_clearing',
  'sys_fee_revenue',
  'sys_rounding_dust',
  'sys_migration_opening',
  'sys_unallocated_overpayment',
  'sys_adjustment_clearing',
  'sys_compounding_clearing',
  'sys_treasury_sweep',
] as const;
export type SystemAccountType = (typeof SYSTEM_ACCOUNT_TYPES)[number];

export const ledgerAccounts = pgTable(
  'ledger_accounts',
  {
    id: uuid('id').primaryKey(),
    ownerType: text('owner_type').$type<AccountOwnerType>().notNull(),
    userId: uuid('user_id').references(() => users.id),
    accountType: text('account_type').notNull(),
    accountClass: text('account_class').$type<AccountClass>().notNull(),
    normalBalance: text('normal_balance').$type<NormalBalance>().notNull(),
    shardKey: smallint('shard_key').notNull().default(0),
    currency: text('currency').notNull(),
    allowOverdraft: boolean('allow_overdraft').notNull().default(false),
    cachedBalance: numeric('cached_balance', { precision: 20, scale: 6 }).notNull().default('0'),
    lastEntrySeq: bigint('last_entry_seq', { mode: 'bigint' }).notNull().default(0n),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_ledger_accounts_id_ccy').on(t.id, t.currency),
    uniqueIndex('uq_member_wallet')
      .on(t.userId, t.accountType, t.currency)
      .where(sql`${t.ownerType} = 'member'`),
    uniqueIndex('uq_system_shard')
      .on(t.accountType, t.currency, t.shardKey)
      .where(sql`${t.ownerType} = 'system'`),
    check('ck_ledger_owner_type', sql`${t.ownerType} IN ('member', 'system')`),
    check(
      'ck_ledger_account_class',
      sql`${t.accountClass} IN ('asset', 'liability', 'equity', 'revenue', 'expense')`,
    ),
    check('ck_ledger_normal_balance', sql`${t.normalBalance} IN ('debit', 'credit')`),
    check('ck_ledger_shard_key', sql`${t.shardKey} BETWEEN 0 AND 31`),
    check(
      'ck_owner_user',
      sql`(${t.ownerType} = 'member' AND ${t.userId} IS NOT NULL AND ${t.shardKey} = 0 AND ${t.allowOverdraft} = false) OR (${t.ownerType} = 'system' AND ${t.userId} IS NULL AND ${t.allowOverdraft} = true)`,
    ),
    check('ck_no_overdraft', sql`${t.allowOverdraft} OR ${t.cachedBalance} >= 0`),
  ],
);

export const ledgerTransactions = pgTable(
  'ledger_transactions',
  {
    id: uuid('id').primaryKey(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    requestHash: text('request_hash').notNull(),
    // Managed strictly by BEFORE INSERT trigger enforce_tx_xid_current()
    txXid: xid8('tx_xid').notNull(),
    txType: text('tx_type').notNull(),
    currency: text('currency').notNull(),
    referenceType: text('reference_type').notNull(),
    referenceId: text('reference_id').notNull(),
    commissionRunId: uuid('commission_run_id'),
    reversesTxId: uuid('reverses_tx_id'),
    adjustmentOfTxId: uuid('adjustment_of_tx_id'),
    actorType: text('actor_type').notNull(),
    actorId: uuid('actor_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    postedAt: timestamp('posted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_ledger_tx_id_ccy').on(t.id, t.currency),
    foreignKey({
      name: 'fk_reverses_tx_ccy',
      columns: [t.reversesTxId, t.currency],
      foreignColumns: [t.id, t.currency],
    }),
    foreignKey({
      name: 'fk_adjustment_tx_ccy',
      columns: [t.adjustmentOfTxId, t.currency],
      foreignColumns: [t.id, t.currency],
    }),
    uniqueIndex('uq_ledger_reverses_once')
      .on(t.reversesTxId)
      .where(sql`${t.reversesTxId} IS NOT NULL`),
    index('idx_ledger_adjustment_of')
      .on(t.adjustmentOfTxId)
      .where(sql`${t.adjustmentOfTxId} IS NOT NULL`),
    index('idx_ledger_tx_ccy_xid').on(t.currency, t.txXid),
    index('idx_ledger_tx_type_posted').on(t.txType, t.postedAt),
    check('ck_ledger_tx_request_hash', sql`${t.requestHash} ~ '^[0-9a-f]{64}$'`),
    check('ck_rev_not_self', sql`${t.reversesTxId} IS NULL OR ${t.reversesTxId} <> ${t.id}`),
    check('ck_adj_not_self', sql`${t.adjustmentOfTxId} IS NULL OR ${t.adjustmentOfTxId} <> ${t.id}`),
    check(
      'ck_not_both_rev_adj',
      sql`NOT (${t.reversesTxId} IS NOT NULL AND ${t.adjustmentOfTxId} IS NOT NULL)`,
    ),
  ],
);

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: uuid('id').primaryKey(),
    transactionId: uuid('transaction_id').notNull(),
    accountId: uuid('account_id').notNull(),
    currency: text('currency').notNull(),
    direction: text('direction').$type<EntryDirection>().notNull(),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull(),
    // Monotonic per member_* account; NULL on sharded sys_*
    accountSeq: bigint('account_seq', { mode: 'bigint' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'fk_entry_tx_ccy',
      columns: [t.transactionId, t.currency],
      foreignColumns: [ledgerTransactions.id, ledgerTransactions.currency],
    }),
    foreignKey({
      name: 'fk_entry_acct_ccy',
      columns: [t.accountId, t.currency],
      foreignColumns: [ledgerAccounts.id, ledgerAccounts.currency],
    }),
    uniqueIndex('uq_ledger_account_seq')
      .on(t.accountId, t.accountSeq)
      .where(sql`${t.accountSeq} IS NOT NULL`),
    index('idx_ledger_entries_tx').on(t.transactionId),
    check('ck_ledger_entry_direction', sql`${t.direction} IN ('debit', 'credit')`),
    check('ck_ledger_entry_amount_pos', sql`${t.amount} > 0`),
  ],
);

export const glAccountSnapshots = pgTable(
  'gl_account_snapshots',
  {
    id: uuid('id').primaryKey(),
    currency: text('currency').notNull(),
    accountType: text('account_type').notNull(),
    watermarkXid: xid8('watermark_xid').notNull(),
    debitTotal: numeric('debit_total', { precision: 24, scale: 6 }).notNull().default('0'),
    creditTotal: numeric('credit_total', { precision: 24, scale: 6 }).notNull().default('0'),
    netBalance: numeric('net_balance', { precision: 24, scale: 6 }).notNull().default('0'),
    snapshotAt: timestamp('snapshot_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_gl_snapshot_ccy_type_xid').on(t.currency, t.accountType, t.watermarkXid),
    index('idx_gl_snapshot_at').on(t.snapshotAt),
  ],
);

export const ledgerAccountWatermarks = pgTable(
  'ledger_account_watermarks',
  {
    accountId: uuid('account_id')
      .primaryKey()
      .references(() => ledgerAccounts.id),
    currency: text('currency').notNull(),
    watermarkXid: xid8('watermark_xid').notNull(),
    computedBalance: numeric('computed_balance', { precision: 24, scale: 6 }).notNull().default('0'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
);
