import { createHash } from 'node:crypto';
import { Decimal } from 'decimal.js';
import { sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acquireMemberWorkingLocks,
  computeLedgerRequestHash,
  createDbPool,
  ensureMemberWallet,
  postLedgerTx,
  type DbConnectionBundle,
} from '../client.js';
import { loadDotEnv } from '../load-env.js';
import { ledgerAccounts, users } from '../schema/index.js';

loadDotEnv();

const APP_URL =
  process.env.TEST_DATABASE_APP_URL ??
  process.env.DATABASE_APP_URL ??
  'postgres://vantora_app:dev_app_pass@127.0.0.1:5432/vantora';

const MIGRATOR_URL =
  process.env.TEST_DATABASE_MIGRATOR_URL ??
  process.env.DATABASE_MIGRATOR_URL ??
  process.env.DATABASE_URL ??
  'postgres://vantora_migrator:dev_migrator_pass@127.0.0.1:5432/vantora';

const CURRENCY = 'USDT';

function pgErrorCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  if ('code' in err && typeof err.code === 'string') return err.code;
  if ('cause' in err && typeof err.cause === 'object' && err.cause !== null) {
    if ('code' in err.cause && typeof err.cause.code === 'string') {
      return err.cause.code;
    }
  }
  return undefined;
}

describe('Hardened PostgreSQL 16/17 Ledger Invariants (as vantora_app)', () => {
  let appBundle: DbConnectionBundle;
  let migratorBundle: DbConnectionBundle;

  let userAId: string;
  let userBId: string;
  let sysGatewayShardId: string;
  let walletAFundId: string;
  let walletAWorkingId: string;
  let walletBFundId: string;
  let testPrefix: string;

  beforeAll(async () => {
    appBundle = createDbPool(APP_URL, { max: 25, applicationName: 'vantora-ledger-test-app' });
    migratorBundle = createDbPool(MIGRATOR_URL, {
      max: 4,
      applicationName: 'vantora-ledger-test-migrator',
    });

    testPrefix = uuidv7().replace(/-/g, '').slice(0, 10);
    userAId = uuidv7();
    userBId = uuidv7();

    // Ensure at least one system clearing shard exists (using migrator/owner connection)
    const existingShard = await migratorBundle.db
      .select({ id: ledgerAccounts.id })
      .from(ledgerAccounts)
      .where(
        sql`${ledgerAccounts.ownerType} = 'system' AND ${ledgerAccounts.accountType} = 'sys_gateway_clearing' AND ${ledgerAccounts.currency} = ${CURRENCY} AND ${ledgerAccounts.shardKey} = 0`,
      )
      .limit(1);

    if (existingShard[0]?.id) {
      sysGatewayShardId = existingShard[0].id;
    } else {
      sysGatewayShardId = uuidv7();
      await migratorBundle.db
        .insert(ledgerAccounts)
        .values({
          id: sysGatewayShardId,
          ownerType: 'system',
          userId: null,
          accountType: 'sys_gateway_clearing',
          accountClass: 'asset',
          normalBalance: 'debit',
          shardKey: 0,
          currency: CURRENCY,
          allowOverdraft: true,
        })
        .onConflictDoNothing();
    }

    // Create two isolated test members as vantora_app (verifying normal app user DML works!)
    await appBundle.db.insert(users).values([
      {
        id: userAId,
        memberCode: `VNT_TA_${testPrefix}`.toUpperCase(),
        fullName: 'Test User Alpha',
        email: `alpha.${testPrefix}@test.invalid`,
        isEmailVerified: true,
        mustResetPassword: false,
        status: 'active',
      },
      {
        id: userBId,
        memberCode: `VNT_TB_${testPrefix}`.toUpperCase(),
        fullName: 'Test User Beta',
        email: `beta.${testPrefix}@test.invalid`,
        isEmailVerified: true,
        mustResetPassword: false,
        status: 'active',
      },
    ]);

    // Provision wallets strictly via SECURITY DEFINER ensure_member_wallet as vantora_app
    walletAFundId = await ensureMemberWallet(appBundle.db, {
      accountId: uuidv7(),
      userId: userAId,
      accountType: 'member_fund',
      currency: CURRENCY,
    });
    walletAWorkingId = await ensureMemberWallet(appBundle.db, {
      accountId: uuidv7(),
      userId: userAId,
      accountType: 'member_working',
      currency: CURRENCY,
    });
    walletBFundId = await ensureMemberWallet(appBundle.db, {
      accountId: uuidv7(),
      userId: userBId,
      accountType: 'member_fund',
      currency: CURRENCY,
    });
  });

  afterAll(async () => {
    await appBundle.pool.end();
    await migratorBundle.pool.end();
  });

  it('rejects disallowed wallet types in ensure_member_wallet (22023)', async () => {
    await expect(
      appBundle.db.execute(
        sql`SELECT public.ensure_member_wallet(${uuidv7()}::uuid, ${userAId}::uuid, 'sys_fee_revenue', ${CURRENCY})`,
      ),
    ).rejects.toSatisfy((err) => pgErrorCode(err) === '22023');
  });

  it('posts a balanced transaction, updates cached_balance & monotonic account_seq, keeps sys_* seq NULL', async () => {
    const idemKey = `test:${testPrefix}:balanced:1`;
    const txId = uuidv7();
    const res = await appBundle.db.transaction(async (tx) => {
      await acquireMemberWorkingLocks(tx, [userAId]);
      return postLedgerTx(tx, {
        txId,
        idempotencyKey: idemKey,
        txType: 'test_deposit',
        currency: CURRENCY,
        referenceType: 'test',
        referenceId: 'bal-1',
        actorType: 'system',
        entries: [
          { entryId: uuidv7(), accountId: sysGatewayShardId, direction: 'debit', amount: '100.250000' },
          { entryId: uuidv7(), accountId: walletAFundId, direction: 'credit', amount: '100.250000' },
        ],
      });
    });

    expect(res).toEqual({ txId, applied: true });

    const acctRes = await appBundle.db.execute<{ cached_balance: string; last_entry_seq: string }>(
      sql`SELECT cached_balance::text, last_entry_seq::text FROM public.ledger_accounts WHERE id = ${walletAFundId}::uuid`,
    );
    expect(acctRes.rows[0]?.cached_balance).toBe('100.250000');
    expect(acctRes.rows[0]?.last_entry_seq).toBe('1');

    const entriesRes = await appBundle.db.execute<{ account_id: string; account_seq: string | null }>(
      sql`SELECT account_id, account_seq::text FROM public.ledger_entries WHERE transaction_id = ${txId}::uuid`,
    );
    const memberEntry = entriesRes.rows.find((r) => r.account_id === walletAFundId);
    const sysEntry = entriesRes.rows.find((r) => r.account_id === sysGatewayShardId);
    expect(memberEntry?.account_seq).toBe('1');
    expect(sysEntry?.account_seq).toBeNull();
  });

  it('rejects unbalanced post_ledger_tx synchronously (22023)', async () => {
    const idemKey = `test:${testPrefix}:unbalanced:1`;
    await expect(
      postLedgerTx(appBundle.db, {
        txId: uuidv7(),
        idempotencyKey: idemKey,
        txType: 'test_bad',
        currency: CURRENCY,
        referenceType: 'test',
        referenceId: 'unbal-1',
        actorType: 'system',
        entries: [
          { entryId: uuidv7(), accountId: sysGatewayShardId, direction: 'debit', amount: '10.000000' },
          { entryId: uuidv7(), accountId: walletAFundId, direction: 'credit', amount: '9.999999' },
        ],
      }),
    ).rejects.toSatisfy((err) => pgErrorCode(err) === '22023');
  });

  it('rejects >6 decimal place amounts synchronously (zero silent rounding, 22023)', async () => {
    const idemKey = `test:${testPrefix}:gt6dp:1`;
    await expect(
      postLedgerTx(appBundle.db, {
        txId: uuidv7(),
        idempotencyKey: idemKey,
        txType: 'test_bad_scale',
        currency: CURRENCY,
        referenceType: 'test',
        referenceId: 'scale-1',
        actorType: 'system',
        entries: [
          { entryId: uuidv7(), accountId: sysGatewayShardId, direction: 'debit', amount: '1.0000001' },
          { entryId: uuidv7(), accountId: walletAFundId, direction: 'credit', amount: '1.0000001' },
        ],
      }),
    ).rejects.toSatisfy((err) => pgErrorCode(err) === '22023');
  });

  it('handles idempotency replay (applied=false) and rejects altered payload hash (VNT01)', async () => {
    const idemKey = `test:${testPrefix}:idem:1`;
    const baseEntries = [
      { entryId: uuidv7(), accountId: sysGatewayShardId, direction: 'debit' as const, amount: '25.000000' },
      { entryId: uuidv7(), accountId: walletAFundId, direction: 'credit' as const, amount: '25.000000' },
    ];
    const hash = computeLedgerRequestHash({
      idempotencyKey: idemKey,
      txType: 'test_idem',
      currency: CURRENCY,
      referenceType: 'test',
      referenceId: 'idem-1',
      actorType: 'system',
      entries: baseEntries,
    });

    const firstTxId = uuidv7();
    const first = await postLedgerTx(appBundle.db, {
      txId: firstTxId,
      idempotencyKey: idemKey,
      requestHash: hash,
      txType: 'test_idem',
      currency: CURRENCY,
      referenceType: 'test',
      referenceId: 'idem-1',
      actorType: 'system',
      entries: baseEntries,
    });
    expect(first).toEqual({ txId: firstTxId, applied: true });

    // Identical replay returns (firstTxId, false)
    const replay = await postLedgerTx(appBundle.db, {
      txId: uuidv7(),
      idempotencyKey: idemKey,
      requestHash: hash,
      txType: 'test_idem',
      currency: CURRENCY,
      referenceType: 'test',
      referenceId: 'idem-1',
      actorType: 'system',
      entries: baseEntries,
    });
    expect(replay).toEqual({ txId: firstTxId, applied: false });

    // Altered payload hash raises VNT01
    const alteredHash = createHash('sha256').update(`${hash}:tampered`).digest('hex');
    await expect(
      postLedgerTx(appBundle.db, {
        txId: uuidv7(),
        idempotencyKey: idemKey,
        requestHash: alteredHash,
        txType: 'test_idem',
        currency: CURRENCY,
        referenceType: 'test',
        referenceId: 'idem-1',
        actorType: 'system',
        entries: baseEntries,
      }),
    ).rejects.toSatisfy((err) => pgErrorCode(err) === 'VNT01');
  });

  it('rejects overdraft on member_working with VNT02', async () => {
    const idemKey = `test:${testPrefix}:overdraft:1`;
    await expect(
      postLedgerTx(appBundle.db, {
        txId: uuidv7(),
        idempotencyKey: idemKey,
        txType: 'test_overdraft',
        currency: CURRENCY,
        referenceType: 'test',
        referenceId: 'od-1',
        actorType: 'member',
        actorId: userAId,
        entries: [
          { entryId: uuidv7(), accountId: walletAWorkingId, direction: 'debit', amount: '1.000000' },
          { entryId: uuidv7(), accountId: sysGatewayShardId, direction: 'credit', amount: '1.000000' },
        ],
      }),
    ).rejects.toSatisfy((err) => pgErrorCode(err) === 'VNT02');
  });

  it('allows multi-leg same-account credit-before-debit when net delta >= 0', async () => {
    // walletAWorking starts at 0.000000: credit 50 and debit 50 in one tx (debit listed first in payload!)
    const idemKey = `test:${testPrefix}:multileg:1`;
    const res = await postLedgerTx(appBundle.db, {
      txId: uuidv7(),
      idempotencyKey: idemKey,
      txType: 'test_multileg',
      currency: CURRENCY,
      referenceType: 'test',
      referenceId: 'ml-1',
      actorType: 'system',
      entries: [
        // Deliberately place debit BEFORE credit to prove DB sorts credit-before-debit!
        { entryId: uuidv7(), accountId: walletAWorkingId, direction: 'debit', amount: '50.000000' },
        { entryId: uuidv7(), accountId: walletAWorkingId, direction: 'credit', amount: '50.000000' },
        { entryId: uuidv7(), accountId: sysGatewayShardId, direction: 'debit', amount: '50.000000' },
        { entryId: uuidv7(), accountId: walletBFundId, direction: 'credit', amount: '50.000000' },
      ],
    });
    expect(res.applied).toBe(true);

    const wRes = await appBundle.db.execute<{ cached_balance: string; last_entry_seq: string }>(
      sql`SELECT cached_balance::text, last_entry_seq::text FROM public.ledger_accounts WHERE id = ${walletAWorkingId}::uuid`,
    );
    expect(wRes.rows[0]?.cached_balance).toBe('0.000000');
    expect(wRes.rows[0]?.last_entry_seq).toBe('2');
  });

  it('blocks direct INSERT/UPDATE/DELETE on ledger_entries, ledger_transactions, ledger_accounts as vantora_app (42501)', async () => {
    await expect(
      appBundle.db.execute(
        sql`INSERT INTO public.ledger_accounts (id, owner_type, user_id, account_type, account_class, normal_balance, shard_key, currency, allow_overdraft)
            VALUES (${uuidv7()}::uuid, 'member', ${userAId}::uuid, 'member_fund', 'liability', 'credit', 0, 'BTC', false)`,
      ),
    ).rejects.toSatisfy((err) => pgErrorCode(err) === '42501');

    await expect(
      appBundle.db.execute(
        sql`UPDATE public.ledger_accounts SET cached_balance = 999999 WHERE id = ${walletAFundId}::uuid`,
      ),
    ).rejects.toSatisfy((err) => pgErrorCode(err) === '42501');

    await expect(
      appBundle.db.execute(sql`DELETE FROM public.ledger_accounts WHERE id = ${walletAFundId}::uuid`),
    ).rejects.toSatisfy((err) => pgErrorCode(err) === '42501');

    await expect(
      appBundle.db.execute(
        sql`INSERT INTO public.ledger_transactions (id, idempotency_key, request_hash, tx_type, currency, reference_type, reference_id, actor_type)
            VALUES (${uuidv7()}::uuid, 'bad', ${'0'.repeat(64)}, 'x', 'USDT', 'x', 'x', 'system')`,
      ),
    ).rejects.toSatisfy((err) => pgErrorCode(err) === '42501');

    await expect(
      appBundle.db.execute(sql`UPDATE public.ledger_transactions SET tx_type = 'tampered'`),
    ).rejects.toSatisfy((err) => pgErrorCode(err) === '42501');

    await expect(
      appBundle.db.execute(sql`DELETE FROM public.ledger_transactions`),
    ).rejects.toSatisfy((err) => pgErrorCode(err) === '42501');

    await expect(
      appBundle.db.execute(
        sql`INSERT INTO public.ledger_entries (id, transaction_id, account_id, currency, direction, amount)
            VALUES (${uuidv7()}::uuid, ${uuidv7()}::uuid, ${walletAFundId}::uuid, 'USDT', 'credit', 1)`,
      ),
    ).rejects.toSatisfy((err) => pgErrorCode(err) === '42501');

    await expect(
      appBundle.db.execute(sql`UPDATE public.ledger_entries SET amount = 9999`),
    ).rejects.toSatisfy((err) => pgErrorCode(err) === '42501');

    await expect(
      appBundle.db.execute(sql`DELETE FROM public.ledger_entries`),
    ).rejects.toSatisfy((err) => pgErrorCode(err) === '42501');

    // Direct SELECT ... FOR UPDATE on ledger_accounts must also fail with 42501!
    await expect(
      appBundle.db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT 1 FROM public.ledger_accounts WHERE id = ${walletAFundId}::uuid FOR UPDATE`,
        );
      }),
    ).rejects.toSatisfy((err) => pgErrorCode(err) === '42501');
  });

  it('completes 20 concurrent bidirectional transfers between 2 accounts with zero deadlocks & exact balance sum', async () => {
    const before = await appBundle.db.execute<{ id: string; cached_balance: string }>(
      sql`SELECT id, cached_balance::text FROM public.ledger_accounts WHERE id IN (${walletAFundId}::uuid, ${walletBFundId}::uuid)`,
    );
    const startA = new Decimal(before.rows.find((r) => r.id === walletAFundId)?.cached_balance ?? '0');
    const startB = new Decimal(before.rows.find((r) => r.id === walletBFundId)?.cached_balance ?? '0');
    const initialSum = startA.plus(startB);

    // 10 transfers A -> B ($1.00) and 10 transfers B -> A ($1.00) simultaneously!
    const jobs = Array.from({ length: 20 }, (_, i) => {
      const aToB = i % 2 === 0;
      const fromAcct = aToB ? walletAFundId : walletBFundId;
      const toAcct = aToB ? walletBFundId : walletAFundId;
      const userOrder = aToB ? [userAId, userBId] : [userBId, userAId];

      return appBundle.db.transaction(async (tx) => {
        await acquireMemberWorkingLocks(tx, userOrder);
        return postLedgerTx(tx, {
          txId: uuidv7(),
          idempotencyKey: `test:${testPrefix}:concurrent:${i}`,
          txType: 'p2p_fund_transfer',
          currency: CURRENCY,
          referenceType: 'concurrency_test',
          referenceId: String(i),
          actorType: 'member',
          actorId: aToB ? userAId : userBId,
          entries: [
            { entryId: uuidv7(), accountId: fromAcct, direction: 'debit', amount: '1.000000' },
            { entryId: uuidv7(), accountId: toAcct, direction: 'credit', amount: '1.000000' },
          ],
        });
      });
    });

    const results = await Promise.all(jobs);
    expect(results).toHaveLength(20);
    expect(results.every((r) => r.applied)).toBe(true);

    const after = await appBundle.db.execute<{ id: string; cached_balance: string }>(
      sql`SELECT id, cached_balance::text FROM public.ledger_accounts WHERE id IN (${walletAFundId}::uuid, ${walletBFundId}::uuid)`,
    );
    const endA = new Decimal(after.rows.find((r) => r.id === walletAFundId)?.cached_balance ?? '0');
    const endB = new Decimal(after.rows.find((r) => r.id === walletBFundId)?.cached_balance ?? '0');

    expect(endA.toFixed(6)).toBe(startA.toFixed(6));
    expect(endB.toFixed(6)).toBe(startB.toFixed(6));
    expect(endA.plus(endB).toFixed(6)).toBe(initialSum.toFixed(6));
  });

  it('blocks 0-entry orphan ledger_transactions via deferred trg_ledger_tx_balanced (22023)', async () => {
    const orphanTxId = uuidv7();
    const idemKey = `test:${testPrefix}:orphan:0entries`;

    await expect(
      migratorBundle.db.transaction(async (tx) => {
        await tx.execute(
          sql`INSERT INTO public.ledger_transactions (
                id, idempotency_key, request_hash, tx_type, currency,
                reference_type, reference_id, actor_type
              ) VALUES (
                ${orphanTxId}::uuid, ${idemKey}, ${'0'.repeat(64)}, 'test_orphan', ${CURRENCY},
                'test', 'orphan-0', 'system'
              )`,
        );
      }),
    ).rejects.toSatisfy((err) => pgErrorCode(err) === '22023');

    const check = await migratorBundle.db.execute<{ cnt: string }>(
      sql`SELECT COUNT(*)::text AS cnt FROM public.ledger_transactions WHERE id = ${orphanTxId}::uuid`,
    );
    expect(check.rows[0]?.cnt).toBe('0');
  });

  it('blocks mutating net_amount or destination_enc on withdrawal_requests via trg_withdrawal_core_immutable (VNT03)', async () => {
    const wdrId = uuidv7();
    const destHash = createHash('sha256').update(`test:${testPrefix}:dest`).digest('hex');

    await appBundle.db.execute(
      sql`INSERT INTO public.withdrawal_requests (
            id, user_id, idempotency_key, chain_id, currency,
            gross_amount, fee_amount, net_amount, net_amount_raw,
            destination_masked, destination_enc, destination_hash, key_version,
            status, remark, period_month
          ) VALUES (
            ${wdrId}::uuid, ${userAId}::uuid, ${`test:${testPrefix}:wdr:immut`}, 56, ${CURRENCY},
            50.000000, 0.000000, 50.000000, 50000000000000000000,
            '0x1234...5678', 'enc:original-destination', ${destHash}, 1,
            'requested', 'Initial test withdrawal', '2026-12-01'::date
          )`,
    );

    try {
      await expect(
        appBundle.db.execute(
          sql`UPDATE public.withdrawal_requests
              SET net_amount = 49.000000, gross_amount = 49.000000, net_amount_raw = 49000000000000000000
              WHERE id = ${wdrId}::uuid`,
        ),
      ).rejects.toSatisfy((err) => pgErrorCode(err) === 'VNT03');

      await expect(
        appBundle.db.execute(
          sql`UPDATE public.withdrawal_requests
              SET net_amount = 49.000000
              WHERE id = ${wdrId}::uuid`,
        ),
      ).rejects.toSatisfy((err) => pgErrorCode(err) === 'VNT03');

      await expect(
        appBundle.db.execute(
          sql`UPDATE public.withdrawal_requests
              SET destination_enc = 'enc:tampered-destination'
              WHERE id = ${wdrId}::uuid`,
        ),
      ).rejects.toSatisfy((err) => pgErrorCode(err) === 'VNT03');

      // Non-core metadata updates remain allowed
      await appBundle.db.execute(
        sql`UPDATE public.withdrawal_requests
            SET remark = 'Updated non-core remark'
            WHERE id = ${wdrId}::uuid`,
      );

      const after = await appBundle.db.execute<{
        net_amount: string;
        destination_enc: string;
        remark: string;
      }>(
        sql`SELECT net_amount::text, destination_enc, remark
            FROM public.withdrawal_requests
            WHERE id = ${wdrId}::uuid`,
      );
      expect(after.rows[0]?.net_amount).toBe('50.000000');
      expect(after.rows[0]?.destination_enc).toBe('enc:original-destination');
      expect(after.rows[0]?.remark).toBe('Updated non-core remark');
    } finally {
      await migratorBundle.db.execute(
        sql`DELETE FROM public.withdrawal_requests WHERE id = ${wdrId}::uuid`,
      );
    }
  });
});
