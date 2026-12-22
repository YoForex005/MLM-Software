import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { InfoTooltip } from "./info-tooltip";

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  subtitle,
  icon,
  onRefresh,
  refreshing = false,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between",
        className
      )}
    >
      <div
        className={cn(
          "flex min-w-0 gap-3.5",
          subtitle ? "items-start" : "items-center"
        )}
      >
        {icon ? (
          <span
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface-2 text-brand"
          >
            {icon}
          </span>
        ) : null}
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="truncate text-[22px] font-bold leading-[1.25] tracking-[-0.025em] text-foreground md:text-[24px]">
              {title}
            </h1>
            {onRefresh ? (
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                aria-label={`Refresh ${title}`}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border-default bg-surface-1 text-foreground-tertiary transition-colors hover:border-border-strong hover:bg-hover hover:text-foreground disabled:cursor-not-allowed disabled:opacity-48 max-md:h-11 max-md:w-11"
              >
                <RefreshCw
                  className={cn("h-4 w-4", refreshing ? "animate-spin" : "")}
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              </button>
            ) : null}
          </div>
          {subtitle ? (
            <p className="mt-1 text-[13px] leading-[1.45] text-foreground-tertiary">
              {subtitle}
            </p>
          ) : null}
        </div>
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}

export interface SectionHeaderProps {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  tooltip?: string;
  action?: React.ReactNode;
  className?: string;
}

export function SectionHeader({
  title,
  description,
  icon,
  tooltip,
  action,
  className,
}: SectionHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between",
        className
      )}
    >
      <div
        className={cn(
          "flex min-w-0 gap-3",
          description ? "items-start" : "items-center"
        )}
      >
        {icon ? (
          <span
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-surface-2 text-brand"
          >
            {icon}
          </span>
        ) : null}
        <div className="min-w-0">
          <h2 className="inline-flex items-center gap-1.5 text-[15px] font-semibold leading-[1.35] tracking-[-0.015em] text-foreground">
            <span>{title}</span>
            {tooltip ? <InfoTooltip content={tooltip} label={`${title} info`} /> : null}
          </h2>
          {description ? (
            <p className="mt-0.5 text-[12.5px] leading-[1.45] text-foreground-tertiary">
              {description}
            </p>
          ) : null}
        </div>
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}

export interface SettingsGroupProps {
  children: React.ReactNode;
  className?: string;
}

export function SettingsGroup({ children, className }: SettingsGroupProps) {
  return (
    <div
      className={cn(
        "divide-y divide-border-subtle overflow-hidden rounded-2xl border border-border-default bg-surface-1 shadow-card",
        className
      )}
    >
      {children}
    </div>
  );
}

export interface SettingsRowProps {
  label: string;
  description?: string;
  tooltip?: string;
  right?: React.ReactNode;
  stackOnMobile?: boolean;
  className?: string;
}

export function SettingsRow({
  label,
  description,
  tooltip,
  right,
  stackOnMobile = true,
  className,
}: SettingsRowProps) {
  return (
    <div
      className={cn(
        "flex min-h-[60px] justify-between gap-5 px-5 py-4",
        stackOnMobile
          ? "flex-col items-start md:flex-row md:items-center"
          : "flex-row items-center",
        className
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="inline-flex items-center gap-1.5 text-[13.5px] font-medium leading-[1.35] tracking-[-0.005em] text-foreground">
          <span>{label}</span>
          {tooltip ? <InfoTooltip content={tooltip} label={`${label} info`} /> : null}
        </div>
        {description ? (
          <p className="mt-0.5 max-w-[48ch] text-[12.5px] leading-[1.45] text-foreground-tertiary">
            {description}
          </p>
        ) : null}
      </div>
      {right ? (
        <div
          className={cn(
            "shrink-0",
            stackOnMobile ? "w-full md:w-auto" : ""
          )}
        >
          {right}
        </div>
      ) : null}
    </div>
  );
}

export function TopChromeBar({
  left,
  right,
  className,
}: {
  left?: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-sidebar px-4 md:px-6",
        className
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">{left}</div>
      <div className="flex shrink-0 items-center gap-2">{right}</div>
    </div>
  );
}

export function SubPaneBar({
  left,
  right,
  className,
}: {
  left?: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-canvas px-4 md:px-6",
        className
      )}
    >
      <div className="tabular-nums min-w-0 truncate text-[12.5px] text-foreground-secondary">
        {left}
      </div>
      <div className="flex shrink-0 items-center gap-2">{right}</div>
    </div>
  );
}

export function SettingsLayout({
  nav,
  children,
  className,
}: {
  nav: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-6 lg:flex-row lg:gap-8", className)}>
      <aside className="w-full shrink-0 lg:w-[224px]">{nav}</aside>
      <div className="mx-auto w-full max-w-[624px] flex-1">{children}</div>
    </div>
  );
}
