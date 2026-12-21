'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertCircle, Clock, Mail, Send, ShieldAlert, UserCheck } from 'lucide-react';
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
  mapStatusTone,
  parseDecimalToMicros,
  triggerExportDownload,
} from '../../_lib/member-helpers';

interface IncomeTransferRow {
  id: string;
  createdAt: string;
  counterpartyCode: string;
  counterpartyName: string;
  amount: string;
  balanceAfterTransfer?: string | null;
  reference: string;
  status: string;
}

interface IncomeTransferResponse {
  workingWalletBalance: string;
  impersonating?: boolean;
  items: IncomeTransferRow[];
  total: number;
  page: number;
  perPage: number;
}

export default function TransferIncomeWalletPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState('sent');
  const [data, setData] = useState<IncomeTransferResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [search, setSearch] = useState('');

  const [recipientCode, setRecipientCode] = useState('');
  const [maskedName, setMaskedName] = useState<string | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [amount, setAmount] = useState('');
  const [otp, setOtp] = useState('');
  const [requestingOtp, setRequestingOtp] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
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
      const res = await apiFetch<IncomeTransferResponse>(
        `/api/v1/member/transfers/income?${qs.toString()}`,
      );
      setData(res);
    } catch (err) {
      toast({
        title: 'Failed to load income transfers',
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

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendCooldown]);

  const isImpersonating = Boolean(data?.impersonating);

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

  const handleRequestOtp = async () => {
    setError(undefined);
    const micros = parseDecimalToMicros(amount);
    if (!recipientCode.trim()) {
      setError('Enter a recipient User ID before requesting Email OTP.');
      return;
    }
    if (micros === null || micros < 10_000n || micros > 10_000_000_000_000n) {
      setError('Amount must be between $0.01 and $10,000,000.00.');
      return;
    }
    setRequestingOtp(true);
    try {
      await apiFetch('/api/v1/member/transfers/income/request-otp', {
        method: 'POST',
        json: {
          recipient_member_code: recipientCode.trim().toUpperCase(),
          amount: formatMicrosToExact6(micros).slice(0, -4),
        },
      });
      setResendCooldown(60);
      toast({
        title: 'Email OTP dispatched',
        description: 'Verification code is bound strictly to this recipient and amount.',
        tone: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send Email OTP.';
      setError(msg);
      toast({ title: 'OTP request failed', description: msg, tone: 'danger' });
    } finally {
      setRequestingOtp(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    const micros = parseDecimalToMicros(amount);
    if (!recipientCode.trim()) {
      setError('Enter a valid recipient User ID.');
      return;
    }
    if (micros === null || micros < 10_000n || micros > 10_000_000_000_000n) {
      setError('Amount must be between $0.01 and $10,000,000.00.');
      return;
    }
    if (!/^\d{6}$/.test(otp.trim())) {
      setError('Enter the 6-digit Email OTP verification code.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/v1/member/transfers/income', {
        method: 'POST',
        json: {
          recipient_member_code: recipientCode.trim().toUpperCase(),
          amount: formatMicrosToExact6(micros).slice(0, -4),
          otp_code: otp.trim(),
        },
      });
      toast({
        title: 'Income transfer completed',
        description: `Sent ${formatUsd(amount)} to ${recipientCode.trim().toUpperCase()}.`,
        tone: 'success',
      });
      setRecipientCode('');
      setMaskedName(null);
      setAmount('');
      setOtp('');
      setPage(1);
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Income transfer failed.';
      setError(msg);
      toast({ title: 'Transfer failed', description: msg, tone: 'danger' });
    } finally {
      setSubmitting(false);
    }
  };

  const columns = useMemo<ColumnDef<IncomeTransferRow, unknown>[]>(() => {
    const base: ColumnDef<IncomeTransferRow, unknown>[] = [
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
    ];

    if (tab === 'sent') {
      base.push({
        accessorKey: 'balanceAfterTransfer',
        header: 'Balance After Transfer',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div
            className="text-right tabular-nums text-foreground-secondary"
            title={row.original.balanceAfterTransfer ? formatExact6(row.original.balanceAfterTransfer) : undefined}
          >
            {row.original.balanceAfterTransfer ? formatUsd(row.original.balanceAfterTransfer) : '—'}
          </div>
        ),
      });
    }

    base.push(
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
    );

    return base;
  }, [tab]);

  const exportParams = { direction: tab, search };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Transfer Income Wallet"
        subtitle="Working / Income Wallet P2P ($0.01 – $10,000,000.00) with payload-bound Email OTP."
        onRefresh={loadData}
        refreshing={loading}
      />

      {isImpersonating ? (
        <div className="flex items-center gap-2 rounded-md border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-xs text-status-danger-text">
          <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          Income P2P transfers are blocked during read-only impersonation.
        </div>
      ) : null}

      <div className="max-w-[624px] space-y-2">
        <SectionHeader title="New Income Transfer" />
        <form onSubmit={handleSubmit}>
          <SettingsGroup>
            <SettingsRow
              label="Available Withdrawal Balance"
              right={
                <span
                  className="text-sm font-semibold tabular-nums text-brand"
                  title={formatExact6(data?.workingWalletBalance ?? '0')}
                >
                  {formatUsd(data?.workingWalletBalance ?? '0')}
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
              <div className="flex items-center gap-2 rounded-sm border border-border-subtle bg-surface-2 px-3 py-2 text-xs text-foreground-secondary">
                <Clock className="h-3.5 w-3.5 shrink-0 text-brand" strokeWidth={1.5} aria-hidden="true" />
                A 5-minute cooldown applies between consecutive transfers to the same recipient User ID.
              </div>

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

              <Input
                label="Amount (USD)"
                type="number"
                min="0.01"
                max="10000000"
                step="0.01"
                placeholder="0.01 – 10000000.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="tabular-nums"
                disabled={isImpersonating || submitting}
                required
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-foreground-tertiary">
                  OTP is HMAC-bound to recipient and exact transfer amount.
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={requestingOtp}
                  disabled={isImpersonating || resendCooldown > 0}
                  onClick={handleRequestOtp}
                >
                  <Mail className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Request Email OTP'}
                </Button>
              </div>

              <Input
                label="Email OTP Code"
                inputMode="numeric"
                maxLength={6}
                placeholder="6-digit OTP"
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="font-mono tabular-nums"
                disabled={isImpersonating || submitting}
                required
              />

              <div className="flex justify-end">
                <Button type="submit" variant="primary" loading={submitting} disabled={isImpersonating}>
                  <Send className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  Send Income Transfer
                </Button>
              </div>
            </div>
          </SettingsGroup>
        </form>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionHeader title="Income Transfer Ledger" />
          <SegmentedToggle
            ariaLabel="Income transfer direction"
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
          onExportCsv={() => triggerExportDownload('/api/v1/member/transfers/income', exportParams, 'csv')}
          onExportXlsx={() => triggerExportDownload('/api/v1/member/transfers/income', exportParams, 'xlsx')}
          onExportPdf={() => triggerExportDownload('/api/v1/member/transfers/income', exportParams, 'pdf')}
          emptyTitle={tab === 'sent' ? 'No sent income transfers' : 'No received income transfers'}
          emptyDescription="Completed Income / Working Wallet transfers will appear here."
        />
      </div>
    </div>
  );
}
