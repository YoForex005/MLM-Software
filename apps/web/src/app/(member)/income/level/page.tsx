'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable, PageHeader, SegmentedToggle, StatusChip } from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import { mapStatusTone, triggerExportDownload, type PaginatedResponse } from '../../_lib/member-helpers';

interface LevelIncomeRow {
  id: string;
  creditedAt: string;
  fromUserCode: string;
  fromUserName: string;
  level: number;
  amount: string;
  remark: string;
  status: string;
}

export default function LevelIncomePage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<LevelIncomeRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [sortBy, setSortBy] = useState('creditedAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [status, setStatus] = useState('');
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
      if (status) qs.set('status', status);
      const res = await apiFetch<PaginatedResponse<LevelIncomeRow>>(
        `/api/v1/member/income/level?${qs.toString()}`,
      );
      setRows(res.items);
      setTotal(res.total);
    } catch (err) {
      toast({
        title: 'Failed to load level income',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [page, perPage, sortBy, sortDir, status, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  const columns = useMemo<ColumnDef<LevelIncomeRow, unknown>[]>(
    () => [
      {
        accessorKey: 'creditedAt',
        header: 'Date',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {formatDateTime(row.original.creditedAt)}
          </span>
        ),
      },
      {
        accessorKey: 'fromUserCode',
        header: 'From User ID',
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium text-foreground">
            {row.original.fromUserCode}
          </span>
        ),
      },
      {
        accessorKey: 'fromUserName',
        header: 'From User Name',
        cell: ({ row }) => <span className="text-foreground">{row.original.fromUserName}</span>,
      },
      {
        accessorKey: 'level',
        header: 'Level',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div className="text-right font-medium tabular-nums text-brand">
            L{row.original.level}
          </div>
        ),
      },
      {
        accessorKey: 'amount',
        header: 'Amount',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div
            className={`text-right font-semibold tabular-nums ${
              row.original.status.toLowerCase() === 'completed' ? 'text-status-success-text' : 'text-foreground-tertiary'
            }`}
            title={formatExact6(row.original.amount)}
          >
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
        cell: ({ row }) => (
          <StatusChip status={row.original.status} tone={mapStatusTone(row.original.status)} />
        ),
      },
    ],
    [],
  );

  const exportParams = { status: status || undefined, sortBy, sortDir };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Level Income"
        subtitle="Sponsor unilevel override commissions (bounded depth 1–20)."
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
          <SegmentedToggle
            ariaLabel="Filter level income status"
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
        }
        onResetFilters={() => {
          setStatus('');
          setSortBy('creditedAt');
          setSortDir('desc');
          setPage(1);
        }}
        onExportCsv={() => triggerExportDownload('/api/v1/member/income/level', exportParams, 'csv')}
        onExportXlsx={() => triggerExportDownload('/api/v1/member/income/level', exportParams, 'xlsx')}
        onExportPdf={() => triggerExportDownload('/api/v1/member/income/level', exportParams, 'pdf')}
        emptyTitle="No level income records"
        emptyDescription="Configured unilevel override credits will appear here when triggered."
      />
    </div>
  );
}
