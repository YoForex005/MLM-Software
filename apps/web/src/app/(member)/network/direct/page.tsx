'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable, PageHeader } from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import { triggerExportDownload, type PaginatedResponse } from '../../_lib/member-helpers';

interface DirectMemberRow {
  id: string;
  registeredAt: string;
  userCode: string;
  fullName: string;
  packageAmount: string;
  activatedAt: string | null;
}

export default function DirectTeamPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<DirectMemberRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [sortBy, setSortBy] = useState('registeredAt');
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
      const res = await apiFetch<PaginatedResponse<DirectMemberRow>>(
        `/api/v1/member/network/direct?${qs.toString()}`,
      );
      setRows(res.items);
      setTotal(res.total);
    } catch (err) {
      toast({
        title: 'Failed to load direct team',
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

  const columns = useMemo<ColumnDef<DirectMemberRow, unknown>[]>(
    () => [
      {
        accessorKey: 'registeredAt',
        header: 'Reg. Date',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {formatDateTime(row.original.registeredAt)}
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
        accessorKey: 'fullName',
        header: 'User Name',
        cell: ({ row }) => <span className="text-foreground">{row.original.fullName}</span>,
      },
      {
        accessorKey: 'packageAmount',
        header: 'Package',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div
            className="text-right font-semibold tabular-nums text-foreground"
            title={formatExact6(row.original.packageAmount)}
          >
            {formatUsd(row.original.packageAmount)}
          </div>
        ),
      },
      {
        accessorKey: 'activatedAt',
        header: 'Active Date',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {row.original.activatedAt ? formatDateTime(row.original.activatedAt) : 'Inactive'}
          </span>
        ),
      },
    ],
    [],
  );

  const exportParams = { search, sortBy, sortDir };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Direct Team"
        subtitle="Members directly sponsored under your member code."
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
        searchPlaceholder="Search by User ID or Name"
        onResetFilters={() => {
          setSearch('');
          setSortBy('registeredAt');
          setSortDir('desc');
          setPage(1);
        }}
        onExportCsv={() => triggerExportDownload('/api/v1/member/network/direct', exportParams, 'csv')}
        onExportXlsx={() => triggerExportDownload('/api/v1/member/network/direct', exportParams, 'xlsx')}
        onExportPdf={() => triggerExportDownload('/api/v1/member/network/direct', exportParams, 'pdf')}
        emptyTitle="No direct referrals yet"
        emptyDescription="Share your referral link from the dashboard to grow your direct team."
      />
    </div>
  );
}
