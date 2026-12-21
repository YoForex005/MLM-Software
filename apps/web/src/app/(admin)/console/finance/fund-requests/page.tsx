'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Check, ExternalLink, X } from 'lucide-react';
import {
  Button,
  DataTable,
  Input,
  Modal,
  PageHeader,
  SegmentedToggle,
  StatusChip,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import {
  mapAdminStatusTone,
  triggerAdminExport,
  type PaginatedResponse,
} from '../../_lib/admin-helpers';

interface FundRequestRow {
  id: string;
  createdAt: string;
  actionDate: string | null;
  userName: string;
  userCode: string;
  mobileNo: string;
  amount: string;
  transactionId: string;
  slipUrl: string | null;
  status: string;
  remark: string | null;
}

export default function AdminFundRequestsPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState('pending');
  const [rows, setRows] = useState<FundRequestRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [decisionRow, setDecisionRow] = useState<FundRequestRow | null>(null);
  const [decisionType, setDecisionType] = useState<'approve' | 'reject'>('approve');
  const [remark, setRemark] = useState('');
  const [deciding, setDeciding] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        tab,
        page: String(page),
        perPage: String(perPage),
      });
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<PaginatedResponse<FundRequestRow>>(
        `/api/v1/admin/finance/fund-requests?${qs.toString()}`,
      );
      setRows(res.items);
      setTotal(res.total);
    } catch (err) {
      toast({
        title: 'Failed to load fund requests',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [page, perPage, search, tab, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  const submitDecision = async () => {
    if (!decisionRow) return;
    setDeciding(true);
    try {
      await apiFetch(
        `/api/v1/admin/finance/fund-requests/${encodeURIComponent(decisionRow.id)}/decision`,
        {
          method: 'POST',
          json: {
            decision: decisionType === 'approve' ? 'approved' : 'rejected',
            remark: remark.trim() || undefined,
          },
        },
      );
      toast({
        title: decisionType === 'approve' ? 'Fund request approved' : 'Fund request rejected',
        tone: decisionType === 'approve' ? 'success' : 'warning',
      });
      setDecisionRow(null);
      setRemark('');
      await loadData();
    } catch (err) {
      toast({
        title: 'Decision failed',
        description: err instanceof Error ? err.message : 'Unable to process request.',
        tone: 'danger',
      });
    } finally {
      setDeciding(false);
    }
  };

  const columns = useMemo<ColumnDef<FundRequestRow, unknown>[]>(() => {
    const base: ColumnDef<FundRequestRow, unknown>[] = [
      {
        accessorKey: 'createdAt',
        header: tab === 'history' ? 'Request Date' : 'Date',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
    ];

    if (tab === 'history') {
      base.push({
        accessorKey: 'actionDate',
        header: 'Action Date',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {row.original.actionDate ? formatDateTime(row.original.actionDate) : '—'}
          </span>
        ),
      });
    }

    base.push(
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
        accessorKey: 'mobileNo',
        header: 'Mobile',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">{row.original.mobileNo}</span>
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
      {
        accessorKey: 'transactionId',
        header: 'Transaction ID',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground">{row.original.transactionId}</span>
        ),
      },
      {
        accessorKey: 'slipUrl',
        header: 'Slip',
        cell: ({ row }) =>
          row.original.slipUrl ? (
            <a
              href={row.original.slipUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
            >
              Open Slip
              <ExternalLink className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
            </a>
          ) : (
            <span className="text-xs text-foreground-tertiary">—</span>
          ),
      },
    );

    if (tab === 'history') {
      base.push(
        {
          accessorKey: 'status',
          header: 'Status',
          cell: ({ row }) => (
            <StatusChip status={row.original.status} tone={mapAdminStatusTone(row.original.status)} />
          ),
        },
        {
          accessorKey: 'remark',
          header: 'Remark',
          cell: ({ row }) => (
            <span className="text-xs text-foreground-secondary">{row.original.remark || '—'}</span>
          ),
        },
      );
    } else {
      base.push({
        id: 'actions',
        header: 'Action',
        meta: { align: 'right' },
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setDecisionRow(row.original);
                setDecisionType('approve');
                setRemark('');
              }}
            >
              <Check className="h-3.5 w-3.5 text-status-success-text" strokeWidth={1.5} aria-hidden="true" />
              Approve
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                setDecisionRow(row.original);
                setDecisionType('reject');
                setRemark('');
              }}
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              Reject
            </Button>
          </div>
        ),
      });
    }

    return base;
  }, [tab]);

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Manual Fund Requests"
        subtitle="Review encrypted deposit slips (sharp raster / sandboxed PDF proxy) and credit member Fund Wallets."
        onRefresh={loadData}
        refreshing={loading}
        actions={
          <SegmentedToggle
            ariaLabel="Fund request view"
            value={tab}
            onChange={(val) => {
              setTab(val);
              setPage(1);
            }}
            options={[
              { value: 'pending', label: 'Pending Queue' },
              { value: 'history', label: 'Full History' },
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
        search={search}
        onSearchChange={(s) => {
          setSearch(s);
          setPage(1);
        }}
        searchPlaceholder="Search User ID or Transaction ID"
        onResetFilters={() => {
          setSearch('');
          setPage(1);
        }}
        onExportCsv={() => triggerAdminExport('/api/v1/admin/finance/fund-requests', { tab, search }, 'csv')}
        onExportXlsx={() => triggerAdminExport('/api/v1/admin/finance/fund-requests', { tab, search }, 'xlsx')}
        onExportPdf={() => triggerAdminExport('/api/v1/admin/finance/fund-requests', { tab, search }, 'pdf')}
        emptyTitle={tab === 'pending' ? 'No pending fund requests' : 'No history records'}
        emptyDescription="Submitted manual deposit slips appear here."
      />

      <Modal
        open={Boolean(decisionRow)}
        onClose={() => setDecisionRow(null)}
        title={decisionType === 'approve' ? 'Approve Manual Fund Request' : 'Reject Manual Fund Request'}
        description={
          decisionRow
            ? `${decisionRow.userCode} · Exact amount: ${formatExact6(decisionRow.amount)} USDT`
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setDecisionRow(null)}>
              Cancel
            </Button>
            <Button
              variant={decisionType === 'approve' ? 'primary' : 'danger'}
              size="sm"
              loading={deciding}
              onClick={submitDecision}
            >
              {decisionType === 'approve' ? 'Confirm Approval' : 'Confirm Rejection'}
            </Button>
          </>
        }
      >
        <Input
          label={decisionType === 'reject' ? 'Rejection Remark (recommended)' : 'Approval Remark (optional)'}
          placeholder="Verification note recorded in ledger metadata"
          value={remark}
          onChange={(e) => setRemark(e.target.value)}
        />
      </Modal>
    </div>
  );
}
