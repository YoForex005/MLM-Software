'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Zap,
  FilePlus2,
  ArrowLeftRight,
  ArrowUpFromLine,
  MessageSquare,
  Copy,
  Check,
  ExternalLink,
  Share2,
  Mail,
  Users,
  GitBranch,
  TrendingUp,
  Layers,
  Award,
  Wallet,
  Coins,
  ShieldCheck,
} from 'lucide-react';
import {
  Button,
  DonutProgressRing,
  KpiCard,
  MonospaceField,
  PageHeader,
  SectionHeader,
  SettingsGroup,
  SettingsRow,
  Skeleton,
  StatusChip,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import { computeCapPercent, mapStatusTone } from '../_lib/member-helpers';

interface DashboardSnapshot {
  member: {
    memberCode: string;
    fullName: string;
    email: string;
    mobileNo: string;
    rank: string;
    status: string;
    joinedAt: string;
    activationDate: string | null;
    sponsorCode: string | null;
    sponsorName: string | null;
    payoutAddress: string | null;
  };
  kpis: {
    totalPurchase: string;
    directTeam: number;
    leftTeam: number;
    rightTeam: number;
    roiIncome: string;
    levelIncome: string;
    salaryIncome: string;
    fundWallet: string;
    withdrawalBalance: string;
  };
  earningCap: {
    totalEarned: string;
    maxEarningCap: string;
    multiplier: string;
  };
  business: {
    directBusiness: string;
    leftBusiness: string;
    rightBusiness: string;
    activeIds: number;
    inactiveIds: number;
    totalWithdrawal: string;
  };
  referralUrl: string;
}

export default function MemberDashboardPage() {
  const { toast } = useToast();
  const [data, setData] = useState<DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<DashboardSnapshot>('/api/v1/member/dashboard');
      setData(res);
    } catch (err) {
      toast({
        title: 'Failed to load dashboard',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadDashboard();
    });
  }, [loadDashboard]);

  const signupLink =
    data?.referralUrl ||
    (typeof window !== 'undefined' && data?.member.memberCode
      ? `${window.location.origin}/signup?code=${encodeURIComponent(data.member.memberCode)}`
      : data?.member.memberCode
        ? `/signup?code=${encodeURIComponent(data.member.memberCode)}`
        : '');

  const handleCopy = async () => {
    if (!signupLink) return;
    try {
      await navigator.clipboard.writeText(signupLink);
      setCopied(true);
      toast({ title: 'Referral link copied', tone: 'success' });
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast({ title: 'Copy failed', description: 'Please copy the link manually.', tone: 'warning' });
    }
  };

  if (loading && !data) {
    return (
      <div className="mx-auto max-w-[1440px] space-y-6">
        <Skeleton className="h-10 w-72" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 9 }).map((_, idx) => (
            <Skeleton key={idx} className="h-24 w-full" />
          ))}
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-[1440px]">
        <PageHeader title="Member Overview" onRefresh={loadDashboard} />
        <div className="mt-6 rounded-md border border-border-default bg-surface-1 p-6 text-sm text-foreground-tertiary">
          Dashboard metrics are temporarily unavailable. Use the refresh button to retry.
        </div>
      </div>
    );
  }

  const capPct = computeCapPercent(data.earningCap.totalEarned, data.earningCap.maxEarningCap);
  const capTone = capPct >= 90 ? 'danger' : capPct >= 70 ? 'warning' : 'brand';
  const partitionBalanced =
    data.kpis.leftTeam + data.kpis.rightTeam === data.business.activeIds + data.business.inactiveIds;
  const shareText = encodeURIComponent(`Join Vantora Asset Management using my referral link: ${signupLink}`);
  const encodedUrl = encodeURIComponent(signupLink);

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title={`Welcome, ${data.member.fullName}`}
        subtitle={`Member ID ${data.member.memberCode} · Joined ${formatDateTime(data.member.joinedAt)}`}
        onRefresh={loadDashboard}
        refreshing={loading}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip status={data.member.rank || 'New Member'} tone="brand" />
            <StatusChip status={data.member.status} tone={mapStatusTone(data.member.status)} />
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="rounded-md border border-border-default bg-surface-1 p-4 lg:col-span-6">
          <SectionHeader
            title="Quick Actions"
            description="Execute core portfolio, deposit, transfer, and support operations."
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/packages/activate">
              <Button variant="primary" size="sm">
                <Zap className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                Top Up
              </Button>
            </Link>
            <Link href="/deposits/manual">
              <Button variant="secondary" size="sm">
                <FilePlus2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                Fund Request
              </Button>
            </Link>
            <Link href="/wallets/transfer-fund">
              <Button variant="secondary" size="sm">
                <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                Transfer Fund
              </Button>
            </Link>
            <Link href="/withdrawals">
              <Button variant="secondary" size="sm">
                <ArrowUpFromLine className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                Withdrawal
              </Button>
            </Link>
            <Link href="/support">
              <Button variant="secondary" size="sm">
                <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                Support Chat
              </Button>
            </Link>
          </div>
        </div>

        <div className="rounded-md border border-border-default bg-surface-1 p-4 lg:col-span-6">
          <SectionHeader
            title="Referral Link"
            description="New signups inherit your sponsor lineage and receive a VNT member identifier."
          />
          <div className="mt-3 flex flex-col gap-2.5">
            <MonospaceField value={signupLink} copyable={false} className="w-full min-w-0" />
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={handleCopy}>
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-status-success-text" strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                )}
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <a
                href={signupLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1 rounded-sm border border-border-default bg-surface-2 px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-hover"
              >
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                Open
              </a>
              <a
                href={`https://wa.me/?text=${shareText}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Share referral link on WhatsApp"
                className="inline-flex h-8 items-center gap-1 rounded-sm border border-border-default bg-surface-2 px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-hover"
              >
                <Share2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                WhatsApp
              </a>
              <a
                href={`https://t.me/share/url?url=${encodedUrl}&text=${encodeURIComponent('Join Vantora Asset Management')}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Share referral link on Telegram"
                className="inline-flex h-8 items-center gap-1 rounded-sm border border-border-default bg-surface-2 px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-hover"
              >
                Telegram
              </a>
              <a
                href={`mailto:?subject=${encodeURIComponent('Vantora Asset Management Invitation')}&body=${shareText}`}
                aria-label="Share referral link via Email"
                className="inline-flex h-8 items-center gap-1 rounded-sm border border-border-default bg-surface-2 px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-hover"
              >
                <Mail className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                Email
              </a>
            </div>
          </div>
        </div>
      </div>

      <section aria-label="Key performance indicators">
        <SectionHeader
          title="Portfolio & Network KPIs"
          description="Summary figures display 2 dp; hover any amount for exact 6-decimal ledger precision."
        />
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Link href="/packages/history" className="block">
            <KpiCard
              label="Total Purchase"
              value={formatUsd(data.kpis.totalPurchase)}
              exactTooltip={formatExact6(data.kpis.totalPurchase)}
              icon={<Coins className="h-4 w-4" strokeWidth={1.5} />}
            />
          </Link>
          <Link href="/network/direct" className="block">
            <KpiCard
              label="Direct Team"
              value={data.kpis.directTeam.toLocaleString('en-US')}
              icon={<Users className="h-4 w-4" strokeWidth={1.5} />}
            />
          </Link>
          <Link href="/network/tree" className="block">
            <KpiCard
              label="Left Team"
              value={data.kpis.leftTeam.toLocaleString('en-US')}
              icon={<GitBranch className="h-4 w-4" strokeWidth={1.5} />}
            />
          </Link>
          <Link href="/network/tree" className="block">
            <KpiCard
              label="Right Team"
              value={data.kpis.rightTeam.toLocaleString('en-US')}
              icon={<GitBranch className="h-4 w-4" strokeWidth={1.5} />}
            />
          </Link>
          <Link href="/income/roi" className="block">
            <KpiCard
              label="ROI Income"
              value={formatUsd(data.kpis.roiIncome)}
              exactTooltip={formatExact6(data.kpis.roiIncome)}
              tone="success"
              icon={<TrendingUp className="h-4 w-4" strokeWidth={1.5} />}
            />
          </Link>
          <Link href="/income/level" className="block">
            <KpiCard
              label="Level Income"
              value={formatUsd(data.kpis.levelIncome)}
              exactTooltip={formatExact6(data.kpis.levelIncome)}
              tone="success"
              icon={<Layers className="h-4 w-4" strokeWidth={1.5} />}
            />
          </Link>
          <Link href="/income/salary" className="block">
            <KpiCard
              label="Salary Income"
              value={formatUsd(data.kpis.salaryIncome)}
              exactTooltip={formatExact6(data.kpis.salaryIncome)}
              tone="success"
              icon={<Award className="h-4 w-4" strokeWidth={1.5} />}
            />
          </Link>
          <Link href="/deposits/usdt" className="block">
            <KpiCard
              label="Fund Wallet"
              value={formatUsd(data.kpis.fundWallet)}
              exactTooltip={formatExact6(data.kpis.fundWallet)}
              icon={<Wallet className="h-4 w-4" strokeWidth={1.5} />}
            />
          </Link>
          <Link href="/withdrawals" className="block">
            <KpiCard
              label="Withdrawal Balance"
              value={formatUsd(data.kpis.withdrawalBalance)}
              exactTooltip={formatExact6(data.kpis.withdrawalBalance)}
              tone="brand"
              icon={<ShieldCheck className="h-4 w-4" strokeWidth={1.5} />}
            />
          </Link>
        </div>
      </section>

      <div className="space-y-2.5">
        <SectionHeader
          title="Earning Cap Utilization"
          description={`Enforced atomically at ${data.earningCap.multiplier}× subscription principal across eligible commission streams.`}
        />
        <SettingsGroup>
          <SettingsRow
            label="Cumulative Eligible Earnings"
            description={`${formatUsd(data.earningCap.totalEarned)} earned of ${formatUsd(data.earningCap.maxEarningCap)} maximum cap (exact: ${formatExact6(data.earningCap.totalEarned)} / ${formatExact6(data.earningCap.maxEarningCap)}).`}
            right={<DonutProgressRing percent={capPct} tone={capTone} size={32} showPercent={true} />}
          />
        </SettingsGroup>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-md border border-border-default bg-surface-1 p-4">
          <SectionHeader
            title="Profile Snapshot"
            action={
              <Link href="/settings/wallet" className="text-xs font-medium text-brand underline-offset-2 hover:underline">
                Manage Wallet
              </Link>
            }
          />
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-border-default text-xs font-semibold text-foreground">
                  <th className="py-2 pr-4">Field</th>
                  <th className="py-2 text-right">Value</th>
                </tr>
              </thead>
              <tbody>
                {[
                  { k: 'Current Rank', v: data.member.rank || 'New Member', mono: false },
                  {
                    k: 'Account Status',
                    v: data.member.status
                      .replaceAll('_', ' ')
                      .replace(/\b\w/g, (char) => char.toUpperCase()),
                    mono: false,
                  },
                  { k: 'Member ID', v: data.member.memberCode, mono: true },
                  { k: 'Sponsor ID', v: data.member.sponsorCode || '—', mono: true },
                  { k: 'Sponsor Name', v: data.member.sponsorName || '—', mono: false },
                  { k: 'Joined Date', v: formatDateTime(data.member.joinedAt), mono: false },
                  { k: 'Activation Date', v: data.member.activationDate ? formatDateTime(data.member.activationDate) : 'Not activated', mono: false },
                  { k: 'Bound USDT BEP20', v: data.member.payoutAddress || 'Not bound', mono: true },
                ].map((row) => (
                  <tr key={row.k} className="border-b border-border-subtle last:border-b-0">
                    <td className="py-3 pr-4 text-foreground-secondary">{row.k}</td>
                    <td
                      className={`py-3 text-right tabular-nums text-foreground ${
                        row.mono ? 'font-mono text-xs break-all' : 'font-medium'
                      }`}
                    >
                      {row.v}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-md border border-border-default bg-surface-1 p-4">
          <SectionHeader
            title="Business Snapshot"
            action={
              <StatusChip
                status={partitionBalanced ? 'Tree Balanced' : 'Check Variance'}
                tone={partitionBalanced ? 'success' : 'warning'}
              />
            }
          />
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-border-default text-xs font-semibold text-foreground">
                  <th className="py-2 pr-4">Metric</th>
                  <th className="py-2 text-right">Amount / Count</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-border-subtle">
                  <td className="py-3 pr-4 text-foreground-secondary">Direct Business</td>
                  <td className="py-3 text-right font-semibold tabular-nums text-foreground" title={formatExact6(data.business.directBusiness)}>
                    {formatUsd(data.business.directBusiness)}
                  </td>
                </tr>
                <tr className="border-b border-border-subtle">
                  <td className="py-3 pr-4 text-foreground-secondary">Left Business</td>
                  <td className="py-3 text-right font-semibold tabular-nums text-foreground" title={formatExact6(data.business.leftBusiness)}>
                    {formatUsd(data.business.leftBusiness)}
                  </td>
                </tr>
                <tr className="border-b border-border-subtle">
                  <td className="py-3 pr-4 text-foreground-secondary">Right Business</td>
                  <td className="py-3 text-right font-semibold tabular-nums text-foreground" title={formatExact6(data.business.rightBusiness)}>
                    {formatUsd(data.business.rightBusiness)}
                  </td>
                </tr>
                <tr className="border-b border-border-subtle">
                  <td className="py-3 pr-4 text-foreground-secondary">Active IDs</td>
                  <td className="py-3 text-right font-semibold tabular-nums text-status-success-text">
                    {data.business.activeIds.toLocaleString('en-US')}
                  </td>
                </tr>
                <tr className="border-b border-border-subtle">
                  <td className="py-3 pr-4 text-foreground-secondary">Inactive IDs</td>
                  <td className="py-3 text-right font-semibold tabular-nums text-foreground">
                    {data.business.inactiveIds.toLocaleString('en-US')}
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-foreground-secondary">Total Withdrawal</td>
                  <td className="py-3 text-right font-semibold tabular-nums text-foreground" title={formatExact6(data.business.totalWithdrawal)}>
                    {formatUsd(data.business.totalWithdrawal)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs tabular-nums text-foreground-tertiary">
            Binary invariant: Left ({data.kpis.leftTeam}) + Right ({data.kpis.rightTeam}) = Active ({data.business.activeIds}) + Inactive ({data.business.inactiveIds}).
          </p>
        </div>
      </div>
    </div>
  );
}
