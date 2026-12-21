import { setTimeout as delay } from 'node:timers/promises';
import type { FastifyInstance } from 'fastify';
import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';
import { hashLoginPassword, hashTxnPassword, verifyDummyLoginPassword, verifyLoginPassword } from '../../lib/argon2.js';
import { writeAuditLog } from '../../lib/audit.js';
import { validateAndNormalizeBep20Address } from '../../lib/bsc.js';
import {
  clearImpersonationCookie,
  clearMemberAuthCookies,
  getCookieNames,
  setImpersonationCookie,
  setMemberAuthCookies,
} from '../../lib/cookies.js';
import { getPool, withTx } from '../../lib/db.js';
import { AppError, isPgErrorCode } from '../../lib/errors.js';
import {
  generateOpaqueToken,
  IMPERSONATION_TTL_SECONDS,
  MEMBER_REFRESH_TTL_SECONDS,
  sha256Hex,
  signImpersonationAccessToken,
  signMemberAccessToken,
  verifyImpersonationAccessToken,
} from '../../lib/jwt.js';
import { ensureMemberWallet, getMemberWalletBalance } from '../../lib/ledger.js';
import { generateNextVntMemberCode, insertMemberNetworkNode } from '../../lib/network.js';
import {
  computeHmacHex,
  computeOtpPayloadHash,
  issueOtpChallenge,
  safeEqualHex,
  verifyAndConsumeOtpChallenge,
} from '../../lib/otp.js';
import { requireMemberAuth } from '../../plugins/auth-guards.js';

const REFRESH_GRACE_MS = 15_000;
const ACTIVATION_CODE_MAX_ATTEMPTS = 5;

const signupSchema = z.object({
  sponsor_code: z.string().trim().min(3).max(32),
  position_leg: z.enum(['left', 'right']),
  full_name: z.string().trim().min(2).max(120),
  mobile: z.string().trim().min(6).max(24),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
  confirm_password: z.string().min(8).max(128).optional(),
}).strict();

const signinSchema = z.object({
  member_code: z.string().trim().min(3).max(64),
  password: z.string().min(1).max(128),
}).strict();

const changePasswordSchema = z.object({
  current_password: z.string().min(1).max(128),
  new_password: z.string().min(8).max(128),
  confirm_password: z.string().min(8).max(128).optional(),
}).strict();

const txnPasswordSetSchema = z.object({
  login_password: z.string().min(1).max(128),
  otp_code: z.string().trim().regex(/^\d{6}$/),
  new_transaction_password: z.string().min(8).max(128),
}).strict();

const legacyRequestOtpSchema = z.object({
  member_code: z.string().trim().min(3).max(32),
}).strict();

const legacyVerifyOtpSchema = z.object({
  member_code: z.string().trim().min(3).max(32),
  otp_code: z.string().trim().regex(/^\d{6}$/),
  new_password: z.string().min(8).max(128),
  payout_address: z.string().trim().optional(),
}).strict();

const legacyActivateCodeSchema = z.object({
  member_code: z.string().trim().min(3).max(32),
  activation_code: z.string().trim().min(6).max(128),
  new_password: z.string().min(8).max(128),
  payout_address: z.string().trim().optional(),
}).strict();

const impersonateExchangeSchema = z.object({
  code: z.string().trim().min(16).max(256),
}).strict();

export async function memberAuthRoutes(app: FastifyInstance): Promise<void> {
  const cfg = app.appEnv;

  // POST /api/v1/auth/signup
  app.post('/api/v1/auth/signup', {
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    const parsed = signupSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid signup details.', parsed.error.flatten());
    }
    const body = parsed.data;
    if (body.confirm_password !== undefined && body.confirm_password !== body.password) {
      throw new AppError(400, 'PASSWORD_MISMATCH', 'Passwords do not match.');
    }

    const passwordHash = await hashLoginPassword(body.password);
    const deviceToken = request.cookies[getCookieNames(cfg.COOKIE_SECURE).device] ?? generateOpaqueToken(24);
    const rawRefreshToken = generateOpaqueToken(32);
    const refreshHash = sha256Hex(rawRefreshToken);
    const sessionId = uuidv7();
    const tokenFamilyId = uuidv7();
    const uaHash = sha256Hex(String(request.headers['user-agent'] ?? ''));

    const created = await withTx(async (client) => {
      const sponsorRes = await client.query<{ id: string; member_code: string }>(
        `SELECT id, member_code FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
        [body.sponsor_code],
      );
      const sponsor = sponsorRes.rows[0];
      if (!sponsor) {
        throw new AppError(400, 'SPONSOR_NOT_FOUND', 'Sponsor ID was not found.');
      }

      const memberCode = await generateNextVntMemberCode(client);
      const userId = uuidv7();

      await client.query(
        `INSERT INTO public.users (
          id, member_code, full_name, email, is_email_verified, phone,
          password_hash, must_reset_password, status, rank_name
        ) VALUES ($1, $2, $3, $4, false, $5, $6, false, 'active', 'New Member')`,
        [userId, memberCode, body.full_name, body.email.toLowerCase(), body.mobile, passwordHash],
      );

      const placement = await insertMemberNetworkNode(client, {
        userId,
        sponsorId: sponsor.id,
        positionLeg: body.position_leg,
      });

      await ensureMemberWallet(client, userId, 'member_fund', 'USDT');
      await ensureMemberWallet(client, userId, 'member_working', 'USDT');
      await ensureMemberWallet(client, userId, 'member_locked_escrow', 'USDT');

      await client.query(
        `INSERT INTO public.member_sessions (
          id, user_id, token_family_id, refresh_hash, device_cookie_hash,
          ip_addr, ua_hash, expires_at
        ) VALUES ($1, $2, $3, $4, $5, $6::inet, $7, $8)`,
        [
          sessionId,
          userId,
          tokenFamilyId,
          refreshHash,
          sha256Hex(deviceToken),
          request.ip,
          uaHash,
          new Date(Date.now() + MEMBER_REFRESH_TTL_SECONDS * 1000).toISOString(),
        ],
      );

      await writeAuditLog(client, {
        actorType: 'member',
        actorId: userId,
        action: 'member.signup',
        targetType: 'users',
        targetId: userId,
        ipAddr: request.ip,
        userAgent: String(request.headers['user-agent'] ?? ''),
        metadata: {
          memberCode,
          sponsorCode: sponsor.member_code,
          positionLeg: placement.positionLeg,
        },
      });

      return { userId, memberCode, sponsorCode: sponsor.member_code, placement };
    });

    const accessToken = await signMemberAccessToken(cfg, {
      userId: created.userId,
      memberCode: created.memberCode,
      sessionId,
    });

    setMemberAuthCookies(reply, cfg, {
      accessToken,
      refreshToken: rawRefreshToken,
      deviceToken,
    });

    return reply.code(201).send({
      user: {
        id: created.userId,
        memberCode: created.memberCode,
        fullName: body.full_name,
        email: body.email.toLowerCase(),
        sponsorCode: created.sponsorCode,
        positionLeg: created.placement.positionLeg,
        status: 'active',
      },
    });
  });

  // POST /api/v1/auth/signin
  app.post('/api/v1/auth/signin', {
    config: { rateLimit: { max: 25, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    const parsed = signinSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid credentials payload.');
    }
    const { member_code, password } = parsed.data;
    const pool = getPool();

    const userRes = await pool.query<{
      id: string;
      member_code: string;
      full_name: string;
      email: string | null;
      password_hash: string | null;
      must_reset_password: boolean;
      status: string;
    }>(
      `SELECT id, member_code, full_name, email, password_hash, must_reset_password, status
       FROM public.users
       WHERE UPPER(member_code) = UPPER($1)
          OR (is_email_verified = true AND email IS NOT NULL AND LOWER(email::text) = LOWER($1))
       LIMIT 1`,
      [member_code],
    );
    const user = userRes.rows[0];

    if (!user) {
      await verifyDummyLoginPassword(password);
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid Member ID or password.');
    }

    if (user.must_reset_password || user.status === 'pending_setup' || !user.password_hash) {
      // Equalize timing and NEVER leak email/phone hints!
      await verifyDummyLoginPassword(password);
      throw new AppError(
        403,
        'LEGACY_PASSWORD_SETUP_REQUIRED',
        'One-time password setup is required. Continue at /legacy-setup.',
        { redirectTo: '/legacy-setup' },
      );
    }

    const ok = await verifyLoginPassword(user.password_hash, password);
    if (!ok) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid Member ID or password.');
    }

    if (user.status === 'suspended' || user.status === 'closed') {
      throw new AppError(403, 'ACCOUNT_BLOCKED', 'This account is suspended or closed.');
    }

    const deviceToken = request.cookies[getCookieNames(cfg.COOKIE_SECURE).device] ?? generateOpaqueToken(24);
    const rawRefreshToken = generateOpaqueToken(32);
    const sessionId = uuidv7();
    const tokenFamilyId = uuidv7();
    const uaHash = sha256Hex(String(request.headers['user-agent'] ?? ''));

    await withTx(async (client) => {
      await client.query(
        `INSERT INTO public.member_sessions (
          id, user_id, token_family_id, refresh_hash, device_cookie_hash,
          ip_addr, ua_hash, expires_at
        ) VALUES ($1, $2, $3, $4, $5, $6::inet, $7, $8)`,
        [
          sessionId,
          user.id,
          tokenFamilyId,
          sha256Hex(rawRefreshToken),
          sha256Hex(deviceToken),
          request.ip,
          uaHash,
          new Date(Date.now() + MEMBER_REFRESH_TTL_SECONDS * 1000).toISOString(),
        ],
      );
      await writeAuditLog(client, {
        actorType: 'member',
        actorId: user.id,
        action: 'member.signin',
        targetType: 'users',
        targetId: user.id,
        ipAddr: request.ip,
        userAgent: String(request.headers['user-agent'] ?? ''),
      });
    });

    const accessToken = await signMemberAccessToken(cfg, {
      userId: user.id,
      memberCode: user.member_code,
      sessionId,
    });
    setMemberAuthCookies(reply, cfg, { accessToken, refreshToken: rawRefreshToken, deviceToken });

    return reply.send({
      user: {
        id: user.id,
        memberCode: user.member_code,
        fullName: user.full_name,
        email: user.email,
        status: user.status,
      },
    });
  });

  // POST /api/v1/auth/refresh (zero plaintext refresh cache; 15s grace -> 409 or fresh AT)
  app.post('/api/v1/auth/refresh', async (request, reply) => {
    const names = getCookieNames(cfg.COOKIE_SECURE);
    if (request.cookies[names.memberImpersonation]) {
      throw new AppError(403, 'IMPERSONATION_NO_REFRESH', 'Impersonation sessions cannot be refreshed.');
    }
    const rawRefresh = request.cookies[names.memberRefresh];
    const deviceToken = request.cookies[names.device];
    if (!rawRefresh || !deviceToken) {
      throw new AppError(401, 'REFRESH_REQUIRED', 'Refresh session missing.');
    }

    const refreshHash = sha256Hex(rawRefresh);
    const deviceHash = sha256Hex(deviceToken);
    const uaHash = sha256Hex(String(request.headers['user-agent'] ?? ''));

    const outcome = await withTx(async (client) => {
      const res = await client.query<{
        id: string;
        user_id: string;
        token_family_id: string;
        device_cookie_hash: string | null;
        rotated_at: string | null;
        expires_at: string;
        revoked_at: string | null;
        member_code: string;
        status: string;
      }>(
        `SELECT s.id, s.user_id, s.token_family_id, s.device_cookie_hash, s.rotated_at,
                s.expires_at, s.revoked_at, u.member_code, u.status
         FROM public.member_sessions s
         JOIN public.users u ON u.id = s.user_id
         WHERE s.refresh_hash = $1
         FOR UPDATE`,
        [refreshHash],
      );
      const sess = res.rows[0];
      if (!sess) {
        return { kind: 'invalid' as const };
      }
      if (sess.revoked_at !== null || new Date(sess.expires_at).getTime() <= Date.now()) {
        return { kind: 'invalid' as const };
      }
      if (sess.status === 'suspended' || sess.status === 'closed' || sess.status === 'pending_setup') {
        return { kind: 'invalid' as const };
      }

      const deviceMatches = sess.device_cookie_hash ? safeEqualHex(sess.device_cookie_hash, deviceHash) : false;

      if (sess.rotated_at !== null) {
        const ageMs = Date.now() - new Date(sess.rotated_at).getTime();
        if (ageMs <= REFRESH_GRACE_MS && deviceMatches) {
          // Return conflict so concurrent tab retries with new cookie (NEVER replay plaintext RT!)
          return { kind: 'in_progress' as const };
        }
        // Outside grace window or device mismatch -> revoke entire token family!
        await client.query(
          `UPDATE public.member_sessions SET revoked_at = now() WHERE token_family_id = $1 AND revoked_at IS NULL`,
          [sess.token_family_id],
        );
        await writeAuditLog(client, {
          actorType: 'member',
          actorId: sess.user_id,
          action: 'member.refresh_reuse_detected',
          targetType: 'member_sessions',
          targetId: sess.token_family_id,
          ipAddr: request.ip,
        });
        return { kind: 'reused' as const };
      }

      if (!deviceMatches) {
        await client.query(
          `UPDATE public.member_sessions SET revoked_at = now() WHERE token_family_id = $1 AND revoked_at IS NULL`,
          [sess.token_family_id],
        );
        return { kind: 'invalid' as const };
      }

      const newSessionId = uuidv7();
      const newRawRefresh = generateOpaqueToken(32);
      await client.query(
        `INSERT INTO public.member_sessions (
          id, user_id, token_family_id, refresh_hash, device_cookie_hash,
          ip_addr, ua_hash, expires_at
        ) VALUES ($1, $2, $3, $4, $5, $6::inet, $7, $8)`,
        [
          newSessionId,
          sess.user_id,
          sess.token_family_id,
          sha256Hex(newRawRefresh),
          deviceHash,
          request.ip,
          uaHash,
          new Date(Date.now() + MEMBER_REFRESH_TTL_SECONDS * 1000).toISOString(),
        ],
      );
      await client.query(
        `UPDATE public.member_sessions SET rotated_at = now(), replaced_by_id = $2 WHERE id = $1`,
        [sess.id, newSessionId],
      );

      return {
        kind: 'rotated' as const,
        userId: sess.user_id,
        memberCode: sess.member_code,
        sessionId: newSessionId,
        rawRefresh: newRawRefresh,
      };
    });

    if (outcome.kind === 'in_progress') {
      throw new AppError(409, 'REFRESH_IN_PROGRESS', 'Token refresh already in progress; retry request.');
    }
    if (outcome.kind !== 'rotated') {
      clearMemberAuthCookies(reply, cfg);
      throw new AppError(401, 'SESSION_INVALID', 'Session expired; please sign in again.');
    }

    const accessToken = await signMemberAccessToken(cfg, {
      userId: outcome.userId,
      memberCode: outcome.memberCode,
      sessionId: outcome.sessionId,
    });
    setMemberAuthCookies(reply, cfg, { accessToken, refreshToken: outcome.rawRefresh });
    return reply.send({ ok: true });
  });

  // POST /api/v1/auth/logout
  app.post('/api/v1/auth/logout', async (request, reply) => {
    const names = getCookieNames(cfg.COOKIE_SECURE);
    const impToken = request.cookies[names.memberImpersonation];
    if (impToken) {
      try {
        const claims = await verifyImpersonationAccessToken(cfg, impToken);
        await getPool().query(
          `UPDATE public.admin_impersonation_sessions SET ended_at = now() WHERE id = $1 AND ended_at IS NULL`,
          [claims.impId],
        );
      } catch {
        // Invalid/expired impersonation token still clears cookies on logout
      }
    }
    const rawRefresh = request.cookies[names.memberRefresh];
    if (rawRefresh) {
      await getPool().query(
        `UPDATE public.member_sessions
         SET revoked_at = now()
         WHERE token_family_id = (
           SELECT token_family_id FROM public.member_sessions WHERE refresh_hash = $1 LIMIT 1
         ) AND revoked_at IS NULL`,
        [sha256Hex(rawRefresh)],
      );
    }
    clearMemberAuthCookies(reply, cfg);
    return reply.send({ ok: true });
  });

  // GET /api/v1/auth/me
  app.get('/api/v1/auth/me', { preHandler: [requireMemberAuth] }, async (request) => {
    const member = request.member!;
    const pool = getPool();
    const client = await pool.connect();
    try {
      const [res, fundBalance, workingBalance, escrowBalance, popupRes] = await Promise.all([
        client.query<{
          id: string;
          member_code: string;
          full_name: string;
          email: string | null;
          phone: string | null;
          status: string;
          rank_name: string;
          created_at: string;
          activated_at: string | null;
          has_txn_password: boolean;
          txn_failed_attempts: number;
          txn_locked_until: string | null;
          sponsor_code: string | null;
          sponsor_name: string | null;
          payout_address: string | null;
          payout_cooldown_until: string | null;
        }>(
          `SELECT u.id, u.member_code, u.full_name, u.email, u.phone, u.status, u.rank_name,
                  u.created_at, u.activated_at,
                  (u.transaction_password_hash IS NOT NULL) AS has_txn_password,
                  u.transaction_password_failed_attempts AS txn_failed_attempts,
                  u.transaction_password_locked_until AS txn_locked_until,
                  sp.member_code AS sponsor_code, sp.full_name AS sponsor_name,
                  mpa.address_eip55 AS payout_address, mpa.cooldown_until AS payout_cooldown_until
           FROM public.users u
           LEFT JOIN public.network_nodes nn ON nn.user_id = u.id
           LEFT JOIN public.users sp ON sp.id = nn.sponsor_id
           LEFT JOIN public.member_payout_addresses mpa
             ON mpa.user_id = u.id AND mpa.chain_id = 56 AND mpa.token = 'USDT' AND mpa.is_active = true
           WHERE u.id = $1`,
          [member.userId],
        ),
        getMemberWalletBalance(client, member.userId, 'member_fund', 'USDT'),
        getMemberWalletBalance(client, member.userId, 'member_working', 'USDT'),
        getMemberWalletBalance(client, member.userId, 'member_locked_escrow', 'USDT'),
        client.query<{ id: string; title: string | null; updated_at: string }>(
          `SELECT id, title, updated_at
           FROM public.dashboard_popups
           WHERE is_visible = true
           ORDER BY updated_at DESC
           LIMIT 1`,
        ),
      ]);
      const user = res.rows[0];
      if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'Member not found.');
      const popupRow = popupRes.rows[0];
      const dismissedPopupId = popupRow
        ? await app.stores.cache.get(`popup_dismiss:${member.userId}:${popupRow.id}`)
        : null;
      const activePopup =
        popupRow && !dismissedPopupId
          ? {
              id: popupRow.id,
              title: popupRow.title ?? '',
              imageUrl: `/api/v1/member/popups/${popupRow.id}/image`,
              updatedAt: popupRow.updated_at,
            }
          : null;
      const imp = request.impersonation
        ? {
            active: true,
            sessionId: request.impersonation.sessionId,
            adminId: request.impersonation.adminId,
            reason: request.impersonation.reason,
            expiresAt: request.impersonation.expiresAt,
          }
        : null;

      return {
        id: user.id,
        memberCode: user.member_code,
        fullName: user.full_name,
        email: user.email ?? '',
        mobileNo: user.phone ?? '',
        status: user.status,
        rank: user.rank_name,
        joinedAt: user.created_at,
        activationDate: user.activated_at,
        sponsorCode: user.sponsor_code,
        sponsorName: user.sponsor_name,
        payoutAddress: user.payout_address,
        payoutAddressCooldownUntil: user.payout_cooldown_until,
        hasTransactionPassword: user.has_txn_password,
        transactionPasswordLockedUntil: user.txn_locked_until,
        transactionPasswordFailedAttempts: user.txn_failed_attempts,
        totpEnabled: false,
        fundWalletBalance: fundBalance,
        workingWalletBalance: workingBalance,
        escrowBalance,
        activePopup,
        user: {
          id: user.id,
          memberCode: user.member_code,
          fullName: user.full_name,
          email: user.email,
          phone: user.phone,
          status: user.status,
          rankName: user.rank_name,
          joinedAt: user.created_at,
          activatedAt: user.activated_at,
        },
        impersonation: imp,
      };
    } finally {
      client.release();
    }
  });

  // POST /api/v1/auth/change-password
  app.post('/api/v1/auth/change-password', { preHandler: [requireMemberAuth] }, async (request) => {
    const parsed = changePasswordSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid password payload.');
    }
    const { current_password, new_password, confirm_password } = parsed.data;
    if (confirm_password !== undefined && confirm_password !== new_password) {
      throw new AppError(400, 'PASSWORD_MISMATCH', 'Passwords do not match.');
    }

    const member = request.member!;
    const pool = getPool();
    const userRes = await pool.query<{ password_hash: string | null }>(
      `SELECT password_hash FROM public.users WHERE id = $1`,
      [member.userId],
    );
    const currentHash = userRes.rows[0]?.password_hash;
    if (!currentHash || !(await verifyLoginPassword(currentHash, current_password))) {
      throw new AppError(401, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
    }

    const nextHash = await hashLoginPassword(new_password);
    await withTx(async (client) => {
      await client.query(
        `UPDATE public.users
         SET password_hash = $2, revoked_before = now(), updated_at = now()
         WHERE id = $1`,
        [member.userId, nextHash],
      );
      if (member.sessionId) {
        await client.query(
          `UPDATE public.member_sessions
           SET revoked_at = now()
           WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
          [member.userId, member.sessionId],
        );
      } else {
        await client.query(
          `UPDATE public.member_sessions
           SET revoked_at = now()
           WHERE user_id = $1 AND revoked_at IS NULL`,
          [member.userId],
        );
      }
      await writeAuditLog(client, {
        actorType: 'member',
        actorId: member.userId,
        action: 'member.change_password',
        targetType: 'users',
        targetId: member.userId,
        ipAddr: request.ip,
      });
    });

    return { ok: true };
  });

  // POST /api/v1/auth/transaction-password/request-otp
  app.post(
    '/api/v1/auth/transaction-password/request-otp',
    { preHandler: [requireMemberAuth], config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (request) => {
      const member = request.member!;
      await withTx(async (client) => {
        const res = await client.query<{ email: string | null }>(
          `SELECT email FROM public.users WHERE id = $1`,
          [member.userId],
        );
        const email = res.rows[0]?.email;
        if (!email) {
          throw new AppError(400, 'EMAIL_REQUIRED', 'A valid email is required to receive OTP.');
        }
        await issueOtpChallenge(client, cfg, request.log, {
          userId: member.userId,
          purpose: 'transaction_password_reset',
          destination: email,
          payloadHash: computeOtpPayloadHash([member.userId, 'transaction_password_reset']),
        });
      });
      return { ok: true, message: 'Verification OTP sent to your registered email.' };
    },
  );

  // POST /api/v1/auth/transaction-password/set
  app.post(
    '/api/v1/auth/transaction-password/set',
    { preHandler: [requireMemberAuth], config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request) => {
      const parsed = txnPasswordSetSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid transaction password request.');
      }
      const { login_password, otp_code, new_transaction_password } = parsed.data;
      const member = request.member!;

      const userRes = await getPool().query<{ password_hash: string | null }>(
        `SELECT password_hash FROM public.users WHERE id = $1`,
        [member.userId],
      );
      const loginHash = userRes.rows[0]?.password_hash;
      if (!loginHash || !(await verifyLoginPassword(loginHash, login_password))) {
        throw new AppError(401, 'INVALID_LOGIN_PASSWORD', 'Login password is incorrect.');
      }

      const txnHash = await hashTxnPassword(new_transaction_password);
      await withTx(async (client) => {
        const otpResult = await verifyAndConsumeOtpChallenge(client, cfg, {
          userId: member.userId,
          purpose: 'transaction_password_reset',
          payloadHash: computeOtpPayloadHash([member.userId, 'transaction_password_reset']),
          code: otp_code,
        });
        if (!otpResult.ok) {
          throw new AppError(
            400,
            otpResult.reason === 'LOCKED_OR_EXPIRED' ? 'OTP_LOCKED' : 'OTP_INVALID',
            'OTP verification failed or expired.',
          );
        }
        await client.query(
          `UPDATE public.users
           SET transaction_password_hash = $2,
               transaction_password_failed_attempts = 0,
               transaction_password_locked_until = NULL,
               withdrawal_cooldown_until = now() + interval '24 hours',
               updated_at = now()
           WHERE id = $1`,
          [member.userId, txnHash],
        );
        await writeAuditLog(client, {
          actorType: 'member',
          actorId: member.userId,
          action: 'member.transaction_password_set',
          targetType: 'users',
          targetId: member.userId,
          ipAddr: request.ip,
        });
      });

      return { ok: true, cooldownHours: 24 };
    },
  );

  // POST /api/v1/auth/legacy-setup/request-otp (Zero enumeration oracle!)
  app.post(
    '/api/v1/auth/legacy-setup/request-otp',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const startedAt = Date.now();
      const parsed = legacyRequestOtpSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Member ID is required.');
      }
      const { member_code } = parsed.data;

      await withTx(async (client) => {
        const userRes = await client.query<{
          id: string;
          email: string | null;
          phone: string | null;
          must_reset_password: boolean;
          password_hash: string | null;
          contact_issue_flag: boolean;
        }>(
          `SELECT id, email, phone, must_reset_password, password_hash, contact_issue_flag
           FROM public.users
           WHERE UPPER(member_code) = UPPER($1)
           LIMIT 1`,
          [member_code],
        );
        const user = userRes.rows[0];
        if (!user || !user.must_reset_password || user.password_hash !== null || user.contact_issue_flag || !user.email) {
          return;
        }

        // Duplicate-contact quarantine prevents MLM upline account takeover!
        const dupRes = await client.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt
           FROM public.users
           WHERE LOWER(email::text) = LOWER($1::text)
              OR ($2::text IS NOT NULL AND phone = $2::text)`,
          [user.email, user.phone],
        );
        const dupCount = Number.parseInt(dupRes.rows[0]?.cnt ?? '0', 10);
        if (dupCount > 1) {
          request.log.warn(
            { userId: user.id, memberCode: member_code },
            'Legacy OTP suppressed due to duplicate contact quarantine (use Path B activation code)',
          );
          return;
        }

        await issueOtpChallenge(client, cfg, request.log, {
          userId: user.id,
          purpose: 'migration_reset',
          destination: user.email,
          payloadHash: computeOtpPayloadHash([user.id, 'migration_reset']),
        });
      });

      // Equalize minimum timing (~180ms) to block account-existence timing side channels
      const elapsed = Date.now() - startedAt;
      if (elapsed < 180) {
        await delay(180 - elapsed);
      }

      // ALWAYS return identical generic 200 with zero masked email/phone hints!
      return reply.send({
        ok: true,
        message: 'If this account is eligible for self-service setup, a verification code has been sent.',
      });
    },
  );

  // POST /api/v1/auth/legacy-setup/verify-otp
  app.post(
    '/api/v1/auth/legacy-setup/verify-otp',
    { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } },
    async (request) => {
      const parsed = legacyVerifyOtpSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid legacy setup payload.');
      }
      const { member_code, otp_code, new_password, payout_address } = parsed.data;
      const passwordHash = await hashLoginPassword(new_password);

      await withTx(async (client) => {
        const userRes = await client.query<{
          id: string;
          must_reset_password: boolean;
          password_hash: string | null;
          contact_issue_flag: boolean;
        }>(
          `SELECT id, must_reset_password, password_hash, contact_issue_flag
           FROM public.users WHERE UPPER(member_code) = UPPER($1) FOR UPDATE`,
          [member_code],
        );
        const user = userRes.rows[0];
        if (!user || !user.must_reset_password || user.password_hash !== null || user.contact_issue_flag) {
          throw new AppError(400, 'LEGACY_SETUP_FAILED', 'Verification code invalid or account ineligible.');
        }

        const otpRes = await verifyAndConsumeOtpChallenge(client, cfg, {
          userId: user.id,
          purpose: 'migration_reset',
          payloadHash: computeOtpPayloadHash([user.id, 'migration_reset']),
          code: otp_code,
        });
        if (!otpRes.ok) {
          throw new AppError(
            400,
            otpRes.reason === 'LOCKED_OR_EXPIRED' ? 'OTP_LOCKED' : 'OTP_INVALID',
            'Verification code invalid, expired, or locked.',
          );
        }

        if (payout_address) {
          const norm = validateAndNormalizeBep20Address(payout_address);
          if (!norm.valid || !norm.addressLower || !norm.addressEip55) {
            throw new AppError(400, 'INVALID_PAYOUT_ADDRESS', norm.reason ?? 'Invalid BEP20 address.');
          }
          await client.query(
            `UPDATE public.member_payout_addresses SET is_active = false WHERE user_id = $1 AND is_active = true`,
            [user.id],
          );
          await client.query(
            `INSERT INTO public.member_payout_addresses (
              id, user_id, chain_id, token, address_lower, address_eip55,
              is_active, verified_otp_id, cooldown_until
            ) VALUES ($1, $2, 56, 'USDT', $3, $4, true, $5, now() + interval '48 hours')`,
            [uuidv7(), user.id, norm.addressLower, norm.addressEip55, otpRes.challengeId],
          );
        }

        await client.query(
          `UPDATE public.users
           SET password_hash = $2,
               must_reset_password = false,
               is_email_verified = true,
               status = CASE WHEN status = 'pending_setup' THEN 'active' ELSE status END,
               revoked_before = now(),
               updated_at = now()
           WHERE id = $1`,
          [user.id, passwordHash],
        );

        await writeAuditLog(client, {
          actorType: 'member',
          actorId: user.id,
          action: 'member.legacy_setup_otp',
          targetType: 'users',
          targetId: user.id,
          ipAddr: request.ip,
        });
      });

      return { ok: true, message: 'Password configured. You may now sign in.' };
    },
  );

  // POST /api/v1/auth/legacy-setup/activate-code (Path B — Admin-issued 24h single-use code)
  app.post(
    '/api/v1/auth/legacy-setup/activate-code',
    { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } },
    async (request) => {
      const parsed = legacyActivateCodeSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid activation code payload.');
      }
      const { member_code, activation_code, new_password, payout_address } = parsed.data;
      const pool = getPool();

      // Pre-check eligibility and commit attempt increment on top-level pool
      // OUTSIDE withTx so failed guesses ALWAYS persist and enforce the 5-attempt lockout.
      const preUserRes = await pool.query<{
        id: string;
        must_reset_password: boolean;
        password_hash: string | null;
      }>(
        `SELECT id, must_reset_password, password_hash
         FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
        [member_code],
      );
      const preUser = preUserRes.rows[0];
      if (!preUser || !preUser.must_reset_password || preUser.password_hash !== null) {
        throw new AppError(400, 'ACTIVATION_FAILED', 'Activation code invalid or account already activated.');
      }

      const codeRes = await pool.query<{ id: string; code_hash: string; attempts: number }>(
        `UPDATE public.activation_codes
         SET attempts = attempts + 1
         WHERE id = (
           SELECT id FROM public.activation_codes
           WHERE user_id = $1
             AND used_at IS NULL
             AND revoked_at IS NULL
             AND expires_at > now()
             AND attempts < $2
           ORDER BY created_at DESC
           LIMIT 1
         )
         RETURNING id, code_hash, attempts`,
        [preUser.id, ACTIVATION_CODE_MAX_ATTEMPTS],
      );
      const codeRow = codeRes.rows[0];
      if (!codeRow) {
        throw new AppError(400, 'ACTIVATION_CODE_LOCKED', 'Activation code expired, missing, or locked.');
      }

      const candidateHash = computeHmacHex(cfg.OTP_HMAC_SECRET, `${preUser.id}:activation:${activation_code.trim()}`);
      if (!safeEqualHex(codeRow.code_hash, candidateHash)) {
        throw new AppError(400, 'ACTIVATION_CODE_INVALID', 'Activation code is invalid.');
      }

      const passwordHash = await hashLoginPassword(new_password);

      await withTx(async (client) => {
        const userRes = await client.query<{
          id: string;
          must_reset_password: boolean;
          password_hash: string | null;
        }>(
          `SELECT id, must_reset_password, password_hash
           FROM public.users WHERE id = $1 FOR UPDATE`,
          [preUser.id],
        );
        const user = userRes.rows[0];
        if (!user || !user.must_reset_password || user.password_hash !== null) {
          throw new AppError(400, 'ACTIVATION_FAILED', 'Activation code invalid or account already activated.');
        }

        const usedRes = await client.query<{ id: string }>(
          `UPDATE public.activation_codes
           SET used_at = now()
           WHERE id = $1 AND used_at IS NULL AND revoked_at IS NULL
           RETURNING id`,
          [codeRow.id],
        );
        if ((usedRes.rowCount ?? 0) !== 1) {
          throw new AppError(400, 'ACTIVATION_CODE_LOCKED', 'Activation code expired, missing, or already used.');
        }

        if (payout_address) {
          const norm = validateAndNormalizeBep20Address(payout_address);
          if (!norm.valid || !norm.addressLower || !norm.addressEip55) {
            throw new AppError(400, 'INVALID_PAYOUT_ADDRESS', norm.reason ?? 'Invalid BEP20 address.');
          }
          await client.query(
            `UPDATE public.member_payout_addresses SET is_active = false WHERE user_id = $1 AND is_active = true`,
            [user.id],
          );
          await client.query(
            `INSERT INTO public.member_payout_addresses (
              id, user_id, chain_id, token, address_lower, address_eip55,
              is_active, cooldown_until
            ) VALUES ($1, $2, 56, 'USDT', $3, $4, true, now() + interval '48 hours')`,
            [uuidv7(), user.id, norm.addressLower, norm.addressEip55],
          );
        }

        await client.query(
          `UPDATE public.users
           SET password_hash = $2,
               must_reset_password = false,
               status = CASE WHEN status = 'pending_setup' THEN 'active' ELSE status END,
               revoked_before = now(),
               updated_at = now()
           WHERE id = $1`,
          [user.id, passwordHash],
        );

        await writeAuditLog(client, {
          actorType: 'member',
          actorId: user.id,
          action: 'member.legacy_setup_activation_code',
          targetType: 'users',
          targetId: user.id,
          ipAddr: request.ip,
        });
      });

      return { ok: true, message: 'Account activated. You may now sign in.' };
    },
  );

  // POST /api/v1/auth/impersonate/exchange (also aliased at /api/v1/auth/impersonation/exchange)
  const exchangeHandler = async (request: { body: unknown; ip: string }, reply: Parameters<typeof setImpersonationCookie>[0]) => {
    const parsed = impersonateExchangeSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid handoff code.');
    }
    const handoffHash = computeHmacHex(cfg.OTP_HMAC_SECRET, `impersonate:${parsed.data.code}`);

    const session = await withTx(async (client) => {
      const res = await client.query<{
        id: string;
        admin_id: string;
        target_user_id: string;
        expires_at: string;
        started_at: string;
        admin_status: string;
        admin_revoked_before: string | null;
        member_code: string;
      }>(
        `UPDATE public.admin_impersonation_sessions i
         SET handoff_used_at = now()
         FROM public.admin_users a, public.users u
         WHERE i.handoff_hash = $1
           AND i.handoff_used_at IS NULL
           AND i.handoff_expires_at > now()
           AND i.ended_at IS NULL
           AND i.expires_at > now()
           AND a.id = i.admin_id
           AND u.id = i.target_user_id
         RETURNING i.id, i.admin_id, i.target_user_id, i.expires_at, i.started_at,
                   a.status AS admin_status, a.revoked_before AS admin_revoked_before,
                   u.member_code`,
        [handoffHash],
      );
      const row = res.rows[0];
      if (!row) {
        throw new AppError(401, 'HANDOFF_INVALID', 'Impersonation code expired, already used, or invalid.');
      }
      if (row.admin_status !== 'active') {
        throw new AppError(401, 'ADMIN_REVOKED', 'Originating admin operator is inactive.');
      }
      if (row.admin_revoked_before && new Date(row.admin_revoked_before) >= new Date(row.started_at)) {
        throw new AppError(401, 'ADMIN_REVOKED', 'Originating admin session revoked.');
      }

      await writeAuditLog(client, {
        actorType: 'admin',
        actorId: row.admin_id,
        action: 'impersonation.exchanged',
        targetType: 'users',
        targetId: row.target_user_id,
        ipAddr: request.ip,
        metadata: { impersonationSessionId: row.id },
      });

      return row;
    });

    const ttlRemaining = Math.max(
      1,
      Math.min(
        IMPERSONATION_TTL_SECONDS,
        Math.floor((new Date(session.expires_at).getTime() - Date.now()) / 1000),
      ),
    );
    const impJwt = await signImpersonationAccessToken(cfg, {
      targetUserId: session.target_user_id,
      memberCode: session.member_code,
      impersonationId: session.id,
      adminId: session.admin_id,
      ttlSeconds: ttlRemaining,
    });

    // Non-renewable read-only cookie — NO refresh token!
    setImpersonationCookie(reply, cfg, impJwt, ttlRemaining);
    return reply.send({
      ok: true,
      readOnly: true,
      memberCode: session.member_code,
      expiresAt: new Date(session.expires_at).toISOString(),
    });
  };

  app.post('/api/v1/auth/impersonate/exchange', async (request, reply) => exchangeHandler(request, reply));
  app.post('/api/v1/auth/impersonation/exchange', async (request, reply) => exchangeHandler(request, reply));

  // POST /api/v1/auth/impersonation/end (ONLY mutating route allowed while impersonating!)
  const endImpersonationHandler = async (
    request: Parameters<typeof requireMemberAuth>[0],
    reply: Parameters<typeof clearImpersonationCookie>[0],
  ) => {
    const imp = request.impersonation;
    if (imp) {
      await withTx(async (client) => {
        await client.query(
          `UPDATE public.admin_impersonation_sessions SET ended_at = now() WHERE id = $1 AND ended_at IS NULL`,
          [imp.sessionId],
        );
        await writeAuditLog(client, {
          actorType: 'admin',
          actorId: imp.adminId,
          action: 'impersonation.end',
          targetType: 'users',
          targetId: imp.targetUserId,
          ipAddr: request.ip,
          metadata: { impersonationSessionId: imp.sessionId },
        });
      });
    }
    clearImpersonationCookie(reply, cfg);
    return reply.send({ ok: true });
  };

  app.post('/api/v1/auth/impersonation/end', { preHandler: [requireMemberAuth] }, async (request, reply) =>
    endImpersonationHandler(request, reply),
  );
  app.post('/api/v1/impersonation/end', { preHandler: [requireMemberAuth] }, async (request, reply) =>
    endImpersonationHandler(request, reply),
  );

  // Silence unused import lint on isPgErrorCode if not referenced directly here
  void isPgErrorCode;
}
