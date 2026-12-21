import type { AdminRole } from './enums.js';

/**
 * Granular RBAC permissions matrix for the isolated ops.* Admin Console.
 * Enforces least privilege across all 5 canonical Admin roles.
 */
export const PERMISSIONS = [
  'members:read',
  'members:write',
  'members:block',
  'members:impersonate',
  'members:activation_code_issue',
  'members:reparent',
  'network:read',
  'deposits:read',
  'deposits:manual_make',
  'deposits:manual_check',
  'deposits:receiver_rotate',
  'wallets:direct_credit_make',
  'wallets:direct_credit_check',
  'ledger:read',
  'ledger:reverse',
  'topups:read',
  'topups:create',
  'commissions:read',
  'commissions:run',
  'commissions:rules_update',
  'withdrawals:read',
  'withdrawals:create',
  'withdrawals:make',
  'withdrawals:check',
  'withdrawals:export_multisig',
  'withdrawals:settle',
  'kyc:read',
  'kyc:review',
  'support:read',
  'support:reply',
  'broadcasts:manage',
  'popups:manage',
  'exports:read',
  'exports:create',
  'audit:read',
  'reconciliation:read',
  'approvals:read',
  'approvals:make',
  'approvals:check',
  'admins:read',
  'admins:manage',
  'settings:read',
  'settings:update',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Readonly<Record<AdminRole, ReadonlySet<Permission>>> = {
  super_admin: new Set<Permission>(PERMISSIONS),
  finance_ops: new Set<Permission>([
    'members:read',
    'network:read',
    'deposits:read',
    'deposits:manual_make',
    'deposits:manual_check',
    'wallets:direct_credit_make',
    'wallets:direct_credit_check',
    'ledger:read',
    'topups:read',
    'topups:create',
    'commissions:read',
    'commissions:run',
    'withdrawals:read',
    'withdrawals:create',
    'withdrawals:make',
    'withdrawals:check',
    'withdrawals:export_multisig',
    'withdrawals:settle',
    'exports:read',
    'exports:create',
    'audit:read',
    'reconciliation:read',
    'approvals:read',
    'approvals:make',
    'approvals:check',
    'settings:read',
  ]),
  compliance_kyc: new Set<Permission>([
    'members:read',
    'members:block',
    'members:activation_code_issue',
    'network:read',
    'deposits:read',
    'withdrawals:read',
    'ledger:read',
    'kyc:read',
    'kyc:review',
    'support:read',
    'exports:read',
    'exports:create',
    'audit:read',
    'reconciliation:read',
    'approvals:read',
  ]),
  support_agent: new Set<Permission>([
    'members:read',
    'members:activation_code_issue',
    'network:read',
    'deposits:read',
    'topups:read',
    'commissions:read',
    'withdrawals:read',
    'support:read',
    'support:reply',
    'broadcasts:manage',
    'popups:manage',
  ]),
  auditor_ro: new Set<Permission>([
    'members:read',
    'network:read',
    'deposits:read',
    'ledger:read',
    'topups:read',
    'commissions:read',
    'withdrawals:read',
    'kyc:read',
    'support:read',
    'exports:read',
    'audit:read',
    'reconciliation:read',
    'approvals:read',
    'admins:read',
    'settings:read',
  ]),
};

/**
 * Checks whether an AdminRole grants a specific granular Permission.
 */
export function hasPermission(role: AdminRole, permission: Permission): boolean {
  const roleSet = ROLE_PERMISSIONS[role];
  return roleSet !== undefined ? roleSet.has(permission) : false;
}

/**
 * Checks whether an AdminRole grants every permission in the provided list.
 */
export function hasAllPermissions(role: AdminRole, permissions: readonly Permission[]): boolean {
  return permissions.every((permission) => hasPermission(role, permission));
}

/**
 * Checks whether an AdminRole grants at least one permission in the provided list.
 */
export function hasAnyPermission(role: AdminRole, permissions: readonly Permission[]): boolean {
  return permissions.some((permission) => hasPermission(role, permission));
}

/**
 * Returns the list of all permissions granted to the given AdminRole.
 */
export function getRolePermissions(role: AdminRole): readonly Permission[] {
  const roleSet = ROLE_PERMISSIONS[role];
  return roleSet !== undefined ? Array.from(roleSet) : [];
}
