'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertCircle, BadgePlus } from 'lucide-react';
import {
  Button,
  DataTable,
  Input,
  PageHeader,
  SectionHeader,
  SettingsGroup,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import {
  parseDecimalToMicros,
  triggerAdminExport,
  type PaginatedResponse,
} from '../../_lib/admin-helpers';

interface DirectCreditRow {
  id: string;
  creditedAt: string;
  memberName: string;
  userCode: string;
  mobileNo: string;
  amount: string;
  transactionId: string;
  creditedBy: string;
  remark: string;
}

export default function AdminDirectCreditPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<DirectCreditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [userCode, setUserCode] = useState('');
  const [amount, setAmount] = useState('');
  const [remark, setRemark] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        perPage: String(perPage),
      });
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<PaginatedResponse<DirectCreditRow>>(
        `/api/v1/admin/finance/direct-credit?${qs.toString()}`,
      );
      setRows(res.items);
      setTotal(res.total);
    } catch (err) {
      toast({
        title: 'Failed to load direct credit history',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [page, perPage, search, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    const micros = parseDecimalToMicros(amount);
    if (!userCode.trim()) {
      setError('Target User ID is required.');
      return;
    }
    if (micros === null || micros <= 0n) {
      setError('Enter a valid positive amount.');
      return;
    }
    if (remark.trim().length < 2) {
      setError('Audit remark must be at least 2 characters.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ status?: string; approvalRequestId?: string }>(
        '/api/v1/admin/finance/direct-credit',
        {
          method: 'POST',
          json: {
            member_code: userCode.trim().toUpperCase(),
            amount: Number(amount.trim()),
            remark: remark.trim(),
          },
        },
      );
      if (res?.status === 'pending_checker_approval') {
        toast({
          title: 'Approval request submitted for checker sign-off',
          description: res.approvalRequestId
            ? `Request ID: ${res.approvalRequestId}. Funds credit after a second officer approves.`
            : 'Funds credit after a second officer approves.',
          tone: 'info',
        });
      } else {
        toast({
          title: 'Direct fund credit posted',
          description: `Credited ${formatUsd(amount)} to ${userCode.trim().toUpperCase()} (ADMIN_DIRECT).`,
          tone: 'success',
        });
      }
      setUserCode('');
      setAmount('');
      setRemark('');
      setPage(1);
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Credit failed.';
      setError(msg);
      toast({ title: 'Credit failed', description: msg, tone: 'danger' });
    } finally {
      setSubmitting(false);
    }
  };

  const columns = useMemo<ColumnDef<DirectCreditRow, unknown>[]>(
    () => [
      {
        accessorKey: 'creditedAt',
        header: 'Credited On',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {formatDateTime(row.original.creditedAt)}
          </span>
        ),
      },
      {
        accessorKey: 'memberName',
        header: 'Member Name',
        cell: ({ row }) => <span className="text-foreground">{row.original.memberName}</span>,
      },
      {
        accessorKey: 'userCode',
        header: 'User ID',
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium text-foreground">{row.original.userCode}</span>
        ),
      },
      {
        accessorKey: 'mobileNo',
        header: 'Mobile',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">{row.original.mobileNo}</span>
        ),
      },
      {
        accessorKey: 'amount',
        header: 'Amount',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div
            className="text-right font-semibold tabular-nums text-status-success-text"
            title={formatExact6(row.original.amount)}
          >
            +{formatUsd(row.original.amount)}
          </div>
        ),
      },
      {
        accessorKey: 'transactionId',
        header: 'Transaction ID',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground-tertiary">{row.original.transactionId}</span>
        ),
      },
      {
        accessorKey: 'creditedBy',
        header: 'Credited By',
        cell: ({ row }) => <span className="text-foreground-secondary">{row.original.creditedBy}</span>,
      },
      {
        accessorKey: 'remark',
        header: 'Remark',
        cell: ({ row }) => <span className="text-xs text-foreground-secondary">{row.original.remark}</span>,
      },
    ],
    [],
  );

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Direct Fund Credit"
        subtitle="Post audited ADMIN_DIRECT Fund Wallet credits backed by double-entry ledger journals."
        onRefresh={loadData}
        refreshing={loading}
      />

      <form onSubmit={handleSubmit} className="max-w-[624px] space-y-2">
        <SectionHeader title="Credit Fund To User ID" description="Tagged ADMIN_DIRECT in immutable ledger metadata." />
        <SettingsGroup>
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
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="User ID"
                placeholder="VNT100001 or MFX..."
                value={userCode}
                onChange={(e) => setUserCode(e.target.value)}
                className="font-mono uppercase"
                required
              />
              <Input
                label="Amount (USD)"
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="tabular-nums"
                required
              />
            </div>
            <Input
              label="Audit Remark"
              placeholder="Ticket ref / settlement adjustment justification"
              minLength={2}
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              required
            />
            <div className="flex justify-end">
              <Button type="submit" variant="primary" loading={submitting}>
                <BadgePlus className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                Post Direct Credit
              </Button>
            </div>
          </div>
        </SettingsGroup>
      </form>

      <div className="space-y-2">
        <SectionHeader title="Audited Direct Credit History" />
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
          search={search}
          onSearchChange={(s) => {
            setSearch(s);
            setPage(1);
          }}
          searchPlaceholder="Search User ID or Transaction ID"
          onResetFilters={() => {
            setSearch('');
            setPage(1);
          }}
          onExportCsv={() => triggerAdminExport('/api/v1/admin/finance/direct-credit', { search }, 'csv')}
          onExportXlsx={() => triggerAdminExport('/api/v1/admin/finance/direct-credit', { search }, 'xlsx')}
          onExportPdf={() => triggerAdminExport('/api/v1/admin/finance/direct-credit', { search }, 'pdf')}
          emptyTitle="No direct fund credits"
          emptyDescription="Completed ADMIN_DIRECT adjustments will appear here."
        />
      </div>
    </div>
  );
}
