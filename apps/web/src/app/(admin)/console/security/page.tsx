'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertCircle, Lock } from 'lucide-react';
import {
  Button,
  DataTable,
  Input,
  KpiCard,
  PageHeader,
  SectionHeader,
  SettingsGroup,
  StatusChip,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, truncateHash } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import {
  mapAdminStatusTone,
  triggerAdminExport,
  type PaginatedResponse,
} from '../_lib/admin-helpers';

interface AuditLogRow {
  id: string;
  createdAt: string;
  actor: string;
  action: string;
  targetType: string;
  targetId: string;
  ipAddress: string;
  summary: string;
}

interface ReconciliationData {
  checkedAt: string;
  zeroSumDrift: string;
  cachedBalanceParity: boolean;
  cachedDriftCount: number;
  treePartitionBalanced: boolean;
  leftPlusRight: number;
  activePlusInactive: number;
  unprocessedLegEvents: number;
}

export default function AdminSecurityAuditPage() {
  const { toast } = useToast();
  const [recon, setRecon] = useState<ReconciliationData | null>(null);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);
  const [pwdError, setPwdError] = useState<string | undefined>(undefined);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        perPage: String(perPage),
      });
      if (search.trim()) qs.set('search', search.trim());
      const [reconRes, logsRes] = await Promise.all([
        apiFetch<ReconciliationData>('/api/v1/admin/reconciliation'),
        apiFetch<PaginatedResponse<AuditLogRow>>(`/api/v1/admin/audit-logs?${qs.toString()}`),
      ]);
      setRecon(reconRes);
      setLogs(logsRes.items);
      setTotal(logsRes.total);
    } catch (err) {
      toast({
        title: 'Failed to load security telemetry',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [page, perPage, search, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadAll();
    });
  }, [loadAll]);

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwdError(undefined);
    if (newPassword.length < 10) {
      setPwdError('Operator password must be at least 10 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('New password and confirmation do not match.');
      return;
    }
    setSavingPwd(true);
    try {
      await apiFetch('/api/v1/admin/auth/change-password', {
        method: 'POST',
        json: { current_password: currentPassword, new_password: newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast({
        title: 'Admin password updated',
        description: 'Other operator sessions revoked immediately.',
        tone: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Password change failed.';
      setPwdError(msg);
      toast({ title: 'Update failed', description: msg, tone: 'danger' });
    } finally {
      setSavingPwd(false);
    }
  };

  const columns = useMemo<ColumnDef<AuditLogRow, unknown>[]>(
    () => [
      {
        accessorKey: 'createdAt',
        header: 'Timestamp',
        cell: ({ row }) => <span className="tabular-nums text-foreground-secondary">{formatDateTime(row.original.createdAt)}</span>,
      },
      {
        accessorKey: 'actor',
        header: 'Actor',
        cell: ({ row }) => <span className="font-mono text-xs text-foreground">{row.original.actor}</span>,
      },
      {
        accessorKey: 'action',
        header: 'Action',
        cell: ({ row }) => <StatusChip status={row.original.action} tone={mapAdminStatusTone(row.original.action)} />,
      },
      {
        accessorKey: 'targetId',
        header: 'Target',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground-secondary">
            {row.original.targetType}:{truncateHash(row.original.targetId)}
          </span>
        ),
      },
      {
        accessorKey: 'ipAddress',
        header: 'IP',
        cell: ({ row }) => <span className="font-mono text-xs tabular-nums text-foreground-tertiary">{row.original.ipAddress}</span>,
      },
      {
        accessorKey: 'summary',
        header: 'Summary',
        cell: ({ row }) => <span className="text-xs text-foreground-secondary">{row.original.summary}</span>,
      },
    ],
    [],
  );

  const zeroSumClean = recon ? /^0(?:\.0+)?$/.test(recon.zeroSumDrift.trim()) : true;

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Security, Audit Logs & Reconciliation"
        subtitle="Immutable operator audit stream, password rotation, and live double-entry + tree invariant verification."
        onRefresh={loadAll}
        refreshing={loading}
      />

      {/* Live Ledger & Tree Reconciliation Panel */}
      <section className="space-y-3">
        <SectionHeader
          title="Live Ledger & Tree Reconciliation"
          description={recon ? `Last checked ${formatDateTime(recon.checkedAt)}` : 'Checking invariants...'}
        />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            label="Zero-Sum Drift"
            value={recon ? recon.zeroSumDrift : '—'}
            subtext="SUM(debits) − SUM(credits)"
            tone={recon ? (zeroSumClean ? 'success' : 'danger') : 'default'}
          />
          <KpiCard
            label="Cached Balance Parity"
            value={recon ? (recon.cachedBalanceParity ? '100% Parity' : `${recon.cachedDriftCount} Drift`) : '—'}
            subtext="allow_overdraft = false accounts"
            tone={recon ? (recon.cachedBalanceParity ? 'success' : 'danger') : 'default'}
          />
          <KpiCard
            label="Left + Right == Active + Inactive"
            value={recon ? (recon.treePartitionBalanced ? 'Balanced' : 'Variance') : '—'}
            subtext={recon ? `${recon.leftPlusRight} vs ${recon.activePlusInactive}` : 'Binary partition invariant'}
            tone={recon ? (recon.treePartitionBalanced ? 'success' : 'danger') : 'default'}
          />
          <KpiCard
            label="Unprocessed Leg Events"
            value={recon ? String(recon.unprocessedLegEvents) : '—'}
            subtext="Must be 0 before Salary run"
            tone={recon ? (recon.unprocessedLegEvents === 0 ? 'success' : 'warning') : 'default'}
          />
        </div>
      </section>

      {/* Change Admin Password */}
      <form onSubmit={handleChangePassword} className="max-w-[624px] space-y-2">
        <SectionHeader title="Change Admin Password" description="Revokes all other operator sessions immediately." />
        <SettingsGroup>
          <div className="space-y-4 p-4">
            {pwdError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-sm border border-status-danger-border bg-status-danger-bg px-3 py-2.5 text-[12.5px] leading-[1.45] text-status-danger-text"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>{pwdError}</span>
              </div>
            ) : null}
            <Input
              label="Current Password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
            <Input
              label="New Password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <Input
              label="Confirm New Password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
            <div className="flex justify-end">
              <Button type="submit" variant="primary" loading={savingPwd}>
                <Lock className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                Update Admin Password
              </Button>
            </div>
          </div>
        </SettingsGroup>
      </form>

      {/* Immutable Audit Logs */}
      <div className="space-y-2">
        <SectionHeader title="Immutable Audit Logs" description="Append-only record of operator logins, approvals, rule edits, and impersonations." />
        <DataTable
          columns={columns}
          data={logs}
          loading={loading}
          total={total}
          page={page}
          perPage={perPage}
          onPageChange={setPage}
          onPerPageChange={(n) => {
            setPerPage(n);
            setPage(1);
          }}
          search={search}
          onSearchChange={(s) => {
            setSearch(s);
            setPage(1);
          }}
          searchPlaceholder="Search actor, action, or target"
          onResetFilters={() => {
            setSearch('');
            setPage(1);
          }}
          onExportCsv={() => triggerAdminExport('/api/v1/admin/audit-logs', { search }, 'csv')}
          onExportXlsx={() => triggerAdminExport('/api/v1/admin/audit-logs', { search }, 'xlsx')}
          onExportPdf={() => triggerAdminExport('/api/v1/admin/audit-logs', { search }, 'pdf')}
          emptyTitle="No audit events"
          emptyDescription="Security and operational events will appear here."
        />
      </div>
    </div>
  );
}
