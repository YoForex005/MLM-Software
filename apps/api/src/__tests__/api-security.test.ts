import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { v7 as uuidv7 } from 'uuid';
import { buildApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { hashLoginPassword } from '../lib/argon2.js';
import { getCookieNames } from '../lib/cookies.js';
import { setPoolForTest, type Pool } from '../lib/db.js';
import { buildSafeCsv, sanitizeSpreadsheetCell } from '../lib/export.js';
import { Secret, TOTP } from 'otpauth';
import { signAdminAccessToken, signImpersonationAccessToken, signMemberAccessToken } from '../lib/jwt.js';
import { computeHmacHex, computeOtpHmac, computeOtpPayloadHash, verifyAndConsumeOtpChallenge } from '../lib/otp.js';
import { hostMatchesAdminDomain } from '../plugins/auth-guards.js';
import { withTx } from '../lib/db.js';

interface FakeUser {
  id: string;
  member_code: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  password_hash: string | null;
  must_reset_password: boolean;
  contact_issue_flag: boolean;
  status: string;
  revoked_before: string | null;
}

interface FakeAdmin {
  id: string;
  email: string;
  full_name: string;
  role: string;
  role_id: string | null;
  password_hash: string;
  totp_secret_enc: string;
  last_used_totp_step: number | null;
  status: string;
  revoked_before: string | null;
}

interface FakeState {
  seq: number;
  users: FakeUser[];
  admins: FakeAdmin[];
  adminSessions: Array<{ id: string; admin_id: string; revoked_at: string | null; expires_at: string }>;
  memberSessions: Array<{ id: string; user_id: string; revoked_at: string | null; expires_at: string }>;
  otpChallenges: Array<{
    id: string;
    user_id: string;
    purpose: string;
    payload_hash: string;
    code_hash: string;
    attempts: number;
    used_at: string | null;
    revoked_at: string | null;
    expires_at: string;
  }>;
  reconciliationRuns: Array<{ id: string; status: string; drift_count: number; summary_json: string }>;
  impersonations: Array<{
    id: string;
    admin_id: string;
    target_user_id: string;
    reason: string;
    handoff_hash: string;
    handoff_expires_at: string;
    handoff_used_at: string | null;
    started_at: string;
    expires_at: string;
    ended_at: string | null;
  }>;
  activationCodes: Array<{
    id: string;
    user_id: string;
    code_hash: string;
    attempts: number;
    used_at: string | null;
    revoked_at: string | null;
    expires_at: string;
  }>;
  withdrawals: Array<{
    id: string;
    user_id: string;
    status: string;
    maker_admin_id: string | null;
    gross_amount: string;
    fee_amount: string;
    net_amount: string;
    net_amount_raw: string;
    destination_hash: string;
  }>;
  nodes: Array<{
    user_id: string;
    sponsor_id: string | null;
    placement_id: string | null;
    position_leg: 'left' | 'right' | 'none';
    is_active: boolean;
    sponsor_depth: number;
    direct_count: number;
  }>;
}

const state: FakeState = {
  seq: 100001,
  users: [],
  admins: [],
  adminSessions: [],
  memberSessions: [],
  otpChallenges: [],
  reconciliationRuns: [],
  impersonations: [],
  activationCodes: [],
  withdrawals: [],
  nodes: [],
};

function createFakePool(): Pool {
  const query = async (sql: string, params: unknown[] = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();

    if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK' || s.startsWith('BEGIN TRANSACTION') || s.startsWith('SAVEPOINT') || s.startsWith('RELEASE SAVEPOINT') || s.startsWith('ROLLBACK TO SAVEPOINT')) {
      return { rows: [], rowCount: 0 };
    }
    if (s === 'SELECT 1') return { rows: [{ '?column?': 1 }], rowCount: 1 };

    // Sponsor lookup
    if (s.includes('SELECT id, member_code FROM public.users WHERE UPPER(member_code) = UPPER($1)')) {
      const code = String(params[0] ?? '').toUpperCase();
      const u = state.users.find((x) => x.member_code.toUpperCase() === code);
      return { rows: u ? [{ id: u.id, member_code: u.member_code }] : [], rowCount: u ? 1 : 0 };
    }

    // Signup nextval VNT seq
    if (s.includes("nextval('public.vnt_member_seq')")) {
      const next = state.seq++;
      return { rows: [{ code: `VNT${next}` }], rowCount: 1 };
    }

    // Insert user
    if (s.startsWith('INSERT INTO public.users')) {
      const [id, member_code, full_name, email, phone, password_hash] = params as string[];
      state.users.push({
        id: id!,
        member_code: member_code!,
        full_name: full_name!,
        email: email ?? null,
        phone: phone ?? null,
        password_hash: password_hash ?? null,
        must_reset_password: false,
        contact_issue_flag: false,
        status: 'active',
        revoked_before: null,
      });
      return { rows: [], rowCount: 1 };
    }

    // Network node lookup for sponsor
    if (s.includes('SELECT user_id, sponsor_depth, sponsor_path::text AS sponsor_path FROM public.network_nodes')) {
      const node = state.nodes.find((n) => n.user_id === params[0]);
      return { rows: node ? [{ ...node, sponsor_path: 'n1' }] : [], rowCount: node ? 1 : 0 };
    }

    // Outermost leaf walk
    if (s.includes('WITH RECURSIVE walk AS')) {
      const rootId = String(params[0]);
      const leg = String(params[1]);
      let curr = rootId;
      for (let i = 0; i < 100; i += 1) {
        const next = state.nodes.find((n) => n.placement_id === curr && n.position_leg === leg);
        if (!next) break;
        curr = next.user_id;
      }
      return { rows: [{ leaf_id: curr }], rowCount: 1 };
    }

    if (s.startsWith('INSERT INTO public.network_nodes')) {
      const [user_id, sponsor_id, placement_id, position_leg, sponsor_depth] = params as [
        string,
        string,
        string,
        'left' | 'right',
        number,
      ];
      state.nodes.push({ user_id, sponsor_id, placement_id, position_leg, is_active: false, sponsor_depth, direct_count: 0 });
      return { rows: [], rowCount: 1 };
    }

    if (s.includes('ensure_member_wallet')) {
      return { rows: [{ ensure_member_wallet: String(params[0]) }], rowCount: 1 };
    }

    // Member login lookup
    if (s.includes('SELECT id, member_code, full_name, email, password_hash, must_reset_password, status FROM public.users')) {
      const code = String(params[0] ?? '').toUpperCase();
      const u = state.users.find((x) => x.member_code.toUpperCase() === code);
      return { rows: u ? [u] : [], rowCount: u ? 1 : 0 };
    }

    // Legacy setup OTP lookup
    if (s.includes('SELECT id, email, phone, must_reset_password, password_hash, contact_issue_flag FROM public.users')) {
      const code = String(params[0] ?? '').toUpperCase();
      const u = state.users.find((x) => x.member_code.toUpperCase() === code);
      return { rows: u ? [u] : [], rowCount: u ? 1 : 0 };
    }

    // Legacy activate-code user lookup (pre-tx by member_code, in-tx FOR UPDATE by id)
    if (s.includes('SELECT id, must_reset_password, password_hash FROM public.users WHERE id = $1')) {
      const u = state.users.find((x) => x.id === params[0]);
      return { rows: u ? [u] : [], rowCount: u ? 1 : 0 };
    }
    if (s.includes('SELECT id, must_reset_password, password_hash FROM public.users')) {
      const code = String(params[0] ?? '').toUpperCase();
      const u = state.users.find((x) => x.member_code.toUpperCase() === code);
      return { rows: u ? [u] : [], rowCount: u ? 1 : 0 };
    }

    // Duplicate email/phone check
    if (s.includes('SELECT COUNT(*)::text AS cnt FROM public.users WHERE LOWER(email::text)')) {
      const email = String(params[0] ?? '').toLowerCase();
      const phone = params[1] ? String(params[1]) : null;
      const cnt = state.users.filter(
        (u) => (u.email && u.email.toLowerCase() === email) || (phone && u.phone === phone),
      ).length;
      return { rows: [{ cnt: String(cnt) }], rowCount: 1 };
    }

    // Activation code consume
    if (s.startsWith('UPDATE public.activation_codes SET attempts = attempts + 1')) {
      const userId = String(params[0]);
      const row = state.activationCodes.find(
        (c) => c.user_id === userId && c.used_at === null && c.revoked_at === null && c.attempts < 5,
      );
      if (!row) return { rows: [], rowCount: 0 };
      row.attempts += 1;
      return { rows: [{ id: row.id, code_hash: row.code_hash, attempts: row.attempts }], rowCount: 1 };
    }
    if (s.startsWith('UPDATE public.activation_codes SET used_at = now()')) {
      const row = state.activationCodes.find((c) => c.id === params[0]);
      if (row) {
        row.used_at = new Date().toISOString();
        return { rows: [{ id: row.id }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
    if (s.startsWith('INSERT INTO public.activation_codes')) {
      const expiresAt = new Date(Date.now() + 23 * 3600_000).toISOString();
      state.activationCodes.push({
        id: String(params[0]),
        user_id: String(params[1]),
        code_hash: String(params[2]),
        attempts: 0,
        used_at: null,
        revoked_at: null,
        expires_at: expiresAt,
      });
      return { rows: [{ expires_at: expiresAt }], rowCount: 1 };
    }
    if (s.includes('AS total_users')) {
      return {
        rows: [{
          total_users: String(state.users.length),
          active_users: String(state.users.filter((u) => u.status === 'active').length),
          inactive_users: '0',
          blocked_users: '0',
        }],
        rowCount: 1,
      };
    }
    if (s.includes('SET password_hash = $2, must_reset_password = false')) {
      const u = state.users.find((x) => x.id === params[0]);
      if (u) {
        u.password_hash = String(params[1]);
        u.must_reset_password = false;
        if (u.status === 'pending_setup') u.status = 'active';
      }
      return { rows: [], rowCount: 1 };
    }

    // Impersonation live guard lookup
    if (s.includes('FROM public.admin_impersonation_sessions i JOIN public.admin_users a')) {
      const imp = state.impersonations.find((x) => x.id === params[0] && x.ended_at === null);
      if (!imp) return { rows: [], rowCount: 0 };
      const admin = state.admins.find((a) => a.id === imp.admin_id);
      const target = state.users.find((u) => u.id === imp.target_user_id);
      if (!admin || !target) return { rows: [], rowCount: 0 };
      return {
        rows: [{
          id: imp.id,
          admin_id: imp.admin_id,
          target_user_id: imp.target_user_id,
          reason: imp.reason,
          expires_at: imp.expires_at,
          started_at: imp.started_at,
          admin_status: admin.status,
          admin_revoked_before: admin.revoked_before,
          member_code: target.member_code,
          member_status: target.status,
        }],
        rowCount: 1,
      };
    }

    // Member session lookup
    if (s.includes('FROM public.member_sessions WHERE id = $1 AND user_id = $2')) {
      const sess = state.memberSessions.find(
        (x) => x.id === params[0] && x.user_id === params[1] && new Date(x.expires_at).getTime() > Date.now(),
      );
      return { rows: sess ? [sess] : [], rowCount: sess ? 1 : 0 };
    }

    // Member auth user lookup
    if (s.includes('SELECT id, member_code, status, revoked_before, must_reset_password FROM public.users WHERE id = $1')) {
      const u = state.users.find((x) => x.id === params[0]);
      return { rows: u ? [u] : [], rowCount: u ? 1 : 0 };
    }

    // Admin auth guard lookup (INNER JOIN admin_sessions)
    if (s.includes('FROM public.admin_users a LEFT JOIN public.roles r ON r.id = a.role_id INNER JOIN public.admin_sessions s')) {
      const admin = state.admins.find((a) => a.id === params[0]);
      const sess = state.adminSessions.find((x) => x.id === params[1] && x.admin_id === params[0]);
      if (!admin || !sess) return { rows: [], rowCount: 0 };
      return {
        rows: [{
          id: admin.id,
          email: admin.email,
          full_name: admin.full_name,
          role_id: admin.role_id,
          role_code: admin.role,
          status: admin.status,
          revoked_before: admin.revoked_before,
          session_revoked_at: sess.revoked_at,
          session_expires_at: sess.expires_at,
        }],
        rowCount: 1,
      };
    }

    // Admin TOTP step-up lookup & replay guard update
    if (s.includes('SELECT id, email, totp_secret_enc FROM public.admin_users WHERE id = $1')) {
      const admin = state.admins.find((a) => a.id === params[0]);
      return {
        rows: admin ? [{ id: admin.id, email: admin.email, totp_secret_enc: admin.totp_secret_enc }] : [],
        rowCount: admin ? 1 : 0,
      };
    }
    if (s.startsWith('UPDATE public.admin_users SET last_used_totp_step = $2')) {
      const admin = state.admins.find((a) => a.id === params[0]);
      const step = Number(params[1]);
      if (!admin || (admin.last_used_totp_step !== null && admin.last_used_totp_step >= step)) {
        return { rows: [], rowCount: 0 };
      }
      admin.last_used_totp_step = step;
      return { rows: [{ id: admin.id }], rowCount: 1 };
    }

    // OTP challenge increment & consume (for lockout persistence tests)
    if (s.startsWith('UPDATE public.otp_challenges SET attempts = attempts + 1')) {
      const userId = String(params[0]);
      const purpose = String(params[1]);
      const maxAttempts = Number(params[2]);
      const row = state.otpChallenges.find(
        (c) =>
          c.user_id === userId &&
          c.purpose === purpose &&
          c.used_at === null &&
          c.revoked_at === null &&
          new Date(c.expires_at).getTime() > Date.now() &&
          c.attempts < maxAttempts,
      );
      if (!row) return { rows: [], rowCount: 0 };
      row.attempts += 1;
      return { rows: [{ id: row.id, code_hash: row.code_hash, payload_hash: row.payload_hash, attempts: row.attempts }], rowCount: 1 };
    }
    if (s.startsWith('UPDATE public.otp_challenges SET used_at = now()')) {
      const row = state.otpChallenges.find((c) => c.id === params[0] && c.used_at === null && c.revoked_at === null);
      if (!row) return { rows: [], rowCount: 0 };
      row.used_at = new Date().toISOString();
      return { rows: [{ id: row.id }], rowCount: 1 };
    }

    // Reconciliation queries
    if (s.includes('AS drift_amount FROM (')) {
      return { rows: [{ cnt: '0', drift_amount: '0.000000' }], rowCount: 1 };
    }
    if (s.includes('AS placed_active_total')) {
      const left = state.nodes.filter((n) => n.position_leg === 'left').length;
      const right = state.nodes.filter((n) => n.position_leg === 'right').length;
      const placedActive = state.nodes.filter((n) => (n.position_leg === 'left' || n.position_leg === 'right') && n.is_active).length;
      const placedInactive = state.nodes.filter((n) => (n.position_leg === 'left' || n.position_leg === 'right') && !n.is_active).length;
      const rootUnplaced = state.nodes.filter((n) => n.position_leg !== 'left' && n.position_leg !== 'right').length;
      return {
        rows: [{
          left_total: String(left),
          right_total: String(right),
          placed_active_total: String(placedActive),
          placed_inactive_total: String(placedInactive),
          root_unplaced_total: String(rootUnplaced),
        }],
        rowCount: 1,
      };
    }
    if (s.includes('FROM public.leg_volume_events WHERE processed_at IS NULL')) {
      return { rows: [{ cnt: '0' }], rowCount: 1 };
    }
    if (s.includes('FROM public.ledger_accounts a LEFT JOIN public.ledger_entries')) {
      return { rows: [{ cnt: '0' }], rowCount: 1 };
    }
    if (s.startsWith('INSERT INTO public.reconciliation_runs')) {
      state.reconciliationRuns.push({
        id: String(params[0]),
        status: String(params[1]),
        drift_count: Number(params[2]),
        summary_json: String(params[3]),
      });
      return { rows: [], rowCount: 1 };
    }
    if (s.includes('FROM public.reconciliation_runs ORDER BY started_at DESC')) {
      return { rows: state.reconciliationRuns, rowCount: state.reconciliationRuns.length };
    }

    // Withdrawal lookup for checker-settle
    if (s.includes('FROM public.withdrawal_requests WHERE id = $1 FOR UPDATE')) {
      const w = state.withdrawals.find((x) => x.id === params[0]);
      return { rows: w ? [w] : [], rowCount: w ? 1 : 0 };
    }

    if (s.startsWith('UPDATE public.admin_impersonation_sessions SET ended_at = now()')) {
      const imp = state.impersonations.find((x) => x.id === params[0]);
      if (imp) imp.ended_at = new Date().toISOString();
      return { rows: [], rowCount: 1 };
    }

    // Default safe no-op for audit_logs, sessions inserts, updates, etc.
    return { rows: [], rowCount: 1 };
  };

  const fakeClient = { query, release: () => undefined };
  return {
    query,
    connect: async () => fakeClient,
    end: async () => undefined,
  } as unknown as Pool;
}

describe('Vantora API v3.0 Security & Domain Tests', () => {
  const testEnv = parseEnv({
    NODE_ENV: 'test',
    REDIS_MODE: 'memory',
    COOKIE_SECURE: 'false',
    ENFORCE_ADMIN_TOTP: 'false',
    ENFORCE_ADMIN_HOST: 'true',
    ADMIN_DOMAIN: 'ops.localhost:3000',
    MEMBER_JWT_SECRET: 'test-member-jwt-secret-key-min-32-chars-xxxxxxxx-1',
    ADMIN_JWT_SECRET: 'test-admin-jwt-secret-key-min-32-chars-xxxxxxxx-2',
    IMPERSONATION_JWT_SECRET: 'test-impersonation-jwt-secret-min-32-chars-xxxxxx-3',
    OTP_HMAC_SECRET: 'test-otp-hmac-pepper-secret-min-32-chars-xxxxxxxx-4',
    DATA_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  });
  const cookieNames = getCookieNames(false);
  let app: FastifyInstance;
  let sponsorId = '';
  let adminId = '';
  let adminSessionId = '';
  let targetMemberId = '';
  let impSessionId = '';

  beforeAll(async () => {
    setPoolForTest(createFakePool());
    app = await buildApp({ env: testEnv, logger: false });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    state.seq = 100001;
    state.users = [];
    state.admins = [];
    state.adminSessions = [];
    state.memberSessions = [];
    state.otpChallenges = [];
    state.reconciliationRuns = [];
    state.impersonations = [];
    state.activationCodes = [];
    state.withdrawals = [];
    state.nodes = [];

    sponsorId = uuidv7();
    const pwdHash = await hashLoginPassword('StrongPass123!');
    state.users.push({
      id: sponsorId,
      member_code: 'MFX100001',
      full_name: 'Legacy Founder',
      email: 'founder@vantora.test',
      phone: '+15550000001',
      password_hash: pwdHash,
      must_reset_password: false,
      contact_issue_flag: false,
      status: 'active',
      revoked_before: null,
    });
    state.nodes.push({
      user_id: sponsorId,
      sponsor_id: null,
      placement_id: null,
      position_leg: 'none',
      is_active: true,
      sponsor_depth: 0,
      direct_count: 0,
    });

    targetMemberId = uuidv7();
    state.users.push({
      id: targetMemberId,
      member_code: 'MFX200002',
      full_name: 'Migrated Legacy Member',
      email: 'dup@vantora.test',
      phone: '+15550000002',
      password_hash: null,
      must_reset_password: true,
      contact_issue_flag: true,
      status: 'pending_setup',
      revoked_before: null,
    });

    adminId = uuidv7();
    adminSessionId = uuidv7();
    state.admins.push({
      id: adminId,
      email: 'ops@vantora.test',
      full_name: 'Ops Admin',
      role: 'super_admin',
      role_id: null,
      password_hash: pwdHash,
      totp_secret_enc: 'JBSWY3DPEHPK3PXP',
      last_used_totp_step: null,
      status: 'active',
      revoked_before: null,
    });
    state.adminSessions.push({
      id: adminSessionId,
      admin_id: adminId,
      revoked_at: null,
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
    });

    impSessionId = uuidv7();
    state.impersonations.push({
      id: impSessionId,
      admin_id: adminId,
      target_user_id: sponsorId,
      reason: 'Support ticket #402 investigation',
      handoff_hash: computeHmacHex(testEnv.OTP_HMAC_SECRET, 'impersonate:raw-test-code'),
      handoff_expires_at: new Date(Date.now() + 25_000).toISOString(),
      handoff_used_at: null,
      started_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 14 * 60 * 1000).toISOString(),
      ended_at: null,
    });
  });

  it('rejects insecure production configuration (COOKIE_SECURE=false or missing REDIS_URL)', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        COOKIE_SECURE: 'false',
        REDIS_URL: 'redis://localhost:6379',
      }),
    ).toThrow();
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        COOKIE_SECURE: 'true',
      }),
    ).toThrow();
  });

  it('signs up a new member with VNT code and binary placement under sponsor', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/signup',
      payload: {
        sponsor_code: 'MFX100001',
        position_leg: 'left',
        full_name: 'Alice Investor',
        mobile: '+15551234567',
        email: 'alice@vantora.test',
        password: 'SecurePassword99!',
        confirm_password: 'SecurePassword99!',
      },
    });
    expect(res.statusCode).toBe(201);
    const json = res.json() as { user: { memberCode: string; positionLeg: string } };
    expect(json.user.memberCode).toMatch(/^VNT\d+$/);
    expect(json.user.positionLeg).toBe('left');
    expect(res.cookies.some((c) => c.name === cookieNames.memberAccess)).toBe(true);
  });

  it('enforces legacy-setup zero enumeration oracle & Path B activation code login flow', async () => {
    // 1. Existing quarantined legacy account & nonexistent ID return IDENTICAL 200 payload!
    const existingRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/legacy-setup/request-otp',
      payload: { member_code: 'MFX200002' },
    });
    const missingRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/legacy-setup/request-otp',
      payload: { member_code: 'MFX999999' },
    });
    expect(existingRes.statusCode).toBe(200);
    expect(missingRes.statusCode).toBe(200);
    expect(existingRes.json()).toEqual(missingRes.json());
    expect(JSON.stringify(existingRes.json())).not.toContain('dup@');

    // 2. Sign-in before setup returns 403 LEGACY_PASSWORD_SETUP_REQUIRED
    const preSignin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/signin',
      payload: { member_code: 'MFX200002', password: 'AnyPassword1!' },
    });
    expect(preSignin.statusCode).toBe(403);
    expect(preSignin.json().error.code).toBe('LEGACY_PASSWORD_SETUP_REQUIRED');

    // 3. Seed Path B Activation Code & redeem it
    const rawCode = 'VNT-ACT-TESTCODE12345';
    state.activationCodes.push({
      id: uuidv7(),
      user_id: targetMemberId,
      code_hash: computeHmacHex(testEnv.OTP_HMAC_SECRET, `${targetMemberId}:activation:${rawCode}`),
      attempts: 0,
      used_at: null,
      revoked_at: null,
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
    });

    const actRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/legacy-setup/activate-code',
      payload: {
        member_code: 'MFX200002',
        activation_code: rawCode,
        new_password: 'NewStrongPassword123!',
      },
    });
    expect(actRes.statusCode).toBe(200);

    // 4. Member can now sign in with the newly set password!
    const postSignin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/signin',
      payload: { member_code: 'MFX200002', password: 'NewStrongPassword123!' },
    });
    expect(postSignin.statusCode).toBe(200);
  });

  it('enforces default-deny read-only impersonation (403 IMPERSONATION_READ_ONLY on mutations)', async () => {
    const impJwt = await signImpersonationAccessToken(testEnv, {
      targetUserId: sponsorId,
      memberCode: 'MFX100001',
      impersonationId: impSessionId,
      adminId,
      ttlSeconds: 600,
    });
    const headers = {
      cookie: `${cookieNames.memberImpersonation}=${impJwt}`,
      origin: 'http://localhost:3000',
    };

    // Mutating endpoints MUST return 403 IMPERSONATION_READ_ONLY
    for (const [url, payload] of [
      ['/api/v1/member/topups', { target_member_code: 'MFX100001', plan_type: 'investment', amount: 100 }],
      ['/api/v1/member/withdrawals', { amount: 50 }],
      ['/api/v1/member/transfers/fund', { recipient_member_code: 'MFX200002', amount: 10, transaction_password: 'abc' }],
      ['/api/v1/member/transfers/income', { recipient_member_code: 'MFX200002', amount: '10', otp_code: '123456' }],
    ] as const) {
      const res = await app.inject({ method: 'POST', url, headers, payload });
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe('IMPERSONATION_READ_ONLY');
    }

    // Impersonation end IS explicitly permitted
    const endRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/impersonation/end',
      headers,
    });
    expect(endRes.statusCode).toBe(200);
  });

  it('blocks Maker-Checker self-approval on withdrawal settlement', async () => {
    const wdrId = uuidv7();
    state.withdrawals.push({
      id: wdrId,
      user_id: sponsorId,
      status: 'maker_approved',
      maker_admin_id: adminId, // SAME admin who tries to settle!
      gross_amount: '100.000000',
      fee_amount: '0.000000',
      net_amount: '100.000000',
      net_amount_raw: '100000000000000000000',
      destination_hash: 'a'.repeat(64),
    });

    const adminJwt = await signAdminAccessToken(testEnv, {
      adminId,
      roleCode: 'super_admin',
      sessionId: adminSessionId,
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/finance/withdrawals/${wdrId}/checker-settle`,
      headers: {
        host: 'ops.localhost:3000',
        origin: 'http://ops.localhost:3000',
        cookie: `${cookieNames.adminAccess}=${adminJwt}`,
      },
      payload: {
        payout_tx_hash: `0x${'1'.repeat(64)}`,
        payout_log_index: 0,
      },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('MAKER_CHECKER_VIOLATION');
  });

  it('blocks admin routes on non-ops portal host', async () => {
    const adminJwt = await signAdminAccessToken(testEnv, {
      adminId,
      roleCode: 'super_admin',
      sessionId: adminSessionId,
    });
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/dashboard',
      headers: {
        host: 'localhost:3000',
        cookie: `${cookieNames.adminAccess}=${adminJwt}`,
      },
    });
    expect(res.statusCode).toBe(404);
  });

  it('sanitizes spreadsheet formula-injection payloads including whitespace and full-width Unicode', () => {
    expect(sanitizeSpreadsheetCell('=CMD|\' /C calc\'!A0')).toBe("'=CMD|' /C calc'!A0");
    expect(sanitizeSpreadsheetCell('+1+1')).toBe("'+1+1");
    expect(sanitizeSpreadsheetCell('-100')).toBe("'-100");
    expect(sanitizeSpreadsheetCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(sanitizeSpreadsheetCell('   =1+1')).toBe("'   =1+1");
    expect(sanitizeSpreadsheetCell('\t=1+1')).toBe("'\t=1+1");
    expect(sanitizeSpreadsheetCell('＝1+1')).toBe("'＝1+1");
    expect(sanitizeSpreadsheetCell('＋1+1')).toBe("'＋1+1");
    expect(sanitizeSpreadsheetCell('100.000000')).toBe('100.000000');

    const csv = buildSafeCsv(['User', 'Formula'], [['MFX1', '=1+1']]).toString('utf8');
    expect(csv).toContain("MFX1,'=1+1");
  });

  it('rejects additional insecure production flags and localhost origins', () => {
    const baseProd = {
      NODE_ENV: 'production',
      COOKIE_SECURE: 'true',
      REDIS_MODE: 'redis',
      REDIS_URL: 'redis://redis:6379',
      APP_DOMAIN: 'portal.vantora.io',
      ADMIN_DOMAIN: 'ops.vantora.io',
      PORTAL_PUBLIC_ORIGIN: 'https://portal.vantora.io',
      ADMIN_PUBLIC_ORIGIN: 'https://ops.vantora.io',
      MEMBER_JWT_SECRET: 'prod-member-jwt-secret-key-min-32-chars-xxxxxxxx-1',
      ADMIN_JWT_SECRET: 'prod-admin-jwt-secret-key-min-32-chars-xxxxxxxx-2',
      IMPERSONATION_JWT_SECRET: 'prod-impersonation-jwt-secret-min-32-chars-xxxxxx-3',
      OTP_HMAC_SECRET: 'prod-otp-hmac-pepper-secret-min-32-chars-xxxxxxxx-4',
      DATA_ENCRYPTION_KEY: 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
    };
    expect(() => parseEnv(baseProd)).not.toThrow();
    expect(() =>
      parseEnv({
        ...baseProd,
        APP_DOMAIN: 'vantora.client.flexymarkets.com',
        ADMIN_DOMAIN: 'vantora.admin.flexymarkets.com',
        PORTAL_PUBLIC_ORIGIN: 'https://vantora.client.flexymarkets.com',
        ADMIN_PUBLIC_ORIGIN: 'https://vantora.admin.flexymarkets.com',
      }),
    ).not.toThrow();
    expect(() => parseEnv({ ...baseProd, APP_DOMAIN: '' })).toThrow();
    expect(() => parseEnv({ ...baseProd, APP_DOMAIN: 'https://vantora.client.flexymarkets.com' })).toThrow();
    expect(() => parseEnv({ ...baseProd, APP_DOMAIN: 'localhost:3000' })).toThrow();
    expect(() => parseEnv({ ...baseProd, ADMIN_DOMAIN: 'vantora.admin.flexymarkets.com/console' })).toThrow();
    expect(() => parseEnv({ ...baseProd, ADMIN_DOMAIN: '127.0.0.1' })).toThrow();
    expect(() => parseEnv({ ...baseProd, ADMIN_DOMAIN: 'ops.localhost:3000' })).toThrow();
    expect(() => parseEnv({ ...baseProd, PORTAL_PUBLIC_ORIGIN: 'http://vantora.client.flexymarkets.com' })).toThrow();
    expect(() => parseEnv({ ...baseProd, ADMIN_PUBLIC_ORIGIN: 'http://vantora.admin.flexymarkets.com' })).toThrow();
    expect(() => parseEnv({ ...baseProd, ENFORCE_ADMIN_TOTP: 'false' })).toThrow();
    expect(() => parseEnv({ ...baseProd, ENFORCE_ADMIN_HOST: 'false' })).toThrow();
    expect(() => parseEnv({ ...baseProd, DEV_LOG_OTP: 'true' })).toThrow();
    expect(() => parseEnv({ ...baseProd, ALLOW_DEV_IMMEDIATE_CREDIT: 'true' })).toThrow();
    expect(() => parseEnv({ ...baseProd, ALLOW_LOCAL_OPS_PATH: 'true' })).toThrow();
    expect(() => parseEnv({ ...baseProd, REDIS_MODE: 'memory' })).toThrow();
    expect(() => parseEnv({ ...baseProd, PORTAL_PUBLIC_ORIGIN: 'https://localhost:3000' })).toThrow();
    expect(() => parseEnv({ ...baseProd, ADMIN_PUBLIC_ORIGIN: 'https://127.0.0.1:3000' })).toThrow();
  });

  it('matches custom ADMIN_DOMAIN subdomains cleanly and normalizes scheme/path/port', () => {
    const customProdCfg = {
      ADMIN_DOMAIN: '  HTTPS://Vantora.Admin.FlexyMarkets.com:443/console?x=1  ',
      NODE_ENV: 'production' as const,
      ALLOW_LOCAL_OPS_PATH: false,
    };
    expect(hostMatchesAdminDomain('vantora.admin.flexymarkets.com', customProdCfg)).toBe(true);
    expect(hostMatchesAdminDomain('vantora.admin.flexymarkets.com:443', customProdCfg)).toBe(true);
    expect(hostMatchesAdminDomain('vantora.client.flexymarkets.com', customProdCfg)).toBe(false);
    expect(hostMatchesAdminDomain('ops.localhost', customProdCfg)).toBe(false);
    expect(
      hostMatchesAdminDomain('[::1]:3000', {
        ADMIN_DOMAIN: 'https://[::1]:3000/ops',
        NODE_ENV: 'production',
        ALLOW_LOCAL_OPS_PATH: false,
      }),
    ).toBe(true);
  });

  it('trusts x-forwarded-host only from TRUSTED_PROXY_CIDRS for admin host routing', async () => {
    const adminJwt = await signAdminAccessToken(testEnv, {
      adminId,
      roleCode: 'super_admin',
      sessionId: adminSessionId,
    });

    const trustedRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/dashboard',
      remoteAddress: '127.0.0.1',
      headers: {
        host: '127.0.0.1:4000',
        'x-forwarded-host': 'ops.localhost:3000, proxy.internal',
        cookie: `${cookieNames.adminAccess}=${adminJwt}`,
      },
    });
    expect(trustedRes.statusCode).toBe(200);

    const untrustedRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/dashboard',
      remoteAddress: '203.0.113.42',
      headers: {
        host: 'localhost:3000',
        'x-forwarded-host': 'ops.localhost:3000',
        cookie: `${cookieNames.adminAccess}=${adminJwt}`,
      },
    });
    expect(untrustedRes.statusCode).toBe(404);
  });

  it('rejects missing and expired admin_sessions with 401', async () => {
    const missingSessJwt = await signAdminAccessToken(testEnv, {
      adminId,
      roleCode: 'super_admin',
      sessionId: uuidv7(),
    });
    const missingRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/dashboard',
      headers: {
        host: 'ops.localhost:3000',
        cookie: `${cookieNames.adminAccess}=${missingSessJwt}`,
      },
    });
    expect(missingRes.statusCode).toBe(401);

    const expiredSessId = uuidv7();
    state.adminSessions.push({
      id: expiredSessId,
      admin_id: adminId,
      revoked_at: null,
      expires_at: new Date(Date.now() - 60_000).toISOString(),
    });
    const expiredSessJwt = await signAdminAccessToken(testEnv, {
      adminId,
      roleCode: 'super_admin',
      sessionId: expiredSessId,
    });
    const expiredRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/dashboard',
      headers: {
        host: 'ops.localhost:3000',
        cookie: `${cookieNames.adminAccess}=${expiredSessJwt}`,
      },
    });
    expect(expiredRes.statusCode).toBe(401);
  });

  it('enforces real TOTP step-up on checker-settle and activation-code when ENFORCE_ADMIN_TOTP=true', async () => {
    const totpEnv = parseEnv({
      NODE_ENV: 'test',
      REDIS_MODE: 'memory',
      COOKIE_SECURE: 'false',
      ENFORCE_ADMIN_TOTP: 'true',
      ENFORCE_ADMIN_HOST: 'true',
      ADMIN_DOMAIN: 'ops.localhost:3000',
      MEMBER_JWT_SECRET: 'test-member-jwt-secret-key-min-32-chars-xxxxxxxx-1',
      ADMIN_JWT_SECRET: 'test-admin-jwt-secret-key-min-32-chars-xxxxxxxx-2',
      IMPERSONATION_JWT_SECRET: 'test-impersonation-jwt-secret-min-32-chars-xxxxxx-3',
      OTP_HMAC_SECRET: 'test-otp-hmac-pepper-secret-min-32-chars-xxxxxxxx-4',
      DATA_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });
    const totpApp = await buildApp({ env: totpEnv, logger: false });
    await totpApp.ready();
    try {
      const makerId = uuidv7();
      const wdrId = uuidv7();
      state.withdrawals.push({
        id: wdrId,
        user_id: sponsorId,
        status: 'maker_approved',
        maker_admin_id: makerId,
        gross_amount: '100.000000',
        fee_amount: '0.000000',
        net_amount: '100.000000',
        net_amount_raw: '100000000000000000000',
        destination_hash: 'a'.repeat(64),
      });

      const adminJwt = await signAdminAccessToken(totpEnv, {
        adminId,
        roleCode: 'super_admin',
        sessionId: adminSessionId,
      });
      const headers = {
        host: 'ops.localhost:3000',
        origin: 'http://ops.localhost:3000',
        cookie: `${cookieNames.adminAccess}=${adminJwt}`,
      };

      const noTotpSettle = await totpApp.inject({
        method: 'POST',
        url: `/api/v1/admin/finance/withdrawals/${wdrId}/checker-settle`,
        headers,
        payload: { payout_tx_hash: `0x${'2'.repeat(64)}`, payout_log_index: 0 },
      });
      expect(noTotpSettle.statusCode).toBe(401);
      expect(noTotpSettle.json().error.code).toBe('ADMIN_TOTP_INVALID');

      const noTotpAct = await totpApp.inject({
        method: 'POST',
        url: '/api/v1/admin/members/MFX200002/activation-code',
        headers,
        payload: { reason: 'Verified via support call #99' },
      });
      expect(noTotpAct.statusCode).toBe(401);
      expect(noTotpAct.json().error.code).toBe('ADMIN_TOTP_INVALID');

      const validTotp = new TOTP({
        issuer: 'Vantora Ops',
        label: 'ops@vantora.test',
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
        secret: Secret.fromBase32('JBSWY3DPEHPK3PXP'),
      }).generate();
      const okAct = await totpApp.inject({
        method: 'POST',
        url: '/api/v1/admin/members/MFX200002/activation-code',
        headers,
        payload: { reason: 'Verified via support call #99', totp_code: validTotp },
      });
      expect(okAct.statusCode).toBe(201);
      expect(String(okAct.json().activationCode)).toMatch(/^VNT-ACT-/);
    } finally {
      await totpApp.close();
    }
  });

  it('blocks member zero-value topup requests with 403 ADMIN_ONLY_PLAN', async () => {
    const memberSessId = uuidv7();
    state.memberSessions.push({
      id: memberSessId,
      user_id: sponsorId,
      revoked_at: null,
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
    });
    const memberJwt = await signMemberAccessToken(testEnv, {
      userId: sponsorId,
      memberCode: 'MFX100001',
      sessionId: memberSessId,
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/member/topups',
      headers: {
        origin: 'http://localhost:3000',
        cookie: `${cookieNames.memberAccess}=${memberJwt}`,
      },
      payload: {
        target_member_code: 'MFX100001',
        plan_type: 'zero',
        amount: 0,
      },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('ADMIN_ONLY_PLAN');
  });

  it('computes balanced tree partition excluding root/unplaced nodes and persists reconciliation snapshot', async () => {
    state.nodes.push(
      { user_id: uuidv7(), sponsor_id: sponsorId, placement_id: sponsorId, position_leg: 'left', is_active: true, sponsor_depth: 1, direct_count: 0 },
      { user_id: uuidv7(), sponsor_id: sponsorId, placement_id: sponsorId, position_leg: 'right', is_active: false, sponsor_depth: 1, direct_count: 0 },
    );
    const adminJwt = await signAdminAccessToken(testEnv, {
      adminId,
      roleCode: 'super_admin',
      sessionId: adminSessionId,
    });
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/reconciliation',
      headers: {
        host: 'ops.localhost:3000',
        cookie: `${cookieNames.adminAccess}=${adminJwt}`,
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.zeroSumDrift).toBe('0.000000');
    expect(body.treePartitionBalanced).toBe(true);
    expect(body.leftPlusRight).toBe(2);
    expect(body.activePlusInactive).toBe(2);
    expect(body.rootAndUnplacedNodes).toBe(1);
    expect(body.live.healthy).toBe(true);
    expect(state.reconciliationRuns.length).toBe(1);
    expect(state.reconciliationRuns[0]?.status).toBe('passed');
  });

  it('rejects CSRF Sec-Fetch-Site: same-site when Origin header is absent', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: {
        cookie: `${cookieNames.memberAccess}=dummy`,
        'sec-fetch-site': 'same-site',
      },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('CSRF_FETCH_SITE_REJECTED');
  });

  it('commits OTP attempt increments outside caller transactions and locks out after 5 wrong guesses', async () => {
    const payloadHash = computeOtpPayloadHash([sponsorId, 'income_transfer', 'MFX200002', '10.000000']);
    const otpId = uuidv7();
    state.otpChallenges.push({
      id: otpId,
      user_id: sponsorId,
      purpose: 'income_transfer',
      payload_hash: payloadHash,
      code_hash: computeOtpHmac(testEnv.OTP_HMAC_SECRET, sponsorId, 'income_transfer', payloadHash, '123456'),
      attempts: 0,
      used_at: null,
      revoked_at: null,
      expires_at: new Date(Date.now() + 600_000).toISOString(),
    });

    for (let i = 1; i <= 5; i += 1) {
      const outcome = await withTx((client) =>
        verifyAndConsumeOtpChallenge(client, testEnv, {
          userId: sponsorId,
          purpose: 'income_transfer',
          payloadHash,
          code: '000000',
        }),
      );
      expect(outcome).toEqual({ ok: false, reason: 'INVALID' });
      expect(state.otpChallenges[0]?.attempts).toBe(i);
    }

    // 6th attempt must return LOCKED_OR_EXPIRED even with the real code
    const locked = await withTx((client) =>
      verifyAndConsumeOtpChallenge(client, testEnv, {
        userId: sponsorId,
        purpose: 'income_transfer',
        payloadHash,
        code: '123456',
      }),
    );
    expect(locked).toEqual({ ok: false, reason: 'LOCKED_OR_EXPIRED' });
  });
});
