import { Decimal } from 'decimal.js';
import type { FastifyInstance } from 'fastify';
import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';
import { writeAuditLog } from '../../lib/audit.js';
import { usdtDecimalToWeiRaw, validateAndNormalizeBep20Address } from '../../lib/bsc.js';
import { processLegVolumeBatch, runRoiCommissions, runSalaryCommissions } from '../../lib/commissions.js';
import { encryptSecret } from '../../lib/crypto-vault.js';
import { currentUtcPeriodMonth, getPool, withTx } from '../../lib/db.js';
import { AppError, isPgErrorCode } from '../../lib/errors.js';
import { buildExportPayload, parseExportFormat, sendExportReply } from '../../lib/export.js';
import { sha256Hex } from '../../lib/jwt.js';
import {
  ensureMemberWallet,
  formatMoney6,
  getMemberWalletBalance,
  getSystemShardAccountId,
  lockMemberAccountsAscending,
  postLedgerTx,
} from '../../lib/ledger.js';
import { readDecryptedUpload } from '../../lib/uploads.js';
import { requireAdminAuth, verifyAdminTotpStepUp } from '../../plugins/auth-guards.js';

const decisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  remark: z.string().trim().max(300).optional(),
}).strict();

const receiverAddressSchema = z.object({
  address: z.string().trim().min(42).max(42),
  label: z.string().trim().max(120).optional(),
  token: z.string().trim().max(20).default('USDT'),
}).strict();

const directCreditSchema = z.object({
  member_code: z.string().trim().min(3).max(32),
  amount: z.coerce.number().finite().positive(),
  remark: z.string().trim().min(2).max(300),
}).strict();

const adminTopupSchema = z.object({
  member_code: z.string().trim().min(3).max(32),
  plan_type: z.enum(['investment', 'zero']),
  amount: z.coerce.number().finite().min(0),
  remark: z.string().trim().max(300).optional(),
}).strict();

const adminCreateWithdrawalSchema = z.object({
  member_code: z.string().trim().min(3).max(32),
  amount: z.coerce.number().finite().int().min(10),
  remark: z.string().trim().max(300).optional(),
}).strict();

const checkerSettleSchema = z.object({
  payout_tx_hash: z.string().trim().regex(/^0x[a-fA-F0-9]{64}$/),
  payout_log_index: z.coerce.number().int().min(0),
  remark: z.string().trim().max(300).optional(),
  totp_code: z.string().trim().regex(/^\d{6}$/).optional(),
}).strict();

const rejectWithdrawalSchema = z.object({
  remark: z.string().trim().min(2).max(300),
}).strict();

const commissionRunSchema = z.object({
  run_type: z.enum(['roi_income', 'salary_income', 'leg_rollup']),
  period_month: z.string().regex(/^\d{4}-\d{2}-01$/).optional(),
  run_key: z.string().trim().min(4).max(120).optional(),
}).strict();

const rulesUpdateSchema = z.object({
  totp_code: z.string().trim().regex(/^\d{6}$/).optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
  plans: z.array(z.object({
    id: z.string().uuid(),
    yield_rate_bps: z.coerce.number().min(0).max(10000).optional(),
    closing_day: z.coerce.number().int().min(1).max(28).optional(),
    capping_multiplier: z.coerce.number().min(0).max(100).nullable().optional(),
    activation_fee_amount: z.coerce.number().min(0).max(10000).optional(),
    status: z.enum(['draft', 'active', 'retired', 'inactive']).optional(),
  })).optional(),
  level_rules: z.array(z.object({
    plan_id: z.string().uuid(),
    level_depth: z.coerce.number().int().min(1).max(20),
    rate_pct: z.coerce.number().min(0).max(100),
    min_direct_required: z.coerce.number().int().min(0).default(0),
    is_active: z.boolean().default(true),
  })).optional(),
  salary_slabs: z.array(z.object({
    slab_code: z.string().trim().min(2).max(60),
    target_business: z.coerce.number().positive(),
    power_cap_pct: z.coerce.number().min(1).max(99).default(70),
    weaker_min_pct: z.coerce.number().min(1).max(99).default(30),
    monthly_reward_pct: z.coerce.number().min(0).default(2),
    monthly_reward_amount: z.coerce.number().positive(),
    is_active: z.boolean().default(true),
  })).optional(),
  deleted_slab_codes: z.array(z.string().trim().min(2).max(60)).optional(),
}).strict();

const SETTING_VALIDATORS: Record<string, { min: number; max: number; integer?: boolean }> = {
  default_withdrawal_fee_pct: { min: 0, max: 25 },
  roi_closing_day: { min: 1, max: 28, integer: true },
  compounding_window_days: { min: 1, max: 31, integer: true },
  capping_multiplier: { min: 0, max: 100 },
  activation_fee_amount: { min: 0, max: 10000 },
};

function sanitizePage(rawPage: unknown, rawPerPage: unknown): { page: number; perPage: number; offset: number } {
  const page = Math.max(1, Number.parseInt(String(rawPage ?? '1'), 10) || 1);
  const perPage = Math.min(250, Math.max(1, Number.parseInt(String(rawPerPage ?? '25'), 10) || 25));
  return { page, perPage, offset: (page - 1) * perPage };
}

export async function adminFinanceOpsRoutes(app: FastifyInstance): Promise<void> {
  const cfg = app.appEnv;

  // GET /api/v1/admin/finance/fund-requests
  app.get('/api/v1/admin/finance/fund-requests', { preHandler: [requireAdminAuth('deposits:read')] }, async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const { page, perPage, offset } = sanitizePage(q.page, q.perPage);
    const exportFmt = parseExportFormat(q.export);
    const limit = exportFmt ? 5000 : perPage;
    const effOffset = exportFmt ? 0 : offset;
    const tab = typeof q.tab === 'string' ? q.tab : null;
    const status =
      q.status === 'pending' || q.status === 'approved' || q.status === 'rejected'
        ? q.status
        : tab === 'pending'
          ? 'pending'
          : null;
    const search = typeof q.search === 'string' && q.search.trim() ? `%${q.search.trim()}%` : null;
    const pool = getPool();
    const [res, countRes] = await Promise.all([
      pool.query<{
        id: string;
        created_at: string;
        action_at: string | null;
        member_code: string;
        full_name: string;
        phone: string | null;
        amount: string;
        reference_tx_hash: string;
        slip_object_key: string | null;
        status: string;
        remark: string | null;
        maker_admin_id: string | null;
        checker_admin_id: string | null;
      }>(
        `SELECT m.id, m.created_at, m.action_at, u.member_code, u.full_name, u.phone,
                m.amount::text AS amount, m.reference_tx_hash, m.slip_object_key, m.status, m.remark,
                m.maker_admin_id, m.checker_admin_id
         FROM public.manual_fund_requests m
         JOIN public.users u ON u.id = m.user_id
         WHERE ($1::text IS NULL OR m.status = $1::text)
           AND ($2::text IS NULL OR u.member_code ILIKE $2 OR m.reference_tx_hash ILIKE $2)
         ORDER BY m.created_at DESC
         LIMIT $3 OFFSET $4`,
        [status, search, limit, effOffset],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM public.manual_fund_requests m
         JOIN public.users u ON u.id = m.user_id
         WHERE ($1::text IS NULL OR m.status = $1::text)
           AND ($2::text IS NULL OR u.member_code ILIKE $2 OR m.reference_tx_hash ILIKE $2)`,
        [status, search],
      ),
    ]);
    if (exportFmt) {
      const headers = ['Date UTC', 'Action UTC', 'User ID', 'Name', 'Mobile', 'Amount', 'Transaction ID', 'Status', 'Remark'];
      const matrix = res.rows.map((r) => [
        r.created_at, r.action_at ?? '', r.member_code, r.full_name, r.phone ?? '', r.amount, r.reference_tx_hash, r.status, r.remark ?? '',
      ]);
      const file = await buildExportPayload(exportFmt, 'vantora-admin-fund-requests', 'Manual Fund Requests Report', headers, matrix);
      return sendExportReply(reply, file);
    }
    const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);
    const items = res.rows.map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      actionDate: r.action_at,
      userName: r.full_name,
      userCode: r.member_code,
      mobileNo: r.phone ?? '',
      amount: r.amount,
      transactionId: r.reference_tx_hash,
      slipUrl: r.slip_object_key ? `/api/v1/admin/finance/fund-requests/${r.id}/slip` : null,
      status: r.status,
      remark: r.remark,
    }));
    return { items, total, page, perPage, rows: res.rows };
  });

  // GET /api/v1/admin/finance/fund-requests/:id/slip
  app.get('/api/v1/admin/finance/fund-requests/:id/slip', { preHandler: [requireAdminAuth('deposits:read')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const res = await getPool().query<{ slip_object_key: string | null }>(
      `SELECT slip_object_key FROM public.manual_fund_requests WHERE id = $1`,
      [id],
    );
    const key = res.rows[0]?.slip_object_key;
    if (!key) throw new AppError(404, 'SLIP_NOT_FOUND', 'Slip file not found.');
    const file = await readDecryptedUpload(cfg, key);
    reply
      .header('Content-Type', file.mimeType)
      .header('Content-Disposition', `attachment; filename="slip-${id}.${file.isPdf ? 'pdf' : 'webp'}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, no-store');
    if (file.isPdf) {
      reply.header('Content-Security-Policy', 'sandbox');
    }
    return reply.send(file.buffer);
  });

  // POST /api/v1/admin/finance/fund-requests/:id/decision (Maker-Checker + post_ledger_tx!)
  app.post(
    '/api/v1/admin/finance/fund-requests/:id/decision',
    { preHandler: [requireAdminAuth('deposits:manual_check')] },
    async (request) => {
      const { id } = request.params as { id: string };
      const parsed = decisionSchema.safeParse(request.body);
      if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid decision payload.');
      const admin = request.admin!;

      const outcome = await withTx(async (client) => {
        const res = await client.query<{
          id: string;
          user_id: string;
          amount: string;
          status: string;
          maker_admin_id: string | null;
        }>(
          `SELECT id, user_id, amount::text AS amount, status, maker_admin_id
           FROM public.manual_fund_requests WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const reqRow = res.rows[0];
        if (!reqRow) throw new AppError(404, 'FUND_REQUEST_NOT_FOUND', 'Manual fund request not found.');
        if (reqRow.status !== 'pending') {
          throw new AppError(409, 'ALREADY_DECIDED', `Request is already '${reqRow.status}'.`);
        }

        if (parsed.data.decision === 'rejected') {
          await client.query(
            `UPDATE public.manual_fund_requests
             SET status = 'rejected', checker_admin_id = $2, remark = COALESCE($3, remark),
                 action_at = now(), updated_at = now()
             WHERE id = $1`,
            [reqRow.id, admin.adminId, parsed.data.remark ?? null],
          );
          await writeAuditLog(client, {
            actorType: 'admin',
            actorId: admin.adminId,
            action: 'admin.manual_deposit_rejected',
            targetType: 'manual_fund_requests',
            targetId: reqRow.id,
            ipAddr: request.ip,
            reason: parsed.data.remark ?? null,
          });
          return { id: reqRow.id, status: 'rejected' };
        }

        if (reqRow.maker_admin_id && reqRow.maker_admin_id === admin.adminId) {
          throw new AppError(403, 'MAKER_CHECKER_VIOLATION', 'Checker admin cannot be the same as maker admin.');
        }

        await lockMemberAccountsAscending(client, [reqRow.user_id]);
        const idemKey = `manual_dep_credit:${reqRow.id}`;
        const fundWalletId = await ensureMemberWallet(client, reqRow.user_id, 'member_fund', 'USDT');
        const clearingId = await getSystemShardAccountId(client, 'sys_gateway_clearing', idemKey, 'USDT');

        const posted = await postLedgerTx(client, {
          idempotencyKey: idemKey,
          txType: 'manual_deposit_credit',
          referenceType: 'manual_fund_requests',
          referenceId: reqRow.id,
          actorType: 'admin',
          actorId: admin.adminId,
          entries: [
            { accountId: clearingId, direction: 'debit', amount: reqRow.amount },
            { accountId: fundWalletId, direction: 'credit', amount: reqRow.amount },
          ],
        });

        await client.query(
          `UPDATE public.manual_fund_requests
           SET status = 'approved', checker_admin_id = $2, ledger_tx_id = $3,
               remark = COALESCE($4, remark), action_at = now(), updated_at = now()
           WHERE id = $1`,
          [reqRow.id, admin.adminId, posted.txId, parsed.data.remark ?? null],
        );

        await writeAuditLog(client, {
          actorType: 'admin',
          actorId: admin.adminId,
          action: 'admin.manual_deposit_approved',
          targetType: 'manual_fund_requests',
          targetId: reqRow.id,
          ipAddr: request.ip,
          reason: parsed.data.remark ?? null,
          metadata: { amount: reqRow.amount, ledgerTxId: posted.txId },
        });
        return { id: reqRow.id, status: 'approved', ledgerTxId: posted.txId };
      });

      return { ok: true, result: outcome };
    },
  );

  // GET /api/v1/admin/finance/usdt-deposits
  app.get('/api/v1/admin/finance/usdt-deposits', { preHandler: [requireAdminAuth('deposits:read')] }, async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const { page, perPage, offset } = sanitizePage(q.page, q.perPage);
    const exportFmt = parseExportFormat(q.export);
    const limit = exportFmt ? 5000 : perPage;
    const effOffset = exportFmt ? 0 : offset;
    const search = typeof q.search === 'string' && q.search.trim() ? `%${q.search.trim()}%` : null;
    const statusFilter = typeof q.status === 'string' && q.status.trim() ? q.status.trim() : null;
    const pool = getPool();
    const [res, countRes] = await Promise.all([
      pool.query<{
        id: string;
        created_at: string;
        updated_at: string;
        member_code: string;
        full_name: string;
        amount_usd: string;
        wallet_provider: string | null;
        token_hint: string | null;
        tx_hash: string | null;
        status: string;
        mismatch_detail: string | null;
        ledger_tx_id: string | null;
        legacy_ref: string | null;
        deposit_address: string;
      }>(
        `SELECT i.id, i.created_at, i.updated_at, u.member_code, u.full_name,
                i.expected_amount::text AS amount_usd, i.wallet_provider, i.token_hint,
                i.tx_hash, i.status, i.mismatch_detail, i.ledger_tx_id, i.legacy_ref,
                da.address_eip55 AS deposit_address
         FROM public.usdt_deposit_intents i
         JOIN public.users u ON u.id = i.user_id
         JOIN public.deposit_addresses da ON da.id = i.deposit_address_id
         WHERE ($1::text IS NULL OR i.status = $1::text)
           AND ($2::text IS NULL OR u.member_code ILIKE $2 OR COALESCE(i.tx_hash, '') ILIKE $2)
         ORDER BY i.created_at DESC
         LIMIT $3 OFFSET $4`,
        [statusFilter, search, limit, effOffset],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM public.usdt_deposit_intents i
         JOIN public.users u ON u.id = i.user_id
         WHERE ($1::text IS NULL OR i.status = $1::text)
           AND ($2::text IS NULL OR u.member_code ILIKE $2 OR COALESCE(i.tx_hash, '') ILIKE $2)`,
        [statusFilter, search],
      ),
    ]);
    if (exportFmt) {
      const headers = ['Requested UTC', 'User ID', 'Name', 'Amount USD', 'Provider', 'Deposit Address', 'Tx Hash', 'Status', 'Detail'];
      const matrix = res.rows.map((r) => [
        r.created_at, r.member_code, r.full_name, r.amount_usd, r.wallet_provider ?? 'browser_wallet', r.deposit_address, r.tx_hash ?? '', r.status, r.mismatch_detail ?? '',
      ]);
      const file = await buildExportPayload(exportFmt, 'vantora-admin-usdt-deposits', 'USDT BEP20 Deposits Report', headers, matrix);
      return sendExportReply(reply, file);
    }
    const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);
    const items = res.rows.map((r) => ({
      id: r.id,
      requestedAt: r.created_at,
      userName: r.full_name,
      userCode: r.member_code,
      amountUsd: r.amount_usd,
      walletProvider: r.wallet_provider ?? 'browser_wallet',
      tokenHint: r.token_hint ?? 'USDT-BEP20',
      txHash: r.tx_hash,
      confirmedAt: r.status === 'confirmed' || r.status === 'credited' ? r.updated_at : null,
      ledgerEntryId: r.ledger_tx_id,
      status: r.status,
      mismatchDetail: r.mismatch_detail,
    }));
    return { items, total, page, perPage, rows: res.rows };
  });

  // GET /api/v1/admin/finance/receiver-addresses
  app.get('/api/v1/admin/finance/receiver-addresses', { preHandler: [requireAdminAuth('deposits:read')] }, async () => {
    const res = await getPool().query<{
      id: string;
      chain_id: number;
      token: string;
      address_eip55: string;
      address_lower: string;
      label: string | null;
      is_active: boolean;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT id, chain_id, token, address_eip55, address_lower, label, is_active, created_at, updated_at
       FROM public.admin_receiver_addresses ORDER BY created_at DESC`,
    );
    const items = res.rows.map((r) => ({
      id: r.id,
      ticker: r.token,
      network: r.chain_id === 56 ? 'BEP20' : `CHAIN-${r.chain_id}`,
      address: r.address_eip55,
      note: r.label,
      isActive: r.is_active,
      addedBy: 'system',
      createdAt: r.created_at,
    }));
    return { items, rows: res.rows };
  });

  // POST /api/v1/admin/finance/receiver-addresses
  app.post('/api/v1/admin/finance/receiver-addresses', { preHandler: [requireAdminAuth('deposits:receiver_rotate')] }, async (request, reply) => {
    const parsed = receiverAddressSchema.safeParse(request.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid receiver address payload.');
    const norm = validateAndNormalizeBep20Address(parsed.data.address);
    if (!norm.valid || !norm.addressLower || !norm.addressEip55) {
      throw new AppError(400, 'INVALID_ADDRESS', norm.reason ?? 'Invalid BEP20 address.');
    }

    const id = uuidv7();
    await withTx(async (client) => {
      await client.query(
        `INSERT INTO public.admin_receiver_addresses (
          id, chain_id, token, address_lower, address_eip55, label, is_active
        ) VALUES ($1, 56, $2, $3, $4, $5, true)`,
        [id, parsed.data.token, norm.addressLower, norm.addressEip55, parsed.data.label ?? null],
      );
      await writeAuditLog(client, {
        actorType: 'admin',
        actorId: request.admin!.adminId,
        action: 'admin.receiver_address_added_p0',
        targetType: 'admin_receiver_addresses',
        targetId: id,
        ipAddr: request.ip,
        metadata: { address: norm.addressEip55 },
      });
    });
    return reply.code(201).send({ id, address: norm.addressEip55 });
  });

  // GET /api/v1/admin/finance/direct-credit
  app.get('/api/v1/admin/finance/direct-credit', { preHandler: [requireAdminAuth('deposits:read')] }, async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const { page, perPage, offset } = sanitizePage(q.page, q.perPage);
    const exportFmt = parseExportFormat(q.export);
    const limit = exportFmt ? 5000 : perPage;
    const effOffset = exportFmt ? 0 : offset;
    const search = typeof q.search === 'string' && q.search.trim() ? `%${q.search.trim()}%` : null;
    const pool = getPool();
    const [res, countRes] = await Promise.all([
      pool.query<{
        id: string;
        posted_at: string;
        idempotency_key: string;
        metadata: Record<string, unknown> | null;
        amount: string;
        member_code: string;
        full_name: string;
        phone: string | null;
        credited_by: string | null;
      }>(
        `SELECT tx.id, tx.posted_at, tx.idempotency_key, tx.metadata,
                e.amount::text AS amount, u.member_code, u.full_name, u.phone,
                a.email AS credited_by
         FROM public.ledger_transactions tx
         JOIN public.ledger_entries e ON e.transaction_id = tx.id AND e.direction = 'credit'
         JOIN public.ledger_accounts la ON la.id = e.account_id AND la.owner_type = 'member'
         JOIN public.users u ON u.id = la.user_id
         LEFT JOIN public.admin_users a ON a.id = tx.actor_id
         WHERE tx.tx_type = 'admin_direct_credit'
           AND ($1::text IS NULL OR u.member_code ILIKE $1 OR tx.idempotency_key ILIKE $1)
         ORDER BY tx.posted_at DESC
         LIMIT $2 OFFSET $3`,
        [search, limit, effOffset],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM public.ledger_transactions tx
         JOIN public.ledger_entries e ON e.transaction_id = tx.id AND e.direction = 'credit'
         JOIN public.ledger_accounts la ON la.id = e.account_id AND la.owner_type = 'member'
         JOIN public.users u ON u.id = la.user_id
         WHERE tx.tx_type = 'admin_direct_credit'
           AND ($1::text IS NULL OR u.member_code ILIKE $1 OR tx.idempotency_key ILIKE $1)`,
        [search],
      ),
    ]);
    if (exportFmt) {
      const headers = ['Date UTC', 'User ID', 'Name', 'Mobile', 'Amount', 'Reference', 'Credited By', 'Remark'];
      const matrix = res.rows.map((r) => [
        r.posted_at, r.member_code, r.full_name, r.phone ?? '', r.amount, r.idempotency_key, r.credited_by ?? 'system', String(r.metadata?.remark ?? ''),
      ]);
      const file = await buildExportPayload(exportFmt, 'vantora-admin-direct-credit', 'Admin Direct Fund Credits Report', headers, matrix);
      return sendExportReply(reply, file);
    }
    const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);
    const items = res.rows.map((r) => ({
      id: r.id,
      creditedAt: r.posted_at,
      memberName: r.full_name,
      userCode: r.member_code,
      mobileNo: r.phone ?? '',
      amount: r.amount,
      transactionId: r.idempotency_key,
      creditedBy: r.credited_by ?? 'system',
      remark: String(r.metadata?.remark ?? ''),
    }));
    return { items, total, page, perPage, rows: res.rows };
  });

  // POST /api/v1/admin/finance/direct-credit (ADMIN_DIRECT tag!)
  app.post('/api/v1/admin/finance/direct-credit', { preHandler: [requireAdminAuth('wallets:direct_credit_make')] }, async (request, reply) => {
    const parsed = directCreditSchema.safeParse(request.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid direct credit payload.');
    const admin = request.admin!;
    const amtStr = formatMoney6(parsed.data.amount);

    const canImmediate = cfg.ALLOW_DEV_IMMEDIATE_CREDIT || admin.roleCode === 'super_admin';
    if (!canImmediate) {
      // Queue Maker-Checker approval_request in production for non-super_admin
      const approvalId = uuidv7();
      const payload = { member_code: parsed.data.member_code, amount: amtStr, remark: parsed.data.remark, tag: 'ADMIN_DIRECT' };
      await withTx(async (client) => {
        await client.query(
          `INSERT INTO public.approval_requests (
            id, action_type, target_type, target_id, payload_hash, payload_json,
            maker_admin_id, reason, status, expires_at
          ) VALUES ($1, 'direct_fund_credit', 'users', $2, $3, $4::jsonb, $5, $6, 'pending', now() + interval '48 hours')`,
          [approvalId, parsed.data.member_code, sha256Hex(JSON.stringify(payload)), JSON.stringify(payload), admin.adminId, parsed.data.remark],
        );
      });
      return reply.code(202).send({ status: 'pending_checker_approval', approvalRequestId: approvalId });
    }

    const postedResult = await withTx(async (client) => {
      const userRes = await client.query<{ id: string; member_code: string }>(
        `SELECT id, member_code FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
        [parsed.data.member_code],
      );
      const user = userRes.rows[0];
      if (!user) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Target member not found.');

      await lockMemberAccountsAscending(client, [user.id]);
      const idemKey = `ADMIN_DIRECT:${uuidv7()}`;
      const fundWalletId = await ensureMemberWallet(client, user.id, 'member_fund', 'USDT');
      const clearingId = await getSystemShardAccountId(client, 'sys_adjustment_clearing', idemKey, 'USDT');

      const posted = await postLedgerTx(client, {
        idempotencyKey: idemKey,
        txType: 'admin_direct_credit',
        referenceType: 'users',
        referenceId: user.id,
        actorType: 'admin',
        actorId: admin.adminId,
        metadata: { source: 'ADMIN_DIRECT', remark: parsed.data.remark, memberCode: user.member_code },
        entries: [
          { accountId: clearingId, direction: 'debit', amount: amtStr },
          { accountId: fundWalletId, direction: 'credit', amount: amtStr },
        ],
      });

      await writeAuditLog(client, {
        actorType: 'admin',
        actorId: admin.adminId,
        action: 'admin.direct_fund_credit',
        targetType: 'users',
        targetId: user.id,
        ipAddr: request.ip,
        reason: parsed.data.remark,
        metadata: { source: 'ADMIN_DIRECT', amount: amtStr, ledgerTxId: posted.txId },
      });

      return { ledgerTxId: posted.txId, memberCode: user.member_code, amount: amtStr, tag: 'ADMIN_DIRECT' };
    });

    return reply.code(201).send({ credit: postedResult });
  });

  // GET /api/v1/admin/finance/topups
  app.get('/api/v1/admin/finance/topups', { preHandler: [requireAdminAuth('topups:read')] }, async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const exportFmt = parseExportFormat(q.export);
    const limit = exportFmt ? 5000 : 250;
    const pool = getPool();
    const [directRes, pendingRes] = await Promise.all([
      pool.query<{
        id: string;
        created_at: string;
        member_code: string;
        full_name: string;
        email: string | null;
        topup_type: string;
        amount: string;
        status: string;
        remark: string | null;
        by_admin_email: string | null;
      }>(
        `SELECT t.id, t.created_at, u.member_code, u.full_name, u.email,
                t.topup_type, t.amount::text AS amount, t.status, t.remark,
                a.email AS by_admin_email
         FROM public.topups t
         JOIN public.users u ON u.id = t.target_user_id
         LEFT JOIN public.admin_users a ON a.id = t.by_admin_id
         WHERE t.status = 'completed'
         ORDER BY t.created_at DESC LIMIT $1`,
        [limit],
      ),
      pool.query<{
        id: string;
        created_at: string;
        member_code: string;
        full_name: string;
        payment_type: string;
        amount: string;
        remark: string | null;
        status: string;
      }>(
        `SELECT t.id, t.created_at, u.member_code, u.full_name,
                t.payment_type, t.amount::text AS amount, t.remark, t.status
         FROM public.topups t
         JOIN public.users u ON u.id = t.target_user_id
         WHERE t.status = 'pending'
         ORDER BY t.created_at DESC LIMIT 250`,
      ),
    ]);
    if (exportFmt) {
      const headers = ['Date UTC', 'User ID', 'Name', 'Email', 'Plan Type', 'Amount', 'By Admin', 'Status', 'Remark'];
      const matrix = directRes.rows.map((r) => [
        r.created_at, r.member_code, r.full_name, r.email ?? '', r.topup_type, r.amount, r.by_admin_email ?? 'member', r.status, r.remark ?? '',
      ]);
      const file = await buildExportPayload(exportFmt, 'vantora-admin-topups', 'Admin Topups Report', headers, matrix);
      return sendExportReply(reply, file);
    }
    const recentAdminTopups = directRes.rows.map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      userName: r.full_name,
      userCode: r.member_code,
      email: r.email ?? '',
      planType: r.topup_type,
      amount: r.amount,
      byAdmin: r.by_admin_email ?? 'member',
      remark: r.remark ?? '',
    }));
    const pendingTopups = pendingRes.rows.map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      userName: r.full_name,
      userCode: r.member_code,
      paymentType: r.payment_type,
      amount: r.amount,
      addressOrRemark: r.remark ?? '',
      status: r.status,
    }));
    return {
      recentAdminTopups,
      pendingTopups,
      totalRecent: recentAdminTopups.length,
      directTopups: directRes.rows,
    };
  });

  // POST /api/v1/admin/finance/topups (Investment / Zero, $100 step, pending-topup lock!)
  app.post('/api/v1/admin/finance/topups', { preHandler: [requireAdminAuth('topups:create')] }, async (request, reply) => {
    const parsed = adminTopupSchema.safeParse(request.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid admin topup payload.');
    const { member_code, plan_type, amount, remark } = parsed.data;
    if (plan_type === 'investment' && (amount < 100 || amount % 100 !== 0)) {
      throw new AppError(400, 'INVALID_AMOUNT', 'Investment plan requires minimum $100 in $100 multiples.');
    }

    const created = await withTx(async (client) => {
      const userRes = await client.query<{ id: string; member_code: string }>(
        `SELECT id, member_code FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
        [member_code],
      );
      const target = userRes.rows[0];
      if (!target) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Target member not found.');

      const planRes = await client.query<{
        id: string;
        yield_rate_bps: string;
        closing_day: number;
        capping_multiplier: string | null;
      }>(
        `SELECT id, yield_rate_bps::text, closing_day, capping_multiplier::text
         FROM public.plans WHERE plan_type = $1 AND status = 'active' ORDER BY version DESC LIMIT 1`,
        [plan_type],
      );
      const plan = planRes.rows[0];
      if (!plan) throw new AppError(400, 'PLAN_UNAVAILABLE', `No active ${plan_type} plan found.`);

      const amtDec = new Decimal(amount);
      const amtStr = formatMoney6(amtDec);
      const prevTopupRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.topups WHERE target_user_id = $1 AND status = 'completed'`,
        [target.id],
      );
      const isFirstTopup = Number.parseInt(prevTopupRes.rows[0]?.cnt ?? '0', 10) === 0;
      const topupId = uuidv7();
      const subscriptionId = uuidv7();

      try {
        await client.query(
          `INSERT INTO public.topups (
            id, idempotency_key, target_user_id, plan_id, topup_type, amount,
            activation_fee, currency, payment_type, status, remark, by_admin_id, subscription_id
          ) VALUES ($1, $2, $3, $4, $5, $6, 0, 'USDT', 'admin_direct', 'completed', $7, $8, $9)`,
          [topupId, `admin_topup:${topupId}`, target.id, plan.id, plan_type, amtStr, remark ?? 'Admin direct topup', request.admin!.adminId, subscriptionId],
        );
      } catch (err) {
        if (isPgErrorCode(err, '23505')) {
          throw new AppError(409, 'PENDING_TOPUP_EXISTS', 'Member already has a pending topup request.');
        }
        throw err;
      }

      const maxCap = plan.capping_multiplier ? formatMoney6(amtDec.mul(plan.capping_multiplier)) : null;
      const now = new Date();
      const nextAccrualOn = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, plan.closing_day))
        .toISOString()
        .slice(0, 10);

      await client.query(
        `INSERT INTO public.subscriptions (
          id, user_id, topup_id, plan_id, currency, principal_amount, total_earned,
          max_earning_cap, accrual_remainder, next_accrual_on, plan_snapshot, status
        ) VALUES ($1, $2, $3, $4, 'USDT', $5, 0, $6, 0, $7::date, $8::jsonb, 'active')`,
        [subscriptionId, target.id, topupId, plan.id, amtStr, maxCap, nextAccrualOn, JSON.stringify(plan)],
      );

      await client.query(
        `UPDATE public.users SET activated_at = COALESCE(activated_at, now()), updated_at = now() WHERE id = $1`,
        [target.id],
      );
      await client.query(
        `UPDATE public.network_nodes SET is_active = true, activated_at = COALESCE(activated_at, now()), updated_at = now() WHERE user_id = $1`,
        [target.id],
      );

      const periodMonth = currentUtcPeriodMonth(now);
      if (plan_type === 'zero') {
        // Zero-plan admin activations MUST NEVER emit fake business volume.
        if (isFirstTopup) {
          await client.query(
            `INSERT INTO public.leg_volume_events (id, topup_id, beneficiary_user_id, event_type, period_month, amount)
             VALUES ($1, $2, $3, 'first_activation', $4::date, '0.000000')
             ON CONFLICT (topup_id, event_type) DO NOTHING`,
            [uuidv7(), topupId, target.id, periodMonth],
          );
        }
      } else {
        await client.query(
          `INSERT INTO public.leg_volume_events (id, topup_id, beneficiary_user_id, event_type, period_month, amount)
           VALUES ($1, $2, $3, 'volume', $4::date, $5) ON CONFLICT (topup_id, event_type) DO NOTHING`,
          [uuidv7(), topupId, target.id, periodMonth, amtStr],
        );
        if (isFirstTopup) {
          await client.query(
            `INSERT INTO public.leg_volume_events (id, topup_id, beneficiary_user_id, event_type, period_month, amount)
             VALUES ($1, $2, $3, 'first_activation', $4::date, '0.000000')
             ON CONFLICT (topup_id, event_type) DO NOTHING`,
            [uuidv7(), topupId, target.id, periodMonth],
          );
        }
      }

      await writeAuditLog(client, {
        actorType: 'admin',
        actorId: request.admin!.adminId,
        action: 'admin.direct_topup',
        targetType: 'topups',
        targetId: topupId,
        ipAddr: request.ip,
        metadata: { memberCode: target.member_code, planType: plan_type, amount: amtStr },
      });

      return { id: topupId, subscriptionId, memberCode: target.member_code, amount: amtStr, planType: plan_type };
    });

    return reply.code(201).send({ topup: created });
  });

  // GET /api/v1/admin/finance/withdrawals/lookup/:userCode ("Look Balance")
  app.get('/api/v1/admin/finance/withdrawals/lookup/:userCode', { preHandler: [requireAdminAuth('withdrawals:read')] }, async (request) => {
    const { userCode } = request.params as { userCode: string };
    const client = await getPool().connect();
    try {
      const userRes = await client.query<{ id: string; member_code: string; full_name: string }>(
        `SELECT id, member_code, full_name FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
        [userCode],
      );
      const user = userRes.rows[0];
      if (!user) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found.');
      const workingBalance = await getMemberWalletBalance(client, user.id, 'member_working', 'USDT');
      const addrRes = await client.query<{ address_eip55: string }>(
        `SELECT address_eip55 FROM public.member_payout_addresses
         WHERE user_id = $1 AND chain_id = 56 AND token = 'USDT' AND is_active = true`,
        [user.id],
      );
      return {
        userCode: user.member_code,
        memberCode: user.member_code,
        fullName: user.full_name,
        workingWalletBalance: workingBalance,
        workingBalance,
        boundPayoutAddress: addrRes.rows[0]?.address_eip55 ?? null,
      };
    } finally {
      client.release();
    }
  });

  // POST /api/v1/admin/finance/withdrawals/create (locked to OTP-verified member bound address!)
  app.post('/api/v1/admin/finance/withdrawals/create', { preHandler: [requireAdminAuth('withdrawals:create')] }, async (request, reply) => {
    const parsed = adminCreateWithdrawalSchema.safeParse(request.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid withdrawal request.');
    const admin = request.admin!;
    const grossDec = new Decimal(parsed.data.amount);
    const wdrId = uuidv7();
    const idemKey = `admin_wdr_hold:${wdrId}`;

    const created = await withTx(async (client) => {
      const userRes = await client.query<{ id: string; member_code: string }>(
        `SELECT id, member_code FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
        [parsed.data.member_code],
      );
      const member = userRes.rows[0];
      if (!member) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found.');

      await lockMemberAccountsAscending(client, [member.id]);
      const addrRes = await client.query<{ address_lower: string; address_eip55: string }>(
        `SELECT address_lower, address_eip55 FROM public.member_payout_addresses
         WHERE user_id = $1 AND chain_id = 56 AND token = 'USDT' AND is_active = true`,
        [member.id],
      );
      const addr = addrRes.rows[0];
      if (!addr) {
        throw new AppError(400, 'PAYOUT_ADDRESS_REQUIRED', 'Member does not have a bound OTP-verified BEP20 address.');
      }

      const grossStr = formatMoney6(grossDec);
      const workingId = await ensureMemberWallet(client, member.id, 'member_working', 'USDT');
      const escrowId = await ensureMemberWallet(client, member.id, 'member_locked_escrow', 'USDT');

      const hold = await postLedgerTx(client, {
        idempotencyKey: idemKey,
        txType: 'withdrawal_escrow_hold',
        referenceType: 'withdrawal_requests',
        referenceId: wdrId,
        actorType: 'admin',
        actorId: admin.adminId,
        entries: [
          { accountId: workingId, direction: 'debit', amount: grossStr },
          { accountId: escrowId, direction: 'credit', amount: grossStr },
        ],
      });

      const encryptedDest = encryptSecret(cfg, addr.address_lower);
      const maskedDest = `${addr.address_eip55.slice(0, 6)}...${addr.address_eip55.slice(-4)}`;
      await client.query(
        `INSERT INTO public.withdrawal_requests (
          id, user_id, idempotency_key, chain_id, currency,
          gross_amount, fee_amount, net_amount, net_amount_raw,
          destination_masked, destination_enc, destination_hash, key_version,
          status, maker_admin_id, remark, period_month, hold_ledger_tx_id
        ) VALUES ($1, $2, $3, 56, 'USDT', $4, 0, $4, $5::numeric, $6, $7, $8, $9, 'maker_approved', $10, $11, $12::date, $13)`,
        [
          wdrId,
          member.id,
          idemKey,
          grossStr,
          usdtDecimalToWeiRaw(grossStr),
          maskedDest,
          encryptedDest.ciphertext,
          sha256Hex(addr.address_lower),
          encryptedDest.keyVersionNum,
          admin.adminId,
          parsed.data.remark ?? 'Admin created withdrawal',
          currentUtcPeriodMonth(),
          hold.txId,
        ],
      );

      return { id: wdrId, memberCode: member.member_code, grossAmount: grossStr, status: 'maker_approved' };
    });

    return reply.code(201).send({ withdrawal: created });
  });

  // GET /api/v1/admin/finance/withdrawals
  app.get('/api/v1/admin/finance/withdrawals', { preHandler: [requireAdminAuth('withdrawals:read')] }, async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const { page, perPage, offset } = sanitizePage(q.page, q.perPage);
    const exportFmt = parseExportFormat(q.export);
    const limit = exportFmt ? 5000 : perPage;
    const effOffset = exportFmt ? 0 : offset;
    const scope = typeof q.scope === 'string' && q.scope.trim() ? q.scope.trim() : null;
    const status = typeof q.status === 'string' && q.status.trim() ? q.status.trim() : null;
    const search = typeof q.search === 'string' && q.search.trim() ? `%${q.search.trim()}%` : null;
    const conditions: string[] = ['1=1'];
    const params: unknown[] = [];

    if (status) {
      params.push(status);
      conditions.push(`w.status = $${params.length}`);
    } else if (scope === 'pending') {
      conditions.push(`w.status IN ('requested', 'maker_approved', 'final_approved', 'dispatching')`);
    } else if (scope === 'admin_created') {
      conditions.push(`w.maker_admin_id IS NOT NULL`);
    }
    if (search) {
      params.push(search);
      conditions.push(`(u.member_code ILIKE $${params.length} OR w.destination_masked ILIKE $${params.length} OR COALESCE(w.payout_tx_hash, '') ILIKE $${params.length})`);
    }
    const whereSql = conditions.join(' AND ');
    const pool = getPool();
    const currentAdminId = request.admin!.adminId;

    const [res, countRes] = await Promise.all([
      pool.query<{
        id: string;
        created_at: string;
        settled_at: string | null;
        member_code: string;
        full_name: string;
        amount: string;
        charges: string;
        paid_amount: string;
        wallet: string;
        payout_tx_hash: string | null;
        payout_log_index: number | null;
        status: string;
        maker_admin_id: string | null;
        checker_admin_id: string | null;
        maker_email: string | null;
        checker_email: string | null;
        remark: string | null;
      }>(
        `SELECT w.id, w.created_at, w.settled_at, u.member_code, u.full_name,
                w.gross_amount::text AS amount, w.fee_amount::text AS charges,
                w.net_amount::text AS paid_amount, w.destination_masked AS wallet,
                w.payout_tx_hash, w.payout_log_index, w.status, w.maker_admin_id,
                w.checker_admin_id, ma.email AS maker_email, ca.email AS checker_email, w.remark
         FROM public.withdrawal_requests w
         JOIN public.users u ON u.id = w.user_id
         LEFT JOIN public.admin_users ma ON ma.id = w.maker_admin_id
         LEFT JOIN public.admin_users ca ON ca.id = w.checker_admin_id
         WHERE ${whereSql}
         ORDER BY w.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, effOffset],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM public.withdrawal_requests w
         JOIN public.users u ON u.id = w.user_id
         WHERE ${whereSql}`,
        params,
      ),
    ]);
    if (exportFmt) {
      const headers = ['Date UTC', 'Settled UTC', 'User ID', 'Name', 'Gross Amount', 'Charges', 'Paid Amount', 'Wallet', 'Tx Hash', 'Status', 'Maker', 'Checker'];
      const matrix = res.rows.map((r) => [
        r.created_at, r.settled_at ?? '', r.member_code, r.full_name, r.amount, r.charges, r.paid_amount, r.wallet, r.payout_tx_hash ?? '', r.status, r.maker_email ?? '', r.checker_email ?? '',
      ]);
      const file = await buildExportPayload(exportFmt, 'vantora-admin-withdrawals', 'Withdrawals Report', headers, matrix);
      return sendExportReply(reply, file);
    }
    const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);
    const items = res.rows.map((r) => ({
      id: r.id,
      srNo: r.id.slice(0, 8),
      requestNo: r.id.slice(0, 8),
      createdAt: r.created_at,
      confirmedAt: r.settled_at,
      memberName: r.full_name,
      userName: r.full_name,
      userCode: r.member_code,
      amount: r.amount,
      charges: r.charges,
      paidAmount: r.paid_amount,
      wallet: r.wallet,
      type: 'Working',
      coin: 'USDT',
      txHash: r.payout_tx_hash,
      status: r.status,
      remark: r.remark,
      makerName: r.maker_email,
      checkerName: r.checker_email,
      canMakerApprove: r.status === 'requested',
      canCheckerApprove:
        (r.status === 'maker_approved' || r.status === 'final_approved' || r.status === 'dispatching') &&
        r.maker_admin_id !== currentAdminId,
    }));
    return { items, total, page, perPage, rows: res.rows };
  });

  // POST /api/v1/admin/finance/withdrawals/:id/maker-approve
  app.post(
    '/api/v1/admin/finance/withdrawals/:id/maker-approve',
    { preHandler: [requireAdminAuth('withdrawals:make')] },
    async (request) => {
      const { id } = request.params as { id: string };
      const admin = request.admin!;
      await withTx(async (client) => {
        const res = await client.query<{ id: string; status: string }>(
          `SELECT id, status FROM public.withdrawal_requests WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const w = res.rows[0];
        if (!w) throw new AppError(404, 'WITHDRAWAL_NOT_FOUND', 'Withdrawal not found.');
        if (w.status !== 'requested') {
          throw new AppError(409, 'INVALID_STATE', `Cannot maker-approve withdrawal in state '${w.status}'.`);
        }
        await client.query(
          `UPDATE public.withdrawal_requests SET status = 'maker_approved', maker_admin_id = $2, updated_at = now() WHERE id = $1`,
          [id, admin.adminId],
        );
        await writeAuditLog(client, {
          actorType: 'admin',
          actorId: admin.adminId,
          action: 'admin.withdrawal_maker_approved',
          targetType: 'withdrawal_requests',
          targetId: id,
          ipAddr: request.ip,
        });
      });
      return { ok: true, id, status: 'maker_approved' };
    },
  );

  // POST /api/v1/admin/finance/withdrawals/:id/checker-settle (DIFFERENT admin ID enforced!)
  app.post(
    '/api/v1/admin/finance/withdrawals/:id/checker-settle',
    { preHandler: [requireAdminAuth('withdrawals:settle')] },
    async (request) => {
      const { id } = request.params as { id: string };
      const parsed = checkerSettleSchema.safeParse(request.body);
      if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Safe tx hash and log_index required.');
      const admin = request.admin!;
      const txHashLower = parsed.data.payout_tx_hash.toLowerCase();

      const settled = await withTx(async (client) => {
        const res = await client.query<{
          id: string;
          user_id: string;
          status: string;
          maker_admin_id: string | null;
          gross_amount: string;
          fee_amount: string;
          net_amount: string;
          net_amount_raw: string;
          destination_hash: string;
        }>(
          `SELECT id, user_id, status, maker_admin_id,
                  gross_amount::text, fee_amount::text, net_amount::text,
                  net_amount_raw::text, destination_hash
           FROM public.withdrawal_requests WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const w = res.rows[0];
        if (!w) throw new AppError(404, 'WITHDRAWAL_NOT_FOUND', 'Withdrawal not found.');
        if (w.status !== 'maker_approved' && w.status !== 'final_approved' && w.status !== 'dispatching') {
          throw new AppError(409, 'INVALID_STATE', `Withdrawal must be maker_approved before settlement (got '${w.status}').`);
        }
        if (!w.maker_admin_id || w.maker_admin_id === admin.adminId) {
          throw new AppError(403, 'MAKER_CHECKER_VIOLATION', 'A distinct maker admin must approve before checker settlement.');
        }

        const verifiedTotp = await verifyAdminTotpStepUp(client, cfg, admin.adminId, parsed.data.totp_code);

        await lockMemberAccountsAscending(client, [w.user_id]);
        const idemKey = `wdr_settle:${w.id}`;
        const escrowId = await ensureMemberWallet(client, w.user_id, 'member_locked_escrow', 'USDT');
        const clearingId = await getSystemShardAccountId(client, 'sys_gateway_clearing', idemKey, 'USDT');

        const entries: Array<{ accountId: string; direction: 'debit' | 'credit'; amount: string }> = [
          { accountId: escrowId, direction: 'debit', amount: w.gross_amount },
          { accountId: clearingId, direction: 'credit', amount: w.net_amount },
        ];
        if (new Decimal(w.fee_amount).gt(0)) {
          const feeId = await getSystemShardAccountId(client, 'sys_fee_revenue', idemKey, 'USDT');
          entries.push({ accountId: feeId, direction: 'credit', amount: w.fee_amount });
        }

        const posted = await postLedgerTx(client, {
          idempotencyKey: idemKey,
          txType: 'withdrawal_settled',
          referenceType: 'withdrawal_requests',
          referenceId: w.id,
          actorType: 'admin',
          actorId: admin.adminId,
          metadata: { payoutTxHash: txHashLower, payoutLogIndex: parsed.data.payout_log_index },
          entries,
        });

        const totpDigest = sha256Hex(
          `${w.id}|${w.net_amount_raw}|${w.destination_hash}|chain_id=56|totp=${verifiedTotp ?? 'dev_skip'}`,
        );
        try {
          await client.query(
            `UPDATE public.withdrawal_requests
             SET status = 'settled', checker_admin_id = $2, checker_totp_digest = $3,
                 payout_tx_hash = $4, payout_log_index = $5, settle_ledger_tx_id = $6,
                 remark = COALESCE($7, remark), settled_at = now(), updated_at = now()
             WHERE id = $1`,
            [w.id, admin.adminId, totpDigest, txHashLower, parsed.data.payout_log_index, posted.txId, parsed.data.remark ?? null],
          );
        } catch (err) {
          if (isPgErrorCode(err, '23505')) {
            throw new AppError(409, 'DUPLICATE_PAYOUT_TX', 'Payout tx_hash + log_index already settled another withdrawal.');
          }
          throw err;
        }

        await writeAuditLog(client, {
          actorType: 'admin',
          actorId: admin.adminId,
          action: 'admin.withdrawal_settled',
          targetType: 'withdrawal_requests',
          targetId: w.id,
          ipAddr: request.ip,
          metadata: { payoutTxHash: txHashLower, payoutLogIndex: parsed.data.payout_log_index, settleLedgerTxId: posted.txId },
        });
        return { id: w.id, status: 'settled', settleLedgerTxId: posted.txId, payoutTxHash: txHashLower };
      });

      return { ok: true, withdrawal: settled };
    },
  );

  // POST /api/v1/admin/finance/withdrawals/:id/reject (reverses escrow -> member_working!)
  app.post(
    '/api/v1/admin/finance/withdrawals/:id/reject',
    { preHandler: [requireAdminAuth('withdrawals:check')] },
    async (request) => {
      const { id } = request.params as { id: string };
      const parsed = rejectWithdrawalSchema.safeParse(request.body);
      if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Rejection remark required.');
      const admin = request.admin!;

      const rejected = await withTx(async (client) => {
        const res = await client.query<{
          id: string;
          user_id: string;
          status: string;
          gross_amount: string;
        }>(
          `SELECT id, user_id, status, gross_amount::text FROM public.withdrawal_requests WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const w = res.rows[0];
        if (!w) throw new AppError(404, 'WITHDRAWAL_NOT_FOUND', 'Withdrawal not found.');
        if (!['requested', 'maker_approved'].includes(w.status)) {
          throw new AppError(409, 'INVALID_STATE', `Cannot reject withdrawal in state '${w.status}'.`);
        }

        await lockMemberAccountsAscending(client, [w.user_id]);
        const idemKey = `wdr_release:${w.id}`;
        const escrowId = await ensureMemberWallet(client, w.user_id, 'member_locked_escrow', 'USDT');
        const workingId = await ensureMemberWallet(client, w.user_id, 'member_working', 'USDT');

        const released = await postLedgerTx(client, {
          idempotencyKey: idemKey,
          txType: 'withdrawal_escrow_release',
          referenceType: 'withdrawal_requests',
          referenceId: w.id,
          actorType: 'admin',
          actorId: admin.adminId,
          entries: [
            { accountId: escrowId, direction: 'debit', amount: w.gross_amount },
            { accountId: workingId, direction: 'credit', amount: w.gross_amount },
          ],
        });

        await client.query(
          `UPDATE public.withdrawal_requests
           SET status = 'rejected', remark = $2, updated_at = now()
           WHERE id = $1`,
          [w.id, parsed.data.remark],
        );
        await writeAuditLog(client, {
          actorType: 'admin',
          actorId: admin.adminId,
          action: 'admin.withdrawal_rejected',
          targetType: 'withdrawal_requests',
          targetId: w.id,
          ipAddr: request.ip,
          reason: parsed.data.remark,
          metadata: { releaseLedgerTxId: released.txId },
        });
        return { id: w.id, status: 'rejected', releaseLedgerTxId: released.txId };
      });

      return { ok: true, withdrawal: rejected };
    },
  );

  // GET /api/v1/admin/income/:type (roi|level|salary|compounding, ?export=csv|xlsx|pdf)
  app.get('/api/v1/admin/income/:type', { preHandler: [requireAdminAuth('commissions:read')] }, async (request, reply) => {
    const { type } = request.params as { type: string };
    const q = request.query as Record<string, unknown>;
    const { page, perPage, offset } = sanitizePage(q.page, q.perPage);
    const exportFmt = parseExportFormat(q.export);
    const pool = getPool();

    if (type === 'compounding') {
      const month = typeof q.month === 'string' && /^\d{4}-\d{2}/.test(q.month) ? `${q.month.slice(0, 7)}-01` : null;
      const [rowsRes, countRes] = await Promise.all([
        pool.query<{
          id: string;
          created_at: string;
          period_month: string;
          period_end: string;
          member_code: string;
          full_name: string;
          original_topup_amount: string;
          roi_available_amount: string;
          compounded_amount: string;
          status: string;
          remark: string | null;
        }>(
          `SELECT c.id, c.created_at, c.period_month::text, c.period_end::text, u.member_code, u.full_name,
                  c.original_topup_amount::text, c.roi_available_amount::text, c.compounded_amount::text,
                  c.status, c.remark
           FROM public.roi_compounding_requests c
           JOIN public.users u ON u.id = c.user_id
           WHERE ($1::date IS NULL OR c.period_month = $1::date)
           ORDER BY c.created_at DESC
           LIMIT $2 OFFSET $3`,
          [month, exportFmt ? 5000 : perPage, exportFmt ? 0 : offset],
        ),
        pool.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt
           FROM public.roi_compounding_requests c
           WHERE ($1::date IS NULL OR c.period_month = $1::date)`,
          [month],
        ),
      ]);
      if (exportFmt) {
        const headers = ['Transfer Date', 'Period Month', 'Period End', 'User ID', 'Name', 'Original Topup', 'ROI Available', 'Compounded', 'Status', 'Remark'];
        const matrix = rowsRes.rows.map((r) => [
          r.created_at, r.period_month, r.period_end, r.member_code, r.full_name,
          r.original_topup_amount, r.roi_available_amount, r.compounded_amount, r.status, r.remark ?? '',
        ]);
        const file = await buildExportPayload(exportFmt, 'vantora-compounding-report', 'ROI Compounding Report', headers, matrix);
        return sendExportReply(reply, file);
      }
      const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);
      const items = rowsRes.rows.map((r) => ({
        id: r.id,
        transferDate: r.created_at,
        periodMonth: r.period_month,
        periodEnd: r.period_end,
        userCode: r.member_code,
        userName: r.full_name,
        originalTopup: r.original_topup_amount,
        roiAvailable: r.roi_available_amount,
        compoundedAmount: r.compounded_amount,
        status: r.status,
        remark: r.remark ?? '',
      }));
      return { items, total, page, perPage, rows: rowsRes.rows, pagination: { page, perPage, total } };
    }

    const dbType = type === 'roi' ? 'roi_income' : type === 'level' ? 'level_income' : type === 'salary' ? 'salary_income' : null;
    if (!dbType) throw new AppError(404, 'INVALID_INCOME_TYPE', 'Unknown income report type.');
    const usernameRaw = typeof q.username === 'string' && q.username.trim()
      ? q.username.trim()
      : typeof q.to_username === 'string' && q.to_username.trim()
        ? q.to_username.trim()
        : null;
    const status = q.status === 'completed' || q.status === 'laps' ? q.status : null;

    const [rowsRes, countRes] = await Promise.all([
      pool.query<{
        id: string;
        credited_at: string;
        to_user_code: string;
        to_name: string;
        from_user_code: string | null;
        from_name: string | null;
        level: number | null;
        amount: string;
        remark: string | null;
        status: string;
      }>(
        `SELECT r.id, r.credited_at, u.member_code AS to_user_code, u.full_name AS to_name,
                fu.member_code AS from_user_code, fu.full_name AS from_name,
                r.level, r.amount::text AS amount, r.remark, r.status
         FROM public.income_records r
         JOIN public.users u ON u.id = r.user_id
         LEFT JOIN public.users fu ON fu.id = r.from_user_id
         WHERE r.income_type = $1
           AND ($2::text IS NULL OR UPPER(u.member_code) = UPPER($2::text))
           AND ($3::text IS NULL OR r.status = $3::text)
         ORDER BY r.credited_at DESC
         LIMIT $4 OFFSET $5`,
        [dbType, usernameRaw, status, exportFmt ? 5000 : perPage, exportFmt ? 0 : offset],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM public.income_records r
         JOIN public.users u ON u.id = r.user_id
         WHERE r.income_type = $1
           AND ($2::text IS NULL OR UPPER(u.member_code) = UPPER($2::text))
           AND ($3::text IS NULL OR r.status = $3::text)`,
        [dbType, usernameRaw, status],
      ),
    ]);

    if (exportFmt) {
      const headers = ['Date UTC', 'To Name', 'To User ID', 'From User ID', 'Level', 'Amount', 'Remark', 'Status'];
      const matrix = rowsRes.rows.map((r) => [
        r.credited_at, r.to_name, r.to_user_code, r.from_user_code ?? '', r.level ?? '', r.amount, r.remark ?? '', r.status,
      ]);
      const file = await buildExportPayload(exportFmt, `vantora-admin-${type}-income`, `Admin ${type.toUpperCase()} Report`, headers, matrix);
      return sendExportReply(reply, file);
    }

    const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);
    const items = rowsRes.rows.map((r) => ({
      id: r.id,
      creditedAt: r.credited_at,
      userName: r.to_name,
      userCode: r.to_user_code,
      toName: r.to_name,
      toUserCode: r.to_user_code,
      fromUserCode: r.from_user_code ?? '—',
      fromName: r.from_name ?? '—',
      level: r.level ?? 0,
      amount: r.amount,
      remark: r.remark ?? '',
      status: r.status,
    }));
    return { items, total, page, perPage, rows: rowsRes.rows, pagination: { page, perPage, total } };
  });

  // POST /api/v1/admin/commissions/run-preview
  app.post('/api/v1/admin/commissions/run-preview', { preHandler: [requireAdminAuth('commissions:run')] }, async (request) => {
    const parsed = commissionRunSchema.safeParse(request.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid commission preview payload.');
    const periodMonth = parsed.data.period_month ?? currentUtcPeriodMonth();
    const runKey = parsed.data.run_key ?? `preview:${parsed.data.run_type}:${periodMonth}:${Date.now()}`;
    if (parsed.data.run_type === 'leg_rollup') {
      const cntRes = await getPool().query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.leg_volume_events WHERE processed_at IS NULL`,
      );
      const count = Number.parseInt(cntRes.rows[0]?.cnt ?? '0', 10);
      return {
        jobType: 'rollup',
        eligibleCount: count,
        totalEstimatedPayout: '0.000000',
        notes: 'Unprocessed binary leg_volume_events queued for rollup.',
        preview: { eligibleCount: count },
      };
    }
    const result =
      parsed.data.run_type === 'roi_income'
        ? await runRoiCommissions({ runKey, periodMonth, isDryRun: true, triggeredByAdminId: request.admin!.adminId })
        : await runSalaryCommissions({ runKey, periodMonth, isDryRun: true, triggeredByAdminId: request.admin!.adminId });
    return {
      jobType: parsed.data.run_type === 'roi_income' ? 'roi' : 'salary',
      eligibleCount: result.creditedCount,
      totalEstimatedPayout: result.totalCreditedAmount,
      notes: `Processed ${result.processedCount}, lapsed ${result.lapsedCount}`,
      preview: result,
    };
  });

  // POST /api/v1/admin/commissions/run
  app.post('/api/v1/admin/commissions/run', { preHandler: [requireAdminAuth('commissions:run')] }, async (request) => {
    const parsed = commissionRunSchema.safeParse(request.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid commission run payload.');
    const periodMonth = parsed.data.period_month ?? currentUtcPeriodMonth();
    const runKey = parsed.data.run_key ?? `${parsed.data.run_type}:${periodMonth}`;
    if (parsed.data.run_type === 'leg_rollup') {
      const processed = await processLegVolumeBatch(500);
      return { run: { runType: 'leg_rollup', processedCount: processed } };
    }
    const result =
      parsed.data.run_type === 'roi_income'
        ? await runRoiCommissions({ runKey, periodMonth, isDryRun: false, triggeredByAdminId: request.admin!.adminId })
        : await runSalaryCommissions({ runKey, periodMonth, isDryRun: false, triggeredByAdminId: request.admin!.adminId });
    return { run: result };
  });

  // GET /api/v1/admin/commissions/rules
  app.get('/api/v1/admin/commissions/rules', { preHandler: [requireAdminAuth('commissions:read')] }, async () => {
    const pool = getPool();
    const [plansRes, levelRes, slabsRes, settingsRes] = await Promise.all([
      pool.query<{
        id: string;
        code: string;
        name: string;
        version: number;
        plan_type: string;
        min_amount: string;
        step_amount: string;
        yield_rate_bps: string;
        closing_day: number;
        capping_multiplier: string | null;
        activation_fee_amount: string;
        status: string;
      }>(`SELECT id, code, name, version, plan_type, min_amount::text, step_amount::text, yield_rate_bps::text, closing_day, capping_multiplier::text, activation_fee_amount::text, status FROM public.plans ORDER BY plan_type, version DESC`),
      pool.query<{
        id: string;
        plan_id: string;
        level_depth: number;
        rate_pct: string;
        min_direct_required: number;
        is_active: boolean;
      }>(`SELECT id, plan_id, level_depth, rate_pct::text, min_direct_required, is_active FROM public.level_income_rules ORDER BY plan_id, level_depth ASC`),
      pool.query<{
        id: string;
        slab_code: string;
        target_business: string;
        power_cap_pct: string;
        weaker_min_pct: string;
        monthly_reward_pct: string;
        monthly_reward_amount: string;
        is_active: boolean;
      }>(`SELECT id, slab_code, target_business::text, power_cap_pct::text, weaker_min_pct::text, monthly_reward_pct::text, monthly_reward_amount::text, is_active FROM public.salary_slabs ORDER BY target_business ASC`),
      pool.query<{ key: string; value_json: unknown; description: string; updated_at: string }>(
        `SELECT key, value_json, description, updated_at FROM public.system_settings ORDER BY key ASC`,
      ),
    ]);
    const invPlan = plansRes.rows.find((p) => p.plan_type === 'investment');
    const zeroPlan = plansRes.rows.find((p) => p.plan_type === 'zero');
    const settingMap = new Map(settingsRes.rows.map((s) => [s.key, s.value_json]));
    const roiPct = invPlan ? new Decimal(invPlan.yield_rate_bps).div(100).toFixed(2) : '7.00';

    return {
      monthlyRoiPct: roiPct,
      roiClosingDay: Number(settingMap.get('roi_closing_day') ?? invPlan?.closing_day ?? 11),
      compoundingWindowDays: Number(settingMap.get('compounding_window_days') ?? 5),
      investmentPlanEnabled: invPlan ? invPlan.status === 'active' : true,
      zeroPlanEnabled: zeroPlan ? zeroPlan.status === 'active' : true,
      activationFeeAmount: String(settingMap.get('activation_fee_amount') ?? invPlan?.activation_fee_amount ?? '0'),
      earningCapMultiplier: String(settingMap.get('capping_multiplier') ?? invPlan?.capping_multiplier ?? '3'),
      withdrawalFeePct: String(settingMap.get('default_withdrawal_fee_pct') ?? '0'),
      plans: plansRes.rows,
      levelRules: levelRes.rows.map((lr) => ({
        planId: lr.plan_id,
        levelDepth: lr.level_depth,
        ratePct: lr.rate_pct,
        minDirectRequired: lr.min_direct_required,
        isActive: lr.is_active,
      })),
      salarySlabs: slabsRes.rows.map((s) => ({
        slabCode: s.slab_code,
        targetBusiness: s.target_business,
        weakMinPct: s.weaker_min_pct,
        strongCapPct: s.power_cap_pct,
        monthlyRewardPct: s.monthly_reward_pct,
        monthlyRewardAmount: s.monthly_reward_amount,
        isActive: s.is_active,
      })),
      settings: settingsRes.rows,
    };
  });

  // PUT /api/v1/admin/commissions/rules (Maker-Checker audited config updates!)
  app.put('/api/v1/admin/commissions/rules', { preHandler: [requireAdminAuth('commissions:rules_update')] }, async (request) => {
    const parsed = rulesUpdateSchema.safeParse(request.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid commission rules payload.');
    const admin = request.admin!;

    await withTx(async (client) => {
      await verifyAdminTotpStepUp(client, cfg, admin.adminId, parsed.data.totp_code);

      if (parsed.data.settings) {
        for (const [key, rawVal] of Object.entries(parsed.data.settings)) {
          const rule = SETTING_VALIDATORS[key];
          if (!rule) {
            throw new AppError(400, 'INVALID_SETTING_KEY', `Setting key '${key}' is not editable.`);
          }
          const numVal = Number(rawVal);
          if (
            rawVal === null ||
            rawVal === '' ||
            !Number.isFinite(numVal) ||
            numVal < rule.min ||
            numVal > rule.max ||
            (rule.integer && !Number.isInteger(numVal))
          ) {
            throw new AppError(
              400,
              'INVALID_SETTING_VALUE',
              `Setting '${key}' must be ${rule.integer ? 'an integer' : 'a number'} between ${rule.min} and ${rule.max}.`,
            );
          }
          await client.query(
            `INSERT INTO public.system_settings (key, value_json, updated_by_admin_id, updated_at)
             VALUES ($1, $2::jsonb, $3, now())
             ON CONFLICT (key) DO UPDATE SET
               value_json = EXCLUDED.value_json,
               updated_by_admin_id = EXCLUDED.updated_by_admin_id,
               updated_at = now()`,
            [key, JSON.stringify(numVal), admin.adminId],
          );
        }
      }
      if (parsed.data.plans) {
        for (const p of parsed.data.plans) {
          const dbStatus = p.status === 'inactive' ? 'retired' : (p.status ?? null);
          await client.query(
            `UPDATE public.plans
             SET yield_rate_bps = COALESCE($2, yield_rate_bps),
                 closing_day = COALESCE($3, closing_day),
                 capping_multiplier = CASE WHEN $4::boolean THEN $5::numeric ELSE capping_multiplier END,
                 activation_fee_amount = COALESCE($6, activation_fee_amount),
                 status = COALESCE($7, status),
                 updated_at = now()
             WHERE id = $1`,
            [
              p.id,
              p.yield_rate_bps ?? null,
              p.closing_day ?? null,
              p.capping_multiplier !== undefined,
              p.capping_multiplier ?? null,
              p.activation_fee_amount ?? null,
              dbStatus,
            ],
          );
        }
      }
      if (parsed.data.level_rules) {
        for (const lr of parsed.data.level_rules) {
          await client.query(
            `INSERT INTO public.level_income_rules (
              id, plan_id, level_depth, rate_pct, min_direct_required, is_active
            ) VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (plan_id, level_depth) DO UPDATE SET
              rate_pct = EXCLUDED.rate_pct,
              min_direct_required = EXCLUDED.min_direct_required,
              is_active = EXCLUDED.is_active,
              updated_at = now()`,
            [uuidv7(), lr.plan_id, lr.level_depth, lr.rate_pct, lr.min_direct_required, lr.is_active],
          );
        }
      }
      if (parsed.data.deleted_slab_codes && parsed.data.deleted_slab_codes.length > 0) {
        // public.salary_slabs grants SELECT, INSERT, UPDATE only (no DELETE) to vantora_app, so deactivate cleanly.
        await client.query(
          `UPDATE public.salary_slabs
           SET is_active = false, updated_at = now()
           WHERE slab_code = ANY($1::text[])`,
          [parsed.data.deleted_slab_codes],
        );
      }
      if (parsed.data.salary_slabs) {
        const keepCodes: string[] = [];
        for (const s of parsed.data.salary_slabs) {
          if (Math.abs(s.power_cap_pct + s.weaker_min_pct - 100) > 0.001) {
            throw new AppError(400, 'INVALID_SLAB_RATIO', 'power_cap_pct + weaker_min_pct must equal 100.');
          }
          keepCodes.push(s.slab_code);
          await client.query(
            `INSERT INTO public.salary_slabs (
              id, slab_code, target_business, power_cap_pct, weaker_min_pct,
              monthly_reward_pct, monthly_reward_amount, is_active
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            ON CONFLICT (slab_code) DO UPDATE SET
              target_business = EXCLUDED.target_business,
              power_cap_pct = EXCLUDED.power_cap_pct,
              weaker_min_pct = EXCLUDED.weaker_min_pct,
              monthly_reward_pct = EXCLUDED.monthly_reward_pct,
              monthly_reward_amount = EXCLUDED.monthly_reward_amount,
              is_active = EXCLUDED.is_active,
              updated_at = now()`,
            [uuidv7(), s.slab_code, s.target_business, s.power_cap_pct, s.weaker_min_pct, s.monthly_reward_pct, s.monthly_reward_amount, s.is_active],
          );
        }
        // Soft-deactivate any existing slab omitted from the saved array (least-privilege DB role has no DELETE).
        if (keepCodes.length > 0) {
          await client.query(
            `UPDATE public.salary_slabs
             SET is_active = false, updated_at = now()
             WHERE slab_code <> ALL($1::text[]) AND is_active = true`,
            [keepCodes],
          );
        } else {
          await client.query(
            `UPDATE public.salary_slabs SET is_active = false, updated_at = now() WHERE is_active = true`,
          );
        }
      }

      await writeAuditLog(client, {
        actorType: 'admin',
        actorId: admin.adminId,
        action: 'admin.commission_rules_updated',
        targetType: 'system_settings',
        targetId: 'commission_rules',
        ipAddr: request.ip,
        metadata: {
          hasSettings: Boolean(parsed.data.settings),
          plansUpdated: parsed.data.plans?.length ?? 0,
          levelRulesUpdated: parsed.data.level_rules?.length ?? 0,
          slabsUpdated: parsed.data.salary_slabs?.length ?? 0,
        },
      });
    });

    return { ok: true };
  });
}
