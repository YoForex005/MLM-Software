'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { ExternalLink } from 'lucide-react';
import { DataTable, PageHeader, Select, StatusChip } from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd, truncateHash } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import {
  mapAdminStatusTone,
  triggerAdminExport,
  type PaginatedResponse,
} from '../../_lib/admin-helpers';

interface AdminUsdtDepositRow {
  id: string;
  requestedAt: string;
  userName: string;
  userCode: string;
  amountUsd: string;
  walletProvider: string;
  tokenHint: string;
  txHash: string | null;
  confirmedAt: string | null;
  ledgerEntryId: string | null;
  status: string;
  mismatchDetail: string | null;
}

export default function AdminUsdtDepositsPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<AdminUsdtDepositRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        perPage: String(perPage),
      });
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter) qs.set('status', statusFilter);
      const res = await apiFetch<PaginatedResponse<AdminUsdtDepositRow>>(
        `/api/v1/admin/finance/usdt-deposits?${qs.toString()}`,
      );
      setRows(res.items);
      setTotal(res.total);
    } catch (err) {
      toast({
        title: 'Failed to load USDT deposits',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [page, perPage, search, statusFilter, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  const columns = useMemo<ColumnDef<AdminUsdtDepositRow, unknown>[]>(
    () => [
      {
        accessorKey: 'requestedAt',
        header: 'Requested',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {formatDateTime(row.original.requestedAt)}
          </span>
        ),
      },
      {
        accessorKey: 'userName',
        header: 'Name',
        cell: ({ row }) => <span className="text-foreground">{row.original.userName}</span>,
      },
      {
        accessorKey: 'userCode',
        header: 'User ID',
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium text-foreground">{row.original.userCode}</span>
        ),
      },
      {
        accessorKey: 'amountUsd',
        header: 'Amount USD',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div
            className="text-right font-semibold tabular-nums text-foreground"
            title={formatExact6(row.original.amountUsd)}
          >
            {formatUsd(row.original.amountUsd)}
          </div>
        ),
      },
      {
        accessorKey: 'walletProvider',
        header: 'Wallet',
        cell: ({ row }) => (
          <span className="capitalize text-foreground-secondary">{row.original.walletProvider}</span>
        ),
      },
      {
        accessorKey: 'tokenHint',
        header: 'Token Hint',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground-tertiary">{row.original.tokenHint || 'USDT BEP20'}</span>
        ),
      },
      {
        accessorKey: 'txHash',
        header: 'Transaction Hash',
        cell: ({ row }) =>
          row.original.txHash ? (
            <a
              href={`https://bscscan.com/tx/${encodeURIComponent(row.original.txHash)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-xs text-brand hover:underline"
            >
              {truncateHash(row.original.txHash)}
              <ExternalLink className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
            </a>
          ) : (
            <span className="text-xs text-foreground-tertiary">—</span>
          ),
      },
      {
        accessorKey: 'confirmedAt',
        header: 'Confirmed',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {row.original.confirmedAt ? formatDateTime(row.original.confirmedAt) : '—'}
          </span>
        ),
      },
      {
        accessorKey: 'ledgerEntryId',
        header: 'Ledger Entry',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground-tertiary">
            {row.original.ledgerEntryId ? truncateHash(row.original.ledgerEntryId) : '—'}
          </span>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <StatusChip status={row.original.status} tone={mapAdminStatusTone(row.original.status)} />
            {row.original.mismatchDetail ? (
              <p className="text-[11px] text-status-warning-text">{row.original.mismatchDetail}</p>
            ) : null}
          </div>
        ),
      },
    ],
    [],
  );

  const exportParams = { search: search || undefined, status: statusFilter || undefined };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Automated USDT BEP20 Deposits"
        subtitle="BIP-44 xpub static deposit intents verified against BSC finalized blocks (18-dp raw wei)."
        onRefresh={loadData}
        refreshing={loading}
      />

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
        searchPlaceholder="Search User ID or TX Hash"
        filters={
          <div className="w-40">
            <Select
              aria-label="Filter status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 text-xs"
            >
              <option value="">All Statuses</option>
              <option value="created">Created</option>
              <option value="opened">Opened</option>
              <option value="tx_submitted">TX Submitted</option>
              <option value="confirmed">Confirmed</option>
              <option value="credited">Credited</option>
              <option value="failed">Failed</option>
              <option value="expired">Expired</option>
              <option value="rejected">Rejected</option>
            </Select>
          </div>
        }
        onResetFilters={() => {
          setSearch('');
          setStatusFilter('');
          setPage(1);
        }}
        onExportCsv={() => triggerAdminExport('/api/v1/admin/finance/usdt-deposits', exportParams, 'csv')}
        onExportXlsx={() => triggerAdminExport('/api/v1/admin/finance/usdt-deposits', exportParams, 'xlsx')}
        onExportPdf={() => triggerAdminExport('/api/v1/admin/finance/usdt-deposits', exportParams, 'pdf')}
        emptyTitle="No USDT deposit intents"
        emptyDescription="Member BIP-44 deposit intents and on-chain transfer matches appear here."
      />
    </div>
  );
}
