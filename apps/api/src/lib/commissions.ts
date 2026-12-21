import { Decimal } from 'decimal.js';
import { v7 as uuidv7 } from 'uuid';
import { currentUtcPeriodMonth, getPool, withTx, type PoolClient } from './db.js';
import { AppError } from './errors.js';
import {
  ensureMemberWallet,
  formatMoney6,
  getSystemShardAccountId,
  lockMemberAccountsAscending,
  postLedgerTx,
} from './ledger.js';

/**
 * Single-writer micro-batch rollup (200-500 events/tx) draining `leg_volume_events`
 * up `placement_id` adjacency into `member_leg_volume_monthly` (locks founder root ONCE per batch!).
 */
export async function processLegVolumeBatch(batchLimit = 500): Promise<number> {
  const safeLimit = Math.min(500, Math.max(1, batchLimit));
  return withTx(async (client) => {
    const res = await client.query<{ processed_count: string }>(
      `WITH RECURSIVE batch AS (
         SELECT id, beneficiary_user_id, event_type, period_month, amount
         FROM public.leg_volume_events
         WHERE processed_at IS NULL
         ORDER BY id ASC
         LIMIT $1
         FOR UPDATE
       ),
       ancestors AS (
         SELECT n.placement_id AS ancestor_id, n.position_leg, b.period_month,
                b.amount, (b.event_type = 'first_activation') AS is_first_act, 1 AS depth
         FROM batch b
         JOIN public.network_nodes n ON n.user_id = b.beneficiary_user_id
         WHERE n.placement_id IS NOT NULL AND n.position_leg IN ('left', 'right')
         UNION ALL
         SELECT n.placement_id, n.position_leg, a.period_month, a.amount, a.is_first_act, a.depth + 1
         FROM ancestors a
         JOIN public.network_nodes n ON n.user_id = a.ancestor_id
         WHERE n.placement_id IS NOT NULL AND n.position_leg IN ('left', 'right') AND a.depth < 10000
       ),
       agg AS (
         SELECT
           ancestor_id,
           period_month,
           COALESCE(SUM(amount) FILTER (WHERE position_leg = 'left'), 0) AS l_biz,
           COALESCE(SUM(amount) FILTER (WHERE position_leg = 'right'), 0) AS r_biz,
           COUNT(*) FILTER (WHERE is_first_act AND position_leg = 'left')::int AS l_act,
           COUNT(*) FILTER (WHERE is_first_act AND position_leg = 'right')::int AS r_act
         FROM ancestors
         GROUP BY ancestor_id, period_month
       ),
       upserted AS (
         INSERT INTO public.member_leg_volume_monthly (
           user_id, period_month, left_business, right_business,
           left_active_count, right_active_count, updated_at
         )
         SELECT ancestor_id, period_month, l_biz, r_biz, l_act, r_act, now()
         FROM agg
         ON CONFLICT (user_id, period_month) DO UPDATE SET
           left_business = public.member_leg_volume_monthly.left_business + EXCLUDED.left_business,
           right_business = public.member_leg_volume_monthly.right_business + EXCLUDED.right_business,
           left_active_count = public.member_leg_volume_monthly.left_active_count + EXCLUDED.left_active_count,
           right_active_count = public.member_leg_volume_monthly.right_active_count + EXCLUDED.right_active_count,
           updated_at = now()
         RETURNING user_id
       ),
       marked AS (
         UPDATE public.leg_volume_events e
         SET processed_at = now()
         FROM batch b
         WHERE e.id = b.id
         RETURNING e.id
       )
       SELECT COUNT(*)::text AS processed_count FROM marked`,
      [safeLimit],
    );
    return Number.parseInt(res.rows[0]?.processed_count ?? '0', 10);
  });
}

export interface CommissionRunResult {
  runId: string;
  runKey: string;
  runType: 'roi_income' | 'salary_income' | 'level_income';
  periodMonth: string;
  isDryRun: boolean;
  processedCount: number;
  creditedCount: number;
  lapsedCount: number;
  totalCreditedAmount: string;
}

export async function runRoiCommissions(input: {
  runKey: string;
  periodMonth?: string;
  isDryRun: boolean;
  triggeredByAdminId?: string | null;
}): Promise<CommissionRunResult> {
  const periodMonth = input.periodMonth ?? currentUtcPeriodMonth();
  const closingDate = `${periodMonth.slice(0, 7)}-11`;
  const pool = getPool();

  const runId = uuidv7();
  if (!input.isDryRun) {
    await pool.query(
      `INSERT INTO public.commission_runs (
        id, run_key, run_type, period_month, cutoff_at, is_dry_run, status, triggered_by_admin_id
      ) VALUES ($1, $2, 'roi_income', $3::date, now(), false, 'running', $4)
      ON CONFLICT (run_key) DO NOTHING`,
      [runId, input.runKey, periodMonth, input.triggeredByAdminId ?? null],
    );
  }

  const runRowRes = input.isDryRun
    ? { rows: [{ id: runId }] }
    : await pool.query<{ id: string }>(`SELECT id FROM public.commission_runs WHERE run_key = $1`, [input.runKey]);
  const effectiveRunId = runRowRes.rows[0]?.id ?? runId;

  let processedCount = 0;
  let creditedCount = 0;
  let lapsedCount = 0;
  let totalCredited = new Decimal(0);
  let cursorId: string | null = null;
  const batchSize = 500;

  try {
    while (true) {
      const subsRes: {
        rows: Array<{
          id: string;
          user_id: string;
          principal_amount: string;
          total_earned: string;
          max_earning_cap: string | null;
          accrual_remainder: string;
          plan_type: string | null;
          plan_snapshot: { yield_rate_bps?: string | number; yieldRateBps?: string | number } | null;
        }>;
      } = await pool.query(
        `SELECT s.id, s.user_id, s.principal_amount::text AS principal_amount,
                s.total_earned::text AS total_earned,
                s.max_earning_cap::text AS max_earning_cap,
                s.accrual_remainder::text AS accrual_remainder,
                p.plan_type,
                s.plan_snapshot
         FROM public.subscriptions s
         LEFT JOIN public.plans p ON p.id = s.plan_id
         WHERE s.status = 'active'
           AND s.next_accrual_on <= $1::date
           AND ($2::uuid IS NULL OR s.id > $2::uuid)
         ORDER BY s.id ASC
         LIMIT $3`,
        [closingDate, cursorId, batchSize],
      );

      if (subsRes.rows.length === 0) {
        break;
      }
      cursorId = subsRes.rows[subsRes.rows.length - 1]!.id;

      for (const sub of subsRes.rows) {
        const rawRate =
          sub.plan_snapshot?.yield_rate_bps ??
          sub.plan_snapshot?.yieldRateBps ??
          (sub.plan_type === 'zero' ? '0' : '700');
        const rateBps = new Decimal(String(rawRate));
        if (rateBps.lte(0)) {
          continue;
        }

        const idemKey = `roi:${sub.id}:${closingDate}`;
        const principal = new Decimal(sub.principal_amount);
        const remainder = new Decimal(sub.accrual_remainder);
        const exactYield = principal.mul(rateBps).div(10_000).plus(remainder);
        const earned = new Decimal(sub.total_earned);
        const cap = sub.max_earning_cap ? new Decimal(sub.max_earning_cap) : null;
        const remainingCap = cap ? Decimal.max(0, cap.minus(earned)) : exactYield;
        const cappedYield = Decimal.min(exactYield, remainingCap);
        const credit = cappedYield.toDecimalPlaces(6, Decimal.ROUND_DOWN);

        processedCount += 1;

        if (input.isDryRun) {
          if (credit.gt(0)) {
            creditedCount += 1;
            totalCredited = totalCredited.plus(credit);
          } else {
            lapsedCount += 1;
          }
          continue;
        }

        // 1 ACID transaction per subscription following strict Global Lock Hierarchy
        const outcome = await withTx(async (client: PoolClient) => {
          // Replay-first check before recomputing yield!
          const existing = await client.query<{ id: string }>(
            `SELECT id FROM public.ledger_transactions WHERE idempotency_key = $1`,
            [idemKey],
          );
          if ((existing.rowCount ?? 0) > 0) {
            return { applied: false, credit: new Decimal(0), lapsed: false };
          }

          // Level (1): advisory lock member_working
          await lockMemberAccountsAscending(client, [sub.user_id]);
          // Level (2): lock subscription row
          const lockedSubRes = await client.query<{
            principal_amount: string;
            total_earned: string;
            max_earning_cap: string | null;
            accrual_remainder: string;
            status: string;
          }>(
            `SELECT principal_amount::text, total_earned::text, max_earning_cap::text, accrual_remainder::text, status
             FROM public.subscriptions WHERE id = $1 FOR UPDATE`,
            [sub.id],
          );
          const locked = lockedSubRes.rows[0];
          if (!locked || locked.status !== 'active') {
            return { applied: false, credit: new Decimal(0), lapsed: false };
          }

          const lExact = new Decimal(locked.principal_amount)
            .mul(rateBps)
            .div(10_000)
            .plus(locked.accrual_remainder);
          const lCap = locked.max_earning_cap ? new Decimal(locked.max_earning_cap) : null;
          const lRemCap = lCap ? Decimal.max(0, lCap.minus(locked.total_earned)) : lExact;
          const lCapped = Decimal.min(lExact, lRemCap);
          const lCredit = lCapped.toDecimalPlaces(6, Decimal.ROUND_DOWN);
          const lNextRem = Decimal.max(0, lExact.minus(lCredit)).toDecimalPlaces(18, Decimal.ROUND_DOWN);

          const nextMonth = new Date(`${closingDate}T00:00:00Z`);
          nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
          const nextAccrualOn = nextMonth.toISOString().slice(0, 10);

          // Sub-micro-unit credit = 0 safe path: NEVER call post_ledger_tx with 0 amount!
          if (lCredit.eq(0)) {
            await client.query(
              `UPDATE public.subscriptions
               SET accrual_remainder = $2, next_accrual_on = $3::date, updated_at = now()
               WHERE id = $1`,
              [sub.id, lNextRem.toFixed(18), nextAccrualOn],
            );
            return { applied: false, credit: lCredit, lapsed: lCap !== null && lRemCap.eq(0) };
          }

          // Level (3): post_ledger_tx internally locks member ledger_accounts ascending
          const workingId = await ensureMemberWallet(client, sub.user_id, 'member_working', 'USDT');
          const yieldReserveId = await getSystemShardAccountId(client, 'sys_yield_reserve', idemKey, 'USDT');
          const creditStr = formatMoney6(lCredit);

          const posted = await postLedgerTx(client, {
            idempotencyKey: idemKey,
            txType: 'roi_income',
            referenceType: 'subscriptions',
            referenceId: sub.id,
            commissionRunId: effectiveRunId,
            actorType: 'system',
            actorId: input.triggeredByAdminId ?? null,
            entries: [
              { accountId: yieldReserveId, direction: 'debit', amount: creditStr },
              { accountId: workingId, direction: 'credit', amount: creditStr },
            ],
          });

          if (posted.applied) {
            const nextStatus = lCap && new Decimal(locked.total_earned).plus(lCredit).gte(lCap) ? 'capped' : 'active';
            await client.query(
              `INSERT INTO public.income_records (
                id, idempotency_key, income_type, user_id, subscription_id, commission_run_id,
                amount, status, period_month, remark, ledger_tx_id
              ) VALUES ($1, $2, 'roi_income', $3, $4, $5, $6, 'completed', $7::date, $8, $9)`,
              [
                uuidv7(),
                idemKey,
                sub.user_id,
                sub.id,
                effectiveRunId,
                creditStr,
                periodMonth,
                `ROI ${closingDate} CLOSING 11`,
                posted.txId,
              ],
            );
            await client.query(
              `UPDATE public.subscriptions
               SET total_earned = total_earned + $2,
                   accrual_remainder = $3,
                   status = $4,
                   next_accrual_on = $5::date,
                   updated_at = now()
               WHERE id = $1`,
              [sub.id, creditStr, lNextRem.toFixed(18), nextStatus, nextAccrualOn],
            );
          }

          return { applied: posted.applied, credit: lCredit, lapsed: false };
        });

        if (outcome.applied && outcome.credit.gt(0)) {
          creditedCount += 1;
          totalCredited = totalCredited.plus(outcome.credit);
        } else if (outcome.lapsed) {
          lapsedCount += 1;
        }
      }

      if (subsRes.rows.length < batchSize) {
        break;
      }
    }
  } catch (err) {
    if (!input.isDryRun) {
      const msg = err instanceof Error ? err.message : String(err);
      await pool
        .query(
          `UPDATE public.commission_runs
           SET status = 'failed', error_message = $2, processed_count = $3,
               credited_count = $4, lapsed_count = $5, total_credited_amount = $6,
               completed_at = now()
           WHERE id = $1`,
          [effectiveRunId, msg.slice(0, 1000), processedCount, creditedCount, lapsedCount, formatMoney6(totalCredited)],
        )
        .catch(() => undefined);
    }
    throw err;
  }

  const totalStr = formatMoney6(totalCredited);
  if (!input.isDryRun) {
    await pool.query(
      `UPDATE public.commission_runs
       SET status = 'completed', processed_count = $2, credited_count = $3,
           lapsed_count = $4, total_credited_amount = $5, completed_at = now()
       WHERE id = $1`,
      [effectiveRunId, processedCount, creditedCount, lapsedCount, totalStr],
    );
  }

  return {
    runId: effectiveRunId,
    runKey: input.runKey,
    runType: 'roi_income',
    periodMonth,
    isDryRun: input.isDryRun,
    processedCount,
    creditedCount,
    lapsedCount,
    totalCreditedAmount: totalStr,
  };
}

export async function runSalaryCommissions(input: {
  runKey: string;
  periodMonth?: string;
  isDryRun: boolean;
  triggeredByAdminId?: string | null;
}): Promise<CommissionRunResult> {
  const periodMonth = input.periodMonth ?? currentUtcPeriodMonth();
  const pool = getPool();

  // Salary qualification gate: refuse to run if unprocessed leg_volume_events exist!
  const unprocessedRes = await pool.query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt
     FROM public.leg_volume_events
     WHERE period_month = $1::date AND processed_at IS NULL`,
    [periodMonth],
  );
  const unprocessed = Number.parseInt(unprocessedRes.rows[0]?.cnt ?? '0', 10);
  if (unprocessed > 0) {
    throw new AppError(
      409,
      'UNPROCESSED_LEG_EVENTS',
      `Cannot run salary commissions: ${unprocessed} unprocessed leg_volume_events remain for ${periodMonth}.`,
    );
  }

  const slabsRes = await pool.query<{
    slab_code: string;
    target_business: string;
    power_cap_pct: string;
    weaker_min_pct: string;
    monthly_reward_amount: string;
  }>(
    `SELECT slab_code, target_business::text, power_cap_pct::text, weaker_min_pct::text, monthly_reward_amount::text
     FROM public.salary_slabs
     WHERE is_active = true
     ORDER BY target_business DESC`,
  );

  const volRes = await pool.query<{
    user_id: string;
    left_business: string;
    right_business: string;
  }>(
    `SELECT user_id, left_business::text, right_business::text
     FROM public.member_leg_volume_monthly
     WHERE period_month = $1::date`,
    [periodMonth],
  );

  const runId = uuidv7();
  if (!input.isDryRun) {
    await pool.query(
      `INSERT INTO public.commission_runs (
        id, run_key, run_type, period_month, cutoff_at, is_dry_run, status, triggered_by_admin_id
      ) VALUES ($1, $2, 'salary_income', $3::date, now(), false, 'running', $4)
      ON CONFLICT (run_key) DO NOTHING`,
      [runId, input.runKey, periodMonth, input.triggeredByAdminId ?? null],
    );
  }

  const runRowRes = input.isDryRun
    ? { rows: [{ id: runId }] }
    : await pool.query<{ id: string }>(`SELECT id FROM public.commission_runs WHERE run_key = $1`, [input.runKey]);
  const effectiveRunId = runRowRes.rows[0]?.id ?? runId;

  let processedCount = 0;
  let creditedCount = 0;
  let lapsedCount = 0;
  let totalCredited = new Decimal(0);

  try {
    for (const row of volRes.rows) {
      processedCount += 1;
      const left = new Decimal(row.left_business);
      const right = new Decimal(row.right_business);
      const strong = Decimal.max(left, right);
      const weak = Decimal.min(left, right);

      const matchedSlab = slabsRes.rows.find((s) => {
        const target = new Decimal(s.target_business);
        const minStrong = target.mul(s.power_cap_pct).div(100);
        const minWeak = target.mul(s.weaker_min_pct).div(100);
        return strong.gte(minStrong) && weak.gte(minWeak);
      });

      if (!matchedSlab) {
        continue;
      }

      const reward = new Decimal(matchedSlab.monthly_reward_amount);
      const rewardStr = formatMoney6(reward);
      const ratioLabel = left.gte(right) ? '70:30' : '30:70';
      const idemKey = `salary:${row.user_id}:${periodMonth}`;

      if (input.isDryRun) {
        creditedCount += 1;
        totalCredited = totalCredited.plus(reward);
        continue;
      }

      const didApply = await withTx(async (client) => {
        await lockMemberAccountsAscending(client, [row.user_id]);
        const workingId = await ensureMemberWallet(client, row.user_id, 'member_working', 'USDT');
        const poolId = await getSystemShardAccountId(client, 'sys_commission_pool', idemKey, 'USDT');

        const posted = await postLedgerTx(client, {
          idempotencyKey: idemKey,
          txType: 'salary_income',
          referenceType: 'member_leg_volume_monthly',
          referenceId: `${row.user_id}:${periodMonth}`,
          commissionRunId: effectiveRunId,
          actorType: 'system',
          actorId: input.triggeredByAdminId ?? null,
          entries: [
            { accountId: poolId, direction: 'debit', amount: rewardStr },
            { accountId: workingId, direction: 'credit', amount: rewardStr },
          ],
        });

        if (posted.applied) {
          await client.query(
            `INSERT INTO public.income_records (
              id, idempotency_key, income_type, user_id, commission_run_id,
              amount, status, period_month, remark, ledger_tx_id
            ) VALUES ($1, $2, 'salary_income', $3, $4, $5, 'completed', $6::date, $7, $8)`,
            [
              uuidv7(),
              idemKey,
              row.user_id,
              effectiveRunId,
              rewardStr,
              periodMonth,
              `SALARY INCOME ${matchedSlab.slab_code} ${ratioLabel} AS OF ${periodMonth}`,
              posted.txId,
            ],
          );
          return true;
        }
        return false;
      });

      if (didApply) {
        creditedCount += 1;
        totalCredited = totalCredited.plus(reward);
      }
    }
  } catch (err) {
    if (!input.isDryRun) {
      const msg = err instanceof Error ? err.message : String(err);
      await pool
        .query(
          `UPDATE public.commission_runs
           SET status = 'failed', error_message = $2, processed_count = $3,
               credited_count = $4, lapsed_count = $5, total_credited_amount = $6,
               completed_at = now()
           WHERE id = $1`,
          [effectiveRunId, msg.slice(0, 1000), processedCount, creditedCount, lapsedCount, formatMoney6(totalCredited)],
        )
        .catch(() => undefined);
    }
    throw err;
  }

  const totalStr = formatMoney6(totalCredited);
  if (!input.isDryRun) {
    await pool.query(
      `UPDATE public.commission_runs
       SET status = 'completed', processed_count = $2, credited_count = $3,
           lapsed_count = $4, total_credited_amount = $5, completed_at = now()
       WHERE id = $1`,
      [effectiveRunId, processedCount, creditedCount, lapsedCount, totalStr],
    );
  }

  return {
    runId: effectiveRunId,
    runKey: input.runKey,
    runType: 'salary_income',
    periodMonth,
    isDryRun: input.isDryRun,
    processedCount,
    creditedCount,
    lapsedCount,
    totalCreditedAmount: totalStr,
  };
}

export interface ReconciliationSnapshotResult {
  unbalancedTxCount: number;
  zeroSumDrift: string;
  cachedBalanceDriftCount: number;
  unprocessedLegEventsCount: number;
  totalDriftCount: number;
  treePartitionBalanced: boolean;
  networkPartition: {
    leftNodes: number;
    rightNodes: number;
    placedActiveNodes: number;
    placedInactiveNodes: number;
    rootAndUnplacedNodes: number;
    activeNodes: number;
    inactiveNodes: number;
  };
  healthy: boolean;
}

export async function runReconciliationCheck(): Promise<ReconciliationSnapshotResult> {
  const pool = getPool();
  const startedAt = new Date();
  const client = await pool.connect();

  let unbalancedTxCount = 0;
  let zeroSumDrift = '0.000000';
  let cachedBalanceDriftCount = 0;
  let unprocessedLegEventsCount = 0;
  let leftNodes = 0;
  let rightNodes = 0;
  let placedActiveNodes = 0;
  let placedInactiveNodes = 0;
  let rootAndUnplacedNodes = 0;

  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');

    const unbalancedRes = await client.query<{ cnt: string; drift_amount: string }>(
      `SELECT
         COUNT(*)::text AS cnt,
         COALESCE(SUM(ABS(debits - credits)), 0)::numeric(24,6)::text AS drift_amount
       FROM (
         SELECT
           tx.id,
           COUNT(e.id) AS entry_cnt,
           COALESCE(SUM(CASE WHEN e.direction = 'debit' THEN e.amount ELSE 0 END), 0) AS debits,
           COALESCE(SUM(CASE WHEN e.direction = 'credit' THEN e.amount ELSE 0 END), 0) AS credits
         FROM public.ledger_transactions tx
         LEFT JOIN public.ledger_entries e ON e.transaction_id = tx.id
         GROUP BY tx.id
         HAVING COUNT(e.id) < 2
             OR COALESCE(SUM(CASE WHEN e.direction = 'debit' THEN e.amount ELSE -e.amount END), 1) <> 0
       ) q`,
    );

    const driftRes = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM (
         SELECT a.id
         FROM public.ledger_accounts a
         LEFT JOIN public.ledger_entries e ON e.account_id = a.id
         WHERE a.allow_overdraft = false
         GROUP BY a.id, a.normal_balance, a.cached_balance
         HAVING a.cached_balance <> COALESCE(SUM(CASE WHEN e.direction = a.normal_balance THEN e.amount ELSE -e.amount END), 0)
       ) d`,
    );

    const unprocessedRes = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.leg_volume_events WHERE processed_at IS NULL`,
    );

    const partitionRes = await client.query<{
      left_total: string;
      right_total: string;
      placed_active_total: string;
      placed_inactive_total: string;
      root_unplaced_total: string;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE position_leg = 'left')::text AS left_total,
         COUNT(*) FILTER (WHERE position_leg = 'right')::text AS right_total,
         COUNT(*) FILTER (WHERE position_leg IN ('left', 'right') AND is_active = true)::text AS placed_active_total,
         COUNT(*) FILTER (WHERE position_leg IN ('left', 'right') AND is_active = false)::text AS placed_inactive_total,
         COUNT(*) FILTER (WHERE position_leg NOT IN ('left', 'right'))::text AS root_unplaced_total
       FROM public.network_nodes`,
    );

    await client.query('COMMIT');

    unbalancedTxCount = Number.parseInt(unbalancedRes.rows[0]?.cnt ?? '0', 10);
    zeroSumDrift = formatMoney6(unbalancedRes.rows[0]?.drift_amount ?? '0');
    cachedBalanceDriftCount = Number.parseInt(driftRes.rows[0]?.cnt ?? '0', 10);
    unprocessedLegEventsCount = Number.parseInt(unprocessedRes.rows[0]?.cnt ?? '0', 10);

    const p = partitionRes.rows[0];
    leftNodes = Number.parseInt(p?.left_total ?? '0', 10);
    rightNodes = Number.parseInt(p?.right_total ?? '0', 10);
    placedActiveNodes = Number.parseInt(p?.placed_active_total ?? '0', 10);
    placedInactiveNodes = Number.parseInt(p?.placed_inactive_total ?? '0', 10);
    rootAndUnplacedNodes = Number.parseInt(p?.root_unplaced_total ?? '0', 10);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }

  const totalDriftCount = unbalancedTxCount + cachedBalanceDriftCount;
  const treePartitionBalanced = leftNodes + rightNodes === placedActiveNodes + placedInactiveNodes;
  const healthy = totalDriftCount === 0 && treePartitionBalanced;

  const result: ReconciliationSnapshotResult = {
    unbalancedTxCount,
    zeroSumDrift,
    cachedBalanceDriftCount,
    unprocessedLegEventsCount,
    totalDriftCount,
    treePartitionBalanced,
    networkPartition: {
      leftNodes,
      rightNodes,
      placedActiveNodes,
      placedInactiveNodes,
      rootAndUnplacedNodes,
      activeNodes: placedActiveNodes,
      inactiveNodes: placedInactiveNodes,
    },
    healthy,
  };

  await pool.query(
    `INSERT INTO public.reconciliation_runs (
      id, run_type, status, drift_count, summary_json, started_at, completed_at
    ) VALUES ($1, 'full_snapshot', $2, $3, $4::jsonb, $5, now())`,
    [
      uuidv7(),
      healthy ? 'passed' : 'drift_detected',
      totalDriftCount + (treePartitionBalanced ? 0 : 1),
      JSON.stringify(result),
      startedAt.toISOString(),
    ],
  );

  return result;
}
