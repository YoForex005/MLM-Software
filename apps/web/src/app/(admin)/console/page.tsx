'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Users,
  UserPlus,
  UserCheck,
  UserMinus,
  FileCheck2,
  Coins,
  BadgePlus,
  Zap,
  CheckSquare,
  MessageSquare,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Button,
  KpiCard,
  PageHeader,
  SectionHeader,
  Skeleton,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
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

export default function AdminDashboardPage() {
  const { toast } = useToast();
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<AdminDashboardData>('/api/v1/admin/dashboard');
      setData(res);
    } catch (err) {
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

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Operations Dashboard"
        subtitle="Live platform telemetry, pending financial queues, and double-entry business totals."
        onRefresh={loadData}
        refreshing={loading}
      />

      {/* Quick Access Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-border-default bg-surface-1 p-3">
        <span className="mr-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-foreground-tertiary">
          Quick Access
        </span>
        <Link href="/console/members">
          <Button variant="secondary" size="sm">
            <Users className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            Members
          </Button>
        </Link>
        <Link href="/console/finance/fund-requests">
          <Button variant="secondary" size="sm">
            <FileCheck2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            Fund Queue
          </Button>
        </Link>
        <Link href="/console/finance/withdrawals">
          <Button variant="primary" size="sm">
            <CheckSquare className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            Withdrawals Queue
          </Button>
        </Link>
        <Link href="/console/commissions/rules">
          <Button variant="secondary" size="sm">
            <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            Commission Rules
          </Button>
        </Link>
        <Link href="/console/support">
          <Button variant="secondary" size="sm">
            <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            Support Inbox
          </Button>
        </Link>
        <Link href="/console/security">
          <Button variant="secondary" size="sm">
            <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            Reconciliation
          </Button>
        </Link>
      </div>

      {/* Section KPI Cards */}
      {loading && !data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {Array.from({ length: 10 }).map((_, idx) => (
            <Skeleton key={idx} className="h-24 w-full" />
          ))}
        </div>
      ) : data ? (
        <>
          <section className="space-y-3">
            <SectionHeader title="Operational Queues & Member Counts" />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Link href="/console/members" className="block">
                <KpiCard
                  label="All Members"
                  value={data.allMembers.toLocaleString('en-US')}
                  icon={<Users className="h-4 w-4" strokeWidth={1.5} />}
                />
              </Link>
              <Link href="/console/members?tab=today" className="block">
                <KpiCard
                  label="Today Joining"
                  value={data.todayJoining.toLocaleString('en-US')}
                  tone="brand"
                  icon={<UserPlus className="h-4 w-4" strokeWidth={1.5} />}
                />
              </Link>
              <Link href="/console/members?tab=active" className="block">
                <KpiCard
                  label="Active"
                  value={data.activeUsers.toLocaleString('en-US')}
                  tone="success"
                  icon={<UserCheck className="h-4 w-4" strokeWidth={1.5} />}
                />
              </Link>
              <Link href="/console/members?tab=inactive" className="block">
                <KpiCard
                  label="Inactive"
                  value={data.inactiveUsers.toLocaleString('en-US')}
                  icon={<UserMinus className="h-4 w-4" strokeWidth={1.5} />}
                />
              </Link>
              <Link href="/console/finance/fund-requests" className="block">
                <KpiCard
                  label="Pending Funds"
                  value={data.pendingFunds.toLocaleString('en-US')}
                  tone={data.pendingFunds > 0 ? 'warning' : 'default'}
                  icon={<FileCheck2 className="h-4 w-4" strokeWidth={1.5} />}
                />
              </Link>
              <Link href="/console/finance/usdt-deposits" className="block">
                <KpiCard
                  label="USDT Txns"
                  value={data.usdtTxns.toLocaleString('en-US')}
                  icon={<Coins className="h-4 w-4" strokeWidth={1.5} />}
                />
              </Link>
              <Link href="/console/finance/direct-credit" className="block">
                <KpiCard
                  label="Direct Credit"
                  value={formatUsd(data.directCreditTotal)}
                  exactTooltip={formatExact6(data.directCreditTotal)}
                  icon={<BadgePlus className="h-4 w-4" strokeWidth={1.5} />}
                />
              </Link>
              <Link href="/console/finance/topups" className="block">
                <KpiCard
                  label="Pending Topups"
                  value={data.pendingTopups.toLocaleString('en-US')}
                  tone={data.pendingTopups > 0 ? 'warning' : 'default'}
                  icon={<Zap className="h-4 w-4" strokeWidth={1.5} />}
                />
              </Link>
              <Link href="/console/finance/withdrawals" className="block">
                <KpiCard
                  label="Pending Withdrawals"
                  value={data.pendingWithdrawals.toLocaleString('en-US')}
                  tone={data.pendingWithdrawals > 0 ? 'warning' : 'default'}
                  icon={<CheckSquare className="h-4 w-4" strokeWidth={1.5} />}
                />
              </Link>
              <Link href="/console/support" className="block">
                <KpiCard
                  label="Support Inbox"
                  value={data.supportInboxUnread.toLocaleString('en-US')}
                  tone={data.supportInboxUnread > 0 ? 'brand' : 'default'}
                  icon={<MessageSquare className="h-4 w-4" strokeWidth={1.5} />}
                />
              </Link>
            </div>
          </section>

          {/* Bottom Live Summary Strip */}
          <section aria-label="Live summary strip" className="space-y-2">
            <SectionHeader title="Live Summary Strip" description="Baseline snapshot across directory partition, queues, and approved business." />
            <div className="grid divide-y divide-border-subtle overflow-hidden rounded-md border border-border-default bg-surface-1 sm:grid-cols-2 sm:divide-x lg:grid-cols-4 xl:grid-cols-8 xl:divide-y-0">
              {[
                { label: 'Total Users', value: data.allMembers.toLocaleString('en-US'), cls: 'text-foreground' },
                { label: 'Active', value: data.activeUsers.toLocaleString('en-US'), cls: 'text-status-success-text' },
                { label: 'Inactive', value: data.inactiveUsers.toLocaleString('en-US'), cls: 'text-foreground-secondary' },
                { label: 'Blocked', value: data.blockedUsers.toLocaleString('en-US'), cls: data.blockedUsers > 0 ? 'text-status-danger-text' : 'text-foreground' },
                { label: 'Pending Funds', value: data.pendingFunds.toLocaleString('en-US'), cls: data.pendingFunds > 0 ? 'text-status-warning-text' : 'text-foreground' },
                { label: 'Pending Topups', value: data.pendingTopups.toLocaleString('en-US'), cls: data.pendingTopups > 0 ? 'text-status-warning-text' : 'text-foreground' },
                { label: 'Pending Withdrawals', value: data.pendingWithdrawals.toLocaleString('en-US'), cls: data.pendingWithdrawals > 0 ? 'text-status-warning-text' : 'text-foreground' },
                { label: 'Approved Business', value: formatUsd(data.approvedBusiness), cls: 'text-brand', title: formatExact6(data.approvedBusiness) },
              ].map((item) => (
                <div key={item.label} className="px-4 py-3.5">
                  <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-foreground-tertiary">
                    {item.label}
                  </p>
                  <p
                    className={`mt-1 text-base font-semibold tabular-nums ${item.cls}`}
                    title={item.title}
                  >
                    {item.value}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
