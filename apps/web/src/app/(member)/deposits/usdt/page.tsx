'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertCircle, Clock, ExternalLink, QrCode, Wallet } from 'lucide-react';
import {
  Button,
  DataTable,
  Input,
  KpiCard,
  MonospaceField,
  PageHeader,
  SectionHeader,
  SegmentedToggle,
  Select,
  SettingsGroup,
  StatusChip,
  StatusStepper,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd, truncateHash } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import {
  isMultipleOfStep,
  isValidTxHash,
  mapStatusTone,
  parseDecimalToMicros,
  triggerExportDownload,
} from '../../_lib/member-helpers';

type UsdtDepositStatus =
  | 'created'
  | 'opened'
  | 'tx_submitted'
  | 'confirmed'
  | 'credited'
  | 'failed'
  | 'expired'
  | 'rejected';

interface UsdtDepositIntent {
  id: string;
  createdAt: string;
  expiresAt: string;
  expectedAmount: string;
  walletProvider: string;
  depositAddress: string;
  txHash: string | null;
  status: UsdtDepositStatus;
  mismatchDetail: string | null;
  confirmedAt: string | null;
}

interface UsdtDepositsResponse {
  depositAddress: string;
  qrDataUrl?: string | null;
  kpis: {
    totalRequests: number;
    totalRequested: string;
    credited: string;
    failures: number;
  };
  activeIntent: UsdtDepositIntent | null;
  items: UsdtDepositIntent[];
  total: number;
  page: number;
  perPage: number;
}

const OPEN_INTENT_STATUSES: ReadonlySet<UsdtDepositStatus> = new Set<UsdtDepositStatus>([
  'created',
  'opened',
  'tx_submitted',
]);

const WALLET_PROVIDERS = [
  { value: 'metamask', label: 'MetaMask' },
  { value: 'trust_wallet', label: 'Trust Wallet' },
  { value: 'coinbase_wallet', label: 'Coinbase Wallet' },
  { value: 'okx_wallet', label: 'OKX Wallet' },
  { value: 'browser_wallet', label: 'Browser Wallet' },
];

export default function UsdtBep20DepositPage() {
  const { toast } = useToast();
  const [data, setData] = useState<UsdtDepositsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [statusFilter, setStatusFilter] = useState('');

  const [amount, setAmount] = useState('100');
  const [walletProvider, setWalletProvider] = useState('metamask');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | undefined>(undefined);
  const [txHash, setTxHash] = useState('');
  const [submittingTx, setSubmittingTx] = useState(false);
  const [txError, setTxError] = useState<string | undefined>(undefined);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        perPage: String(perPage),
      });
      if (statusFilter) qs.set('status', statusFilter);
      const res = await apiFetch<UsdtDepositsResponse>(
        `/api/v1/member/deposits/usdt?${qs.toString()}`,
      );
      setData(res);
    } catch (err) {
      toast({
        title: 'Failed to load USDT deposits',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [page, perPage, statusFilter, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  useEffect(() => {
    const expiryIso = data?.activeIntent?.expiresAt;
    if (!expiryIso || ['credited', 'expired', 'failed', 'rejected'].includes(data?.activeIntent?.status ?? '')) {
      queueMicrotask(() => setSecondsLeft(0));
      return;
    }
    const updateTimer = () => {
      const diff = Math.max(0, Math.floor((new Date(expiryIso).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    updateTimer();
    const id = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(id);
  }, [data?.activeIntent]);

  const handleCreateIntent = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(undefined);
    const micros = parseDecimalToMicros(amount);
    if (micros === null || micros < 10_000_000n || !isMultipleOfStep(amount, 10n)) {
      setCreateError('Minimum USDT deposit is $10.00 in strict $10.00 increments.');
      return;
    }
    setCreating(true);
    try {
      await apiFetch('/api/v1/member/deposits/usdt', {
        method: 'POST',
        json: { amount: Number(amount.trim()), wallet_provider: walletProvider },
      });
      toast({
        title: 'Deposit intent opened',
        description: 'Send exact BEP20 USDT to your unique static address within 10 minutes.',
        tone: 'success',
      });
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create deposit intent.';
      setCreateError(msg);
      toast({ title: 'Intent creation failed', description: msg, tone: 'danger' });
    } finally {
      setCreating(false);
    }
  };

  const handleSubmitTx = async (e: FormEvent) => {
    e.preventDefault();
    const intentId = data?.activeIntent?.id;
    if (!intentId) return;
    setTxError(undefined);
    if (!isValidTxHash(txHash)) {
      setTxError('Enter a valid BSC transaction hash (0x followed by 64 hex characters).');
      return;
    }
    setSubmittingTx(true);
    try {
      await apiFetch(`/api/v1/member/deposits/usdt/${encodeURIComponent(intentId)}/submit-tx`, {
        method: 'POST',
        json: { tx_hash: txHash.trim() },
      });
      setTxHash('');
      toast({
        title: 'Transaction hash submitted',
        description: 'Watching BNB Smart Chain finalized block quorum for confirmation.',
        tone: 'success',
      });
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to submit transaction hash.';
      setTxError(msg);
      toast({ title: 'Submission failed', description: msg, tone: 'danger' });
    } finally {
      setSubmittingTx(false);
    }
  };

  const formattedTimer = `${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(secondsLeft % 60).padStart(2, '0')}`;
  const activeIntent = data?.activeIntent ?? null;
  const isIntentOpen = Boolean(activeIntent && OPEN_INTENT_STATUSES.has(activeIntent.status));

  const columns = useMemo<ColumnDef<UsdtDepositIntent, unknown>[]>(
    () => [
      {
        accessorKey: 'createdAt',
        header: 'Requested',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        accessorKey: 'expectedAmount',
        header: 'Amount',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div
            className="text-right font-semibold tabular-nums text-foreground"
            title={formatExact6(row.original.expectedAmount)}
          >
            {formatUsd(row.original.expectedAmount)}
          </div>
        ),
      },
      {
        accessorKey: 'walletProvider',
        header: 'Wallet',
        cell: ({ row }) => {
          const match = WALLET_PROVIDERS.find((w) => w.value === row.original.walletProvider);
          const label = match
            ? match.label
            : row.original.walletProvider.replaceAll('_', ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
          return <span className="text-foreground-secondary">{label}</span>;
        },
      },
      {
        accessorKey: 'txHash',
        header: 'Transaction Hash',
        cell: ({ row }) =>
          row.original.txHash ? (
            <a
              href={`https://bscscan.com/tx/${encodeURIComponent(row.original.txHash)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-xs text-brand hover:underline"
            >
              {truncateHash(row.original.txHash)}
              <ExternalLink className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
            </a>
          ) : (
            <span className="text-xs text-foreground-tertiary">—</span>
          ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <StatusChip status={row.original.status} tone={mapStatusTone(row.original.status)} />
            {row.original.mismatchDetail ? (
              <p className="text-[11px] text-status-warning-text">{row.original.mismatchDetail}</p>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: 'confirmedAt',
        header: 'Confirmed',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {row.original.confirmedAt ? formatDateTime(row.original.confirmedAt) : '—'}
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="USDT BEP20 Deposit"
        subtitle="Unique BIP-44 static BNB Smart Chain deposit address. Credits automatically upon finalized confirmation."
        onRefresh={loadData}
        refreshing={loading}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Total Requests" value={String(data?.kpis.totalRequests ?? 0)} />
        <KpiCard
          label="Total Requested"
          value={formatUsd(data?.kpis.totalRequested ?? '0')}
          exactTooltip={formatExact6(data?.kpis.totalRequested ?? '0')}
        />
        <KpiCard
          label="Credited"
          value={formatUsd(data?.kpis.credited ?? '0')}
          exactTooltip={formatExact6(data?.kpis.credited ?? '0')}
          tone="success"
        />
        <KpiCard
          label="Failures"
          value={String(data?.kpis.failures ?? 0)}
          tone={(data?.kpis.failures ?? 0) > 0 ? 'danger' : 'default'}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Static BIP-44 Address & QR */}
        <div className="space-y-3 lg:col-span-6">
          <SectionHeader
            title="Your Static BEP20 Deposit Address"
            description="BNB Smart Chain (chain_id = 56) USDT only · 18 decimals."
          />
          <SettingsGroup>
            <div className="flex flex-col items-center gap-4 p-5 sm:flex-row sm:items-start">
              <div className="flex h-36 w-36 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border-default bg-surface-2">
                {data?.qrDataUrl ? (
                  <img
                    src={data.qrDataUrl}
                    alt="USDT BEP20 deposit address QR code"
                    width={144}
                    height={144}
                    className="h-36 w-36 object-contain"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 px-3 text-center">
                    <div className="inline-flex h-10 w-10 items-center justify-center rounded-sm border border-border-accent bg-card-selected text-brand">
                      <QrCode className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
                    </div>
                    <span className="text-[11px] font-medium leading-tight text-foreground-secondary">
                      Scan or copy your dedicated BSC BEP20 address
                    </span>
                  </div>
                )}
              </div>
              <div className="w-full min-w-0 flex-1 space-y-3">
                <MonospaceField
                  label="BIP-44 Derived Deposit Address"
                  value={data?.depositAddress || 'Assigning address...'}
                  copyable={Boolean(data?.depositAddress)}
                />
                {!data?.qrDataUrl && data?.depositAddress ? (
                  <p className="font-mono text-[11px] break-all text-foreground-tertiary">
                    BEP20 Payload: bsc:{data.depositAddress}?chainId=56&amp;asset=USDT
                  </p>
                ) : null}
                <div className="text-xs text-foreground-tertiary">
                  Send strictly <strong className="text-foreground">USDT (BEP20)</strong> on BNB Smart Chain. Sending tokens on other networks or non-USDT assets cannot be auto-credited.
                </div>
              </div>
            </div>
          </SettingsGroup>
        </div>

        {/* Create Intent / Submit TX */}
        <div className="space-y-3 lg:col-span-6">
          <SectionHeader
            title="Create Deposit Intent & Submit TX"
            description="Min $10.00, step $10.00 · 10-minute auto-expiry timer."
          />
          <SettingsGroup>
            <div className="space-y-4 p-4">
              <form onSubmit={handleCreateIntent} className="space-y-4">
                {createError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-sm border border-status-danger-border bg-status-danger-bg px-3 py-2.5 text-[12.5px] leading-[1.45] text-status-danger-text"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    <span>{createError}</span>
                  </div>
                ) : null}
                <Input
                  label="Deposit Amount (USDT)"
                  type="number"
                  min="10"
                  step="10"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="tabular-nums"
                  disabled={creating}
                  required
                />

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-foreground-secondary">Select Wallet</span>
                  <SegmentedToggle
                    ariaLabel="Select wallet provider"
                    options={WALLET_PROVIDERS}
                    value={walletProvider}
                    onChange={setWalletProvider}
                    wrap
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  {isIntentOpen && secondsLeft > 0 ? (
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums text-status-warning-text">
                      <Clock className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      Expires in {formattedTimer}
                    </div>
                  ) : (
                    <span className="text-xs text-foreground-tertiary">No active countdown</span>
                  )}
                  <Button type="submit" variant="primary" loading={creating}>
                    <Wallet className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    Open Deposit Intent
                  </Button>
                </div>
              </form>

              {isIntentOpen ? (
                <form
                  onSubmit={handleSubmitTx}
                  className="space-y-3 border-t border-border-subtle pt-4"
                >
                  {txError ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-sm border border-status-danger-border bg-status-danger-bg px-3 py-2.5 text-[12.5px] leading-[1.45] text-status-danger-text"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                      <span>{txError}</span>
                    </div>
                  ) : null}
                  <Input
                    label="Submit On-Chain Transaction Hash"
                    placeholder="0x followed by 64 hex characters"
                    value={txHash}
                    onChange={(e) => setTxHash(e.target.value)}
                    className="font-mono"
                    disabled={submittingTx}
                  />
                  <div className="flex justify-end">
                    <Button type="submit" variant="secondary" loading={submittingTx}>
                      Submit TX Hash
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>
          </SettingsGroup>
        </div>
      </div>

      <div className="space-y-2">
        <SectionHeader
          title={
            activeIntent
              ? `Active Intent Lifecycle (${formatUsd(activeIntent.expectedAmount)})`
              : 'Deposit Verification Lifecycle'
          }
          description={
            activeIntent
              ? `Canonical 8-state verification progress · Created ${formatDateTime(activeIntent.createdAt)}`
              : 'Canonical 8-state progression — open a deposit intent above to begin tracking.'
          }
          action={
            activeIntent ? undefined : (
              <StatusChip status="idle" label="Idle Preview" tone="neutral" />
            )
          }
        />
        <SettingsGroup className="space-y-3 p-4">
          <StatusStepper
            status={activeIntent ? activeIntent.status : 'created'}
            mismatchDetail={activeIntent?.mismatchDetail}
          />
          {!activeIntent ? (
            <p className="border-t border-border-subtle pt-3 text-[11.5px] text-foreground-tertiary">
              Additional terminal exception states monitored automatically: Expired · Failed · Rejected.
            </p>
          ) : null}
        </SettingsGroup>
      </div>

      <div className="space-y-2">
        <SectionHeader title="USDT Deposit History" />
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
          filters={
            <div className="w-40">
              <Select
                aria-label="Filter deposit status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="h-8 text-xs"
              >
                <option value="">All Statuses</option>
                <option value="created">Created</option>
                <option value="opened">Opened</option>
                <option value="tx_submitted">TX Submitted</option>
                <option value="confirmed">Confirmed</option>
                <option value="credited">Credited</option>
                <option value="failed">Failed</option>
                <option value="expired">Expired</option>
                <option value="rejected">Rejected</option>
              </Select>
            </div>
          }
          onResetFilters={() => {
            setStatusFilter('');
            setPage(1);
          }}
          onExportCsv={() =>
            triggerExportDownload('/api/v1/member/deposits/usdt', { status: statusFilter || undefined }, 'csv')
          }
          onExportXlsx={() =>
            triggerExportDownload('/api/v1/member/deposits/usdt', { status: statusFilter || undefined }, 'xlsx')
          }
          onExportPdf={() =>
            triggerExportDownload('/api/v1/member/deposits/usdt', { status: statusFilter || undefined }, 'pdf')
          }
          emptyTitle="No USDT BEP20 deposits yet"
          emptyDescription="Open a deposit intent above to fund your wallet automatically."
        />
      </div>
    </div>
  );
}
