'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { ColumnDef } from '@tanstack/react-table';
import { Eye } from 'lucide-react';
import {
  Button,
  DataTable,
  Input,
  PageHeader,
  SegmentedToggle,
  Select,
  Skeleton,
  StatusChip,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import {
  mapAdminStatusTone,
  triggerAdminExport,
  type PaginatedResponse,
} from '../_lib/admin-helpers';

interface AdminMemberRow {
  userCode: string;
  fullName: string;
  sponsorCode: string | null;
  mobileNo: string;
  email: string;
  joinedAt: string;
  totalTopup: string;
  status: string;
}

function AdminMembersContent() {
  const searchParams = useSearchParams();
  const tabParam = searchParams.get('tab') || 'all';
  const { toast } = useToast();

  const [tab, setTab] = useState(tabParam);
  const [rows, setRows] = useState<AdminMemberRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [sortBy, setSortBy] = useState('joinedAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [search, setSearch] = useState('');
  const [sponsorFilter, setSponsorFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    queueMicrotask(() => {
      setTab(tabParam);
      setPage(1);
    });
  }, [tabParam]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        tab,
        page: String(page),
        perPage: String(perPage),
        sortBy,
        sortDir,
      });
      if (search.trim()) qs.set('search', search.trim());
      if (sponsorFilter.trim()) qs.set('sponsor', sponsorFilter.trim());
      if (statusFilter) qs.set('status', statusFilter);
      const res = await apiFetch<PaginatedResponse<AdminMemberRow>>(
        `/api/v1/admin/members?${qs.toString()}`,
      );
      setRows(res.items);
      setTotal(res.total);
    } catch (err) {
      toast({
        title: 'Failed to load members',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [page, perPage, search, sortBy, sortDir, sponsorFilter, statusFilter, tab, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  const columns = useMemo<ColumnDef<AdminMemberRow, unknown>[]>(
    () => [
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
        header: 'Name',
        cell: ({ row }) => <span className="text-foreground">{row.original.fullName}</span>,
      },
      {
        accessorKey: 'sponsorCode',
        header: 'Sponsor',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground-secondary">
            {row.original.sponsorCode || '—'}
          </span>
        ),
      },
      {
        accessorKey: 'mobileNo',
        header: 'Mobile',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {row.original.mobileNo || '—'}
          </span>
        ),
      },
      {
        accessorKey: 'email',
        header: 'Email',
        cell: ({ row }) => <span className="text-foreground-secondary">{row.original.email}</span>,
      },
      {
        accessorKey: 'joinedAt',
        header: 'Joining',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {formatDateTime(row.original.joinedAt)}
          </span>
        ),
      },
      {
        accessorKey: 'totalTopup',
        header: 'Total Topup',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div
            className="text-right font-semibold tabular-nums text-foreground"
            title={formatExact6(row.original.totalTopup)}
          >
            {formatUsd(row.original.totalTopup)}
          </div>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <StatusChip status={row.original.status} tone={mapAdminStatusTone(row.original.status)} />
        ),
      },
      {
        id: 'actions',
        header: 'Action',
        meta: { align: 'right' },
        cell: ({ row }) => (
          <div className="text-right">
            <Link href={`/console/members/${encodeURIComponent(row.original.userCode)}`}>
              <Button variant="secondary" size="sm">
                <Eye className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                View Profile
              </Button>
            </Link>
          </div>
        ),
      },
    ],
    [],
  );

  const exportParams = {
    tab,
    search: search || undefined,
    sponsor: sponsorFilter || undefined,
    status: statusFilter || undefined,
    sortBy,
    sortDir,
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Member Directory"
        subtitle="Filter, inspect, audit, and export VNT and migrated MFX member accounts."
        onRefresh={loadData}
        refreshing={loading}
        actions={
          <SegmentedToggle
            ariaLabel="Member directory segment"
            value={tab}
            onChange={(val) => {
              setTab(val);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All' },
              { value: 'today', label: 'Today Joining' },
              { value: 'active', label: 'Active' },
              { value: 'inactive', label: 'Inactive' },
            ]}
          />
        }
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
        searchPlaceholder="Search User ID, Name, Email, Mobile"
        filters={
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Filter by Sponsor ID"
              placeholder="Sponsor ID"
              value={sponsorFilter}
              onChange={(e) => {
                setSponsorFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 w-32 font-mono text-xs"
            />
            <div className="w-40">
              <Select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="h-8 text-xs"
              >
                <option value="">All Statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="blocked">Blocked</option>
                <option value="pending_setup">Pending Setup</option>
              </Select>
            </div>
          </div>
        }
        onResetFilters={() => {
          setSearch('');
          setSponsorFilter('');
          setStatusFilter('');
          setSortBy('joinedAt');
          setSortDir('desc');
          setPage(1);
        }}
        onExportCsv={() => triggerAdminExport('/api/v1/admin/members', exportParams, 'csv')}
        onExportXlsx={() => triggerAdminExport('/api/v1/admin/members', exportParams, 'xlsx')}
        onExportPdf={() => triggerAdminExport('/api/v1/admin/members', exportParams, 'pdf')}
        emptyTitle="No matching members"
        emptyDescription="Broaden your search or reset active directory filters."
      />
    </div>
  );
}

export default function AdminMembersPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <AdminMembersContent />
    </Suspense>
  );
}
