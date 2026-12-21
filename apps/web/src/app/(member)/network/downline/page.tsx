'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable, PageHeader, Select } from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import { triggerExportDownload, type PaginatedResponse } from '../../_lib/member-helpers';

interface DownlineRow {
  id: string;
  registeredAt: string;
  userCode: string;
  fullName: string;
  sponsorCode: string;
  sponsorName: string;
  packageAmount: string;
  level: number;
}

export default function TotalDownlinePage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<DownlineRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [sortBy, setSortBy] = useState('registeredAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState('');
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
      if (levelFilter) qs.set('level', levelFilter);
      const res = await apiFetch<PaginatedResponse<DownlineRow>>(
        `/api/v1/member/network/downline?${qs.toString()}`,
      );
      setRows(res.items);
      setTotal(res.total);
    } catch (err) {
      toast({
        title: 'Failed to load total downline',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [levelFilter, page, perPage, search, sortBy, sortDir, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  const columns = useMemo<ColumnDef<DownlineRow, unknown>[]>(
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
        accessorKey: 'sponsorCode',
        header: 'Sponsor ID',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground-secondary">
            {row.original.sponsorCode}
          </span>
        ),
      },
      {
        accessorKey: 'sponsorName',
        header: 'Sponsor Name',
        cell: ({ row }) => <span className="text-foreground-secondary">{row.original.sponsorName}</span>,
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
        accessorKey: 'level',
        header: 'Level',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div className="text-right font-medium tabular-nums text-brand">
            L{row.original.level}
          </div>
        ),
      },
    ],
    [],
  );

  const exportParams = { search, level: levelFilter || undefined, sortBy, sortDir };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Total Downline"
        subtitle="Bounded sponsor unilevel descendants (depths 1–20 via sponsor closure)."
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
        searchPlaceholder="Search by User ID, Name, or Sponsor ID"
        filters={
          <div className="w-36">
            <Select
              aria-label="Filter by sponsor level"
              value={levelFilter}
              onChange={(e) => {
                setLevelFilter(e.target.value);
                setPage(1);
              }}
              className="h-8"
            >
              <option value="">All Levels</option>
              {Array.from({ length: 20 }, (_, i) => i + 1).map((lvl) => (
                <option key={lvl} value={String(lvl)}>
                  Level {lvl}
                </option>
              ))}
            </Select>
          </div>
        }
        onResetFilters={() => {
          setSearch('');
          setLevelFilter('');
          setSortBy('registeredAt');
          setSortDir('desc');
          setPage(1);
        }}
        onExportCsv={() => triggerExportDownload('/api/v1/member/network/downline', exportParams, 'csv')}
        onExportXlsx={() => triggerExportDownload('/api/v1/member/network/downline', exportParams, 'xlsx')}
        onExportPdf={() => triggerExportDownload('/api/v1/member/network/downline', exportParams, 'pdf')}
        emptyTitle="No downline members found"
        emptyDescription="Adjust filters or expand your sponsored network to inspect downline tiers."
      />
    </div>
  );
}
