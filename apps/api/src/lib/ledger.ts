import { createHash } from 'node:crypto';
import { Decimal } from 'decimal.js';
import { v7 as uuidv7 } from 'uuid';
import type { PoolClient } from './db.js';
import { AppError, getPgErrorCode } from './errors.js';

export type MemberWalletType = 'member_fund' | 'member_working' | 'member_locked_escrow';
export type SystemAccountType =
  | 'sys_gateway_clearing'
  | 'sys_yield_reserve'
  | 'sys_commission_pool'
  | 'sys_fee_revenue'
  | 'sys_rounding_dust'
  | 'sys_migration_opening'
  | 'sys_unallocated_overpayment'
  | 'sys_adjustment_clearing'
  | 'sys_compounding_clearing'
  | 'sys_treasury_sweep';

export interface LedgerEntryDraft {
  accountId: string;
  direction: 'debit' | 'credit';
  amount: string; // Exact 6dp decimal string > 0
}

export function formatMoney6(value: Decimal.Value): string {
  return new Decimal(value).toDecimalPlaces(6, Decimal.ROUND_DOWN).toFixed(6);
}

export function formatMoney2(value: Decimal.Value): string {
  return new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_DOWN).toFixed(2);
}

export function computeShardKey(idempotencyKey: string): number {
  const digest = createHash('sha256').update(idempotencyKey, 'utf8').digest();
  const num = digest.readUInt32BE(0);
  return num % 32;
}

export function computeRequestHash(payload: unknown): string {
  const canonical = JSON.stringify(sortKeysDeep(payload));
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = sortKeysDeep((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

/**
 * Global Lock Hierarchy Level (1):
 * Always acquires `member_working:<userId>` advisory transaction locks in strictly
 * ascending UUID order to eliminate AB-BA deadlocks across P2P transfers, withdrawals,
 * topups, and compounding.
 */
export async function lockMemberAccountsAscending(
  client: PoolClient,
  userIds: readonly string[],
): Promise<void> {
  const uniqueSorted = Array.from(new Set(userIds)).sort();
  for (const uid of uniqueSorted) {
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `member_working:${uid}`,
    ]);
  }
}

export async function ensureMemberWallet(
  client: PoolClient,
  userId: string,
  accountType: MemberWalletType,
  currency = 'USDT',
): Promise<string> {
  const accountId = uuidv7();
  const res = await client.query<{ ensure_member_wallet: string }>(
    `SELECT public.ensure_member_wallet($1::uuid, $2::uuid, $3::text, $4::text)`,
    [accountId, userId, accountType, currency],
  );
  const walletId = res.rows[0]?.ensure_member_wallet;
  if (!walletId) {
    throw new AppError(500, 'WALLET_INIT_FAILED', `Failed to ensure ${accountType} wallet`);
  }
  return walletId;
}

export async function getSystemShardAccountId(
  client: PoolClient,
  accountType: SystemAccountType,
  idempotencyKey: string,
  currency = 'USDT',
): Promise<string> {
  const shardKey = computeShardKey(idempotencyKey);
  const res = await client.query<{ id: string }>(
    `SELECT id FROM public.ledger_accounts
     WHERE owner_type = 'system' AND account_type = $1 AND currency = $2 AND shard_key = $3`,
    [accountType, currency, shardKey],
  );
  const id = res.rows[0]?.id;
  if (!id) {
    throw new AppError(
      500,
      'SYSTEM_ACCOUNT_MISSING',
      `System account ${accountType}[${shardKey}] (${currency}) is not seeded`,
    );
  }
  return id;
}

export async function getMemberWalletBalance(
  client: PoolClient,
  userId: string,
  accountType: MemberWalletType,
  currency = 'USDT',
): Promise<string> {
  const res = await client.query<{ cached_balance: string }>(
    `SELECT cached_balance::text AS cached_balance
     FROM public.ledger_accounts
     WHERE owner_type = 'member' AND user_id = $1 AND account_type = $2 AND currency = $3`,
    [userId, accountType, currency],
  );
  return res.rows[0]?.cached_balance ?? '0.000000';
}

export interface PostLedgerTxInput {
  idempotencyKey: string;
  txType: string;
  currency?: string;
  referenceType: string;
  referenceId: string;
  commissionRunId?: string | null;
  reversesTxId?: string | null;
  adjustmentOfTxId?: string | null;
  actorType: 'member' | 'admin' | 'system';
  actorId: string | null;
  metadata?: Record<string, unknown>;
  entries: readonly LedgerEntryDraft[];
}

export async function postLedgerTx(
  client: PoolClient,
  input: PostLedgerTxInput,
): Promise<{ txId: string; applied: boolean }> {
  const currency = input.currency ?? 'USDT';
  const txId = uuidv7();
  const payloadEntries = input.entries.map((e) => ({
    entry_id: uuidv7(),
    account_id: e.accountId,
    direction: e.direction,
    amount: formatMoney6(e.amount),
  }));

  const requestHash = computeRequestHash({
    txType: input.txType,
    currency,
    referenceType: input.referenceType,
    referenceId: input.referenceId,
    entries: input.entries.map((e) => ({
      accountId: e.accountId,
      direction: e.direction,
      amount: formatMoney6(e.amount),
    })),
  });

  try {
    const res = await client.query<{ tx_id: string; applied: boolean }>(
      `SELECT tx_id, applied FROM public.post_ledger_tx(
        $1::uuid, $2::text, $3::text, $4::text, $5::text,
        $6::text, $7::text, $8::uuid, $9::uuid, $10::uuid,
        $11::text, $12::uuid, $13::jsonb, $14::jsonb
      )`,
      [
        txId,
        input.idempotencyKey,
        requestHash,
        input.txType,
        currency,
        input.referenceType,
        input.referenceId,
        input.commissionRunId ?? null,
        input.reversesTxId ?? null,
        input.adjustmentOfTxId ?? null,
        input.actorType,
        input.actorId,
        JSON.stringify(input.metadata ?? {}),
        JSON.stringify(payloadEntries),
      ],
    );
    const row = res.rows[0];
    if (!row) {
      throw new AppError(500, 'LEDGER_POST_FAILED', 'Ledger posting returned no result');
    }
    return { txId: row.tx_id, applied: row.applied };
  } catch (err) {
    const code = getPgErrorCode(err);
    if (code === 'VNT01') {
      throw new AppError(409, 'IDEMPOTENCY_PAYLOAD_MISMATCH', 'Idempotency key reused with a different payload');
    }
    if (code === 'VNT02') {
      throw new AppError(400, 'INSUFFICIENT_FUNDS', 'Insufficient wallet balance for this operation');
    }
    if (code === '40001') {
      throw new AppError(409, 'CONCURRENT_CONFLICT', 'Concurrent transaction conflict; please retry');
    }
    throw err;
  }
}

export function maskDisplayName(fullName: string): string {
  const parts = fullName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '***';
  return parts
    .map((p) => (p.length <= 1 ? `${p}***` : `${p[0]}***`))
    .join(' ');
}
