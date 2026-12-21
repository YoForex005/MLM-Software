'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertCircle, Zap } from 'lucide-react';
import {
  Button,
  DataTable,
  Input,
  PageHeader,
  SectionHeader,
  Select,
  SettingsGroup,
  StatusChip,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import {
  isValidStepDollars,
  parseDecimalToMicros,
  triggerAdminExport,
} from '../../_lib/admin-helpers';

interface AdminTopupRow {
  id: string;
  createdAt: string;
  userName: string;
  userCode: string;
  email: string;
  planType: string;
  amount: string;
  byAdmin: string;
  remark: string;
}

interface PendingTopupRow {
  id: string;
  createdAt: string;
  userName: string;
  userCode: string;
  paymentType: string;
  amount: string;
  addressOrRemark: string;
  status: string;
}

interface AdminTopupsResponse {
  recentAdminTopups: AdminTopupRow[];
  pendingTopups: PendingTopupRow[];
  totalRecent: number;
}

export default function AdminTopupsPage() {
  const { toast } = useToast();
  const [data, setData] = useState<AdminTopupsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [userCode, setUserCode] = useState('');
  const [planType, setPlanType] = useState<'investment' | 'zero'>('investment');
  const [amount, setAmount] = useState('100');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<AdminTopupsResponse>('/api/v1/admin/finance/topups');
      setData(res);
    } catch (err) {
      toast({
        title: 'Failed to load topups',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    if (!userCode.trim()) {
      setError('Enter a valid member User ID.');
      return;
    }
    const micros = parseDecimalToMicros(amount);
    if (planType === 'investment') {
      if (micros === null || micros < 100_000_000n || !isValidStepDollars(amount, 100n)) {
        setError('Investment topups require min $100.00 in strict $100.00 multiples.');
        return;
      }
    } else if (micros === null || micros < 0n) {
      setError('Amount cannot be negative.');
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch('/api/v1/admin/finance/topups', {
        method: 'POST',
        json: {
          member_code: userCode.trim().toUpperCase(),
          plan_type: planType,
          amount: Number(amount.trim()),
        },
      });
      toast({
        title: 'Direct topup executed',
        description: `${planType} topup posted for ${userCode.trim().toUpperCase()}.`,
        tone: 'success',
      });
      setUserCode('');
      setAmount(planType === 'investment' ? '100' : '0');
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Topup failed.';
      setError(msg);
      toast({ title: 'Topup failed', description: msg, tone: 'danger' });
    } finally {
      setSubmitting(false);
    }
  };

  const recentColumns = useMemo<ColumnDef<AdminTopupRow, unknown>[]>(
    () => [
      {
        accessorKey: 'createdAt',
        header: 'Date',
        cell: ({ row }) => <span className="tabular-nums text-foreground-secondary">{formatDateTime(row.original.createdAt)}</span>,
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
        accessorKey: 'email',
        header: 'Email',
        cell: ({ row }) => <span className="text-foreground-secondary">{row.original.email}</span>,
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
          <div className="text-right font-semibold tabular-nums text-foreground" title={formatExact6(row.original.amount)}>
            {formatUsd(row.original.amount)}
          </div>
        ),
      },
      {
        accessorKey: 'byAdmin',
        header: 'By Admin',
        cell: ({ row }) => <span className="text-foreground-secondary">{row.original.byAdmin}</span>,
      },
      {
        accessorKey: 'remark',
        header: 'Remark',
        cell: ({ row }) => <span className="text-xs text-foreground-tertiary">{row.original.remark || '—'}</span>,
      },
    ],
    [],
  );

  const pendingColumns = useMemo<ColumnDef<PendingTopupRow, unknown>[]>(
    () => [
      {
        accessorKey: 'createdAt',
        header: 'Date',
        cell: ({ row }) => <span className="tabular-nums text-foreground-secondary">{formatDateTime(row.original.createdAt)}</span>,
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
        accessorKey: 'paymentType',
        header: 'Payment Type',
        cell: ({ row }) => <span className="text-foreground-secondary">{row.original.paymentType}</span>,
      },
      {
        accessorKey: 'amount',
        header: 'Amount',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div className="text-right font-semibold tabular-nums text-foreground" title={formatExact6(row.original.amount)}>
            {formatUsd(row.original.amount)}
          </div>
        ),
      },
      {
        accessorKey: 'addressOrRemark',
        header: 'Address / Remark',
        cell: ({ row }) => <span className="font-mono text-xs text-foreground-tertiary">{row.original.addressOrRemark || '—'}</span>,
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusChip status={row.original.status} tone="warning" />,
      },
    ],
    [],
  );

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Admin Topups & Activations"
        subtitle="Execute direct Investment or Zero topups and inspect pending activation requests."
        onRefresh={loadData}
        refreshing={loading}
      />

      <form onSubmit={handleSubmit} className="max-w-[720px] space-y-2">
        <SectionHeader title="Add Direct Topup" />
        <SettingsGroup>
          <div className="space-y-4 p-4">
            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-sm border border-status-danger-border bg-status-danger-bg px-3 py-2.5 text-[12.5px] leading-[1.45] text-status-danger-text"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>{error}</span>
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-3">
              <Input
                label="User ID"
                placeholder="VNT100001 or MFX..."
                value={userCode}
                onChange={(e) => setUserCode(e.target.value)}
                className="font-mono uppercase"
                required
              />
              <Select
                label="Plan Type"
                value={planType}
                onChange={(e) => {
                  const next = e.target.value === 'zero' ? 'zero' : 'investment';
                  setPlanType(next);
                  setAmount(next === 'zero' ? '0' : '100');
                }}
              >
                <option value="investment">Investment</option>
                <option value="zero">Zero</option>
              </Select>
              <Input
                label="Amount (USD)"
                type="number"
                min={planType === 'investment' ? '100' : '0'}
                step={planType === 'investment' ? '100' : '1'}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="tabular-nums"
                required
              />
            </div>
          </div>
          <div className="flex justify-end border-t border-border-subtle px-4 py-3">
            <Button type="submit" variant="primary" loading={submitting}>
              <Zap className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              Add Direct Topup
            </Button>
          </div>
        </SettingsGroup>
      </form>

      <div className="space-y-2">
        <SectionHeader title="Recent Admin Direct Topups" />
        <DataTable
          columns={recentColumns}
          data={data?.recentAdminTopups ?? []}
          loading={loading}
          total={data?.totalRecent ?? 0}
          onExportCsv={() => triggerAdminExport('/api/v1/admin/finance/topups', { table: 'recent' }, 'csv')}
          onExportXlsx={() => triggerAdminExport('/api/v1/admin/finance/topups', { table: 'recent' }, 'xlsx')}
          onExportPdf={() => triggerAdminExport('/api/v1/admin/finance/topups', { table: 'recent' }, 'pdf')}
          emptyTitle="No direct admin topups"
          emptyDescription="Direct activations performed by operators appear here."
        />
      </div>

      <div className="space-y-2">
        <SectionHeader title="Pending Topup Requests" />
        <DataTable
          columns={pendingColumns}
          data={data?.pendingTopups ?? []}
          loading={loading}
          total={data?.pendingTopups.length ?? 0}
          onExportCsv={() => triggerAdminExport('/api/v1/admin/finance/topups', { table: 'pending' }, 'csv')}
          onExportXlsx={() => triggerAdminExport('/api/v1/admin/finance/topups', { table: 'pending' }, 'xlsx')}
          onExportPdf={() => triggerAdminExport('/api/v1/admin/finance/topups', { table: 'pending' }, 'pdf')}
          emptyTitle="No pending topup requests"
          emptyDescription="All member topup requests are clear."
        />
      </div>
    </div>
  );
}
