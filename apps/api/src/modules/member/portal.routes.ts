import type { FastifyInstance } from 'fastify';
import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';
import { writeAuditLog } from '../../lib/audit.js';
import { validateAndNormalizeBep20Address } from '../../lib/bsc.js';
import { currentUtcPeriodMonth, endOfUtcMonth, getPool, withTx } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';
import { buildExportPayload, parseExportFormat, sendExportReply } from '../../lib/export.js';
import { getMemberWalletBalance } from '../../lib/ledger.js';
import { isNodeInBinarySubtree } from '../../lib/network.js';
import { computeOtpPayloadHash, issueOtpChallenge, verifyAndConsumeOtpChallenge } from '../../lib/otp.js';
import { readDecryptedUpload } from '../../lib/uploads.js';
import { requireMemberAuth } from '../../plugins/auth-guards.js';

const walletBindSchema = z.object({
  payout_address: z.string().trim().min(42).max(42),
  otp_code: z.string().trim().regex(/^\d{6}$/),
}).strict();

const walletOtpSchema = z.object({
  payout_address: z.string().trim().min(42).max(42),
}).strict();

const supportPostSchema = z.object({
  body: z.string().trim().min(1).max(2000),
}).strict();

const INCOME_MAP: Record<string, 'roi_income' | 'level_income' | 'salary_income'> = {
  roi: 'roi_income',
  level: 'level_income',
  salary: 'salary_income',
};

function sanitizePage(rawPage: unknown, rawPerPage: unknown): { page: number; perPage: number; offset: number } {
  const page = Math.max(1, Number.parseInt(String(rawPage ?? '1'), 10) || 1);
  const perPage = Math.min(250, Math.max(1, Number.parseInt(String(rawPerPage ?? '25'), 10) || 25));
  return { page, perPage, offset: (page - 1) * perPage };
}

function sanitizePlainText(input: string): string {
  // Preserve valid UTF-8 text and newlines/tabs; strip unsafe ASCII control characters only (never HTML-escape stored data).
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

async function getRoiCompoundingEligibility(userId: string) {
  const pool = getPool();
  const periodMonth = currentUtcPeriodMonth();
  const settingsRes = await pool.query<{ value_json: unknown }>(
    `SELECT value_json FROM public.system_settings WHERE key = 'compounding_window_days'`,
  );
  const windowDays = Math.max(1, Number(settingsRes.rows[0]?.value_json ?? 5) || 5);

  // Check any non-rejected / non-cancelled withdrawal in the same UTC calendar month
  const wdrRes = await pool.query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt
     FROM public.withdrawal_requests
     WHERE user_id = $1
       AND period_month = $2::date
       AND status NOT IN ('rejected', 'cancelled')`,
    [userId, periodMonth],
  );
  const hasSameMonthWithdrawal = Number.parseInt(wdrRes.rows[0]?.cnt ?? '0', 10) > 0;

  // Latest completed ROI record not yet compounded
  const roiRes = await pool.query<{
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
       AND c.id IS NULL
     ORDER BY r.credited_at DESC
     LIMIT 1`,
    [userId, periodMonth],
  );
  const roi = roiRes.rows[0];
  if (!roi) {
    return {
      eligible: false,
      reason: 'NO_AVAILABLE_ROI',
      hasSameMonthWithdrawal,
      roiCreditDate: null,
      windowEndsAt: null,
      availableRoi: '0.000000',
      incomeRecordId: null,
      originalTopup: '0.000000',
      periodMonth,
      periodEnd: endOfUtcMonth(periodMonth),
    };
  }

  const creditTime = new Date(roi.credited_at).getTime();
  const windowEnds = new Date(creditTime + windowDays * 24 * 60 * 60 * 1000);
  const insideWindow = Date.now() <= windowEnds.getTime();
  const eligible = insideWindow && !hasSameMonthWithdrawal;

  return {
    eligible,
    reason: hasSameMonthWithdrawal
      ? 'BLOCKED_BY_SAME_MONTH_WITHDRAWAL'
      : insideWindow
        ? 'ELIGIBLE'
        : 'WINDOW_EXPIRED',
    hasSameMonthWithdrawal,
    roiCreditDate: new Date(roi.credited_at).toISOString(),
    windowEndsAt: windowEnds.toISOString(),
    availableRoi: roi.amount,
    incomeRecordId: roi.id,
    originalTopup: roi.principal_amount ?? '0.000000',
    periodMonth: roi.period_month,
    periodEnd: endOfUtcMonth(roi.period_month),
  };
}

export async function memberPortalRoutes(app: FastifyInstance): Promise<void> {
  const cfg = app.appEnv;

  // GET /api/v1/member/dashboard
  app.get('/api/v1/member/dashboard', { preHandler: [requireMemberAuth] }, async (request) => {
    const member = request.member!;
    const pool = getPool();
    const client = await pool.connect();
    try {
      const [fundBalance, workingBalance] = await Promise.all([
        getMemberWalletBalance(client, member.userId, 'member_fund', 'USDT'),
        getMemberWalletBalance(client, member.userId, 'member_working', 'USDT'),
      ]);

      const profileRes = await client.query<{
        member_code: string;
        full_name: string;
        email: string | null;
        phone: string | null;
        status: string;
        rank_name: string;
        created_at: string;
        activated_at: string | null;
        direct_count: number;
        sponsor_code: string | null;
        sponsor_name: string | null;
      }>(
        `SELECT u.member_code, u.full_name, u.email, u.phone, u.status, u.rank_name,
                u.created_at, u.activated_at, COALESCE(nn.direct_count, 0) AS direct_count,
                sp.member_code AS sponsor_code, sp.full_name AS sponsor_name
         FROM public.users u
         LEFT JOIN public.network_nodes nn ON nn.user_id = u.id
         LEFT JOIN public.users sp ON sp.id = nn.sponsor_id
         WHERE u.id = $1`,
        [member.userId],
      );
      const profile = profileRes.rows[0];
      if (!profile) throw new AppError(404, 'USER_NOT_FOUND', 'Member profile not found.');

      const [purchaseRes, capRes] = await Promise.all([
        client.query<{ total: string }>(
          `SELECT COALESCE(SUM(amount), 0)::text AS total
           FROM public.topups WHERE target_user_id = $1 AND status = 'completed'`,
          [member.userId],
        ),
        client.query<{ total_earned: string; max_cap: string }>(
          `SELECT COALESCE(SUM(total_earned), 0)::text AS total_earned,
                  COALESCE(SUM(COALESCE(max_earning_cap, 0)), 0)::text AS max_cap
           FROM public.subscriptions
           WHERE user_id = $1 AND status IN ('active', 'capped')`,
          [member.userId],
        ),
      ]);
      const payoutRes = await client.query<{ address_eip55: string }>(
        `SELECT address_eip55 FROM public.member_payout_addresses
         WHERE user_id = $1 AND chain_id = 56 AND token = 'USDT' AND is_active = true LIMIT 1`,
        [member.userId],
      );
      const capSettingRes = await client.query<{ value_json: unknown }>(
        `SELECT value_json FROM public.system_settings WHERE key = 'capping_multiplier'`,
      );

      const incomeTotalsRes = await client.query<{ income_type: string; total: string }>(
        `SELECT income_type, COALESCE(SUM(amount), 0)::text AS total
         FROM public.income_records
         WHERE user_id = $1 AND status = 'completed'
         GROUP BY income_type`,
        [member.userId],
      );
      const incMap = new Map(incomeTotalsRes.rows.map((r) => [r.income_type, r.total]));

      const wdrTotalRes = await client.query<{ total: string }>(
        `SELECT COALESCE(SUM(gross_amount), 0)::text AS total
         FROM public.withdrawal_requests
         WHERE user_id = $1 AND status NOT IN ('rejected', 'cancelled')`,
        [member.userId],
      );

      // Binary team counts & partition check (Left + Right == Active + Inactive)
      const binaryRes = await client.query<{
        left_team: string;
        right_team: string;
        active_ids: string;
        inactive_ids: string;
      }>(
        `WITH RECURSIVE tree AS (
           SELECT n.user_id, n.position_leg AS root_leg, n.is_active, 1 AS depth
           FROM public.network_nodes n
           WHERE n.placement_id = $1 AND n.position_leg IN ('left', 'right')
           UNION ALL
           SELECT c.user_id, t.root_leg, c.is_active, t.depth + 1
           FROM tree t
           JOIN public.network_nodes c ON c.placement_id = t.user_id
           WHERE t.depth < 10000
         )
         SELECT
           COUNT(*) FILTER (WHERE root_leg = 'left')::text AS left_team,
           COUNT(*) FILTER (WHERE root_leg = 'right')::text AS right_team,
           COUNT(*) FILTER (WHERE is_active = true)::text AS active_ids,
           COUNT(*) FILTER (WHERE is_active = false)::text AS inactive_ids
         FROM tree`,
        [member.userId],
      );
      const bin = binaryRes.rows[0] ?? {
        left_team: '0',
        right_team: '0',
        active_ids: '0',
        inactive_ids: '0',
      };

      const bizRes = await client.query<{ left_business: string; right_business: string }>(
        `SELECT COALESCE(SUM(left_business), 0)::text AS left_business,
                COALESCE(SUM(right_business), 0)::text AS right_business
         FROM public.member_leg_volume_monthly
         WHERE user_id = $1`,
        [member.userId],
      );
      const directBizRes = await client.query<{ total: string }>(
        `SELECT COALESCE(SUM(t.amount), 0)::text AS total
         FROM public.topups t
         JOIN public.network_nodes nn ON nn.user_id = t.target_user_id
         WHERE nn.sponsor_id = $1 AND t.status = 'completed'`,
        [member.userId],
      );

      const popupRes = await client.query<{
        id: string;
        title: string | null;
        image_object_key: string;
        updated_at: string;
      }>(
        `SELECT id, title, image_object_key, updated_at
         FROM public.dashboard_popups
         WHERE is_visible = true
         ORDER BY updated_at DESC
         LIMIT 1`,
      );
      const dismissedPopupId = await app.stores.cache.get(`popup_dismiss:${member.userId}:${popupRes.rows[0]?.id ?? ''}`);
      const activePopup =
        popupRes.rows[0] && !dismissedPopupId
          ? {
              id: popupRes.rows[0].id,
              title: popupRes.rows[0].title,
              imageUrl: `/api/v1/member/popups/${popupRes.rows[0].id}/image`,
              updatedAt: popupRes.rows[0].updated_at,
            }
          : null;

      const compounding = await getRoiCompoundingEligibility(member.userId);
      const portalBase = cfg.PORTAL_PUBLIC_ORIGIN.replace(/\/+$/, '');

      const referralUrl = `${portalBase}/signup?code=${encodeURIComponent(profile.member_code)}`;
      const businessObj = {
        directBusiness: directBizRes.rows[0]?.total ?? '0.000000',
        leftBusiness: bizRes.rows[0]?.left_business ?? '0.000000',
        rightBusiness: bizRes.rows[0]?.right_business ?? '0.000000',
        activeIds: Number(bin.active_ids),
        inactiveIds: Number(bin.inactive_ids),
        totalWithdrawal: wdrTotalRes.rows[0]?.total ?? '0.000000',
        partitionInvariantOk:
          Number(bin.left_team) + Number(bin.right_team) ===
          Number(bin.active_ids) + Number(bin.inactive_ids),
      };

      return {
        member: {
          memberCode: profile.member_code,
          fullName: profile.full_name,
          email: profile.email ?? '',
          mobileNo: profile.phone ?? '',
          rank: profile.rank_name,
          status: profile.status,
          joinedAt: profile.created_at,
          activationDate: profile.activated_at,
          sponsorCode: profile.sponsor_code,
          sponsorName: profile.sponsor_name,
          payoutAddress: payoutRes.rows[0]?.address_eip55 ?? null,
        },
        profile: {
          memberCode: profile.member_code,
          fullName: profile.full_name,
          email: profile.email,
          phone: profile.phone,
          status: profile.status,
          rankName: profile.rank_name,
          joinedAt: profile.created_at,
          activatedAt: profile.activated_at,
          sponsorCode: profile.sponsor_code,
          sponsorName: profile.sponsor_name,
        },
        referralUrl,
        referralLink: referralUrl,
        kpis: {
          totalPurchase: purchaseRes.rows[0]?.total ?? '0.000000',
          directTeam: profile.direct_count,
          leftTeam: Number(bin.left_team),
          rightTeam: Number(bin.right_team),
          roiIncome: incMap.get('roi_income') ?? '0.000000',
          levelIncome: incMap.get('level_income') ?? '0.000000',
          salaryIncome: incMap.get('salary_income') ?? '0.000000',
          fundWallet: fundBalance,
          workingWallet: workingBalance,
          withdrawalBalance: workingBalance,
        },
        earningCap: {
          totalEarned: capRes.rows[0]?.total_earned ?? '0.000000',
          maxEarningCap: capRes.rows[0]?.max_cap ?? '0.000000',
          multiplier: String(capSettingRes.rows[0]?.value_json ?? '3.0000').replace(/\.0+$/, ''),
        },
        business: businessObj,
        businessSnapshot: businessObj,
        activePopup,
        compoundingEligibility: compounding,
        isImpersonating: member.isImpersonating,
      };
    } finally {
      client.release();
    }
  });

  // GET /api/v1/member/popups/:id/image
  app.get('/api/v1/member/popups/:id/image', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const res = await getPool().query<{ image_object_key: string; is_visible: boolean }>(
      `SELECT image_object_key, is_visible FROM public.dashboard_popups WHERE id = $1`,
      [id],
    );
    const row = res.rows[0];
    if (!row || !row.is_visible) {
      throw new AppError(404, 'POPUP_NOT_FOUND', 'Popup image not found.');
    }
    const file = await readDecryptedUpload(cfg, row.image_object_key);
    return reply
      .header('Content-Type', file.mimeType)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, max-age=300')
      .send(file.buffer);
  });

  // POST /api/v1/member/popups/:id/dismiss
  app.post('/api/v1/member/popups/:id/dismiss', { preHandler: [requireMemberAuth] }, async (request) => {
    const { id } = request.params as { id: string };
    await app.stores.cache.set(`popup_dismiss:${request.member!.userId}:${id}`, '1', 30 * 24 * 60 * 60);
    return { ok: true };
  });

  // GET /api/v1/member/profile
  app.get('/api/v1/member/profile', { preHandler: [requireMemberAuth] }, async (request) => {
    const res = await getPool().query<{
      member_code: string;
      full_name: string;
      email: string | null;
      phone: string | null;
      status: string;
      rank_name: string;
      created_at: string;
      activated_at: string | null;
      sponsor_code: string | null;
      sponsor_name: string | null;
      payout_address: string | null;
      cooldown_until: string | null;
    }>(
      `SELECT u.member_code, u.full_name, u.email, u.phone, u.status, u.rank_name,
              u.created_at, u.activated_at, sp.member_code AS sponsor_code, sp.full_name AS sponsor_name,
              mpa.address_eip55 AS payout_address, mpa.cooldown_until
       FROM public.users u
       LEFT JOIN public.network_nodes nn ON nn.user_id = u.id
       LEFT JOIN public.users sp ON sp.id = nn.sponsor_id
       LEFT JOIN public.member_payout_addresses mpa
         ON mpa.user_id = u.id AND mpa.chain_id = 56 AND mpa.token = 'USDT' AND mpa.is_active = true
       WHERE u.id = $1`,
      [request.member!.userId],
    );
    const p = res.rows[0];
    if (!p) throw new AppError(404, 'USER_NOT_FOUND', 'Profile not found.');
    return {
      memberCode: p.member_code,
      fullName: p.full_name,
      email: p.email ?? '',
      mobileNo: p.phone ?? '',
      status: p.status,
      rank: p.rank_name,
      joinedAt: p.created_at,
      activationDate: p.activated_at,
      sponsorCode: p.sponsor_code,
      sponsorName: p.sponsor_name,
      payoutAddress: p.payout_address,
      cooldownUntil: p.cooldown_until,
      profile: p,
    };
  });

  // GET /api/v1/member/wallet-details
  app.get('/api/v1/member/wallet-details', { preHandler: [requireMemberAuth] }, async (request) => {
    const res = await getPool().query<{
      address_eip55: string;
      address_lower: string;
      cooldown_until: string;
      created_at: string;
    }>(
      `SELECT address_eip55, address_lower, cooldown_until, created_at
       FROM public.member_payout_addresses
       WHERE user_id = $1 AND chain_id = 56 AND token = 'USDT' AND is_active = true`,
      [request.member!.userId],
    );
    const row = res.rows[0] ?? null;
    const cooldownActive = row ? new Date(row.cooldown_until).getTime() > Date.now() : false;
    return {
      payoutAddress: row?.address_eip55 ?? null,
      cooldownUntil: row?.cooldown_until ?? null,
      cooldownActive,
      network: 'BSC BEP20',
      token: 'USDT',
      boundAt: row?.created_at ?? null,
      impersonating: request.member!.isImpersonating,
    };
  });

  // POST /api/v1/member/wallet-details/request-otp
  app.post(
    '/api/v1/member/wallet-details/request-otp',
    { preHandler: [requireMemberAuth], config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (request) => {
      const parsed = walletOtpSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Valid BEP20 USDT address required.');
      }
      const norm = validateAndNormalizeBep20Address(parsed.data.payout_address);
      if (!norm.valid || !norm.addressLower) {
        throw new AppError(400, 'FORBIDDEN_PAYOUT_ADDRESS', norm.reason ?? 'Address rejected.');
      }

      const member = request.member!;
      await withTx(async (client) => {
        // Reject platform deposit addresses as payout destination
        const depCheck = await client.query(
          `SELECT 1 FROM public.deposit_addresses WHERE chain_id = 56 AND address_lower = $1 LIMIT 1`,
          [norm.addressLower],
        );
        if ((depCheck.rowCount ?? 0) > 0) {
          throw new AppError(400, 'FORBIDDEN_PAYOUT_ADDRESS', 'Platform deposit addresses cannot be bound as payout wallets.');
        }

        const userRes = await client.query<{ email: string | null }>(
          `SELECT email FROM public.users WHERE id = $1`,
          [member.userId],
        );
        const email = userRes.rows[0]?.email;
        if (!email) throw new AppError(400, 'EMAIL_REQUIRED', 'Registered email required for OTP verification.');

        await issueOtpChallenge(client, cfg, request.log, {
          userId: member.userId,
          purpose: 'payout_address_bind',
          destination: email,
          payloadHash: computeOtpPayloadHash([member.userId, 'payout_address_bind', norm.addressLower!]),
        });
      });

      return { ok: true, message: 'OTP sent to verify your BEP20 payout wallet binding.' };
    },
  );

  // POST /api/v1/member/wallet-details
  app.post(
    '/api/v1/member/wallet-details',
    { preHandler: [requireMemberAuth], config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request) => {
    const parsed = walletBindSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Valid BEP20 address and 6-digit OTP required.');
    }
    const norm = validateAndNormalizeBep20Address(parsed.data.payout_address);
    if (!norm.valid || !norm.addressLower || !norm.addressEip55) {
      throw new AppError(400, 'FORBIDDEN_PAYOUT_ADDRESS', norm.reason ?? 'Address rejected.');
    }

    const member = request.member!;
    const bound = await withTx(async (client) => {
      const depCheck = await client.query(
        `SELECT 1 FROM public.deposit_addresses WHERE chain_id = 56 AND address_lower = $1 LIMIT 1`,
        [norm.addressLower],
      );
      if ((depCheck.rowCount ?? 0) > 0) {
        throw new AppError(400, 'FORBIDDEN_PAYOUT_ADDRESS', 'Cannot bind a platform deposit address.');
      }

      const otpRes = await verifyAndConsumeOtpChallenge(client, cfg, {
        userId: member.userId,
        purpose: 'payout_address_bind',
        payloadHash: computeOtpPayloadHash([member.userId, 'payout_address_bind', norm.addressLower!]),
        code: parsed.data.otp_code,
      });
      if (!otpRes.ok) {
        throw new AppError(
          400,
          otpRes.reason === 'LOCKED_OR_EXPIRED' ? 'OTP_LOCKED' : 'OTP_INVALID',
          'Invalid, expired, or locked OTP code.',
        );
      }

      await client.query(
        `UPDATE public.member_payout_addresses SET is_active = false WHERE user_id = $1 AND is_active = true`,
        [member.userId],
      );
      const id = uuidv7();
      const ins = await client.query<{ cooldown_until: string }>(
        `INSERT INTO public.member_payout_addresses (
          id, user_id, chain_id, token, address_lower, address_eip55,
          is_active, verified_otp_id, cooldown_until
        ) VALUES ($1, $2, 56, 'USDT', $3, $4, true, $5, now() + interval '48 hours')
        RETURNING cooldown_until`,
        [id, member.userId, norm.addressLower, norm.addressEip55, otpRes.challengeId],
      );

      await client.query(
        `UPDATE public.users SET withdrawal_cooldown_until = now() + interval '48 hours', updated_at = now() WHERE id = $1`,
        [member.userId],
      );

      await writeAuditLog(client, {
        actorType: 'member',
        actorId: member.userId,
        action: 'member.payout_address_bound',
        targetType: 'member_payout_addresses',
        targetId: id,
        ipAddr: request.ip,
        metadata: { address: norm.addressEip55 },
      });

      return { address: norm.addressEip55, cooldownUntil: ins.rows[0]!.cooldown_until };
    });

    return { ok: true, payoutAddress: { ...bound, cooldownActive: true, network: 'BSC BEP20', token: 'USDT' } };
  });

  // GET /api/v1/member/network/direct
  app.get('/api/v1/member/network/direct', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const { page, perPage, offset } = sanitizePage(q.page, q.perPage);
    const search = typeof q.search === 'string' && q.search.trim() ? `%${q.search.trim()}%` : null;
    const exportFmt = parseExportFormat(q.export);
    const sortMap: Record<string, string> = {
      registeredAt: 'u.created_at',
      userCode: 'u.member_code',
      fullName: 'u.full_name',
      activatedAt: 'u.activated_at',
    };
    const sortCol = sortMap[String(q.sortBy ?? 'registeredAt')] ?? 'u.created_at';
    const sortDir = String(q.sortDir ?? 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const pool = getPool();
    const limit = exportFmt ? 5000 : perPage;
    const effOffset = exportFmt ? 0 : offset;

    const [rowsRes, countRes] = await Promise.all([
      pool.query<{
        id: string;
        member_code: string;
        full_name: string;
        reg_date: string;
        active_date: string | null;
        is_active: boolean;
        package_amount: string;
      }>(
        `SELECT u.id, u.member_code, u.full_name, u.created_at AS reg_date,
                u.activated_at AS active_date, nn.is_active,
                COALESCE((SELECT SUM(t.amount) FROM public.topups t WHERE t.target_user_id = u.id AND t.status = 'completed'), 0)::text AS package_amount
         FROM public.network_nodes nn
         JOIN public.users u ON u.id = nn.user_id
         WHERE nn.sponsor_id = $1
           AND ($2::text IS NULL OR u.member_code ILIKE $2 OR u.full_name ILIKE $2)
         ORDER BY ${sortCol} ${sortDir}
         LIMIT $3 OFFSET $4`,
        [request.member!.userId, search, limit, effOffset],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM public.network_nodes nn
         JOIN public.users u ON u.id = nn.user_id
         WHERE nn.sponsor_id = $1
           AND ($2::text IS NULL OR u.member_code ILIKE $2 OR u.full_name ILIKE $2)`,
        [request.member!.userId, search],
      ),
    ]);

    if (exportFmt) {
      const headers = ['Registered UTC', 'User ID', 'Name', 'Package Amount', 'Activated UTC', 'Status'];
      const matrix = rowsRes.rows.map((r) => [
        r.reg_date,
        r.member_code,
        r.full_name,
        r.package_amount,
        r.active_date ?? '',
        r.is_active ? 'active' : 'inactive',
      ]);
      const file = await buildExportPayload(exportFmt, 'vantora-direct-team', 'Direct Team Report', headers, matrix);
      return sendExportReply(reply, file);
    }

    const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);
    const items = rowsRes.rows.map((r) => ({
      id: r.id,
      registeredAt: r.reg_date,
      userCode: r.member_code,
      fullName: r.full_name,
      packageAmount: r.package_amount,
      activatedAt: r.active_date,
      isActive: r.is_active,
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

  // GET /api/v1/member/network/downline
  app.get('/api/v1/member/network/downline', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const { page, perPage, offset } = sanitizePage(q.page, q.perPage);
    const search = typeof q.search === 'string' && q.search.trim() ? `%${q.search.trim()}%` : null;
    const exportFmt = parseExportFormat(q.export);
    const levelRaw = Number.parseInt(String(q.level ?? ''), 10);
    const levelFilter = Number.isFinite(levelRaw) && levelRaw >= 1 && levelRaw <= 20 ? levelRaw : null;
    const sortMap: Record<string, string> = {
      registeredAt: 'u.created_at',
      userCode: 'u.member_code',
      fullName: 'u.full_name',
      level: 'sc.depth',
    };
    const sortCol = sortMap[String(q.sortBy ?? 'registeredAt')] ?? 'u.created_at';
    const sortDir = String(q.sortDir ?? 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const pool = getPool();
    const limit = exportFmt ? 5000 : perPage;
    const effOffset = exportFmt ? 0 : offset;

    const [rowsRes, countRes] = await Promise.all([
      pool.query<{
        id: string;
        member_code: string;
        full_name: string;
        reg_date: string;
        sponsor_code: string | null;
        sponsor_name: string | null;
        level: number;
        is_active: boolean;
        package_amount: string;
      }>(
        `SELECT u.id, u.member_code, u.full_name, u.created_at AS reg_date,
                sp.member_code AS sponsor_code, sp.full_name AS sponsor_name,
                sc.depth AS level, nn.is_active,
                COALESCE((SELECT SUM(t.amount) FROM public.topups t WHERE t.target_user_id = u.id AND t.status = 'completed'), 0)::text AS package_amount
         FROM public.sponsor_closure sc
         JOIN public.users u ON u.id = sc.descendant_id
         JOIN public.network_nodes nn ON nn.user_id = u.id
         LEFT JOIN public.users sp ON sp.id = nn.sponsor_id
         WHERE sc.ancestor_id = $1 AND sc.depth BETWEEN 1 AND 20
           AND ($2::int IS NULL OR sc.depth = $2::int)
           AND ($3::text IS NULL OR u.member_code ILIKE $3 OR u.full_name ILIKE $3 OR sp.member_code ILIKE $3)
         ORDER BY ${sortCol} ${sortDir}
         LIMIT $4 OFFSET $5`,
        [request.member!.userId, levelFilter, search, limit, effOffset],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM public.sponsor_closure sc
         JOIN public.users u ON u.id = sc.descendant_id
         JOIN public.network_nodes nn ON nn.user_id = u.id
         LEFT JOIN public.users sp ON sp.id = nn.sponsor_id
         WHERE sc.ancestor_id = $1 AND sc.depth BETWEEN 1 AND 20
           AND ($2::int IS NULL OR sc.depth = $2::int)
           AND ($3::text IS NULL OR u.member_code ILIKE $3 OR u.full_name ILIKE $3 OR sp.member_code ILIKE $3)`,
        [request.member!.userId, levelFilter, search],
      ),
    ]);

    if (exportFmt) {
      const headers = ['Registered UTC', 'User ID', 'Name', 'Sponsor ID', 'Sponsor Name', 'Level', 'Package Amount', 'Status'];
      const matrix = rowsRes.rows.map((r) => [
        r.reg_date,
        r.member_code,
        r.full_name,
        r.sponsor_code ?? '',
        r.sponsor_name ?? '',
        r.level,
        r.package_amount,
        r.is_active ? 'active' : 'inactive',
      ]);
      const file = await buildExportPayload(exportFmt, 'vantora-downline-team', 'Downline Team Report', headers, matrix);
      return sendExportReply(reply, file);
    }

    const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);
    const items = rowsRes.rows.map((r) => ({
      id: r.id,
      registeredAt: r.reg_date,
      userCode: r.member_code,
      fullName: r.full_name,
      sponsorCode: r.sponsor_code ?? '—',
      sponsorName: r.sponsor_name ?? '—',
      packageAmount: r.package_amount,
      level: r.level,
      isActive: r.is_active,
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

  // GET /api/v1/member/network/tree (levels 2..6 + recursive CTE downline-scoped search!)
  app.get('/api/v1/member/network/tree', { preHandler: [requireMemberAuth] }, async (request) => {
    const q = request.query as Record<string, unknown>;
    const levels = Math.min(6, Math.max(2, Number.parseInt(String(q.levels ?? '4'), 10) || 4));
    const rawCode = typeof q.rootCode === 'string' && q.rootCode.trim()
      ? q.rootCode.trim()
      : typeof q.userCode === 'string' && q.userCode.trim()
        ? q.userCode.trim()
        : null;
    const pool = getPool();
    const client = await pool.connect();

    try {
      let rootUserId = request.member!.userId;
      if (rawCode) {
        const targetRes = await client.query<{ id: string }>(
          `SELECT id FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
          [rawCode],
        );
        const target = targetRes.rows[0];
        if (!target) {
          throw new AppError(404, 'NODE_NOT_FOUND', 'Member ID not found in your downline.');
        }
        const allowed = await isNodeInBinarySubtree(client, request.member!.userId, target.id);
        if (!allowed) {
          throw new AppError(403, 'TREE_SCOPE_DENIED', 'Requested node is outside your binary downline.');
        }
        rootUserId = target.id;
      }

      const nodesRes = await client.query<{
        user_id: string;
        member_code: string;
        full_name: string;
        placement_id: string | null;
        position_leg: string;
        is_active: boolean;
        status: string;
        total_topup: string;
        depth: number;
      }>(
        `WITH RECURSIVE subtree AS (
           SELECT n.user_id, n.placement_id, n.position_leg, n.is_active, 0 AS depth
           FROM public.network_nodes n
           WHERE n.user_id = $1
           UNION ALL
           SELECT c.user_id, c.placement_id, c.position_leg, c.is_active, s.depth + 1
           FROM subtree s
           JOIN public.network_nodes c ON c.placement_id = s.user_id
           WHERE s.depth + 1 < $2
         )
         SELECT s.user_id, u.member_code, u.full_name, s.placement_id,
                s.position_leg, s.is_active, u.status,
                COALESCE((SELECT SUM(t.amount) FROM public.topups t WHERE t.target_user_id = u.id AND t.status = 'completed'), 0)::text AS total_topup,
                s.depth
         FROM subtree s
         JOIN public.users u ON u.id = s.user_id
         ORDER BY s.depth ASC, s.position_leg ASC`,
        [rootUserId, levels],
      );

      interface TreeNodeDto {
        userCode: string;
        fullName: string;
        status: string;
        totalTopup: string;
        positionLeg: 'left' | 'right' | null;
        left: TreeNodeDto | null;
        right: TreeNodeDto | null;
      }

      const byId = new Map<string, TreeNodeDto>();
      for (const row of nodesRes.rows) {
        byId.set(row.user_id, {
          userCode: row.member_code,
          fullName: row.full_name,
          status: row.is_active ? 'active' : row.status,
          totalTopup: row.total_topup,
          positionLeg: row.position_leg === 'left' || row.position_leg === 'right' ? row.position_leg : null,
          left: null,
          right: null,
        });
      }
      for (const row of nodesRes.rows) {
        if (row.depth === 0 || !row.placement_id) continue;
        const parent = byId.get(row.placement_id);
        const child = byId.get(row.user_id);
        if (!parent || !child) continue;
        if (row.position_leg === 'left') parent.left = child;
        if (row.position_leg === 'right') parent.right = child;
      }

      return { rootUserId, levels, root: byId.get(rootUserId) ?? null, nodes: nodesRes.rows };
    } finally {
      client.release();
    }
  });

  // GET /api/v1/member/network/monthly-business
  app.get('/api/v1/member/network/monthly-business', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const { page, perPage } = sanitizePage(q.page, q.perPage);
    const side = q.side === 'left' || q.side === 'right' ? q.side : 'both';
    const exportFmt = parseExportFormat(q.export);
    const year = Number.parseInt(String(q.year ?? ''), 10);
    const month = Number.parseInt(String(q.month ?? ''), 10);

    const conditions = ['user_id = $1'];
    const params: unknown[] = [request.member!.userId];
    if (Number.isFinite(year) && year >= 2020 && year <= 2100) {
      params.push(year);
      conditions.push(`EXTRACT(YEAR FROM period_month) = $${params.length}`);
    }
    if (Number.isFinite(month) && month >= 1 && month <= 12) {
      params.push(month);
      conditions.push(`EXTRACT(MONTH FROM period_month) = $${params.length}`);
    }

    const res = await getPool().query<{
      period_month: string;
      left_business: string;
      right_business: string;
      left_active_count: number;
      right_active_count: number;
    }>(
      `SELECT period_month::text AS period_month,
              left_business::text AS left_business,
              right_business::text AS right_business,
              left_active_count,
              right_active_count
       FROM public.member_leg_volume_monthly
       WHERE ${conditions.join(' AND ')}
       ORDER BY period_month DESC`,
      params,
    );

    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const items = res.rows.map((r) => {
      const ym = r.period_month.slice(0, 7);
      const [yStr = '2026', mStr = '01'] = ym.split('-');
      const mName = monthNames[(Number.parseInt(mStr, 10) || 1) - 1] ?? mStr;
      return {
        periodMonth: ym,
        label: `${mName} ${yStr}`,
        leftBusiness: side === 'right' ? '0.000000' : r.left_business,
        rightBusiness: side === 'left' ? '0.000000' : r.right_business,
      };
    });

    if (exportFmt) {
      const headers = ['Period', 'Month', 'Left Business', 'Right Business'];
      const matrix = items.map((i) => [i.periodMonth, i.label, i.leftBusiness, i.rightBusiness]);
      const file = await buildExportPayload(exportFmt, `vantora-monthly-business-${side}`, 'Monthly Business Report', headers, matrix);
      return sendExportReply(reply, file);
    }

    return { side, items, total: items.length, page, perPage, rows: res.rows };
  });

  // GET /api/v1/member/network/monthly-business/details
  app.get('/api/v1/member/network/monthly-business/details', { preHandler: [requireMemberAuth] }, async (request) => {
    const q = request.query as Record<string, unknown>;
    const periodRaw = typeof q.period === 'string' && /^\d{4}-\d{2}/.test(q.period)
      ? `${q.period.slice(0, 7)}-01`
      : currentUtcPeriodMonth();
    const sideFilter = q.side === 'left' || q.side === 'right' ? q.side : null;

    const res = await getPool().query<{
      id: string;
      side: 'left' | 'right';
      member_code: string;
      full_name: string;
      activation_date: string;
      amount: string;
    }>(
      `WITH RECURSIVE tree AS (
         SELECT n.user_id, n.position_leg AS side, 1 AS depth
         FROM public.network_nodes n
         WHERE n.placement_id = $1 AND n.position_leg IN ('left', 'right')
         UNION ALL
         SELECT c.user_id, t.side, t.depth + 1
         FROM tree t
         JOIN public.network_nodes c ON c.placement_id = t.user_id
         WHERE t.depth < 10000
       )
       SELECT t.id, tr.side, u.member_code, u.full_name, t.created_at AS activation_date, t.amount::text AS amount
       FROM tree tr
       JOIN public.users u ON u.id = tr.user_id
       JOIN public.topups t ON t.target_user_id = tr.user_id AND t.status = 'completed'
       WHERE date_trunc('month', t.created_at AT TIME ZONE 'UTC')::date = $2::date
         AND ($3::text IS NULL OR tr.side = $3::text)
       ORDER BY t.created_at DESC
       LIMIT 250`,
      [request.member!.userId, periodRaw, sideFilter],
    );
    const items = res.rows.map((r) => ({
      id: r.id,
      side: r.side,
      userCode: r.member_code,
      fullName: r.full_name,
      purchaseDate: r.activation_date,
      amount: r.amount,
    }));
    return { period: periodRaw.slice(0, 7), items, rows: res.rows };
  });

  // GET /api/v1/member/income/:type (roi | level | salary, ?export=csv|xlsx|pdf)
  app.get('/api/v1/member/income/:type', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const { type } = request.params as { type: string };
    const incomeType = INCOME_MAP[type];
    if (!incomeType) {
      throw new AppError(404, 'INVALID_INCOME_TYPE', 'Unknown income ledger type.');
    }
    const q = request.query as Record<string, unknown>;
    const { page, perPage, offset } = sanitizePage(q.page, q.perPage);
    const statusFilter = q.status === 'completed' || q.status === 'laps' ? q.status : null;
    const exportFmt = parseExportFormat(q.export);

    const pool = getPool();
    const limit = exportFmt ? 2000 : perPage;
    const effOffset = exportFmt ? 0 : offset;

    const [rowsRes, countRes] = await Promise.all([
      pool.query<{
        id: string;
        credited_at: string;
        income_type: string;
        amount: string;
        level: number | null;
        remark: string | null;
        status: string;
        from_user_code: string | null;
        from_user_name: string | null;
      }>(
        `SELECT r.id, r.credited_at, r.income_type, r.amount::text AS amount, r.level, r.remark, r.status,
                fu.member_code AS from_user_code, fu.full_name AS from_user_name
         FROM public.income_records r
         LEFT JOIN public.users fu ON fu.id = r.from_user_id
         WHERE r.user_id = $1
           AND r.income_type = $2
           AND ($3::text IS NULL OR r.status = $3::text)
         ORDER BY r.credited_at DESC
         LIMIT $4 OFFSET $5`,
        [request.member!.userId, incomeType, statusFilter, limit, effOffset],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM public.income_records
         WHERE user_id = $1 AND income_type = $2 AND ($3::text IS NULL OR status = $3::text)`,
        [request.member!.userId, incomeType, statusFilter],
      ),
    ]);

    if (exportFmt) {
      const headers =
        type === 'level'
          ? ['Date UTC', 'From User ID', 'From Name', 'Level', 'Amount', 'Remark', 'Status']
          : ['Date UTC', 'Type', 'Amount', 'Remark', 'Status'];
      const matrix = rowsRes.rows.map((r) =>
        type === 'level'
          ? [r.credited_at, r.from_user_code ?? '', r.from_user_name ?? '', r.level ?? '', r.amount, r.remark ?? '', r.status]
          : [r.credited_at, r.income_type, r.amount, r.remark ?? '', r.status],
      );
      const file = await buildExportPayload(
        exportFmt,
        `vantora-${type}-income`,
        `Vantora ${type.toUpperCase()} Income Statement`,
        headers,
        matrix,
      );
      return sendExportReply(reply, file);
    }

    const total = Number.parseInt(countRes.rows[0]?.cnt ?? '0', 10);
    const items = rowsRes.rows.map((r) => ({
      id: r.id,
      creditedAt: r.credited_at,
      type: r.income_type,
      fromUserCode: r.from_user_code ?? '—',
      fromUserName: r.from_user_name ?? '—',
      level: r.level ?? 0,
      amount: r.amount,
      remark: r.remark ?? '',
      status: r.status,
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

  // GET /api/v1/member/support (escaped plain text + broadcasts)
  app.get('/api/v1/member/support', { preHandler: [requireMemberAuth] }, async (request) => {
    const pool = getPool();
    const [messagesRes, broadcastsRes] = await Promise.all([
      pool.query<{ id: string; sender_type: 'member' | 'admin'; body: string; read_at: string | null; created_at: string }>(
        `SELECT id, sender_type, body, read_at, created_at
         FROM public.support_messages
         WHERE user_id = $1 AND is_internal_note = false
         ORDER BY created_at ASC
         LIMIT 500`,
        [request.member!.userId],
      ),
      pool.query<{ id: string; title: string | null; message: string; published_at: string }>(
        `SELECT id, title, message, published_at
         FROM public.admin_broadcasts
         WHERE is_active = true AND (expires_at IS NULL OR expires_at > now())
         ORDER BY published_at DESC
         LIMIT 20`,
      ),
    ]);
    return {
      messages: messagesRes.rows.map((m) => ({
        id: m.id,
        senderRole: m.sender_type,
        body: m.body,
        readAt: m.read_at,
        createdAt: m.created_at,
      })),
      broadcasts: broadcastsRes.rows.map((b) => ({
        id: b.id,
        title: b.title,
        message: b.message,
        createdAt: b.published_at,
      })),
      impersonating: request.member!.isImpersonating,
    };
  });

  // POST /api/v1/member/support
  app.post('/api/v1/member/support', { preHandler: [requireMemberAuth] }, async (request, reply) => {
    const parsed = supportPostSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Message must be 1 to 2000 characters.');
    }
    const safeBody = sanitizePlainText(parsed.data.body);
    if (!safeBody) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Message cannot be blank.');
    }
    const id = uuidv7();
    await withTx(async (client) => {
      await client.query(
        `INSERT INTO public.support_messages (id, user_id, sender_type, body, is_internal_note)
         VALUES ($1, $2, 'member', $3, false)`,
        [id, request.member!.userId, safeBody],
      );
    });
    return reply.code(201).send({ id, body: safeBody, senderType: 'member' });
  });
}

export { getRoiCompoundingEligibility };
