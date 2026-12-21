'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Eye } from 'lucide-react';
import {
  Button,
  DataTable,
  Drawer,
  PageHeader,
  SegmentedToggle,
  Select,
  Skeleton,
  StatusChip,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import { triggerExportDownload, type PaginatedResponse } from '../../_lib/member-helpers';

interface MonthlyBusinessRow {
  periodMonth: string; // e.g. '2026-12'
  label: string;
  leftBusiness: string;
  rightBusiness: string;
}

interface MonthlyDetailRow {
  id: string;
  side: 'left' | 'right';
  userCode: string;
  fullName: string;
  purchaseDate: string;
  amount: string;
}

const MONTH_OPTIONS = [
  { value: '', label: 'All Months' },
  { value: '01', label: 'January' },
  { value: '02', label: 'February' },
  { value: '03', label: 'March' },
  { value: '04', label: 'April' },
  { value: '05', label: 'May' },
  { value: '06', label: 'June' },
  { value: '07', label: 'July' },
  { value: '08', label: 'August' },
  { value: '09', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
];

export default function MonthlyBusinessPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<MonthlyBusinessRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [side, setSide] = useState('both');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [loading, setLoading] = useState(true);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedPeriod, setSelectedPeriod] = useState<MonthlyBusinessRow | null>(null);
  const [details, setDetails] = useState<MonthlyDetailRow[]>([]);
  const [detailsLoading, setDetailsLoading] = useState(false);

  const years = useMemo(() => {
    const current = new Date().getUTCFullYear();
    return ['', String(current), String(current - 1), String(current - 2), String(current - 3)];
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        perPage: String(perPage),
        side,
      });
      if (month) qs.set('month', month);
      if (year) qs.set('year', year);
      const res = await apiFetch<PaginatedResponse<MonthlyBusinessRow>>(
        `/api/v1/member/network/monthly-business?${qs.toString()}`,
      );
      setRows(res.items);
      setTotal(res.total);
    } catch (err) {
      toast({
        title: 'Failed to load monthly business',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [month, page, perPage, side, toast, year]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  const openDetails = useCallback(
    async (record: MonthlyBusinessRow) => {
      setSelectedPeriod(record);
      setDrawerOpen(true);
      setDetailsLoading(true);
      setDetails([]);
      try {
        const qs = new URLSearchParams({ period: record.periodMonth, side });
        const res = await apiFetch<{ items: MonthlyDetailRow[] }>(
          `/api/v1/member/network/monthly-business/details?${qs.toString()}`,
        );
        setDetails(res.items);
      } catch (err) {
        toast({
          title: 'Failed to load period breakdown',
          description: err instanceof Error ? err.message : 'Please try again.',
          tone: 'danger',
        });
      } finally {
        setDetailsLoading(false);
      }
    },
    [side, toast],
  );

  const columns = useMemo<ColumnDef<MonthlyBusinessRow, unknown>[]>(
    () => [
      {
        accessorKey: 'label',
        header: 'Month & Year',
        cell: ({ row }) => (
          <span className="font-medium tabular-nums text-foreground">
            {row.original.label || row.original.periodMonth}
          </span>
        ),
      },
      {
        accessorKey: 'leftBusiness',
        header: 'Left Business',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div
            className="text-right font-semibold tabular-nums text-foreground"
            title={formatExact6(row.original.leftBusiness)}
          >
            {formatUsd(row.original.leftBusiness)}
          </div>
        ),
      },
      {
        accessorKey: 'rightBusiness',
        header: 'Right Business',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div
            className="text-right font-semibold tabular-nums text-foreground"
            title={formatExact6(row.original.rightBusiness)}
          >
            {formatUsd(row.original.rightBusiness)}
          </div>
        ),
      },
      {
        id: 'actions',
        header: 'Details',
        meta: { align: 'right' },
        cell: ({ row }) => (
          <div className="text-right">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => openDetails(row.original)}
            >
              <Eye className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              Details
            </Button>
          </div>
        ),
      },
    ],
    [openDetails],
  );

  const exportParams = { side, month: month || undefined, year: year || undefined };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Monthly Business"
        subtitle="Binary leg volume aggregated from finalized activation events (30:70 salary qualification)."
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
            <SegmentedToggle
              ariaLabel="Filter binary leg side"
              value={side}
              onChange={(val) => {
                setSide(val);
                setPage(1);
              }}
              options={[
                { value: 'both', label: 'Both' },
                { value: 'left', label: 'Left' },
                { value: 'right', label: 'Right' },
              ]}
            />
            <div className="w-36">
              <Select
                aria-label="Filter month"
                value={month}
                onChange={(e) => {
                  setMonth(e.target.value);
                  setPage(1);
                }}
                className="h-8"
              >
                {MONTH_OPTIONS.map((m) => (
                  <option key={m.value || 'all'} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="w-28">
              <Select
                aria-label="Filter year"
                value={year}
                onChange={(e) => {
                  setYear(e.target.value);
                  setPage(1);
                }}
                className="h-8"
              >
                {years.map((y) => (
                  <option key={y || 'all'} value={y}>
                    {y || 'All Years'}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        }
        onResetFilters={() => {
          setSide('both');
          setMonth('');
          setYear('');
          setPage(1);
        }}
        onExportCsv={() => triggerExportDownload('/api/v1/member/network/monthly-business', exportParams, 'csv')}
        onExportXlsx={() => triggerExportDownload('/api/v1/member/network/monthly-business', exportParams, 'xlsx')}
        onExportPdf={() => triggerExportDownload('/api/v1/member/network/monthly-business', exportParams, 'pdf')}
        emptyTitle="No monthly business records"
        emptyDescription="Activated binary leg volume will appear here once processed."
      />

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={`Business Details — ${selectedPeriod?.label || selectedPeriod?.periodMonth || ''}`}
        description={`Contributing activations for side: ${side.toUpperCase()}`}
      >
        {detailsLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton key={idx} className="h-10 w-full" />
            ))}
          </div>
        ) : details.length === 0 ? (
          <p className="text-sm text-foreground-tertiary">No contributing activation events found for this filter.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-border-default text-xs font-semibold text-foreground">
                  <th className="py-2 pr-3">Side</th>
                  <th className="py-2 pr-3">User ID</th>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Purchase Date</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {details.map((item) => (
                  <tr key={item.id} className="border-b border-border-subtle last:border-b-0">
                    <td className="py-3 pr-3">
                      <StatusChip
                        status={item.side.toUpperCase()}
                        tone={item.side === 'left' ? 'info' : 'brand'}
                      />
                    </td>
                    <td className="py-3 pr-3 font-mono text-xs text-foreground">{item.userCode}</td>
                    <td className="py-3 pr-3 text-foreground">{item.fullName}</td>
                    <td className="py-3 pr-3 tabular-nums text-foreground-secondary">
                      {formatDateTime(item.purchaseDate)}
                    </td>
                    <td
                      className="py-3 text-right font-semibold tabular-nums text-foreground"
                      title={formatExact6(item.amount)}
                    >
                      {formatUsd(item.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Drawer>
    </div>
  );
}
