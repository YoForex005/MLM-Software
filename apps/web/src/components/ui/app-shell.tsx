"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ChevronsLeft,
  ChevronsRight,
  HelpCircle,
  LayoutGrid,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  User,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { BrandEmblem } from "./brand-lockup";
import { ThemeToggle } from "./theme-toggle";

export interface AppShellBreadcrumb {
  label: string;
  href?: string;
}

export interface AppShellNavItem {
  label: string;
  href: string;
  icon?: React.ReactNode;
  badge?: string | number;
}

export interface AppShellNavGroup {
  label: string;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  items: AppShellNavItem[];
}

export interface AppShellUser {
  name: string;
  subtitle: string;
  initials: string;
}

export interface AppShellProps {
  portal: "member" | "admin";
  breadcrumbs: AppShellBreadcrumb[];
  navGroups: AppShellNavGroup[];
  user: AppShellUser;
  headerRight?: React.ReactNode;
  banner?: React.ReactNode;
  walletPill?: {
    amount: string;
    currency?: string;
    href?: string;
    label?: string;
  };
  statusPill?: {
    label: string;
    icon?: React.ReactNode;
    href?: string;
  };
  supportHref?: string;
  profileHref?: string;
  securityHref?: string;
  notificationsCount?: number;
  onNotificationsClick?: () => void;
  quickApps?: {
    label: string;
    description?: string;
    href: string;
    icon: React.ReactNode;
  }[];
  promoCard?: {
    title: string;
    href: string;
    icon?: React.ReactNode;
  };
  onLogout?: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

const SIDEBAR_STORAGE_KEY = "vantora_sidebar_collapsed";
const sidebarSubscribers = new Set<() => void>();

function subscribeSidebarCollapsed(callback: () => void): () => void {
  sidebarSubscribers.add(callback);
  function handleStorage(event: StorageEvent) {
    if (event.key === SIDEBAR_STORAGE_KEY) {
      callback();
    }
  }
  window.addEventListener("storage", handleStorage);
  return () => {
    sidebarSubscribers.delete(callback);
    window.removeEventListener("storage", handleStorage);
  };
}

function getSidebarCollapsedSnapshot(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function getSidebarCollapsedServerSnapshot(): boolean {
  return false;
}

function setSidebarCollapsedPreference(next: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
  } catch {
    // Ignore storage access errors in restricted browsing contexts.
  }
  for (const callback of sidebarSubscribers) {
    callback();
  }
}

function isNavItemActive(pathname: string, href: string): boolean {
  if (pathname === href) return true;
  if (href === "/" || href === "/console" || href === "/dashboard") {
    return false;
  }
  return pathname.startsWith(`${href}/`);
}

function findActiveGroupLabel(
  navGroups: AppShellNavGroup[],
  pathname: string
): string | null {
  for (const group of navGroups) {
    if (
      group.items.length > 1 &&
      group.items.some((item) => isNavItemActive(pathname, item.href))
    ) {
      return group.label;
    }
  }
  return null;
}

function buildInitialOpenGroups(
  navGroups: AppShellNavGroup[],
  pathname: string
): Record<string, boolean> {
  const initial: Record<string, boolean> = {};
  for (const group of navGroups) {
    if (group.items.length <= 1) continue;
    const hasActive = group.items.some((item) =>
      isNavItemActive(pathname, item.href)
    );
    if (group.defaultOpen || hasActive) {
      initial[group.label] = true;
    }
  }
  return initial;
}

interface SidebarNavContentProps {
  portal: "member" | "admin";
  navGroups: AppShellNavGroup[];
  pathname: string;
  collapsed: boolean;
  openGroups: Record<string, boolean>;
  onToggleGroup: (label: string) => void;
  onExpandAndOpenGroup?: (label: string) => void;
  onNavigate?: () => void;
  onLogout?: () => void;
  promoCard?: AppShellProps["promoCard"];
  showCollapseFooter?: boolean;
  onToggleCollapse?: () => void;
}

function SidebarNavContent({
  portal,
  navGroups,
  pathname,
  collapsed,
  openGroups,
  onToggleGroup,
  onExpandAndOpenGroup,
  onNavigate,
  onLogout,
  promoCard,
  showCollapseFooter = false,
  onToggleCollapse,
}: SidebarNavContentProps) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-surface-1">
      <nav
        aria-label={portal === "admin" ? "Admin navigation" : "Member navigation"}
        className={cn(
          "flex-1 overflow-y-auto py-3",
          collapsed ? "space-y-1.5 px-2" : "space-y-1 px-3"
        )}
      >
        {navGroups.map((group) => {
          if (group.items.length === 0) return null;

          if (group.items.length === 1) {
            const item = group.items[0];
            const active = isNavItemActive(pathname, item.href);
            const iconNode = group.icon ?? item.icon;

            if (collapsed) {
              return (
                <Link
                  key={`${group.label}-${item.href}`}
                  href={item.href}
                  onClick={onNavigate}
                  title={item.label}
                  aria-label={item.label}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "mx-auto flex h-10 w-10 items-center justify-center rounded-xl transition-colors",
                    active
                      ? "bg-nav-active text-nav-active-text"
                      : "text-foreground-secondary hover:bg-hover hover:text-foreground"
                  )}
                >
                  <span
                    className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center [&>svg]:h-[18px] [&>svg]:w-[18px]"
                    aria-hidden="true"
                  >
                    {iconNode}
                  </span>
                </Link>
              );
            }

            return (
              <Link
                key={`${group.label}-${item.href}`}
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-3 rounded-xl px-3 text-[13.5px] transition-colors max-xl:min-h-[44px]",
                  active
                    ? "bg-nav-active font-semibold text-nav-active-text"
                    : "font-medium text-foreground-secondary hover:bg-hover hover:text-foreground"
                )}
              >
                <span
                  className={cn(
                    "inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center [&>svg]:h-[18px] [&>svg]:w-[18px]",
                    active ? "text-nav-active-text" : "text-foreground-tertiary"
                  )}
                  aria-hidden="true"
                >
                  {iconNode}
                </span>
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.badge !== undefined && item.badge !== "" ? (
                  <span className="tabular-nums inline-flex h-[18px] shrink-0 items-center rounded-md border border-border-default bg-surface-2 px-1.5 font-mono text-[10.5px] font-medium text-foreground-secondary">
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            );
          }

          const hasActiveChild = group.items.some((item) =>
            isNavItemActive(pathname, item.href)
          );
          const isOpen = Boolean(openGroups[group.label]);
          const groupIcon = group.icon ?? group.items[0]?.icon;

          if (collapsed) {
            return (
              <button
                key={group.label}
                type="button"
                title={group.label}
                aria-label={group.label}
                onClick={() => onExpandAndOpenGroup?.(group.label)}
                className={cn(
                  "mx-auto flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl transition-colors",
                  hasActiveChild
                    ? "bg-nav-active text-nav-active-text"
                    : "text-foreground-secondary hover:bg-hover hover:text-foreground"
                )}
              >
                <span
                  className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center [&>svg]:h-[18px] [&>svg]:w-[18px]"
                  aria-hidden="true"
                >
                  {groupIcon}
                </span>
              </button>
            );
          }

          return (
            <div key={group.label}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => onToggleGroup(group.label)}
                className={cn(
                  "flex h-10 w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl px-3 text-[13.5px] transition-colors max-xl:min-h-[44px]",
                  isOpen || hasActiveChild
                    ? "bg-nav-open font-semibold text-foreground"
                    : "font-medium text-foreground-secondary hover:bg-hover hover:text-foreground"
                )}
              >
                <span className="flex min-w-0 flex-1 items-center gap-3">
                  <span
                    className={cn(
                      "inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center [&>svg]:h-[18px] [&>svg]:w-[18px]",
                      hasActiveChild
                        ? "text-brand-interactive"
                        : isOpen
                          ? "text-foreground"
                          : "text-foreground-tertiary"
                    )}
                    aria-hidden="true"
                  >
                    {groupIcon}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-left">
                    {group.label}
                  </span>
                </span>
                {isOpen ? (
                  <ChevronUp
                    className="h-4 w-4 shrink-0 text-foreground-tertiary"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                ) : (
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-foreground-tertiary"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                )}
              </button>

              {isOpen ? (
                <div className="mt-1 mb-1.5 ml-[21px] space-y-0.5 border-l border-border-default pl-3.5">
                  {group.items.map((item) => {
                    const active = isNavItemActive(pathname, item.href);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={onNavigate}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex h-9 items-center justify-between gap-2 rounded-lg px-2.5 text-[13px] transition-colors max-xl:min-h-[40px]",
                          active
                            ? "bg-nav-active font-semibold text-nav-active-text"
                            : "font-medium text-foreground-secondary hover:bg-hover hover:text-foreground"
                        )}
                      >
                        <span className="flex min-w-0 flex-1 items-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className={cn(
                              "h-3.5 w-3.5 shrink-0 rounded-full",
                              active
                                ? "border-2 border-brand-interactive bg-badge-brand"
                                : "border-[1.5px] border-border-strong bg-transparent"
                            )}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.badge !== undefined && item.badge !== "" ? (
                          <span className="tabular-nums inline-flex h-[18px] shrink-0 items-center rounded-md border border-border-default bg-surface-2 px-1.5 font-mono text-[10.5px] font-medium text-foreground-secondary">
                            {item.badge}
                          </span>
                        ) : null}
                      </Link>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}

        {onLogout ? (
          <button
            type="button"
            onClick={() => {
              onNavigate?.();
              onLogout();
            }}
            title={collapsed ? "Logout" : undefined}
            aria-label={collapsed ? "Logout" : undefined}
            className={cn(
              "flex h-10 cursor-pointer items-center rounded-xl text-[13.5px] font-medium text-foreground-secondary transition-colors hover:bg-hover hover:text-foreground max-xl:min-h-[44px]",
              collapsed
                ? "mx-auto w-10 justify-center"
                : "w-full gap-3 px-3"
            )}
          >
            <LogOut
              className="h-[18px] w-[18px] shrink-0 text-foreground-tertiary"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            {collapsed ? null : <span className="truncate">Logout</span>}
          </button>
        ) : null}
      </nav>

      {!collapsed && promoCard ? (
        <Link
          href={promoCard.href}
          onClick={onNavigate}
          className="mx-3 mb-3 flex shrink-0 items-center gap-3 rounded-xl border border-border-subtle bg-surface-2 p-3 transition-colors hover:border-border-accent"
        >
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-surface-1 text-brand [&>svg]:h-4 [&>svg]:w-4"
          >
            {promoCard.icon ?? <Users className="h-4 w-4" strokeWidth={1.5} />}
          </span>
          <span className="min-w-0 flex-1 text-[12.5px] font-semibold leading-[1.35] text-foreground">
            {promoCard.title}
          </span>
        </Link>
      ) : null}

      {showCollapseFooter ? (
        <div
          className={cn(
            "flex h-11 shrink-0 items-center border-t border-border-subtle",
            collapsed ? "justify-center px-2" : "px-4"
          )}
        >
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-foreground-tertiary transition-colors hover:bg-hover hover:text-foreground"
          >
            {collapsed ? (
              <ChevronsRight
                className="h-4 w-4"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            ) : (
              <ChevronsLeft
                className="h-4 w-4"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            )}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function AppShell({
  portal,
  breadcrumbs,
  navGroups,
  user,
  headerRight,
  banner,
  walletPill,
  statusPill,
  supportHref,
  profileHref,
  securityHref,
  notificationsCount,
  onNotificationsClick,
  quickApps,
  promoCard,
  onLogout,
  footer,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<"apps" | "profile" | null>(null);
  const [prevPathname, setPrevPathname] = useState(pathname);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() =>
    buildInitialOpenGroups(navGroups, pathname)
  );

  const collapsed = useSyncExternalStore(
    subscribeSidebarCollapsed,
    getSidebarCollapsedSnapshot,
    getSidebarCollapsedServerSnapshot
  );

  const appsMenuRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    if (openMenu !== null) {
      setOpenMenu(null);
    }
    const activeGroup = findActiveGroupLabel(navGroups, pathname);
    if (activeGroup && !openGroups[activeGroup]) {
      setOpenGroups((prev) => ({ ...prev, [activeGroup]: true }));
    }
  }

  useEffect(() => {
    if (!drawerOpen) return;
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setDrawerOpen(false);
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKey);
    };
  }, [drawerOpen]);

  useEffect(() => {
    if (!openMenu) return;
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (
        openMenu === "apps" &&
        appsMenuRef.current &&
        !appsMenuRef.current.contains(target)
      ) {
        setOpenMenu(null);
      } else if (
        openMenu === "profile" &&
        profileMenuRef.current &&
        !profileMenuRef.current.contains(target)
      ) {
        setOpenMenu(null);
      }
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpenMenu(null);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKey);
    };
  }, [openMenu]);

  function handleToggleCollapse() {
    setSidebarCollapsedPreference(!collapsed);
  }

  function handleToggleGroup(label: string) {
    setOpenGroups((prev) => ({ ...prev, [label]: !prev[label] }));
  }

  function handleExpandAndOpenGroup(label: string) {
    setSidebarCollapsedPreference(false);
    setOpenGroups((prev) => ({ ...prev, [label]: true }));
  }

  const homeHref = portal === "admin" ? "/console" : "/dashboard";
  const walletCurrency = walletPill?.currency ?? "USD";
  const unreadCount = notificationsCount ?? 0;
  const notificationLabel =
    unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications";
  const showNotifications = Boolean(onNotificationsClick || supportHref);

  return (
    <div className="min-h-screen w-full bg-canvas text-foreground">
      {/* Full-width sticky 56px top utility navbar */}
      <header className="sticky top-0 z-(--z-chrome) flex h-14 w-full items-center justify-between gap-2 border-b border-border-subtle bg-surface-1">
        {/* Left cluster */}
        <div className="flex min-w-0 items-center gap-2 px-2.5 sm:gap-3 sm:px-3 md:px-4">
          <button
            type="button"
            onClick={handleToggleCollapse}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            className="hidden h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-foreground-secondary transition-colors hover:bg-hover hover:text-foreground xl:inline-flex"
          >
            {collapsed ? (
              <PanelLeftOpen
                className="h-[18px] w-[18px]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            ) : (
              <PanelLeftClose
                className="h-[18px] w-[18px]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation menu"
            className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-foreground-secondary transition-colors hover:bg-hover hover:text-foreground xl:hidden"
          >
            <Menu className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
          </button>

          <Link
            href={homeHref}
            aria-label={
              portal === "admin"
                ? "Vantora Operations Console"
                : "Vantora Dashboard"
            }
            className="inline-flex shrink-0 items-center rounded-full"
          >
            <BrandEmblem size={36} />
          </Link>

          <nav
            aria-label="Breadcrumb"
            className="ml-1 hidden min-w-0 items-center gap-1.5 text-[13px] md:flex"
          >
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <span
                  key={`${crumb.label}-${idx}`}
                  className={cn(
                    "inline-flex min-w-0 items-center gap-1.5",
                    isLast ? "shrink-0" : "shrink"
                  )}
                >
                  {idx > 0 ? (
                    <ChevronRight
                      className="h-3.5 w-3.5 shrink-0 text-foreground-tertiary"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  ) : null}
                  {crumb.href && !isLast ? (
                    <Link
                      href={crumb.href}
                      className="truncate whitespace-nowrap text-foreground-tertiary transition-colors hover:text-foreground"
                    >
                      {crumb.label}
                    </Link>
                  ) : (
                    <span
                      className={cn(
                        "truncate whitespace-nowrap",
                        isLast
                          ? "font-medium text-foreground"
                          : "text-foreground-tertiary"
                      )}
                    >
                      {crumb.label}
                    </span>
                  )}
                </span>
              );
            })}
          </nav>
        </div>

        {/* Right utility cluster */}
        <div className="flex shrink-0 items-center gap-1 px-2.5 sm:gap-2 sm:px-3 md:px-4">
          {walletPill ? (
            walletPill.href ? (
              <Link
                href={walletPill.href}
                aria-label={walletPill.label ?? `Wallet balance ${walletPill.amount} ${walletCurrency}`.trim()}
                className="inline-flex h-9 max-w-[140px] items-center gap-1 rounded-lg border border-border-subtle bg-surface-2 px-1.5 transition-colors hover:border-border-strong sm:max-w-none sm:gap-2 sm:px-3"
              >
                <Wallet
                  className="hidden h-4 w-4 shrink-0 text-foreground-tertiary sm:block"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span className="tabular-nums truncate text-[12.5px] font-semibold text-foreground sm:text-[13px]">
                  {walletPill.amount}
                </span>
                {walletCurrency ? (
                  <span className="shrink-0 text-[10.5px] font-medium text-foreground-tertiary sm:text-[11px]">
                    {walletCurrency}
                  </span>
                ) : null}
              </Link>
            ) : (
              <div
                aria-label={walletPill.label}
                title={walletPill.label}
                className="inline-flex h-9 max-w-[140px] items-center gap-1 rounded-lg border border-border-subtle bg-surface-2 px-1.5 transition-colors hover:border-border-strong sm:max-w-none sm:gap-2 sm:px-3"
              >
                <Wallet
                  className="hidden h-4 w-4 shrink-0 text-foreground-tertiary sm:block"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span className="tabular-nums truncate text-[12.5px] font-semibold text-foreground sm:text-[13px]">
                  {walletPill.amount}
                </span>
                {walletCurrency ? (
                  <span className="shrink-0 text-[10.5px] font-medium text-foreground-tertiary sm:text-[11px]">
                    {walletCurrency}
                  </span>
                ) : null}
              </div>
            )
          ) : null}

          <ThemeToggle compact borderless />

          {statusPill ? (
            statusPill.href ? (
              <Link
                href={statusPill.href}
                className="hidden h-8 items-center gap-1.5 rounded-lg border border-border-default bg-surface-1 px-2.5 text-[12px] font-medium text-foreground-secondary transition-colors hover:bg-hover hover:text-foreground sm:inline-flex"
              >
                {statusPill.icon ? (
                  <span
                    className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center [&>svg]:h-3.5 [&>svg]:w-3.5"
                    aria-hidden="true"
                  >
                    {statusPill.icon}
                  </span>
                ) : null}
                <span className="tabular-nums whitespace-nowrap">{statusPill.label}</span>
              </Link>
            ) : (
              <span className="hidden h-8 items-center gap-1.5 rounded-lg border border-border-default bg-surface-1 px-2.5 text-[12px] font-medium text-foreground-secondary transition-colors hover:bg-hover sm:inline-flex">
                {statusPill.icon ? (
                  <span
                    className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center [&>svg]:h-3.5 [&>svg]:w-3.5"
                    aria-hidden="true"
                  >
                    {statusPill.icon}
                  </span>
                ) : null}
                <span className="tabular-nums whitespace-nowrap">{statusPill.label}</span>
              </span>
            )
          ) : null}

          {supportHref ? (
            <Link
              href={supportHref}
              aria-label="Help & support"
              className="hidden h-9 w-9 items-center justify-center rounded-lg text-foreground-secondary transition-colors hover:bg-hover hover:text-foreground md:inline-flex"
            >
              <HelpCircle
                className="h-[18px] w-[18px]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            </Link>
          ) : null}

          {showNotifications ? (
            onNotificationsClick ? (
              <button
                type="button"
                onClick={onNotificationsClick}
                aria-label={notificationLabel}
                className="relative inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-foreground-secondary transition-colors hover:bg-hover hover:text-foreground"
              >
                <Bell
                  className="h-[18px] w-[18px]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                {unreadCount > 0 ? (
                  <span
                    aria-hidden="true"
                    className="absolute top-2 right-2 h-2 w-2 rounded-full bg-brand-primary ring-2 ring-surface-1"
                  />
                ) : null}
              </button>
            ) : (
              <Link
                href={supportHref!}
                aria-label={notificationLabel}
                className="relative inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-foreground-secondary transition-colors hover:bg-hover hover:text-foreground"
              >
                <Bell
                  className="h-[18px] w-[18px]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                {unreadCount > 0 ? (
                  <span
                    aria-hidden="true"
                    className="absolute top-2 right-2 h-2 w-2 rounded-full bg-brand-primary ring-2 ring-surface-1"
                  />
                ) : null}
              </Link>
            )
          ) : null}

          {quickApps && quickApps.length > 0 ? (
            <div ref={appsMenuRef} className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenMenu((prev) => (prev === "apps" ? null : "apps"))
                }
                aria-label="Quick launch apps"
                aria-expanded={openMenu === "apps"}
                aria-haspopup="menu"
                className={cn(
                  "inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors",
                  openMenu === "apps"
                    ? "bg-hover text-foreground"
                    : "text-foreground-secondary hover:bg-hover hover:text-foreground"
                )}
              >
                <LayoutGrid
                  className="h-[18px] w-[18px]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              </button>

              {openMenu === "apps" ? (
                <div
                  role="menu"
                  aria-label="Quick launch apps"
                  className="absolute top-full right-0 z-(--z-popover) mt-2 w-72 rounded-2xl border border-border-default bg-surface-elevated p-2 shadow-popover"
                >
                  <div className="grid grid-cols-2 gap-1.5">
                    {quickApps.map((app) => (
                      <Link
                        key={`${app.label}-${app.href}`}
                        href={app.href}
                        role="menuitem"
                        onClick={() => setOpenMenu(null)}
                        className="flex flex-col gap-1.5 rounded-xl border border-border-subtle bg-surface-2 p-2.5 transition-colors hover:border-border-accent hover:bg-hover"
                      >
                        <span
                          aria-hidden="true"
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-surface-1 text-brand [&>svg]:h-3.5 [&>svg]:w-3.5"
                        >
                          {app.icon}
                        </span>
                        <span className="truncate text-[12.5px] font-semibold leading-[1.3] text-foreground">
                          {app.label}
                        </span>
                        {app.description ? (
                          <span className="line-clamp-2 text-[11px] leading-[1.35] text-foreground-tertiary">
                            {app.description}
                          </span>
                        ) : null}
                      </Link>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {headerRight}

          {/* Profile Avatar Dropdown Menu */}
          <div ref={profileMenuRef} className="relative">
            <button
              type="button"
              onClick={() =>
                setOpenMenu((prev) => (prev === "profile" ? null : "profile"))
              }
              aria-label={`Account menu for ${user.name}`}
              aria-expanded={openMenu === "profile"}
              aria-haspopup="menu"
              className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border-accent bg-badge-brand text-[12px] font-bold uppercase text-brand transition-colors hover:border-border-accent-strong"
            >
              {user.initials.slice(0, 2)}
            </button>

            {openMenu === "profile" ? (
              <div
                role="menu"
                aria-label="Account menu"
                className="absolute top-full right-0 z-(--z-popover) mt-2 w-60 rounded-2xl border border-border-default bg-surface-elevated p-1.5 shadow-popover"
              >
                <div className="mb-1 border-b border-border-subtle px-3 py-2.5">
                  <p className="truncate text-[13.5px] font-semibold leading-[1.3] text-foreground">
                    {user.name}
                  </p>
                  <p className="tabular-nums mt-0.5 truncate font-mono text-[11.5px] leading-[1.3] text-foreground-tertiary">
                    {user.subtitle}
                  </p>
                </div>

                {profileHref ? (
                  <Link
                    href={profileHref}
                    role="menuitem"
                    onClick={() => setOpenMenu(null)}
                    className="flex h-9 items-center gap-2.5 rounded-lg px-3 text-[13px] font-medium text-foreground-secondary transition-colors hover:bg-hover hover:text-foreground"
                  >
                    <User
                      className="h-4 w-4 shrink-0 text-foreground-tertiary"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    <span>Profile</span>
                  </Link>
                ) : null}

                {securityHref ? (
                  <Link
                    href={securityHref}
                    role="menuitem"
                    onClick={() => setOpenMenu(null)}
                    className="flex h-9 items-center gap-2.5 rounded-lg px-3 text-[13px] font-medium text-foreground-secondary transition-colors hover:bg-hover hover:text-foreground"
                  >
                    <ShieldCheck
                      className="h-4 w-4 shrink-0 text-foreground-tertiary"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    <span>Security</span>
                  </Link>
                ) : null}

                {onLogout ? (
                  <>
                    {profileHref || securityHref ? (
                      <div className="my-1 border-t border-border-subtle" />
                    ) : null}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenu(null);
                        onLogout();
                      }}
                      className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] font-medium text-foreground-secondary transition-colors hover:bg-hover hover:text-foreground"
                    >
                      <LogOut
                        className="h-4 w-4 shrink-0 text-foreground-tertiary"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <span>Sign Out</span>
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {/* Body Flex Shell */}
      <div className="flex min-h-[calc(100vh-56px)] w-full">
        {/* Desktop sticky collapsible accordion sidebar (>= 1280px) */}
        <aside
          className={cn(
            "sticky top-14 hidden h-[calc(100vh-56px)] shrink-0 flex-col border-r border-border-subtle bg-surface-1 transition-[width] xl:flex",
            collapsed ? "w-[68px]" : "w-[252px]"
          )}
        >
          <SidebarNavContent
            portal={portal}
            navGroups={navGroups}
            pathname={pathname}
            collapsed={collapsed}
            openGroups={openGroups}
            onToggleGroup={handleToggleGroup}
            onExpandAndOpenGroup={handleExpandAndOpenGroup}
            onLogout={onLogout}
            promoCard={promoCard}
            showCollapseFooter
            onToggleCollapse={handleToggleCollapse}
          />
        </aside>

        {/* Tablet / Mobile slide-over drawer (< 1280px) */}
        {drawerOpen ? (
          <div
            className="fixed inset-0 z-(--z-drawer) flex bg-scrim xl:hidden"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setDrawerOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Navigation menu"
              className="relative flex h-full w-full max-w-[290px] flex-col border-r border-border-default bg-surface-1 shadow-modal"
            >
              <div className="flex h-14 shrink-0 items-center justify-between border-b border-border-subtle px-4">
                <Link
                  href={homeHref}
                  onClick={() => setDrawerOpen(false)}
                  className="inline-flex items-center gap-2.5 rounded-full"
                >
                  <BrandEmblem size={32} />
                  <span className="text-[14px] font-semibold tracking-tight text-foreground">
                    {portal === "admin" ? "Vantora Ops" : "Vantora"}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close navigation menu"
                  className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-foreground-secondary transition-colors hover:bg-hover hover:text-foreground"
                >
                  <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
              <div className="min-h-0 flex-1">
                <SidebarNavContent
                  portal={portal}
                  navGroups={navGroups}
                  pathname={pathname}
                  collapsed={false}
                  openGroups={openGroups}
                  onToggleGroup={handleToggleGroup}
                  onNavigate={() => setDrawerOpen(false)}
                  onLogout={onLogout}
                  promoCard={promoCard}
                />
              </div>
            </div>
          </div>
        ) : null}

        {/* Main workspace */}
        <div className="flex min-w-0 flex-1 flex-col bg-canvas">
          {banner ? <div className="shrink-0">{banner}</div> : null}

          <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 md:px-6 lg:px-8">
            {children}
            {footer ? <div className="mt-8">{footer}</div> : null}
          </main>
        </div>
      </div>
    </div>
  );
}
