'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable, Input, PageHeader, SegmentedToggle, Skeleton, StatusChip } from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import {
  mapAdminStatusTone,
  triggerAdminExport,
  type PaginatedResponse,
} from '../../_lib/admin-helpers';

interface AdminRoiRow {
  id: string;
  creditedAt: string;
  userName: string;
  userCode: string;
  amount: string;
  remark: string;
  status: string;
}

function AdminRoiIncomeContent() {
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const [username, setUsername] = useState(searchParams.get('username') || '');
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState<AdminRoiRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [sortBy, setSortBy] = useState('creditedAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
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
      if (username.trim()) qs.set('username', username.trim());
      if (status) qs.set('status', status);
      const res = await apiFetch<PaginatedResponse<AdminRoiRow>>(
        `/api/v1/admin/income/roi?${qs.toString()}`,
      );
      setRows(res.items);
      setTotal(res.total);
    } catch (err) {
      toast({
        title: 'Failed to load ROI ledger',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [page, perPage, sortBy, sortDir, status, toast, username]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  const columns = useMemo<ColumnDef<AdminRoiRow, unknown>[]>(
    () => [
      {
        accessorKey: 'creditedAt',
        header: 'Date',
        cell: ({ row }) => <span className="tabular-nums text-foreground-secondary">{formatDateTime(row.original.creditedAt)}</span>,
      },
      {
        accessorKey: 'userName',
        header: 'Name',
        cell: ({ row }) => <span className="text-foreground">{row.original.userName}</span>,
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
          <div className="text-right font-semibold tabular-nums text-status-success-text" title={formatExact6(row.original.amount)}>
            +{formatUsd(row.original.amount)}
          </div>
        ),
      },
      {
        accessorKey: 'remark',
        header: 'Remark',
        cell: ({ row }) => <span className="text-xs text-foreground-secondary">{row.original.remark}</span>,
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusChip status={row.original.status} tone={mapAdminStatusTone(row.original.status)} />,
      },
    ],
    [],
  );

  const exportParams = { username: username || undefined, status: status || undefined, sortBy, sortDir };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="ROI Income Report"
        subtitle="Platform-wide monthly ROI accruals (filterable by User ID and Completed / Lapsed (LAPS))."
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
        filters={
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Filter by User ID"
              placeholder="Search member ID or name"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setPage(1);
              }}
              className="h-8 w-44 font-mono text-xs"
            />
            <SegmentedToggle
              ariaLabel="Filter ROI status"
              value={status}
              onChange={(val) => {
                setStatus(val);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All' },
                { value: 'completed', label: 'Completed' },
                { value: 'laps', label: 'Lapsed (LAPS)' },
              ]}
            />
          </div>
        }
        onResetFilters={() => {
          setUsername('');
          setStatus('');
          setSortBy('creditedAt');
          setSortDir('desc');
          setPage(1);
        }}
        onExportCsv={() => triggerAdminExport('/api/v1/admin/income/roi', exportParams, 'csv')}
        onExportXlsx={() => triggerAdminExport('/api/v1/admin/income/roi', exportParams, 'xlsx')}
        onExportPdf={() => triggerAdminExport('/api/v1/admin/income/roi', exportParams, 'pdf')}
        emptyTitle="No ROI income records"
        emptyDescription="No rows match the selected filters."
      />
    </div>
  );
}

export default function AdminRoiIncomePage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <AdminRoiIncomeContent />
    </Suspense>
  );
}
