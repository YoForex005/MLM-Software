'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  BadgePlus,
  CheckSquare,
  Coins,
  FileCheck2,
  Image as ImageIcon,
  Landmark,
  Layers,
  MessageSquare,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react';
import {
  Button,
  InnerPanel,
  Skeleton,
  StatusChip,
  SurfaceCard,
  SurfaceCardHeader,
  TickerTile,
} from '@/components/ui';
import { apiFetch, ApiError } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';

interface AdminDashboardData {
  allMembers: number;
  todayJoining: number;
  activeUsers: number;
  inactiveUsers: number;
  blockedUsers: number;
  pendingFunds: number;
  usdtTxns: number;
  directCreditTotal: string;
  pendingTopups: number;
  pendingWithdrawals: number;
  supportInboxUnread: number;
  approvedBusiness: string;
}

const LINK_BUTTON_BASE =
  'inline-flex shrink-0 items-center justify-center rounded-lg border leading-none whitespace-nowrap transition-colors';

const LINK_BUTTON_PRIMARY_MD = cn(
  LINK_BUTTON_BASE,
  'h-9 gap-2 border-transparent bg-brand-gradient px-4 text-[13px] font-semibold text-on-brand max-md:min-h-[44px]'
);

const LINK_BUTTON_SECONDARY_MD = cn(
  LINK_BUTTON_BASE,
  'h-9 gap-2 border-border-default bg-surface-1 px-4 text-[13px] font-medium text-foreground hover:border-border-strong hover:bg-hover max-md:min-h-[44px]'
);

const LINK_BUTTON_PRIMARY_SM = cn(
  LINK_BUTTON_BASE,
  'h-8 gap-1.5 border-transparent bg-brand-gradient px-3 text-[12.5px] font-semibold text-on-brand max-md:min-h-[40px]'
);

const LINK_BUTTON_SECONDARY_SM = cn(
  LINK_BUTTON_BASE,
  'h-8 gap-1.5 border-border-default bg-surface-1 px-3 text-[12.5px] font-medium text-foreground hover:border-border-strong hover:bg-hover max-md:min-h-[40px]'
);

const LINK_BUTTON_SHORTCUT = cn(
  LINK_BUTTON_BASE,
  'h-10 w-full justify-start gap-2 border-border-default bg-surface-1 px-3 text-[12.5px] font-medium text-foreground hover:border-border-accent hover:bg-hover max-md:min-h-[44px]'
);

function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

function computeBarPercent(count: number, total: number): number {
  if (total <= 0 || count <= 0) return 0;
  return Math.min(100, Math.floor((count * 10000) / total) / 100);
}

function computeDisplayPercent(count: number, total: number): string {
  if (total <= 0 || count <= 0) return '0%';
  const rounded = Math.min(100, Math.round((count / total) * 100));
  return `${rounded}%`;
}

function DashboardLoadingSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading operations dashboard">
      <Skeleton className="h-[196px] w-full rounded-2xl" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, idx) => (
          <Skeleton key={idx} className="h-[92px] w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-[268px] w-full rounded-2xl" />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Skeleton className="h-[340px] w-full rounded-2xl lg:col-span-6" />
        <Skeleton className="h-[340px] w-full rounded-2xl lg:col-span-6" />
      </div>
    </div>
  );
}

export default function AdminDashboardPage() {
  const { toast } = useToast();
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [authBlocked, setAuthBlocked] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<AdminDashboardData>('/api/v1/admin/dashboard');
      setAuthBlocked(false);
      setData(res);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setAuthBlocked(true);
        return;
      }
      toast({
        title: 'Failed to load admin overview',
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

  const totalPendingActions = data
    ? data.pendingFunds + data.pendingTopups + data.pendingWithdrawals
    : 0;

  const populationTotal = data
    ? Math.max(
        data.allMembers,
        data.activeUsers + data.inactiveUsers + data.blockedUsers
      )
    : 0;

  const activeBarPct = data ? computeBarPercent(data.activeUsers, populationTotal) : 0;
  const inactiveBarPct = data ? computeBarPercent(data.inactiveUsers, populationTotal) : 0;
  const blockedBarPct = data ? computeBarPercent(data.blockedUsers, populationTotal) : 0;

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {(loading && !data) || authBlocked ? (
        <DashboardLoadingSkeleton />
      ) : data ? (
        <>
          {/* Band 1 — Ops Command Hero Banner */}
          <SurfaceCard padding="lg" className="vantora-hero-surface">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="min-w-0 max-w-2xl space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex h-6 items-center gap-1.5 rounded-full border border-border-accent bg-badge-brand px-2.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-brand">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    VANTORA OPS COMMAND
                  </span>
                  <StatusChip
                    status="isolated"
                    label="Isolated Administrative Host"
                    tone="neutral"
                  />
                </div>

                <div>
                  <h1 className="text-[24px] font-bold leading-[1.2] tracking-[-0.025em] text-foreground sm:text-[28px]">
                    Platform Operations &amp; Treasury Overview
                  </h1>
                  <p className="mt-2 text-[13.5px] leading-[1.5] text-foreground-secondary">
                    Real-time oversight across member partitions, maker/checker financial queues, and double-entry business volume.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                  <Link href="/console/finance/withdrawals" className={LINK_BUTTON_PRIMARY_MD}>
                    Review Withdrawals Queue
                    <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                  <Link href="/console/finance/fund-requests" className={LINK_BUTTON_SECONDARY_MD}>
                    Review Fund Requests
                  </Link>
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={loadData}
                    disabled={loading}
                    aria-label="Refresh operations dashboard"
                  >
                    <RefreshCw
                      className={cn('h-3.5 w-3.5 shrink-0', loading ? 'animate-spin' : '')}
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    Refresh
                  </Button>
                </div>
              </div>

              <div className="shrink-0 rounded-xl border border-border-accent bg-surface-1/80 px-5 py-4 lg:min-w-[260px] lg:text-right">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-foreground-tertiary">
                  Approved Business
                </p>
                <p
                  data-metric
                  title={formatExact6(data.approvedBusiness)}
                  className="mt-1.5 text-[28px] font-bold leading-none tracking-[-0.025em] text-brand tabular-nums sm:text-[32px]"
                >
                  {formatUsd(data.approvedBusiness)}
                </p>
                <p className="mt-2 text-[11.5px] text-foreground-tertiary tabular-nums">
                  {totalPendingActions > 0
                    ? `${formatCount(totalPendingActions)} pending approval ${totalPendingActions === 1 ? 'item' : 'items'}`
                    : 'All approval queues clear'}
                </p>
              </div>
            </div>
          </SurfaceCard>

          {/* Band 2 — 5-Tile Live Platform Pulse Strip */}
          <section
            aria-label="Live platform pulse"
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
          >
            <TickerTile
              icon={<Users className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />}
              label="ALL MEMBERS"
              category="CRM"
              value={formatCount(data.allMembers)}
              badge={`+${formatCount(data.todayJoining)} today`}
              badgeTone="success"
              href="/console/members"
              className="h-full flex-col items-stretch justify-between gap-3 p-3"
            />
            <div className="h-full" title={formatExact6(data.approvedBusiness)}>
              <TickerTile
                icon={<Coins className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />}
                label="APPROVED BUSINESS"
                category="VOLUME"
                value={formatUsd(data.approvedBusiness)}
                badge="Live"
                badgeTone="brand"
                href="/console/finance/topups"
                className="h-full flex-col items-stretch justify-between gap-3 p-3"
              />
            </div>
            <TickerTile
              icon={<FileCheck2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />}
              label="PENDING FUNDS"
              category="DEPOSITS"
              value={formatCount(data.pendingFunds)}
              badge="Action"
              badgeTone={data.pendingFunds > 0 ? 'warning' : 'neutral'}
              href="/console/finance/fund-requests"
              className="h-full flex-col items-stretch justify-between gap-3 p-3"
            />
            <TickerTile
              icon={<CheckSquare className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />}
              label="PENDING PAYOUTS"
              category="WITHDRAWALS"
              value={formatCount(data.pendingWithdrawals)}
              badge="Maker/Checker"
              badgeTone={data.pendingWithdrawals > 0 ? 'warning' : 'neutral'}
              href="/console/finance/withdrawals"
              className="h-full flex-col items-stretch justify-between gap-3 p-3"
            />
            <TickerTile
              icon={<MessageSquare className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />}
              label="SUPPORT INBOX"
              category="TICKETS"
              value={formatCount(data.supportInboxUnread)}
              badge="Unread"
              badgeTone={data.supportInboxUnread > 0 ? 'brand' : 'neutral'}
              href="/console/support"
              className="h-full flex-col items-stretch justify-between gap-3 p-3"
            />
          </section>

          {/* Band 3 — Dual Operations Section */}
          <SurfaceCard padding="lg">
            <SurfaceCardHeader
              icon={<ShieldCheck className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden="true" />}
              title="Approval Queues & Operator Shortcuts"
              subtitle="Review live financial queues and launch privileged administrative controls."
              right={
                <>
                  <Link href="/console/members" className={LINK_BUTTON_SECONDARY_SM}>
                    <Users className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    All Members
                  </Link>
                  <Link href="/console/commissions/rules" className={LINK_BUTTON_SECONDARY_SM}>
                    <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    Commission Rules
                  </Link>
                  <Link href="/console/security" className={LINK_BUTTON_SECONDARY_SM}>
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    Security Audit
                  </Link>
                </>
              }
            />

            <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Left — Pending Queues Readout */}
              <InnerPanel className="flex flex-col justify-between p-5 lg:col-span-7">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-border-subtle">
                    <div>
                      <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-foreground">
                        Live Pending Queues
                      </h3>
                      <p className="mt-0.5 text-[12px] text-foreground-tertiary">
                        Awaiting operator verification and ledger settlement.
                      </p>
                    </div>
                    <StatusChip
                      status={totalPendingActions > 0 ? 'pending' : 'ok'}
                      label={
                        totalPendingActions > 0
                          ? `${formatCount(totalPendingActions)} Pending`
                          : 'Queues Clear'
                      }
                      tone={totalPendingActions > 0 ? 'warning' : 'success'}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
                    {[
                      {
                        label: 'PENDING FUND REQUESTS',
                        count: data.pendingFunds,
                        toneClass:
                          data.pendingFunds > 0 ? 'text-status-warning-text' : 'text-foreground',
                      },
                      {
                        label: 'USDT BEP20 TXNS',
                        count: data.usdtTxns,
                        toneClass: 'text-foreground',
                      },
                      {
                        label: 'PENDING TOPUPS',
                        count: data.pendingTopups,
                        toneClass:
                          data.pendingTopups > 0 ? 'text-status-warning-text' : 'text-foreground',
                      },
                      {
                        label: 'PENDING WITHDRAWALS',
                        count: data.pendingWithdrawals,
                        toneClass:
                          data.pendingWithdrawals > 0
                            ? 'text-status-warning-text'
                            : 'text-foreground',
                      },
                    ].map((queue) => (
                      <div
                        key={queue.label}
                        className="flex items-baseline justify-between gap-3 border-b border-border-subtle py-4"
                      >
                        <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                          {queue.label}
                        </span>
                        <span
                          data-metric
                          className={cn(
                            'text-[22px] font-bold leading-none tabular-nums',
                            queue.toneClass
                          )}
                        >
                          {formatCount(queue.count)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-2">
                  <Link href="/console/finance/fund-requests" className={LINK_BUTTON_SECONDARY_SM}>
                    <FileCheck2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    Fund Requests
                  </Link>
                  <Link href="/console/finance/usdt-deposits" className={LINK_BUTTON_SECONDARY_SM}>
                    <Coins className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    USDT Deposits
                  </Link>
                  <Link href="/console/finance/topups" className={LINK_BUTTON_SECONDARY_SM}>
                    <Zap className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    Topups Queue
                  </Link>
                  <Link
                    href="/console/finance/withdrawals"
                    className={
                      data.pendingWithdrawals > 0
                        ? LINK_BUTTON_PRIMARY_SM
                        : LINK_BUTTON_SECONDARY_SM
                    }
                  >
                    <CheckSquare className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    Withdrawals
                  </Link>
                </div>
              </InnerPanel>

              {/* Right — Direct Operations & Controls */}
              <InnerPanel dashed className="flex flex-col justify-between p-5 lg:col-span-5">
                <div>
                  <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-foreground">
                    Direct Operations &amp; Controls
                  </h3>
                  <p className="mt-1 text-[12.5px] leading-[1.45] text-foreground-tertiary">
                    Launch authorized ledger adjustments, manual payout creation, rule configuration, and member announcements.
                  </p>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Link href="/console/finance/direct-credit" className={LINK_BUTTON_SHORTCUT}>
                    <BadgePlus className="h-4 w-4 shrink-0 text-brand" strokeWidth={1.5} aria-hidden="true" />
                    Direct Credit
                  </Link>
                  <Link href="/console/finance/create-withdrawal" className={LINK_BUTTON_SHORTCUT}>
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-brand" strokeWidth={1.5} aria-hidden="true" />
                    Create Withdrawal
                  </Link>
                  <Link href="/console/commissions/rules" className={LINK_BUTTON_SHORTCUT}>
                    <SlidersHorizontal className="h-4 w-4 shrink-0 text-brand" strokeWidth={1.5} aria-hidden="true" />
                    Commission Rules
                  </Link>
                  <Link href="/console/content/popup" className={LINK_BUTTON_SHORTCUT}>
                    <ImageIcon className="h-4 w-4 shrink-0 text-brand" strokeWidth={1.5} aria-hidden="true" />
                    Dashboard Popup
                  </Link>
                </div>
              </InnerPanel>
            </div>
          </SurfaceCard>

          {/* Band 4 — Two-Column Breakdown Split */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left — Member Population Breakdown */}
            <SurfaceCard padding="lg" className="flex flex-col justify-between lg:col-span-6">
              <div>
                <SurfaceCardHeader
                  icon={<Users className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden="true" />}
                  title="Member Population Breakdown"
                  subtitle="Directory partition across active, inactive, and blocked accounts."
                  right={
                    <Link href="/console/members" className={LINK_BUTTON_SECONDARY_SM}>
                      Directory
                    </Link>
                  }
                />

                <div className="mt-5 flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                      Total Members
                    </p>
                    <p
                      data-metric
                      className="mt-1 text-[28px] font-bold leading-none tracking-[-0.02em] text-foreground tabular-nums"
                    >
                      {formatCount(data.allMembers)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11.5px] text-foreground-secondary">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-status-success-solid" aria-hidden="true" />
                      Active
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-foreground-tertiary" aria-hidden="true" />
                      Inactive
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-status-danger-solid" aria-hidden="true" />
                      Blocked
                    </span>
                  </div>
                </div>

                {/* Proportional Horizontal Bar */}
                <div
                  role="img"
                  aria-label={`Member distribution: ${formatCount(data.activeUsers)} active (${computeDisplayPercent(data.activeUsers, populationTotal)}), ${formatCount(data.inactiveUsers)} inactive (${computeDisplayPercent(data.inactiveUsers, populationTotal)}), ${formatCount(data.blockedUsers)} blocked (${computeDisplayPercent(data.blockedUsers, populationTotal)}).`}
                  className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-surface-2"
                >
                  {activeBarPct > 0 ? (
                    <div
                      className="h-full bg-status-success-solid transition-all"
                      style={{ width: `${activeBarPct}%` }}
                    />
                  ) : null}
                  {inactiveBarPct > 0 ? (
                    <div
                      className="h-full bg-foreground-tertiary transition-all"
                      style={{ width: `${inactiveBarPct}%` }}
                    />
                  ) : null}
                  {blockedBarPct > 0 ? (
                    <div
                      className="h-full bg-status-danger-solid transition-all"
                      style={{ width: `${blockedBarPct}%` }}
                    />
                  ) : null}
                </div>

                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <InnerPanel className="p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                        Active Members
                      </span>
                      <span className="h-2 w-2 rounded-full bg-status-success-solid" aria-hidden="true" />
                    </div>
                    <p
                      data-metric
                      className="mt-2 text-[22px] font-bold leading-none text-status-success-text tabular-nums"
                    >
                      {formatCount(data.activeUsers)}
                    </p>
                    <p data-metric className="mt-1.5 text-[11.5px] text-foreground-tertiary tabular-nums">
                      {computeDisplayPercent(data.activeUsers, populationTotal)} of directory
                    </p>
                  </InnerPanel>

                  <InnerPanel className="p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                        Inactive Members
                      </span>
                      <span className="h-2 w-2 rounded-full bg-foreground-tertiary" aria-hidden="true" />
                    </div>
                    <p
                      data-metric
                      className="mt-2 text-[22px] font-bold leading-none text-foreground-secondary tabular-nums"
                    >
                      {formatCount(data.inactiveUsers)}
                    </p>
                    <p data-metric className="mt-1.5 text-[11.5px] text-foreground-tertiary tabular-nums">
                      {computeDisplayPercent(data.inactiveUsers, populationTotal)} of directory
                    </p>
                  </InnerPanel>

                  <InnerPanel className="p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                        Blocked Members
                      </span>
                      <span className="h-2 w-2 rounded-full bg-status-danger-solid" aria-hidden="true" />
                    </div>
                    <p
                      data-metric
                      className={cn(
                        'mt-2 text-[22px] font-bold leading-none tabular-nums',
                        data.blockedUsers > 0 ? 'text-status-danger-text' : 'text-foreground'
                      )}
                    >
                      {formatCount(data.blockedUsers)}
                    </p>
                    <p data-metric className="mt-1.5 text-[11.5px] text-foreground-tertiary tabular-nums">
                      {computeDisplayPercent(data.blockedUsers, populationTotal)} of directory
                    </p>
                  </InnerPanel>

                  <InnerPanel className="p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                        Today Joining
                      </span>
                      <span className="h-2 w-2 rounded-full bg-brand-primary" aria-hidden="true" />
                    </div>
                    <p
                      data-metric
                      className="mt-2 text-[22px] font-bold leading-none text-brand tabular-nums"
                    >
                      +{formatCount(data.todayJoining)}
                    </p>
                    <p className="mt-1.5 text-[11.5px] text-foreground-tertiary">
                      New registrations today (UTC)
                    </p>
                  </InnerPanel>
                </div>
              </div>
            </SurfaceCard>

            {/* Right — Treasury & Commission Throughput */}
            <SurfaceCard padding="lg" className="flex flex-col justify-between lg:col-span-6">
              <div>
                <SurfaceCardHeader
                  icon={<Landmark className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden="true" />}
                  title="Treasury & Commission Throughput"
                  subtitle="Approved business volume, direct adjustments, and commission reporting."
                  right={
                    <Link href="/console/security" className={LINK_BUTTON_SECONDARY_SM}>
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                      Reconciliation
                    </Link>
                  }
                />

                <div className="mt-5">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                    Approved Business Volume
                  </p>
                  <p
                    data-metric
                    title={formatExact6(data.approvedBusiness)}
                    className="mt-1 text-[28px] font-bold leading-none tracking-[-0.02em] text-brand tabular-nums"
                  >
                    {formatUsd(data.approvedBusiness)}
                  </p>
                  <p className="mt-1.5 text-[11.5px] text-foreground-tertiary">
                    Displayed at 2 dp · hover monetary figures for exact 6-decimal ledger precision.
                  </p>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <InnerPanel className="p-4">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                      Direct Credit Total
                    </span>
                    <p
                      data-metric
                      title={formatExact6(data.directCreditTotal)}
                      className="mt-2 text-[22px] font-bold leading-none text-foreground tabular-nums"
                    >
                      {formatUsd(data.directCreditTotal)}
                    </p>
                    <p className="mt-1.5 text-[11.5px] text-foreground-tertiary">
                      Cumulative operator credits
                    </p>
                  </InnerPanel>

                  <InnerPanel className="p-4">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                      USDT BEP20 Txns
                    </span>
                    <p
                      data-metric
                      className="mt-2 text-[22px] font-bold leading-none text-foreground tabular-nums"
                    >
                      {formatCount(data.usdtTxns)}
                    </p>
                    <p className="mt-1.5 text-[11.5px] text-foreground-tertiary">
                      Recorded on-chain deposits
                    </p>
                  </InnerPanel>

                  <InnerPanel className="p-4">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                      Pending Topups
                    </span>
                    <p
                      data-metric
                      className={cn(
                        'mt-2 text-[22px] font-bold leading-none tabular-nums',
                        data.pendingTopups > 0 ? 'text-status-warning-text' : 'text-foreground'
                      )}
                    >
                      {formatCount(data.pendingTopups)}
                    </p>
                    <p className="mt-1.5 text-[11.5px] text-foreground-tertiary">
                      Awaiting package activation
                    </p>
                  </InnerPanel>

                  <InnerPanel className="p-4">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                      Support Unread
                    </span>
                    <p
                      data-metric
                      className={cn(
                        'mt-2 text-[22px] font-bold leading-none tabular-nums',
                        data.supportInboxUnread > 0 ? 'text-status-info-text' : 'text-foreground'
                      )}
                    >
                      {formatCount(data.supportInboxUnread)}
                    </p>
                    <p className="mt-1.5 text-[11.5px] text-foreground-tertiary">
                      Open messages awaiting reply
                    </p>
                  </InnerPanel>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-2 border-t border-border-subtle pt-4 sm:grid-cols-3">
                <Link href="/console/commissions/roi" className={LINK_BUTTON_SECONDARY_SM}>
                  <TrendingUp className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                  ROI Reports
                </Link>
                <Link href="/console/commissions/level" className={LINK_BUTTON_SECONDARY_SM}>
                  <Layers className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                  Level Reports
                </Link>
                <Link href="/console/commissions/salary" className={LINK_BUTTON_SECONDARY_SM}>
                  <Award className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                  Salary Reports
                </Link>
              </div>
            </SurfaceCard>
          </div>
        </>
      ) : (
        <SurfaceCard padding="lg" className="flex flex-col items-start gap-4">
          <SurfaceCardHeader
            icon={<ShieldAlert className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden="true" />}
            title="Operations overview unavailable"
            subtitle="Live telemetry could not be loaded. Verify operator connectivity and retry."
          />
          <Button variant="secondary" size="sm" onClick={loadData} disabled={loading}>
            <RefreshCw
              className={cn('h-3.5 w-3.5 shrink-0', loading ? 'animate-spin' : '')}
              strokeWidth={1.5}
              aria-hidden="true"
            />
            Retry
          </Button>
        </SurfaceCard>
      )}
    </div>
  );
}
