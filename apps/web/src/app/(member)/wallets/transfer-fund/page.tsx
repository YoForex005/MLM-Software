'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertCircle, Send, ShieldAlert, UserCheck } from 'lucide-react';
import {
  Button,
  DataTable,
  Input,
  PageHeader,
  SectionHeader,
  SegmentedToggle,
  SettingsGroup,
  SettingsRow,
  StatusChip,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import {
  formatMicrosToExact6,
  isMultipleOfStep,
  mapStatusTone,
  parseDecimalToMicros,
  triggerExportDownload,
} from '../../_lib/member-helpers';

interface FundTransferRow {
  id: string;
  createdAt: string;
  counterpartyCode: string;
  counterpartyName: string;
  amount: string;
  reference: string;
  status: string;
}

interface FundTransferResponse {
  fundWalletBalance: string;
  impersonating?: boolean;
  items: FundTransferRow[];
  total: number;
  page: number;
  perPage: number;
}

export default function TransferFundWalletPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState('sent');
  const [data, setData] = useState<FundTransferResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [search, setSearch] = useState('');

  const [recipientCode, setRecipientCode] = useState('');
  const [maskedName, setMaskedName] = useState<string | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [amount, setAmount] = useState('10');
  const [txnPassword, setTxnPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        direction: tab,
        page: String(page),
        perPage: String(perPage),
      });
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<FundTransferResponse>(
        `/api/v1/member/transfers/fund?${qs.toString()}`,
      );
      setData(res);
    } catch (err) {
      toast({
        title: 'Failed to load fund transfers',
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

  const handleLookup = async () => {
    const code = recipientCode.trim().toUpperCase();
    if (!code) return;
    setLookingUp(true);
    setMaskedName(null);
    setError(undefined);
    try {
      const res = await apiFetch<{ userCode: string; maskedName: string }>(
        `/api/v1/member/transfers/lookup-recipient?userCode=${encodeURIComponent(code)}`,
      );
      setMaskedName(res.maskedName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recipient not found.');
    } finally {
      setLookingUp(false);
    }
  };

  const isImpersonating = Boolean(data?.impersonating);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    const micros = parseDecimalToMicros(amount);
    if (!recipientCode.trim()) {
      setError('Enter a valid recipient User ID.');
      return;
    }
    if (micros === null || micros < 10_000_000n || !isMultipleOfStep(amount, 10n)) {
      setError('Fund Wallet transfers require a minimum of $10.00 in strict $10.00 steps.');
      return;
    }
    if (!txnPassword) {
      setError('Transaction Password is required.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/v1/member/transfers/fund', {
        method: 'POST',
        json: {
          recipient_member_code: recipientCode.trim().toUpperCase(),
          amount: Number(formatMicrosToExact6(micros)),
          transaction_password: txnPassword,
        },
      });
      toast({
        title: 'Fund transfer completed',
        description: `Sent ${formatUsd(amount)} to ${recipientCode.trim().toUpperCase()}.`,
        tone: 'success',
      });
      setRecipientCode('');
      setMaskedName(null);
      setAmount('10');
      setTxnPassword('');
      setPage(1);
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Fund transfer failed.';
      setError(msg);
      toast({ title: 'Transfer failed', description: msg, tone: 'danger' });
    } finally {
      setSubmitting(false);
    }
  };

  const columns = useMemo<ColumnDef<FundTransferRow, unknown>[]>(
    () => [
      {
        accessorKey: 'createdAt',
        header: 'Date',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        accessorKey: 'counterpartyCode',
        header: tab === 'sent' ? 'To User ID' : 'From User ID',
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium text-foreground">
            {row.original.counterpartyCode}
          </span>
        ),
      },
      {
        accessorKey: 'counterpartyName',
        header: tab === 'sent' ? 'Recipient' : 'Sender',
        cell: ({ row }) => <span className="text-foreground">{row.original.counterpartyName}</span>,
      },
      {
        accessorKey: 'amount',
        header: 'Amount',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div
            className={`text-right font-semibold tabular-nums ${
              tab === 'received' ? 'text-status-success-text' : 'text-foreground'
            }`}
            title={formatExact6(row.original.amount)}
          >
            {tab === 'received' ? '+' : '−'}
            {formatUsd(row.original.amount)}
          </div>
        ),
      },
      {
        accessorKey: 'reference',
        header: 'Reference',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground-tertiary">{row.original.reference}</span>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <StatusChip status={row.original.status} tone={mapStatusTone(row.original.status)} />
        ),
      },
    ],
    [tab],
  );

  const exportParams = { direction: tab, search };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Transfer Fund Wallet"
        subtitle="Instant Fund Wallet P2P transfer (min $10, step $10) secured by Transaction Password."
        onRefresh={loadData}
        refreshing={loading}
      />

      {isImpersonating ? (
        <div className="flex items-center gap-2 rounded-md border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-xs text-status-danger-text">
          <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          P2P transfers are blocked during read-only impersonation.
        </div>
      ) : null}

      <div className="max-w-[624px] space-y-2">
        <SectionHeader title="New Fund Transfer" />
        <form onSubmit={handleSubmit}>
          <SettingsGroup>
            <SettingsRow
              label="Available Fund Wallet"
              right={
                <span
                  className="text-sm font-semibold tabular-nums text-foreground"
                  title={formatExact6(data?.fundWalletBalance ?? '0')}
                >
                  {formatUsd(data?.fundWalletBalance ?? '0')}
                </span>
              }
            />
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
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Input
                    label="Recipient User ID"
                    placeholder="VNT100001 or MFX..."
                    value={recipientCode}
                    onChange={(e) => {
                      setRecipientCode(e.target.value);
                      setMaskedName(null);
                    }}
                    className="font-mono uppercase"
                    disabled={isImpersonating || submitting}
                    required
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  loading={lookingUp}
                  disabled={isImpersonating || !recipientCode.trim()}
                  onClick={handleLookup}
                >
                  <UserCheck className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  Lookup
                </Button>
              </div>

              {maskedName ? (
                <div className="rounded-sm border border-status-success-border bg-status-success-bg px-3 py-2 text-xs text-status-success-text">
                  Masked recipient: <strong className="font-semibold">{maskedName}</strong>
                </div>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Amount (USD, step $10)"
                  type="number"
                  min="10"
                  step="10"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="tabular-nums"
                  disabled={isImpersonating || submitting}
                  required
                />
                <Input
                  label="Transaction Password"
                  type="password"
                  autoComplete="off"
                  value={txnPassword}
                  onChange={(e) => setTxnPassword(e.target.value)}
                  disabled={isImpersonating || submitting}
                  required
                />
              </div>

              <div className="flex justify-end">
                <Button type="submit" variant="primary" loading={submitting} disabled={isImpersonating}>
                  <Send className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  Send Fund Transfer
                </Button>
              </div>
            </div>
          </SettingsGroup>
        </form>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionHeader title="Transfer Ledger" />
          <SegmentedToggle
            ariaLabel="Fund transfer direction"
            value={tab}
            onChange={(val) => {
              setTab(val);
              setPage(1);
            }}
            options={[
              { value: 'sent', label: 'Sent' },
              { value: 'received', label: 'Received' },
            ]}
          />
        </div>

        <DataTable
          columns={columns}
          data={data?.items ?? []}
          loading={loading}
          total={data?.total ?? 0}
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
          searchPlaceholder="Search User ID or Reference"
          onResetFilters={() => {
            setSearch('');
            setPage(1);
          }}
          onExportCsv={() => triggerExportDownload('/api/v1/member/transfers/fund', exportParams, 'csv')}
          onExportXlsx={() => triggerExportDownload('/api/v1/member/transfers/fund', exportParams, 'xlsx')}
          onExportPdf={() => triggerExportDownload('/api/v1/member/transfers/fund', exportParams, 'pdf')}
          emptyTitle={tab === 'sent' ? 'No sent fund transfers' : 'No received fund transfers'}
          emptyDescription="Completed Fund Wallet P2P transfers will appear here."
        />
      </div>
    </div>
  );
}
