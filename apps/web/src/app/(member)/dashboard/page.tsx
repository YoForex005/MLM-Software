'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  Eye,
  EyeOff,
  GitBranch,
  History,
  Inbox,
  Landmark,
  Layers,
  PieChart,
  Plus,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import {
  Button,
  CashflowChartCard,
  DonutProgressRing,
  EmptyState,
  InnerPanel,
  SectionHeader,
  Skeleton,
  StatusChip,
  SurfaceCard,
  SurfaceCardHeader,
  TickerTile,
  UnderlineTabs,
  type CashflowPoint,
  type CashflowTimeframe,
} from '@/components/ui';
import { apiFetch, ApiError } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime, formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import {
  computeCapPercent,
  formatMicrosToUsd2,
  mapStatusTone,
  parseDecimalToMicros,
  type PaginatedResponse,
} from '../_lib/member-helpers';

/* ==========================================================================
   API Response Types
   ========================================================================== */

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

interface UsdtDepositIntent {
  id: string;
  createdAt: string;
  expiresAt: string;
  expectedAmount: string;
  walletProvider: string;
  depositAddress: string;
  txHash: string | null;
  status: string;
  mismatchDetail: string | null;
  confirmedAt: string | null;
}

interface UsdtDepositsResponse {
  items: UsdtDepositIntent[];
  total: number;
  page: number;
  perPage: number;
}

interface ManualDepositRow {
  id: string;
  createdAt: string;
  amount: string;
  transactionId: string;
  slipUrl: string | null;
  remark: string | null;
  status: string;
}

interface ManualDepositResponse {
  items: ManualDepositRow[];
  total: number;
  page: number;
  perPage: number;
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

interface RoiIncomeRow {
  id: string;
  creditedAt: string;
  type: string;
  amount: string;
  remark: string;
  status: string;
}

interface LevelIncomeRow {
  id: string;
  creditedAt: string;
  fromUserCode: string;
  fromUserName: string;
  level: number;
  amount: string;
  remark: string;
  status: string;
}

interface SalaryIncomeRow {
  id: string;
  creditedAt: string;
  amount: string;
  remark: string;
  status: string;
}

interface SecondaryFeeds {
  usdtDeposits: UsdtDepositIntent[];
  manualDeposits: ManualDepositRow[];
  withdrawals: WithdrawalRow[];
  roiRows: RoiIncomeRow[];
  roiTotal: number;
  levelRows: LevelIncomeRow[];
  levelTotal: number;
  salaryRows: SalaryIncomeRow[];
  salaryTotal: number;
}

type ActivityTabId = 'roi' | 'level' | 'salary' | 'pending';

type FeedCategory = 'withdrawal' | 'deposit' | 'income';

interface RecentFeedItem {
  key: string;
  id: string;
  timestamp: string;
  epochMs: number;
  category: FeedCategory;
  typeLabel: string;
  method: string;
  amount: string;
  status: string;
}

interface CashflowEvent {
  epochMs: number;
  direction: 'in' | 'out';
  micros: bigint;
}

interface PendingDepositItem {
  key: string;
  createdAt: string;
  methodLabel: string;
  reference: string;
  amount: string;
  status: string;
}

/* ==========================================================================
   Constants & Pure Helpers
   ========================================================================== */

const EMPTY_FEEDS: SecondaryFeeds = {
  usdtDeposits: [],
  manualDeposits: [],
  withdrawals: [],
  roiRows: [],
  roiTotal: 0,
  levelRows: [],
  levelTotal: 0,
  salaryRows: [],
  salaryTotal: 0,
};

const MASKED_AMOUNT = '••••••';

const INFLOW_SETTLED_STATUSES = new Set([
  'credited',
  'confirmed',
  'completed',
  'approved',
  'settled',
  'paid',
]);

const EXCLUDED_STREAM_STATUSES = new Set([
  'failed',
  'rejected',
  'cancelled',
  'canceled',
  'expired',
  'lapsed',
  'laps',
]);

const PENDING_DEPOSIT_STATUSES = new Set([
  'created',
  'opened',
  'tx_submitted',
  'pending',
  'confirming',
  'processing',
  'maker_approved',
  'resubmit_required',
  'manual_reconciliation',
]);

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const TICKER_TILE_LAYOUT =
  'h-full flex-col items-stretch justify-between gap-2 px-3 py-2.5 [&>div:last-child]:w-full [&>div:last-child]:min-w-0 [&>div:last-child]:flex-col [&>div:last-child]:items-stretch [&>div:last-child]:gap-1 [&>div:last-child]:text-left [&>div:last-child>div]:w-full [&>div:last-child>div]:min-w-0 [&>div:last-child>div]:flex-nowrap [&>div:last-child>div]:items-center [&>div:last-child>div]:justify-between [&>div:last-child>div]:gap-1.5 [&>div:last-child>div>span:first-child]:min-w-0 [&>div:last-child>div>span:first-child]:truncate [&>div:last-child>div>span:not(:first-child)]:shrink-0 [&>div:last-child>span]:block [&>div:last-child>span]:truncate [&>div:last-child>span]:whitespace-nowrap';

const PRIMARY_LINK_SM =
  'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-transparent bg-brand-gradient px-3 text-[12.5px] font-semibold leading-none text-on-brand transition-opacity hover:opacity-95 max-md:min-h-[40px]';

const SECONDARY_LINK_SM =
  'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-border-default bg-surface-1 px-3 text-[12.5px] font-medium leading-none text-foreground transition-colors hover:border-border-strong hover:bg-hover max-md:min-h-[40px]';

function toMicros(raw: string | null | undefined): bigint {
  if (!raw) return 0n;
  const parsed = parseDecimalToMicros(raw);
  return parsed !== null && parsed > 0n ? parsed : 0n;
}

function formatEpochMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function shortTxId(id: string): string {
  const trimmed = id.trim();
  if (trimmed.length <= 12) return trimmed;
  return trimmed.slice(0, 8).toUpperCase();
}

function formatWalletProvider(raw: string): string {
  if (!raw) return 'USDT BEP20';
  return raw
    .trim()
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatShortUtcDate(ms: number): string {
  const d = new Date(ms);
  const mon = SHORT_MONTHS[d.getUTCMonth()] ?? 'Jan';
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${mon} ${day}`;
}

function formatMonthYearUtc(ms: number): string {
  const d = new Date(ms);
  const mon = SHORT_MONTHS[d.getUTCMonth()] ?? 'Jan';
  const yr = String(d.getUTCFullYear()).slice(-2);
  return `${mon} ${yr}`;
}

function formatIsoDayUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function computeLiquidityShares(
  fundMicros: bigint,
  workingMicros: bigint,
): { fundPct: number; workingPct: number; fundText: string; workingText: string } {
  const total = fundMicros + workingMicros;
  if (total <= 0n) {
    return { fundPct: 0, workingPct: 0, fundText: '0.0', workingText: '0.0' };
  }
  const fundTenths = Number((fundMicros * 1000n) / total);
  const safeFundTenths = Math.max(0, Math.min(1000, fundTenths));
  const safeWorkingTenths = 1000 - safeFundTenths;
  return {
    fundPct: safeFundTenths / 10,
    workingPct: safeWorkingTenths / 10,
    fundText: (safeFundTenths / 10).toFixed(1),
    workingText: (safeWorkingTenths / 10).toFixed(1),
  };
}

function aggregateCashflow(
  events: CashflowEvent[],
  timeframe: CashflowTimeframe,
  hideBalances: boolean,
): {
  points: CashflowPoint[];
  totalInflow: string;
  totalOutflow: string;
  netCashflow: string;
  netPositive: boolean;
} {
  const now = new Date();
  const endMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    23,
    59,
    59,
    999,
  );

  interface Bucket {
    label: string;
    dateIso: string;
    startMs: number;
    endMs: number;
    inMicros: bigint;
    outMicros: bigint;
  }

  const buckets: Bucket[] = [];

  if (timeframe === '1M' || timeframe === '3M') {
    const daysBack = timeframe === '1M' ? 30 : 90;
    const bucketCount = timeframe === '1M' ? 10 : 12;
    const startMs = endMs - daysBack * 86_400_000 + 1;
    const spanMs = (endMs - startMs + 1) / bucketCount;

    for (let i = 0; i < bucketCount; i += 1) {
      const bStart = Math.floor(startMs + i * spanMs);
      const bEnd = i === bucketCount - 1 ? endMs : Math.floor(startMs + (i + 1) * spanMs) - 1;
      buckets.push({
        label: formatShortUtcDate(bEnd),
        dateIso: formatIsoDayUtc(bEnd),
        startMs: bStart,
        endMs: bEnd,
        inMicros: 0n,
        outMicros: 0n,
      });
    }
  } else {
    const monthCount = timeframe === '6M' ? 6 : 12;
    const baseYear = now.getUTCFullYear();
    const baseMonth = now.getUTCMonth();

    for (let offset = monthCount - 1; offset >= 0; offset -= 1) {
      const mStartDate = new Date(Date.UTC(baseYear, baseMonth - offset, 1, 0, 0, 0, 0));
      const mEndMs =
        offset === 0
          ? endMs
          : Date.UTC(
              mStartDate.getUTCFullYear(),
              mStartDate.getUTCMonth() + 1,
              0,
              23,
              59,
              59,
              999,
            );
      const mStartMs = mStartDate.getTime();
      buckets.push({
        label:
          timeframe === '6M'
            ? SHORT_MONTHS[mStartDate.getUTCMonth()] ?? 'Jan'
            : formatMonthYearUtc(mStartMs),
        dateIso: formatIsoDayUtc(mStartMs),
        startMs: mStartMs,
        endMs: mEndMs,
        inMicros: 0n,
        outMicros: 0n,
      });
    }
  }

  let totalInMicros = 0n;
  let totalOutMicros = 0n;

  const firstStart = buckets[0]?.startMs ?? 0;
  for (const ev of events) {
    if (ev.epochMs < firstStart || ev.epochMs > endMs || ev.micros <= 0n) continue;
    const bucket = buckets.find((b) => ev.epochMs >= b.startMs && ev.epochMs <= b.endMs);
    if (!bucket) continue;
    if (ev.direction === 'in') {
      bucket.inMicros += ev.micros;
      totalInMicros += ev.micros;
    } else {
      bucket.outMicros += ev.micros;
      totalOutMicros += ev.micros;
    }
  }

  const netMicros = totalInMicros - totalOutMicros;
  const points: CashflowPoint[] = buckets.map((b) => ({
    label: b.label,
    dateIso: b.dateIso,
    inflow: hideBalances ? 0 : Number(b.inMicros) / 1_000_000,
    outflow: hideBalances ? 0 : Number(b.outMicros) / 1_000_000,
  }));

  const netFormatted =
    netMicros > 0n ? `+${formatMicrosToUsd2(netMicros)}` : formatMicrosToUsd2(netMicros);

  return {
    points,
    totalInflow: hideBalances ? MASKED_AMOUNT : formatMicrosToUsd2(totalInMicros),
    totalOutflow: hideBalances ? MASKED_AMOUNT : formatMicrosToUsd2(totalOutMicros),
    netCashflow: hideBalances ? MASKED_AMOUNT : netFormatted,
    netPositive: netMicros >= 0n,
  };
}

/* ==========================================================================
   Hero Architectural SVG Illustration (100% CSS Custom Properties)
   ========================================================================== */

function HeroArchitectureGraphic() {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const barTallId = `vnt-pillar-tall-${uid}`;
  const barMidId = `vnt-pillar-mid-${uid}`;
  const coinId = `vnt-coin-face-${uid}`;
  const sheenId = `vnt-pedestal-sheen-${uid}`;

  return (
    <svg
      viewBox="0 0 240 132"
      className="h-full w-full"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={barTallId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--gold-200)" />
          <stop offset="48%" stopColor="var(--gold-400)" />
          <stop offset="100%" stopColor="var(--gold-600)" />
        </linearGradient>
        <linearGradient id={barMidId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--gold-400)" />
          <stop offset="100%" stopColor="var(--gold-600)" stopOpacity="0.65" />
        </linearGradient>
        <linearGradient id={coinId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--gold-200)" />
          <stop offset="52%" stopColor="var(--gold-400)" />
          <stop offset="100%" stopColor="var(--gold-600)" />
        </linearGradient>
        <linearGradient id={sheenId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="var(--border-accent)" stopOpacity="0.1" />
          <stop offset="50%" stopColor="var(--gold-400)" stopOpacity="0.55" />
          <stop offset="100%" stopColor="var(--border-accent)" stopOpacity="0.1" />
        </linearGradient>
      </defs>

      {/* Architectural horizon grid lines */}
      <line x1="16" y1="108" x2="224" y2="108" stroke="var(--border-accent)" strokeWidth="1" />
      <line x1="28" y1="84" x2="212" y2="84" stroke="var(--border-accent)" strokeOpacity="0.35" strokeWidth="1" strokeDasharray="3 4" />
      <line x1="28" y1="58" x2="212" y2="58" stroke="var(--border-accent)" strokeOpacity="0.25" strokeWidth="1" strokeDasharray="3 4" />

      {/* Stepped institutional plinth */}
      <rect x="26" y="108" width="188" height="10" rx="3" fill="var(--bg-surface-1)" stroke="var(--border-accent)" strokeWidth="1" />
      <line x1="36" y1="108" x2="204" y2="108" stroke={`url(#${sheenId})`} strokeWidth="1.5" />

      {/* Ascending bar pillars */}
      <g>
        <rect x="38" y="84" width="18" height="24" rx="2" fill={`url(#${barMidId})`} opacity="0.72" />
        <rect x="52" y="84" width="4" height="24" rx="1" fill="var(--gold-600)" opacity="0.55" />

        <rect x="64" y="70" width="18" height="38" rx="2" fill={`url(#${barMidId})`} opacity="0.82" />
        <rect x="78" y="70" width="4" height="38" rx="1" fill="var(--gold-600)" opacity="0.6" />

        <rect x="90" y="54" width="18" height="54" rx="2" fill={`url(#${barMidId})`} opacity="0.9" />
        <rect x="104" y="54" width="4" height="54" rx="1" fill="var(--gold-600)" opacity="0.65" />

        <rect x="116" y="38" width="18" height="70" rx="2" fill={`url(#${barTallId})`} />
        <rect x="130" y="38" width="4" height="70" rx="1" fill="var(--gold-600)" opacity="0.7" />

        <rect x="142" y="22" width="18" height="86" rx="2" fill={`url(#${barTallId})`} />
        <rect x="156" y="22" width="4" height="86" rx="1" fill="var(--gold-600)" opacity="0.75" />
        <line x1="142" y1="22" x2="160" y2="22" stroke="var(--gold-200)" strokeWidth="1.5" />
      </g>

      {/* Growth arc polyline */}
      <polyline
        points="47,76 73,62 99,46 125,30 151,14"
        fill="none"
        stroke="var(--gold-200)"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.9"
      />
      <circle cx="151" cy="14" r="3" fill="var(--gold-200)" />

      {/* Circular Vantora emblem coin accent */}
      <g>
        <circle cx="188" cy="74" r="29" fill="var(--bg-surface-1)" opacity="0.85" />
        <circle cx="188" cy="74" r="26" fill="var(--bg-emblem)" stroke={`url(#${coinId})`} strokeWidth="2.25" />
        <circle cx="188" cy="74" r="20.5" fill="none" stroke="var(--border-accent)" strokeWidth="1" strokeDasharray="2 3" />
        {/* Clean geometric V-mark */}
        <path
          d="M177 65 L188 85 L199 65 L193.5 65 L188 76 L182.5 65 Z"
          fill={`url(#${coinId})`}
        />
      </g>
    </svg>
  );
}

/* ==========================================================================
   Loading Skeleton
   ========================================================================== */

function DashboardSkeleton() {
  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      <Skeleton className="h-[192px] w-full rounded-2xl" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-[78px] w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-[268px] w-full rounded-2xl" />
      <Skeleton className="h-[74px] w-full rounded-2xl" />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Skeleton className="h-[340px] w-full rounded-2xl lg:col-span-7" />
        <Skeleton className="h-[340px] w-full rounded-2xl lg:col-span-5" />
      </div>
      <Skeleton className="h-[300px] w-full rounded-2xl" />
      <Skeleton className="h-[260px] w-full rounded-2xl" />
    </div>
  );
}

/* ==========================================================================
   Main Page Component
   ========================================================================== */

export default function MemberDashboardPage() {
  const { toast } = useToast();
  const [data, setData] = useState<DashboardSnapshot | null>(null);
  const [feeds, setFeeds] = useState<SecondaryFeeds>(EMPTY_FEEDS);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [authRedirecting, setAuthRedirecting] = useState(false);
  const [hideBalances, setHideBalances] = useState(false);
  const [timeframe, setTimeframe] = useState<CashflowTimeframe>('1M');
  const [activeTab, setActiveTab] = useState<ActivityTabId>('roi');
  const [copied, setCopied] = useState(false);
  const requestSeqRef = useRef(0);

  const loadDashboard = useCallback(
    async (isManualRefresh = false) => {
      const reqId = ++requestSeqRef.current;
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      const [
        dashRes,
        usdtRes,
        manualRes,
        wdRes,
        roiRes,
        levelRes,
        salaryRes,
      ] = await Promise.allSettled([
        apiFetch<DashboardSnapshot>('/api/v1/member/dashboard'),
        apiFetch<UsdtDepositsResponse>('/api/v1/member/deposits/usdt?page=1&perPage=10'),
        apiFetch<ManualDepositResponse>('/api/v1/member/deposits/manual?page=1&perPage=10'),
        apiFetch<PaginatedResponse<WithdrawalRow>>('/api/v1/member/withdrawals?page=1&perPage=10'),
        apiFetch<PaginatedResponse<RoiIncomeRow>>('/api/v1/member/income/roi?page=1&perPage=10'),
        apiFetch<PaginatedResponse<LevelIncomeRow>>('/api/v1/member/income/level?page=1&perPage=10'),
        apiFetch<PaginatedResponse<SalaryIncomeRow>>('/api/v1/member/income/salary?page=1&perPage=10'),
      ]);

      if (reqId !== requestSeqRef.current) return;

      if (dashRes.status === 'fulfilled') {
        setData(dashRes.value);
        setAuthRedirecting(false);
      } else {
        const err = dashRes.reason;
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setAuthRedirecting(true);
          setLoading(false);
          setRefreshing(false);
          return;
        }
        toast({
          title: 'Failed to load dashboard',
          description: err instanceof Error ? err.message : 'Please try again.',
          tone: 'danger',
        });
      }

      const nextFeeds: SecondaryFeeds = {
        usdtDeposits:
          usdtRes.status === 'fulfilled' && Array.isArray(usdtRes.value?.items)
            ? usdtRes.value.items
            : [],
        manualDeposits:
          manualRes.status === 'fulfilled' && Array.isArray(manualRes.value?.items)
            ? manualRes.value.items
            : [],
        withdrawals:
          wdRes.status === 'fulfilled' && Array.isArray(wdRes.value?.items)
            ? wdRes.value.items
            : [],
        roiRows:
          roiRes.status === 'fulfilled' && Array.isArray(roiRes.value?.items)
            ? roiRes.value.items
            : [],
        roiTotal:
          roiRes.status === 'fulfilled' && typeof roiRes.value?.total === 'number'
            ? roiRes.value.total
            : roiRes.status === 'fulfilled' && Array.isArray(roiRes.value?.items)
              ? roiRes.value.items.length
              : 0,
        levelRows:
          levelRes.status === 'fulfilled' && Array.isArray(levelRes.value?.items)
            ? levelRes.value.items
            : [],
        levelTotal:
          levelRes.status === 'fulfilled' && typeof levelRes.value?.total === 'number'
            ? levelRes.value.total
            : levelRes.status === 'fulfilled' && Array.isArray(levelRes.value?.items)
              ? levelRes.value.items.length
              : 0,
        salaryRows:
          salaryRes.status === 'fulfilled' && Array.isArray(salaryRes.value?.items)
            ? salaryRes.value.items
            : [],
        salaryTotal:
          salaryRes.status === 'fulfilled' && typeof salaryRes.value?.total === 'number'
            ? salaryRes.value.total
            : salaryRes.status === 'fulfilled' && Array.isArray(salaryRes.value?.items)
              ? salaryRes.value.items.length
              : 0,
      };

      setFeeds(nextFeeds);
      setLoading(false);
      setRefreshing(false);
    },
    [toast],
  );

  useEffect(() => {
    const seqRef = requestSeqRef;
    queueMicrotask(() => {
      void loadDashboard(false);
    });
    return () => {
      seqRef.current += 1;
    };
  }, [loadDashboard]);

  const maskMoney = useCallback(
    (raw: string | number) => (hideBalances ? MASKED_AMOUNT : formatUsd(raw)),
    [hideBalances],
  );

  const maskMicros = useCallback(
    (micros: bigint) => (hideBalances ? MASKED_AMOUNT : formatMicrosToUsd2(micros)),
    [hideBalances],
  );

  const referralUrl = useMemo(() => {
    if (data?.referralUrl) return data.referralUrl;
    if (!data?.member.memberCode) return '';
    if (typeof window !== 'undefined') {
      return `${window.location.origin}/signup?code=${encodeURIComponent(data.member.memberCode)}`;
    }
    return `/signup?code=${encodeURIComponent(data.member.memberCode)}`;
  }, [data]);

  const handleCopyReferral = async () => {
    if (!referralUrl) return;
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopied(true);
      toast({ title: 'Referral link copied', tone: 'success' });
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast({
        title: 'Copy failed',
        description: 'Please copy the referral link manually.',
        tone: 'warning',
      });
    }
  };

  /* Cashflow Events & Aggregation */
  const cashflowModel = useMemo(() => {
    const events: CashflowEvent[] = [];

    for (const row of feeds.usdtDeposits) {
      const status = row.status.trim().toLowerCase();
      if (!INFLOW_SETTLED_STATUSES.has(status)) continue;
      events.push({
        epochMs: formatEpochMs(row.confirmedAt ?? row.createdAt),
        direction: 'in',
        micros: toMicros(row.expectedAmount),
      });
    }

    for (const row of feeds.manualDeposits) {
      const status = row.status.trim().toLowerCase();
      if (!INFLOW_SETTLED_STATUSES.has(status)) continue;
      events.push({
        epochMs: formatEpochMs(row.createdAt),
        direction: 'in',
        micros: toMicros(row.amount),
      });
    }

    for (const row of feeds.roiRows) {
      if (EXCLUDED_STREAM_STATUSES.has(row.status.trim().toLowerCase())) continue;
      events.push({
        epochMs: formatEpochMs(row.creditedAt),
        direction: 'in',
        micros: toMicros(row.amount),
      });
    }

    for (const row of feeds.levelRows) {
      if (EXCLUDED_STREAM_STATUSES.has(row.status.trim().toLowerCase())) continue;
      events.push({
        epochMs: formatEpochMs(row.creditedAt),
        direction: 'in',
        micros: toMicros(row.amount),
      });
    }

    for (const row of feeds.salaryRows) {
      if (EXCLUDED_STREAM_STATUSES.has(row.status.trim().toLowerCase())) continue;
      events.push({
        epochMs: formatEpochMs(row.creditedAt),
        direction: 'in',
        micros: toMicros(row.amount),
      });
    }

    for (const row of feeds.withdrawals) {
      if (EXCLUDED_STREAM_STATUSES.has(row.status.trim().toLowerCase())) continue;
      events.push({
        epochMs: formatEpochMs(row.createdAt),
        direction: 'out',
        micros: toMicros(row.grossAmount),
      });
    }

    return aggregateCashflow(events, timeframe, hideBalances);
  }, [feeds, timeframe, hideBalances]);

  /* Pending Deposits for Band 6 Tab */
  const pendingDeposits = useMemo<PendingDepositItem[]>(() => {
    const items: PendingDepositItem[] = [];

    for (const row of feeds.usdtDeposits) {
      if (!PENDING_DEPOSIT_STATUSES.has(row.status.trim().toLowerCase())) continue;
      items.push({
        key: `usdt-${row.id}`,
        createdAt: row.createdAt,
        methodLabel: 'USDT BEP20',
        reference: `${formatWalletProvider(row.walletProvider)}${row.txHash ? ` · ${shortTxId(row.txHash)}` : ''}`,
        amount: row.expectedAmount,
        status: row.status,
      });
    }

    for (const row of feeds.manualDeposits) {
      if (!PENDING_DEPOSIT_STATUSES.has(row.status.trim().toLowerCase())) continue;
      items.push({
        key: `manual-${row.id}`,
        createdAt: row.createdAt,
        methodLabel: 'Manual Slip',
        reference: row.transactionId ? `Ref ${shortTxId(row.transactionId)}` : 'Manual fund request',
        amount: row.amount,
        status: row.status,
      });
    }

    items.sort((a, b) => formatEpochMs(b.createdAt) - formatEpochMs(a.createdAt));
    return items;
  }, [feeds.usdtDeposits, feeds.manualDeposits]);

  /* Combined Recent Activity Feed for Band 7 */
  const recentFeed = useMemo<RecentFeedItem[]>(() => {
    const combined: RecentFeedItem[] = [];

    for (const row of feeds.withdrawals) {
      combined.push({
        key: `wd-${row.id}`,
        id: row.id,
        timestamp: row.createdAt,
        epochMs: formatEpochMs(row.createdAt),
        category: 'withdrawal',
        typeLabel: 'Withdrawal',
        method: 'USDT BEP20',
        amount: row.grossAmount,
        status: row.status,
      });
    }

    for (const row of feeds.usdtDeposits) {
      combined.push({
        key: `usdt-${row.id}`,
        id: row.id,
        timestamp: row.createdAt,
        epochMs: formatEpochMs(row.createdAt),
        category: 'deposit',
        typeLabel: 'Deposit',
        method: 'USDT BEP20',
        amount: row.expectedAmount,
        status: row.status,
      });
    }

    for (const row of feeds.manualDeposits) {
      combined.push({
        key: `man-${row.id}`,
        id: row.id,
        timestamp: row.createdAt,
        epochMs: formatEpochMs(row.createdAt),
        category: 'deposit',
        typeLabel: 'Deposit',
        method: 'MANUAL SLIP',
        amount: row.amount,
        status: row.status,
      });
    }

    for (const row of feeds.roiRows) {
      combined.push({
        key: `roi-${row.id}`,
        id: row.id,
        timestamp: row.creditedAt,
        epochMs: formatEpochMs(row.creditedAt),
        category: 'income',
        typeLabel: 'ROI Credit',
        method: 'LEDGER',
        amount: row.amount,
        status: row.status,
      });
    }

    for (const row of feeds.levelRows) {
      combined.push({
        key: `lvl-${row.id}`,
        id: row.id,
        timestamp: row.creditedAt,
        epochMs: formatEpochMs(row.creditedAt),
        category: 'income',
        typeLabel: 'Level Bonus',
        method: 'LEDGER',
        amount: row.amount,
        status: row.status,
      });
    }

    for (const row of feeds.salaryRows) {
      combined.push({
        key: `sal-${row.id}`,
        id: row.id,
        timestamp: row.creditedAt,
        epochMs: formatEpochMs(row.creditedAt),
        category: 'income',
        typeLabel: 'Salary',
        method: 'LEDGER',
        amount: row.amount,
        status: row.status,
      });
    }

    combined.sort((a, b) => b.epochMs - a.epochMs);
    return combined.slice(0, 8);
  }, [feeds]);

  if (authRedirecting || (loading && !data)) {
    return <DashboardSkeleton />;
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-[1440px]">
        <SurfaceCard padding="lg">
          <EmptyState
            borderless
            icon={<Landmark className="h-5 w-5" strokeWidth={1.5} />}
            title="Dashboard metrics temporarily unavailable"
            description="We could not reach the live portfolio endpoint. Retry to refresh your account overview."
            action={
              <Button variant="primary" size="sm" loading={refreshing} onClick={() => void loadDashboard(true)}>
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                Retry
              </Button>
            }
          />
        </SurfaceCard>
      </div>
    );
  }

  const fundMicros = toMicros(data.kpis.fundWallet);
  const workingMicros = toMicros(data.kpis.withdrawalBalance);
  const totalLiquidityMicros = fundMicros + workingMicros;
  const { fundPct, workingPct, fundText, workingText } = computeLiquidityShares(
    fundMicros,
    workingMicros,
  );
  const levelPlusSalaryMicros = toMicros(data.kpis.levelIncome) + toMicros(data.kpis.salaryIncome);
  const capPct = computeCapPercent(data.earningCap.totalEarned, data.earningCap.maxEarningCap);
  const capTone = capPct >= 90 ? 'danger' : capPct >= 70 ? 'warning' : 'brand';

  const shareText = encodeURIComponent(
    `Join Vantora Asset Management using my referral link: ${referralUrl}`,
  );
  const encodedUrl = encodeURIComponent(referralUrl);

  const activityTabs = [
    { id: 'roi', label: 'ROI Income', count: feeds.roiTotal || feeds.roiRows.length },
    { id: 'level', label: 'Level Commissions', count: feeds.levelTotal || feeds.levelRows.length },
    { id: 'salary', label: 'Salary Rewards', count: feeds.salaryTotal || feeds.salaryRows.length },
    { id: 'pending', label: 'Pending Deposits', count: pendingDeposits.length },
  ];

  const activeTabMeta: Record<ActivityTabId, { href: string; linkLabel: string }> = {
    roi: { href: '/income/roi', linkLabel: 'View all ROI accruals' },
    level: { href: '/income/level', linkLabel: 'View all level commissions' },
    salary: { href: '/income/salary', linkLabel: 'View all salary rewards' },
    pending: { href: '/deposits/usdt', linkLabel: 'Manage deposits' },
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* ====================================================================
          Band 1 — Hero Program Banner Card
          ==================================================================== */}
      <SurfaceCard padding="lg" className="vantora-hero-surface relative overflow-hidden">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-full border border-border-accent bg-badge-brand px-2.5 py-1 text-[10.5px] font-bold uppercase leading-none tracking-[0.06em] text-brand">
                VANTORA MONTHLY ROI
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface-2 px-2.5 py-1 text-[11px] font-medium leading-none text-foreground-secondary tabular-nums">
                <Clock className="h-3 w-3 shrink-0 text-brand" strokeWidth={1.75} aria-hidden="true" />
                Next Closing: Day 11 · 00:00 UTC
              </span>
            </div>

            <h1 className="mt-3 text-[21px] font-bold leading-[1.2] tracking-[-0.02em] text-foreground md:text-[24px]">
              7% Monthly ROI &amp; 2% Salary Rewards
            </h1>

            <p className="mt-2 max-w-[56ch] text-[13.5px] leading-[1.55] text-foreground-secondary">
              Earn automated monthly ROI, level commissions, and 30:70 salary tiers with instant BEP20 USDT funding and double-entry ledger verification.
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <Link
                href="/deposits/usdt"
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand-gradient px-4 text-[13px] font-semibold leading-none text-on-brand transition-opacity hover:opacity-95 max-md:min-h-[44px]"
              >
                <span>Deposit &amp; Activate</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
              </Link>
              <Link
                href="/packages/activate"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border-default bg-surface-1 px-4 text-[13px] font-medium leading-none text-foreground transition-colors hover:border-border-strong hover:bg-hover max-md:min-h-[44px]"
              >
                Activate Package
              </Link>
            </div>

            <p className="mt-3 text-[11.5px] text-foreground-tertiary">
              Min activation $100 · Automated BEP20 USDT settlement · Ledger-verified payouts.
            </p>
          </div>

          <div className="relative hidden h-[156px] w-[264px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border-accent bg-surface-2 p-3 lg:flex">
            <HeroArchitectureGraphic />
          </div>
        </div>
      </SurfaceCard>

      {/* ====================================================================
          Band 2 — 5-Tile Horizontal Live Metrics Ticker Strip
          ==================================================================== */}
      <section aria-label="Live program metrics" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <TickerTile
          icon={<TrendingUp className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />}
          label="MONTHLY ROI"
          category="CYCLE"
          value="7.00%"
          badge="Day 11"
          badgeTone="brand"
          subtext="Monthly cycle"
          href="/income/roi"
          className={TICKER_TILE_LAYOUT}
        />
        <TickerTile
          icon={<GitBranch className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />}
          label="LEFT LEG BV"
          category="BINARY"
          value={maskMoney(data.business.leftBusiness)}
          badge={`${data.kpis.leftTeam} IDs`}
          badgeTone="success"
          subtext="Left volume"
          href="/network/monthly-business"
          className={TICKER_TILE_LAYOUT}
        />
        <TickerTile
          icon={<GitBranch className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />}
          label="RIGHT LEG BV"
          category="BINARY"
          value={maskMoney(data.business.rightBusiness)}
          badge={`${data.kpis.rightTeam} IDs`}
          badgeTone="success"
          subtext="Right volume"
          href="/network/monthly-business"
          className={TICKER_TILE_LAYOUT}
        />
        <TickerTile
          icon={<Users className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />}
          label="DIRECT BV"
          category="SPONSOR"
          value={maskMoney(data.business.directBusiness)}
          badge={`${data.kpis.directTeam} Direct`}
          badgeTone="brand"
          subtext="Direct volume"
          href="/network/direct"
          className={TICKER_TILE_LAYOUT}
        />
        <TickerTile
          icon={<ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />}
          label="WITHDRAWN"
          category="PAYOUTS"
          value={maskMoney(data.business.totalWithdrawal)}
          badge={`${data.business.activeIds} Active`}
          badgeTone="neutral"
          subtext={`${data.business.inactiveIds} inactive`}
          href="/withdrawals"
          className={TICKER_TILE_LAYOUT}
        />
      </section>

      {/* ====================================================================
          Band 3 — Dual-Card Vantora Investment Accounts Section
          ==================================================================== */}
      <SurfaceCard padding="lg">
        <SurfaceCardHeader
          icon={<Landmark className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />}
          title="Vantora Investment Accounts"
          subtitle="Live balances, earning cap, and instant funding across your Vantora wallets."
          right={
            <>
              <button
                type="button"
                onClick={() => setHideBalances((prev) => !prev)}
                aria-label={hideBalances ? 'Show balances' : 'Hide balances'}
                aria-pressed={hideBalances}
                title={hideBalances ? 'Show balances' : 'Mask balances'}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-default bg-surface-1 text-foreground-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-foreground max-md:h-10 max-md:w-10"
              >
                {hideBalances ? (
                  <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Eye className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>
              <Link href="/packages/history" className={SECONDARY_LINK_SM}>
                Topup History
              </Link>
              <Link href="/network/tree" className={SECONDARY_LINK_SM}>
                Binary Tree
              </Link>
              <Link href="/deposits/usdt" className={PRIMARY_LINK_SM}>
                <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                Deposit
              </Link>
            </>
          }
        />

        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left Account Identity & Balances Card */}
          <InnerPanel className="flex flex-col justify-between p-5 lg:col-span-7">
            <div>
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-[14.5px] font-semibold tracking-[-0.015em] text-foreground">
                      {data.member.fullName}
                    </span>
                    <span className="font-mono text-[12.5px] font-semibold tabular-nums text-foreground-secondary">
                      · {data.member.memberCode}
                    </span>
                    <span className="inline-flex h-6 shrink-0 items-center rounded-full border border-border-accent bg-badge-brand px-2.5 text-[11px] font-semibold leading-none text-brand">
                      {data.member.rank || 'Member'}
                    </span>
                    <StatusChip status={data.member.status} tone={mapStatusTone(data.member.status)} />
                  </div>
                  <p className="mt-1 text-[12px] text-foreground-tertiary tabular-nums">
                    Sponsor: <span className="font-mono text-foreground-secondary">{data.member.sponsorCode || 'Root'}</span> · Joined {formatDate(data.member.joinedAt)}
                  </p>
                </div>

                <span className="inline-flex h-6 shrink-0 items-center rounded-md border border-border-subtle bg-surface-1 px-2 text-[11px] font-semibold tabular-nums text-foreground-secondary">
                  {data.earningCap.multiplier}x Cap
                </span>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div className="min-w-0">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                    Fund Wallet
                  </div>
                  <div
                    data-metric
                    title={hideBalances ? undefined : formatExact6(data.kpis.fundWallet)}
                    className="mt-1 text-[15px] font-bold leading-snug tracking-[-0.015em] text-foreground tabular-nums"
                  >
                    {maskMoney(data.kpis.fundWallet)}{' '}
                    <span className="text-[11px] font-medium text-foreground-tertiary">USD</span>
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                    Working Wallet
                  </div>
                  <div
                    data-metric
                    title={hideBalances ? undefined : formatExact6(data.kpis.withdrawalBalance)}
                    className="mt-1 text-[15px] font-bold leading-snug tracking-[-0.015em] text-brand tabular-nums"
                  >
                    {maskMoney(data.kpis.withdrawalBalance)}{' '}
                    <span className="text-[11px] font-medium text-foreground-tertiary">USD</span>
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                    Total Purchase
                  </div>
                  <div
                    data-metric
                    title={hideBalances ? undefined : formatExact6(data.kpis.totalPurchase)}
                    className="mt-1 text-[15px] font-bold leading-snug tracking-[-0.015em] text-foreground tabular-nums"
                  >
                    {maskMoney(data.kpis.totalPurchase)}{' '}
                    <span className="text-[11px] font-medium text-foreground-tertiary">USD</span>
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                    Earning Cap %
                  </div>
                  <div
                    data-metric
                    className="mt-1 text-[15px] font-bold leading-snug tracking-[-0.015em] text-foreground tabular-nums"
                  >
                    {capPct}%
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-foreground-tertiary tabular-nums">
                    {maskMoney(data.earningCap.totalEarned)} / {maskMoney(data.earningCap.maxEarningCap)}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border-subtle pt-4">
              <Link href="/packages/activate" className={PRIMARY_LINK_SM}>
                <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                Top Up
              </Link>
              <Link href="/withdrawals" className={SECONDARY_LINK_SM}>
                Withdraw
              </Link>
              <Link href="/wallets/transfer-fund" className={SECONDARY_LINK_SM}>
                Transfer
              </Link>
              <Link href="/profile" className={SECONDARY_LINK_SM}>
                Profile
              </Link>
            </div>
          </InnerPanel>

          {/* Right Package Activation Action Card */}
          <InnerPanel dashed className="flex flex-col justify-between p-5 lg:col-span-5">
            <div>
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-default bg-surface-1 text-foreground">
                    <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <h3 className="text-[14px] font-semibold leading-snug tracking-[-0.01em] text-foreground">
                    Activate or Upgrade Package
                  </h3>
                </div>
                <span className="inline-flex h-5 shrink-0 items-center rounded-full border border-border-subtle bg-surface-2 px-2 text-[10px] font-semibold uppercase tracking-[0.05em] text-foreground-secondary">
                  BEP20
                </span>
              </div>

              <p className="mt-2.5 text-[12.5px] leading-[1.5] text-foreground-tertiary">
                Deploy Fund Wallet capital into an active Vantora investment tier with automated monthly ROI.
              </p>

              <div className="mt-4 flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-2 px-2 py-1 text-[11px] font-medium text-foreground-secondary">
                  <TrendingUp className="h-3 w-3 text-brand" strokeWidth={1.75} aria-hidden="true" />
                  7% Monthly ROI
                </span>
                <span className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-2 px-2 py-1 text-[11px] font-medium text-foreground-secondary">
                  <Zap className="h-3 w-3 text-brand" strokeWidth={1.75} aria-hidden="true" />
                  Instant Activation
                </span>
                <span className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-2 px-2 py-1 text-[11px] font-medium text-foreground-secondary">
                  <ShieldCheck className="h-3 w-3 text-brand" strokeWidth={1.75} aria-hidden="true" />
                  Verified Ledger
                </span>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <Link href="/packages/activate" className={PRIMARY_LINK_SM}>
                <span>Activate Package</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
              </Link>
              <Link href="/deposits/usdt" className={SECONDARY_LINK_SM}>
                Deposit USDT
              </Link>
            </div>
          </InnerPanel>
        </div>
      </SurfaceCard>

      {/* ====================================================================
          Band 4 — Slim Horizontal Quick-Access & Referral Bar
          ==================================================================== */}
      <SurfaceCard id="referral" padding="md" className="scroll-mt-20">
        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface-2 text-brand">
              <Share2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[14px] font-semibold leading-snug tracking-[-0.01em] text-foreground">
                Partner Referral &amp; Quick Access
              </h2>
              <p
                title={referralUrl}
                className="mt-0.5 truncate font-mono text-[11.5px] text-foreground-tertiary"
              >
                {referralUrl || 'Generating referral link…'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" onClick={handleCopyReferral} disabled={!referralUrl}>
              {copied ? (
                <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              )}
              {copied ? 'Copied' : 'Copy Referral Link'}
            </Button>
            <a
              href={`https://wa.me/?text=${shareText}`}
              target="_blank"
              rel="noopener noreferrer"
              className={SECONDARY_LINK_SM}
            >
              WhatsApp
            </a>
            <a
              href={`https://t.me/share/url?url=${encodedUrl}&text=${encodeURIComponent('Join Vantora Asset Management')}`}
              target="_blank"
              rel="noopener noreferrer"
              className={SECONDARY_LINK_SM}
            >
              Telegram
            </a>
            <Link href="/network/tree" className={SECONDARY_LINK_SM}>
              Binary Tree
            </Link>
            <Link href="/deposits/manual" className={SECONDARY_LINK_SM}>
              Manual Deposit
            </Link>
          </div>
        </div>
      </SurfaceCard>

      {/* ====================================================================
          Band 5 — Two-Column Analytics Split (7/5)
          ==================================================================== */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <CashflowChartCard
            title="Cashflow Analytics"
            subtitle="Settled deposits & income vs. withdrawals"
            points={cashflowModel.points}
            timeframe={timeframe}
            onTimeframeChange={setTimeframe}
            totalInflow={cashflowModel.totalInflow}
            totalOutflow={cashflowModel.totalOutflow}
            netCashflow={cashflowModel.netCashflow}
            netPositive={cashflowModel.netPositive}
            masked={hideBalances}
            loading={refreshing && recentFeed.length === 0}
            className="h-full"
          />
        </div>

        <SurfaceCard padding="lg" className="flex h-full flex-col justify-between lg:col-span-5">
          <div>
            <SurfaceCardHeader
              icon={<PieChart className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />}
              title="Portfolio Overview"
              right={<StatusChip status={data.member.status} tone={mapStatusTone(data.member.status)} />}
            />

            <div className="mt-5">
              <div className="text-[12px] font-medium text-foreground-tertiary">
                Total Liquidity
              </div>
              <div className="mt-1 flex flex-wrap items-baseline gap-2">
                <span
                  data-metric
                  className="text-[26px] font-bold leading-none tracking-[-0.025em] text-foreground tabular-nums"
                >
                  {maskMicros(totalLiquidityMicros)}
                </span>
                <span className="inline-flex items-center rounded-md bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-foreground-tertiary">
                  USD
                </span>
              </div>
            </div>

            <div className="mt-4">
              <div
                className="flex h-2 w-full overflow-hidden rounded-full bg-surface-2"
                role="img"
                aria-label={`Fund Wallet ${fundText}% and Working Wallet ${workingText}%`}
              >
                <div
                  className="h-full bg-brand-primary transition-all"
                  style={{ width: `${fundPct}%` }}
                />
                <div
                  className="h-full bg-status-success-solid transition-all"
                  style={{ width: `${workingPct}%` }}
                />
              </div>
              <div className="mt-1.5 text-right text-[11px] font-medium text-foreground-tertiary tabular-nums">
                {fundText}% / {workingText}%
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <InnerPanel className="p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] font-medium text-foreground-secondary">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-brand-primary" aria-hidden="true" />
                    <span className="truncate">Fund Wallet</span>
                  </span>
                  <span className="inline-flex shrink-0 items-center rounded-full border border-border-accent bg-badge-brand px-1.5 py-0.5 text-[10px] font-semibold leading-none text-brand tabular-nums">
                    {fundText}%
                  </span>
                </div>
                <div
                  data-metric
                  title={hideBalances ? undefined : formatExact6(data.kpis.fundWallet)}
                  className="mt-2 text-[14px] font-bold tracking-[-0.015em] text-foreground tabular-nums"
                >
                  {maskMoney(data.kpis.fundWallet)}
                </div>
              </InnerPanel>

              <InnerPanel className="p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] font-medium text-foreground-secondary">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-status-success-solid" aria-hidden="true" />
                    <span className="truncate">Working Wallet</span>
                  </span>
                  <span className="inline-flex shrink-0 items-center rounded-full border border-status-success-border bg-status-success-bg px-1.5 py-0.5 text-[10px] font-semibold leading-none text-status-success-text tabular-nums">
                    {workingText}%
                  </span>
                </div>
                <div
                  data-metric
                  title={hideBalances ? undefined : formatExact6(data.kpis.withdrawalBalance)}
                  className="mt-2 text-[14px] font-bold tracking-[-0.015em] text-foreground tabular-nums"
                >
                  {maskMoney(data.kpis.withdrawalBalance)}
                </div>
              </InnerPanel>

              <InnerPanel className="p-3">
                <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-foreground-secondary">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-status-success-text" strokeWidth={1.75} aria-hidden="true" />
                  <span className="truncate">Total Purchase</span>
                </div>
                <div
                  data-metric
                  title={hideBalances ? undefined : formatExact6(data.kpis.totalPurchase)}
                  className="mt-2 text-[14px] font-bold tracking-[-0.015em] text-foreground tabular-nums"
                >
                  {maskMoney(data.kpis.totalPurchase)}
                </div>
              </InnerPanel>

              <InnerPanel className="p-3">
                <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-foreground-secondary">
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-status-info-text" strokeWidth={1.75} aria-hidden="true" />
                  <span className="truncate">Total Withdrawn</span>
                </div>
                <div
                  data-metric
                  title={hideBalances ? undefined : formatExact6(data.business.totalWithdrawal)}
                  className="mt-2 text-[14px] font-bold tracking-[-0.015em] text-foreground tabular-nums"
                >
                  {maskMoney(data.business.totalWithdrawal)}
                </div>
              </InnerPanel>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-2">
            <Link href="/deposits/usdt" className={cn(PRIMARY_LINK_SM, 'px-2')}>
              <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
              Deposit
            </Link>
            <Link href="/wallets/transfer-fund" className={cn(SECONDARY_LINK_SM, 'px-2')}>
              Transfer
            </Link>
            <Link href="/withdrawals" className={cn(SECONDARY_LINK_SM, 'px-2')}>
              Withdraw
            </Link>
          </div>
        </SurfaceCard>
      </div>

      {/* ====================================================================
          Band 6 — Tabbed Income & Network Activity Card
          ==================================================================== */}
      <SurfaceCard padding="lg">
        <SurfaceCardHeader
          icon={<Activity className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />}
          title="Income & Network Activity"
          badge={<StatusChip status="live" label="Live" tone="success" />}
          subtitle="Real-time ROI accruals, level commissions, salary rewards, and pending funding requests."
          right={
            <>
              <Link href="/income/roi" className={SECONDARY_LINK_SM}>
                ROI Ledger
              </Link>
              <button
                type="button"
                onClick={() => void loadDashboard(true)}
                disabled={refreshing}
                aria-label="Refresh income and network activity"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-default bg-surface-1 text-foreground-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-foreground disabled:cursor-not-allowed disabled:opacity-48 max-md:h-10 max-md:w-10"
              >
                <RefreshCw
                  className={cn('h-3.5 w-3.5', refreshing ? 'animate-spin' : '')}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </button>
            </>
          }
        />

        {/* 3-Column Recessed KPI Summary Strip */}
        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
          <InnerPanel className="p-3.5">
            <div className="text-[11.5px] font-medium text-foreground-tertiary">
              Total ROI Income
            </div>
            <div
              data-metric
              title={hideBalances ? undefined : formatExact6(data.kpis.roiIncome)}
              className="mt-1 text-[16px] font-bold tracking-[-0.015em] text-foreground tabular-nums"
            >
              {maskMoney(data.kpis.roiIncome)}
            </div>
          </InnerPanel>

          <InnerPanel className="p-3.5">
            <div className="text-[11.5px] font-medium text-foreground-tertiary">
              Level &amp; Salary Income
            </div>
            <div
              data-metric
              className="mt-1 text-[16px] font-bold tracking-[-0.015em] text-foreground tabular-nums"
            >
              {maskMicros(levelPlusSalaryMicros)}
            </div>
          </InnerPanel>

          <InnerPanel className="flex items-center justify-between gap-3 p-3.5">
            <div className="min-w-0">
              <div className="text-[11.5px] font-medium text-foreground-tertiary">
                Earning Cap Progress
              </div>
              <div
                data-metric
                className="mt-1 truncate text-[13.5px] font-semibold text-foreground tabular-nums"
              >
                {maskMoney(data.earningCap.totalEarned)} / {maskMoney(data.earningCap.maxEarningCap)}
              </div>
            </div>
            <DonutProgressRing percent={capPct} size={34} tone={capTone} showPercent={true} />
          </InnerPanel>
        </div>

        {/* Underline Tabs */}
        <div className="mt-5">
          <UnderlineTabs
            tabs={activityTabs}
            activeId={activeTab}
            onChange={(id) => setActiveTab(id as ActivityTabId)}
            ariaLabel="Income and deposit activity streams"
          />
        </div>

        {/* Tab Body */}
        <div role="tabpanel" className="mt-4">
          {activeTab === 'roi' ? (
            feeds.roiRows.length === 0 ? (
              <EmptyState
                borderless
                icon={<TrendingUp className="h-5 w-5" strokeWidth={1.5} />}
                title="No entries in this stream"
                description="New accruals and transactions will appear here automatically."
              />
            ) : (
              <div className="divide-y divide-border-subtle">
                {feeds.roiRows.slice(0, 5).map((row) => (
                  <div
                    key={row.id}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-foreground">
                        {row.remark || 'Monthly ROI Accrual'}
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-foreground-tertiary tabular-nums">
                        {formatDateTime(row.creditedAt)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 sm:justify-end">
                      <span
                        data-metric
                        title={hideBalances ? undefined : formatExact6(row.amount)}
                        className="text-[13px] font-semibold text-status-success-text tabular-nums"
                      >
                        {hideBalances ? MASKED_AMOUNT : `+${formatUsd(row.amount)}`}
                      </span>
                      <StatusChip status={row.status} tone={mapStatusTone(row.status)} />
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : null}

          {activeTab === 'level' ? (
            feeds.levelRows.length === 0 ? (
              <EmptyState
                borderless
                icon={<Layers className="h-5 w-5" strokeWidth={1.5} />}
                title="No entries in this stream"
                description="New accruals and transactions will appear here automatically."
              />
            ) : (
              <div className="divide-y divide-border-subtle">
                {feeds.levelRows.slice(0, 5).map((row) => (
                  <div
                    key={row.id}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-foreground">
                        {row.fromUserName || 'Partner'}{' '}
                        <span className="font-mono text-[11.5px] text-foreground-tertiary">
                          ({row.fromUserCode})
                        </span>{' '}
                        <span className="text-[11.5px] font-semibold text-brand tabular-nums">
                          · L{row.level}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11.5px] text-foreground-tertiary tabular-nums">
                        {formatDateTime(row.creditedAt)}
                        {row.remark ? ` · ${row.remark}` : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 sm:justify-end">
                      <span
                        data-metric
                        title={hideBalances ? undefined : formatExact6(row.amount)}
                        className="text-[13px] font-semibold text-status-success-text tabular-nums"
                      >
                        {hideBalances ? MASKED_AMOUNT : `+${formatUsd(row.amount)}`}
                      </span>
                      <StatusChip status={row.status} tone={mapStatusTone(row.status)} />
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : null}

          {activeTab === 'salary' ? (
            feeds.salaryRows.length === 0 ? (
              <EmptyState
                borderless
                icon={<Wallet className="h-5 w-5" strokeWidth={1.5} />}
                title="No entries in this stream"
                description="New accruals and transactions will appear here automatically."
              />
            ) : (
              <div className="divide-y divide-border-subtle">
                {feeds.salaryRows.slice(0, 5).map((row) => (
                  <div
                    key={row.id}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-foreground">
                        {row.remark || 'Monthly Salary Reward'}
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-foreground-tertiary tabular-nums">
                        {formatDateTime(row.creditedAt)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 sm:justify-end">
                      <span
                        data-metric
                        title={hideBalances ? undefined : formatExact6(row.amount)}
                        className="text-[13px] font-semibold text-status-success-text tabular-nums"
                      >
                        {hideBalances ? MASKED_AMOUNT : `+${formatUsd(row.amount)}`}
                      </span>
                      <StatusChip status={row.status} tone={mapStatusTone(row.status)} />
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : null}

          {activeTab === 'pending' ? (
            pendingDeposits.length === 0 ? (
              <EmptyState
                borderless
                icon={<Inbox className="h-5 w-5" strokeWidth={1.5} />}
                title="No entries in this stream"
                description="New accruals and transactions will appear here automatically."
              />
            ) : (
              <div className="divide-y divide-border-subtle">
                {pendingDeposits.slice(0, 5).map((item) => (
                  <div
                    key={item.key}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-foreground">
                        {item.methodLabel}{' '}
                        <span className="text-[12px] font-normal text-foreground-tertiary">
                          · {item.reference}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-foreground-tertiary tabular-nums">
                        {formatDateTime(item.createdAt)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 sm:justify-end">
                      <span
                        data-metric
                        title={hideBalances ? undefined : formatExact6(item.amount)}
                        className="text-[13px] font-semibold text-foreground tabular-nums"
                      >
                        {maskMoney(item.amount)}
                      </span>
                      <StatusChip status={item.status} tone={mapStatusTone(item.status)} />
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : null}

          <div className="mt-3 flex justify-end border-t border-border-subtle pt-3">
            <Link
              href={activeTabMeta[activeTab].href}
              className="inline-flex items-center gap-1 rounded-sm text-[12.5px] font-medium text-brand transition-colors hover:text-brand-highlight"
            >
              <span>{activeTabMeta[activeTab].linkLabel}</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </SurfaceCard>

      {/* ====================================================================
          Band 7 — Recent Activity Full-Width Table Card
          ==================================================================== */}
      <div className="space-y-3">
        <SectionHeader
          icon={<History className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />}
          title={`Recent Activity (${recentFeed.length})`}
        />

        <SurfaceCard padding="none" className="overflow-hidden">
          {recentFeed.length === 0 ? (
            <EmptyState
              borderless
              icon={<Coins className="h-5 w-5" strokeWidth={1.5} />}
              title="No recent activity"
              description="Deposits, withdrawals, and automated income credits will appear here once recorded."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-left">
                <thead className="border-b border-border-subtle bg-surface-2">
                  <tr>
                    <th className="px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                      Transaction ID
                    </th>
                    <th className="px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                      Type
                    </th>
                    <th className="px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                      Method / Gateway
                    </th>
                    <th
                      data-numeric="true"
                      className="px-5 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary"
                    >
                      Amount
                    </th>
                    <th className="px-5 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground-tertiary">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {recentFeed.map((item) => (
                    <tr key={item.key} className="transition-colors hover:bg-hover">
                      <td className="px-5 py-3.5 align-middle">
                        <div
                          title={item.id}
                          className="text-[13px] font-semibold leading-snug text-foreground tabular-nums"
                        >
                          #{shortTxId(item.id)}
                        </div>
                        <div className="mt-0.5 text-[11.5px] leading-snug text-foreground-tertiary tabular-nums">
                          {formatDateTime(item.timestamp)}
                        </div>
                      </td>

                      <td className="px-5 py-3.5 align-middle">
                        <div className="inline-flex items-center gap-2.5">
                          <span
                            className={cn(
                              'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                              item.category === 'withdrawal'
                                ? 'bg-status-danger-bg text-status-danger-text'
                                : item.category === 'deposit'
                                  ? 'bg-status-success-bg text-status-success-text'
                                  : 'bg-badge-brand text-brand',
                            )}
                            aria-hidden="true"
                          >
                            {item.category === 'withdrawal' ? (
                              <ArrowUp className="h-3.5 w-3.5" strokeWidth={1.75} />
                            ) : item.category === 'deposit' ? (
                              <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                            ) : (
                              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                            )}
                          </span>
                          <span className="text-[13px] font-medium text-foreground">
                            {item.typeLabel}
                          </span>
                        </div>
                      </td>

                      <td className="px-5 py-3.5 align-middle text-[12px] font-medium uppercase tracking-[0.03em] text-foreground-secondary">
                        {item.method}
                      </td>

                      <td
                        data-numeric="true"
                        title={hideBalances ? undefined : formatExact6(item.amount)}
                        className="px-5 py-3.5 text-right align-middle text-[13px] font-bold text-foreground tabular-nums"
                      >
                        {hideBalances ? MASKED_AMOUNT : `${formatUsd(item.amount)} USD`}
                      </td>

                      <td className="px-5 py-3.5 text-right align-middle">
                        <StatusChip status={item.status} tone={mapStatusTone(item.status)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SurfaceCard>
      </div>
    </div>
  );
}
