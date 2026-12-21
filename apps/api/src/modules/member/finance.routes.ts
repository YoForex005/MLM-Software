import { Decimal } from 'decimal.js';
import type { FastifyInstance } from 'fastify';
import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';
import { verifyTxnPassword } from '../../lib/argon2.js';
import { writeAuditLog } from '../../lib/audit.js';
import {
  BSC_CHAIN_ID,
  deriveBep20AddressFromXpub,
  deriveDevDepositAddress,
  usdtDecimalToWeiRaw,
  verifyBep20TransferQuorum,
} from '../../lib/bsc.js';
import { encryptSecret } from '../../lib/crypto-vault.js';
import { currentUtcPeriodMonth, endOfUtcMonth, getPool, withTx } from '../../lib/db.js';
import { AppError, isPgErrorCode } from '../../lib/errors.js';
import { buildExportPayload, parseExportFormat, sendExportReply } from '../../lib/export.js';
import { sha256Hex } from '../../lib/jwt.js';
import {
  ensureMemberWallet,
  formatMoney6,
  getMemberWalletBalance,
  getSystemShardAccountId,
  lockMemberAccountsAscending,
  maskDisplayName,
  postLedgerTx,
} from '../../lib/ledger.js';
import { computeOtpPayloadHash, issueOtpChallenge, verifyAndConsumeOtpChallenge } from '../../lib/otp.js';
import { deleteStoredUpload, readDecryptedUpload, sanitizeAndStoreManualSlip } from '../../lib/uploads.js';
import { requireMemberAuth } from '../../plugins/auth-guards.js';
import { getRoiCompoundingEligibility } from './portal.routes.js';
import type { AppEnv } from '../../config/env.js';
import type { PoolClient } from '../../lib/db.js';

async function getOrAssignDepositAddress(
  client: PoolClient,
  cfg: AppEnv,
  userId: string,
): Promise<{ id: string; address_eip55: string; address_lower: string }> {
  const addrRes = await client.query<{ id: string; address_eip55: string; address_lower: string }>(
    `SELECT id, address_eip55, address_lower
     FROM public.deposit_addresses WHERE user_id = $1 AND chain_id = $2`,
    [userId, BSC_CHAIN_ID],
  );
  const existing = addrRes.rows[0];
  if (existing) {
    return existing;
  }

  await client.query(`SELECT pg_advisory_xact_lock(hashtextextended('deposit_addr_idx', 0))`);
  const recheck = await client.query<{ id: string; address_eip55: string; address_lower: string }>(
    `SELECT id, address_eip55, address_lower
     FROM public.deposit_addresses WHERE user_id = $1 AND chain_id = $2`,
    [userId, BSC_CHAIN_ID],
  );
  if (recheck.rows[0]) {
    return recheck.rows[0];
  }

  const nextIdxRes = await client.query<{ next_idx: string }>(
    `SELECT COALESCE(MAX(derivation_index) + 1, 0)::text AS next_idx
     FROM public.deposit_addresses WHERE chain_id = $1`,
    [BSC_CHAIN_ID],
  );
  const nextIndex = Number.parseInt(nextIdxRes.rows[0]?.next_idx ?? '0', 10);
  const derived = cfg.BSC_XPUB
    ? deriveBep20AddressFromXpub(cfg.BSC_XPUB, nextIndex)
    : (() => {
        if (cfg.NODE_ENV === 'production') {
          throw new AppError(500, 'XPUB_NOT_CONFIGURED', 'BSC_XPUB must be configured in production.');
        }
        return deriveDevDepositAddress(userId, nextIndex);
      })();

  const depAddrId = uuidv7();
  await client.query(
    `INSERT INTO public.deposit_addresses (
      id, user_id, chain_id, derivation_index, address_lower, address_eip55, xpub_fingerprint
    ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [depAddrId, userId, BSC_CHAIN_ID, nextIndex, derived.addressLower, derived.addressEip55, derived.fingerprint],
  );
  return { id: depAddrId, address_eip55: derived.addressEip55, address_lower: derived.addressLower };
}

const topupCreateSchema = z.object({
  target_member_code: z.string().trim().min(3).max(32),
  plan_type: z.enum(['investment', 'zero']).default('investment'),
  amount: z.coerce.number().finite().min(0),
  idempotency_key: z.string().trim().min(8).max(120).optional(),
}).strict();

const usdtDepositCreateSchema = z.object({
  amount: z.coerce.number().finite().min(10).multipleOf(10),
  wallet_provider: z.enum(['metamask', 'trust_wallet', 'coinbase_wallet', 'okx_wallet', 'browser_wallet']).optional(),
}).strict();

const usdtSubmitTxSchema = z.object({
  tx_hash: z.string().trim().regex(/^0x[a-fA-F0-9]{64}$/),
}).strict();

const fundTransferSchema = z.object({
  recipient_member_code: z.string().trim().min(3).max(32),
  amount: z.coerce.number().finite().min(10).multipleOf(10),
  transaction_password: z.string().min(1).max(128),
  remark: z.string().trim().max(240).optional(),
  idempotency_key: z.string().trim().min(8).max(120).optional(),
}).strict();

const incomeTransferOtpSchema = z.object({
  recipient_member_code: z.string().trim().min(3).max(32),
  amount: z.string().trim().regex(/^\d+(\.\d{1,2})?$/),
}).strict();

const incomeTransferSchema = z.object({
  recipient_member_code: z.string().trim().min(3).max(32),
  amount: z.string().trim().regex(/^\d+(\.\d{1,2})?$/),
  otp_code: z.string().trim().regex(/^\d{6}$/),
  remark: z.string().trim().max(240).optional(),
  idempotency_key: z.string().trim().min(8).max(120).optional(),
}).strict();

const withdrawalCreateSchema = z.object({
  amount: z.coerce.number().finite().int().min(10),
  idempotency_key: z.string().trim().min(8).max(120).optional(),
}).strict();

const compoundingCreateSchema = z.object({
  income_record_id: z.string().uuid().optional(),
}).strict();

const TXN_PASSWORD_MAX_ATTEMPTS = 5;

export async function memberFinanceRoutes(app: FastifyInstance): Promise<void> {
  const cfg = app.appEnv;

  // POST /api/v1/member/topups
  app.post('/api/v1/member/topups', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const parsed = topupCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid topup request.', parsed.error.flatten());
    }
    const { target_member_code, plan_type, amount } = parsed.data;
    if (plan_type === 'zero') {
      throw new AppError(403, 'ADMIN_ONLY_PLAN', 'Zero-value activation plans are restricted to administrators.');
    }
    if (amount < 100 || amount % 100 !== 0) {
      throw new AppError(400, 'INVALID_TOPUP_AMOUNT', 'Investment topup requires minimum $100 in $100 multiples.');
    }
    const member = request.member!;
    const idemKey = parsed.data.idempotency_key ?? `topup:${uuidv7()}`;

    const created = await withTx(async (client) => {
      const targetRes = await client.query<{ id: string; member_code: string; status: string }>(
        `SELECT id, member_code, status FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
        [target_member_code],
      );
      const target = targetRes.rows[0];
      if (!target) {
        throw new AppError(404, 'TARGET_NOT_FOUND', 'Target Member ID was not found.');
      }

      // Global Lock Hierarchy Level (1)
      await lockMemberAccountsAscending(client, [member.userId, target.id]);

      const planRes = await client.query<{
        id: string;
        code: string;
        yield_rate_bps: string;
        closing_day: number;
        capping_multiplier: string | null;
        activation_fee_amount: string;
        tenure_days: number | null;
      }>(
        `SELECT id, code, yield_rate_bps::text AS yield_rate_bps, closing_day,
                capping_multiplier::text AS capping_multiplier,
                activation_fee_amount::text AS activation_fee_amount,
                tenure_days
         FROM public.plans
         WHERE plan_type = $1 AND status = 'active'
         ORDER BY version DESC
         LIMIT 1`,
        [plan_type],
      );
      const plan = planRes.rows[0];
      if (!plan) {
        throw new AppError(400, 'PLAN_UNAVAILABLE', `No active ${plan_type} plan is configured.`);
      }

      const prevTopupRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.topups WHERE target_user_id = $1 AND status = 'completed'`,
        [target.id],
      );
      const isFirstTopup = Number.parseInt(prevTopupRes.rows[0]?.cnt ?? '0', 10) === 0;
      const activationFee = isFirstTopup ? new Decimal(plan.activation_fee_amount) : new Decimal(0);
      const topupAmt = new Decimal(amount);
      const totalDebit = topupAmt.plus(activationFee);

      const topupId = uuidv7();
      const subscriptionId = uuidv7();
      let fundingTxId: string | null = null;

      if (totalDebit.gt(0)) {
        const payerFundId = await ensureMemberWallet(client, member.userId, 'member_fund', 'USDT');
        const entries: Array<{ accountId: string; direction: 'debit' | 'credit'; amount: string }> = [
          { accountId: payerFundId, direction: 'debit', amount: formatMoney6(totalDebit) },
        ];
        if (topupAmt.gt(0)) {
          const commissionPoolId = await getSystemShardAccountId(client, 'sys_commission_pool', idemKey, 'USDT');
          entries.push({ accountId: commissionPoolId, direction: 'credit', amount: formatMoney6(topupAmt) });
        }
        if (activationFee.gt(0)) {
          const feeRevId = await getSystemShardAccountId(client, 'sys_fee_revenue', idemKey, 'USDT');
          entries.push({ accountId: feeRevId, direction: 'credit', amount: formatMoney6(activationFee) });
        }

        const posted = await postLedgerTx(client, {
          idempotencyKey: idemKey,
          txType: 'topup_activation',
          referenceType: 'topups',
          referenceId: topupId,
          actorType: 'member',
          actorId: member.userId,
          metadata: { targetMemberCode: target.member_code, planType: plan_type },
          entries,
        });
        fundingTxId = posted.txId;
      }

      try {
        await client.query(
          `INSERT INTO public.topups (
            id, idempotency_key, funded_by_user_id, target_user_id, plan_id,
            topup_type, amount, activation_fee, currency, payment_type,
            status, remark, funding_tx_id, subscription_id
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'USDT', 'fund_wallet', 'completed', $9, $10, $11)`,
          [
            topupId,
            idemKey,
            member.userId,
            target.id,
            plan.id,
            plan_type,
            formatMoney6(topupAmt),
            formatMoney6(activationFee),
            `Member topup for ${target.member_code}`,
            fundingTxId,
            subscriptionId,
          ],
        );
      } catch (err) {
        if (isPgErrorCode(err, '23505')) {
          throw new AppError(409, 'PENDING_TOPUP_EXISTS', 'A pending topup already exists for this member.');
        }
        throw err;
      }

      const maxCap = plan.capping_multiplier
        ? formatMoney6(topupAmt.mul(plan.capping_multiplier))
        : null;
      const now = new Date();
      const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, plan.closing_day));
      const nextAccrualOn = nextMonth.toISOString().slice(0, 10);

      await client.query(
        `INSERT INTO public.subscriptions (
          id, user_id, topup_id, plan_id, currency, principal_amount,
          total_earned, max_earning_cap, accrual_remainder, next_accrual_on,
          plan_snapshot, funding_tx_id, status
        ) VALUES ($1, $2, $3, $4, 'USDT', $5, 0, $6, 0, $7::date, $8::jsonb, $9, 'active')`,
        [
          subscriptionId,
          target.id,
          topupId,
          plan.id,
          formatMoney6(topupAmt),
          maxCap,
          nextAccrualOn,
          JSON.stringify(plan),
          fundingTxId,
        ],
      );

      // Mark target active & emit idempotent leg_volume_events
      await client.query(
        `UPDATE public.users SET activated_at = COALESCE(activated_at, now()), updated_at = now() WHERE id = $1`,
        [target.id],
      );
      await client.query(
        `UPDATE public.network_nodes SET is_active = true, activated_at = COALESCE(activated_at, now()), updated_at = now() WHERE user_id = $1`,
        [target.id],
      );

      const periodMonth = currentUtcPeriodMonth(now);
      await client.query(
        `INSERT INTO public.leg_volume_events (id, topup_id, beneficiary_user_id, event_type, period_month, amount)
         VALUES ($1, $2, $3, 'volume', $4::date, $5)
         ON CONFLICT (topup_id, event_type) DO NOTHING`,
        [uuidv7(), topupId, target.id, periodMonth, formatMoney6(topupAmt)],
      );
      if (isFirstTopup) {
        await client.query(
          `INSERT INTO public.leg_volume_events (id, topup_id, beneficiary_user_id, event_type, period_month, amount)
           VALUES ($1, $2, $3, 'first_activation', $4::date, 0)
           ON CONFLICT (topup_id, event_type) DO NOTHING`,
          [uuidv7(), topupId, target.id, periodMonth],
        );
      }

      await writeAuditLog(client, {
        actorType: 'member',
        actorId: member.userId,
        action: 'member.topup_created',
        targetType: 'topups',
        targetId: topupId,
        ipAddr: request.ip,
        metadata: { targetMemberCode: target.member_code, amount: formatMoney6(topupAmt), planType: plan_type },
      });

      return { topupId, subscriptionId, fundingTxId, targetMemberCode: target.member_code, amount: formatMoney6(topupAmt), activationFee: formatMoney6(activationFee) };
    });

    return reply.code(201).send({ topup: created });
  });

  // GET /api/v1/member/topups (supports ?meta=1 for activation form limits + balance, ?export=csv|xlsx|pdf)
  app.get('/api/v1/member/topups', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const member = request.member!;
    const pool = getPool();

    if (String(q.meta ?? '') === '1') {
      const client = await pool.connect();
      try {
        const [fundWalletBalance, planRes] = await Promise.all([
          getMemberWalletBalance(client, member.userId, 'member_fund', 'USDT'),
          client.query<{ min_amount: string; step_amount: string; activation_fee_amount: string }>(
            `SELECT min_amount::text, step_amount::text, activation_fee_amount::text
             FROM public.plans WHERE plan_type = 'investment' AND status = 'active'
             ORDER BY version DESC LIMIT 1`,
          ),
        ]);
        const p = planRes.rows[0];
        return {
          fundWalletBalance,
          activationFeeAmount: p?.activation_fee_amount ?? '0.000000',
          minAmount: p?.min_amount ?? '100.000000',
          stepAmount: p?.step_amount ?? '100.000000',
          impersonating: member.isImpersonating,
        };
      } finally {
        client.release();
      }
    }

    const page = Math.max(1, Number.parseInt(String(q.page ?? '1'), 10) || 1);
    const perPage = Math.min(250, Math.max(1, Number.parseInt(String(q.perPage ?? '25'), 10) || 25));
    const offset = (page - 1) * perPage;
    const search = typeof q.search === 'string' && q.search.trim() ? `%${q.search.trim()}%` : null;
    const exportFmt = parseExportFormat(q.export);
    const limit = exportFmt ? 5000 : perPage;
    const effOffset = exportFmt ? 0 : offset;

    const [res, countRes] = await Promise.all([
      pool.query<{
        id: string;
        created_at: string;
        member_code: string;
        full_name: string;
        topup_type: string;
        amount: string;
        activation_fee: string;
        status: string;
      }>(
        `SELECT t.id, t.created_at, u.member_code, u.full_name,
                t.topup_type, t.amount::text AS amount, t.activation_fee::text AS activation_fee, t.status
         FROM public.topups t
         JOIN public.users u ON u.id = t.target_user_id
         WHERE (t.funded_by_user_id = $1 OR t.target_user_id = $1)
           AND ($2::text IS NULL OR u.member_code ILIKE $2 OR u.full_name ILIKE $2)
         ORDER BY t.created_at DESC
         LIMIT $3 OFFSET $4`,
        [member.userId, search, limit, effOffset],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM public.topups t
         JOIN public.users u ON u.id = t.target_user_id
         WHERE (t.funded_by_user_id = $1 OR t.target_user_id = $1)
           AND ($2::text IS NULL OR u.member_code ILIKE $2 OR u.full_name ILIKE $2)`,
        [member.userId, search],
      ),
    ]);

    if (exportFmt) {
      const headers = ['Date UTC', 'User ID', 'Name', 'Plan Type', 'Amount', 'Activation Fee', 'Status'];
      const matrix = res.rows.map((r) => [
        r.created_at, r.member_code, r.full_name, r.topup_type, r.amount, r.activation_fee, r.status,
      ]);
      const file = await buildExportPayload(exportFmt, 'vantora-topups', 'Topup History Report', headers, matrix);
      return sendExportReply(reply, file);
    }

    const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);
    const items = res.rows.map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      userCode: r.member_code,
      userName: r.full_name,
      amount: r.amount,
      planType: r.topup_type,
      activationFee: r.activation_fee,
      status: r.status,
    }));
    return { items, total, page, perPage, rows: res.rows };
  });

  // POST /api/v1/member/deposits/manual (multipart 5 MB JPG/JPEG/PNG/WEBP/PDF)
  app.post('/api/v1/member/deposits/manual', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    if (!request.isMultipart()) {
      throw new AppError(400, 'MULTIPART_REQUIRED', 'Submit manual fund request as multipart/form-data.');
    }

    let amountRaw = '';
    let txId = '';
    let remark = '';
    let fileBuffer: Buffer | null = null;

    for await (const part of request.parts()) {
      if (part.type === 'file') {
        fileBuffer = await part.toBuffer();
      } else {
        const val = String(part.value ?? '').trim();
        if (part.fieldname === 'amount') amountRaw = val;
        if (part.fieldname === 'transaction_id' || part.fieldname === 'reference_tx_hash') txId = val.toLowerCase();
        if (part.fieldname === 'remark') remark = val;
      }
    }

    const amount = Number(amountRaw);
    if (!Number.isFinite(amount) || amount < 100 || amount % 10 !== 0) {
      throw new AppError(400, 'INVALID_AMOUNT', 'Manual deposit requires minimum $100 in $10 multiples.');
    }
    if (!txId || txId.length < 4) {
      throw new AppError(400, 'TRANSACTION_ID_REQUIRED', 'Transaction reference ID is required.');
    }
    if (!fileBuffer) {
      throw new AppError(400, 'SLIP_REQUIRED', 'Payment slip file (JPG/PNG/WEBP/PDF <= 5 MB) is required.');
    }

    const stored = await sanitizeAndStoreManualSlip(cfg, fileBuffer);
    const reqId = uuidv7();
    const idemKey = `manual_dep:${request.member!.userId}:${txId}`;

    try {
      await withTx(async (client) => {
        await client.query(
          `INSERT INTO public.manual_fund_requests (
            id, user_id, idempotency_key, rail, amount, reference_tx_hash,
            slip_object_key, slip_key_version, status, remark
          ) VALUES ($1, $2, $3, 'manual_bep20', $4, $5, $6, $7, 'pending', $8)`,
          [
            reqId,
            request.member!.userId,
            idemKey,
            formatMoney6(amount),
            txId,
            stored.objectKey,
            stored.keyVersionNum,
            remark.slice(0, 300) || null,
          ],
        );
        await writeAuditLog(client, {
          actorType: 'member',
          actorId: request.member!.userId,
          action: 'member.manual_deposit_submitted',
          targetType: 'manual_fund_requests',
          targetId: reqId,
          ipAddr: request.ip,
          metadata: { amount: formatMoney6(amount), txId },
        });
      });
    } catch (err) {
      await deleteStoredUpload(cfg, stored.objectKey).catch(() => undefined);
      if (isPgErrorCode(err, '23505')) {
        throw new AppError(409, 'DUPLICATE_REFERENCE', 'This transaction ID was already submitted.');
      }
      throw err;
    }

    return reply.code(201).send({
      id: reqId,
      amount: formatMoney6(amount),
      referenceTxHash: txId,
      status: 'pending',
    });
  });

  // GET /api/v1/member/deposits/manual
  app.get('/api/v1/member/deposits/manual', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const page = Math.max(1, Number.parseInt(String(q.page ?? '1'), 10) || 1);
    const perPage = Math.min(250, Math.max(1, Number.parseInt(String(q.perPage ?? '25'), 10) || 25));
    const offset = (page - 1) * perPage;
    const search = typeof q.search === 'string' && q.search.trim() ? `%${q.search.trim()}%` : null;
    const exportFmt = parseExportFormat(q.export);
    const limit = exportFmt ? 5000 : perPage;
    const effOffset = exportFmt ? 0 : offset;
    const pool = getPool();

    const [res, countRes, recvRes] = await Promise.all([
      pool.query<{
        id: string;
        created_at: string;
        amount: string;
        reference_tx_hash: string;
        slip_object_key: string | null;
        status: string;
        remark: string | null;
        action_at: string | null;
      }>(
        `SELECT id, created_at, amount::text AS amount, reference_tx_hash, slip_object_key, status, remark, action_at
         FROM public.manual_fund_requests
         WHERE user_id = $1
           AND ($2::text IS NULL OR reference_tx_hash ILIKE $2)
         ORDER BY created_at DESC
         LIMIT $3 OFFSET $4`,
        [request.member!.userId, search, limit, effOffset],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM public.manual_fund_requests
         WHERE user_id = $1 AND ($2::text IS NULL OR reference_tx_hash ILIKE $2)`,
        [request.member!.userId, search],
      ),
      pool.query<{ token: string; address_eip55: string; label: string | null }>(
        `SELECT token, address_eip55, label
         FROM public.admin_receiver_addresses
         WHERE is_active = true
         ORDER BY created_at DESC
         LIMIT 1`,
      ),
    ]);

    if (exportFmt) {
      const headers = ['Date UTC', 'Amount', 'Transaction ID', 'Status', 'Remark', 'Action UTC'];
      const matrix = res.rows.map((r) => [
        r.created_at, r.amount, r.reference_tx_hash, r.status, r.remark ?? '', r.action_at ?? '',
      ]);
      const file = await buildExportPayload(exportFmt, 'vantora-manual-deposits', 'Manual Deposit Requests', headers, matrix);
      return sendExportReply(reply, file);
    }

    const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);
    const items = res.rows.map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      amount: r.amount,
      transactionId: r.reference_tx_hash,
      slipUrl: r.slip_object_key ? `/api/v1/member/deposits/manual/${r.id}/slip` : null,
      remark: r.remark,
      status: r.status,
    }));
    const recv = recvRes.rows[0];
    return {
      items,
      total,
      page,
      perPage,
      receiverDetail: recv
        ? {
            ticker: recv.token,
            network: 'BEP20 (BSC)',
            address: recv.address_eip55,
            note: recv.label ?? undefined,
          }
        : null,
      rows: res.rows,
    };
  });

  // GET /api/v1/member/deposits/manual/:id/slip (owner-scoped decrypted slip proxy)
  app.get('/api/v1/member/deposits/manual/:id/slip', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const res = await getPool().query<{ slip_object_key: string | null }>(
      `SELECT slip_object_key FROM public.manual_fund_requests WHERE id = $1 AND user_id = $2`,
      [id, request.member!.userId],
    );
    const key = res.rows[0]?.slip_object_key;
    if (!key) throw new AppError(404, 'SLIP_NOT_FOUND', 'Slip file not found.');
    const file = await readDecryptedUpload(cfg, key);
    reply
      .header('Content-Type', file.mimeType)
      .header('Content-Disposition', `attachment; filename="slip-${id}.${file.isPdf ? 'pdf' : 'webp'}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, no-store');
    if (file.isPdf) reply.header('Content-Security-Policy', 'sandbox');
    return reply.send(file.buffer);
  });

  // POST /api/v1/member/deposits/usdt (assigns/returns BIP-44 static deposit address!)
  app.post('/api/v1/member/deposits/usdt', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const parsed = usdtDepositCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'USDT deposit requires minimum $10 in $10 multiples.');
    }
    const member = request.member!;
    const expectedAmount = formatMoney6(parsed.data.amount);
    const expectedAmountRaw = usdtDecimalToWeiRaw(expectedAmount);

    const intent = await withTx(async (client) => {
      const depAddr = await getOrAssignDepositAddress(client, cfg, member.userId);

      const intentId = uuidv7();
      const status = parsed.data.wallet_provider ? 'opened' : 'created';
      const ins = await client.query<{ expires_at: string; created_at: string }>(
        `INSERT INTO public.usdt_deposit_intents (
          id, user_id, deposit_address_id, chain_id, expected_amount, expected_amount_raw,
          wallet_provider, token_hint, status, expires_at
        ) VALUES ($1, $2, $3, $4, $5, $6::numeric, $7, 'USDT-BEP20', $8, now() + interval '10 minutes')
        RETURNING expires_at, created_at`,
        [
          intentId,
          member.userId,
          depAddr.id,
          BSC_CHAIN_ID,
          expectedAmount,
          expectedAmountRaw,
          parsed.data.wallet_provider ?? null,
          status,
        ],
      );

      return {
        id: intentId,
        depositAddress: depAddr.address_eip55,
        chainId: BSC_CHAIN_ID,
        tokenContract: cfg.BSC_USDT_CONTRACT,
        expectedAmount,
        expectedAmountRaw,
        status,
        createdAt: ins.rows[0]!.created_at,
        expiresAt: ins.rows[0]!.expires_at,
      };
    });

    return reply.code(201).send({ intent });
  });

  // POST /api/v1/member/deposits/usdt/:id/submit-tx
  app.post('/api/v1/member/deposits/usdt/:id/submit-tx', { preHandler: [requireMemberAuth] }, async (request) => {
    const { id } = request.params as { id: string };
    const parsed = usdtSubmitTxSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Valid 0x transaction hash required.');
    }
    const txHashLower = parsed.data.tx_hash.toLowerCase();

    const updated = await withTx(async (client) => {
      const res = await client.query<{
        id: string;
        status: string;
        address_lower: string;
        expected_amount: string;
        expected_amount_raw: string;
      }>(
        `SELECT i.id, i.status, da.address_lower,
                i.expected_amount::text AS expected_amount,
                i.expected_amount_raw::text AS expected_amount_raw
         FROM public.usdt_deposit_intents i
         JOIN public.deposit_addresses da ON da.id = i.deposit_address_id
         WHERE i.id = $1 AND i.user_id = $2
         FOR UPDATE`,
        [id, request.member!.userId],
      );
      const intent = res.rows[0];
      if (!intent) throw new AppError(404, 'INTENT_NOT_FOUND', 'Deposit intent not found.');
      if (intent.status === 'credited') {
        return { id: intent.id, status: 'credited', txHash: txHashLower };
      }
      if (!['created', 'opened', 'tx_submitted'].includes(intent.status)) {
        throw new AppError(400, 'INTENT_CLOSED', `Cannot submit tx in state '${intent.status}'.`);
      }

      try {
        await client.query(
          `UPDATE public.usdt_deposit_intents
           SET tx_hash = $2, status = 'tx_submitted', confirming_since = COALESCE(confirming_since, now()), updated_at = now()
           WHERE id = $1`,
          [intent.id, txHashLower],
        );
      } catch (err) {
        if (isPgErrorCode(err, '23505')) {
          throw new AppError(409, 'TX_HASH_ALREADY_USED', 'This transaction hash is already linked to another deposit.');
        }
        throw err;
      }

      // Attempt immediate finalized quorum check if RPCs are configured
      const quorum = await verifyBep20TransferQuorum(cfg, txHashLower, intent.address_lower);
      if (quorum.status === 'mismatch') {
        await client.query(
          `UPDATE public.usdt_deposit_intents SET status = 'failed', mismatch_detail = 'RPC quorum mismatch', updated_at = now() WHERE id = $1`,
          [intent.id],
        );
        return { id: intent.id, status: 'failed', txHash: txHashLower };
      }

      if (quorum.status === 'verified') {
        const expectedRaw = BigInt(intent.expected_amount_raw);
        if (quorum.transfer.amountRaw < expectedRaw) {
          await client.query(
            `UPDATE public.usdt_deposit_intents
             SET status = 'rejected', received_amount_raw = $2::numeric,
                 mismatch_detail = 'Underpaid BEP20 USDT amount', updated_at = now()
             WHERE id = $1`,
            [intent.id, quorum.transfer.amountRaw.toString()],
          );
          return { id: intent.id, status: 'rejected', txHash: txHashLower };
        }

        const eventId = uuidv7();
        await client.query(
          `INSERT INTO public.onchain_transfer_events (
            id, chain_id, block_number, block_hash, tx_hash, log_index,
            token_contract, from_addr, to_addr, amount_raw, matched_kind, matched_id, finalized_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::numeric, 'usdt_deposit', $11, $12)
          ON CONFLICT (chain_id, tx_hash, log_index) DO NOTHING`,
          [
            eventId,
            quorum.transfer.chainId,
            quorum.transfer.blockNumber.toString(),
            quorum.transfer.blockHash,
            quorum.transfer.txHash,
            quorum.transfer.logIndex,
            quorum.transfer.tokenContract,
            quorum.transfer.fromAddr,
            quorum.transfer.toAddr,
            quorum.transfer.amountRaw.toString(),
            intent.id,
            quorum.transfer.finalizedAt.toISOString(),
          ],
        );

        await lockMemberAccountsAscending(client, [request.member!.userId]);
        const idemKey = `usdt_dep:${intent.id}`;
        const fundWalletId = await ensureMemberWallet(client, request.member!.userId, 'member_fund', 'USDT');
        const clearingId = await getSystemShardAccountId(client, 'sys_gateway_clearing', idemKey, 'USDT');
        const posted = await postLedgerTx(client, {
          idempotencyKey: idemKey,
          txType: 'usdt_deposit_credit',
          referenceType: 'usdt_deposit_intents',
          referenceId: intent.id,
          actorType: 'system',
          actorId: null,
          metadata: { txHash: txHashLower, logIndex: quorum.transfer.logIndex },
          entries: [
            { accountId: clearingId, direction: 'debit', amount: intent.expected_amount },
            { accountId: fundWalletId, direction: 'credit', amount: intent.expected_amount },
          ],
        });

        await client.query(
          `UPDATE public.usdt_deposit_intents
           SET status = 'credited', onchain_event_id = (SELECT id FROM public.onchain_transfer_events WHERE chain_id = $2 AND tx_hash = $3 AND log_index = $4),
               received_amount_raw = $5::numeric, ledger_tx_id = $6, updated_at = now()
           WHERE id = $1`,
          [intent.id, BSC_CHAIN_ID, txHashLower, quorum.transfer.logIndex, quorum.transfer.amountRaw.toString(), posted.txId],
        );
        return { id: intent.id, status: 'credited', txHash: txHashLower, ledgerTxId: posted.txId };
      }

      return { id: intent.id, status: 'tx_submitted', txHash: txHashLower };
    });

    return { intent: updated };
  });

  // GET /api/v1/member/deposits/usdt
  app.get('/api/v1/member/deposits/usdt', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const page = Math.max(1, Number.parseInt(String(q.page ?? '1'), 10) || 1);
    const perPage = Math.min(250, Math.max(1, Number.parseInt(String(q.perPage ?? '25'), 10) || 25));
    const offset = (page - 1) * perPage;
    const statusFilter = typeof q.status === 'string' && q.status.trim() ? q.status.trim() : null;
    const exportFmt = parseExportFormat(q.export);
    const limit = exportFmt ? 5000 : perPage;
    const effOffset = exportFmt ? 0 : offset;
    const pool = getPool();

    const canAutoAssign = Boolean(cfg.BSC_XPUB) || cfg.NODE_ENV !== 'production';
    const assignedAddr = canAutoAssign
      ? await withTx(async (client) => getOrAssignDepositAddress(client, cfg, request.member!.userId))
      : null;

    const [addrRes, kpiRes, res, countRes] = await Promise.all([
      pool.query<{ address_eip55: string }>(
        `SELECT address_eip55 FROM public.deposit_addresses WHERE user_id = $1 AND chain_id = $2 LIMIT 1`,
        [request.member!.userId, BSC_CHAIN_ID],
      ),
      pool.query<{
        total_requests: string;
        total_requested: string;
        credited: string;
        failures: string;
      }>(
        `SELECT
           COUNT(*)::text AS total_requests,
           COALESCE(SUM(expected_amount), 0)::text AS total_requested,
           COALESCE(SUM(expected_amount) FILTER (WHERE status = 'credited'), 0)::text AS credited,
           COUNT(*) FILTER (WHERE status IN ('failed', 'expired', 'rejected'))::text AS failures
         FROM public.usdt_deposit_intents
         WHERE user_id = $1`,
        [request.member!.userId],
      ),
      pool.query<{
        id: string;
        created_at: string;
        expected_amount: string;
        wallet_provider: string | null;
        token_hint: string | null;
        tx_hash: string | null;
        status: string;
        mismatch_detail: string | null;
        expires_at: string;
        deposit_address: string;
        updated_at: string;
      }>(
        `SELECT i.id, i.created_at, i.expected_amount::text AS expected_amount,
                i.wallet_provider, i.token_hint, i.tx_hash, i.status,
                i.mismatch_detail, i.expires_at, i.updated_at, da.address_eip55 AS deposit_address
         FROM public.usdt_deposit_intents i
         JOIN public.deposit_addresses da ON da.id = i.deposit_address_id
         WHERE i.user_id = $1
           AND ($2::text IS NULL OR i.status = $2::text)
         ORDER BY i.created_at DESC
         LIMIT $3 OFFSET $4`,
        [request.member!.userId, statusFilter, limit, effOffset],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.usdt_deposit_intents
         WHERE user_id = $1 AND ($2::text IS NULL OR status = $2::text)`,
        [request.member!.userId, statusFilter],
      ),
    ]);

    if (exportFmt) {
      const headers = ['Date UTC', 'Expected Amount', 'Wallet Provider', 'Deposit Address', 'Tx Hash', 'Status', 'Detail'];
      const matrix = res.rows.map((r) => [
        r.created_at, r.expected_amount, r.wallet_provider ?? 'browser_wallet', r.deposit_address, r.tx_hash ?? '', r.status, r.mismatch_detail ?? '',
      ]);
      const file = await buildExportPayload(exportFmt, 'vantora-usdt-deposits', 'USDT BEP20 Deposit History', headers, matrix);
      return sendExportReply(reply, file);
    }

    const items = res.rows.map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      expectedAmount: r.expected_amount,
      walletProvider: r.wallet_provider ?? 'browser_wallet',
      depositAddress: r.deposit_address,
      txHash: r.tx_hash,
      status: r.status,
      mismatchDetail: r.mismatch_detail,
      confirmedAt: r.status === 'confirmed' || r.status === 'credited' ? r.updated_at : null,
    }));
    const activeIntent =
      items.find((i) => ['created', 'opened', 'tx_submitted'].includes(i.status)) ?? null;
    const k = kpiRes.rows[0];
    const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);

    return {
      depositAddress: assignedAddr?.address_eip55 ?? addrRes.rows[0]?.address_eip55 ?? '',
      qrDataUrl: null,
      kpis: {
        totalRequests: Number.parseInt(k?.total_requests ?? '0', 10),
        totalRequested: k?.total_requested ?? '0.000000',
        credited: k?.credited ?? '0.000000',
        failures: Number.parseInt(k?.failures ?? '0', 10),
      },
      activeIntent,
      items,
      total,
      page,
      perPage,
      rows: res.rows,
    };
  });

  // GET /api/v1/member/transfers/lookup-recipient (15/min, masked name R*** S***)
  app.get(
    '/api/v1/member/transfers/lookup-recipient',
    { preHandler: [requireMemberAuth], config: { rateLimit: { max: 15, timeWindow: '1 minute' } } },
    async (request) => {
      const q = request.query as Record<string, unknown>;
      const rawCode =
        typeof q.member_code === 'string' && q.member_code.trim()
          ? q.member_code.trim()
          : typeof q.userCode === 'string' && q.userCode.trim()
            ? q.userCode.trim()
            : '';
      if (!rawCode || rawCode.length < 3) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Recipient Member ID is required.');
      }
      const res = await getPool().query<{ id: string; member_code: string; full_name: string; status: string }>(
        `SELECT id, member_code, full_name, status FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
        [rawCode],
      );
      const user = res.rows[0];
      if (!user || user.status === 'suspended' || user.status === 'closed') {
        throw new AppError(404, 'RECIPIENT_NOT_FOUND', 'Recipient not found.');
      }
      const topupCheck = await getPool().query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.topups WHERE target_user_id = $1 AND status = 'completed'`,
        [user.id],
      );
      const maskedName = maskDisplayName(user.full_name);
      const isFirstTopup = Number.parseInt(topupCheck.rows[0]?.cnt ?? '0', 10) === 0;
      return {
        userCode: user.member_code,
        memberCode: user.member_code,
        maskedName,
        isFirstTopup,
        recipient: {
          memberCode: user.member_code,
          maskedName,
        },
      };
    },
  );

  // POST /api/v1/member/transfers/fund (Txn password w/ 5-attempt DB lockout + ascending dual advisory lock!)
  app.post('/api/v1/member/transfers/fund', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const parsed = fundTransferSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid fund transfer request.', parsed.error.flatten());
    }
    const { recipient_member_code, amount, transaction_password, remark } = parsed.data;
    const member = request.member!;

    const senderCheck = await getPool().query<{
      transaction_password_hash: string | null;
      transaction_password_failed_attempts: number;
      transaction_password_locked_until: string | null;
    }>(
      `SELECT transaction_password_hash, transaction_password_failed_attempts, transaction_password_locked_until
       FROM public.users WHERE id = $1`,
      [member.userId],
    );
    const sec = senderCheck.rows[0];
    if (!sec?.transaction_password_hash) {
      throw new AppError(400, 'TXN_PASSWORD_NOT_SET', 'Set your Transaction Password before transferring funds.');
    }
    if (sec.transaction_password_locked_until && new Date(sec.transaction_password_locked_until).getTime() > Date.now()) {
      throw new AppError(423, 'TXN_PASSWORD_LOCKED', 'Transaction Password is temporarily locked after failed attempts.');
    }

    const pwdOk = await verifyTxnPassword(sec.transaction_password_hash, transaction_password);
    if (!pwdOk) {
      await getPool().query(
        `UPDATE public.users
         SET transaction_password_failed_attempts = transaction_password_failed_attempts + 1,
             transaction_password_locked_until = CASE
               WHEN transaction_password_failed_attempts + 1 >= $2 THEN now() + interval '30 minutes'
               ELSE transaction_password_locked_until
             END,
             updated_at = now()
         WHERE id = $1`,
        [member.userId, TXN_PASSWORD_MAX_ATTEMPTS],
      );
      throw new AppError(401, 'INVALID_TXN_PASSWORD', 'Transaction Password is incorrect.');
    }

    const idemKey = parsed.data.idempotency_key ?? `fund_p2p:${uuidv7()}`;
    const amtStr = formatMoney6(amount);

    const transfer = await withTx(async (client) => {
      await client.query(
        `UPDATE public.users
         SET transaction_password_failed_attempts = 0, transaction_password_locked_until = NULL
         WHERE id = $1`,
        [member.userId],
      );

      const recRes = await client.query<{ id: string; member_code: string; status: string }>(
        `SELECT id, member_code, status FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
        [recipient_member_code],
      );
      const recipient = recRes.rows[0];
      if (!recipient || recipient.status === 'suspended' || recipient.status === 'closed') {
        throw new AppError(404, 'RECIPIENT_NOT_FOUND', 'Recipient account not found or unavailable.');
      }
      if (recipient.id === member.userId) {
        throw new AppError(400, 'SELF_TRANSFER_FORBIDDEN', 'Cannot transfer funds to your own account.');
      }

      // Global Lock Hierarchy Level (1) — ascending user UUIDs!
      await lockMemberAccountsAscending(client, [member.userId, recipient.id]);

      const senderWalletId = await ensureMemberWallet(client, member.userId, 'member_fund', 'USDT');
      const recipientWalletId = await ensureMemberWallet(client, recipient.id, 'member_fund', 'USDT');
      const transferId = uuidv7();

      const posted = await postLedgerTx(client, {
        idempotencyKey: idemKey,
        txType: 'fund_p2p_transfer',
        referenceType: 'fund_transfers',
        referenceId: transferId,
        actorType: 'member',
        actorId: member.userId,
        metadata: { recipientMemberCode: recipient.member_code },
        entries: [
          { accountId: senderWalletId, direction: 'debit', amount: amtStr },
          { accountId: recipientWalletId, direction: 'credit', amount: amtStr },
        ],
      });

      await client.query(
        `INSERT INTO public.fund_transfers (
          id, idempotency_key, sender_id, recipient_id, gross_amount, fee_amount, net_amount,
          currency, status, remark, ledger_tx_id
        ) VALUES ($1, $2, $3, $4, $5, 0, $5, 'USDT', 'completed', $6, $7)`,
        [transferId, idemKey, member.userId, recipient.id, amtStr, remark ?? null, posted.txId],
      );

      return { id: transferId, recipientMemberCode: recipient.member_code, amount: amtStr, ledgerTxId: posted.txId };
    });

    return reply.code(201).send({ transfer });
  });

  // GET /api/v1/member/transfers/fund?direction=sent|received
  app.get('/api/v1/member/transfers/fund', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const direction = q.direction === 'received' ? 'received' : 'sent';
    const page = Math.max(1, Number.parseInt(String(q.page ?? '1'), 10) || 1);
    const perPage = Math.min(250, Math.max(1, Number.parseInt(String(q.perPage ?? '25'), 10) || 25));
    const offset = (page - 1) * perPage;
    const exportFmt = parseExportFormat(q.export);
    const limit = exportFmt ? 5000 : perPage;
    const effOffset = exportFmt ? 0 : offset;
    const whereClause = direction === 'received' ? 'ft.recipient_id = $1' : 'ft.sender_id = $1';
    const pool = getPool();
    const client = await pool.connect();
    try {
      const [fundWalletBalance, res, countRes] = await Promise.all([
        getMemberWalletBalance(client, request.member!.userId, 'member_fund', 'USDT'),
        client.query<{
          id: string;
          created_at: string;
          sender_code: string;
          sender_name: string;
          recipient_code: string;
          recipient_name: string;
          amount: string;
          status: string;
          remark: string | null;
          reference: string;
        }>(
          `SELECT ft.id, ft.created_at, s.member_code AS sender_code, s.full_name AS sender_name,
                  r.member_code AS recipient_code, r.full_name AS recipient_name,
                  ft.gross_amount::text AS amount, ft.status, ft.remark, ft.idempotency_key AS reference
           FROM public.fund_transfers ft
           JOIN public.users s ON s.id = ft.sender_id
           JOIN public.users r ON r.id = ft.recipient_id
           WHERE ${whereClause}
           ORDER BY ft.created_at DESC
           LIMIT $2 OFFSET $3`,
          [request.member!.userId, limit, effOffset],
        ),
        client.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM public.fund_transfers ft WHERE ${whereClause}`, [
          request.member!.userId,
        ]),
      ]);
      if (exportFmt) {
        const headers = ['Date UTC', 'Direction', 'Counterparty ID', 'Counterparty Name', 'Amount', 'Reference', 'Status', 'Remark'];
        const matrix = res.rows.map((r) => [
          r.created_at,
          direction,
          direction === 'received' ? r.sender_code : r.recipient_code,
          direction === 'received' ? r.sender_name : r.recipient_name,
          r.amount,
          r.reference,
          r.status,
          r.remark ?? '',
        ]);
        const file = await buildExportPayload(exportFmt, `vantora-fund-transfers-${direction}`, `Fund Transfers (${direction})`, headers, matrix);
        return sendExportReply(reply, file);
      }
      const items = res.rows.map((r) => ({
        id: r.id,
        createdAt: r.created_at,
        counterpartyCode: direction === 'received' ? r.sender_code : r.recipient_code,
        counterpartyName: direction === 'received' ? r.sender_name : r.recipient_name,
        amount: r.amount,
        reference: r.reference,
        status: r.status,
      }));
      const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);
      return { direction, fundWalletBalance, impersonating: request.member!.isImpersonating, items, total, page, perPage, rows: res.rows };
    } finally {
      client.release();
    }
  });

  // POST /api/v1/member/transfers/income/request-otp
  app.post(
    '/api/v1/member/transfers/income/request-otp',
    { preHandler: [requireMemberAuth], config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (request) => {
      const parsed = incomeTransferOtpSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Valid recipient and amount required.');
      }
      const amtDec = new Decimal(parsed.data.amount);
      if (amtDec.lt('0.01') || amtDec.gt('10000000')) {
        throw new AppError(400, 'INVALID_AMOUNT', 'Income transfer must be between $0.01 and $10,000,000.');
      }
      const member = request.member!;
      await withTx(async (client) => {
        const userRes = await client.query<{ email: string | null }>(
          `SELECT email FROM public.users WHERE id = $1`,
          [member.userId],
        );
        const email = userRes.rows[0]?.email;
        if (!email) throw new AppError(400, 'EMAIL_REQUIRED', 'Registered email required for OTP.');

        const recRes = await client.query<{ id: string }>(
          `SELECT id FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
          [parsed.data.recipient_member_code],
        );
        if (!recRes.rows[0]) throw new AppError(404, 'RECIPIENT_NOT_FOUND', 'Recipient not found.');

        await issueOtpChallenge(client, cfg, request.log, {
          userId: member.userId,
          purpose: 'income_transfer',
          destination: email,
          payloadHash: computeOtpPayloadHash([
            member.userId,
            'income_transfer',
            parsed.data.recipient_member_code.toUpperCase(),
            formatMoney6(amtDec),
          ]),
        });
      });

      return { ok: true, message: 'Transfer verification OTP sent.' };
    },
  );

  // POST /api/v1/member/transfers/income (HMAC Email OTP + 5-min same-recipient cooldown + ascending lock)
  app.post(
    '/api/v1/member/transfers/income',
    { preHandler: [requireMemberAuth], config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
    const parsed = incomeTransferSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid income transfer payload.');
    }
    const amtDec = new Decimal(parsed.data.amount);
    if (amtDec.lt('0.01') || amtDec.gt('10000000')) {
      throw new AppError(400, 'INVALID_AMOUNT', 'Income transfer must be between $0.01 and $10,000,000.');
    }
    const amtStr = formatMoney6(amtDec);
    const member = request.member!;
    const idemKey = parsed.data.idempotency_key ?? `inc_p2p:${uuidv7()}`;

    const transfer = await withTx(async (client) => {
      const recRes = await client.query<{ id: string; member_code: string; status: string }>(
        `SELECT id, member_code, status FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
        [parsed.data.recipient_member_code],
      );
      const recipient = recRes.rows[0];
      if (!recipient || recipient.status === 'suspended' || recipient.status === 'closed') {
        throw new AppError(404, 'RECIPIENT_NOT_FOUND', 'Recipient account not found.');
      }
      if (recipient.id === member.userId) {
        throw new AppError(400, 'SELF_TRANSFER_FORBIDDEN', 'Cannot transfer income to yourself.');
      }

      const otpRes = await verifyAndConsumeOtpChallenge(client, cfg, {
        userId: member.userId,
        purpose: 'income_transfer',
        payloadHash: computeOtpPayloadHash([
          member.userId,
          'income_transfer',
          recipient.member_code.toUpperCase(),
          amtStr,
        ]),
        code: parsed.data.otp_code,
      });
      if (!otpRes.ok) {
        throw new AppError(
          400,
          otpRes.reason === 'LOCKED_OR_EXPIRED' ? 'OTP_LOCKED' : 'OTP_INVALID',
          'Income transfer OTP invalid, expired, or locked.',
        );
      }

      // Global Lock Hierarchy Level (1) — ascending user UUIDs!
      await lockMemberAccountsAscending(client, [member.userId, recipient.id]);

      // 5-minute same-recipient cooldown enforced under sender lock
      const cooldownRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM public.income_transfers
         WHERE sender_id = $1 AND recipient_id = $2
           AND created_at > now() - interval '5 minutes'`,
        [member.userId, recipient.id],
      );
      if (Number.parseInt(cooldownRes.rows[0]?.cnt ?? '0', 10) > 0) {
        throw new AppError(429, 'COOLDOWN_ACTIVE', 'Wait 5 minutes before sending again to the same recipient.');
      }

      const senderWalletId = await ensureMemberWallet(client, member.userId, 'member_working', 'USDT');
      const recipientWalletId = await ensureMemberWallet(client, recipient.id, 'member_working', 'USDT');
      const transferId = uuidv7();

      const posted = await postLedgerTx(client, {
        idempotencyKey: idemKey,
        txType: 'income_p2p_transfer',
        referenceType: 'income_transfers',
        referenceId: transferId,
        actorType: 'member',
        actorId: member.userId,
        metadata: { recipientMemberCode: recipient.member_code },
        entries: [
          { accountId: senderWalletId, direction: 'debit', amount: amtStr },
          { accountId: recipientWalletId, direction: 'credit', amount: amtStr },
        ],
      });

      const balanceAfter = await getMemberWalletBalance(client, member.userId, 'member_working', 'USDT');
      await client.query(
        `INSERT INTO public.income_transfers (
          id, idempotency_key, sender_id, recipient_id, to_account_type,
          gross_amount, fee_amount, net_amount, currency, balance_after_sender,
          otp_challenge_id, status, remark, ledger_tx_id
        ) VALUES ($1, $2, $3, $4, 'member_working', $5, 0, $5, 'USDT', $6, $7, 'completed', $8, $9)`,
        [
          transferId,
          idemKey,
          member.userId,
          recipient.id,
          amtStr,
          balanceAfter,
          otpRes.challengeId,
          parsed.data.remark ?? null,
          posted.txId,
        ],
      );

      return { id: transferId, recipientMemberCode: recipient.member_code, amount: amtStr, balanceAfter, ledgerTxId: posted.txId };
    });

    return reply.code(201).send({ transfer });
  });

  // GET /api/v1/member/transfers/income
  app.get('/api/v1/member/transfers/income', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const direction = q.direction === 'received' ? 'received' : 'sent';
    const page = Math.max(1, Number.parseInt(String(q.page ?? '1'), 10) || 1);
    const perPage = Math.min(250, Math.max(1, Number.parseInt(String(q.perPage ?? '25'), 10) || 25));
    const offset = (page - 1) * perPage;
    const exportFmt = parseExportFormat(q.export);
    const limit = exportFmt ? 5000 : perPage;
    const effOffset = exportFmt ? 0 : offset;
    const whereClause = direction === 'received' ? 'it.recipient_id = $1' : 'it.sender_id = $1';
    const client = await getPool().connect();
    try {
      const [workingWalletBalance, res, countRes] = await Promise.all([
        getMemberWalletBalance(client, request.member!.userId, 'member_working', 'USDT'),
        client.query<{
          id: string;
          created_at: string;
          sender_code: string;
          sender_name: string;
          recipient_code: string;
          recipient_name: string;
          amount: string;
          balance_after_sender: string | null;
          status: string;
          remark: string | null;
          reference: string;
        }>(
          `SELECT it.id, it.created_at, s.member_code AS sender_code, s.full_name AS sender_name,
                  r.member_code AS recipient_code, r.full_name AS recipient_name,
                  it.gross_amount::text AS amount, it.balance_after_sender::text AS balance_after_sender,
                  it.status, it.remark, it.idempotency_key AS reference
           FROM public.income_transfers it
           JOIN public.users s ON s.id = it.sender_id
           JOIN public.users r ON r.id = it.recipient_id
           WHERE ${whereClause}
           ORDER BY it.created_at DESC
           LIMIT $2 OFFSET $3`,
          [request.member!.userId, limit, effOffset],
        ),
        client.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM public.income_transfers it WHERE ${whereClause}`, [
          request.member!.userId,
        ]),
      ]);
      if (exportFmt) {
        const headers = ['Date UTC', 'Direction', 'Counterparty ID', 'Counterparty Name', 'Amount', 'Balance After', 'Reference', 'Status', 'Remark'];
        const matrix = res.rows.map((r) => [
          r.created_at,
          direction,
          direction === 'received' ? r.sender_code : r.recipient_code,
          direction === 'received' ? r.sender_name : r.recipient_name,
          r.amount,
          r.balance_after_sender ?? '',
          r.reference,
          r.status,
          r.remark ?? '',
        ]);
        const file = await buildExportPayload(exportFmt, `vantora-income-transfers-${direction}`, `Income Transfers (${direction})`, headers, matrix);
        return sendExportReply(reply, file);
      }
      const items = res.rows.map((r) => ({
        id: r.id,
        createdAt: r.created_at,
        counterpartyCode: direction === 'received' ? r.sender_code : r.recipient_code,
        counterpartyName: direction === 'received' ? r.sender_name : r.recipient_name,
        amount: r.amount,
        balanceAfterTransfer: r.balance_after_sender,
        reference: r.reference,
        status: r.status,
      }));
      const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);
      return { direction, workingWalletBalance, impersonating: request.member!.isImpersonating, items, total, page, perPage, rows: res.rows };
    } finally {
      client.release();
    }
  });

  // GET /api/v1/member/withdrawals/eligibility
  app.get('/api/v1/member/withdrawals/eligibility', { preHandler: [requireMemberAuth] }, async (request) => {
    const member = request.member!;
    const pool = getPool();
    const client = await pool.connect();
    try {
      const workingBalance = await getMemberWalletBalance(client, member.userId, 'member_working', 'USDT');
      const addrRes = await client.query<{ address_eip55: string; cooldown_until: string }>(
        `SELECT address_eip55, cooldown_until
         FROM public.member_payout_addresses
         WHERE user_id = $1 AND chain_id = 56 AND token = 'USDT' AND is_active = true`,
        [member.userId],
      );
      const userRes = await client.query<{ withdrawal_cooldown_until: string | null; status: string }>(
        `SELECT withdrawal_cooldown_until, status FROM public.users WHERE id = $1`,
        [member.userId],
      );
      const feeRes = await client.query<{ value_json: unknown }>(
        `SELECT value_json FROM public.system_settings WHERE key = 'default_withdrawal_fee_pct'`,
      );
      const addr = addrRes.rows[0] ?? null;
      const addrCooldown = addr ? new Date(addr.cooldown_until).getTime() > Date.now() : false;
      const userCooldown = userRes.rows[0]?.withdrawal_cooldown_until
        ? new Date(userRes.rows[0].withdrawal_cooldown_until).getTime() > Date.now()
        : false;
      const compounding = await getRoiCompoundingEligibility(member.userId);
      const windowEndsMs = compounding.windowEndsAt ? new Date(compounding.windowEndsAt).getTime() : 0;
      const windowDaysRemaining = windowEndsMs > Date.now() ? Math.ceil((windowEndsMs - Date.now()) / 86_400_000) : 0;
      const windowProgressPct = Math.max(0, Math.min(100, Math.round(((5 - windowDaysRemaining) / 5) * 100)));

      const compoundedCountRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM public.roi_compounding_requests
         WHERE user_id = $1 AND period_month = $2::date AND status = 'completed'`,
        [member.userId, compounding.periodMonth],
      );
      const alreadyCompounded = Number.parseInt(compoundedCountRes.rows[0]?.cnt ?? '0', 10) > 0;

      return {
        workingBalance,
        workingWalletBalance: workingBalance,
        feePct: String(feeRes.rows[0]?.value_json ?? '0'),
        payoutAddress: addr?.address_eip55 ?? null,
        cooldownActive: addrCooldown || userCooldown,
        cooldownUntil: addr?.cooldown_until ?? userRes.rows[0]?.withdrawal_cooldown_until ?? null,
        frozen: userRes.rows[0]?.status === 'frozen_withdrawals',
        hasSameMonthWithdrawal: compounding.hasSameMonthWithdrawal,
        impersonating: member.isImpersonating,
        compounding: {
          ...compounding,
          windowDaysRemaining,
          windowProgressPct,
          alreadyCompounded,
        },
      };
    } finally {
      client.release();
    }
  });

  // POST /api/v1/member/withdrawals (escrow DR member_working -> CR member_locked_escrow)
  app.post('/api/v1/member/withdrawals', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const parsed = withdrawalCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Withdrawal requires integer amount >= $10.');
    }
    const member = request.member!;
    const grossDec = new Decimal(parsed.data.amount);
    const wdrId = uuidv7();
    const idemKey = parsed.data.idempotency_key ?? `wdr_hold:${wdrId}`;

    const created = await withTx(async (client) => {
      await lockMemberAccountsAscending(client, [member.userId]);

      const userRes = await client.query<{ status: string; withdrawal_cooldown_until: string | null }>(
        `SELECT status, withdrawal_cooldown_until FROM public.users WHERE id = $1`,
        [member.userId],
      );
      if (userRes.rows[0]?.status === 'frozen_withdrawals') {
        throw new AppError(403, 'WITHDRAWALS_FROZEN', 'Withdrawals are temporarily frozen on this account.');
      }
      if (
        userRes.rows[0]?.withdrawal_cooldown_until &&
        new Date(userRes.rows[0].withdrawal_cooldown_until).getTime() > Date.now()
      ) {
        throw new AppError(429, 'COOLDOWN_ACTIVE', 'Security cooldown is active; retry after cooldown expires.');
      }

      const addrRes = await client.query<{ address_lower: string; address_eip55: string; cooldown_until: string }>(
        `SELECT address_lower, address_eip55, cooldown_until
         FROM public.member_payout_addresses
         WHERE user_id = $1 AND chain_id = 56 AND token = 'USDT' AND is_active = true`,
        [member.userId],
      );
      const payoutAddr = addrRes.rows[0];
      if (!payoutAddr) {
        throw new AppError(400, 'PAYOUT_ADDRESS_REQUIRED', 'Bind an OTP-verified USDT BEP20 address first.');
      }
      if (new Date(payoutAddr.cooldown_until).getTime() > Date.now()) {
        throw new AppError(429, 'COOLDOWN_ACTIVE', '48h payout address binding cooldown is active.');
      }

      const feeRes = await client.query<{ value_json: unknown }>(
        `SELECT value_json FROM public.system_settings WHERE key = 'default_withdrawal_fee_pct'`,
      );
      const feePct = new Decimal(String(feeRes.rows[0]?.value_json ?? '0'));
      const feeDec = grossDec.mul(feePct).div(100).toDecimalPlaces(6, Decimal.ROUND_DOWN);
      const netDec = grossDec.minus(feeDec);
      const grossStr = formatMoney6(grossDec);
      const feeStr = formatMoney6(feeDec);
      const netStr = formatMoney6(netDec);
      const netRaw = usdtDecimalToWeiRaw(netStr);

      const workingId = await ensureMemberWallet(client, member.userId, 'member_working', 'USDT');
      const escrowId = await ensureMemberWallet(client, member.userId, 'member_locked_escrow', 'USDT');

      const hold = await postLedgerTx(client, {
        idempotencyKey: idemKey,
        txType: 'withdrawal_escrow_hold',
        referenceType: 'withdrawal_requests',
        referenceId: wdrId,
        actorType: 'member',
        actorId: member.userId,
        entries: [
          { accountId: workingId, direction: 'debit', amount: grossStr },
          { accountId: escrowId, direction: 'credit', amount: grossStr },
        ],
      });

      const encryptedDest = encryptSecret(cfg, payoutAddr.address_lower);
      const maskedDest = `${payoutAddr.address_eip55.slice(0, 6)}...${payoutAddr.address_eip55.slice(-4)}`;
      const destHash = sha256Hex(payoutAddr.address_lower);
      const periodMonth = currentUtcPeriodMonth();

      await client.query(
        `INSERT INTO public.withdrawal_requests (
          id, user_id, idempotency_key, chain_id, currency,
          gross_amount, fee_amount, net_amount, net_amount_raw,
          destination_masked, destination_enc, destination_hash, key_version,
          status, remark, period_month, hold_ledger_tx_id
        ) VALUES ($1, $2, $3, 56, 'USDT', $4, $5, $6, $7::numeric, $8, $9, $10, $11, 'requested', 'Income withdrawal', $12::date, $13)`,
        [
          wdrId,
          member.userId,
          idemKey,
          grossStr,
          feeStr,
          netStr,
          netRaw,
          maskedDest,
          encryptedDest.ciphertext,
          destHash,
          encryptedDest.keyVersionNum,
          periodMonth,
          hold.txId,
        ],
      );

      await writeAuditLog(client, {
        actorType: 'member',
        actorId: member.userId,
        action: 'member.withdrawal_requested',
        targetType: 'withdrawal_requests',
        targetId: wdrId,
        ipAddr: request.ip,
        metadata: { grossAmount: grossStr, netAmount: netStr, destinationMasked: maskedDest },
      });

      return { id: wdrId, grossAmount: grossStr, feeAmount: feeStr, netAmount: netStr, destinationMasked: maskedDest, status: 'requested' };
    });

    return reply.code(201).send({ withdrawal: created });
  });

  // POST /api/v1/member/compounding (5-day UTC window & zero same-month withdrawals!)
  app.post('/api/v1/member/compounding', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const parsed = compoundingCreateSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid compounding payload.');
    }
    const member = request.member!;
    const periodMonth = currentUtcPeriodMonth();

    const compounded = await withTx(async (client) => {
      // Global Lock Hierarchy Level (1) — serializes against concurrent withdrawal submit!
      await lockMemberAccountsAscending(client, [member.userId]);

      const wdrRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM public.withdrawal_requests
         WHERE user_id = $1 AND period_month = $2::date AND status NOT IN ('rejected', 'cancelled')`,
        [member.userId, periodMonth],
      );
      if (Number.parseInt(wdrRes.rows[0]?.cnt ?? '0', 10) > 0) {
        throw new AppError(
          409,
          'COMPOUNDING_BLOCKED_BY_WITHDRAWAL',
          'ROI compounding is disabled because a withdrawal exists in the same calendar month.',
        );
      }

      const settingsRes = await client.query<{ value_json: unknown }>(
        `SELECT value_json FROM public.system_settings WHERE key = 'compounding_window_days'`,
      );
      const windowDays = Math.max(1, Number(settingsRes.rows[0]?.value_json ?? 5) || 5);

      const roiRes = await client.query<{
        id: string;
        amount: string;
        period_month: string;
        credited_at: string;
        principal_amount: string | null;
      }>(
        `SELECT r.id, r.amount::text AS amount, r.period_month::text AS period_month,
                r.credited_at, s.principal_amount::text AS principal_amount
         FROM public.income_records r
         LEFT JOIN public.subscriptions s ON s.id = r.subscription_id
         LEFT JOIN public.roi_compounding_requests c ON c.income_record_id = r.id
         WHERE r.user_id = $1
           AND r.income_type = 'roi_income'
           AND r.status = 'completed'
           AND r.period_month = $2::date
           AND ($3::uuid IS NULL OR r.id = $3::uuid)
           AND c.id IS NULL
         ORDER BY r.credited_at DESC
         LIMIT 1`,
        [member.userId, periodMonth, parsed.data.income_record_id ?? null],
      );
      const roi = roiRes.rows[0];
      if (!roi) {
        throw new AppError(404, 'NO_AVAILABLE_ROI', 'No eligible ROI credit available for compounding.');
      }
      const windowEnds = new Date(new Date(roi.credited_at).getTime() + windowDays * 24 * 60 * 60 * 1000);
      if (Date.now() > windowEnds.getTime()) {
        throw new AppError(400, 'COMPOUNDING_WINDOW_CLOSED', `The ${windowDays}-day compounding window has closed.`);
      }

      const compId = uuidv7();
      const idemKey = `compound:${roi.id}`;
      const workingId = await ensureMemberWallet(client, member.userId, 'member_working', 'USDT');
      const clearingId = await getSystemShardAccountId(client, 'sys_compounding_clearing', idemKey, 'USDT');
      const posted = await postLedgerTx(client, {
        idempotencyKey: idemKey,
        txType: 'roi_compounding',
        referenceType: 'roi_compounding_requests',
        referenceId: compId,
        actorType: 'member',
        actorId: member.userId,
        entries: [
          { accountId: workingId, direction: 'debit', amount: roi.amount },
          { accountId: clearingId, direction: 'credit', amount: roi.amount },
        ],
      });

      const periodEnd = endOfUtcMonth(roi.period_month);
      await client.query(
        `INSERT INTO public.roi_compounding_requests (
          id, idempotency_key, user_id, income_record_id, period_month, period_end,
          original_topup_amount, roi_available_amount, compounded_amount,
          status, remark, ledger_tx_id
        ) VALUES ($1, $2, $3, $4, $5::date, $6::date, $7, $8, $8, 'completed', $9, $10)`,
        [
          compId,
          idemKey,
          member.userId,
          roi.id,
          roi.period_month,
          periodEnd,
          roi.principal_amount ?? '0.000000',
          roi.amount,
          `ROI transferred to compounding for period ${roi.period_month.slice(0, 7)}`,
          posted.txId,
        ],
      );

      // Provision an active compounding subscription so compounded ROI earns yield!
      const invPlanRes = await client.query<{
        id: string;
        code: string;
        yield_rate_bps: string;
        closing_day: number;
        capping_multiplier: string | null;
        activation_fee_amount: string;
        tenure_days: number | null;
      }>(
        `SELECT id, code, yield_rate_bps::text AS yield_rate_bps, closing_day,
                capping_multiplier::text AS capping_multiplier,
                activation_fee_amount::text AS activation_fee_amount,
                tenure_days
         FROM public.plans
         WHERE plan_type = 'investment' AND status = 'active'
         ORDER BY version DESC
         LIMIT 1`,
      );
      const invPlan = invPlanRes.rows[0];
      if (!invPlan) {
        throw new AppError(400, 'PLAN_UNAVAILABLE', 'No active investment plan configured for compounding.');
      }

      const compTopupId = uuidv7();
      const compSubId = uuidv7();
      const roiDec = new Decimal(roi.amount);
      const compCap = invPlan.capping_multiplier
        ? formatMoney6(roiDec.mul(invPlan.capping_multiplier))
        : null;
      const now = new Date();
      const nextAccrualOn = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, invPlan.closing_day))
        .toISOString()
        .slice(0, 10);

      // Use topup_type='zero' so ck_topups_amount_rule accepts arbitrary compounded ROI amounts (< $100 or fractional);
      // plan_id & plan_snapshot reference the active investment plan so ROI accrues cleanly, with zero fake leg BV.
      await client.query(
        `INSERT INTO public.topups (
          id, idempotency_key, funded_by_user_id, target_user_id, plan_id,
          topup_type, amount, activation_fee, currency, payment_type,
          status, remark, funding_tx_id, subscription_id
        ) VALUES ($1, $2, $3, $3, $4, 'zero', $5, 0, 'USDT', 'compounding', 'completed', $6, $7, $8)`,
        [
          compTopupId,
          `compound_topup:${compId}`,
          member.userId,
          invPlan.id,
          formatMoney6(roiDec),
          `Compounded ROI for period ${roi.period_month.slice(0, 7)}`,
          posted.txId,
          compSubId,
        ],
      );

      await client.query(
        `INSERT INTO public.subscriptions (
          id, user_id, topup_id, plan_id, currency, principal_amount,
          total_earned, max_earning_cap, accrual_remainder, next_accrual_on,
          plan_snapshot, funding_tx_id, status
        ) VALUES ($1, $2, $3, $4, 'USDT', $5, 0, $6, 0, $7::date, $8::jsonb, $9, 'active')`,
        [
          compSubId,
          member.userId,
          compTopupId,
          invPlan.id,
          formatMoney6(roiDec),
          compCap,
          nextAccrualOn,
          JSON.stringify(invPlan),
          posted.txId,
        ],
      );

      return { id: compId, subscriptionId: compSubId, compoundedAmount: roi.amount, periodMonth: roi.period_month, status: 'completed' };
    });

    return reply.code(201).send({ compounding: compounded });
  });

  // GET /api/v1/member/withdrawals
  app.get('/api/v1/member/withdrawals', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const page = Math.max(1, Number.parseInt(String(q.page ?? '1'), 10) || 1);
    const perPage = Math.min(250, Math.max(1, Number.parseInt(String(q.perPage ?? '25'), 10) || 25));
    const offset = (page - 1) * perPage;
    const exportFmt = parseExportFormat(q.export);
    const limit = exportFmt ? 5000 : perPage;
    const effOffset = exportFmt ? 0 : offset;
    const pool = getPool();
    const [res, countRes] = await Promise.all([
      pool.query<{
        id: string;
        created_at: string;
        wallet: string;
        payout_amount: string;
        charges: string;
        paid_amount: string;
        tx_hash: string | null;
        status: string;
        settled_at: string | null;
        remark: string | null;
      }>(
        `SELECT id, created_at, destination_masked AS wallet,
                gross_amount::text AS payout_amount, fee_amount::text AS charges,
                net_amount::text AS paid_amount, payout_tx_hash AS tx_hash, status,
                settled_at, remark
         FROM public.withdrawal_requests
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [request.member!.userId, limit, effOffset],
      ),
      pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM public.withdrawal_requests WHERE user_id = $1`, [
        request.member!.userId,
      ]),
    ]);
    if (exportFmt) {
      const headers = ['Date UTC', 'Wallet', 'Gross Amount', 'Charges', 'Paid Amount', 'Tx Hash', 'Status', 'Settled UTC'];
      const matrix = res.rows.map((r) => [
        r.created_at, r.wallet, r.payout_amount, r.charges, r.paid_amount, r.tx_hash ?? '', r.status, r.settled_at ?? '',
      ]);
      const file = await buildExportPayload(exportFmt, 'vantora-withdrawals', 'Withdrawal History Report', headers, matrix);
      return sendExportReply(reply, file);
    }
    const items = res.rows.map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      wallet: r.wallet,
      grossAmount: r.payout_amount,
      charges: r.charges,
      paidAmount: r.paid_amount,
      txHash: r.tx_hash,
      status: r.status,
    }));
    const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);
    return { items, total, page, perPage, rows: res.rows };
  });
}
