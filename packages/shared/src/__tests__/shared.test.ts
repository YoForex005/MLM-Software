import { describe, expect, it } from 'vitest';

import {
  BSC_CHAIN_ID,
  BSC_USDT_CONTRACT,
  BSC_USDT_DECIMALS,
  calculateYieldDown,
  createCompoundingSchema,
  createFundTransferSchema,
  createIncomeTransferSchema,
  createManualFundSchema,
  createTopupSchema,
  createUsdtIntentSchema,
  createWithdrawalSchema,
  formatCurrencySummary,
  formatExactDecimal,
  fromRawWei18Down,
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
  isForbiddenPayoutAddress,
  isMultipleOf,
  isUuidV7,
  legacyActivateCodeSchema,
  legacySetupRequestSchema,
  legacySetupVerifySchema,
  mapWithdrawalStatusToUi,
  maskPersonName,
  newUuidV7,
  normalizeEvmAddress,
  paginationQuerySchema,
  PERMISSIONS,
  sanitizeSpreadsheetCell,
  signinSchema,
  signupSchema,
  supportMessageSchema,
  toFixed6Down,
  toRawWei18,
  updateCommissionRulesSchema,
  USDT_DEPOSIT_STATUSES,
  bindPayoutWalletSchema,
  adminLoginSchema,
} from '../index.js';

describe('constants & enums', () => {
  it('locks BSC BEP20 USDT metadata and canonical 8-state deposit enum', () => {
    expect(BSC_CHAIN_ID).toBe(56);
    expect(BSC_USDT_CONTRACT).toBe('0x55d398326f99059ff775485246999027b3197955');
    expect(BSC_USDT_DECIMALS).toBe(18);
    expect(USDT_DEPOSIT_STATUSES).toEqual([
      'created',
      'opened',
      'tx_submitted',
      'confirmed',
      'credited',
      'failed',
      'expired',
      'rejected',
    ]);
  });

  it('maps internal withdrawal statuses cleanly to UI parity statuses', () => {
    expect(mapWithdrawalStatusToUi('pending')).toBe('pending');
    expect(mapWithdrawalStatusToUi('maker_approved')).toBe('pending');
    expect(mapWithdrawalStatusToUi('approved')).toBe('pending');
    expect(mapWithdrawalStatusToUi('dispatching')).toBe('pending');
    expect(mapWithdrawalStatusToUi('manual_reconciliation')).toBe('pending');
    expect(mapWithdrawalStatusToUi('completed')).toBe('completed');
    expect(mapWithdrawalStatusToUi('rejected')).toBe('rejected');
  });
});

describe('decimal ROUND_DOWN and 18-decimal BEP20 wei math', () => {
  it('truncates strictly toward zero to 6 decimal places', () => {
    expect(toFixed6Down('100')).toBe('100.000000');
    expect(toFixed6Down('100.123456999')).toBe('100.123456');
    expect(toFixed6Down(100.9999999)).toBe('100.999999');
    expect(toFixed6Down('-0.0000009')).toBe('0.000000');
    expect(toFixed6Down('-12.3456789')).toBe('-12.345678');
    expect(toFixed6Down('99999999999999.99999999')).toBe('99999999999999.999999');
  });

  it('converts 6dp strings to exact 18-decimal raw wei BigInt and back with dust tracking', () => {
    expect(toRawWei18('0')).toBe(0n);
    expect(toRawWei18('0.000001')).toBe(1_000_000_000_000n);
    expect(toRawWei18('1.5')).toBe(1_500_000_000_000_000_000n);
    expect(toRawWei18('1000000000.123456')).toBe(1_000_000_000_123_456_000_000_000_000n);

    expect(() => toRawWei18('1.1234567')).toThrow(RangeError);
    expect(() => toRawWei18('-1.000000')).toThrow(RangeError);
    expect(() => toRawWei18('1e5')).toThrow(RangeError);

    const exact = fromRawWei18Down(1_500_000_000_000_000_000n);
    expect(exact).toEqual({ credited6dp: '1.500000', dustWei: 0n });

    const withDust = fromRawWei18Down(1_000_000_999_999_999_999n);
    expect(withDust).toEqual({ credited6dp: '1.000000', dustWei: 999_999_999_999n });

    const subMicro = fromRawWei18Down(42n);
    expect(subMicro).toEqual({ credited6dp: '0.000000', dustWei: 42n });

    expect(() => fromRawWei18Down(-1n)).toThrow(RangeError);
  });

  it('formats KPI summary cards (2dp ROUND_DOWN) and exact ledger strings (6dp)', () => {
    expect(formatCurrencySummary('12480.009999')).toBe('$12,480.00');
    expect(formatCurrencySummary('-1234.569', 'USDT ')).toBe('-USDT 1,234.56');
    expect(formatCurrencySummary('-0.001')).toBe('$0.00');

    expect(formatExactDecimal('12480.5')).toBe('12,480.500000');
    expect(formatExactDecimal('12480.5', { group: false })).toBe('12480.500000');
    expect(formatExactDecimal('0.1234569')).toBe('0.123456');
  });

  it('accumulates sub-micro-unit ROI remainders exactly across cycles without losing dust', () => {
    const standard = calculateYieldDown('100.000000', '700.000000');
    expect(standard).toEqual({
      credit6dp: '7.000000',
      newRemainder18dp: '0.000000000000000000',
      exact18dp: '7.000000000000000000',
    });

    const cycle1 = calculateYieldDown('0.000010', '700.000000', '0');
    expect(cycle1).toEqual({
      credit6dp: '0.000000',
      newRemainder18dp: '0.000000700000000000',
      exact18dp: '0.000000700000000000',
    });

    const cycle2 = calculateYieldDown('0.000010', '700.000000', cycle1.newRemainder18dp);
    expect(cycle2).toEqual({
      credit6dp: '0.000001',
      newRemainder18dp: '0.000000400000000000',
      exact18dp: '0.000001400000000000',
    });

    const capped = calculateYieldDown('100.000000', '700.000000', '0.500000000000000000', '5.000000');
    expect(capped).toEqual({
      credit6dp: '5.000000',
      newRemainder18dp: '0.000000000000000000',
      exact18dp: '7.500000000000000000',
    });
  });

  it('performs exact decimal modulo checks without float drift', () => {
    expect(isMultipleOf('300.000000', 100)).toBe(true);
    expect(isMultipleOf('150.000000', 100)).toBe(false);
    expect(isMultipleOf('10.03', '0.01')).toBe(true);
    expect(isMultipleOf('10.005', '0.01')).toBe(false);
    expect(() => isMultipleOf('10', 0)).toThrow(RangeError);
  });
});

describe('crypto, address hygiene, spreadsheet sanitization, masking & UUIDv7', () => {
  it('normalizes valid EVM addresses and rejects invalid strings', () => {
    expect(normalizeEvmAddress('0x55D398326F99059FF775485246999027B3197955')).toBe(
      BSC_USDT_CONTRACT,
    );
    expect(() => normalizeEvmAddress('0x1234')).toThrow(RangeError);
    expect(() => normalizeEvmAddress(' 0x55d398326f99059ff775485246999027b3197955')).toThrow(
      RangeError,
    );
  });

  it('blocks burn, precompile, USDT contract, malformed, and platform deposit addresses', () => {
    const validUserWallet = '0xAbCdEf0123456789AbCdEf0123456789AbCdEf01';
    const platformSet = new Set(['0x111122223333444455556666777788889999AaBb']);

    expect(isForbiddenPayoutAddress('0x0000000000000000000000000000000000000000')).toBe(true);
    expect(isForbiddenPayoutAddress('0x000000000000000000000000000000000000dEaD')).toBe(true);
    expect(isForbiddenPayoutAddress(BSC_USDT_CONTRACT)).toBe(true);
    expect(isForbiddenPayoutAddress('invalid')).toBe(true);
    expect(
      isForbiddenPayoutAddress('0x111122223333444455556666777788889999aabb', platformSet),
    ).toBe(true);
    expect(isForbiddenPayoutAddress(validUserWallet, platformSet)).toBe(false);
  });

  it('neutralizes formula injection including whitespace, newlines, and full-width Unicode triggers', () => {
    expect(sanitizeSpreadsheetCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(sanitizeSpreadsheetCell('+1+1')).toBe("'+1+1");
    expect(sanitizeSpreadsheetCell('-100.000000')).toBe("'-100.000000");
    expect(sanitizeSpreadsheetCell('@HYPERLINK("http://x")')).toBe("'@HYPERLINK(\"http://x\")");
    expect(sanitizeSpreadsheetCell('\t=cmd')).toBe("'\t=cmd");
    expect(sanitizeSpreadsheetCell('\r=cmd')).toBe("'\r=cmd");
    expect(sanitizeSpreadsheetCell('\n=cmd')).toBe("'\n=cmd");
    expect(sanitizeSpreadsheetCell('   =1+1')).toBe("'   =1+1");
    expect(sanitizeSpreadsheetCell('\u00A0+cmd')).toBe("'\u00A0+cmd");
    expect(sanitizeSpreadsheetCell('\uFEFF=1')).toBe("'\uFEFF=1");
    expect(sanitizeSpreadsheetCell('＝1+1')).toBe("'＝1+1");
    expect(sanitizeSpreadsheetCell('＋cmd')).toBe("'＋cmd");
    expect(sanitizeSpreadsheetCell('－1')).toBe("'－1");
    expect(sanitizeSpreadsheetCell('＠SUM')).toBe("'＠SUM");

    expect(sanitizeSpreadsheetCell('Rahul Sharma')).toBe('Rahul Sharma');
    expect(sanitizeSpreadsheetCell('100.000000')).toBe('100.000000');
    expect(sanitizeSpreadsheetCell(null)).toBe('');
    expect(sanitizeSpreadsheetCell(undefined)).toBe('');
    expect(sanitizeSpreadsheetCell(42)).toBe('42');
  });

  it('masks person names safely for P2P lookup', () => {
    expect(maskPersonName('Rahul Sharma')).toBe('R*** S***');
    expect(maskPersonName('  Priya   Kumar  Verma ')).toBe('P*** K*** V***');
    expect(maskPersonName('A')).toBe('A***');
    expect(maskPersonName('')).toBe('');
  });

  it('generates and validates UUIDv7 identifiers', () => {
    const id = newUuidV7();
    expect(isUuidV7(id)).toBe(true);
    expect(isUuidV7('550e8400-e29b-41d4-a716-446655440000')).toBe(false);
    expect(isUuidV7('not-a-uuid')).toBe(false);
  });
});

describe('rbac permissions matrix', () => {
  it('enforces least privilege across all 5 admin roles', () => {
    expect(hasAllPermissions('super_admin', PERMISSIONS)).toBe(true);
    expect(hasPermission('finance_ops', 'withdrawals:export_multisig')).toBe(true);
    expect(hasPermission('finance_ops', 'admins:manage')).toBe(false);
    expect(hasPermission('finance_ops', 'members:impersonate')).toBe(false);

    expect(hasPermission('compliance_kyc', 'kyc:review')).toBe(true);
    expect(hasPermission('compliance_kyc', 'withdrawals:check')).toBe(false);

    expect(hasPermission('support_agent', 'support:reply')).toBe(true);
    expect(hasPermission('support_agent', 'ledger:reverse')).toBe(false);

    expect(hasPermission('auditor_ro', 'ledger:read')).toBe(true);
    expect(
      hasAnyPermission('auditor_ro', [
        'members:write',
        'withdrawals:check',
        'kyc:review',
        'support:reply',
        'settings:update',
        'admins:manage',
      ]),
    ).toBe(false);
  });
});

describe('zod v4 API schemas', () => {
  const validIdem = 'idem-key-12345678';
  const validUuid = newUuidV7();

  it('validates signup, signin, legacy setup (strict zero-oracle), and admin login', () => {
    expect(
      signupSchema.safeParse({
        sponsorCode: 'mfx10001',
        positionLeg: 'left',
        fullName: 'Aarav Patel',
        mobileNo: '+919876543210',
        email: 'Aarav@Example.COM',
        password: 'StrongPassword!1',
        confirmPassword: 'StrongPassword!1',
      }).success,
    ).toBe(true);

    expect(signinSchema.safeParse({ identifier: 'VNT100001', password: 'secret' }).success).toBe(
      true,
    );

    expect(legacySetupRequestSchema.safeParse({ memberCode: 'MFX10001' }).success).toBe(true);
    // Rejects unknown email key so oracle fields cannot be accepted
    expect(
      legacySetupRequestSchema.safeParse({ memberCode: 'MFX10001', email: 'a@b.com' }).success,
    ).toBe(false);
    expect(legacySetupRequestSchema.safeParse({ memberCode: 'VNT10001' }).success).toBe(false);

    expect(legacySetupVerifySchema.safeParse({ memberCode: 'MFX10001', otpCode: '123456' }).success)
      .toBe(true);

    expect(
      legacyActivateCodeSchema.safeParse({
        memberCode: 'MFX10001',
        activationCode: 'ACT-CODE-0123456789ABCDEF',
        newPassword: 'StrongPassword!1',
        confirmPassword: 'StrongPassword!1',
      }).success,
    ).toBe(true);

    expect(
      adminLoginSchema.safeParse({
        email: 'ops@example.com',
        password: 'secret',
        totpCode: '654321',
      }).success,
    ).toBe(true);
    expect(
      adminLoginSchema.safeParse({
        email: 'ops@example.com',
        password: 'secret',
        totpCode: '654321',
        recoveryCode: 'RCVR-123456',
      }).success,
    ).toBe(false);
  });

  it('validates topups, deposits, P2P transfers, withdrawals, compounding, and payout wallet bind', () => {
    expect(
      createTopupSchema.safeParse({
        beneficiaryMemberCode: 'VNT100001',
        topupType: 'investment',
        amount: '300.000000',
        idempotencyKey: validIdem,
      }).success,
    ).toBe(true);
    expect(
      createTopupSchema.safeParse({
        beneficiaryMemberCode: 'VNT100001',
        topupType: 'investment',
        amount: '150.000000',
        idempotencyKey: validIdem,
      }).success,
    ).toBe(false);
    expect(
      createTopupSchema.safeParse({
        beneficiaryMemberCode: 'VNT100001',
        topupType: 'zero',
        amount: '0',
        idempotencyKey: validIdem,
      }).success,
    ).toBe(true);

    expect(
      createManualFundSchema.safeParse({
        amount: '110.00',
        transactionId: 'UTR12345',
        idempotencyKey: validIdem,
      }).success,
    ).toBe(true);
    expect(
      createManualFundSchema.safeParse({
        amount: '105.00',
        transactionId: 'UTR12345',
        idempotencyKey: validIdem,
      }).success,
    ).toBe(false);

    expect(
      createUsdtIntentSchema.safeParse({
        expectedAmount: '20.00',
        walletProvider: 'metamask',
        idempotencyKey: validIdem,
      }).success,
    ).toBe(true);

    expect(
      createFundTransferSchema.safeParse({
        recipientMemberCode: 'VNT100002',
        amount: '50',
        transactionPassword: 'txn-password',
        idempotencyKey: validIdem,
      }).success,
    ).toBe(true);

    expect(
      createIncomeTransferSchema.safeParse({
        recipientMemberCode: 'VNT100002',
        amount: '10.03',
        otpChallengeId: validUuid,
        otpCode: '123456',
        idempotencyKey: validIdem,
      }).success,
    ).toBe(true);
    expect(
      createIncomeTransferSchema.safeParse({
        recipientMemberCode: 'VNT100002',
        amount: '10.005',
        otpChallengeId: validUuid,
        otpCode: '123456',
        idempotencyKey: validIdem,
      }).success,
    ).toBe(false);

    expect(
      createWithdrawalSchema.safeParse({
        amount: '25.00',
        idempotencyKey: validIdem,
      }).success,
    ).toBe(true);
    // Rejects arbitrary destination address injected by client
    expect(
      createWithdrawalSchema.safeParse({
        amount: '25.00',
        destination: '0xAbCdEf0123456789AbCdEf0123456789AbCdEf01',
        idempotencyKey: validIdem,
      }).success,
    ).toBe(false);

    expect(
      createCompoundingSchema.safeParse({
        incomeRecordId: validUuid,
        periodMonth: '2026-12',
        idempotencyKey: validIdem,
      }).success,
    ).toBe(true);

    expect(
      bindPayoutWalletSchema.safeParse({
        address: '0xAbCdEf0123456789AbCdEf0123456789AbCdEf01',
        otpChallengeId: validUuid,
        otpCode: '123456',
      }).success,
    ).toBe(true);
    expect(
      bindPayoutWalletSchema.safeParse({
        address: '0x000000000000000000000000000000000000dEaD',
        otpChallengeId: validUuid,
        otpCode: '123456',
      }).success,
    ).toBe(false);
  });

  it('validates commission rules, support messages, and pagination allowlist', () => {
    expect(
      updateCommissionRulesSchema.safeParse({
        reason: 'Adjust salary slab threshold per board approval',
        maxLevelIncomeDepth: 20,
        salarySlabs: [
          {
            slabCode: 'SLAB_2000',
            targetBusiness: '2000.00',
            powerCapPct: '70',
            weakerMinPct: '30',
            monthlyRewardPct: '2',
            monthlyRewardAmount: '40.00',
            isActive: true,
          },
          {
            slabCode: 'SLAB_CUSTOM_FRAC',
            targetBusiness: '5000.00',
            powerCapPct: '66.666667',
            weakerMinPct: '33.333333',
            monthlyRewardPct: '2',
            monthlyRewardAmount: '100.00',
            isActive: true,
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      updateCommissionRulesSchema.safeParse({
        reason: 'Invalid percentage sum',
        salarySlabs: [
          {
            slabCode: 'SLAB_BAD',
            targetBusiness: '2000.00',
            powerCapPct: '70.000001',
            weakerMinPct: '30',
            monthlyRewardPct: '2',
            monthlyRewardAmount: '40.00',
            isActive: true,
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      updateCommissionRulesSchema.safeParse({
        reason: 'Invalid depth exceeding sponsor_closure cap',
        maxLevelIncomeDepth: 21,
      }).success,
    ).toBe(false);

    expect(supportMessageSchema.safeParse({ body: 'a'.repeat(2000) }).success).toBe(true);
    expect(supportMessageSchema.safeParse({ body: 'a'.repeat(2001) }).success).toBe(false);

    expect(paginationQuerySchema.parse({ perPage: '100' })).toMatchObject({
      page: 1,
      perPage: 100,
      sortDir: 'desc',
    });
    expect(paginationQuerySchema.safeParse({ perPage: '30' }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ perPage: '500' }).success).toBe(false);
  });
});
