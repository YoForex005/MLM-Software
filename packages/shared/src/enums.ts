import { z } from 'zod';

/**
 * Canonical Vantora Asset Management v3.0 enums.
 * Single source of truth shared by @vantora/db, @vantora/api, and @vantora/web.
 */

export const USDT_DEPOSIT_STATUSES = [
  'created',
  'opened',
  'tx_submitted',
  'confirmed',
  'credited',
  'failed',
  'expired',
  'rejected',
] as const;
export type UsdtDepositStatus = (typeof USDT_DEPOSIT_STATUSES)[number];
export const usdtDepositStatusSchema = z.enum(USDT_DEPOSIT_STATUSES);

export const USDT_DEPOSIT_STATUS_LABELS: Readonly<Record<UsdtDepositStatus, string>> = {
  created: 'Created',
  opened: 'Opened',
  tx_submitted: 'Transaction Submitted',
  confirmed: 'Confirmed',
  credited: 'Credited',
  failed: 'Failed',
  expired: 'Expired',
  rejected: 'Rejected',
};

export const MEMBER_STATUSES = ['pending_setup', 'inactive', 'active', 'blocked'] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];
export const memberStatusSchema = z.enum(MEMBER_STATUSES);

export const POSITION_LEGS = ['left', 'right'] as const;
export type PositionLeg = (typeof POSITION_LEGS)[number];
export const positionLegSchema = z.enum(POSITION_LEGS);

export const NODE_POSITION_LEGS = ['left', 'right', 'none'] as const;
export type NodePositionLeg = (typeof NODE_POSITION_LEGS)[number];
export const nodePositionLegSchema = z.enum(NODE_POSITION_LEGS);

export const BUSINESS_SIDES = ['both', 'left', 'right'] as const;
export type BusinessSide = (typeof BUSINESS_SIDES)[number];
export const businessSideSchema = z.enum(BUSINESS_SIDES);

export const TOPUP_TYPES = ['investment', 'zero'] as const;
export type TopupType = (typeof TOPUP_TYPES)[number];
export const topupTypeSchema = z.enum(TOPUP_TYPES);

export const TOPUP_STATUSES = ['pending', 'active', 'completed', 'rejected', 'cancelled'] as const;
export type TopupStatus = (typeof TOPUP_STATUSES)[number];
export const topupStatusSchema = z.enum(TOPUP_STATUSES);

export const SUBSCRIPTION_STATUSES = ['active', 'capped', 'matured', 'cancelled'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];
export const subscriptionStatusSchema = z.enum(SUBSCRIPTION_STATUSES);

export const MANUAL_FUND_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type ManualFundStatus = (typeof MANUAL_FUND_STATUSES)[number];
export const manualFundStatusSchema = z.enum(MANUAL_FUND_STATUSES);

export const WITHDRAWAL_STATUSES = [
  'pending',
  'maker_approved',
  'approved',
  'dispatching',
  'completed',
  'rejected',
  'manual_reconciliation',
] as const;
export type WithdrawalStatus = (typeof WITHDRAWAL_STATUSES)[number];
export const withdrawalStatusSchema = z.enum(WITHDRAWAL_STATUSES);

export const WITHDRAWAL_UI_STATUSES = ['pending', 'completed', 'rejected'] as const;
export type WithdrawalUiStatus = (typeof WITHDRAWAL_UI_STATUSES)[number];
export const withdrawalUiStatusSchema = z.enum(WITHDRAWAL_UI_STATUSES);

export function mapWithdrawalStatusToUi(status: WithdrawalStatus): WithdrawalUiStatus {
  if (status === 'completed') {
    return 'completed';
  }
  if (status === 'rejected') {
    return 'rejected';
  }
  return 'pending';
}

export const INCOME_TYPES = ['roi', 'level', 'salary'] as const;
export type IncomeType = (typeof INCOME_TYPES)[number];
export const incomeTypeSchema = z.enum(INCOME_TYPES);

export const INCOME_STATUSES = ['completed', 'laps'] as const;
export type IncomeStatus = (typeof INCOME_STATUSES)[number];
export const incomeStatusSchema = z.enum(INCOME_STATUSES);

export const MEMBER_ACCOUNT_TYPES = [
  'member_fund',
  'member_working',
  'member_locked_escrow',
] as const;
export type MemberAccountType = (typeof MEMBER_ACCOUNT_TYPES)[number];
export const memberAccountTypeSchema = z.enum(MEMBER_ACCOUNT_TYPES);

export const SYSTEM_ACCOUNT_TYPES = [
  'sys_yield_reserve',
  'sys_commission_pool',
  'sys_gateway_clearing',
  'sys_fee_revenue',
  'sys_rounding_dust',
  'sys_migration_opening',
  'sys_unallocated_overpayment',
] as const;
export type SystemAccountType = (typeof SYSTEM_ACCOUNT_TYPES)[number];
export const systemAccountTypeSchema = z.enum(SYSTEM_ACCOUNT_TYPES);

export const ACCOUNT_TYPES = [
  'member_fund',
  'member_working',
  'member_locked_escrow',
  'sys_yield_reserve',
  'sys_commission_pool',
  'sys_gateway_clearing',
  'sys_fee_revenue',
  'sys_rounding_dust',
  'sys_migration_opening',
  'sys_unallocated_overpayment',
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
export const accountTypeSchema = z.enum(ACCOUNT_TYPES);

export const ACCOUNT_CLASSES = ['asset', 'liability', 'equity', 'revenue', 'expense'] as const;
export type AccountClass = (typeof ACCOUNT_CLASSES)[number];
export const accountClassSchema = z.enum(ACCOUNT_CLASSES);

export const NORMAL_BALANCES = ['debit', 'credit'] as const;
export type NormalBalance = (typeof NORMAL_BALANCES)[number];
export const normalBalanceSchema = z.enum(NORMAL_BALANCES);

export const ENTRY_DIRECTIONS = NORMAL_BALANCES;
export type EntryDirection = NormalBalance;
export const entryDirectionSchema = normalBalanceSchema;

export const LEDGER_OWNER_TYPES = ['member', 'system'] as const;
export type LedgerOwnerType = (typeof LEDGER_OWNER_TYPES)[number];
export const ledgerOwnerTypeSchema = z.enum(LEDGER_OWNER_TYPES);

export const KYC_DOC_TYPES = ['pan', 'aadhar_front', 'aadhar_back'] as const;
export type KycDocType = (typeof KYC_DOC_TYPES)[number];
export const kycDocTypeSchema = z.enum(KYC_DOC_TYPES);

export const KYC_DOC_STATUSES = [
  'not_uploaded',
  'pending',
  'approved',
  'rejected',
  'resubmit_required',
] as const;
export type KycDocStatus = (typeof KYC_DOC_STATUSES)[number];
export const kycDocStatusSchema = z.enum(KYC_DOC_STATUSES);

export const OTP_PURPOSES = [
  'legacy_setup',
  'income_transfer',
  'wallet_bind',
  'txn_password_setup',
  'password_reset',
] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];
export const otpPurposeSchema = z.enum(OTP_PURPOSES);

export const ADMIN_ROLES = [
  'super_admin',
  'finance_ops',
  'compliance_kyc',
  'support_agent',
  'auditor_ro',
] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];
export const adminRoleSchema = z.enum(ADMIN_ROLES);

export const ADMIN_USER_STATUSES = ['active', 'suspended', 'disabled'] as const;
export type AdminUserStatus = (typeof ADMIN_USER_STATUSES)[number];
export const adminUserStatusSchema = z.enum(ADMIN_USER_STATUSES);

export const APPROVAL_ACTION_TYPES = [
  'withdrawal_approve',
  'manual_fund_approve',
  'direct_fund_credit',
  'ledger_reversal',
  'commission_rules_update',
  'admin_role_change',
  'receiver_address_rotate',
] as const;
export type ApprovalActionType = (typeof APPROVAL_ACTION_TYPES)[number];
export const approvalActionTypeSchema = z.enum(APPROVAL_ACTION_TYPES);

export const APPROVAL_STATUSES = ['pending', 'approved', 'rejected', 'expired', 'cancelled'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];
export const approvalStatusSchema = z.enum(APPROVAL_STATUSES);

export const LEG_VOLUME_EVENT_TYPES = ['volume', 'first_activation'] as const;
export type LegVolumeEventType = (typeof LEG_VOLUME_EVENT_TYPES)[number];
export const legVolumeEventTypeSchema = z.enum(LEG_VOLUME_EVENT_TYPES);

export const COMMISSION_RUN_STATUSES = [
  'pending',
  'running',
  'completed',
  'failed',
  'cancelled',
] as const;
export type CommissionRunStatus = (typeof COMMISSION_RUN_STATUSES)[number];
export const commissionRunStatusSchema = z.enum(COMMISSION_RUN_STATUSES);

export const COMPOUNDING_STATUSES = ['completed', 'rejected', 'cancelled'] as const;
export type CompoundingStatus = (typeof COMPOUNDING_STATUSES)[number];
export const compoundingStatusSchema = z.enum(COMPOUNDING_STATUSES);

export const WALLET_PROVIDERS = [
  'metamask',
  'trust_wallet',
  'coinbase_wallet',
  'okx_wallet',
  'browser_wallet',
] as const;
export type WalletProvider = (typeof WALLET_PROVIDERS)[number];
export const walletProviderSchema = z.enum(WALLET_PROVIDERS);

export const BROADCAST_AUDIENCES = ['all', 'by_status', 'active_investors', 'by_rank'] as const;
export type BroadcastAudience = (typeof BROADCAST_AUDIENCES)[number];
export const broadcastAudienceSchema = z.enum(BROADCAST_AUDIENCES);

export const EXPORT_FORMATS = ['xlsx', 'csv', 'pdf'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export const exportFormatSchema = z.enum(EXPORT_FORMATS);

export const EXPORT_JOB_STATUSES = ['queued', 'processing', 'completed', 'failed', 'expired'] as const;
export type ExportJobStatus = (typeof EXPORT_JOB_STATUSES)[number];
export const exportJobStatusSchema = z.enum(EXPORT_JOB_STATUSES);

export const CURRENCIES = ['USDT'] as const;
export type Currency = (typeof CURRENCIES)[number];
export const currencySchema = z.enum(CURRENCIES);

export const SORT_DIRECTIONS = ['asc', 'desc'] as const;
export type SortDirection = (typeof SORT_DIRECTIONS)[number];
export const sortDirectionSchema = z.enum(SORT_DIRECTIONS);

export const ACTOR_TYPES = ['member', 'admin', 'system', 'worker'] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];
export const actorTypeSchema = z.enum(ACTOR_TYPES);
