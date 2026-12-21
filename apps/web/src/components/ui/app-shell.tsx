"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, Menu, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { BrandLockup } from "./brand-lockup";
import { StatusChip } from "./status-chip";
import { ThemeToggle } from "./theme-toggle";

export interface AppShellBreadcrumb {
  label: string;
  href?: string;
}

export interface AppShellNavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
  badge?: string | number;
}

export interface AppShellNavGroup {
  label: string;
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
  children: React.ReactNode;
}

function isNavItemActive(pathname: string, href: string): boolean {
  if (pathname === href) return true;
  if (href === "/" || href === "/console" || href === "/dashboard") {
    return false;
  }
  return pathname.startsWith(`${href}/`);
}

function SidebarContent({
  portal,
  navGroups,
  user,
  pathname,
  onNavigate,
}: {
  portal: "member" | "admin";
  navGroups: AppShellNavGroup[];
  user: AppShellUser;
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="flex flex-col gap-2 border-b border-border-subtle px-4 py-3.5">
        <Link
          href={portal === "admin" ? "/console" : "/dashboard"}
          onClick={onNavigate}
          className="inline-flex rounded-sm"
        >
          <BrandLockup variant="sidebar" showTagline={false} />
        </Link>
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-foreground-tertiary">
            {portal === "admin" ? "Operations Console" : "Member Portal"}
          </span>
          {portal === "admin" ? (
            <StatusChip status="ops" label="Ops" tone="brand" />
          ) : null}
        </div>
      </div>

      <nav
        aria-label={portal === "admin" ? "Admin navigation" : "Member navigation"}
        className="flex-1 overflow-y-auto px-2 py-2"
      >
        {navGroups.map((group, groupIdx) => (
          <div key={group.label} className={groupIdx > 0 ? "mt-2" : ""}>
            <p className="px-2.5 pt-3 pb-1.5 text-[10px] font-semibold uppercase leading-[1.3] tracking-[0.06em] text-foreground-tertiary">
              {group.label}
            </p>
            <ul className="flex flex-col gap-0.5">
              {group.items.map((item) => {
                const active = isNavItemActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "relative flex h-[30px] items-center gap-2 rounded-sm px-2.5 text-[13px] leading-[1.35] transition-colors max-xl:min-h-[40px]",
                        active
                          ? "bg-active font-medium text-foreground"
                          : "font-normal text-foreground-secondary hover:bg-hover hover:text-foreground"
                      )}
                    >
                      {active ? (
                        <span
                          aria-hidden="true"
                          className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-brand-primary"
                        />
                      ) : null}
                      <span
                        className={cn(
                          "inline-flex h-4 w-4 shrink-0 items-center justify-center",
                          active
                            ? "text-brand-interactive"
                            : "text-foreground-tertiary"
                        )}
                        aria-hidden="true"
                      >
                        {item.icon}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.badge !== undefined && item.badge !== "" ? (
                        <span className="tabular-nums inline-flex h-[18px] shrink-0 items-center rounded-xs border border-border-default bg-surface-2 px-1.5 font-mono text-[10.5px] font-medium text-foreground-secondary">
                          {item.badge}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="flex flex-col gap-2.5 border-t border-border-subtle p-3">
        <ThemeToggle />
        <div className="flex items-center gap-2.5 px-1">
          <span
            aria-hidden="true"
            className="inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border border-border-accent bg-card-selected text-[11px] font-semibold uppercase text-brand"
          >
            {user.initials.slice(0, 2)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium leading-[1.3] text-foreground">
              {user.name}
            </p>
            <p className="tabular-nums truncate font-mono text-[11.5px] leading-[1.3] text-foreground-tertiary">
              {user.subtitle}
            </p>
          </div>
        </div>
      </div>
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
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);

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

  return (
    <div className="flex min-h-screen w-full bg-canvas text-foreground">
      {/* Desktop persistent sidebar (>= 1280px) */}
      <aside className="hidden xl:sticky xl:top-0 xl:block xl:h-screen xl:w-[248px] xl:shrink-0 xl:border-r xl:border-border-subtle">
        <SidebarContent portal={portal} navGroups={navGroups} user={user} pathname={pathname} />
      </aside>

      {/* Tablet / Mobile slide-over drawer (< 1280px) */}
      {drawerOpen ? (
        <div
          className="fixed inset-0 z-(--z-drawer) flex xl:hidden"
          style={{ backgroundColor: "var(--bg-scrim)" }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDrawerOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="relative flex h-full w-full max-w-[280px] flex-col border-r border-border-default bg-sidebar shadow-modal"
          >
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close navigation menu"
              className="absolute top-3 right-3 z-10 inline-flex h-8 w-8 items-center justify-center rounded-sm text-foreground-secondary transition-colors hover:bg-hover hover:text-foreground max-md:h-11 max-md:w-11"
            >
              <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </button>
            <SidebarContent
              portal={portal}
              navGroups={navGroups}
              user={user}
              pathname={pathname}
              onNavigate={() => setDrawerOpen(false)}
            />
          </div>
        </div>
      ) : null}

      {/* Main workspace column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-(--z-chrome) flex h-10 max-md:h-12 shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-sidebar px-3 md:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-foreground-secondary transition-colors hover:bg-hover hover:text-foreground xl:hidden max-md:h-11 max-md:w-11"
            >
              <Menu className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </button>

            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                const isParent = idx === breadcrumbs.length - 2;
                const hideOnMobile = breadcrumbs.length > 2 && idx < breadcrumbs.length - 2;
                const hideLeadingChevronOnMobile = breadcrumbs.length > 2 && isParent;
                return (
                  <span
                    key={`${crumb.label}-${idx}`}
                    className={cn(
                      "min-w-0 items-center gap-1.5",
                      hideOnMobile ? "hidden md:inline-flex" : "inline-flex",
                      isLast ? "max-md:shrink-0 max-md:max-w-[62%]" : "max-md:shrink max-md:max-w-[38%]"
                    )}
                  >
                    {idx > 0 ? (
                      <ChevronRight
                        className={cn(
                          "h-3.5 w-3.5 shrink-0 text-foreground-tertiary",
                          hideLeadingChevronOnMobile ? "hidden md:block" : ""
                        )}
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

          <div className="flex shrink-0 items-center gap-2">
            {headerRight}
            <div className="hidden sm:block">
              <ThemeToggle compact />
            </div>
          </div>
        </header>

        {banner ? <div className="shrink-0">{banner}</div> : null}

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 md:px-6 lg:px-8 lg:py-6">
          {children}
        </main>
      </div>
    </div>
  );
}
