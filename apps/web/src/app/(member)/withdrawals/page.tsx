'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertCircle, ArrowUpFromLine, ExternalLink, Repeat, ShieldAlert } from 'lucide-react';
import {
  Button,
  DataTable,
  DonutProgressRing,
  Input,
  MonospaceField,
  PageHeader,
  SectionHeader,
  SettingsGroup,
  SettingsRow,
  Skeleton,
  StatusChip,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd, truncateHash } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import {
  computePercentOfMicros,
  formatMicrosToExact6,
  formatMicrosToUsd2,
  isMultipleOfStep,
  mapStatusTone,
  parseDecimalToMicros,
  triggerExportDownload,
  type PaginatedResponse,
} from '../_lib/member-helpers';

interface WithdrawalEligibility {
  workingWalletBalance: string;
  payoutAddress: string | null;
  cooldownActive?: boolean;
  cooldownUntil: string | null;
  feePct: string;
  hasSameMonthWithdrawal: boolean;
  impersonating?: boolean;
  compounding: {
    eligible: boolean;
    incomeRecordId?: string | null;
    roiCreditDate: string | null;
    windowEndsAt: string | null;
    availableRoi: string;
    windowDaysRemaining: number;
    windowProgressPct: number;
    alreadyCompounded: boolean;
    periodMonth: string | null;
  };
}

interface WithdrawalRow {
  id: string;
  createdAt: string;
  wallet: string;
  grossAmount: string;
  charges: string;
  paidAmount: string;
  txHash: string | null;
  status: string;
}

export default function WithdrawalsPage() {
  const { toast } = useToast();
  const [elig, setElig] = useState<WithdrawalEligibility | null>(null);
  const [rows, setRows] = useState<WithdrawalRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [loading, setLoading] = useState(true);

  const [nowMs, setNowMs] = useState(0);
  const [amount, setAmount] = useState('10');
  const [submitting, setSubmitting] = useState(false);
  const [compoundingSubmitting, setCompoundingSubmitting] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        perPage: String(perPage),
      });
      const [eligRes, listRes] = await Promise.all([
        apiFetch<WithdrawalEligibility>('/api/v1/member/withdrawals/eligibility'),
        apiFetch<PaginatedResponse<WithdrawalRow>>(`/api/v1/member/withdrawals?${qs.toString()}`),
      ]);
      setElig(eligRes);
      setRows(listRes.items);
      setTotal(listRes.total);
    } catch (err) {
      toast({
        title: 'Failed to load withdrawal data',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [page, perPage, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      setNowMs(Date.now());
      void loadAll();
    });
  }, [loadAll]);

  const grossMicros = parseDecimalToMicros(amount) ?? 0n;
  const feePctMicros = elig?.feePct ? parseDecimalToMicros(elig.feePct) ?? 0n : 0n;
  // Convert percentage (e.g. "0" or "5") to bps (pct * 100)
  const feeBps = feePctMicros / 10_000n;
  const chargesMicros = computePercentOfMicros(grossMicros, feeBps);
  const paidMicros = grossMicros > chargesMicros ? grossMicros - chargesMicros : 0n;
  const workingMicros = elig ? parseDecimalToMicros(elig.workingWalletBalance) ?? 0n : 0n;
  const isImpersonating = Boolean(elig?.impersonating);
  const inCooldown = Boolean(
    elig?.cooldownActive ||
      (elig?.cooldownUntil && nowMs > 0 && new Date(elig.cooldownUntil).getTime() > nowMs),
  );

  const handleWithdraw = async (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    if (!elig?.payoutAddress) {
      setError('Bind your USDT BEP20 payout wallet in Settings before requesting a withdrawal.');
      return;
    }
    if (inCooldown) {
      setError(`Withdrawal cooldown active until ${formatDateTime(elig.cooldownUntil)}.`);
      return;
    }
    if (grossMicros < 10_000_000n || !isMultipleOfStep(amount, 1n)) {
      setError('Minimum withdrawal is $10.00 in strict $1.00 increments.');
      return;
    }
    if (grossMicros > workingMicros) {
      setError('Insufficient Withdrawal Balance.');
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch('/api/v1/member/withdrawals', {
        method: 'POST',
        json: { amount: Number(grossMicros / 1_000_000n) },
      });
      toast({
        title: 'Withdrawal requested',
        description: `${formatMicrosToUsd2(grossMicros)} moved to escrow pending Maker-Checker Safe Multisig payout.`,
        tone: 'success',
      });
      setAmount('10');
      setPage(1);
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to submit withdrawal.';
      setError(msg);
      toast({ title: 'Withdrawal failed', description: msg, tone: 'danger' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompound = async () => {
    setCompoundingSubmitting(true);
    try {
      await apiFetch('/api/v1/member/compounding', {
        method: 'POST',
        json: elig?.compounding.incomeRecordId
          ? { income_record_id: elig.compounding.incomeRecordId }
          : {},
      });
      toast({
        title: 'ROI compounded successfully',
        description: 'Current period ROI has been transferred to compounding allocation.',
        tone: 'success',
      });
      await loadAll();
    } catch (err) {
      toast({
        title: 'Compounding failed',
        description: err instanceof Error ? err.message : 'Unable to compound ROI.',
        tone: 'danger',
      });
    } finally {
      setCompoundingSubmitting(false);
    }
  };

  const columns = useMemo<ColumnDef<WithdrawalRow, unknown>[]>(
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
        accessorKey: 'wallet',
        header: 'Wallet',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground">{truncateHash(row.original.wallet)}</span>
        ),
      },
      {
        accessorKey: 'grossAmount',
        header: 'Payout Amount',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div
            className="text-right tabular-nums text-foreground"
            title={formatExact6(row.original.grossAmount)}
          >
            {formatUsd(row.original.grossAmount)}
          </div>
        ),
      },
      {
        accessorKey: 'charges',
        header: 'Charges',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div
            className="text-right tabular-nums text-foreground-secondary"
            title={formatExact6(row.original.charges)}
          >
            {formatUsd(row.original.charges)}
          </div>
        ),
      },
      {
        accessorKey: 'paidAmount',
        header: 'Paid Amount',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div
            className="text-right font-semibold tabular-nums text-foreground"
            title={formatExact6(row.original.paidAmount)}
          >
            {formatUsd(row.original.paidAmount)}
          </div>
        ),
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
            <span className="text-xs text-foreground-tertiary">Pending dispatch</span>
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
    [],
  );

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Withdrawals & ROI Compounding"
        subtitle="Withdraw Working Balance to your bound USDT BEP20 wallet (min $10, step $1)."
        onRefresh={loadAll}
        refreshing={loading}
      />

      {isImpersonating ? (
        <div className="flex items-center gap-2 rounded-md border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-xs text-status-danger-text">
          <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          Withdrawals and ROI compounding submissions are blocked during read-only impersonation.
        </div>
      ) : null}

      <div className="grid items-stretch gap-6 lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:gap-y-2">
        <form
          onSubmit={handleWithdraw}
          className="flex h-full flex-col gap-2 lg:col-span-7 lg:row-span-2 lg:grid lg:grid-rows-subgrid lg:gap-y-2"
        >
          <div className="self-end">
            <SectionHeader title="Request Withdrawal" />
          </div>
          {loading && !elig ? (
            <Skeleton className="h-full min-h-[16rem] w-full" />
          ) : (
            <SettingsGroup className="flex h-full flex-col">
              <div className="flex-1 divide-y divide-border-subtle">
                <SettingsRow
                  label="Available Withdrawal Balance"
                  right={
                    <span
                      className="text-base font-semibold tabular-nums text-brand"
                      title={formatExact6(elig?.workingWalletBalance ?? '0')}
                    >
                      {formatUsd(elig?.workingWalletBalance ?? '0')}
                    </span>
                  }
                />
                <SettingsRow
                  label="Bound USDT BEP20 Wallet"
                  right={
                    elig?.payoutAddress ? (
                      <MonospaceField value={elig.payoutAddress} copyable={true} />
                    ) : (
                      <Link
                        href="/settings/wallet"
                        className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-border-default bg-surface-1 px-3 text-[12.5px] font-medium leading-none text-foreground transition-colors hover:border-border-strong hover:bg-hover max-md:min-h-[40px]"
                      >
                        Bind Wallet
                      </Link>
                    )
                  }
                />
                {inCooldown && elig?.cooldownUntil ? (
                  <SettingsRow
                    label="Security Cooldown"
                    description="Active after recent payout address change."
                    right={
                      <span className="text-xs font-semibold tabular-nums text-status-warning-text">
                        Until {formatDateTime(elig.cooldownUntil)}
                      </span>
                    }
                  />
                ) : null}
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
                  <Input
                    label="Withdrawal Amount (USD, step $1)"
                    type="number"
                    min="10"
                    step="1"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    disabled={isImpersonating || submitting || inCooldown || !elig?.payoutAddress}
                    className="tabular-nums"
                    required
                  />
                </div>
                <SettingsRow
                  label={`Charges (${elig?.feePct ?? '0'}%)`}
                  right={<span className="text-[13px] tabular-nums text-foreground-secondary">{formatMicrosToUsd2(chargesMicros)}</span>}
                />
                <SettingsRow
                  label="Net Paid Amount"
                  right={
                    <span
                      className="text-sm font-semibold tabular-nums text-status-success-text"
                      title={formatMicrosToExact6(paidMicros)}
                    >
                      {formatMicrosToUsd2(paidMicros)}
                    </span>
                  }
                />
              </div>
              <div className="flex justify-end p-4">
                <Button
                  type="submit"
                  variant="primary"
                  loading={submitting}
                  disabled={isImpersonating || inCooldown || !elig?.payoutAddress}
                >
                  <ArrowUpFromLine className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  Submit Withdrawal Request
                </Button>
              </div>
            </SettingsGroup>
          )}
        </form>

        {/* Embedded 5-Day ROI Compounding Card */}
        <div className="flex h-full flex-col gap-2 lg:col-span-5 lg:row-span-2 lg:grid lg:grid-rows-subgrid lg:gap-y-2">
          <div className="self-end">
            <SectionHeader
              title="5-Day ROI Compounding"
              description="Transfer current month ROI into compounding within 5 days of credit date."
            />
          </div>
          {loading && !elig ? (
            <Skeleton className="h-full min-h-[16rem] w-full" />
          ) : elig?.hasSameMonthWithdrawal ? (
            <SettingsGroup className="flex h-full flex-col">
              <div className="flex-1 divide-y divide-border-subtle">
                <div className="p-4">
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-sm border border-status-warning-border bg-status-warning-bg px-3 py-2.5 text-[12.5px] leading-[1.45] text-status-warning-text"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    <span>
                      ROI Compounding is locked for this calendar month because a withdrawal request already exists in the current month.
                    </span>
                  </div>
                </div>
                <SettingsRow
                  label="Status"
                  right={<StatusChip status="locked" label="Locked" tone="warning" />}
                />
                <SettingsRow
                  label="Monthly Rule"
                  description="Withdrawals and 5-day ROI compounding are mutually exclusive within the same calendar month."
                />
              </div>
              <div className="flex justify-end p-4">
                <Button type="button" variant="secondary" disabled>
                  <Repeat className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  Compound Available ROI
                </Button>
              </div>
            </SettingsGroup>
          ) : elig && elig.compounding.roiCreditDate ? (
            <SettingsGroup className="flex h-full flex-col">
              <div className="flex-1 divide-y divide-border-subtle">
                <SettingsRow
                  label="Compounding Window"
                  description={`${elig.compounding.windowDaysRemaining} day(s) remaining`}
                  right={
                    <DonutProgressRing
                      percent={elig.compounding.windowProgressPct}
                      tone={elig.compounding.eligible ? 'brand' : 'warning'}
                      size={32}
                      showPercent={true}
                    />
                  }
                />
                <SettingsRow
                  label="ROI Credit Date"
                  right={
                    <span className="text-xs tabular-nums text-foreground-secondary">
                      {formatDateTime(elig.compounding.roiCreditDate)}
                    </span>
                  }
                />
                <SettingsRow
                  label="Window Ends"
                  right={
                    <span className="text-xs tabular-nums text-foreground-secondary">
                      {formatDateTime(elig.compounding.windowEndsAt)}
                    </span>
                  }
                />
                <SettingsRow
                  label="Available ROI"
                  right={
                    <span
                      className="text-sm font-semibold tabular-nums text-status-success-text"
                      title={formatExact6(elig.compounding.availableRoi)}
                    >
                      {formatUsd(elig.compounding.availableRoi)}
                    </span>
                  }
                />
                <SettingsRow
                  label="Status"
                  right={
                    <StatusChip
                      status={
                        elig.compounding.alreadyCompounded
                          ? 'Completed'
                          : elig.compounding.eligible
                            ? 'Eligible'
                            : 'Window Closed'
                      }
                      tone={
                        elig.compounding.alreadyCompounded
                          ? 'success'
                          : elig.compounding.eligible
                            ? 'brand'
                            : 'neutral'
                      }
                    />
                  }
                />
              </div>
              <div className="flex justify-end p-4">
                <Button
                  type="button"
                  variant="secondary"
                  loading={compoundingSubmitting}
                  disabled={
                    isImpersonating ||
                    !elig.compounding.eligible ||
                    elig.compounding.alreadyCompounded
                  }
                  onClick={handleCompound}
                >
                  <Repeat className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  Compound Available ROI
                </Button>
              </div>
            </SettingsGroup>
          ) : (
            <SettingsGroup className="flex h-full flex-col">
              <div className="flex-1 divide-y divide-border-subtle">
                <SettingsRow
                  label="Status"
                  right={<StatusChip status="awaiting_roi" label="Awaiting ROI Credit" tone="neutral" />}
                />
                <SettingsRow
                  label="Available ROI"
                  right={
                    <span
                      className="text-sm font-semibold tabular-nums text-foreground"
                      title={formatExact6(elig?.compounding.availableRoi ?? '0')}
                    >
                      {formatUsd(elig?.compounding.availableRoi ?? '0')}
                    </span>
                  }
                />
                <SettingsRow
                  label="Eligibility"
                  description="Your 5-day compounding window opens automatically once monthly ROI is credited to your account (provided no withdrawal exists in the same month)."
                />
              </div>
              <div className="flex justify-end p-4">
                <Button type="button" variant="secondary" disabled>
                  <Repeat className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  Compound Available ROI
                </Button>
              </div>
            </SettingsGroup>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <SectionHeader title="Withdrawal History" />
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
          onExportCsv={() => triggerExportDownload('/api/v1/member/withdrawals', {}, 'csv')}
          onExportXlsx={() => triggerExportDownload('/api/v1/member/withdrawals', {}, 'xlsx')}
          onExportPdf={() => triggerExportDownload('/api/v1/member/withdrawals', {}, 'pdf')}
          emptyTitle="No withdrawals yet"
          emptyDescription="Escrowed and settled BEP20 payouts will appear here with BscScan verification links."
        />
      </div>
    </div>
  );
}
