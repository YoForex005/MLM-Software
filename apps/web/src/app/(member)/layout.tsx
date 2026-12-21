'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  UserCircle,
  Wallet,
  ShieldCheck,
  Users,
  GitBranch,
  Network,
  CalendarRange,
  Zap,
  History,
  FilePlus2,
  Coins,
  ArrowLeftRight,
  Send,
  TrendingUp,
  Layers,
  Award,
  ArrowUpFromLine,
  MessageSquare,
  LogOut,
  Eye,
  X,
} from 'lucide-react';
import { AppShell, Button, Modal, Skeleton } from '@/components/ui';
import { apiFetch, ApiError } from '@/lib/api-client';
import { formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import { getInitials, type MemberMeResponse } from './_lib/member-helpers';

const MEMBER_NAV_GROUPS = [
  {
    label: 'Overview',
    items: [
      { label: 'Dashboard', href: '/dashboard', icon: <LayoutDashboard className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Profile', href: '/profile', icon: <UserCircle className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Wallet & Security',
    items: [
      { label: 'Payout Wallet', href: '/settings/wallet', icon: <Wallet className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Security & Passwords', href: '/settings/security', icon: <ShieldCheck className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Network',
    items: [
      { label: 'Direct Team', href: '/network/direct', icon: <Users className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Total Downline', href: '/network/downline', icon: <Network className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Binary Tree', href: '/network/tree', icon: <GitBranch className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Monthly Business', href: '/network/monthly-business', icon: <CalendarRange className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Activation',
    items: [
      { label: 'Activate / Top Up', href: '/packages/activate', icon: <Zap className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Activation History', href: '/packages/history', icon: <History className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Deposits & Fund',
    items: [
      { label: 'Manual Fund Request', href: '/deposits/manual', icon: <FilePlus2 className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'USDT BEP20 Deposit', href: '/deposits/usdt', icon: <Coins className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Income Transfer',
    items: [
      { label: 'Transfer Fund Wallet', href: '/wallets/transfer-fund', icon: <ArrowLeftRight className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Transfer Income Wallet', href: '/wallets/transfer-income', icon: <Send className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Income Reports',
    items: [
      { label: 'ROI Income', href: '/income/roi', icon: <TrendingUp className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Level Income', href: '/income/level', icon: <Layers className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Salary Income', href: '/income/salary', icon: <Award className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Payout',
    items: [
      { label: 'Withdrawals & Compound', href: '/withdrawals', icon: <ArrowUpFromLine className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Support',
    items: [
      { label: 'Support & Broadcasts', href: '/support', icon: <MessageSquare className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
];

export default function MemberLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { toast } = useToast();
  const [me, setMe] = useState<MemberMeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [popupDismissed, setPopupDismissed] = useState(false);
  const [endingImp, setEndingImp] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const loadMe = useCallback(async () => {
    try {
      const data = await apiFetch<MemberMeResponse>('/api/v1/auth/me');
      setMe(data);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          router.replace('/signin');
          return;
        }
        if (err.status === 403) {
          if (err.code === 'LEGACY_PASSWORD_SETUP_REQUIRED') {
            router.replace('/legacy-setup');
            return;
          }
          if (err.code === 'ACCOUNT_BLOCKED' || err.code === 'ACCOUNT_SUSPENDED') {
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
      setLoading(false);
    }
  }, [router, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadMe();
    });
  }, [loadMe]);

  const breadcrumbs = (() => {
    for (const group of MEMBER_NAV_GROUPS) {
      const match = group.items.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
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
    setLoggingOut(true);
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
      router.replace('/signin');
    } catch (err) {
      toast({
        title: 'Logout failed',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoggingOut(false);
    }
  };

  const banner = me?.impersonation?.active ? (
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

  const headerRight = (
    <div className="flex items-center gap-2">
      <Link
        href="/deposits/usdt"
        title={`Exact Fund Wallet: ${me ? formatExact6(me.fundWalletBalance) : '0.000000'} USDT`}
        className="hidden items-center gap-1.5 rounded-md border border-border-default bg-surface-1 px-2.5 py-1 text-xs transition-colors hover:bg-hover sm:inline-flex"
      >
        <span className="text-foreground-tertiary">Fund Wallet</span>
        <span className="font-semibold tabular-nums text-foreground">
          {me ? formatUsd(me.fundWalletBalance) : '$0.00'}
        </span>
      </Link>
      <Link
        href="/withdrawals"
        title={`Exact Withdrawal Balance: ${me ? formatExact6(me.workingWalletBalance) : '0.000000'} USDT`}
        className="hidden items-center gap-1.5 rounded-md border border-border-accent bg-card-selected px-2.5 py-1 text-xs transition-colors hover:bg-hover sm:inline-flex"
      >
        <span className="text-foreground-tertiary">Withdrawal</span>
        <span className="font-semibold tabular-nums text-brand">
          {me ? formatUsd(me.workingWalletBalance) : '$0.00'}
        </span>
      </Link>
      <Button
        variant="ghost"
        size="sm"
        loading={loggingOut}
        onClick={handleLogout}
        aria-label="Logout"
      >
        <LogOut className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        <span className="hidden md:inline">Logout</span>
      </Button>
    </div>
  );

  if (loading) {
    return (
      <div className="flex min-h-screen bg-canvas">
        <div className="hidden w-[248px] shrink-0 border-r border-border-subtle bg-sidebar p-4 xl:block">
          <Skeleton className="mb-6 h-10 w-40" />
          <div className="space-y-2">
            {Array.from({ length: 10 }).map((_, idx) => (
              <Skeleton key={idx} className="h-7 w-full" />
            ))}
          </div>
        </div>
        <div className="flex-1 p-6">
          <Skeleton className="mb-6 h-8 w-64" />
          <div className="grid gap-4 sm:grid-cols-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <AppShell
        portal="member"
        breadcrumbs={breadcrumbs}
        navGroups={MEMBER_NAV_GROUPS}
        user={{
          name: me?.fullName || 'Member',
          subtitle: me?.memberCode || '—',
          initials: getInitials(me?.fullName, 'VM'),
        }}
        headerRight={headerRight}
        banner={banner}
      >
        {children}
      </AppShell>

      {me?.activePopup?.imageUrl && !popupDismissed ? (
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
