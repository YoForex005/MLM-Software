'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowUp,
  BarChart3,
  CheckSquare,
  Clock,
  ExternalLink,
  FileCheck2,
  LayoutGrid,
  MessageSquare,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  Wallet,
} from 'lucide-react';
import {
  AppShell,
  BrandEmblem,
  Skeleton,
  SurfaceCard,
  type AppShellNavGroup,
} from '@/components/ui';
import { apiFetch, ApiError } from '@/lib/api-client';
import { useToast } from '@/lib/toast-context';
import { getAdminInitials, type AdminMeResponse } from './_lib/admin-helpers';

const ADMIN_NAV_GROUPS: AppShellNavGroup[] = [
  {
    label: 'Overview',
    icon: <LayoutGrid className="h-[18px] w-[18px]" strokeWidth={1.5} />,
    items: [
      {
        label: 'Dashboard',
        href: '/console',
        icon: <LayoutGrid className="h-[18px] w-[18px]" strokeWidth={1.5} />,
      },
    ],
  },
  {
    label: 'Members & CRM',
    icon: <Users className="h-[18px] w-[18px]" strokeWidth={1.5} />,
    items: [
      {
        label: 'All Members',
        href: '/console/members',
      },
    ],
  },
  {
    label: 'Finance & Deposits',
    icon: <Wallet className="h-[18px] w-[18px]" strokeWidth={1.5} />,
    items: [
      { label: 'Fund Requests', href: '/console/finance/fund-requests' },
      { label: 'USDT BEP20 Deposits', href: '/console/finance/usdt-deposits' },
      { label: 'Receiver Addresses', href: '/console/finance/receiver-addresses' },
      { label: 'Direct Credit', href: '/console/finance/direct-credit' },
      { label: 'Topups', href: '/console/finance/topups' },
      { label: 'Create Withdrawal', href: '/console/finance/create-withdrawal' },
      { label: 'Withdrawals Queue', href: '/console/finance/withdrawals' },
    ],
  },
  {
    label: 'Commissions & Rules',
    icon: <BarChart3 className="h-[18px] w-[18px]" strokeWidth={1.5} />,
    items: [
      { label: 'ROI Reports', href: '/console/commissions/roi' },
      { label: 'Level Reports', href: '/console/commissions/level' },
      { label: 'Salary Reports', href: '/console/commissions/salary' },
      { label: 'Compounding', href: '/console/commissions/compounding' },
      { label: 'Commission Rules', href: '/console/commissions/rules' },
    ],
  },
  {
    label: 'Support & Content',
    icon: <MessageSquare className="h-[18px] w-[18px]" strokeWidth={1.5} />,
    items: [
      { label: 'Support Inbox', href: '/console/support' },
      { label: 'Dashboard Popup', href: '/console/content/popup' },
    ],
  },
  {
    label: 'Security & Audit',
    icon: <ShieldCheck className="h-[18px] w-[18px]" strokeWidth={1.5} />,
    items: [
      {
        label: 'Security & Audit',
        href: '/console/security',
        icon: <ShieldCheck className="h-[18px] w-[18px]" strokeWidth={1.5} />,
      },
    ],
  },
];

const QUICK_APPS = [
  {
    label: 'Members',
    description: 'Search accounts and CRM profiles',
    href: '/console/members',
    icon: <Users className="h-3.5 w-3.5" strokeWidth={1.5} />,
  },
  {
    label: 'Fund Requests',
    description: 'Review manual deposit slips',
    href: '/console/finance/fund-requests',
    icon: <FileCheck2 className="h-3.5 w-3.5" strokeWidth={1.5} />,
  },
  {
    label: 'Withdrawals Queue',
    description: 'Maker-checker payout approvals',
    href: '/console/finance/withdrawals',
    icon: <CheckSquare className="h-3.5 w-3.5" strokeWidth={1.5} />,
  },
  {
    label: 'Commission Rules',
    description: 'Configure payout and plan tiers',
    href: '/console/commissions/rules',
    icon: <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.5} />,
  },
  {
    label: 'Support Inbox',
    description: 'Member tickets and responses',
    href: '/console/support',
    icon: <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.5} />,
  },
  {
    label: 'Security & Audit',
    description: 'Reconciliation and audit logs',
    href: '/console/security',
    icon: <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} />,
  },
];

function AdminShellSkeleton() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <div className="sticky top-0 flex h-14 shrink-0 items-center justify-between border-b border-border-subtle bg-surface-1 px-4">
        <div className="flex items-center gap-3">
          <Skeleton className="h-9 w-9 rounded-full" />
          <Skeleton className="h-4 w-36 rounded-md" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="hidden h-8 w-28 rounded-lg sm:block" />
          <Skeleton className="h-9 w-9 rounded-full" />
        </div>
      </div>
      <div className="flex flex-1">
        <div className="hidden w-[252px] shrink-0 border-r border-border-subtle bg-surface-1 p-3 xl:block">
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, idx) => (
              <Skeleton key={idx} className="h-10 w-full rounded-xl" />
            ))}
          </div>
        </div>
        <div className="mx-auto w-full max-w-[1440px] flex-1 space-y-5 px-4 py-6 md:px-6 lg:px-8">
          <Skeleton className="h-24 w-full rounded-2xl" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
          </div>
          <Skeleton className="h-72 w-full rounded-2xl" />
        </div>
      </div>
    </div>
  );
}

export default function AdminConsoleLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { toast } = useToast();
  const isLoginRoute = pathname === '/console/login';

  const [admin, setAdmin] = useState<AdminMeResponse | null>(null);
  const [loading, setLoading] = useState(!isLoginRoute);
  const [utcClock, setUtcClock] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    if (isLoginRoute) {
      return;
    }

    let active = true;
    let redirected = false;

    async function verifyOperator() {
      try {
        const data = await apiFetch<AdminMeResponse>('/api/v1/admin/auth/me', {
          skipAuthRefresh: false,
        });
        if (active) {
          setAdmin(data);
        }
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          redirected = true;
          if (active) {
            setAdmin(null);
          }
          router.replace('/console/login');
          return;
        }
        if (active) {
          toast({
            title: 'Unable to verify operator session',
            description: err instanceof Error ? err.message : 'Please try refreshing.',
            tone: 'danger',
          });
        }
      } finally {
        if (active && !redirected) {
          setLoading(false);
        }
      }
    }

    void verifyOperator();

    return () => {
      active = false;
    };
  }, [isLoginRoute, router, toast]);

  useEffect(() => {
    const updateClock = () => {
      setUtcClock(`${new Date().toISOString().slice(11, 19)} UTC`);
    };
    updateClock();
    const timer = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const breadcrumbs = (() => {
    for (const group of ADMIN_NAV_GROUPS) {
      for (const item of group.items) {
        if (
          pathname === item.href ||
          (item.href !== '/console' && pathname.startsWith(`${item.href}/`))
        ) {
          return [
            { label: 'Ops Console', href: '/console' },
            { label: group.label },
            { label: item.label, href: item.href },
          ];
        }
      }
    }
    return [{ label: 'Ops Console', href: '/console' }];
  })();

  const handleLogout = () => {
    if (loggingOut) return;
    setLoggingOut(true);
    void (async () => {
      try {
        await apiFetch('/api/v1/admin/auth/logout', { method: 'POST' });
        setAdmin(null);
        router.replace('/console/login');
      } catch (err) {
        toast({
          title: 'Logout failed',
          description: err instanceof Error ? err.message : 'Please try again.',
          tone: 'danger',
        });
      } finally {
        setLoggingOut(false);
      }
    })();
  };

  if (isLoginRoute) {
    return <>{children}</>;
  }

  if (loading || !admin) {
    return <AdminShellSkeleton />;
  }

  const publicPortalUrl = process.env.NEXT_PUBLIC_PORTAL_URL || '/signin';

  const opsFooter = (
    <SurfaceCard padding="lg" className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
        <div className="space-y-3">
          <div className="flex items-center gap-2.5">
            <BrandEmblem size={28} />
            <div className="min-w-0">
              <p className="truncate text-[13.5px] font-semibold tracking-tight text-foreground">
                Vantora Ops Console
              </p>
              <p className="truncate text-[11px] font-medium uppercase tracking-[0.06em] text-foreground-tertiary">
                Isolated Administrative Gateway
              </p>
            </div>
          </div>
          <p className="max-w-[360px] text-[12px] leading-[1.55] text-foreground-tertiary">
            All operator sessions, manual credits, commission rule changes, payout approvals,
            and read-only impersonation handoffs are immutably recorded in the double-entry
            audit ledger.
          </p>
        </div>

        <div className="space-y-2.5">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-foreground-tertiary">
            Finance &amp; Deposits
          </p>
          <ul className="space-y-1.5 text-[12.5px] text-foreground-secondary">
            <li>
              <Link href="/console/finance/fund-requests" className="transition-colors hover:text-foreground">
                Fund Requests
              </Link>
            </li>
            <li>
              <Link href="/console/finance/usdt-deposits" className="transition-colors hover:text-foreground">
                USDT BEP20 Deposits
              </Link>
            </li>
            <li>
              <Link href="/console/finance/withdrawals" className="transition-colors hover:text-foreground">
                Withdrawals Queue
              </Link>
            </li>
          </ul>
        </div>

        <div className="space-y-2.5">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-foreground-tertiary">
            Commissions &amp; Rules
          </p>
          <ul className="space-y-1.5 text-[12.5px] text-foreground-secondary">
            <li>
              <Link href="/console/commissions/roi" className="transition-colors hover:text-foreground">
                ROI Reports
              </Link>
            </li>
            <li>
              <Link href="/console/commissions/level" className="transition-colors hover:text-foreground">
                Level Reports
              </Link>
            </li>
            <li>
              <Link href="/console/commissions/rules" className="transition-colors hover:text-foreground">
                Commission Rules
              </Link>
            </li>
          </ul>
        </div>

        <div className="space-y-2.5">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-foreground-tertiary">
            Operations &amp; Audit
          </p>
          <ul className="space-y-1.5 text-[12.5px] text-foreground-secondary">
            <li>
              <Link href="/console/members" className="transition-colors hover:text-foreground">
                All Members
              </Link>
            </li>
            <li>
              <Link href="/console/support" className="transition-colors hover:text-foreground">
                Support Inbox
              </Link>
            </li>
            <li>
              <Link href="/console/security" className="transition-colors hover:text-foreground">
                Security &amp; Audit
              </Link>
            </li>
          </ul>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4 text-[12px] text-foreground-tertiary">
        <div className="flex flex-wrap items-center gap-2 tabular-nums">
          <span>© 2026 Vantora Asset Management</span>
          <span aria-hidden="true">•</span>
          <span>Isolated Ops Host</span>
        </div>
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-default bg-surface-2 px-3 text-[12px] font-medium text-foreground-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-foreground max-md:min-h-[44px]"
        >
          <span>Back to top</span>
          <ArrowUp className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
    </SurfaceCard>
  );

  return (
    <AppShell
      portal="admin"
      breadcrumbs={breadcrumbs}
      navGroups={ADMIN_NAV_GROUPS}
      user={{
        name: admin.fullName || admin.username || 'Operator',
        subtitle: admin.role || 'ops',
        initials: getAdminInitials(admin.fullName || admin.username),
      }}
      statusPill={{
        label: utcClock || '--:--:-- UTC',
        icon: <Clock className="h-3.5 w-3.5 text-brand" strokeWidth={1.5} />,
      }}
      supportHref="/console/support"
      securityHref="/console/security"
      quickApps={QUICK_APPS}
      onLogout={handleLogout}
      headerRight={
        <Link
          href={publicPortalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="hidden h-8 items-center gap-1.5 rounded-lg border border-border-default bg-surface-1 px-2.5 text-[12px] font-medium text-foreground-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-foreground sm:inline-flex"
        >
          <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          <span className="whitespace-nowrap">Public Site</span>
        </Link>
      }
      footer={opsFooter}
    >
      {children}
    </AppShell>
  );
}
