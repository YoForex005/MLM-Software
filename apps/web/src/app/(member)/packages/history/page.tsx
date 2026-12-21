'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable, PageHeader, StatusChip } from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import { triggerExportDownload, type PaginatedResponse } from '../../_lib/member-helpers';

interface TopupHistoryRow {
  id: string;
  createdAt: string;
  userCode: string;
  userName: string;
  amount: string;
  planType: string;
}

export default function ActivationHistoryPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<TopupHistoryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        perPage: String(perPage),
        sortBy,
        sortDir,
      });
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<PaginatedResponse<TopupHistoryRow>>(
        `/api/v1/member/topups?${qs.toString()}`,
      );
      setRows(res.items);
      setTotal(res.total);
    } catch (err) {
      toast({
        title: 'Failed to load activation history',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [page, perPage, search, sortBy, sortDir, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  const columns = useMemo<ColumnDef<TopupHistoryRow, unknown>[]>(
    () => [
      {
        accessorKey: 'createdAt',
        header: 'Date',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        accessorKey: 'userCode',
        header: 'User ID',
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium text-foreground">
            {row.original.userCode}
          </span>
        ),
      },
      {
        accessorKey: 'userName',
        header: 'User Name',
        cell: ({ row }) => <span className="text-foreground">{row.original.userName}</span>,
      },
      {
        accessorKey: 'planType',
        header: 'Plan Type',
        cell: ({ row }) => (
          <StatusChip
            status={row.original.planType}
            label={row.original.planType.toLowerCase() === 'zero' ? 'Zero' : 'Investment'}
            tone={row.original.planType.toLowerCase() === 'zero' ? 'neutral' : 'brand'}
          />
        ),
      },
      {
        accessorKey: 'amount',
        header: 'Amount',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div
            className="text-right font-semibold tabular-nums text-foreground"
            title={formatExact6(row.original.amount)}
          >
            {formatUsd(row.original.amount)}
          </div>
        ),
      },
    ],
    [],
  );

  const exportParams = { search, sortBy, sortDir };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Activation History"
        subtitle="Audit trail of self and cross-member package activations funded from your wallet."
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
        sortBy={sortBy}
        sortDir={sortDir}
        onSortChange={(col, dir) => {
          setSortBy(col);
          setSortDir(dir);
        }}
        search={search}
        onSearchChange={(s) => {
          setSearch(s);
          setPage(1);
        }}
        searchPlaceholder="Search User ID or Name"
        onResetFilters={() => {
          setSearch('');
          setSortBy('createdAt');
          setSortDir('desc');
          setPage(1);
        }}
        onExportCsv={() => triggerExportDownload('/api/v1/member/topups', exportParams, 'csv')}
        onExportXlsx={() => triggerExportDownload('/api/v1/member/topups', exportParams, 'xlsx')}
        onExportPdf={() => triggerExportDownload('/api/v1/member/topups', exportParams, 'pdf')}
        emptyTitle="No activations yet"
        emptyDescription="Completed package activations will appear here."
      />
    </div>
  );
}
