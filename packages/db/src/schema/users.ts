import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { citext, inet } from './custom-types.js';

export const USER_STATUSES = [
  'pending_setup',
  'active',
  'frozen_withdrawals',
  'suspended',
  'closed',
] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const ADMIN_STATUSES = ['active', 'suspended', 'disabled'] as const;
export type AdminStatus = (typeof ADMIN_STATUSES)[number];

export const ADMIN_ROLES = [
  'super_admin',
  'finance_ops',
  'compliance_kyc',
  'support_readonly',
] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const OTP_PURPOSES = [
  'migration_reset',
  'income_transfer',
  'payout_address_bind',
  'transaction_password_reset',
  'email_verify',
  'login_2fa',
] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

export const roles = pgTable('roles', {
  id: uuid('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const rolesPermissions = pgTable(
  'roles_permissions',
  {
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permission: text('permission').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: 'pk_roles_permissions', columns: [t.roleId, t.permission] })],
);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    memberCode: text('member_code').notNull().unique(),
    legacyUserCode: text('legacy_user_code'),
    fullName: text('full_name').notNull(),
    // NO global UNIQUE(email) — legacy imports contain duplicate unverified emails
    email: citext('email'),
    isEmailVerified: boolean('is_email_verified').notNull().default(false),
    contactIssueFlag: boolean('contact_issue_flag').notNull().default(false),
    phone: text('phone'),
    passwordHash: text('password_hash'),
    mustResetPassword: boolean('must_reset_password').notNull().default(false),
    transactionPasswordHash: text('transaction_password_hash'),
    transactionPasswordFailedAttempts: smallint('transaction_password_failed_attempts')
      .notNull()
      .default(0),
    transactionPasswordLockedUntil: timestamp('transaction_password_locked_until', {
      withTimezone: true,
    }),
    revokedBefore: timestamp('revoked_before', { withTimezone: true }),
    totpSecretEnc: text('totp_secret_enc'),
    keyVersion: smallint('key_version'),
    lastUsedTotpStep: integer('last_used_totp_step'),
    status: text('status').$type<UserStatus>().notNull().default('pending_setup'),
    rankName: text('rank_name').notNull().default('New Member'),
    kycTier: text('kyc_tier').notNull().default('none'),
    withdrawalCooldownUntil: timestamp('withdrawal_cooldown_until', { withTimezone: true }),
    profileJson: jsonb('profile_json').$type<Record<string, unknown>>().notNull().default({}),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_users_legacy_user_code')
      .on(t.legacyUserCode)
      .where(sql`${t.legacyUserCode} IS NOT NULL`),
    uniqueIndex('uq_users_verified_email')
      .on(t.email)
      .where(sql`${t.email} IS NOT NULL AND ${t.isEmailVerified} = true`),
    index('idx_users_email').on(t.email),
    index('idx_users_phone').on(t.phone).where(sql`${t.phone} IS NOT NULL`),
    index('idx_users_status_created').on(t.status, t.createdAt),
    check(
      'ck_users_email_non_blank',
      sql`${t.email} IS NULL OR (btrim(${t.email}::text) <> '' AND position(' ' IN ${t.email}::text) = 0)`,
    ),
    check(
      'ck_users_must_reset_null_pwd',
      sql`${t.mustResetPassword} = false OR ${t.passwordHash} IS NULL`,
    ),
    check(
      'ck_users_status',
      sql`${t.status} IN ('pending_setup', 'active', 'frozen_withdrawals', 'suspended', 'closed')`,
    ),
    check(
      'ck_users_txn_pwd_attempts',
      sql`${t.transactionPasswordFailedAttempts} BETWEEN 0 AND 100`,
    ),
    check('ck_users_kyc_tier', sql`${t.kycTier} IN ('none', 'legacy_pending', 'verified', 'rejected')`),
  ],
);

export const adminUsers = pgTable(
  'admin_users',
  {
    id: uuid('id').primaryKey(),
    roleId: uuid('role_id').references(() => roles.id),
    role: text('role').$type<AdminRole>().notNull(),
    email: citext('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    passwordHash: text('password_hash').notNull(),
    totpSecretEnc: text('totp_secret_enc').notNull(),
    keyVersion: smallint('key_version').notNull().default(1),
    lastUsedTotpStep: integer('last_used_totp_step'),
    revokedBefore: timestamp('revoked_before', { withTimezone: true }),
    status: text('status').$type<AdminStatus>().notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'ck_admin_users_role',
      sql`${t.role} IN ('super_admin', 'finance_ops', 'compliance_kyc', 'support_readonly')`,
    ),
    check('ck_admin_users_status', sql`${t.status} IN ('active', 'suspended', 'disabled')`),
    check(
      'ck_admin_users_email_non_blank',
      sql`btrim(${t.email}::text) <> '' AND position(' ' IN ${t.email}::text) = 0`,
    ),
  ],
);

export const adminRecoveryCodes = pgTable(
  'admin_recovery_codes',
  {
    id: uuid('id').primaryKey(),
    adminId: uuid('admin_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_admin_recovery_code').on(t.adminId, t.codeHash),
    index('idx_admin_recovery_unused').on(t.adminId).where(sql`${t.usedAt} IS NULL`),
  ],
);

export const memberSessions = pgTable(
  'member_sessions',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenFamilyId: uuid('token_family_id').notNull(),
    refreshHash: text('refresh_hash').notNull().unique(),
    deviceCookieHash: text('device_cookie_hash'),
    ipAddr: inet('ip_addr'),
    uaHash: text('ua_hash'),
    replacedById: uuid('replaced_by_id'),
    rotatedAt: timestamp('rotated_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'fk_member_sessions_replaced_by',
      columns: [t.replacedById],
      foreignColumns: [t.id],
    }),
    index('idx_member_sessions_family').on(t.tokenFamilyId),
    index('idx_member_sessions_active')
      .on(t.userId, t.expiresAt)
      .where(sql`${t.revokedAt} IS NULL`),
  ],
);

export const adminSessions = pgTable(
  'admin_sessions',
  {
    id: uuid('id').primaryKey(),
    adminId: uuid('admin_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    tokenFamilyId: uuid('token_family_id').notNull(),
    refreshHash: text('refresh_hash').notNull().unique(),
    ipAddr: inet('ip_addr').notNull(),
    uaHash: text('ua_hash').notNull(),
    replacedById: uuid('replaced_by_id'),
    rotatedAt: timestamp('rotated_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'fk_admin_sessions_replaced_by',
      columns: [t.replacedById],
      foreignColumns: [t.id],
    }),
    index('idx_admin_sessions_family').on(t.tokenFamilyId),
    index('idx_admin_sessions_active')
      .on(t.adminId, t.expiresAt)
      .where(sql`${t.revokedAt} IS NULL`),
  ],
);

export const adminImpersonationSessions = pgTable(
  'admin_impersonation_sessions',
  {
    id: uuid('id').primaryKey(),
    adminId: uuid('admin_id')
      .notNull()
      .references(() => adminUsers.id),
    targetUserId: uuid('target_user_id')
      .notNull()
      .references(() => users.id),
    reason: text('reason').notNull(),
    ticketRef: text('ticket_ref'),
    handoffHash: text('handoff_hash').notNull().unique(),
    handoffExpiresAt: timestamp('handoff_expires_at', { withTimezone: true }).notNull(),
    handoffUsedAt: timestamp('handoff_used_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (t) => [
    index('idx_impersonation_active')
      .on(t.adminId, t.targetUserId)
      .where(sql`${t.endedAt} IS NULL`),
    check(
      'ck_impersonation_handoff_ttl',
      sql`${t.handoffExpiresAt} > ${t.startedAt} AND ${t.handoffExpiresAt} <= ${t.startedAt} + interval '30 seconds'`,
    ),
    check(
      'ck_impersonation_session_ttl',
      sql`${t.expiresAt} > ${t.startedAt} AND ${t.expiresAt} <= ${t.startedAt} + interval '15 minutes'`,
    ),
  ],
);

export const activationCodes = pgTable(
  'activation_codes',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // Stores HMAC-SHA256 peppered digest (never plaintext)
    codeHash: text('code_hash').notNull().unique(),
    attempts: smallint('attempts').notNull().default(0),
    issuedByAdminId: uuid('issued_by_admin_id').references(() => adminUsers.id),
    reason: text('reason').notNull(),
    ticketRef: text('ticket_ref'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_activation_codes_active_user')
      .on(t.userId)
      .where(sql`${t.usedAt} IS NULL AND ${t.revokedAt} IS NULL`),
    check('ck_activation_codes_attempts', sql`${t.attempts} BETWEEN 0 AND 5`),
    check(
      'ck_activation_codes_ttl',
      sql`${t.expiresAt} > ${t.createdAt} AND ${t.expiresAt} <= ${t.createdAt} + interval '24 hours'`,
    ),
  ],
);

export const otpChallenges = pgTable(
  'otp_challenges',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: text('purpose').$type<OtpPurpose>().notNull(),
    destinationHash: text('destination_hash').notNull(),
    payloadHash: text('payload_hash').notNull(),
    // Stores HMAC-SHA256 peppered digest (never plaintext OTP)
    codeHash: text('code_hash').notNull(),
    attempts: smallint('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_otp_challenges_active_purpose')
      .on(t.userId, t.purpose)
      .where(sql`${t.usedAt} IS NULL AND ${t.revokedAt} IS NULL`),
    index('idx_otp_challenges_lookup').on(t.userId, t.purpose, t.createdAt),
    check('ck_otp_challenges_attempts', sql`${t.attempts} BETWEEN 0 AND 5`),
    check(
      'ck_otp_challenges_purpose',
      sql`${t.purpose} IN ('migration_reset', 'income_transfer', 'payout_address_bind', 'transaction_password_reset', 'email_verify', 'login_2fa')`,
    ),
    check('ck_otp_challenges_ttl', sql`${t.expiresAt} > ${t.createdAt}`),
  ],
);

export const passwordSetupTokens = pgTable(
  'password_setup_tokens',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull(),
    otpChallengeId: uuid('otp_challenge_id').references(() => otpChallenges.id),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('ck_pwd_setup_channel', sql`${t.channel} IN ('email_otp', 'activation_code')`),
    check(
      'ck_pwd_setup_ttl',
      sql`${t.expiresAt} > ${t.createdAt} AND ${t.expiresAt} <= ${t.createdAt} + interval '15 minutes'`,
    ),
  ],
);
