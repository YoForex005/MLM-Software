'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertCircle, ArrowUpRight, Search } from 'lucide-react';
import {
  Button,
  DataTable,
  Input,
  MonospaceField,
  PageHeader,
  SectionHeader,
  SettingsGroup,
  SettingsRow,
  StatusChip,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd, truncateHash } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import {
  isValidStepDollars,
  mapAdminStatusTone,
  parseDecimalToMicros,
  triggerAdminExport,
  type PaginatedResponse,
} from '../../_lib/admin-helpers';

interface LookupBalanceResponse {
  userCode: string;
  fullName: string;
  workingWalletBalance: string;
  boundPayoutAddress: string | null;
}

interface AdminCreatedWithdrawalRow {
  requestNo: string;
  createdAt: string;
  memberName: string;
  userCode: string;
  amount: string;
  wallet: string;
  type: string;
  status: string;
  remark: string | null;
}

export default function AdminCreateWithdrawalPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<AdminCreatedWithdrawalRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [loading, setLoading] = useState(true);

  const [userCode, setUserCode] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookedUp, setLookedUp] = useState<LookupBalanceResponse | null>(null);
  const [amount, setAmount] = useState('');
  const [remark, setRemark] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        scope: 'admin_created',
        page: String(page),
        perPage: String(perPage),
      });
      const res = await apiFetch<PaginatedResponse<AdminCreatedWithdrawalRow>>(
        `/api/v1/admin/finance/withdrawals?${qs.toString()}`,
      );
      setRows(res.items);
      setTotal(res.total);
    } catch (err) {
      toast({
        title: 'Failed to load admin-created withdrawals',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [page, perPage, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  const handleLookBalance = async () => {
    const code = userCode.trim().toUpperCase();
    if (!code) return;
    setLookingUp(true);
    setLookedUp(null);
    setError(undefined);
    try {
      const res = await apiFetch<LookupBalanceResponse>(
        `/api/v1/admin/finance/withdrawals/lookup/${encodeURIComponent(code)}`,
      );
      setLookedUp(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Member not found.');
    } finally {
      setLookingUp(false);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    if (!lookedUp) {
      setError('Step 1: Look up member balance first.');
      return;
    }
    if (!lookedUp.boundPayoutAddress) {
      setError('Member has no OTP-verified bound BEP20 payout address.');
      return;
    }
    const micros = parseDecimalToMicros(amount);
    if (micros === null || micros < 10_000_000n || !isValidStepDollars(amount, 1n)) {
      setError('Minimum withdrawal is $10.00 in strict $1.00 steps.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/v1/admin/finance/withdrawals/create', {
        method: 'POST',
        json: {
          member_code: lookedUp.userCode,
          amount: Number(amount.trim()),
          remark: remark.trim() || undefined,
        },
      });
      toast({
        title: 'Withdrawal request created',
        description: `Escrowed for ${lookedUp.userCode} pending Maker-Checker approval.`,
        tone: 'success',
      });
      setAmount('');
      setRemark('');
      setLookedUp(null);
      setUserCode('');
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create withdrawal.';
      setError(msg);
      toast({ title: 'Creation failed', description: msg, tone: 'danger' });
    } finally {
      setSubmitting(false);
    }
  };

  const columns = useMemo<ColumnDef<AdminCreatedWithdrawalRow, unknown>[]>(
    () => [
      {
        accessorKey: 'requestNo',
        header: 'Request No',
        cell: ({ row }) => <span className="font-mono text-xs text-foreground">{row.original.requestNo}</span>,
      },
      {
        accessorKey: 'createdAt',
        header: 'Created On',
        cell: ({ row }) => <span className="tabular-nums text-foreground-secondary">{formatDateTime(row.original.createdAt)}</span>,
      },
      {
        accessorKey: 'memberName',
        header: 'Member Name',
        cell: ({ row }) => <span className="text-foreground">{row.original.memberName}</span>,
      },
      {
        accessorKey: 'userCode',
        header: 'User ID',
        cell: ({ row }) => <span className="font-mono text-xs font-medium text-foreground">{row.original.userCode}</span>,
      },
      {
        accessorKey: 'amount',
        header: 'Amount',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div className="text-right font-semibold tabular-nums text-foreground" title={formatExact6(row.original.amount)}>
            {formatUsd(row.original.amount)}
          </div>
        ),
      },
      {
        accessorKey: 'wallet',
        header: 'Wallet',
        cell: ({ row }) => <span className="font-mono text-xs text-foreground-secondary">{truncateHash(row.original.wallet)}</span>,
      },
      {
        accessorKey: 'type',
        header: 'Type',
        cell: ({ row }) => <span className="text-foreground-secondary">{row.original.type}</span>,
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusChip status={row.original.status} tone={mapAdminStatusTone(row.original.status)} />,
      },
      {
        accessorKey: 'remark',
        header: 'Remark',
        cell: ({ row }) => <span className="text-xs text-foreground-tertiary">{row.original.remark || '—'}</span>,
      },
    ],
    [],
  );

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Create Withdrawal (Admin)"
        subtitle="Locked strictly to the member's OTP-verified bound BEP20 address with Maker-Checker enforcement."
        onRefresh={loadData}
        refreshing={loading}
      />

      <form onSubmit={handleCreate} className="max-w-[624px] space-y-2">
        <SectionHeader title="Step 1 — Look Balance & Step 2 — Queue Withdrawal" />
        <SettingsGroup>
          <div className="space-y-4 p-4">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Input
                  label="Member User ID"
                  placeholder="VNT100001 or MFX..."
                  value={userCode}
                  onChange={(e) => {
                    setUserCode(e.target.value);
                    setLookedUp(null);
                  }}
                  className="font-mono uppercase"
                  required
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                loading={lookingUp}
                disabled={!userCode.trim()}
                onClick={handleLookBalance}
              >
                <Search className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                Look Balance
              </Button>
            </div>
          </div>

          {lookedUp ? (
            <>
              <SettingsRow
                label="Member Name"
                right={<span className="text-[13px] font-medium text-foreground">{lookedUp.fullName}</span>}
              />
              <SettingsRow
                label="Working Wallet Balance"
                right={
                  <span
                    className="text-sm font-semibold tabular-nums text-brand"
                    title={formatExact6(lookedUp.workingWalletBalance)}
                  >
                    {formatUsd(lookedUp.workingWalletBalance)}
                  </span>
                }
              />
              <SettingsRow
                label="Bound BEP20 Destination"
                right={
                  lookedUp.boundPayoutAddress ? (
                    <MonospaceField value={lookedUp.boundPayoutAddress} copyable={true} />
                  ) : (
                    <StatusChip status="Not Bound" tone="danger" />
                  )
                }
              />
              <div className="space-y-4 p-4">
                {error ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-sm border border-status-danger-border bg-status-danger-bg px-3 py-2.5 text-[12.5px] leading-[1.45] text-status-danger-text"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                ) : null}
                <Input
                  label="Amount (USD, min $10, step $1)"
                  type="number"
                  min="10"
                  step="1"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="tabular-nums"
                  required
                />
                <Input
                  label="Remark"
                  placeholder="Optional operational note"
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                />
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    variant="primary"
                    loading={submitting}
                    disabled={!lookedUp.boundPayoutAddress}
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    Create Withdrawal Request
                  </Button>
                </div>
              </div>
            </>
          ) : error ? (
            <div role="alert" className="px-4 py-3 text-[12.5px] text-status-danger-text">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>{error}</span>
              </div>
            </div>
          ) : null}
        </SettingsGroup>
      </form>

      <div className="space-y-2">
        <SectionHeader title="Admin Created Withdrawals" />
        <DataTable
          columns={columns}
          data={rows}
          loading={loading}
          total={total}
          page={page}
          perPage={perPage}
          onPageChange={setPage}
          onPerPageChange={(n) => {
            setPerPage(n);
            setPage(1);
          }}
          onExportCsv={() => triggerAdminExport('/api/v1/admin/finance/withdrawals', { scope: 'admin_created' }, 'csv')}
          onExportXlsx={() => triggerAdminExport('/api/v1/admin/finance/withdrawals', { scope: 'admin_created' }, 'xlsx')}
          onExportPdf={() => triggerAdminExport('/api/v1/admin/finance/withdrawals', { scope: 'admin_created' }, 'pdf')}
          emptyTitle="No admin-created withdrawals"
          emptyDescription="Requests created on behalf of members appear here."
        />
      </div>
    </div>
  );
}
