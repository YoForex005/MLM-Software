import { isIP } from 'node:net';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppEnv } from '../config/env.js';
import { getPool, type PoolClient } from '../lib/db.js';
import { getCookieNames } from '../lib/cookies.js';
import {
  verifyAdminAccessToken,
  verifyImpersonationAccessToken,
  verifyMemberAccessToken,
} from '../lib/jwt.js';
import { AppError } from '../lib/errors.js';
import { verifyAdminTotpWithReplayGuard } from '../lib/totp.js';

export interface MemberAuthContext {
  userId: string;
  memberCode: string;
  sessionId: string | null;
  status: string;
  isImpersonating: boolean;
}

export interface ImpersonationContext {
  sessionId: string;
  adminId: string;
  targetUserId: string;
  reason: string;
  expiresAt: string;
}

export interface AdminAuthContext {
  adminId: string;
  email: string;
  fullName: string;
  roleId: string | null;
  roleCode: string;
  sessionId: string;
  permissions: Set<string>;
}

declare module 'fastify' {
  interface FastifyRequest {
    member?: MemberAuthContext;
    impersonation?: ImpersonationContext;
    admin?: AdminAuthContext;
  }
}

const SAFE_READONLY_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const IMPERSONATION_END_PATHS = new Set([
  '/api/v1/auth/impersonation/end',
  '/api/v1/impersonation/end',
]);

/**
 * Authenticates a member session (`__Host-vnt_m_imp` OR `__Host-vnt_m_at`).
 * When impersonating:
 * - Validates live PG `admin_impersonation_sessions` row + originating admin's `revoked_before`
 * - Enforces DEFAULT-DENY READ-ONLY (GET/HEAD/OPTIONS + POST /api/v1/auth/impersonation/end ONLY)
 */
export async function requireMemberAuth(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const cfg = request.server.appEnv;
  const names = getCookieNames(cfg.COOKIE_SECURE);
  const impToken = request.cookies[names.memberImpersonation];
  const accessToken = request.cookies[names.memberAccess];
  const pool = getPool();

  if (impToken) {
    let claims;
    try {
      claims = await verifyImpersonationAccessToken(cfg, impToken);
    } catch {
      throw new AppError(401, 'IMPERSONATION_INVALID', 'Impersonation session expired or invalid.');
    }

    const res = await pool.query<{
      id: string;
      admin_id: string;
      target_user_id: string;
      reason: string;
      expires_at: string;
      started_at: string;
      admin_status: string;
      admin_revoked_before: string | null;
      member_code: string;
      member_status: string;
    }>(
      `SELECT
         i.id, i.admin_id, i.target_user_id, i.reason, i.expires_at, i.started_at,
         a.status AS admin_status, a.revoked_before AS admin_revoked_before,
         u.member_code, u.status AS member_status
       FROM public.admin_impersonation_sessions i
       JOIN public.admin_users a ON a.id = i.admin_id
       JOIN public.users u ON u.id = i.target_user_id
       WHERE i.id = $1
         AND i.ended_at IS NULL
         AND i.expires_at > now()`,
      [claims.impId],
    );

    const row = res.rows[0];
    if (!row || row.target_user_id !== claims.sub || row.admin_id !== claims.adminId) {
      throw new AppError(401, 'IMPERSONATION_ENDED', 'Impersonation session is no longer active.');
    }
    if (row.admin_status !== 'active') {
      throw new AppError(401, 'IMPERSONATION_ADMIN_REVOKED', 'Originating admin operator is inactive.');
    }
    if (row.admin_revoked_before && new Date(row.admin_revoked_before) >= new Date(row.started_at)) {
      throw new AppError(401, 'IMPERSONATION_ADMIN_REVOKED', 'Originating admin session was revoked.');
    }

    request.impersonation = {
      sessionId: row.id,
      adminId: row.admin_id,
      targetUserId: row.target_user_id,
      reason: row.reason,
      expiresAt: new Date(row.expires_at).toISOString(),
    };
    request.member = {
      userId: row.target_user_id,
      memberCode: row.member_code,
      sessionId: null,
      status: row.member_status,
      isImpersonating: true,
    };

    const routePath = (request.url.split('?')[0] ?? request.url).replace(/\/+$/, '');
    const isAllowedEnd = request.method === 'POST' && IMPERSONATION_END_PATHS.has(routePath);
    if (!SAFE_READONLY_METHODS.has(request.method) && !isAllowedEnd) {
      void reply.header('X-Impersonation-ReadOnly', 'true');
      throw new AppError(
        403,
        'IMPERSONATION_READ_ONLY',
        'Mutations are disabled during read-only admin impersonation.',
      );
    }
    return;
  }

  if (!accessToken) {
    throw new AppError(401, 'UNAUTHORIZED', 'Member authentication required.');
  }

  let claims;
  try {
    claims = await verifyMemberAccessToken(cfg, accessToken);
  } catch {
    throw new AppError(401, 'TOKEN_EXPIRED', 'Access token expired or invalid.');
  }

  const userRes = await pool.query<{
    id: string;
    member_code: string;
    status: string;
    revoked_before: string | null;
    must_reset_password: boolean;
  }>(
    `SELECT id, member_code, status, revoked_before, must_reset_password
     FROM public.users
     WHERE id = $1`,
    [claims.sub],
  );
  const user = userRes.rows[0];
  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Account not found.');
  }
  if (user.must_reset_password || user.status === 'pending_setup') {
    throw new AppError(403, 'LEGACY_PASSWORD_SETUP_REQUIRED', 'Complete one-time account setup first.');
  }
  if (user.status === 'suspended' || user.status === 'closed') {
    throw new AppError(403, 'ACCOUNT_BLOCKED', 'This account is suspended or closed.');
  }
  if (user.revoked_before && claims.iat && claims.iat * 1000 < new Date(user.revoked_before).getTime()) {
    throw new AppError(401, 'SESSION_REVOKED', 'Session was revoked; please sign in again.');
  }

  const sessionRes = await pool.query<{ id: string; revoked_at: string | null; expires_at: string }>(
    `SELECT id, revoked_at, expires_at
     FROM public.member_sessions
     WHERE id = $1 AND user_id = $2 AND expires_at > now()`,
    [claims.sid, user.id],
  );
  const session = sessionRes.rows[0];
  if (
    !session ||
    session.revoked_at !== null ||
    (session.expires_at && new Date(session.expires_at).getTime() <= Date.now())
  ) {
    throw new AppError(401, 'SESSION_REVOKED', 'Session expired or revoked.');
  }

  request.member = {
    userId: user.id,
    memberCode: user.member_code,
    sessionId: claims.sid,
    status: user.status,
    isImpersonating: false,
  };
}

function normalizeIpAddress(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.startsWith('::ffff:')) {
    const mapped = trimmed.slice(7);
    if (isIP(mapped) === 4) return mapped;
  }
  return trimmed;
}

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  return (((parts[0] ?? 0) << 24) | ((parts[1] ?? 0) << 16) | ((parts[2] ?? 0) << 8) | (parts[3] ?? 0)) >>> 0;
}

function ipv6ToBigInt(ip: string): bigint {
  const halves = ip.split('::');
  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves.length > 1 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
  const missing = halves.length > 1 ? Math.max(0, 8 - left.length - right.length) : 0;
  const groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  let out = 0n;
  for (const g of groups.slice(0, 8)) {
    out = (out << 16n) | BigInt(Number.parseInt(g || '0', 16));
  }
  return out;
}

export function isIpInTrustedProxies(rawIp: string | undefined, trustedProxies: readonly string[]): boolean {
  if (!rawIp || trustedProxies.length === 0) return false;
  const ip = normalizeIpAddress(rawIp);
  const ipVer = isIP(ip);
  if (ipVer === 0) return false;

  for (const entry of trustedProxies) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const [rawNet, rawPrefix] = trimmed.split('/');
    const net = normalizeIpAddress(rawNet ?? '');
    const netVer = isIP(net);
    if (netVer === 0 || netVer !== ipVer) continue;

    if (rawPrefix === undefined) {
      if (ip === net) return true;
      continue;
    }

    const prefix = Number.parseInt(rawPrefix, 10);
    if (ipVer === 4 && Number.isFinite(prefix) && prefix >= 0 && prefix <= 32) {
      const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
      if ((ipv4ToInt(ip) & mask) === (ipv4ToInt(net) & mask)) return true;
    } else if (ipVer === 6 && Number.isFinite(prefix) && prefix >= 0 && prefix <= 128) {
      const shift = BigInt(128 - prefix);
      const mask = prefix === 0 ? 0n : (((1n << 128n) - 1n) >> shift) << shift;
      if ((ipv6ToBigInt(ip) & mask) === (ipv6ToBigInt(net) & mask)) return true;
    }
  }
  return false;
}

export function resolveEffectiveHost(request: FastifyRequest, cfg: Pick<AppEnv, 'trustedProxies'>): string | undefined {
  const peerIp = request.raw.socket?.remoteAddress || request.ip;
  const xfhRaw = request.headers['x-forwarded-host'];
  if (xfhRaw && isIpInTrustedProxies(peerIp, cfg.trustedProxies)) {
    const firstHeader = Array.isArray(xfhRaw) ? xfhRaw[0] : xfhRaw;
    const firstValue = firstHeader?.split(',')[0]?.trim();
    if (firstValue) return firstValue;
  }
  return request.headers.host;
}

export function hostMatchesAdminDomain(
  hostHeader: string | undefined,
  cfg: Pick<AppEnv, 'ADMIN_DOMAIN' | 'NODE_ENV' | 'ALLOW_LOCAL_OPS_PATH'>,
): boolean {
  if (!hostHeader) return false;
  const rawHost = hostHeader.trim().toLowerCase();
  const hostBracketEnd = rawHost.startsWith('[') ? rawHost.indexOf(']') : -1;
  const host = rawHost.startsWith('[')
    ? (hostBracketEnd === -1 ? rawHost : rawHost.slice(0, hostBracketEnd + 1))
    : (rawHost.split(':')[0] ?? '');
  const rawTarget = cfg.ADMIN_DOMAIN.trim().toLowerCase().replace(/^https?:\/\//, '');
  const targetAuthority = (rawTarget.split(/[/?#]/)[0] ?? '').trim();
  const targetBracketEnd = targetAuthority.startsWith('[') ? targetAuthority.indexOf(']') : -1;
  const target = targetAuthority.startsWith('[')
    ? (targetBracketEnd === -1 ? targetAuthority : targetAuthority.slice(0, targetBracketEnd + 1))
    : (targetAuthority.split(':')[0] ?? '');
  if (!host || !target) return false;
  if (host === target) return true;
  if (cfg.NODE_ENV !== 'production' && host === 'ops.localhost') return true;
  if (
    cfg.NODE_ENV !== 'production' &&
    cfg.ALLOW_LOCAL_OPS_PATH === true &&
    (host === 'localhost' || host === '127.0.0.1')
  ) {
    return true;
  }
  return false;
}

/**
 * Verifies Admin TOTP step-up inside the active transaction.
 * Required unconditionally when ENFORCE_ADMIN_TOTP=true; also verified whenever a code is supplied.
 */
export async function verifyAdminTotpStepUp(
  client: PoolClient,
  cfg: AppEnv,
  adminId: string,
  totpCode: string | undefined,
): Promise<string | null> {
  const normalized = (totpCode ?? '').trim();
  if (!cfg.ENFORCE_ADMIN_TOTP && normalized.length === 0) {
    return null;
  }
  const adminRes = await client.query<{ id: string; email: string; totp_secret_enc: string }>(
    `SELECT id, email, totp_secret_enc FROM public.admin_users WHERE id = $1`,
    [adminId],
  );
  const adminRow = adminRes.rows[0];
  if (!adminRow) {
    throw new AppError(401, 'ADMIN_UNAUTHORIZED', 'Admin not found.');
  }
  const ok = await verifyAdminTotpWithReplayGuard(client, cfg, adminRow, normalized);
  if (!ok) {
    throw new AppError(401, 'ADMIN_TOTP_INVALID', 'Valid 6-digit TOTP authenticator code required.');
  }
  return normalized;
}

const DEFAULT_ROLE_PERMS: Record<string, readonly string[]> = {
  finance_ops: [
    'members:read',
    'deposits:read',
    'deposits:manual_make',
    'deposits:manual_check',
    'wallets:direct_credit_make',
    'wallets:direct_credit_check',
    'topups:read',
    'topups:create',
    'commissions:read',
    'commissions:run',
    'withdrawals:read',
    'withdrawals:create',
    'withdrawals:make',
    'withdrawals:check',
    'withdrawals:settle',
    'audit:read',
    'reconciliation:read',
  ],
  compliance_kyc: [
    'members:read',
    'members:block',
    'members:activation_code_issue',
    'kyc:read',
    'kyc:review',
    'audit:read',
    'reconciliation:read',
  ],
  support_readonly: ['members:read', 'deposits:read', 'topups:read', 'withdrawals:read', 'support:read'],
};

/**
 * Factory creating an Admin RBAC preHandler guard.
 * ALWAYS checks PostgreSQL `admin_users` & `admin_sessions` directly (zero evictable cache!)
 */
export function requireAdminAuth(requiredPermission?: string) {
  return async function adminGuard(request: FastifyRequest): Promise<void> {
    const cfg = request.server.appEnv;

    if (cfg.ENFORCE_ADMIN_HOST) {
      const effectiveHost = resolveEffectiveHost(request, cfg);
      if (!hostMatchesAdminDomain(effectiveHost, cfg)) {
        throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
      }
    }

    const names = getCookieNames(cfg.COOKIE_SECURE);
    const token = request.cookies[names.adminAccess];
    if (!token) {
      throw new AppError(401, 'ADMIN_UNAUTHORIZED', 'Admin authentication required.');
    }

    let claims;
    try {
      claims = await verifyAdminAccessToken(cfg, token);
    } catch {
      throw new AppError(401, 'ADMIN_TOKEN_EXPIRED', 'Admin session expired or invalid.');
    }

    const pool = getPool();
    const adminRes = await pool.query<{
      id: string;
      email: string;
      full_name: string;
      role_id: string | null;
      role_code: string;
      status: string;
      revoked_before: string | null;
      session_revoked_at: string | null;
      session_expires_at: string;
    }>(
      `SELECT
         a.id, a.email, a.full_name, a.role_id,
         COALESCE(r.code, a.role) AS role_code,
         a.status, a.revoked_before,
         s.revoked_at AS session_revoked_at,
         s.expires_at AS session_expires_at
       FROM public.admin_users a
       LEFT JOIN public.roles r ON r.id = a.role_id
       INNER JOIN public.admin_sessions s
         ON s.id = $2 AND s.admin_id = a.id
       WHERE a.id = $1`,
      [claims.sub, claims.sid],
    );

    const admin = adminRes.rows[0];
    if (!admin || admin.status !== 'active') {
      throw new AppError(401, 'ADMIN_REVOKED', 'Admin account or session is inactive or missing.');
    }
    if (
      admin.session_revoked_at !== null ||
      !admin.session_expires_at ||
      new Date(admin.session_expires_at).getTime() <= Date.now()
    ) {
      throw new AppError(401, 'ADMIN_SESSION_REVOKED', 'Admin session expired or revoked.');
    }
    if (admin.revoked_before && claims.iat && claims.iat * 1000 < new Date(admin.revoked_before).getTime()) {
      throw new AppError(401, 'ADMIN_REVOKED', 'Admin tokens have been revoked.');
    }

    let dbPerms: string[] = [];
    if (admin.role_id) {
      const permRes = await pool.query<{ permission: string }>(
        `SELECT permission FROM public.roles_permissions WHERE role_id = $1`,
        [admin.role_id],
      );
      dbPerms = permRes.rows.map((r) => r.permission);
    }
    const permissions = new Set<string>(
      dbPerms.length > 0 ? dbPerms : (DEFAULT_ROLE_PERMS[admin.role_code] ?? []),
    );

    if (requiredPermission && admin.role_code !== 'super_admin' && !permissions.has(requiredPermission)) {
      throw new AppError(403, 'ADMIN_FORBIDDEN', `Missing required permission: ${requiredPermission}`);
    }

    request.admin = {
      adminId: admin.id,
      email: admin.email,
      fullName: admin.full_name,
      roleId: admin.role_id,
      roleCode: admin.role_code,
      sessionId: claims.sid,
      permissions,
    };
  };
}
