'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Button, DataTable, Input, PageHeader, StatusChip } from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDate, formatDateTime, formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import {
  mapAdminStatusTone,
  triggerAdminExport,
  type PaginatedResponse,
} from '../../_lib/admin-helpers';

interface CompoundingReportRow {
  id: string;
  transferDate: string;
  periodMonth: string;
  periodEnd: string;
  userCode: string;
  userName: string;
  originalTopup: string;
  roiAvailable: string;
  compoundedAmount: string;
  status: string;
  remark: string;
}

export default function AdminCompoundingReportPage() {
  const { toast } = useToast();
  const [monthInput, setMonthInput] = useState(new Date().toISOString().slice(0, 7));
  const [appliedMonth, setAppliedMonth] = useState('');
  const [rows, setRows] = useState<CompoundingReportRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        perPage: String(perPage),
      });
      if (appliedMonth) qs.set('month', appliedMonth);
      const res = await apiFetch<PaginatedResponse<CompoundingReportRow>>(
        `/api/v1/admin/income/compounding?${qs.toString()}`,
      );
      setRows(res.items);
      setTotal(res.total);
    } catch (err) {
      toast({
        title: 'Failed to load compounding report',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [appliedMonth, page, perPage, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  const columns = useMemo<ColumnDef<CompoundingReportRow, unknown>[]>(
    () => [
      {
        accessorKey: 'transferDate',
        header: 'Transfer Date',
        cell: ({ row }) => <span className="tabular-nums text-foreground-secondary">{formatDateTime(row.original.transferDate)}</span>,
      },
      {
        accessorKey: 'periodMonth',
        header: 'Period Month',
        cell: ({ row }) => <span className="font-mono text-xs tabular-nums text-foreground">{row.original.periodMonth}</span>,
      },
      {
        accessorKey: 'periodEnd',
        header: 'Period End',
        cell: ({ row }) => <span className="tabular-nums text-foreground-secondary">{formatDate(row.original.periodEnd)}</span>,
      },
      {
        accessorKey: 'userCode',
        header: 'User ID',
        cell: ({ row }) => <span className="font-mono text-xs font-medium text-foreground">{row.original.userCode}</span>,
      },
      {
        accessorKey: 'userName',
        header: 'Name',
        cell: ({ row }) => <span className="text-foreground">{row.original.userName}</span>,
      },
      {
        accessorKey: 'originalTopup',
        header: 'Original Topup',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div className="text-right tabular-nums text-foreground-secondary" title={formatExact6(row.original.originalTopup)}>
            {formatUsd(row.original.originalTopup)}
          </div>
        ),
      },
      {
        accessorKey: 'roiAvailable',
        header: 'ROI Available',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div className="text-right tabular-nums text-foreground-secondary" title={formatExact6(row.original.roiAvailable)}>
            {formatUsd(row.original.roiAvailable)}
          </div>
        ),
      },
      {
        accessorKey: 'compoundedAmount',
        header: 'Compounded Amount',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div className="text-right font-semibold tabular-nums text-brand" title={formatExact6(row.original.compoundedAmount)}>
            {formatUsd(row.original.compoundedAmount)}
          </div>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusChip status={row.original.status} tone={mapAdminStatusTone(row.original.status)} />,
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
        title="ROI Compounding Report"
        subtitle="Member 5-day post-ROI compounding allocations filtered by UTC period month."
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
        filters={
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="month"
              aria-label="Period month"
              value={monthInput}
              onChange={(e) => setMonthInput(e.target.value)}
              className="h-8 w-44 font-mono text-xs"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setAppliedMonth(monthInput);
                setPage(1);
              }}
            >
              Apply Month
            </Button>
          </div>
        }
        onResetFilters={() => {
          setAppliedMonth('');
          setPage(1);
        }}
        onExportCsv={() =>
          triggerAdminExport('/api/v1/admin/income/compounding', { month: appliedMonth || undefined }, 'csv')
        }
        onExportXlsx={() =>
          triggerAdminExport('/api/v1/admin/income/compounding', { month: appliedMonth || undefined }, 'xlsx')
        }
        onExportPdf={() =>
          triggerAdminExport('/api/v1/admin/income/compounding', { month: appliedMonth || undefined }, 'pdf')
        }
        emptyTitle="No compounding transfers"
        emptyDescription="ROI compounding requests appear here for the selected month."
      />
    </div>
  );
}
