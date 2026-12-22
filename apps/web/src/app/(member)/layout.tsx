'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowLeftRight,
  ArrowUpFromLine,
  Award,
  BarChart3,
  CalendarRange,
  Coins,
  Eye,
  FilePlus2,
  GitBranch,
  HelpCircle,
  History,
  Layers,
  LayoutGrid,
  Mail,
  MessageSquare,
  Network,
  Send,
  Settings,
  ShieldCheck,
  TrendingUp,
  UserCircle,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import {
  AppShell,
  Button,
  Modal,
  Skeleton,
  SurfaceCard,
  type AppShellNavGroup,
} from '@/components/ui';
import { BrandEmblem } from '@/components/ui/brand-lockup';
import { apiFetch, ApiError } from '@/lib/api-client';
import { formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import { getInitials, type MemberMeResponse } from './_lib/member-helpers';

const MEMBER_NAV_GROUPS: AppShellNavGroup[] = [
  {
    label: 'Overview',
    icon: <LayoutGrid className="h-[18px] w-[18px]" strokeWidth={1.5} />,
    items: [
      {
        label: 'Dashboard',
        href: '/dashboard',
        icon: <LayoutGrid className="h-[18px] w-[18px]" strokeWidth={1.5} />,
      },
    ],
  },
  {
    label: 'Network',
    icon: <Users className="h-[18px] w-[18px]" strokeWidth={1.5} />,
    items: [
      { label: 'Direct Team', href: '/network/direct', icon: <Users className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Downline Network', href: '/network/downline', icon: <Network className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Binary Tree', href: '/network/tree', icon: <GitBranch className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Monthly Business', href: '/network/monthly-business', icon: <CalendarRange className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Payments & Wallet',
    icon: <Wallet className="h-[18px] w-[18px]" strokeWidth={1.5} />,
    items: [
      { label: 'USDT BEP20 Deposit', href: '/deposits/usdt', icon: <Coins className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Manual Fund Request', href: '/deposits/manual', icon: <FilePlus2 className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Transfer Fund', href: '/wallets/transfer-fund', icon: <ArrowLeftRight className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Income to Fund', href: '/wallets/transfer-income', icon: <Send className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Withdrawals', href: '/withdrawals', icon: <ArrowUpFromLine className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Packages',
    icon: <Layers className="h-[18px] w-[18px]" strokeWidth={1.5} />,
    items: [
      { label: 'Activate / Upgrade', href: '/packages/activate', icon: <Zap className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Topup History', href: '/packages/history', icon: <History className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Analytics & Income',
    icon: <BarChart3 className="h-[18px] w-[18px]" strokeWidth={1.5} />,
    items: [
      { label: 'ROI Income', href: '/income/roi', icon: <TrendingUp className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Level Commission', href: '/income/level', icon: <Layers className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Salary Rewards', href: '/income/salary', icon: <Award className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Support Hub',
    icon: <HelpCircle className="h-[18px] w-[18px]" strokeWidth={1.5} />,
    items: [{ label: 'Support Desk', href: '/support', icon: <MessageSquare className="h-4 w-4" strokeWidth={1.5} /> }],
  },
  {
    label: 'Settings',
    icon: <Settings className="h-[18px] w-[18px]" strokeWidth={1.5} />,
    items: [
      { label: 'Profile', href: '/profile', icon: <UserCircle className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Payout Wallet', href: '/settings/wallet', icon: <Wallet className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Security & Passwords', href: '/settings/security', icon: <ShieldCheck className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
];

const MEMBER_QUICK_APPS = [
  {
    label: 'USDT BEP20',
    href: '/deposits/usdt',
    icon: <Coins className="h-4 w-4" strokeWidth={1.5} />,
  },
  {
    label: 'Manual Deposit',
    href: '/deposits/manual',
    icon: <FilePlus2 className="h-4 w-4" strokeWidth={1.5} />,
  },
  {
    label: 'Withdrawals',
    href: '/withdrawals',
    icon: <ArrowUpFromLine className="h-4 w-4" strokeWidth={1.5} />,
  },
  {
    label: 'Activate Package',
    href: '/packages/activate',
    icon: <Zap className="h-4 w-4" strokeWidth={1.5} />,
  },
  {
    label: 'Binary Tree',
    href: '/network/tree',
    icon: <GitBranch className="h-4 w-4" strokeWidth={1.5} />,
  },
  {
    label: 'Transfer Fund',
    href: '/wallets/transfer-fund',
    icon: <ArrowLeftRight className="h-4 w-4" strokeWidth={1.5} />,
  },
];

const FOOTER_COLUMNS = [
  {
    heading: 'Portfolio & Funds',
    spanClass: 'lg:col-span-3',
    links: [
      { label: 'Dashboard', href: '/dashboard' },
      { label: 'USDT BEP20 Deposit', href: '/deposits/usdt' },
      { label: 'Activate Package', href: '/packages/activate' },
      { label: 'Withdrawals', href: '/withdrawals' },
    ],
  },
  {
    heading: 'Network & Income',
    spanClass: 'lg:col-span-3',
    links: [
      { label: 'Binary Tree', href: '/network/tree' },
      { label: 'Direct Team', href: '/network/direct' },
      { label: 'ROI Income', href: '/income/roi' },
      { label: 'Salary Rewards', href: '/income/salary' },
    ],
  },
  {
    heading: 'Support & Account',
    spanClass: 'lg:col-span-2',
    links: [
      { label: 'Help Desk', href: '/support' },
      { label: 'Security Settings', href: '/settings/security' },
      { label: 'Payout Wallet', href: '/settings/wallet' },
      { label: 'Profile', href: '/profile' },
    ],
  },
];

function formatUsdCompact(val: string | number): string {
  return formatUsd(val).replace('$', '');
}

function MemberShellSkeleton() {
  return (
    <div className="flex min-h-screen bg-canvas">
      <div className="hidden w-[252px] shrink-0 border-r border-border-subtle bg-sidebar p-4 xl:block">
        <Skeleton className="mb-6 h-10 w-40" />
        <div className="space-y-2">
          {Array.from({ length: 10 }).map((_, idx) => (
            <Skeleton key={idx} className="h-8 w-full" />
          ))}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-14 items-center justify-between border-b border-border-subtle bg-sidebar px-4">
          <Skeleton className="h-8 w-8 rounded-full" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-8 w-28 rounded-full" />
            <Skeleton className="h-8 w-8 rounded-full" />
            <Skeleton className="h-8 w-8 rounded-full" />
          </div>
        </div>
        <div className="mx-auto w-full max-w-[1440px] flex-1 p-6">
          <Skeleton className="mb-6 h-32 w-full rounded-2xl" />
          <div className="grid gap-4 sm:grid-cols-3">
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function MemberLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { toast } = useToast();
  const [me, setMe] = useState<MemberMeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [popupDismissed, setPopupDismissed] = useState(false);
  const [endingImp, setEndingImp] = useState(false);

  useEffect(() => {
    let active = true;
    let redirected = false;

    async function loadMe() {
      try {
        const data = await apiFetch<MemberMeResponse>('/api/v1/auth/me');
        if (active) {
          setMe(data);
        }
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError) {
          if (err.status === 401) {
            redirected = true;
            router.replace('/signin');
            return;
          }
          if (err.status === 403) {
            if (err.code === 'LEGACY_PASSWORD_SETUP_REQUIRED') {
              redirected = true;
              router.replace('/legacy-setup');
              return;
            }
            if (err.code === 'ACCOUNT_BLOCKED' || err.code === 'ACCOUNT_SUSPENDED') {
              redirected = true;
              router.replace('/signin?error=suspended');
              return;
            }
          }
        }
        toast({
          title: 'Unable to load session',
          description: err instanceof Error ? err.message : 'Please try refreshing.',
          tone: 'danger',
        });
      } finally {
        if (active && !redirected) {
          setLoading(false);
        }
      }
    }

    void loadMe();

    return () => {
      active = false;
    };
  }, [router, toast]);

  const breadcrumbs = (() => {
    for (const group of MEMBER_NAV_GROUPS) {
      const match = group.items.find(
        (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
      );
      if (match) {
        return [
          { label: 'Member Portal', href: '/dashboard' },
          { label: group.label },
          { label: match.label, href: match.href },
        ];
      }
    }
    return [{ label: 'Member Portal', href: '/dashboard' }];
  })();

  const handleDismissPopup = async () => {
    setPopupDismissed(true);
    if (!me?.activePopup?.id) return;
    try {
      await apiFetch(`/api/v1/member/popups/${encodeURIComponent(me.activePopup.id)}/dismiss`, {
        method: 'POST',
      });
    } catch {
      // Dismiss locally even if read-only impersonation blocks persistence.
    }
  };

  const handleNotificationsClick = () => {
    if (me?.activePopup?.imageUrl) {
      setPopupDismissed(false);
      return;
    }
    router.push('/support');
  };

  const handleEndImpersonation = async () => {
    setEndingImp(true);
    try {
      await apiFetch('/api/v1/auth/impersonation/end', { method: 'POST' });
      toast({
        title: 'Impersonation session ended',
        description: 'Read-only member view has been closed.',
        tone: 'info',
      });
      router.replace('/signin');
    } catch (err) {
      toast({
        title: 'Could not end impersonation',
        description: err instanceof Error ? err.message : 'Please close this browser tab.',
        tone: 'danger',
      });
    } finally {
      setEndingImp(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
      router.replace('/signin');
    } catch (err) {
      toast({
        title: 'Logout failed',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    }
  };

  const handleBackToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (loading || !me) {
    return <MemberShellSkeleton />;
  }

  const banner = me.impersonation?.active ? (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-status-warning-border bg-status-warning-bg px-4 py-2 text-xs text-status-warning-text"
    >
      <div className="flex items-center gap-2">
        <Eye className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
        <span className="font-semibold">Read-Only Impersonation Active</span>
        <span className="text-foreground-secondary">
          Viewing <span className="font-mono font-medium text-foreground">{me.memberCode}</span>. All transfers, topups, withdrawals, password changes, and chat sends are blocked.
        </span>
      </div>
      <Button
        variant="secondary"
        size="sm"
        loading={endingImp}
        onClick={handleEndImpersonation}
      >
        <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
        End Impersonation
      </Button>
    </div>
  ) : undefined;

  const footer = (
    <footer aria-label="Portal footer">
      <SurfaceCard padding="none" className="p-6 md:p-7">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2.5 rounded-sm text-foreground"
            >
              <BrandEmblem size={32} />
              <span className="text-[15px] font-semibold leading-tight tracking-[-0.015em]">
                Vantora Asset Management
              </span>
            </Link>
            <p className="mt-3 max-w-[300px] text-[12.5px] leading-[1.6] text-foreground-tertiary">
              Capital With A Global Perspective — Manage your wallets, deposits, and network from one secure portal.
            </p>
            <Link
              href="/support"
              className="mt-3.5 inline-flex items-center gap-1.5 rounded-sm text-[12.5px] text-foreground-secondary transition-colors hover:text-foreground"
            >
              <Mail className="h-3.5 w-3.5 shrink-0 text-foreground-tertiary" strokeWidth={1.5} aria-hidden="true" />
              <span>Contact Support Desk</span>
            </Link>
          </div>

          {FOOTER_COLUMNS.map((column) => (
            <div key={column.heading} className={column.spanClass}>
              <h2 className="text-[11px] font-semibold uppercase leading-[1.3] tracking-[0.06em] text-foreground">
                {column.heading}
              </h2>
              <ul className="mt-3.5 space-y-2.5">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="rounded-sm text-[12.5px] leading-[1.4] text-foreground-tertiary transition-colors hover:text-foreground"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <hr className="my-6 border-0 border-t border-border-subtle" />

        <p className="text-[11.5px] leading-[1.6] text-foreground-tertiary">
          <span className="font-semibold text-foreground-secondary">General Risk Notice:</span>{' '}
          Participation in digital asset portfolios and reward programs involves market and operational risk. Returns, compounding windows, and bonus tiers are governed by Vantora Asset Management ledger terms and program policies.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4 text-[12px] text-foreground-tertiary">
          <span>© 2026 Vantora Asset Management</span>
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-status-success-solid"
              />
              <span>Secured Connection</span>
            </span>
            <button
              type="button"
              onClick={handleBackToTop}
              className="inline-flex items-center gap-1 rounded-sm text-[12px] text-foreground-secondary transition-colors hover:text-foreground"
            >
              <span>Back to top</span>
              <span aria-hidden="true">↑</span>
            </button>
          </div>
        </div>
      </SurfaceCard>
    </footer>
  );

  return (
    <>
      <AppShell
        portal="member"
        breadcrumbs={breadcrumbs}
        navGroups={MEMBER_NAV_GROUPS}
        user={{
          name: me.fullName || 'Member',
          subtitle: me.memberCode || '—',
          initials: getInitials(me.fullName, 'VM'),
        }}
        walletPill={{
          amount: formatUsdCompact(me.fundWalletBalance),
          currency: 'USD',
          href: '/deposits/usdt',
          label: 'Fund Wallet',
        }}
        statusPill={{
          label: me.memberCode,
          href: '/profile',
        }}
        supportHref="/support"
        profileHref="/profile"
        securityHref="/settings/security"
        notificationsCount={me.activePopup ? 1 : 0}
        onNotificationsClick={handleNotificationsClick}
        quickApps={MEMBER_QUICK_APPS}
        promoCard={{
          title: 'Refer partners, earn commission',
          href: '/dashboard#referral',
        }}
        onLogout={handleLogout}
        banner={banner}
        footer={footer}
      >
        {children}
      </AppShell>

      {me.activePopup?.imageUrl && !popupDismissed ? (
        <Modal
          open={true}
          onClose={handleDismissPopup}
          title={me.activePopup.title || 'Platform Announcement'}
          description={`Updated ${me.activePopup.updatedAt.slice(0, 10)} UTC`}
          footer={
            <Button variant="primary" size="sm" onClick={handleDismissPopup}>
              Dismiss
            </Button>
          }
        >
          <div className="overflow-hidden rounded-md border border-border-default bg-surface-2">
            <img
              src={me.activePopup.imageUrl}
              alt={me.activePopup.title || 'Vantora platform announcement'}
              width={600}
              height={450}
              className="aspect-[4/3] w-full object-cover"
            />
          </div>
        </Modal>
      ) : null}
    </>
  );
}
