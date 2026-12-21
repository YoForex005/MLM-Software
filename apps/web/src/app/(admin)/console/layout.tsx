'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Users,
  FileCheck2,
  Coins,
  Landmark,
  BadgePlus,
  Zap,
  ArrowUpRight,
  CheckSquare,
  TrendingUp,
  Layers,
  Award,
  Repeat,
  SlidersHorizontal,
  MessageSquare,
  Image as ImageIcon,
  ShieldAlert,
  LogOut,
  ExternalLink,
} from 'lucide-react';
import { AppShell, Button, Skeleton } from '@/components/ui';
import { apiFetch, ApiError } from '@/lib/api-client';
import { useToast } from '@/lib/toast-context';
import { getAdminInitials, type AdminMeResponse } from './_lib/admin-helpers';

const ADMIN_NAV_GROUPS = [
  {
    label: 'Overview',
    items: [
      { label: 'Dashboard', href: '/console', icon: <LayoutDashboard className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Members',
    items: [
      { label: 'Member Directory', href: '/console/members', icon: <Users className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Finance',
    items: [
      { label: 'Fund Requests', href: '/console/finance/fund-requests', icon: <FileCheck2 className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'USDT Deposits', href: '/console/finance/usdt-deposits', icon: <Coins className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Receiver Addresses', href: '/console/finance/receiver-addresses', icon: <Landmark className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Direct Credit', href: '/console/finance/direct-credit', icon: <BadgePlus className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Topups', href: '/console/finance/topups', icon: <Zap className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Create Withdrawal', href: '/console/finance/create-withdrawal', icon: <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Withdrawals Queue', href: '/console/finance/withdrawals', icon: <CheckSquare className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Income & Rules',
    items: [
      { label: 'ROI Income', href: '/console/commissions/roi', icon: <TrendingUp className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Level Income', href: '/console/commissions/level', icon: <Layers className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Salary Income', href: '/console/commissions/salary', icon: <Award className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Compounding Report', href: '/console/commissions/compounding', icon: <Repeat className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Commission Rules', href: '/console/commissions/rules', icon: <SlidersHorizontal className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Support & Content',
    items: [
      { label: 'Support Inbox', href: '/console/support', icon: <MessageSquare className="h-4 w-4" strokeWidth={1.5} /> },
      { label: 'Dashboard Popup', href: '/console/content/popup', icon: <ImageIcon className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Security & Audit',
    items: [
      { label: 'Security & Audit', href: '/console/security', icon: <ShieldAlert className="h-4 w-4" strokeWidth={1.5} /> },
    ],
  },
];

export default function AdminConsoleLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { toast } = useToast();
  const isLoginRoute = pathname === '/console/login';

  const [admin, setAdmin] = useState<AdminMeResponse | null>(null);
  const [loading, setLoading] = useState(!isLoginRoute);
  const [serverUtc, setServerUtc] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);

  const loadAdmin = useCallback(async () => {
    if (isLoginRoute) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch<AdminMeResponse>('/api/v1/admin/auth/me', {
        skipAuthRefresh: false,
      });
      setAdmin(data);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        router.replace('/console/login');
        return;
      }
      toast({
        title: 'Unable to verify operator session',
        description: err instanceof Error ? err.message : 'Redirecting to login.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [isLoginRoute, router, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadAdmin();
    });
  }, [loadAdmin]);

  useEffect(() => {
    const updateClock = () => {
      setServerUtc(`${new Date().toISOString().slice(11, 19)} UTC`);
    };
    updateClock();
    const timer = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const breadcrumbs = (() => {
    for (const group of ADMIN_NAV_GROUPS) {
      for (const item of group.items) {
        if (pathname === item.href || (item.href !== '/console' && pathname.startsWith(`${item.href}/`))) {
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

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await apiFetch('/api/v1/admin/auth/logout', { method: 'POST' });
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
  };

  if (isLoginRoute) {
    return <>{children}</>;
  }

  if (loading) {
    return (
      <div className="flex min-h-screen bg-canvas">
        <div className="hidden w-[248px] shrink-0 border-r border-border-subtle bg-sidebar p-4 xl:block">
          <Skeleton className="mb-6 h-10 w-40" />
          <div className="space-y-2">
            {Array.from({ length: 12 }).map((_, idx) => (
              <Skeleton key={idx} className="h-7 w-full" />
            ))}
          </div>
        </div>
        <div className="flex-1 p-6">
          <Skeleton className="mb-6 h-8 w-64" />
          <div className="grid gap-4 sm:grid-cols-4">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <AppShell
      portal="admin"
      breadcrumbs={breadcrumbs}
      navGroups={ADMIN_NAV_GROUPS}
      user={{
        name: admin?.fullName || admin?.username || 'Operator',
        subtitle: admin?.role || 'ops',
        initials: getAdminInitials(admin?.fullName || admin?.username),
      }}
      headerRight={
        <div className="flex items-center gap-2">
          <span className="hidden rounded-sm border border-border-subtle bg-surface-1 px-2 py-1 font-mono text-[11px] tabular-nums text-foreground-tertiary md:inline-block">
            {serverUtc}
          </span>
          <Link
            href={process.env.NEXT_PUBLIC_PORTAL_URL || '/signin'}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden h-8 items-center gap-1 rounded-sm border border-border-default bg-surface-2 px-2.5 text-xs font-medium text-foreground-secondary transition-colors hover:bg-hover hover:text-foreground sm:inline-flex"
          >
            <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            Public Site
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
      }
    >
      {children}
    </AppShell>
  );
}
