import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Decimal } from 'decimal.js';
import { sql } from 'drizzle-orm';
import {
  acquireMemberWorkingLocks,
  createDbPool,
  ensureMemberWallet,
  getSystemShardKey,
  postLedgerTx,
} from '../client.js';
import { loadDotEnv, resolveMigratorDatabaseUrl } from '../load-env.js';
import {
  incomeRecords,
  ledgerAccounts,
  manualFundRequests,
  networkNodes,
  plans,
  roiCompoundingRequests,
  sponsorClosure,
  subscriptions,
  topups,
  users,
  withdrawalRequests,
  type IncomeStatus,
  type IncomeType,
  type PositionLeg,
  type TopupType,
  type WithdrawalStatus,
} from '../schema/index.js';
import { readExportFile, type ParsedRow } from './parsers.js';

const CURRENCY = 'USDT';
const BSC_CHAIN_ID = 56;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const EXPECTED_EXPORTS = [
  'registration_report',
  'topups',
  'fund_request_history',
  'usdt_fund_request_report',
  'direct_fund_credit',
  'withdrawal_history',
  'roi_income',
  'level_income',
  'salary_income',
  'roi_compounding_report',
] as const;

type ExportKey = (typeof EXPECTED_EXPORTS)[number];

interface DiscrepancyReport {
  generatedAt: string;
  sourceDir: string;
  filesFound: Record<string, string | null>;
  counts: {
    importedUsers: number;
    quarantinedDuplicateOrMalformedContact: number;
    missingBinaryPlacement: number;
    missingPayoutAddressBinding: number;
    importedTopups: number;
    importedManualDeposits: number;
    importedUsdtIntents: number;
    importedDirectCredits: number;
    importedWithdrawals: number;
    importedRoiRecords: number;
    importedLevelRecords: number;
    importedSalaryRecords: number;
    importedCompoundingRecords: number;
    openingBalancePostings: number;
    negativeBalanceP2pDeltaAccounts: number;
  };
  flags: {
    missingPlacementMemberCodes: string[];
    quarantinedMemberCodes: string[];
    negativeReconstructedBalances: Array<{
      memberCode: string;
      walletType: 'member_fund' | 'member_working';
      reconstructedDelta: string;
      reason: string;
    }>;
  };
  reconciliation: {
    unbalancedTransactions: number;
    cachedBalanceDriftAccounts: number;
    duplicatePlacementSlots: number;
    orphanSponsors: number;
    sponsorCyclesDetected: number;
  };
  recommendation: string;
}

function detUuid(key: string): string {
  const b = Buffer.from(
    createHash('sha256').update(`vantora:legacy:${key}`, 'utf8').digest().subarray(0, 16),
  );
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x70;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

function pick(row: ParsedRow, candidates: readonly string[]): string {
  for (const key of candidates) {
    const val = row[key];
    if (val !== undefined && val !== '') {
      return val.trim();
    }
  }
  return '';
}

function parseAmount(raw: string): Decimal {
  const cleaned = raw.replace(/[$,\s]/g, '');
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return new Decimal(0);
  }
  return new Decimal(cleaned).toDecimalPlaces(6, Decimal.ROUND_DOWN);
}

function parseUtcDate(raw: string): Date {
  if (!raw) return new Date('2026-01-01T00:00:00.000Z');
  const parsed = new Date(raw.includes('T') || raw.endsWith('Z') ? raw : `${raw.replace(' ', 'T')}Z`);
  return Number.isNaN(parsed.getTime()) ? new Date('2026-01-01T00:00:00.000Z') : parsed;
}

function toPeriodMonth(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}-01`;
}

function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[^\d+]/g, '');
  return digits.length >= 6 ? digits : null;
}

function normalizeLeg(raw: string): PositionLeg {
  const v = raw.trim().toLowerCase();
  if (v === 'left' || v === 'l') return 'left';
  if (v === 'right' || v === 'r') return 'right';
  return 'none';
}

function mapWithdrawalStatus(raw: string): WithdrawalStatus {
  const v = raw.trim().toLowerCase();
  if (v.includes('complet') || v.includes('approv') || v.includes('paid') || v.includes('settl')) {
    return 'settled';
  }
  if (v.includes('reject')) return 'rejected';
  if (v.includes('cancel')) return 'cancelled';
  return 'requested';
}

function mapIncomeStatus(raw: string): IncomeStatus {
  return raw.trim().toLowerCase().includes('lap') ? 'laps' : 'completed';
}

async function discoverExportFiles(dir: string): Promise<Record<ExportKey, string | null>> {
  const result = {} as Record<ExportKey, string | null>;
  for (const k of EXPECTED_EXPORTS) result[k] = null;
  if (!existsSync(dir)) return result;

  const files = await readdir(dir);
  for (const key of EXPECTED_EXPORTS) {
    const match = files.find((f) => {
      const lower = f.toLowerCase();
      return (
        (lower.endsWith('.csv') || lower.endsWith('.xlsx') || lower.endsWith('.xls')) &&
        lower.startsWith(key)
      );
    });
    result[key] = match ? join(dir, match) : null;
  }
  return result;
}

async function runLegacyMigration(): Promise<void> {
  loadDotEnv();
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const defaultDir = resolve(currentDir, '../../../../.local-migration');
  const migrationDir = process.env.LEGACY_MIGRATION_DIR ?? defaultDir;

  const connectionString = resolveMigratorDatabaseUrl();
  if (!connectionString) {
    throw new Error(
      'DATABASE_MIGRATOR_URL (or MIGRATION_DATABASE_URL / DATABASE_URL in dev) is required.',
    );
  }

  const filesFound = await discoverExportFiles(migrationDir);
  if (!filesFound.registration_report) {
    throw new Error(
      `Missing registration_report.{csv,xlsx,xls} in ${migrationDir}. Place official Ajaraa Admin exports in .local-migration/ (gitignored).`,
    );
  }

  console.log(`[migrate-legacy] Reading exports from ${migrationDir}...`);
  const datasets = new Map<ExportKey, ParsedRow[]>();
  for (const key of EXPECTED_EXPORTS) {
    const filePath = filesFound[key];
    if (!filePath) {
      datasets.set(key, []);
      continue;
    }
    const rows = await readExportFile(filePath);
    datasets.set(key, rows);
    console.log(`[migrate-legacy] Loaded ${rows.length} rows from ${key}`);
  }

  const report: DiscrepancyReport = {
    generatedAt: new Date().toISOString(),
    sourceDir: migrationDir,
    filesFound,
    counts: {
      importedUsers: 0,
      quarantinedDuplicateOrMalformedContact: 0,
      missingBinaryPlacement: 0,
      missingPayoutAddressBinding: 0,
      importedTopups: 0,
      importedManualDeposits: 0,
      importedUsdtIntents: 0,
      importedDirectCredits: 0,
      importedWithdrawals: 0,
      importedRoiRecords: 0,
      importedLevelRecords: 0,
      importedSalaryRecords: 0,
      importedCompoundingRecords: 0,
      openingBalancePostings: 0,
      negativeBalanceP2pDeltaAccounts: 0,
    },
    flags: {
      missingPlacementMemberCodes: [],
      quarantinedMemberCodes: [],
      negativeReconstructedBalances: [],
    },
    reconciliation: {
      unbalancedTransactions: 0,
      cachedBalanceDriftAccounts: 0,
      duplicatePlacementSlots: 0,
      orphanSponsors: 0,
      sponsorCyclesDetected: 0,
    },
    recommendation:
      'Excel exports omit binary placement_id/LEFT/RIGHT links, exact P2P-adjusted wallet balances, and per-user btc_add bindings. Obtain a one-time read-only legacy MySQL DB dump before live financial cutover.',
  };

  const { pool, db } = createDbPool(connectionString, {
    max: 5,
    statementTimeoutMs: 120_000,
    applicationName: 'vantora-legacy-etl',
  });

  try {
    // Resolve active plans
    const planRows = await db.select().from(plans);
    const invPlan = planRows.find((p) => p.planType === 'investment');
    const zeroPlan = planRows.find((p) => p.planType === 'zero') ?? invPlan;
    if (!invPlan || !zeroPlan) {
      throw new Error('Default plans not found. Run `pnpm --filter @vantora/db seed` first.');
    }

    // Verify system migration opening shards exist
    const openingShards = await db
      .select({ id: ledgerAccounts.id, shardKey: ledgerAccounts.shardKey })
      .from(ledgerAccounts)
      .where(
        sql`${ledgerAccounts.ownerType} = 'system' AND ${ledgerAccounts.accountType} = 'sys_migration_opening' AND ${ledgerAccounts.currency} = ${CURRENCY}`,
      );
    const openingShardMap = new Map<number, string>(openingShards.map((s) => [s.shardKey, s.id]));
    if (openingShardMap.size < 32) {
      throw new Error(`Expected 32 sys_migration_opening shards, found ${openingShardMap.size}. Run seed first.`);
    }

    // 1. Pre-scan users for duplicate emails & phones (MLM upline takeover quarantine!)
    const regRows = datasets.get('registration_report') ?? [];
    const emailCounts = new Map<string, number>();
    const phoneCounts = new Map<string, number>();

    interface NormalizedUser {
      code: string;
      id: string;
      fullName: string;
      email: string | null;
      emailMalformed: boolean;
      phone: string | null;
      sponsorCode: string | null;
      placementCode: string | null;
      leg: PositionLeg;
      joinedAt: Date;
      legacyStatus: string;
      contactIssue: boolean;
    }

    const parsedUsers: NormalizedUser[] = [];
    const seenCodes = new Set<string>();

    for (const row of regRows) {
      const code = pick(row, ['user_id', 'userid', 'username', 'member_code', 'code']).toUpperCase();
      if (!code || seenCodes.has(code)) continue;
      seenCodes.add(code);

      const rawEmail = pick(row, ['email', 'email_id', 'e_mail']).replace(/\s+/g, '').toLowerCase();
      const email = rawEmail.length > 0 ? rawEmail : null;
      const emailMalformed = email !== null && !EMAIL_REGEX.test(email);
      const phone = normalizePhone(pick(row, ['mobile', 'mobile_no', 'phone', 'contact']));

      if (email && !emailMalformed) {
        emailCounts.set(email, (emailCounts.get(email) ?? 0) + 1);
      }
      if (phone) {
        phoneCounts.set(phone, (phoneCounts.get(phone) ?? 0) + 1);
      }

      const sponsorCode =
        pick(row, ['sponsor', 'sponsor_id', 'sponsor_username', 'ref_id']).toUpperCase() || null;
      const placementCode =
        pick(row, ['placement_id', 'placement', 'upline_id', 'parent_id']).toUpperCase() || null;
      const leg = normalizeLeg(pick(row, ['position_leg', 'position', 'place', 'leg', 'side']));

      parsedUsers.push({
        code,
        id: detUuid(`user:${code}`),
        fullName: pick(row, ['name', 'full_name', 'member_name']) || code,
        email,
        emailMalformed,
        phone,
        sponsorCode: sponsorCode === code ? null : sponsorCode,
        placementCode: placementCode === code ? null : placementCode,
        leg: placementCode ? leg : 'none',
        joinedAt: parseUtcDate(pick(row, ['joining', 'joining_date', 'reg_date', 'created_at'])),
        legacyStatus: pick(row, ['status']).toLowerCase(),
        contactIssue: false,
      });
    }

    const userIdByCode = new Map<string, string>();
    const fundBalance = new Map<string, Decimal>();
    const workingBalance = new Map<string, Decimal>();

    for (const u of parsedUsers) {
      const dupEmail = u.email !== null && (emailCounts.get(u.email) ?? 0) > 1;
      const dupPhone = u.phone !== null && (phoneCounts.get(u.phone) ?? 0) > 1;
      u.contactIssue = u.email === null || u.emailMalformed || dupEmail || dupPhone;
      userIdByCode.set(u.code, u.id);
      fundBalance.set(u.code, new Decimal(0));
      workingBalance.set(u.code, new Decimal(0));

      if (u.contactIssue) {
        report.counts.quarantinedDuplicateOrMalformedContact += 1;
        report.flags.quarantinedMemberCodes.push(u.code);
      }
      if (!u.placementCode || u.leg === 'none') {
        report.counts.missingBinaryPlacement += 1;
        report.flags.missingPlacementMemberCodes.push(u.code);
      }
      // Bulk Admin exports omit btc_add per-user payout bindings
      report.counts.missingPayoutAddressBinding += 1;

      await db
        .insert(users)
        .values({
          id: u.id,
          memberCode: u.code,
          legacyUserCode: u.code,
          fullName: u.fullName,
          email: u.emailMalformed ? null : u.email,
          isEmailVerified: false,
          contactIssueFlag: u.contactIssue,
          phone: u.phone,
          passwordHash: null, // Hard-reset required via /legacy-setup
          mustResetPassword: true,
          transactionPasswordHash: null,
          status: u.legacyStatus === 'blocked' ? 'suspended' : 'pending_setup',
          kycTier: 'legacy_pending',
          profileJson: {
            source: 'legacy_excel_etl',
            legacyStatus: u.legacyStatus || 'unknown',
            quarantinedEmailMalformed: u.emailMalformed,
          },
          createdAt: u.joinedAt,
          updatedAt: u.joinedAt,
        })
        .onConflictDoNothing();

      report.counts.importedUsers += 1;
    }

    // 2. Build network_nodes (pure binary adjacency — only verified placements!) & bounded sponsor_closure
    const sponsorByCode = new Map<string, string | null>(parsedUsers.map((u) => [u.code, u.sponsorCode]));
    const claimedSlots = new Set<string>();

    for (const u of parsedUsers) {
      const sponsorId = u.sponsorCode ? (userIdByCode.get(u.sponsorCode) ?? null) : null;
      let placementId: string | null = null;
      let leg: PositionLeg = 'none';

      if (u.placementCode && (u.leg === 'left' || u.leg === 'right')) {
        const slotKey = `${u.placementCode}:${u.leg}`;
        const candidateId = userIdByCode.get(u.placementCode) ?? null;
        if (candidateId && !claimedSlots.has(slotKey)) {
          claimedSlots.add(slotKey);
          placementId = candidateId;
          leg = u.leg;
        } else if (claimedSlots.has(slotKey)) {
          report.reconciliation.duplicatePlacementSlots += 1;
        }
      }

      if (u.sponsorCode && !sponsorId) {
        report.reconciliation.orphanSponsors += 1;
      }

      await db
        .insert(networkNodes)
        .values({
          userId: u.id,
          sponsorId,
          placementId,
          positionLeg: leg,
          sponsorPath: null, // Populated during full DB dump cutover when nlevel <= 400 verified
          isActive: u.legacyStatus === 'active',
          activatedAt: u.legacyStatus === 'active' ? u.joinedAt : null,
        })
        .onConflictDoNothing();

      await db
        .insert(sponsorClosure)
        .values({ ancestorId: u.id, descendantId: u.id, depth: 0 })
        .onConflictDoNothing();

      const visited = new Set<string>([u.code]);
      let curr = u.sponsorCode;
      let depth = 1;
      while (curr && depth <= 20) {
        if (visited.has(curr)) {
          report.reconciliation.sponsorCyclesDetected += 1;
          break;
        }
        visited.add(curr);
        const ancId = userIdByCode.get(curr);
        if (!ancId) break;
        await db
          .insert(sponsorClosure)
          .values({ ancestorId: ancId, descendantId: u.id, depth })
          .onConflictDoNothing();
        curr = sponsorByCode.get(curr) ?? null;
        depth += 1;
      }
    }

    // 3. Topups & subscriptions
    const topupRows = datasets.get('topups') ?? [];
    for (let i = 0; i < topupRows.length; i += 1) {
      const row = topupRows[i]!;
      const code = pick(row, ['user_id', 'userid', 'username', 'target_user_id']).toUpperCase();
      const userId = userIdByCode.get(code);
      if (!userId) continue;

      const amt = parseAmount(pick(row, ['amount', 'topup_amount', 'package']));
      const rawType = pick(row, ['plan_type', 'topup_type', 'type']).toLowerCase();
      const isZero = rawType.includes('zero') || amt.eq(0) || amt.lt(100) || !amt.mod(100).eq(0);
      const topupType: TopupType = isZero ? 'zero' : 'investment';
      const createdAt = parseUtcDate(pick(row, ['date', 'created_at', 'topup_date']));
      const legacyRef = pick(row, ['sr_no', 'id', 'txn_id']) || String(i + 1);
      const topupId = detUuid(`topup:${legacyRef}:${code}`);
      const subId = detUuid(`sub:${legacyRef}:${code}`);
      const plan = topupType === 'zero' ? zeroPlan : invPlan;

      await db
        .insert(topups)
        .values({
          id: topupId,
          idempotencyKey: `legacy:topups:${legacyRef}:${code}`,
          fundedByUserId: userId,
          targetUserId: userId,
          planId: plan.id,
          topupType,
          amount: amt.toFixed(6),
          activationFee: '0.000000',
          currency: CURRENCY,
          paymentType: pick(row, ['payment_type', 'donate_through']) || 'legacy_import',
          status: 'completed',
          remark: pick(row, ['remark', 'address_remark']) || 'Legacy Excel import',
          subscriptionId: subId,
          createdAt,
          updatedAt: createdAt,
        })
        .onConflictDoNothing();

      const isZeroTopup = topupType === 'zero';
      const yieldRateBps = isZeroTopup ? '0' : new Decimal(plan.yieldRateBps).toString();
      const capMultiplier = isZeroTopup
        ? null
        : plan.cappingMultiplier
          ? new Decimal(plan.cappingMultiplier).toFixed(4)
          : null;

      await db
        .insert(subscriptions)
        .values({
          id: subId,
          userId,
          topupId,
          planId: plan.id,
          currency: CURRENCY,
          principalAmount: amt.toFixed(6),
          totalEarned: '0.000000',
          maxEarningCap: !isZeroTopup && amt.gt(0) ? amt.mul(3).toFixed(6) : null,
          accrualRemainder: '0.000000000000000000',
          nextAccrualOn: '2026-12-11',
          planSnapshot: {
            plan_code: plan.code,
            plan_type: topupType,
            yield_rate_bps: yieldRateBps,
            closing_day: plan.closingDay,
            cap_multiplier: capMultiplier,
            source: 'legacy_excel_etl',
            topupType,
            legacyRef,
          },
          status: 'active',
          createdAt,
          updatedAt: createdAt,
        })
        .onConflictDoNothing();

      fundBalance.set(code, (fundBalance.get(code) ?? new Decimal(0)).minus(amt));
      report.counts.importedTopups += 1;
    }

    // 4. Manual fund requests
    const manualRows = datasets.get('fund_request_history') ?? [];
    for (let i = 0; i < manualRows.length; i += 1) {
      const row = manualRows[i]!;
      const code = pick(row, ['user_id', 'userid', 'username']).toUpperCase();
      const userId = userIdByCode.get(code);
      if (!userId) continue;

      const amt = parseAmount(pick(row, ['amount']));
      if (amt.lt(100) || !amt.mod(10).eq(0)) continue;
      const statusRaw = pick(row, ['status']).toLowerCase();
      const status = statusRaw.includes('approv')
        ? 'approved'
        : statusRaw.includes('reject')
          ? 'rejected'
          : 'pending';
      const legacyRef = pick(row, ['sr_no', 'id', 'transaction_id']) || String(i + 1);
      const createdAt = parseUtcDate(pick(row, ['request_date', 'date', 'created_at']));

      await db
        .insert(manualFundRequests)
        .values({
          id: detUuid(`manual:${legacyRef}:${code}`),
          userId,
          idempotencyKey: `legacy:manual_fund:${legacyRef}:${code}`,
          rail: 'manual_bep20',
          amount: amt.toFixed(6),
          referenceTxHash: null,
          status,
          remark: pick(row, ['remark']) || 'Legacy manual fund request',
          createdAt,
          updatedAt: createdAt,
        })
        .onConflictDoNothing();

      if (status === 'approved') {
        fundBalance.set(code, (fundBalance.get(code) ?? new Decimal(0)).plus(amt));
      }
      report.counts.importedManualDeposits += 1;
    }

    // 5. USDT automated deposit report (accumulate credited balances; intents require deposit_address_id from offline xpub)
    const usdtRows = datasets.get('usdt_fund_request_report') ?? [];
    for (const row of usdtRows) {
      const code = pick(row, ['user_id', 'userid', 'username']).toUpperCase();
      if (!userIdByCode.has(code)) continue;
      const statusRaw = pick(row, ['status']).toLowerCase();
      const amt = parseAmount(pick(row, ['amount_usd', 'amount']));
      if (statusRaw.includes('credit')) {
        fundBalance.set(code, (fundBalance.get(code) ?? new Decimal(0)).plus(amt));
      }
      report.counts.importedUsdtIntents += 1;
    }

    // 6. Direct fund credits
    const directRows = datasets.get('direct_fund_credit') ?? [];
    for (const row of directRows) {
      const code = pick(row, ['user_id', 'userid', 'username']).toUpperCase();
      if (!userIdByCode.has(code)) continue;
      const amt = parseAmount(pick(row, ['amount']));
      fundBalance.set(code, (fundBalance.get(code) ?? new Decimal(0)).plus(amt));
      report.counts.importedDirectCredits += 1;
    }

    // 7. Withdrawals
    const wdrRows = datasets.get('withdrawal_history') ?? [];
    for (let i = 0; i < wdrRows.length; i += 1) {
      const row = wdrRows[i]!;
      const code = pick(row, ['user_id', 'userid', 'username']).toUpperCase();
      const userId = userIdByCode.get(code);
      if (!userId) continue;

      const gross = parseAmount(pick(row, ['amount', 'gross_amount', 'payout_amount']));
      const fee = parseAmount(pick(row, ['charges', 'fee', 'fee_amount']));
      const net = gross.minus(fee);
      if (gross.lte(0) || fee.lt(0) || net.lte(0)) continue;

      const status = mapWithdrawalStatus(pick(row, ['status']));
      const createdAt = parseUtcDate(pick(row, ['requested', 'date', 'created_at']));
      const legacyRef = pick(row, ['sr_no', 'request_no', 'id']) || String(i + 1);
      const placeholderDest = 'legacy_pending_rebind';

      await db
        .insert(withdrawalRequests)
        .values({
          id: detUuid(`wdr:${legacyRef}:${code}`),
          userId,
          idempotencyKey: `legacy:withdrawal:${legacyRef}:${code}`,
          chainId: BSC_CHAIN_ID,
          currency: CURRENCY,
          grossAmount: gross.toFixed(6),
          feeAmount: fee.toFixed(6),
          netAmount: net.toFixed(6),
          netAmountRaw: net.mul(new Decimal('1000000000000000000')).toFixed(0),
          destinationMasked: 'REBIND_OTP',
          destinationEnc: `legacy:${placeholderDest}`,
          destinationHash: createHash('sha256').update(`${code}:${legacyRef}`).digest('hex'),
          keyVersion: 1,
          status,
          remark: pick(row, ['remark']) || 'Legacy withdrawal import',
          periodMonth: toPeriodMonth(createdAt),
          createdAt,
          updatedAt: createdAt,
        })
        .onConflictDoNothing();

      if (status !== 'rejected' && status !== 'cancelled') {
        workingBalance.set(code, (workingBalance.get(code) ?? new Decimal(0)).minus(gross));
      }
      report.counts.importedWithdrawals += 1;
    }

    // 8. Income ledgers (ROI, Level, Salary)
    const incomeSpecs: Array<{ key: ExportKey; type: IncomeType; counter: keyof DiscrepancyReport['counts'] }> = [
      { key: 'roi_income', type: 'roi_income', counter: 'importedRoiRecords' },
      { key: 'level_income', type: 'level_income', counter: 'importedLevelRecords' },
      { key: 'salary_income', type: 'salary_income', counter: 'importedSalaryRecords' },
    ];

    for (const spec of incomeSpecs) {
      const rows = datasets.get(spec.key) ?? [];
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i]!;
        const code = pick(row, ['to_user_id', 'user_id', 'userid', 'username']).toUpperCase();
        const userId = userIdByCode.get(code);
        if (!userId) continue;

        const fromCode = pick(row, ['from_user_id', 'from_username']).toUpperCase();
        const fromUserId = fromCode ? (userIdByCode.get(fromCode) ?? null) : null;
        const amt = parseAmount(pick(row, ['amount']));
        if (amt.lt(0)) continue;
        const status = mapIncomeStatus(pick(row, ['status']));
        const creditedAt = parseUtcDate(pick(row, ['date', 'created_at']));
        const rawLevel = Number.parseInt(pick(row, ['level']), 10);
        const level = Number.isInteger(rawLevel) && rawLevel >= 1 && rawLevel <= 20 ? rawLevel : null;
        const legacyRef = pick(row, ['sr_no', 'id']) || String(i + 1);

        await db
          .insert(incomeRecords)
          .values({
            id: detUuid(`income:${spec.type}:${legacyRef}:${code}`),
            idempotencyKey: `legacy:${spec.type}:${legacyRef}:${code}`,
            incomeType: spec.type,
            userId,
            fromUserId,
            level,
            amount: amt.toFixed(6),
            status,
            periodMonth: toPeriodMonth(creditedAt),
            remark: pick(row, ['remark']) || null,
            creditedAt,
            createdAt: creditedAt,
          })
          .onConflictDoNothing();

        if (status === 'completed') {
          workingBalance.set(code, (workingBalance.get(code) ?? new Decimal(0)).plus(amt));
        }
        report.counts[spec.counter] += 1;
      }
    }

    // 9. ROI Compounding report
    const compRows = datasets.get('roi_compounding_report') ?? [];
    for (let i = 0; i < compRows.length; i += 1) {
      const row = compRows[i]!;
      const code = pick(row, ['user_id', 'userid', 'username']).toUpperCase();
      const userId = userIdByCode.get(code);
      if (!userId) continue;
      const compAmt = parseAmount(pick(row, ['compounded_amount', 'amount']));
      if (compAmt.lte(0)) continue;
      const periodStr = pick(row, ['period_month']);
      const transferDate = parseUtcDate(pick(row, ['transfer_date', 'date']));
      const periodMonth = /^\d{4}-\d{2}/.test(periodStr)
        ? `${periodStr.slice(0, 7)}-01`
        : toPeriodMonth(transferDate);
      const legacyRef = pick(row, ['sr_no', 'id']) || String(i + 1);
      const fakeIncomeId = detUuid(`income:roi_comp_ref:${legacyRef}:${code}`);

      await db
        .insert(incomeRecords)
        .values({
          id: fakeIncomeId,
          idempotencyKey: `legacy:roi_comp_ref:${legacyRef}:${code}`,
          incomeType: 'roi_income',
          userId,
          amount: parseAmount(pick(row, ['roi_available', 'compounded_amount'])).toFixed(6),
          status: 'completed',
          periodMonth,
          remark: 'Legacy compounding source ROI reference',
          creditedAt: transferDate,
          createdAt: transferDate,
        })
        .onConflictDoNothing();

      await db
        .insert(roiCompoundingRequests)
        .values({
          id: detUuid(`compounding:${legacyRef}:${code}`),
          idempotencyKey: `legacy:compounding:${legacyRef}:${code}`,
          userId,
          incomeRecordId: fakeIncomeId,
          periodMonth,
          periodEnd: periodMonth,
          originalTopupAmount: parseAmount(pick(row, ['original_topup'])).toFixed(6),
          roiAvailableAmount: parseAmount(pick(row, ['roi_available', 'compounded_amount'])).toFixed(6),
          compoundedAmount: compAmt.toFixed(6),
          status: 'completed',
          remark: pick(row, ['remark']) || `ROI transferred to compounding for period ${periodMonth.slice(0, 7)}`,
          createdAt: transferDate,
        })
        .onConflictDoNothing();

      workingBalance.set(code, (workingBalance.get(code) ?? new Decimal(0)).minus(compAmt));
      report.counts.importedCompoundingRecords += 1;
    }

    // 10. Post positive reconstructed opening balances via sys_migration_opening shards
    for (const u of parsedUsers) {
      const wallets: Array<{ type: 'member_fund' | 'member_working'; bal: Decimal }> = [
        { type: 'member_fund', bal: fundBalance.get(u.code) ?? new Decimal(0) },
        { type: 'member_working', bal: workingBalance.get(u.code) ?? new Decimal(0) },
      ];

      for (const w of wallets) {
        if (w.bal.lt(0)) {
          report.counts.negativeBalanceP2pDeltaAccounts += 1;
          report.flags.negativeReconstructedBalances.push({
            memberCode: u.code,
            walletType: w.type,
            reconstructedDelta: w.bal.toFixed(6),
            reason: 'Negative delta likely caused by omitted historical P2P transfer exports',
          });
          continue;
        }
        if (w.bal.eq(0)) continue;

        const idemKey = `mig:opening:${u.code}:${w.type}`;
        const shardKey = getSystemShardKey(idemKey);
        const shardId = openingShardMap.get(shardKey);
        if (!shardId) throw new Error(`Missing sys_migration_opening shard ${shardKey}`);

        await db.transaction(async (tx) => {
          await acquireMemberWorkingLocks(tx, [u.id]);
          const walletId = await ensureMemberWallet(tx, {
            accountId: detUuid(`wallet:${u.code}:${w.type}`),
            userId: u.id,
            accountType: w.type,
            currency: CURRENCY,
          });
          const res = await postLedgerTx(tx, {
            txId: detUuid(`tx:opening:${u.code}:${w.type}`),
            idempotencyKey: idemKey,
            txType: 'migration_opening_balance',
            currency: CURRENCY,
            referenceType: 'legacy_migration',
            referenceId: u.code,
            actorType: 'system',
            metadata: { source: 'excel_reconstructed' },
            entries: [
              {
                entryId: detUuid(`entry:opening:${u.code}:${w.type}:dr`),
                accountId: shardId,
                direction: 'debit',
                amount: w.bal.toFixed(6),
              },
              {
                entryId: detUuid(`entry:opening:${u.code}:${w.type}:cr`),
                accountId: walletId,
                direction: 'credit',
                amount: w.bal.toFixed(6),
              },
            ],
          });
          if (res.applied) {
            report.counts.openingBalancePostings += 1;
          }
        });
      }
    }

    // 11. Post-ETL reconciliation assertions
    const unbalRes = await db.execute<{ cnt: string }>(sql`
      SELECT COUNT(*)::text AS cnt FROM (
        SELECT tx.id
        FROM public.ledger_transactions tx
        LEFT JOIN public.ledger_entries e ON e.transaction_id = tx.id
        GROUP BY tx.id
        HAVING COUNT(e.id) < 2
            OR COALESCE(SUM(CASE WHEN e.direction = 'debit' THEN e.amount ELSE -e.amount END), 1) <> 0
      ) q
    `);
    report.reconciliation.unbalancedTransactions = Number.parseInt(unbalRes.rows[0]?.cnt ?? '0', 10);

    const driftRes = await db.execute<{ cnt: string }>(sql`
      SELECT COUNT(*)::text AS cnt FROM (
        SELECT a.id
        FROM public.ledger_accounts a
        LEFT JOIN public.ledger_entries e ON e.account_id = a.id
        WHERE a.allow_overdraft = false
        GROUP BY a.id, a.normal_balance, a.cached_balance
        HAVING a.cached_balance <> COALESCE(
          SUM(CASE WHEN e.direction = a.normal_balance THEN e.amount ELSE -e.amount END), 0
        )
      ) b
    `);
    report.reconciliation.cachedBalanceDriftAccounts = Number.parseInt(driftRes.rows[0]?.cnt ?? '0', 10);

    const reportPath = join(migrationDir, 'discrepancy_report.json');
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    console.log(`[migrate-legacy] Wrote discrepancy report to ${reportPath}`);

    if (
      report.reconciliation.unbalancedTransactions > 0 ||
      report.reconciliation.cachedBalanceDriftAccounts > 0
    ) {
      throw new Error(
        `Reconciliation invariant FAILED: unbalanced=${report.reconciliation.unbalancedTransactions}, drift=${report.reconciliation.cachedBalanceDriftAccounts}`,
      );
    }

    console.log('[migrate-legacy] ETL complete and ledger reconciliation PASSED.');
  } finally {
    await pool.end();
  }
}

runLegacyMigration().catch((err: unknown) => {
  console.error('[migrate-legacy] FAILED:', err);
  process.exitCode = 1;
});
