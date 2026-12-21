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

interface AdminSalaryRow {
  id: string;
  creditedAt: string;
  toName: string;
  toUserCode: string;
  amount: string;
  remark: string;
  status: string;
}

function AdminSalaryIncomeContent() {
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const [toUsername, setToUsername] = useState(searchParams.get('to_username') || '');
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState<AdminSalaryRow[]>([]);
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
      if (toUsername.trim()) qs.set('to_username', toUsername.trim());
      if (status) qs.set('status', status);
      const res = await apiFetch<PaginatedResponse<AdminSalaryRow>>(
        `/api/v1/admin/income/salary?${qs.toString()}`,
      );
      setRows(res.items);
      setTotal(res.total);
    } catch (err) {
      toast({
        title: 'Failed to load salary income',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [page, perPage, sortBy, sortDir, status, toUsername, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  const columns = useMemo<ColumnDef<AdminSalaryRow, unknown>[]>(
    () => [
      {
        accessorKey: 'creditedAt',
        header: 'Date',
        cell: ({ row }) => <span className="tabular-nums text-foreground-secondary">{formatDateTime(row.original.creditedAt)}</span>,
      },
      {
        accessorKey: 'toName',
        header: 'To Name',
        cell: ({ row }) => <span className="text-foreground">{row.original.toName}</span>,
      },
      {
        accessorKey: 'toUserCode',
        header: 'To User ID',
        cell: ({ row }) => <span className="font-mono text-xs font-medium text-foreground">{row.original.toUserCode}</span>,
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

  const exportParams = { to_username: toUsername || undefined, status: status || undefined, sortBy, sortDir };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Salary Income Report"
        subtitle="Monthly 30:70 / 70:30 binary leg-balance salary slab payouts."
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
              aria-label="Filter by recipient User ID"
              placeholder="Search member ID or name"
              value={toUsername}
              onChange={(e) => {
                setToUsername(e.target.value);
                setPage(1);
              }}
              className="h-8 w-44 font-mono text-xs"
            />
            <SegmentedToggle
              ariaLabel="Filter salary income status"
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
          setToUsername('');
          setStatus('');
          setSortBy('creditedAt');
          setSortDir('desc');
          setPage(1);
        }}
        onExportCsv={() => triggerAdminExport('/api/v1/admin/income/salary', exportParams, 'csv')}
        onExportXlsx={() => triggerAdminExport('/api/v1/admin/income/salary', exportParams, 'xlsx')}
        onExportPdf={() => triggerAdminExport('/api/v1/admin/income/salary', exportParams, 'pdf')}
        emptyTitle="No salary income records"
        emptyDescription="Zero rows match the current filters."
      />
    </div>
  );
}

export default function AdminSalaryIncomePage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <AdminSalaryIncomeContent />
    </Suspense>
  );
}
