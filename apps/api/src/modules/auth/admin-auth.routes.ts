import type { FastifyInstance } from 'fastify';
import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';
import type { AppEnv } from '../../config/env.js';
import { hashLoginPassword, verifyDummyLoginPassword, verifyLoginPassword } from '../../lib/argon2.js';
import { writeAuditLog } from '../../lib/audit.js';
import {
  clearAdminAuthCookies,
  getCookieNames,
  setAdminAuthCookies,
} from '../../lib/cookies.js';
import { getPool, withTx } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';
import {
  ADMIN_REFRESH_TTL_SECONDS,
  generateOpaqueToken,
  IMPERSONATION_TTL_SECONDS,
  sha256Hex,
  signAdminAccessToken,
} from '../../lib/jwt.js';
import { computeHmacHex, safeEqualHex } from '../../lib/otp.js';
import { verifyAdminTotpWithReplayGuard } from '../../lib/totp.js';
import {
  hostMatchesAdminDomain,
  requireAdminAuth,
  resolveEffectiveHost,
  verifyAdminTotpStepUp,
} from '../../plugins/auth-guards.js';

const REFRESH_GRACE_MS = 15_000;

const adminLoginSchema = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(128),
  totp_code: z.string().trim().min(6).max(10).optional(),
}).strict();

const adminChangePasswordSchema = z.object({
  current_password: z.string().min(1).max(128),
  new_password: z.string().min(10).max(128),
}).strict();

const impersonateStartSchema = z.object({
  reason: z.string().trim().min(5).max(300),
  ticket_ref: z.string().trim().max(120).optional(),
  totp_code: z.string().trim().min(6).max(10).optional(),
}).strict();

function assertAdminHostIfEnforced(
  request: Parameters<typeof resolveEffectiveHost>[0],
  cfg: Pick<AppEnv, 'ENFORCE_ADMIN_HOST' | 'ADMIN_DOMAIN' | 'NODE_ENV' | 'ALLOW_LOCAL_OPS_PATH' | 'trustedProxies'>,
): void {
  if (!cfg.ENFORCE_ADMIN_HOST) return;
  const effectiveHost = resolveEffectiveHost(request, cfg);
  if (!hostMatchesAdminDomain(effectiveHost, cfg)) {
    throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
  }
}

export async function adminAuthRoutes(app: FastifyInstance): Promise<void> {
  const cfg = app.appEnv;

  // POST /api/v1/admin/auth/login
  app.post('/api/v1/admin/auth/login', {
    config: { rateLimit: { max: 15, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    assertAdminHostIfEnforced(request, cfg);
    const parsed = adminLoginSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid admin login payload.');
    }
    const { email, password, totp_code } = parsed.data;

    const pool = getPool();
    const res = await pool.query<{
      id: string;
      email: string;
      full_name: string;
      role: string;
      role_code: string;
      password_hash: string;
      totp_secret_enc: string;
      status: string;
    }>(
      `SELECT a.id, a.email, a.full_name, a.role,
              COALESCE(r.code, a.role) AS role_code,
              a.password_hash, a.totp_secret_enc, a.status
       FROM public.admin_users a
       LEFT JOIN public.roles r ON r.id = a.role_id
       WHERE LOWER(a.email::text) = LOWER($1::text)
       LIMIT 1`,
      [email],
    );
    const admin = res.rows[0];
    if (!admin || admin.status !== 'active') {
      await verifyDummyLoginPassword(password);
      throw new AppError(401, 'ADMIN_INVALID_CREDENTIALS', 'Invalid operator credentials.');
    }

    const pwdOk = await verifyLoginPassword(admin.password_hash, password);
    if (!pwdOk) {
      throw new AppError(401, 'ADMIN_INVALID_CREDENTIALS', 'Invalid operator credentials.');
    }

    const sessionId = uuidv7();
    const tokenFamilyId = uuidv7();
    const rawRefresh = generateOpaqueToken(32);
    const uaHash = sha256Hex(String(request.headers['user-agent'] ?? ''));

    await withTx(async (client) => {
      if (cfg.ENFORCE_ADMIN_TOTP || (totp_code && totp_code.length > 0)) {
        const totpOk = await verifyAdminTotpWithReplayGuard(client, cfg, admin, totp_code ?? '');
        if (!totpOk) {
          throw new AppError(401, 'ADMIN_TOTP_INVALID', 'Valid 6-digit TOTP authenticator code required.');
        }
      }

      await client.query(
        `INSERT INTO public.admin_sessions (
          id, admin_id, token_family_id, refresh_hash, ip_addr, ua_hash, expires_at
        ) VALUES ($1, $2, $3, $4, $5::inet, $6, $7)`,
        [
          sessionId,
          admin.id,
          tokenFamilyId,
          sha256Hex(rawRefresh),
          request.ip,
          uaHash,
          new Date(Date.now() + ADMIN_REFRESH_TTL_SECONDS * 1000).toISOString(),
        ],
      );

      await writeAuditLog(client, {
        actorType: 'admin',
        actorId: admin.id,
        action: 'admin.login',
        targetType: 'admin_users',
        targetId: admin.id,
        ipAddr: request.ip,
        userAgent: String(request.headers['user-agent'] ?? ''),
      });
    });

    const accessToken = await signAdminAccessToken(cfg, {
      adminId: admin.id,
      roleCode: admin.role_code,
      sessionId,
    });
    setAdminAuthCookies(reply, cfg, { accessToken, refreshToken: rawRefresh });

    return reply.send({
      admin: {
        id: admin.id,
        email: admin.email,
        fullName: admin.full_name,
        role: admin.role_code,
      },
    });
  });

  // POST /api/v1/admin/auth/refresh (strict exact IP + UA match within 15s grace!)
  app.post('/api/v1/admin/auth/refresh', async (request, reply) => {
    assertAdminHostIfEnforced(request, cfg);
    const names = getCookieNames(cfg.COOKIE_SECURE);
    const rawRefresh = request.cookies[names.adminRefresh];
    if (!rawRefresh) {
      throw new AppError(401, 'ADMIN_REFRESH_REQUIRED', 'Admin refresh token missing.');
    }

    const refreshHash = sha256Hex(rawRefresh);
    const uaHash = sha256Hex(String(request.headers['user-agent'] ?? ''));

    const outcome = await withTx(async (client) => {
      const res = await client.query<{
        id: string;
        admin_id: string;
        token_family_id: string;
        ip_addr: string;
        ua_hash: string;
        rotated_at: string | null;
        expires_at: string;
        revoked_at: string | null;
        role_code: string;
        status: string;
      }>(
        `SELECT s.id, s.admin_id, s.token_family_id, host(s.ip_addr) AS ip_addr, s.ua_hash,
                s.rotated_at, s.expires_at, s.revoked_at,
                COALESCE(r.code, a.role) AS role_code, a.status
         FROM public.admin_sessions s
         JOIN public.admin_users a ON a.id = s.admin_id
         LEFT JOIN public.roles r ON r.id = a.role_id
         WHERE s.refresh_hash = $1
         FOR UPDATE`,
        [refreshHash],
      );
      const sess = res.rows[0];
      if (!sess || sess.revoked_at !== null || sess.status !== 'active' || new Date(sess.expires_at).getTime() <= Date.now()) {
        return { kind: 'invalid' as const };
      }

      const ipMatch = sess.ip_addr === request.ip;
      const uaMatch = safeEqualHex(sess.ua_hash, uaHash);

      if (sess.rotated_at !== null) {
        const ageMs = Date.now() - new Date(sess.rotated_at).getTime();
        if (ageMs <= REFRESH_GRACE_MS && ipMatch && uaMatch) {
          return { kind: 'in_progress' as const };
        }
        await client.query(
          `UPDATE public.admin_sessions SET revoked_at = now() WHERE token_family_id = $1 AND revoked_at IS NULL`,
          [sess.token_family_id],
        );
        await writeAuditLog(client, {
          actorType: 'admin',
          actorId: sess.admin_id,
          action: 'admin.refresh_reuse_alert',
          targetType: 'admin_sessions',
          targetId: sess.token_family_id,
          ipAddr: request.ip,
        });
        return { kind: 'reused' as const };
      }

      if (!ipMatch || !uaMatch) {
        await client.query(
          `UPDATE public.admin_sessions SET revoked_at = now() WHERE token_family_id = $1 AND revoked_at IS NULL`,
          [sess.token_family_id],
        );
        return { kind: 'invalid' as const };
      }

      const newSessionId = uuidv7();
      const newRawRefresh = generateOpaqueToken(32);
      await client.query(
        `INSERT INTO public.admin_sessions (
          id, admin_id, token_family_id, refresh_hash, ip_addr, ua_hash, expires_at
        ) VALUES ($1, $2, $3, $4, $5::inet, $6, $7)`,
        [
          newSessionId,
          sess.admin_id,
          sess.token_family_id,
          sha256Hex(newRawRefresh),
          request.ip,
          uaHash,
          new Date(Date.now() + ADMIN_REFRESH_TTL_SECONDS * 1000).toISOString(),
        ],
      );
      await client.query(
        `UPDATE public.admin_sessions SET rotated_at = now(), replaced_by_id = $2 WHERE id = $1`,
        [sess.id, newSessionId],
      );

      return {
        kind: 'rotated' as const,
        adminId: sess.admin_id,
        roleCode: sess.role_code,
        sessionId: newSessionId,
        rawRefresh: newRawRefresh,
      };
    });

    if (outcome.kind === 'in_progress') {
      throw new AppError(409, 'REFRESH_IN_PROGRESS', 'Admin refresh already in progress.');
    }
    if (outcome.kind !== 'rotated') {
      clearAdminAuthCookies(reply, cfg);
      throw new AppError(401, 'ADMIN_SESSION_INVALID', 'Admin session invalid; please sign in again.');
    }

    const accessToken = await signAdminAccessToken(cfg, {
      adminId: outcome.adminId,
      roleCode: outcome.roleCode,
      sessionId: outcome.sessionId,
    });
    setAdminAuthCookies(reply, cfg, { accessToken, refreshToken: outcome.rawRefresh });
    return reply.send({ ok: true });
  });

  // POST /api/v1/admin/auth/logout
  app.post('/api/v1/admin/auth/logout', async (request, reply) => {
    assertAdminHostIfEnforced(request, cfg);
    const names = getCookieNames(cfg.COOKIE_SECURE);
    const rawRefresh = request.cookies[names.adminRefresh];
    if (rawRefresh) {
      await getPool().query(
        `UPDATE public.admin_sessions
         SET revoked_at = now()
         WHERE token_family_id = (
           SELECT token_family_id FROM public.admin_sessions WHERE refresh_hash = $1 LIMIT 1
         ) AND revoked_at IS NULL`,
        [sha256Hex(rawRefresh)],
      );
    }
    clearAdminAuthCookies(reply, cfg);
    return reply.send({ ok: true });
  });

  // GET /api/v1/admin/auth/me
  app.get('/api/v1/admin/auth/me', { preHandler: [requireAdminAuth()] }, async (request) => {
    const admin = request.admin!;
    const permissions = Array.from(admin.permissions);
    return {
      id: admin.adminId,
      username: admin.email,
      email: admin.email,
      fullName: admin.fullName,
      role: admin.roleCode,
      permissions,
      totpEnabled: true,
      admin: {
        id: admin.adminId,
        email: admin.email,
        fullName: admin.fullName,
        role: admin.roleCode,
        permissions,
      },
    };
  });

  // POST /api/v1/admin/auth/change-password
  app.post('/api/v1/admin/auth/change-password', { preHandler: [requireAdminAuth()] }, async (request) => {
    const parsed = adminChangePasswordSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid password payload.');
    }
    const admin = request.admin!;
    const res = await getPool().query<{ password_hash: string }>(
      `SELECT password_hash FROM public.admin_users WHERE id = $1`,
      [admin.adminId],
    );
    const currentHash = res.rows[0]?.password_hash;
    if (!currentHash || !(await verifyLoginPassword(currentHash, parsed.data.current_password))) {
      throw new AppError(401, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
    }
    const newHash = await hashLoginPassword(parsed.data.new_password);
    await withTx(async (client) => {
      await client.query(
        `UPDATE public.admin_users
         SET password_hash = $2, revoked_before = now(), updated_at = now()
         WHERE id = $1`,
        [admin.adminId, newHash],
      );
      await client.query(
        `UPDATE public.admin_sessions
         SET revoked_at = now()
         WHERE admin_id = $1 AND id <> $2 AND revoked_at IS NULL`,
        [admin.adminId, admin.sessionId],
      );
      await writeAuditLog(client, {
        actorType: 'admin',
        actorId: admin.adminId,
        action: 'admin.change_password',
        targetType: 'admin_users',
        targetId: admin.adminId,
        ipAddr: request.ip,
      });
    });
    return { ok: true };
  });

  // POST /api/v1/admin/members/:userCode/impersonate (7-step #code= fragment handoff!)
  app.post(
    '/api/v1/admin/members/:userCode/impersonate',
    { preHandler: [requireAdminAuth('members:impersonate')] },
    async (request) => {
      const params = request.params as { userCode: string };
      const parsed = impersonateStartSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Reason is required for read-only impersonation.');
      }
      const admin = request.admin!;
      const rawCode = generateOpaqueToken(32);
      const handoffHash = computeHmacHex(cfg.OTP_HMAC_SECRET, `impersonate:${rawCode}`);

      const result = await withTx(async (client) => {
        await verifyAdminTotpStepUp(client, cfg, admin.adminId, parsed.data.totp_code);

        const userRes = await client.query<{ id: string; member_code: string }>(
          `SELECT id, member_code FROM public.users WHERE UPPER(member_code) = UPPER($1) LIMIT 1`,
          [params.userCode],
        );
        const target = userRes.rows[0];
        if (!target) {
          throw new AppError(404, 'MEMBER_NOT_FOUND', 'Target member not found.');
        }

        const impId = uuidv7();
        await client.query(
          `INSERT INTO public.admin_impersonation_sessions (
            id, admin_id, target_user_id, reason, ticket_ref,
            handoff_hash, handoff_expires_at, started_at, expires_at
          ) VALUES (
            $1, $2, $3, $4, $5,
            $6, now() + interval '29 seconds', now(), now() + interval '15 minutes'
          )`,
          [impId, admin.adminId, target.id, parsed.data.reason, parsed.data.ticket_ref ?? null, handoffHash],
        );

        await writeAuditLog(client, {
          actorType: 'admin',
          actorId: admin.adminId,
          action: 'impersonation.start',
          targetType: 'users',
          targetId: target.id,
          ipAddr: request.ip,
          reason: parsed.data.reason,
          ticketRef: parsed.data.ticket_ref ?? null,
          metadata: { impersonationSessionId: impId, memberCode: target.member_code },
        });

        return { impId, memberCode: target.member_code };
      });

      const portalBase = cfg.PORTAL_PUBLIC_ORIGIN.replace(/\/+$/, '');
      return {
        impersonationSessionId: result.impId,
        memberCode: result.memberCode,
        expiresInSeconds: IMPERSONATION_TTL_SECONDS,
        handoffExpiresInSeconds: 29,
        redirectUrl: `${portalBase}/impersonate#code=${rawCode}`,
      };
    },
  );
}
