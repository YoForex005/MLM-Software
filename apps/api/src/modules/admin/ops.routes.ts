import type { FastifyInstance } from 'fastify';
import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';
import { writeAuditLog } from '../../lib/audit.js';
import { runReconciliationCheck } from '../../lib/commissions.js';
import { getPool, withTx } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';
import { buildExportPayload, parseExportFormat, sendExportReply } from '../../lib/export.js';
import { generateOpaqueToken } from '../../lib/jwt.js';
import { computeHmacHex } from '../../lib/otp.js';
import { readDecryptedUpload, sanitizeAndStorePopupImage } from '../../lib/uploads.js';
import { requireAdminAuth, verifyAdminTotpStepUp } from '../../plugins/auth-guards.js';

const MEMBER_SORT_MAP: Record<string, string> = {
  joining: 'u.created_at',
  member_code: 'u.member_code',
  full_name: 'u.full_name',
  status: 'u.status',
};

const memberPatchSchema = z.object({
  full_name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email().max(254).optional(),
  phone: z.string().trim().min(6).max(24).optional(),
  rank_name: z.string().trim().min(1).max(60).optional(),
  status: z.enum(['active', 'frozen_withdrawals', 'suspended', 'closed', 'pending_setup']).optional(),
  profile_json: z.record(z.string(), z.unknown()).optional(),
}).strict();

const activationCodeSchema = z.object({
  reason: z.string().trim().min(5).max(300),
  ticket_ref: z.string().trim().max(120).optional(),
  totp_code: z.string().trim().regex(/^\d{6}$/).optional(),
}).strict();

const kycReviewSchema = z.object({
  decision: z.enum(['approved', 'rejected', 'resubmit_required']),
  review_note: z.string().trim().max(500).optional(),
}).strict();

const supportReplySchema = z.object({
  body: z.string().trim().min(1).max(2000),
  is_internal_note: z.boolean().optional(),
}).strict();

const broadcastSchema = z.object({
  title: z.string().trim().max(160).optional(),
  message: z.string().trim().min(1).max(4000),
  target_audience: z.enum(['all', 'by_status', 'active_investors', 'by_rank']).default('all'),
}).strict();

const popupPatchSchema = z.object({
  title: z.string().trim().max(160).optional(),
  is_visible: z.boolean(),
}).strict();

function sanitizePlainText(input: string): string {
  // Preserve valid UTF-8 text and newlines/tabs; strip unsafe ASCII control characters only (never HTML-escape stored data).
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

const ALLOWED_MEMBER_SCOPES = new Set(['all', 'today', 'active', 'inactive']);

function sanitizePage(rawPage: unknown, rawPerPage: unknown): { page: number; perPage: number; offset: number } {
  const page = Math.max(1, Number.parseInt(String(rawPage ?? '1'), 10) || 1);
  const perPage = Math.min(250, Math.max(1, Number.parseInt(String(rawPerPage ?? '25'), 10) || 25));
  return { page, perPage, offset: (page - 1) * perPage };
}

export async function adminOpsRoutes(app: FastifyInstance): Promise<void> {
  const cfg = app.appEnv;

  // GET /api/v1/admin/dashboard
  app.get('/api/v1/admin/dashboard', { preHandler: [requireAdminAuth('members:read')] }, async () => {
    const pool = getPool();
    const [
      usersRes,
      pendingFundsRes,
      pendingTopupsRes,
      pendingWithdrawalsRes,
      pendingUsdtRes,
      usdtAllRes,
      directCreditRes,
      unreadSupportRes,
      approvedBizRes,
      todayJoiningRes,
    ] = await Promise.all([
      pool.query<{
        total_users: string;
        active_users: string;
        inactive_users: string;
        blocked_users: string;
      }>(
        `SELECT
           COUNT(*)::text AS total_users,
           COUNT(*) FILTER (WHERE activated_at IS NOT NULL AND status NOT IN ('suspended','closed'))::text AS active_users,
           COUNT(*) FILTER (WHERE activated_at IS NULL AND status NOT IN ('suspended','closed'))::text AS inactive_users,
           COUNT(*) FILTER (WHERE status IN ('suspended','closed'))::text AS blocked_users
         FROM public.users`,
      ),
      pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM public.manual_fund_requests WHERE status = 'pending'`),
      pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM public.topups WHERE status = 'pending'`),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.withdrawal_requests WHERE status IN ('requested', 'maker_approved', 'final_approved', 'dispatching')`,
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.usdt_deposit_intents WHERE status IN ('created', 'opened', 'tx_submitted', 'confirmed')`,
      ),
      pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM public.usdt_deposit_intents`),
      pool.query<{ total: string }>(
        `SELECT COALESCE(SUM(e.amount), 0)::text AS total
         FROM public.ledger_transactions tx
         JOIN public.ledger_entries e ON e.transaction_id = tx.id AND e.direction = 'credit'
         WHERE tx.tx_type = 'admin_direct_credit'`,
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.support_messages WHERE sender_type = 'member' AND read_at IS NULL`,
      ),
      pool.query<{ total: string }>(`SELECT COALESCE(SUM(amount), 0)::text AS total FROM public.topups WHERE status = 'completed'`),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.users WHERE (created_at AT TIME ZONE 'UTC')::date = (now() AT TIME ZONE 'UTC')::date`,
      ),
    ]);

    const u = usersRes.rows[0]!;
    const allMembers = Number(u.total_users);
    const activeUsers = Number(u.active_users);
    const inactiveUsers = Number(u.inactive_users);
    const blockedUsers = Number(u.blocked_users);
    const pendingFunds = Number(pendingFundsRes.rows[0]?.cnt ?? 0);
    const pendingTopups = Number(pendingTopupsRes.rows[0]?.cnt ?? 0);
    const pendingWithdrawals = Number(pendingWithdrawalsRes.rows[0]?.cnt ?? 0);
    const pendingUsdtDeposits = Number(pendingUsdtRes.rows[0]?.cnt ?? 0);
    const usdtTxns = Number(usdtAllRes.rows[0]?.cnt ?? 0);
    const directCreditTotal = directCreditRes.rows[0]?.total ?? '0.000000';
    const supportInboxUnread = Number(unreadSupportRes.rows[0]?.cnt ?? 0);
    const approvedBusiness = approvedBizRes.rows[0]?.total ?? '0.000000';
    const todayJoining = Number(todayJoiningRes.rows[0]?.cnt ?? 0);

    return {
      allMembers,
      todayJoining,
      activeUsers,
      inactiveUsers,
      blockedUsers,
      pendingFunds,
      usdtTxns,
      directCreditTotal,
      pendingTopups,
      pendingWithdrawals,
      supportInboxUnread,
      approvedBusiness,
      kpis: {
        totalUsers: allMembers,
        activeUsers,
        inactiveUsers,
        blockedUsers,
        pendingFunds,
        pendingTopups,
        pendingWithdrawals,
        pendingUsdtDeposits,
        approvedBusiness,
        todayJoining,
      },
    };
  });

  // GET /api/v1/admin/members
  app.get('/api/v1/admin/members', { preHandler: [requireAdminAuth('members:read')] }, async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const { page, perPage, offset } = sanitizePage(q.page, q.perPage);
    const rawScope = typeof q.tab === 'string' && q.tab.trim() ? q.tab.trim() : typeof q.scope === 'string' ? q.scope.trim() : 'all';
    const scope = ALLOWED_MEMBER_SCOPES.has(rawScope) ? rawScope : 'all';
    const search =
      typeof q.search === 'string' && q.search.trim()
        ? q.search.trim()
        : typeof q.q === 'string' && q.q.trim()
          ? q.q.trim()
          : null;
    const sponsorFilter = typeof q.sponsor === 'string' && q.sponsor.trim() ? q.sponsor.trim() : null;
    const statusFilter = typeof q.status === 'string' && q.status.trim() ? q.status.trim() : null;
    const rawSort = String(q.sortBy ?? q.sort ?? 'joining');
    const sortCol =
      MEMBER_SORT_MAP[rawSort] ??
      MEMBER_SORT_MAP[rawSort === 'joinedAt' ? 'joining' : rawSort === 'userCode' ? 'member_code' : rawSort === 'fullName' ? 'full_name' : rawSort] ??
      'u.created_at';
    const sortDir = String(q.sortDir ?? q.dir ?? 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const exportFmt = parseExportFormat(q.export);

    const conditions: string[] = ['1=1'];
    const params: unknown[] = [];

    if (scope === 'today') {
      conditions.push(`(u.created_at AT TIME ZONE 'UTC')::date = (now() AT TIME ZONE 'UTC')::date`);
    } else if (scope === 'active') {
      conditions.push(`u.activated_at IS NOT NULL AND u.status NOT IN ('suspended','closed')`);
    } else if (scope === 'inactive') {
      conditions.push(`u.activated_at IS NULL AND u.status NOT IN ('suspended','closed')`);
    }

    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(u.member_code ILIKE $${params.length} OR u.full_name ILIKE $${params.length} OR u.email::text ILIKE $${params.length} OR COALESCE(u.phone, '') ILIKE $${params.length})`);
    }
    if (sponsorFilter) {
      params.push(sponsorFilter);
      conditions.push(`UPPER(sp.member_code) = UPPER($${params.length})`);
    }
    if (statusFilter) {
      if (statusFilter === 'blocked') {
        conditions.push(`u.status IN ('suspended','closed')`);
      } else if (statusFilter === 'inactive') {
        conditions.push(`u.activated_at IS NULL AND u.status NOT IN ('suspended','closed')`);
      } else {
        params.push(statusFilter);
        conditions.push(`u.status = $${params.length}`);
      }
    }

    const whereSql = conditions.join(' AND ');
    const limit = exportFmt ? 5000 : perPage;
    const effOffset = exportFmt ? 0 : offset;
    const pool = getPool();

    const [rowsRes, countRes] = await Promise.all([
      pool.query<{
        id: string;
        member_code: string;
        full_name: string;
        sponsor_code: string | null;
        phone: string | null;
        email: string | null;
        created_at: string;
        total_topup: string;
        status: string;
        must_reset_password: boolean;
        contact_issue_flag: boolean;
      }>(
        `SELECT u.id, u.member_code, u.full_name, sp.member_code AS sponsor_code,
                u.phone, u.email, u.created_at, u.status, u.must_reset_password, u.contact_issue_flag,
                COALESCE((SELECT SUM(t.amount) FROM public.topups t WHERE t.target_user_id = u.id AND t.status = 'completed'), 0)::text AS total_topup
         FROM public.users u
         LEFT JOIN public.network_nodes nn ON nn.user_id = u.id
         LEFT JOIN public.users sp ON sp.id = nn.sponsor_id
         WHERE ${whereSql}
         ORDER BY ${sortCol} ${sortDir}
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, effOffset],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM public.users u
         LEFT JOIN public.network_nodes nn ON nn.user_id = u.id
         LEFT JOIN public.users sp ON sp.id = nn.sponsor_id
         WHERE ${whereSql}`,
        params,
      ),
    ]);

    if (exportFmt) {
      const headers = ['User ID', 'Name', 'Sponsor', 'Mobile', 'Email', 'Joining UTC', 'Total Topup', 'Status'];
      const matrix = rowsRes.rows.map((r) => [
        r.member_code,
        r.full_name,
        r.sponsor_code ?? '',
        r.phone ?? '',
        r.email ?? '',
        r.created_at,
        r.total_topup,
        r.status,
      ]);
      const file = await buildExportPayload(exportFmt, `vantora-members-${scope}`, `Members Report (${scope})`, headers, matrix);
      return sendExportReply(reply, file);
    }

    const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);
    const items = rowsRes.rows.map((r) => ({
      userCode: r.member_code,
      fullName: r.full_name,
      sponsorCode: r.sponsor_code,
      mobileNo: r.phone ?? '',
      email: r.email ?? '',
      joinedAt: r.created_at,
      totalTopup: r.total_topup,
      status: r.status,
    }));

    return {
      scope,
      items,
      total,
      page,
      perPage,
      rows: rowsRes.rows,
      pagination: { page, perPage, total },
    };
  });

  // GET /api/v1/admin/members/:userCode
  app.get('/api/v1/admin/members/:userCode', { preHandler: [requireAdminAuth('members:read')] }, async (request) => {
    const { userCode } = request.params as { userCode: string };
    const pool = getPool();
    const res = await pool.query<{
      id: string;
      member_code: string;
      legacy_user_code: string | null;
      full_name: string;
      email: string | null;
      is_email_verified: boolean;
      contact_issue_flag: boolean;
      phone: string | null;
      must_reset_password: boolean;
      status: string;
      rank_name: string;
      kyc_tier: string;
      profile_json: Record<string, unknown>;
      created_at: string;
      activated_at: string | null;
      sponsor_code: string | null;
      payout_address: string | null;
    }>(
      `SELECT u.id, u.member_code, u.legacy_user_code, u.full_name, u.email,
              u.is_email_verified, u.contact_issue_flag, u.phone, u.must_reset_password,
              u.status, u.rank_name, u.kyc_tier, u.profile_json, u.created_at, u.activated_at,
              sp.member_code AS sponsor_code, mpa.address_eip55 AS payout_address
       FROM public.users u
       LEFT JOIN public.network_nodes nn ON nn.user_id = u.id
       LEFT JOIN public.users sp ON sp.id = nn.sponsor_id
       LEFT JOIN public.member_payout_addresses mpa
         ON mpa.user_id = u.id AND mpa.chain_id = 56 AND mpa.token = 'USDT' AND mpa.is_active = true
       WHERE UPPER(u.member_code) = UPPER($1)
       LIMIT 1`,
      [userCode],
    );
    const member = res.rows[0];
    if (!member) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found.');

    const [walletsRes, kycRes, topupSumRes] = await Promise.all([
      pool.query<{ account_type: string; cached_balance: string }>(
        `SELECT account_type, cached_balance::text FROM public.ledger_accounts
         WHERE owner_type = 'member' AND user_id = $1 AND currency = 'USDT'`,
        [member.id],
      ),
      pool.query(
        `SELECT id, doc_type, status, review_note, reviewed_at, created_at
         FROM public.kyc_submissions WHERE user_id = $1 ORDER BY created_at DESC`,
        [member.id],
      ),
      pool.query<{ total: string }>(
        `SELECT COALESCE(SUM(amount), 0)::text AS total FROM public.topups WHERE target_user_id = $1 AND status = 'completed'`,
        [member.id],
      ),
    ]);

    const pj = member.profile_json ?? {};
    const kycRows = kycRes.rows as Array<{
      id: string;
      doc_type: string;
      status: string;
      review_note: string | null;
      reviewed_at: string | null;
    }>;
    const kycDefs: Array<{ docType: 'pan' | 'aadhar_front' | 'aadhar_back'; label: string }> = [
      { docType: 'pan', label: 'PAN Card' },
      { docType: 'aadhar_front', label: 'Aadhar Front' },
      { docType: 'aadhar_back', label: 'Aadhar Back' },
    ];
    const kycDocuments = kycDefs.map((def) => {
      const found = kycRows.find((k) => k.doc_type === def.docType);
      return {
        docType: def.docType,
        label: def.label,
        status: found?.status ?? 'missing',
        previewUrl: found ? `/api/v1/admin/kyc/${found.id}/file` : null,
        reviewNote: found?.review_note ?? null,
        reviewedAt: found?.reviewed_at ?? null,
      };
    });
    const totalTopup = topupSumRes.rows[0]?.total ?? '0.000000';

    return {
      userCode: member.member_code,
      fullName: member.full_name,
      sponsorCode: member.sponsor_code,
      gender: String(pj.gender ?? ''),
      email: member.email ?? '',
      mobileNo: member.phone ?? '',
      addressLine1: String(pj.addressLine1 ?? ''),
      addressLine2: String(pj.addressLine2 ?? ''),
      country: String(pj.country ?? ''),
      state: String(pj.state ?? ''),
      district: String(pj.district ?? ''),
      city: String(pj.city ?? ''),
      pinCode: String(pj.pinCode ?? ''),
      joinedAt: member.created_at,
      activationDate: member.activated_at,
      rank: member.rank_name,
      status: member.status,
      totalTopup,
      profileState: member.must_reset_password ? 'pending_setup' : 'complete',
      wallet: {
        accountName: String(pj.accountName ?? ''),
        accountNo: String(pj.accountNo ?? ''),
        bank: String(pj.bank ?? ''),
        ifsc: String(pj.ifsc ?? ''),
        upiId: String(pj.upiId ?? ''),
        btcWallet: String(pj.btcWallet ?? ''),
        trxWallet: String(pj.trxWallet ?? ''),
        xrpWallet: String(pj.xrpWallet ?? ''),
        bnbWallet: member.payout_address ?? String(pj.bnbWallet ?? ''),
      },
      kycDocuments,
      member,
      wallets: Object.fromEntries(walletsRes.rows.map((w) => [w.account_type, w.cached_balance])),
      kycSubmissions: kycRes.rows,
    };
  });

  // PATCH /api/v1/admin/members/:userCode
  app.patch('/api/v1/admin/members/:userCode', { preHandler: [requireAdminAuth('members:write')] }, async (request) => {
    const { userCode } = request.params as { userCode: string };
    const parsed = memberPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid member update fields.');
    }
    const patch = parsed.data;

    const updated = await withTx(async (client) => {
      const existingRes = await client.query<{ id: string; member_code: string; email: string | null }>(
        `SELECT id, member_code, email FROM public.users WHERE UPPER(member_code) = UPPER($1) FOR UPDATE`,
        [userCode],
      );
      const target = existingRes.rows[0];
      if (!target) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found.');

      const sets: string[] = ['updated_at = now()'];
      const vals: unknown[] = [target.id];
      const push = (col: string, val: unknown, cast = '') => {
        vals.push(val);
        sets.push(`${col} = $${vals.length}${cast}`);
      };

      if (patch.full_name !== undefined) push('full_name', patch.full_name);
      if (patch.email !== undefined) {
        const nextEmail = patch.email.toLowerCase();
        push('email', nextEmail);
        if ((target.email ?? '').toLowerCase() !== nextEmail) {
          sets.push('is_email_verified = false');
        }
      }
      if (patch.phone !== undefined) push('phone', patch.phone);
      if (patch.rank_name !== undefined) push('rank_name', patch.rank_name);
      if (patch.status !== undefined) {
        push('status', patch.status);
        if (patch.status === 'suspended' || patch.status === 'closed') {
          sets.push('revoked_before = now()');
        }
      }
      if (patch.profile_json !== undefined) {
        vals.push(JSON.stringify(patch.profile_json));
        sets.push(`profile_json = COALESCE(profile_json, '{}'::jsonb) || $${vals.length}::jsonb`);
      }

      await client.query(`UPDATE public.users SET ${sets.join(', ')} WHERE id = $1`, vals);
      await writeAuditLog(client, {
        actorType: 'admin',
        actorId: request.admin!.adminId,
        action: 'admin.member_updated',
        targetType: 'users',
        targetId: target.id,
        ipAddr: request.ip,
        metadata: { fields: Object.keys(patch) },
      });

      return { id: target.id, memberCode: target.member_code };
    });

    return { ok: true, member: updated };
  });

  // POST /api/v1/admin/members/:userCode/activation-code (Path B 24h single-use HMAC code!)
  app.post(
    '/api/v1/admin/members/:userCode/activation-code',
    { preHandler: [requireAdminAuth('members:activation_code_issue')] },
    async (request, reply) => {
      const { userCode } = request.params as { userCode: string };
      const parsed = activationCodeSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Reason is required to issue an activation code.');
      }

      const rawCode = `VNT-ACT-${generateOpaqueToken(12)}`;
      const result = await withTx(async (client) => {
        await verifyAdminTotpStepUp(client, cfg, request.admin!.adminId, parsed.data.totp_code);

        const userRes = await client.query<{ id: string; member_code: string }>(
          `SELECT id, member_code FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
          [userCode],
        );
        const user = userRes.rows[0];
        if (!user) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found.');

        await client.query(
          `UPDATE public.activation_codes SET revoked_at = now()
           WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`,
          [user.id],
        );

        const codeHash = computeHmacHex(cfg.OTP_HMAC_SECRET, `${user.id}:activation:${rawCode}`);
        const codeId = uuidv7();
        const ins = await client.query<{ expires_at: string }>(
          `INSERT INTO public.activation_codes (
            id, user_id, code_hash, attempts, issued_by_admin_id, reason, ticket_ref, expires_at
          ) VALUES ($1, $2, $3, 0, $4, $5, $6, now() + interval '23 hours 59 minutes')
          RETURNING expires_at`,
          [codeId, user.id, codeHash, request.admin!.adminId, parsed.data.reason, parsed.data.ticket_ref ?? null],
        );

        await writeAuditLog(client, {
          actorType: 'admin',
          actorId: request.admin!.adminId,
          action: 'admin.activation_code_issued',
          targetType: 'users',
          targetId: user.id,
          ipAddr: request.ip,
          reason: parsed.data.reason,
          ticketRef: parsed.data.ticket_ref ?? null,
          metadata: { activationCodeId: codeId, memberCode: user.member_code },
        });

        return { codeId, memberCode: user.member_code, expiresAt: ins.rows[0]!.expires_at };
      });

      return reply.code(201).send({
        activationCode: rawCode, // Shown ONCE to issuing operator, stored strictly HMAC-SHA256!
        ...result,
      });
    },
  );

  // POST /api/v1/admin/members/:userCode/kyc/:docType (Admin-only legacy KYC review!)
  app.post(
    '/api/v1/admin/members/:userCode/kyc/:docType',
    { preHandler: [requireAdminAuth('kyc:review')] },
    async (request) => {
      const { userCode, docType } = request.params as { userCode: string; docType: string };
      if (!['pan', 'aadhar_front', 'aadhar_back'].includes(docType)) {
        throw new AppError(400, 'INVALID_DOC_TYPE', 'Document type must be pan, aadhar_front, or aadhar_back.');
      }
      const parsed = kycReviewSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid KYC review decision.');
      }

      const updated = await withTx(async (client) => {
        const userRes = await client.query<{ id: string }>(
          `SELECT id FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
          [userCode],
        );
        const user = userRes.rows[0];
        if (!user) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found.');

        const docRes = await client.query<{ id: string; status: string }>(
          `SELECT id, status FROM public.kyc_submissions
           WHERE user_id = $1 AND doc_type = $2
           ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
          [user.id, docType],
        );
        const doc = docRes.rows[0];
        if (!doc) {
          throw new AppError(404, 'KYC_DOC_NOT_FOUND', `No ${docType} submission found for this member.`);
        }
        // Approving locks the document unless explicitly rejected/resubmit_required
        if (doc.status === 'approved' && parsed.data.decision === 'approved') {
          return { id: doc.id, docType, status: 'approved' };
        }

        await client.query(
          `UPDATE public.kyc_submissions
           SET status = $2, reviewed_by_admin_id = $3, review_note = $4, reviewed_at = now(), updated_at = now()
           WHERE id = $1`,
          [doc.id, parsed.data.decision, request.admin!.adminId, parsed.data.review_note ?? null],
        );
        await writeAuditLog(client, {
          actorType: 'admin',
          actorId: request.admin!.adminId,
          action: 'admin.kyc_reviewed',
          targetType: 'kyc_submissions',
          targetId: doc.id,
          ipAddr: request.ip,
          reason: parsed.data.review_note ?? null,
          metadata: { docType, decision: parsed.data.decision },
        });
        return { id: doc.id, docType, status: parsed.data.decision };
      });

      return { ok: true, kyc: updated };
    },
  );

  // GET /api/v1/admin/kyc/:docId/file (authenticated streaming proxy)
  app.get('/api/v1/admin/kyc/:docId/file', { preHandler: [requireAdminAuth('kyc:read')] }, async (request, reply) => {
    const { docId } = request.params as { docId: string };
    const res = await getPool().query<{ object_key: string }>(
      `SELECT object_key FROM public.kyc_submissions WHERE id = $1`,
      [docId],
    );
    const row = res.rows[0];
    if (!row) throw new AppError(404, 'KYC_DOC_NOT_FOUND', 'KYC document not found.');
    const file = await readDecryptedUpload(cfg, row.object_key);
    reply
      .header('Content-Type', file.mimeType)
      .header('Content-Disposition', `attachment; filename="kyc-${docId}.${file.isPdf ? 'pdf' : 'webp'}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, no-store');
    if (file.isPdf) {
      reply.header('Content-Security-Policy', 'sandbox');
    }
    return reply.send(file.buffer);
  });

  // GET /api/v1/admin/support/inbox
  app.get('/api/v1/admin/support/inbox', { preHandler: [requireAdminAuth('support:read')] }, async (request) => {
    const q = request.query as Record<string, unknown>;
    const search = typeof q.q === 'string' && q.q.trim() ? `%${q.q.trim()}%` : null;
    const pool = getPool();
    const [threadsRes, broadcastsRes] = await Promise.all([
      pool.query(
        `SELECT DISTINCT ON (u.id)
                u.member_code, u.full_name, m.body AS last_message,
                m.sender_type, m.created_at AS last_at,
                (SELECT COUNT(*)::int FROM public.support_messages sm
                 WHERE sm.user_id = u.id AND sm.sender_type = 'member' AND sm.read_at IS NULL) AS unread_count
         FROM public.support_messages m
         JOIN public.users u ON u.id = m.user_id
         WHERE ($1::text IS NULL OR u.member_code ILIKE $1 OR u.full_name ILIKE $1)
         ORDER BY u.id, m.created_at DESC`,
        [search],
      ),
      pool.query(
        `SELECT id, title, message, target_audience, is_active, published_at
         FROM public.admin_broadcasts ORDER BY published_at DESC LIMIT 25`,
      ),
    ]);
    const threads = (threadsRes.rows as Array<{
      member_code: string;
      full_name: string;
      last_message: string;
      sender_type: string;
      last_at: string;
      unread_count: number;
    }>).map((t) => ({
      userCode: t.member_code,
      fullName: t.full_name,
      lastMessage: t.last_message,
      lastAt: t.last_at,
      unreadCount: Number(t.unread_count ?? 0),
    }));
    return { items: threads, threads: threadsRes.rows, broadcasts: broadcastsRes.rows };
  });

  // GET /api/v1/admin/support/chat/:userCode
  app.get('/api/v1/admin/support/chat/:userCode', { preHandler: [requireAdminAuth('support:read')] }, async (request) => {
    const { userCode } = request.params as { userCode: string };
    const pool = getPool();
    const userRes = await pool.query<{ id: string; member_code: string; full_name: string }>(
      `SELECT id, member_code, full_name FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
      [userCode],
    );
    const user = userRes.rows[0];
    if (!user) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found.');
    const msgsRes = await pool.query(
      `SELECT id, sender_type, sender_admin_id, body, is_internal_note, read_at, created_at
       FROM public.support_messages
       WHERE user_id = $1
       ORDER BY created_at ASC
       LIMIT 500`,
      [user.id],
    );
    await pool.query(
      `UPDATE public.support_messages SET read_at = now()
       WHERE user_id = $1 AND sender_type = 'member' AND read_at IS NULL`,
      [user.id],
    );
    const items = (msgsRes.rows as Array<{
      id: string;
      sender_type: 'member' | 'admin';
      body: string;
      created_at: string;
    }>).map((m) => ({
      id: m.id,
      senderRole: m.sender_type,
      body: m.body,
      createdAt: m.created_at,
    }));
    return { member: user, items, messages: msgsRes.rows };
  });

  // POST /api/v1/admin/support/chat/:userCode
  app.post('/api/v1/admin/support/chat/:userCode', { preHandler: [requireAdminAuth('support:reply')] }, async (request, reply) => {
    const { userCode } = request.params as { userCode: string };
    const parsed = supportReplySchema.safeParse(request.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Message must be 1 to 2000 characters.');
    const safeBody = sanitizePlainText(parsed.data.body);
    if (!safeBody) throw new AppError(400, 'VALIDATION_ERROR', 'Message cannot be blank.');

    const id = uuidv7();
    await withTx(async (client) => {
      const userRes = await client.query<{ id: string }>(
        `SELECT id FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
        [userCode],
      );
      const user = userRes.rows[0];
      if (!user) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found.');
      await client.query(
        `INSERT INTO public.support_messages (id, user_id, sender_type, sender_admin_id, body, is_internal_note)
         VALUES ($1, $2, 'admin', $3, $4, $5)`,
        [id, user.id, request.admin!.adminId, safeBody, parsed.data.is_internal_note ?? false],
      );
    });
    return reply.code(201).send({ id, body: safeBody, senderType: 'admin' });
  });

  // POST /api/v1/admin/support/broadcast
  app.post('/api/v1/admin/support/broadcast', { preHandler: [requireAdminAuth('broadcasts:manage')] }, async (request, reply) => {
    const parsed = broadcastSchema.safeParse(request.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid broadcast payload.');
    const safeMessage = sanitizePlainText(parsed.data.message);
    if (!safeMessage) throw new AppError(400, 'VALIDATION_ERROR', 'Broadcast message cannot be blank.');
    const safeTitle = parsed.data.title ? sanitizePlainText(parsed.data.title) : null;
    const id = uuidv7();
    await withTx(async (client) => {
      await client.query(
        `INSERT INTO public.admin_broadcasts (id, title, message, target_audience, is_active, created_by_admin_id)
         VALUES ($1, $2, $3, $4, true, $5)`,
        [id, safeTitle, safeMessage, parsed.data.target_audience, request.admin!.adminId],
      );
      await writeAuditLog(client, {
        actorType: 'admin',
        actorId: request.admin!.adminId,
        action: 'admin.broadcast_published',
        targetType: 'admin_broadcasts',
        targetId: id,
        ipAddr: request.ip,
      });
    });
    return reply.code(201).send({ id, ok: true });
  });

  // GET /api/v1/admin/popups
  app.get('/api/v1/admin/popups', { preHandler: [requireAdminAuth('popups:manage')] }, async () => {
    const res = await getPool().query<{
      id: string;
      title: string | null;
      mime_type: string;
      byte_size: number;
      width_px: number;
      height_px: number;
      is_visible: boolean;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT id, title, mime_type, byte_size, width_px, height_px, is_visible, created_at, updated_at
       FROM public.dashboard_popups ORDER BY updated_at DESC LIMIT 50`,
    );
    const latest = res.rows[0] ?? null;
    return {
      id: latest?.id ?? '',
      title: latest?.title ?? '',
      imageUrl: latest ? `/api/v1/admin/popups/${latest.id}/image` : null,
      enabled: latest?.is_visible ?? false,
      updatedAt: latest?.updated_at ?? '',
      rows: res.rows,
    };
  });

  // GET /api/v1/admin/popups/:id/image
  app.get('/api/v1/admin/popups/:id/image', { preHandler: [requireAdminAuth('popups:manage')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const res = await getPool().query<{ image_object_key: string }>(
      `SELECT image_object_key FROM public.dashboard_popups WHERE id = $1`,
      [id],
    );
    const row = res.rows[0];
    if (!row) throw new AppError(404, 'POPUP_NOT_FOUND', 'Popup image not found.');
    const file = await readDecryptedUpload(cfg, row.image_object_key);
    return reply
      .header('Content-Type', file.mimeType)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, no-store')
      .send(file.buffer);
  });

  // POST /api/v1/admin/popups (2 MB max, sharp 600x450)
  app.post('/api/v1/admin/popups', { preHandler: [requireAdminAuth('popups:manage')] }, async (request, reply) => {
    if (!request.isMultipart()) {
      throw new AppError(400, 'MULTIPART_REQUIRED', 'Upload popup image as multipart/form-data.');
    }
    let title = '';
    let isVisible = true;
    let fileBuffer: Buffer | null = null;
    for await (const part of request.parts()) {
      if (part.type === 'file') {
        fileBuffer = await part.toBuffer();
      } else if (part.fieldname === 'title') {
        title = String(part.value ?? '').trim();
      } else if (part.fieldname === 'is_visible' || part.fieldname === 'enabled') {
        isVisible = String(part.value ?? 'true').toLowerCase() !== 'false';
      }
    }
    if (!fileBuffer) {
      const updated = await getPool().query<{ id: string }>(
        `UPDATE public.dashboard_popups
         SET is_visible = $1, title = COALESCE(NULLIF($2, ''), title), updated_at = now()
         WHERE id = (SELECT id FROM public.dashboard_popups ORDER BY updated_at DESC LIMIT 1)
         RETURNING id`,
        [isVisible, title],
      );
      if (!updated.rows[0]) {
        throw new AppError(400, 'IMAGE_REQUIRED', 'Popup image (JPG/PNG/WEBP <= 2 MB) is required.');
      }
      return reply.code(200).send({ id: updated.rows[0].id, widthPx: 600, heightPx: 450, isVisible, enabled: isVisible });
    }
    const stored = await sanitizeAndStorePopupImage(cfg, fileBuffer);
    const id = uuidv7();
    await withTx(async (client) => {
      await client.query(
        `INSERT INTO public.dashboard_popups (
          id, title, image_object_key, image_key_version, mime_type, byte_size,
          width_px, height_px, is_visible, created_by_admin_id
        ) VALUES ($1, $2, $3, $4, $5, $6, 600, 450, $7, $8)`,
        [id, title || null, stored.objectKey, stored.keyVersionNum, stored.mimeType, stored.byteSize, isVisible, request.admin!.adminId],
      );
      await writeAuditLog(client, {
        actorType: 'admin',
        actorId: request.admin!.adminId,
        action: 'admin.popup_created',
        targetType: 'dashboard_popups',
        targetId: id,
        ipAddr: request.ip,
      });
    });
    return reply.code(201).send({ id, widthPx: 600, heightPx: 450, isVisible });
  });

  // PATCH /api/v1/admin/popups/:id
  app.patch('/api/v1/admin/popups/:id', { preHandler: [requireAdminAuth('popups:manage')] }, async (request) => {
    const { id } = request.params as { id: string };
    const parsed = popupPatchSchema.safeParse(request.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid popup update payload.');
    await getPool().query(
      `UPDATE public.dashboard_popups
       SET is_visible = $2, title = COALESCE($3, title), updated_at = now()
       WHERE id = $1`,
      [id, parsed.data.is_visible, parsed.data.title ?? null],
    );
    return { ok: true };
  });

  // GET /api/v1/admin/audit-logs
  app.get('/api/v1/admin/audit-logs', { preHandler: [requireAdminAuth('audit:read')] }, async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const { page, perPage, offset } = sanitizePage(q.page, q.perPage);
    const action = typeof q.action === 'string' && q.action.trim() ? q.action.trim() : null;
    const search = typeof q.search === 'string' && q.search.trim() ? `%${q.search.trim()}%` : null;
    const exportFmt = parseExportFormat(q.export);
    const limit = exportFmt ? 5000 : perPage;
    const effOffset = exportFmt ? 0 : offset;
    const pool = getPool();
    const [rowsRes, countRes] = await Promise.all([
      pool.query<{
        id: string;
        actor_type: string;
        actor_id: string | null;
        action: string;
        target_type: string | null;
        target_id: string | null;
        ip_addr: string | null;
        reason: string | null;
        ticket_ref: string | null;
        metadata: Record<string, unknown> | null;
        created_at: string;
      }>(
        `SELECT id, actor_type, actor_id, action, target_type, target_id,
                host(ip_addr) AS ip_addr, reason, ticket_ref, metadata, created_at
         FROM public.audit_logs
         WHERE ($1::text IS NULL OR action = $1::text)
           AND ($2::text IS NULL OR action ILIKE $2 OR COALESCE(target_type, '') ILIKE $2 OR COALESCE(reason, '') ILIKE $2)
         ORDER BY created_at DESC, id DESC
         LIMIT $3 OFFSET $4`,
        [action, search, limit, effOffset],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.audit_logs
         WHERE ($1::text IS NULL OR action = $1::text)
           AND ($2::text IS NULL OR action ILIKE $2 OR COALESCE(target_type, '') ILIKE $2 OR COALESCE(reason, '') ILIKE $2)`,
        [action, search],
      ),
    ]);
    if (exportFmt) {
      const headers = ['Date UTC', 'Actor Type', 'Actor ID', 'Action', 'Target Type', 'Target ID', 'IP Address', 'Reason', 'Ticket Ref'];
      const matrix = rowsRes.rows.map((r) => [
        r.created_at, r.actor_type, r.actor_id ?? '', r.action, r.target_type ?? '', r.target_id ?? '', r.ip_addr ?? '', r.reason ?? '', r.ticket_ref ?? '',
      ]);
      const file = await buildExportPayload(exportFmt, 'vantora-audit-logs', 'Immutable Audit Log Report', headers, matrix);
      return sendExportReply(reply, file);
    }
    const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);
    const items = rowsRes.rows.map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      actor: r.actor_id ? `${r.actor_type}:${r.actor_id.slice(0, 8)}` : r.actor_type,
      action: r.action,
      targetType: r.target_type ?? '—',
      targetId: r.target_id ?? '—',
      ipAddress: r.ip_addr ?? '—',
      summary: r.reason ?? (r.ticket_ref ? `Ticket ${r.ticket_ref}` : JSON.stringify(r.metadata ?? {})),
    }));
    return {
      items,
      total,
      page,
      perPage,
      rows: rowsRes.rows,
      pagination: { page, perPage, total },
    };
  });

  // GET /api/v1/admin/reconciliation
  app.get('/api/v1/admin/reconciliation', { preHandler: [requireAdminAuth('reconciliation:read')] }, async () => {
    const checks = await runReconciliationCheck();
    const pool = getPool();
    const runsRes = await pool.query(
      `SELECT id, run_type, status, drift_count, summary_json, started_at, completed_at
       FROM public.reconciliation_runs
       ORDER BY started_at DESC
       LIMIT 20`,
    );
    const np = checks.networkPartition;
    return {
      checkedAt: new Date().toISOString(),
      zeroSumDrift: checks.zeroSumDrift,
      unbalancedTxCount: checks.unbalancedTxCount,
      cachedBalanceParity: checks.cachedBalanceDriftCount === 0,
      cachedDriftCount: checks.cachedBalanceDriftCount,
      treePartitionBalanced: checks.treePartitionBalanced,
      leftPlusRight: np.leftNodes + np.rightNodes,
      activePlusInactive: np.placedActiveNodes + np.placedInactiveNodes,
      rootAndUnplacedNodes: np.rootAndUnplacedNodes,
      unprocessedLegEvents: checks.unprocessedLegEventsCount,
      live: checks,
      history: runsRes.rows,
    };
  });
}
