import { createHash } from 'node:crypto';
import { hash as argon2Hash } from '@node-rs/argon2';
import { PERMISSIONS } from '@vantora/shared/rbac';
import { Decimal } from 'decimal.js';
import { and, eq, notInArray, sql } from 'drizzle-orm';
import * as OTPAuth from 'otpauth';
import {
  acquireMemberWorkingLocks,
  createDbPool,
  ensureMemberWallet,
  getSystemShardKey,
  postLedgerTx,
} from './client.js';
import { loadDotEnv, resolveMigratorDatabaseUrl } from './load-env.js';
import {
  adminReceiverAddresses,
  adminUsers,
  auditLogs,
  commissionRuns,
  depositAddresses,
  incomeRecords,
  ledgerAccounts,
  legVolumeEvents,
  levelIncomeRules,
  manualFundRequests,
  memberLegVolumeMonthly,
  networkNodes,
  plans,
  roles,
  rolesPermissions,
  salarySlabs,
  sponsorClosure,
  subscriptions,
  SYSTEM_ACCOUNT_TYPES,
  systemSettings,
  topups,
  users,
  withdrawalRequests,
  type AccountClass,
  type AdminRole,
  type NormalBalance,
  type PositionLeg,
  type SystemAccountType,
} from './schema/index.js';

const ARGON2_OPTIONS = {
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 1,
} as const;

const CURRENCY = 'USDT';
const SHARD_COUNT = 32;
const BSC_CHAIN_ID = 56;

const SYSTEM_ACCOUNT_META: Record<
  SystemAccountType,
  { accountClass: AccountClass; normalBalance: NormalBalance }
> = {
  sys_yield_reserve: { accountClass: 'expense', normalBalance: 'debit' },
  sys_commission_pool: { accountClass: 'expense', normalBalance: 'debit' },
  sys_gateway_clearing: { accountClass: 'asset', normalBalance: 'debit' },
  sys_fee_revenue: { accountClass: 'revenue', normalBalance: 'credit' },
  sys_rounding_dust: { accountClass: 'expense', normalBalance: 'debit' },
  sys_migration_opening: { accountClass: 'equity', normalBalance: 'credit' },
  sys_unallocated_overpayment: { accountClass: 'liability', normalBalance: 'credit' },
  sys_adjustment_clearing: { accountClass: 'equity', normalBalance: 'credit' },
  sys_compounding_clearing: { accountClass: 'liability', normalBalance: 'credit' },
  sys_treasury_sweep: { accountClass: 'asset', normalBalance: 'debit' },
};

/**
 * Deterministic UUIDv7-shaped ID for idempotent seeds.
 * Ensures re-running seed.ts produces identical PKs and zero duplicate rows.
 */
function seedUuid(key: string): string {
  const bytes = createHash('sha256').update(`vantora:seed:${key}`, 'utf8').digest().subarray(0, 16);
  const b = Buffer.from(bytes);
  // Stamp RFC 9562 version 7 and variant 10xx
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x70;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const hex = b.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function deterministicAddress(label: string): { lower: string; eip55: string } {
  const hash = createHash('sha256').update(`vantora:dev-addr:${label}`, 'utf8').digest('hex');
  const lower = `0x${hash.slice(0, 40)}`;
  return { lower, eip55: lower };
}

function toWei18(amountStr: string): string {
  return new Decimal(amountStr).mul(new Decimal('1000000000000000000')).toFixed(0);
}

function base36PathLabel(seq: number): string {
  return `n${seq.toString(36)}`;
}

async function runSeed(): Promise<void> {
  loadDotEnv();
  const isProd = process.env.NODE_ENV === 'production';
  const allowProdSystemSeed = process.env.ALLOW_PROD_SEED === 'system-only';
  if (isProd && !allowProdSystemSeed) {
    throw new Error(
      'Refusing to run dev seed in production. Set ALLOW_PROD_SEED=system-only to seed system accounts & defaults only.',
    );
  }

  const connectionString = resolveMigratorDatabaseUrl();
  if (!connectionString) {
    throw new Error(
      'DATABASE_MIGRATOR_URL (or MIGRATION_DATABASE_URL / DATABASE_URL in dev) is required.',
    );
  }

  const { pool, db } = createDbPool(connectionString, {
    max: 5,
    statementTimeoutMs: 60_000,
    applicationName: 'vantora-seed',
  });

  try {
    console.log('[seed] Seeding 10 system account types x 32 shards in USDT...');
    const sysAccountRows = SYSTEM_ACCOUNT_TYPES.flatMap((accountType) => {
      const meta = SYSTEM_ACCOUNT_META[accountType];
      return Array.from({ length: SHARD_COUNT }, (_, shardKey) => ({
        id: seedUuid(`sysacct:${accountType}:${CURRENCY}:${shardKey}`),
        ownerType: 'system' as const,
        userId: null,
        accountType,
        accountClass: meta.accountClass,
        normalBalance: meta.normalBalance,
        shardKey,
        currency: CURRENCY,
        allowOverdraft: true,
      }));
    });

    await db.insert(ledgerAccounts).values(sysAccountRows).onConflictDoNothing();

    console.log('[seed] Seeding RBAC roles & permissions...');
    const roleDefs: Array<{
      code: AdminRole;
      name: string;
      description: string;
      permissions: string[];
    }> = [
      {
        code: 'super_admin',
        name: 'Super Administrator',
        description: 'Full platform governance, Maker-Checker overrides, and RBAC control.',
        // Exact canonical union from @vantora/shared/rbac (covers every apps/api requireAdminAuth guard)
        permissions: [...PERMISSIONS],
      },
      {
        code: 'finance_ops',
        name: 'Finance Operations',
        description: 'Treasury, deposits, Safe Multisig withdrawal approvals, and ledger review.',
        // Aligned 1:1 with DEFAULT_ROLE_PERMS.finance_ops in apps/api/src/plugins/auth-guards.ts
        permissions: [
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
      },
      {
        code: 'compliance_kyc',
        name: 'Compliance & Legacy KYC',
        description: 'Legacy PAN/Aadhar review panel and audit trail inspection.',
        // Aligned 1:1 with DEFAULT_ROLE_PERMS.compliance_kyc in apps/api/src/plugins/auth-guards.ts
        permissions: [
          'members:read',
          'members:block',
          'members:activation_code_issue',
          'kyc:read',
          'kyc:review',
          'audit:read',
          'reconciliation:read',
        ],
      },
      {
        code: 'support_readonly',
        name: 'Support (Read-Only)',
        description: 'Member directory inspection and 1-to-1 support messaging.',
        // Aligned 1:1 with DEFAULT_ROLE_PERMS.support_readonly in apps/api/src/plugins/auth-guards.ts
        permissions: [
          'members:read',
          'deposits:read',
          'topups:read',
          'withdrawals:read',
          'support:read',
        ],
      },
    ];

    const roleIdByCode = new Map<AdminRole, string>();
    for (const def of roleDefs) {
      const seedRoleId = seedUuid(`role:${def.code}`);
      const [roleRow] = await db
        .insert(roles)
        .values({
          id: seedRoleId,
          code: def.code,
          name: def.name,
          description: def.description,
        })
        .onConflictDoUpdate({
          target: roles.code,
          set: {
            name: def.name,
            description: def.description,
            updatedAt: new Date(),
          },
        })
        .returning({ id: roles.id });

      const roleId = roleRow?.id ?? seedRoleId;
      roleIdByCode.set(def.code, roleId);

      // Idempotently sync roles_permissions: prune stale strings and insert canonical grants
      await db.transaction(async (tx) => {
        await tx
          .delete(rolesPermissions)
          .where(
            and(
              eq(rolesPermissions.roleId, roleId),
              notInArray(rolesPermissions.permission, def.permissions),
            ),
          );
        await tx
          .insert(rolesPermissions)
          .values(def.permissions.map((permission) => ({ roleId, permission })))
          .onConflictDoNothing();
      });
    }

    console.log('[seed] Seeding default plans, level rules, salary slabs & system_settings...');
    const investmentPlanId = seedUuid('plan:INVESTMENT_STANDARD:1');
    const zeroPlanId = seedUuid('plan:ZERO_ACTIVATION:1');

    await db
      .insert(plans)
      .values([
        {
          id: investmentPlanId,
          code: 'INVESTMENT_STANDARD',
          name: 'Standard Investment',
          version: 1,
          planType: 'investment',
          currency: CURRENCY,
          minAmount: '100.000000',
          maxAmount: null,
          stepAmount: '100.000000',
          tenureDays: null,
          yieldRateBps: '700.000000', // 7% monthly ROI
          closingDay: 11,
          cappingMultiplier: '3.0000',
          activationFeeAmount: '0.000000',
          rulesJson: {
            roiCycle: 'monthly',
            closingDayUtc: 11,
            compoundingWindowDays: 5,
            countsForBinaryVolume: true,
            countsForLevelIncome: true,
          },
          status: 'active',
        },
        {
          id: zeroPlanId,
          code: 'ZERO_ACTIVATION',
          name: 'Zero Activation Slot',
          version: 1,
          planType: 'zero',
          currency: CURRENCY,
          minAmount: '0.000000',
          maxAmount: '0.000000',
          stepAmount: '0.000000',
          tenureDays: null,
          yieldRateBps: '0',
          closingDay: 11,
          cappingMultiplier: null,
          activationFeeAmount: '0.000000',
          rulesJson: {
            roiCycle: 'none',
            countsForBinaryVolume: false,
            countsForLevelIncome: false,
          },
          status: 'active',
        },
      ])
      .onConflictDoNothing();

    const defaultLevels: Array<{ depth: number; ratePct: string; minDirect: number }> = [
      { depth: 1, ratePct: '5.0000', minDirect: 1 },
      { depth: 2, ratePct: '3.0000', minDirect: 1 },
      { depth: 3, ratePct: '2.0000', minDirect: 2 },
      { depth: 4, ratePct: '1.0000', minDirect: 2 },
      { depth: 5, ratePct: '1.0000', minDirect: 3 },
      { depth: 6, ratePct: '0.5000', minDirect: 3 },
      { depth: 7, ratePct: '0.5000', minDirect: 4 },
      { depth: 8, ratePct: '0.5000', minDirect: 4 },
      { depth: 9, ratePct: '0.2500', minDirect: 5 },
      { depth: 10, ratePct: '0.2500', minDirect: 5 },
    ];

    await db
      .insert(levelIncomeRules)
      .values(
        defaultLevels.map((lvl) => ({
          id: seedUuid(`level_rule:${investmentPlanId}:${lvl.depth}`),
          planId: investmentPlanId,
          levelDepth: lvl.depth,
          ratePct: lvl.ratePct,
          minDirectRequired: lvl.minDirect,
          isActive: true,
        })),
      )
      .onConflictDoNothing();

    await db
      .insert(salarySlabs)
      .values([
        {
          id: seedUuid('salary_slab:SLAB_2000'),
          slabCode: 'SLAB_2000',
          targetBusiness: '2000.000000',
          powerCapPct: '70.00',
          weakerMinPct: '30.00',
          monthlyRewardPct: '2.0000',
          monthlyRewardAmount: '40.000000',
          isActive: true,
        },
        {
          id: seedUuid('salary_slab:SLAB_5000'),
          slabCode: 'SLAB_5000',
          targetBusiness: '5000.000000',
          powerCapPct: '70.00',
          weakerMinPct: '30.00',
          monthlyRewardPct: '2.0000',
          monthlyRewardAmount: '100.000000',
          isActive: true,
        },
        {
          id: seedUuid('salary_slab:SLAB_10000'),
          slabCode: 'SLAB_10000',
          targetBusiness: '10000.000000',
          powerCapPct: '70.00',
          weakerMinPct: '30.00',
          monthlyRewardPct: '2.0000',
          monthlyRewardAmount: '200.000000',
          isActive: true,
        },
        {
          id: seedUuid('salary_slab:SLAB_25000'),
          slabCode: 'SLAB_25000',
          targetBusiness: '25000.000000',
          powerCapPct: '70.00',
          weakerMinPct: '30.00',
          monthlyRewardPct: '2.0000',
          monthlyRewardAmount: '500.000000',
          isActive: true,
        },
      ])
      .onConflictDoNothing();

    const settingsDefs: Array<{ key: string; valueJson: unknown; description: string }> = [
      { key: 'roi_closing_day', valueJson: 11, description: 'Monthly ROI closing day (UTC).' },
      { key: 'roi_closing_tz', valueJson: 'UTC', description: 'Authoritative ROI schedule timezone.' },
      {
        key: 'compounding_window_days',
        valueJson: 5,
        description: 'Days post-ROI credit during which compounding is permitted.',
      },
      {
        key: 'withdrawal_min_amount',
        valueJson: '10.000000',
        description: 'Minimum withdrawal amount in USDT.',
      },
      {
        key: 'withdrawal_step_amount',
        valueJson: '1.000000',
        description: 'Withdrawal increment step in USDT.',
      },
      {
        key: 'default_withdrawal_fee_pct',
        valueJson: '0',
        description: 'Default withdrawal fee percentage (0% Ajaraa baseline).',
      },
      {
        key: 'activation_fee_amount',
        valueJson: '0.000000',
        description: 'Optional first-topup activation fee.',
      },
      {
        key: 'capping_multiplier',
        valueJson: '3.0000',
        description: 'Default subscription earning cap multiplier.',
      },
      {
        key: 'max_level_income_depth',
        valueJson: 20,
        description: 'Maximum unilevel depth (hard ceiling <= 20).',
      },
      {
        key: 'p2p_income_cooldown_seconds',
        valueJson: 300,
        description: 'Same-recipient Income P2P cooldown window in seconds (5 min).',
      },
      {
        key: 'payout_address_cooldown_hours',
        valueJson: 48,
        description: 'Cooldown after binding or updating member BEP20 payout address.',
      },
      {
        key: 'deposit_rules',
        valueJson: {
          usdtMin: '10.000000',
          usdtStep: '10.000000',
          manualMin: '100.000000',
          manualStep: '10.000000',
          intentExpiryMinutes: 10,
        },
        description: 'Auto BEP20 USDT and manual slip deposit validation limits.',
      },
      {
        key: 'maker_checker_thresholds',
        valueJson: {
          withdrawalUsd: '500.000000',
          manualDepositUsd: '500.000000',
          directCreditUsd: '100.000000',
        },
        description: 'Dual-control approval thresholds (USDT).',
      },
    ];

    await db.insert(systemSettings).values(settingsDefs).onConflictDoNothing();

    const placeholderTreasury = '0x1111111111111111111111111111111111111111';
    await db
      .insert(adminReceiverAddresses)
      .values({
        id: seedUuid('admin_receiver:dev_placeholder:56'),
        chainId: BSC_CHAIN_ID,
        token: CURRENCY,
        addressLower: placeholderTreasury,
        addressEip55: placeholderTreasury,
        label: 'DEV_PLACEHOLDER_MANUAL_SLIP_REFERENCE',
        attestationSig: null,
        isActive: true,
      })
      .onConflictDoNothing();

    if (isProd) {
      console.log('[seed] Production system-only seed complete (skipped dev admins & demo members).');
      return;
    }

    // ========================================================================
    // Local Development Only: Admins & 12-Member Binary Genealogy Demo Tree
    // ========================================================================
    const devAdminPassword = process.env.DEV_SEED_ADMIN_PASSWORD ?? 'VantoraAdmin!2026';
    const devMemberPassword = process.env.DEV_SEED_MEMBER_PASSWORD ?? 'VantoraDev!2026';
    const devTxnPassword = process.env.DEV_SEED_TXN_PASSWORD ?? 'VantoraTxn!2026';

    // Deterministic Base32 secrets strictly for local dev QA
    const superAdminBase32 = OTPAuth.Secret.fromUTF8('VANTORA_DEV_SUPERADMIN_TOTP_01').base32;
    const financeOpsBase32 = OTPAuth.Secret.fromUTF8('VANTORA_DEV_FINANCEOPS_TOTP_02').base32;

    const superAdminId = seedUuid('admin:superadmin@vantora.local');
    const financeOpsId = seedUuid('admin:financeops@vantora.local');

    const [superAdminHash, financeOpsHash, memberPwdHash, memberTxnHash] = await Promise.all([
      argon2Hash(devAdminPassword, ARGON2_OPTIONS),
      argon2Hash(devAdminPassword, ARGON2_OPTIONS),
      argon2Hash(devMemberPassword, ARGON2_OPTIONS),
      argon2Hash(devTxnPassword, ARGON2_OPTIONS),
    ]);

    await db
      .insert(adminUsers)
      .values([
        {
          id: superAdminId,
          roleId: roleIdByCode.get('super_admin') ?? null,
          role: 'super_admin',
          email: 'superadmin@vantora.local',
          fullName: 'Elena Vance (Super Admin)',
          passwordHash: superAdminHash,
          totpSecretEnc: `dev-plain:${superAdminBase32}`,
          keyVersion: 1,
          status: 'active',
        },
        {
          id: financeOpsId,
          roleId: roleIdByCode.get('finance_ops') ?? null,
          role: 'finance_ops',
          email: 'financeops@vantora.local',
          fullName: 'Marcus Reid (Finance Ops)',
          passwordHash: financeOpsHash,
          totpSecretEnc: `dev-plain:${financeOpsBase32}`,
          keyVersion: 1,
          status: 'active',
        },
      ])
      .onConflictDoNothing();

    console.log('[seed] DEV ONLY Admin TOTP Secrets (do NOT use in production):');
    console.log(`       superadmin@vantora.local  -> TOTP base32: ${superAdminBase32}`);
    console.log(`       financeops@vantora.local  -> TOTP base32: ${financeOpsBase32}`);

    interface DemoMemberDef {
      code: string;
      legacyCode: string | null;
      fullName: string;
      email: string;
      phone: string;
      sponsorCode: string | null;
      placementCode: string | null;
      leg: PositionLeg;
      topupUsd: string;
      fundBalanceUsd: string;
      roiUsd: string;
      isLegacyPending?: boolean;
      contactIssue?: boolean;
      rankName: string;
      seq: number;
    }

    const demoMembers: DemoMemberDef[] = [
      {
        code: 'VNT1000001',
        legacyCode: null,
        fullName: 'Arthur Pendelton',
        email: 'founder@vantora.local',
        phone: '+15550001001',
        sponsorCode: null,
        placementCode: null,
        leg: 'none',
        topupUsd: '10000.000000',
        fundBalanceUsd: '2500.000000',
        roiUsd: '700.000000',
        rankName: 'Global Director',
        seq: 1,
      },
      {
        code: 'VNT1000002',
        legacyCode: null,
        fullName: 'Nadia Kowalski',
        email: 'nadia@vantora.local',
        phone: '+15550001002',
        sponsorCode: 'VNT1000001',
        placementCode: 'VNT1000001',
        leg: 'left',
        topupUsd: '5000.000000',
        fundBalanceUsd: '1200.000000',
        roiUsd: '350.000000',
        rankName: 'Senior Partner',
        seq: 2,
      },
      {
        code: 'VNT1000003',
        legacyCode: null,
        fullName: 'Devon Takahashi',
        email: 'devon@vantora.local',
        phone: '+15550001003',
        sponsorCode: 'VNT1000001',
        placementCode: 'VNT1000001',
        leg: 'right',
        topupUsd: '3000.000000',
        fundBalanceUsd: '800.000000',
        roiUsd: '210.000000',
        rankName: 'Executive Partner',
        seq: 3,
      },
      {
        code: 'VNT1000004',
        legacyCode: null,
        fullName: 'Claire Beaumont',
        email: 'claire@vantora.local',
        phone: '+15550001004',
        sponsorCode: 'VNT1000002',
        placementCode: 'VNT1000002',
        leg: 'left',
        topupUsd: '2000.000000',
        fundBalanceUsd: '600.000000',
        roiUsd: '140.000000',
        rankName: 'Associate',
        seq: 4,
      },
      {
        code: 'VNT1000005',
        legacyCode: null,
        fullName: 'Rohan Malhotra',
        email: 'rohan@vantora.local',
        phone: '+15550001005',
        sponsorCode: 'VNT1000002',
        placementCode: 'VNT1000002',
        leg: 'right',
        topupUsd: '1500.000000',
        fundBalanceUsd: '400.000000',
        roiUsd: '105.000000',
        rankName: 'Associate',
        seq: 5,
      },
      {
        code: 'VNT1000006',
        legacyCode: null,
        fullName: 'Hannah Lindqvist',
        email: 'hannah@vantora.local',
        phone: '+15550001006',
        sponsorCode: 'VNT1000003',
        placementCode: 'VNT1000003',
        leg: 'left',
        topupUsd: '1000.000000',
        fundBalanceUsd: '300.000000',
        roiUsd: '70.000000',
        rankName: 'New Member',
        seq: 6,
      },
      {
        code: 'VNT1000007',
        legacyCode: null,
        fullName: 'Tariq Al-Mansoor',
        email: 'tariq@vantora.local',
        phone: '+15550001007',
        sponsorCode: 'VNT1000001',
        placementCode: 'VNT1000003',
        leg: 'right',
        topupUsd: '2500.000000',
        fundBalanceUsd: '500.000000',
        roiUsd: '175.000000',
        rankName: 'Associate',
        seq: 7,
      },
      {
        code: 'VNT1000008',
        legacyCode: null,
        fullName: 'Sofia Castellanos',
        email: 'sofia@vantora.local',
        phone: '+15550001008',
        sponsorCode: 'VNT1000004',
        placementCode: 'VNT1000004',
        leg: 'left',
        topupUsd: '500.000000',
        fundBalanceUsd: '150.000000',
        roiUsd: '35.000000',
        rankName: 'New Member',
        seq: 8,
      },
      {
        code: 'VNT1000009',
        legacyCode: null,
        fullName: 'Lucas Meyer',
        email: 'lucas@vantora.local',
        phone: '+15550001009',
        sponsorCode: 'VNT1000004',
        placementCode: 'VNT1000004',
        leg: 'right',
        topupUsd: '600.000000',
        fundBalanceUsd: '200.000000',
        roiUsd: '42.000000',
        rankName: 'New Member',
        seq: 9,
      },
      {
        code: 'VNT1000010',
        legacyCode: null,
        fullName: 'Priya Nair',
        email: 'priya@vantora.local',
        phone: '+15550001010',
        sponsorCode: 'VNT1000005',
        placementCode: 'VNT1000005',
        leg: 'left',
        topupUsd: '1000.000000',
        fundBalanceUsd: '250.000000',
        roiUsd: '70.000000',
        rankName: 'New Member',
        seq: 10,
      },
      // Two migrated legacy MFX accounts forcing /legacy-setup (must_reset_password=true, password_hash=NULL)
      {
        code: 'MFX900101',
        legacyCode: 'MFX900101',
        fullName: 'Legacy Verified Member',
        email: 'legacy.mfx900101@example.invalid',
        phone: '+15559000101',
        sponsorCode: 'VNT1000002',
        placementCode: 'VNT1000005',
        leg: 'right',
        topupUsd: '600.000000',
        fundBalanceUsd: '100.000000',
        roiUsd: '42.000000',
        isLegacyPending: true,
        contactIssue: false,
        rankName: 'New Member',
        seq: 11,
      },
      {
        code: 'MFX900102',
        legacyCode: 'MFX900102',
        fullName: 'Legacy Quarantined Member',
        email: 'duplicate.contact@example.invalid',
        phone: '+15559000102',
        sponsorCode: 'VNT1000003',
        placementCode: 'VNT1000006',
        leg: 'left',
        topupUsd: '1000.000000',
        fundBalanceUsd: '0.000000',
        roiUsd: '70.000000',
        isLegacyPending: true,
        contactIssue: true,
        rankName: 'New Member',
        seq: 12,
      },
    ];

    const idByCode = new Map<string, string>();
    const pathByCode = new Map<string, string>();
    const depthByCode = new Map<string, number>();

    for (const m of demoMembers) {
      idByCode.set(m.code, seedUuid(`user:${m.code}`));
    }

    const activatedAt = new Date('2026-10-01T00:00:00.000Z');
    const periodMonth = '2026-11-01';
    const nextAccrualOn = '2026-12-11';
    const roiCreditedAt = new Date('2026-11-11T00:00:00.000Z');

    // Insert users
    for (const m of demoMembers) {
      const userId = idByCode.get(m.code)!;
      const isPending = Boolean(m.isLegacyPending);
      await db
        .insert(users)
        .values({
          id: userId,
          memberCode: m.code,
          legacyUserCode: m.legacyCode,
          fullName: m.fullName,
          email: m.email,
          isEmailVerified: !isPending,
          contactIssueFlag: Boolean(m.contactIssue),
          phone: m.phone,
          passwordHash: isPending ? null : memberPwdHash,
          mustResetPassword: isPending,
          transactionPasswordHash: isPending ? null : memberTxnHash,
          status: isPending ? 'pending_setup' : 'active',
          rankName: m.rankName,
          kycTier: isPending ? 'legacy_pending' : 'verified',
          activatedAt,
          profileJson: {
            country: 'AE',
            city: 'Dubai',
            source: isPending ? 'legacy_demo' : 'dev_seed',
          },
        })
        .onConflictDoNothing();

      // Static BIP-44 dev deposit address
      const addr = deterministicAddress(m.code);
      await db
        .insert(depositAddresses)
        .values({
          id: seedUuid(`depaddr:${m.code}`),
          userId,
          chainId: BSC_CHAIN_ID,
          derivationIndex: BigInt(m.seq - 1),
          addressLower: addr.lower,
          addressEip55: addr.eip55,
          xpubFingerprint: 'dev0xpub',
        })
        .onConflictDoNothing();
    }

    // Insert network_nodes & sponsor_closure
    const directCountByCode = new Map<string, number>();
    for (const m of demoMembers) {
      if (m.sponsorCode) {
        directCountByCode.set(m.sponsorCode, (directCountByCode.get(m.sponsorCode) ?? 0) + 1);
      }
    }

    for (const m of demoMembers) {
      const userId = idByCode.get(m.code)!;
      const sponsorId = m.sponsorCode ? (idByCode.get(m.sponsorCode) ?? null) : null;
      const placementId = m.placementCode ? (idByCode.get(m.placementCode) ?? null) : null;
      const label = base36PathLabel(m.seq);
      const sponsorPath = m.sponsorCode ? `${pathByCode.get(m.sponsorCode)}.${label}` : label;
      const sponsorDepth = m.sponsorCode ? (depthByCode.get(m.sponsorCode) ?? 0) + 1 : 0;

      pathByCode.set(m.code, sponsorPath);
      depthByCode.set(m.code, sponsorDepth);

      await db
        .insert(networkNodes)
        .values({
          userId,
          pathLabel: label,
          sponsorId,
          placementId,
          positionLeg: m.leg,
          sponsorPath,
          isActive: true,
          activatedAt,
          sponsorDepth,
          directCount: directCountByCode.get(m.code) ?? 0,
        })
        .onConflictDoNothing();

      // Closure self-row
      await db
        .insert(sponsorClosure)
        .values({ ancestorId: userId, descendantId: userId, depth: 0 })
        .onConflictDoNothing();

      // Walk sponsor ancestors up to depth 20
      let currSponsorCode = m.sponsorCode;
      let depth = 1;
      while (currSponsorCode && depth <= 20) {
        const ancestorId = idByCode.get(currSponsorCode);
        if (!ancestorId) break;
        await db
          .insert(sponsorClosure)
          .values({ ancestorId, descendantId: userId, depth })
          .onConflictDoNothing();
        const parent = demoMembers.find((x) => x.code === currSponsorCode);
        currSponsorCode = parent?.sponsorCode ?? null;
        depth += 1;
      }
    }

    // Seed commission run header for November 2026 ROI
    const totalDemoRoi = demoMembers
      .reduce((acc, m) => acc.plus(m.roiUsd), new Decimal(0))
      .toFixed(6);
    const roiRunId = seedUuid('commission_run:roi:2026-11-11');
    await db
      .insert(commissionRuns)
      .values({
        id: roiRunId,
        runKey: 'roi:2026-11-11',
        runType: 'roi_income',
        periodMonth,
        cutoffAt: roiCreditedAt,
        isDryRun: false,
        processedCount: demoMembers.length,
        creditedCount: demoMembers.length,
        lapsedCount: 0,
        totalCreditedAmount: totalDemoRoi,
        status: 'completed',
        triggeredByAdminId: superAdminId,
        startedAt: roiCreditedAt,
        completedAt: roiCreditedAt,
      })
      .onConflictDoNothing();

    // Seed wallets, double-entry postings, topups, subscriptions, leg events & income records
    const leftBizByUser = new Map<string, Decimal>();
    const rightBizByUser = new Map<string, Decimal>();
    const leftActByUser = new Map<string, number>();
    const rightActByUser = new Map<string, number>();
    const byCode = new Map(demoMembers.map((m) => [m.code, m]));

    for (const m of demoMembers) {
      const userId = idByCode.get(m.code)!;

      // Double-entry funding + ROI credits inside a single atomic tx per member
      await db.transaction(async (tx) => {
        await acquireMemberWorkingLocks(tx, [userId]);

        const fundWalletId = await ensureMemberWallet(tx, {
          accountId: seedUuid(`wallet:${m.code}:member_fund`),
          userId,
          accountType: 'member_fund',
          currency: CURRENCY,
        });
        const workingWalletId = await ensureMemberWallet(tx, {
          accountId: seedUuid(`wallet:${m.code}:member_working`),
          userId,
          accountType: 'member_working',
          currency: CURRENCY,
        });
        await ensureMemberWallet(tx, {
          accountId: seedUuid(`wallet:${m.code}:member_locked_escrow`),
          userId,
          accountType: 'member_locked_escrow',
          currency: CURRENCY,
        });

        // 1. Opening Fund Wallet balance (topup amount + remaining fundBalanceUsd)
        const fundDepositAmt = new Decimal(m.fundBalanceUsd).plus(m.topupUsd).toFixed(6);
        const fundIdemKey = `seed:opening_fund:${m.code}`;
        const fundShard = getSystemShardKey(fundIdemKey);
        const fundShardId = seedUuid(`sysacct:sys_migration_opening:${CURRENCY}:${fundShard}`);

        await postLedgerTx(tx, {
          txId: seedUuid(`tx:opening_fund:${m.code}`),
          idempotencyKey: fundIdemKey,
          txType: 'migration_opening_balance',
          currency: CURRENCY,
          referenceType: 'seed_user',
          referenceId: m.code,
          actorType: 'system',
          actorId: superAdminId,
          metadata: { source: 'dev_seed' },
          entries: [
            {
              entryId: seedUuid(`entry:opening_fund:${m.code}:dr`),
              accountId: fundShardId,
              direction: 'debit',
              amount: fundDepositAmt,
            },
            {
              entryId: seedUuid(`entry:opening_fund:${m.code}:cr`),
              accountId: fundWalletId,
              direction: 'credit',
              amount: fundDepositAmt,
            },
          ],
        });

        // 2. Topup debit (DR member_fund -> CR sys_treasury_sweep shard)
        const topupId = seedUuid(`topup:${m.code}:1`);
        const topupIdemKey = `seed:topup:${m.code}:1`;
        const topupShard = getSystemShardKey(topupIdemKey);
        const topupShardId = seedUuid(`sysacct:sys_treasury_sweep:${CURRENCY}:${topupShard}`);

        const topupTx = await postLedgerTx(tx, {
          txId: seedUuid(`tx:topup:${m.code}:1`),
          idempotencyKey: topupIdemKey,
          txType: 'topup_activation',
          currency: CURRENCY,
          referenceType: 'topup',
          referenceId: topupId,
          actorType: 'member',
          actorId: userId,
          metadata: { plan: 'INVESTMENT_STANDARD' },
          entries: [
            {
              entryId: seedUuid(`entry:topup:${m.code}:1:dr`),
              accountId: fundWalletId,
              direction: 'debit',
              amount: m.topupUsd,
            },
            {
              entryId: seedUuid(`entry:topup:${m.code}:1:cr`),
              accountId: topupShardId,
              direction: 'credit',
              amount: m.topupUsd,
            },
          ],
        });

        const subId = seedUuid(`sub:${m.code}:1`);
        await tx
          .insert(topups)
          .values({
            id: topupId,
            idempotencyKey: topupIdemKey,
            fundedByUserId: userId,
            targetUserId: userId,
            planId: investmentPlanId,
            topupType: 'investment',
            amount: m.topupUsd,
            activationFee: '0.000000',
            currency: CURRENCY,
            paymentType: 'fund_wallet',
            status: 'completed',
            remark: 'Seed investment activation',
            fundingTxId: topupTx.txId,
            subscriptionId: subId,
            createdAt: activatedAt,
            updatedAt: activatedAt,
          })
          .onConflictDoNothing();

        const maxCap = new Decimal(m.topupUsd).mul(3).toFixed(6);
        const seedPlanSnapshot = {
          plan_code: 'INVESTMENT_STANDARD',
          plan_type: 'investment',
          version: 1,
          yield_rate_bps: '700.000000',
          closing_day: 11,
          cap_multiplier: '3.0000',
        };
        await tx
          .insert(subscriptions)
          .values({
            id: subId,
            userId,
            topupId,
            planId: investmentPlanId,
            currency: CURRENCY,
            principalAmount: m.topupUsd,
            totalEarned: m.roiUsd,
            maxEarningCap: maxCap,
            accrualRemainder: '0.000000000000000000',
            nextAccrualOn,
            planSnapshot: seedPlanSnapshot,
            fundingTxId: topupTx.txId,
            status: 'active',
            createdAt: activatedAt,
            updatedAt: roiCreditedAt,
          })
          .onConflictDoNothing();

        // Backfill canonical snake_case plan_snapshot on previously seeded dev rows
        await tx.execute(sql`
          UPDATE public.subscriptions
          SET plan_snapshot = ${JSON.stringify(seedPlanSnapshot)}::jsonb
          WHERE id = ${subId}::uuid
            AND NOT (plan_snapshot ? 'yield_rate_bps')
        `);

        await tx
          .insert(legVolumeEvents)
          .values([
            {
              id: seedUuid(`leg_ev:${m.code}:volume`),
              topupId,
              beneficiaryUserId: userId,
              eventType: 'volume',
              periodMonth: '2026-10-01',
              amount: m.topupUsd,
              processedAt: activatedAt,
              createdAt: activatedAt,
            },
            {
              id: seedUuid(`leg_ev:${m.code}:first_activation`),
              topupId,
              beneficiaryUserId: userId,
              eventType: 'first_activation',
              periodMonth: '2026-10-01',
              amount: '0.000000',
              processedAt: activatedAt,
              createdAt: activatedAt,
            },
          ])
          .onConflictDoNothing();

        // 3. ROI income credit (DR sys_yield_reserve -> CR member_working)
        const roiIdemKey = `roi:${subId}:2026-11-11`;
        const roiShard = getSystemShardKey(roiIdemKey);
        const roiShardId = seedUuid(`sysacct:sys_yield_reserve:${CURRENCY}:${roiShard}`);

        const roiTx = await postLedgerTx(tx, {
          txId: seedUuid(`tx:roi:${m.code}:2026-11-11`),
          idempotencyKey: roiIdemKey,
          txType: 'roi_income',
          currency: CURRENCY,
          referenceType: 'subscription',
          referenceId: subId,
          commissionRunId: roiRunId,
          actorType: 'system',
          actorId: superAdminId,
          metadata: { periodMonth, closingDay: 11 },
          entries: [
            {
              entryId: seedUuid(`entry:roi:${m.code}:dr`),
              accountId: roiShardId,
              direction: 'debit',
              amount: m.roiUsd,
            },
            {
              entryId: seedUuid(`entry:roi:${m.code}:cr`),
              accountId: workingWalletId,
              direction: 'credit',
              amount: m.roiUsd,
            },
          ],
        });

        await tx
          .insert(incomeRecords)
          .values({
            id: seedUuid(`income:roi:${m.code}:2026-11-11`),
            idempotencyKey: roiIdemKey,
            incomeType: 'roi_income',
            userId,
            fromUserId: null,
            subscriptionId: subId,
            commissionRunId: roiRunId,
            level: null,
            amount: m.roiUsd,
            status: 'completed',
            periodMonth,
            remark: 'ROI 2026-11-11 CLOSING 11 FIRST ROI 2026-10-01',
            ledgerTxId: roiTx.txId,
            creditedAt: roiCreditedAt,
            createdAt: roiCreditedAt,
          })
          .onConflictDoNothing();
      });

      // Accumulate rolled-up monthly leg business for ancestors
      let curr: DemoMemberDef | undefined = m;
      while (curr?.placementCode) {
        const ancestorId = idByCode.get(curr.placementCode)!;
        if (curr.leg === 'left') {
          leftBizByUser.set(
            ancestorId,
            (leftBizByUser.get(ancestorId) ?? new Decimal(0)).plus(m.topupUsd),
          );
          leftActByUser.set(ancestorId, (leftActByUser.get(ancestorId) ?? 0) + 1);
        } else if (curr.leg === 'right') {
          rightBizByUser.set(
            ancestorId,
            (rightBizByUser.get(ancestorId) ?? new Decimal(0)).plus(m.topupUsd),
          );
          rightActByUser.set(ancestorId, (rightActByUser.get(ancestorId) ?? 0) + 1);
        }
        curr = byCode.get(curr.placementCode);
      }
    }

    // Persist monthly leg volume rollups
    for (const m of demoMembers) {
      const uid = idByCode.get(m.code)!;
      await db
        .insert(memberLegVolumeMonthly)
        .values({
          userId: uid,
          periodMonth: '2026-10-01',
          leftBusiness: (leftBizByUser.get(uid) ?? new Decimal(0)).toFixed(6),
          rightBusiness: (rightBizByUser.get(uid) ?? new Decimal(0)).toFixed(6),
          leftActiveCount: leftActByUser.get(uid) ?? 0,
          rightActiveCount: rightActByUser.get(uid) ?? 0,
        })
        .onConflictDoNothing();
    }

    // Sample Level & Salary income records for founder VNT1000001
    const founderId = idByCode.get('VNT1000001')!;
    const nadiaId = idByCode.get('VNT1000002')!;
    await db.transaction(async (tx) => {
      await acquireMemberWorkingLocks(tx, [founderId]);
      const founderWorkingId = seedUuid('wallet:VNT1000001:member_working');

      const lvlIdem = 'seed:level:VNT1000001:VNT1000002:2026-11';
      const lvlShardId = seedUuid(
        `sysacct:sys_commission_pool:${CURRENCY}:${getSystemShardKey(lvlIdem)}`,
      );
      const lvlTx = await postLedgerTx(tx, {
        txId: seedUuid('tx:level:VNT1000001:1'),
        idempotencyKey: lvlIdem,
        txType: 'level_income',
        currency: CURRENCY,
        referenceType: 'income_seed',
        referenceId: 'VNT1000002',
        actorType: 'system',
        actorId: superAdminId,
        entries: [
          {
            entryId: seedUuid('entry:level:VNT1000001:1:dr'),
            accountId: lvlShardId,
            direction: 'debit',
            amount: '17.500000',
          },
          {
            entryId: seedUuid('entry:level:VNT1000001:1:cr'),
            accountId: founderWorkingId,
            direction: 'credit',
            amount: '17.500000',
          },
        ],
      });

      await tx
        .insert(incomeRecords)
        .values({
          id: seedUuid('income:level:VNT1000001:1'),
          idempotencyKey: lvlIdem,
          incomeType: 'level_income',
          userId: founderId,
          fromUserId: nadiaId,
          level: 1,
          amount: '17.500000',
          status: 'completed',
          periodMonth,
          remark: 'LEVEL 1 INCOME FROM VNT1000002',
          ledgerTxId: lvlTx.txId,
          creditedAt: roiCreditedAt,
          createdAt: roiCreditedAt,
        })
        .onConflictDoNothing();

      const salIdem = 'seed:salary:VNT1000001:2026-11-07';
      const salShardId = seedUuid(
        `sysacct:sys_commission_pool:${CURRENCY}:${getSystemShardKey(salIdem)}`,
      );
      const salTx = await postLedgerTx(tx, {
        txId: seedUuid('tx:salary:VNT1000001:2026-11-07'),
        idempotencyKey: salIdem,
        txType: 'salary_income',
        currency: CURRENCY,
        referenceType: 'salary_slab',
        referenceId: 'SLAB_5000',
        actorType: 'system',
        actorId: superAdminId,
        entries: [
          {
            entryId: seedUuid('entry:salary:VNT1000001:dr'),
            accountId: salShardId,
            direction: 'debit',
            amount: '100.000000',
          },
          {
            entryId: seedUuid('entry:salary:VNT1000001:cr'),
            accountId: founderWorkingId,
            direction: 'credit',
            amount: '100.000000',
          },
        ],
      });

      await tx
        .insert(incomeRecords)
        .values({
          id: seedUuid('income:salary:VNT1000001:2026-11-07'),
          idempotencyKey: salIdem,
          incomeType: 'salary_income',
          userId: founderId,
          amount: '100.000000',
          status: 'completed',
          periodMonth,
          remark: 'SALARY INCOME 5000 USDT 30:70 AS OF 2026-11-07',
          ledgerTxId: salTx.txId,
          creditedAt: new Date('2026-11-07T00:00:00.000Z'),
          createdAt: new Date('2026-11-07T00:00:00.000Z'),
        })
        .onConflictDoNothing();
    });

    // 1 pending manual fund request ($250)
    await db
      .insert(manualFundRequests)
      .values({
        id: seedUuid('manual_fund:pending:1'),
        userId: nadiaId,
        idempotencyKey: 'seed:manual_fund:pending:1',
        rail: 'manual_bep20',
        amount: '250.000000',
        referenceTxHash: `0x${'a'.repeat(64)}`,
        slipObjectKey: null,
        slipKeyVersion: null,
        status: 'pending',
        remark: 'Dev demo pending manual deposit slip',
      })
      .onConflictDoNothing();

    // 1 pending withdrawal ($100) with REAL escrow hold (DR member_working -> CR member_locked_escrow)
    const wdrId = seedUuid('withdrawal:pending:1');
    const wdrDest = deterministicAddress('payout:VNT1000001').lower;
    const wdrDestHash = createHash('sha256').update(wdrDest, 'utf8').digest('hex');

    await db.transaction(async (tx) => {
      await acquireMemberWorkingLocks(tx, [founderId]);
      const holdTx = await postLedgerTx(tx, {
        txId: seedUuid('tx:wdr_hold:pending:1'),
        idempotencyKey: `wdr_hold:${wdrId}`,
        txType: 'withdrawal_hold',
        currency: CURRENCY,
        referenceType: 'withdrawal_request',
        referenceId: wdrId,
        actorType: 'member',
        actorId: founderId,
        entries: [
          {
            entryId: seedUuid('entry:wdr_hold:pending:1:dr'),
            accountId: seedUuid('wallet:VNT1000001:member_working'),
            direction: 'debit',
            amount: '100.000000',
          },
          {
            entryId: seedUuid('entry:wdr_hold:pending:1:cr'),
            accountId: seedUuid('wallet:VNT1000001:member_locked_escrow'),
            direction: 'credit',
            amount: '100.000000',
          },
        ],
      });

      await tx
        .insert(withdrawalRequests)
        .values({
          id: wdrId,
          userId: founderId,
          idempotencyKey: 'seed:withdrawal:pending:1',
          chainId: BSC_CHAIN_ID,
          currency: CURRENCY,
          grossAmount: '100.000000',
          feeAmount: '0.000000',
          netAmount: '100.000000',
          netAmountRaw: toWei18('100.000000'),
          destinationMasked: `${wdrDest.slice(0, 6)}...${wdrDest.slice(-4)}`,
          destinationEnc: `dev-enc:${wdrDest}`,
          destinationHash: wdrDestHash,
          keyVersion: 1,
          status: 'requested',
          holdLedgerTxId: holdTx.txId,
          remark: 'Income withdrawal (dev seed)',
          periodMonth: '2026-12-01',
        })
        .onConflictDoNothing();
    });

    // Advance member sequence past seeded VNT1000010
    await db.execute(
      sql`SELECT setval('public.vnt_member_seq', GREATEST(1000010, (SELECT CASE WHEN is_called THEN last_value ELSE 1000000 END FROM public.vnt_member_seq)), true)`,
    );

    // Seed baseline audit entry (idempotent by PK)
    await db
      .insert(auditLogs)
      .values({
        id: seedUuid('audit:seed:complete'),
        actorType: 'system',
        actorId: superAdminId,
        action: 'db.seed.completed',
        targetType: 'database',
        targetId: 'vantora_dev',
        reason: 'Idempotent local development seed',
        metadata: {
          systemAccountTypes: SYSTEM_ACCOUNT_TYPES.length,
          shardsPerType: SHARD_COUNT,
          demoMembers: demoMembers.length,
        },
      })
      .onConflictDoNothing();

    console.log(
      `[seed] Complete: ${sysAccountRows.length} system shards, 2 plans, ${defaultLevels.length} level rules, 4 salary slabs, ${demoMembers.length} demo members (incl. 2 legacy MFX pending setup), 1 pending manual deposit, 1 escrowed pending withdrawal.`,
    );
  } finally {
    await pool.end();
  }
}

runSeed().catch((err: unknown) => {
  console.error('[seed] FAILED:', err);
  process.exitCode = 1;
});
