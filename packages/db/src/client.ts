import { createHash } from 'node:crypto';
import { Decimal } from 'decimal.js';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { EntryDirection, MemberWalletType } from './schema/ledger.js';
import * as schema from './schema/index.js';

const { Pool } = pg;

export type VantoraDatabase = NodePgDatabase<typeof schema>;
export type DbExecutor = Pick<VantoraDatabase, 'execute'>;

export interface CreateDbPoolOptions {
  max?: number;
  statementTimeoutMs?: number;
  lockTimeoutMs?: number;
  idleInTransactionTimeoutMs?: number;
  applicationName?: string;
}

export interface DbConnectionBundle {
  pool: pg.Pool;
  db: VantoraDatabase;
}

export function createDbPool(
  connectionString: string,
  options: CreateDbPoolOptions = {},
): DbConnectionBundle {
  const max = options.max ?? 15;
  const statementTimeoutMs = options.statementTimeoutMs ?? 30_000;
  const lockTimeoutMs = options.lockTimeoutMs ?? 5_000;
  const idleInTransactionTimeoutMs = options.idleInTransactionTimeoutMs ?? 15_000;

  const pool = new Pool({
    connectionString,
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: statementTimeoutMs,
    application_name: options.applicationName ?? 'vantora-app',
    options: [
      `-c lock_timeout=${lockTimeoutMs}`,
      `-c idle_in_transaction_session_timeout=${idleInTransactionTimeoutMs}`,
      '-c timezone=UTC',
    ].join(' '),
  });

  const db = drizzle(pool, { schema });
  return { pool, db };
}

/**
 * Global Lock Hierarchy Level (1):
 * Deduplicates and sorts unique user IDs in strict ascending ASCII/UUID order,
 * then acquires transaction-scoped advisory locks (`member_working:<uuid>`).
 * Eliminates 42501 privilege crashes and AB-BA deadlocks across dual P2P / ROI / withdrawal paths.
 */
export async function acquireMemberWorkingLocks(
  tx: DbExecutor,
  userIds: readonly string[],
): Promise<string[]> {
  const uniqueSorted = [...new Set(userIds.map((id) => id.trim().toLowerCase()))].sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );

  for (const userId of uniqueSorted) {
    if (!userId) {
      throw new Error('acquireMemberWorkingLocks received empty userId');
    }
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended('member_working:' || ${userId}::text, 0))`,
    );
  }

  return uniqueSorted;
}

export function getSystemShardKey(idempotencyKey: string, shardCount = 32): number {
  if (!Number.isInteger(shardCount) || shardCount < 1 || shardCount > 32) {
    throw new Error(`Invalid shardCount: ${shardCount}`);
  }
  const digest = createHash('sha256').update(idempotencyKey, 'utf8').digest();
  const value = digest.readUInt32BE(0);
  return value % shardCount;
}

export interface EnsureMemberWalletParams {
  accountId: string;
  userId: string;
  accountType: MemberWalletType;
  currency?: string;
}

const ALLOWED_MEMBER_WALLETS: ReadonlySet<string> = new Set([
  'member_fund',
  'member_working',
  'member_locked_escrow',
]);

export async function ensureMemberWallet(
  tx: DbExecutor,
  params: EnsureMemberWalletParams,
): Promise<string> {
  if (!ALLOWED_MEMBER_WALLETS.has(params.accountType)) {
    throw new Error(`Disallowed member wallet type: ${params.accountType}`);
  }
  const currency = params.currency ?? 'USDT';
  const result = await tx.execute<{ id: string }>(
    sql`SELECT public.ensure_member_wallet(
      ${params.accountId}::uuid,
      ${params.userId}::uuid,
      ${params.accountType}::text,
      ${currency}::text
    ) AS id`,
  );

  const row = result.rows[0];
  if (!row?.id) {
    throw new Error(`ensure_member_wallet returned no id for user ${params.userId}`);
  }
  return row.id;
}

export interface LedgerEntryInput {
  entryId: string;
  accountId: string;
  direction: EntryDirection;
  amount: string;
}

export interface PostLedgerTxParams {
  txId: string;
  idempotencyKey: string;
  requestHash?: string;
  txType: string;
  currency?: string;
  referenceType: string;
  referenceId: string;
  commissionRunId?: string | null;
  reversesTxId?: string | null;
  adjustmentOfTxId?: string | null;
  actorType: string;
  actorId?: string | null;
  metadata?: Record<string, unknown>;
  entries: readonly LedgerEntryInput[];
}

export interface PostLedgerTxResult {
  txId: string;
  applied: boolean;
}

function normalizeDecimalStringForHash(raw: string): string {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    return trimmed;
  }
  const d = new Decimal(trimmed);
  return d.toFixed(6);
}

/**
 * Deterministic SHA-256 hex digest of the canonical ledger posting payload.
 * Stored as TEXT CHECK (~ '^[0-9a-f]{64}$') on ledger_transactions.request_hash.
 */
export function computeLedgerRequestHash(params: Omit<PostLedgerTxParams, 'requestHash' | 'txId'>): string {
  const currency = params.currency ?? 'USDT';
  const canonicalEntries = [...params.entries]
    .map((e) => ({
      accountId: e.accountId.toLowerCase(),
      amount: normalizeDecimalStringForHash(e.amount),
      direction: e.direction,
    }))
    .sort((a, b) => {
      if (a.accountId !== b.accountId) return a.accountId < b.accountId ? -1 : 1;
      if (a.direction !== b.direction) return a.direction < b.direction ? -1 : 1;
      return a.amount < b.amount ? -1 : a.amount > b.amount ? 1 : 0;
    });

  const canonical = JSON.stringify({
    actorId: params.actorId?.toLowerCase() ?? null,
    actorType: params.actorType,
    adjustmentOfTxId: params.adjustmentOfTxId?.toLowerCase() ?? null,
    commissionRunId: params.commissionRunId?.toLowerCase() ?? null,
    currency,
    entries: canonicalEntries,
    idempotencyKey: params.idempotencyKey,
    referenceId: params.referenceId,
    referenceType: params.referenceType,
    reversesTxId: params.reversesTxId?.toLowerCase() ?? null,
    txType: params.txType,
  });

  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export async function postLedgerTx(
  tx: DbExecutor,
  params: PostLedgerTxParams,
): Promise<PostLedgerTxResult> {
  const currency = params.currency ?? 'USDT';
  const requestHash =
    params.requestHash ??
    computeLedgerRequestHash({
      idempotencyKey: params.idempotencyKey,
      txType: params.txType,
      currency,
      referenceType: params.referenceType,
      referenceId: params.referenceId,
      commissionRunId: params.commissionRunId ?? null,
      reversesTxId: params.reversesTxId ?? null,
      adjustmentOfTxId: params.adjustmentOfTxId ?? null,
      actorType: params.actorType,
      actorId: params.actorId ?? null,
      metadata: params.metadata,
      entries: params.entries,
    });

  const entriesJson = JSON.stringify(
    params.entries.map((entry) => ({
      entry_id: entry.entryId,
      account_id: entry.accountId,
      direction: entry.direction,
      amount: entry.amount,
    })),
  );

  const metadataJson = JSON.stringify(params.metadata ?? {});

  const result = await tx.execute<{ tx_id: string; applied: boolean }>(
    sql`SELECT tx_id, applied FROM public.post_ledger_tx(
      ${params.txId}::uuid,
      ${params.idempotencyKey}::text,
      ${requestHash}::text,
      ${params.txType}::text,
      ${currency}::text,
      ${params.referenceType}::text,
      ${params.referenceId}::text,
      ${params.commissionRunId ?? null}::uuid,
      ${params.reversesTxId ?? null}::uuid,
      ${params.adjustmentOfTxId ?? null}::uuid,
      ${params.actorType}::text,
      ${params.actorId ?? null}::uuid,
      ${metadataJson}::jsonb,
      ${entriesJson}::jsonb
    )`,
  );

  const row = result.rows[0];
  if (!row) {
    throw new Error(`post_ledger_tx returned no rows for key ${params.idempotencyKey}`);
  }
  return {
    txId: row.tx_id,
    applied: Boolean(row.applied),
  };
}
