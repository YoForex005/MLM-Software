import Link from "next/link";
import { cn } from "@/lib/cn";

export type SurfaceCardPadding = "none" | "sm" | "md" | "lg";

export interface SurfaceCardProps {
  children: React.ReactNode;
  className?: string;
  padding?: SurfaceCardPadding;
  id?: string;
}

const CARD_PADDING_CLASS: Record<SurfaceCardPadding, string> = {
  none: "",
  sm: "p-4",
  md: "p-5",
  lg: "p-6",
};

export function SurfaceCard({
  children,
  className,
  padding = "md",
  id,
}: SurfaceCardProps) {
  return (
    <section
      id={id}
      className={cn(
        "shadow-card rounded-2xl border border-border-default bg-surface-1",
        CARD_PADDING_CLASS[padding],
        className
      )}
    >
      {children}
    </section>
  );
}

export interface SurfaceCardHeaderProps {
  icon?: React.ReactNode;
  title: string;
  badge?: React.ReactNode;
  subtitle?: string;
  right?: React.ReactNode;
  className?: string;
}

export function SurfaceCardHeader({
  icon,
  title,
  badge,
  subtitle,
  right,
  className,
}: SurfaceCardHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-start justify-between gap-3 sm:items-center",
        className
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        {icon ? (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface-2 text-brand">
            {icon}
          </div>
        ) : null}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-semibold leading-snug tracking-[-0.015em] text-foreground">
              {title}
            </h2>
            {badge ? <span className="inline-flex shrink-0">{badge}</span> : null}
          </div>
          {subtitle ? (
            <p className="mt-0.5 text-[12.5px] leading-snug text-foreground-tertiary">
              {subtitle}
            </p>
          ) : null}
        </div>
      </div>
      {right ? (
        <div className="flex flex-wrap items-center gap-2">{right}</div>
      ) : null}
    </div>
  );
}

export interface InnerPanelProps {
  children: React.ReactNode;
  className?: string;
  dashed?: boolean;
}

export function InnerPanel({
  children,
  className,
  dashed = false,
}: InnerPanelProps) {
  return (
    <div
      className={cn(
        "rounded-xl border",
        dashed
          ? "border-dashed border-border-default bg-surface-1/60"
          : "border-border-subtle bg-surface-2",
        className
      )}
    >
      {children}
    </div>
  );
}

export interface UnderlineTab {
  id: string;
  label: string;
  count?: number;
}

export interface UnderlineTabsProps {
  tabs: UnderlineTab[];
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
  className?: string;
}

export function UnderlineTabs({
  tabs,
  activeId,
  onChange,
  ariaLabel = "Section tabs",
  className,
}: UnderlineTabsProps) {
  const handleKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    if (tabs.length === 0) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % tabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = tabs.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    if (!nextTab) return;
    onChange(nextTab.id);
    const buttons =
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
        '[role="tab"]'
      );
    buttons?.[nextIndex]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "flex items-center gap-5 overflow-x-auto overflow-y-hidden border-b border-border-subtle",
        className
      )}
    >
      {tabs.map((tab, index) => {
        const active = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={cn(
              "relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-t-sm py-2.5 text-[13px] leading-none transition-colors",
              active
                ? "font-semibold text-foreground"
                : "font-medium text-foreground-tertiary hover:text-foreground"
            )}
          >
            <span>{tab.label}</span>
            {typeof tab.count === "number" ? (
              <span
                data-metric
                className={cn(
                  "tabular-nums text-[12px]",
                  active ? "text-foreground-secondary" : "text-foreground-tertiary"
                )}
              >
                ({tab.count})
              </span>
            ) : null}
            {active ? (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-brand-interactive"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export type TickerBadgeTone =
  | "success"
  | "brand"
  | "info"
  | "warning"
  | "danger"
  | "neutral";

export interface TickerTileProps {
  icon: React.ReactNode;
  label: string;
  category: string;
  value: string;
  subtext?: string;
  badge?: string;
  badgeTone?: TickerBadgeTone;
  href?: string;
  className?: string;
}

const TICKER_BADGE_TONE: Record<TickerBadgeTone, string> = {
  success:
    "border-status-success-border bg-status-success-bg text-status-success-text",
  brand: "border-border-accent bg-card-selected text-brand",
  info: "border-status-info-border bg-status-info-bg text-status-info-text",
  warning:
    "border-status-warning-border bg-status-warning-bg text-status-warning-text",
  danger:
    "border-status-danger-border bg-status-danger-bg text-status-danger-text",
  neutral: "border-border-subtle bg-surface-2 text-foreground-secondary",
};

export function TickerTile({
  icon,
  label,
  category,
  value,
  subtext,
  badge,
  badgeTone = "neutral",
  href,
  className,
}: TickerTileProps) {
  const tileClass = cn(
    "shadow-card flex min-w-0 items-center justify-between gap-2.5 rounded-xl border border-border-default bg-surface-1 px-3.5 py-2.5 transition-colors",
    href ? "hover:border-border-accent hover:bg-hover" : "",
    className
  );

  const content = (
    <>
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border border-border-subtle bg-surface-2 text-brand">
          {icon}
        </span>
        <div className="min-w-0">
          <div className="truncate text-[12.5px] font-semibold leading-tight text-foreground">
            {label}
          </div>
          <div className="mt-0.5 truncate text-[10px] font-semibold uppercase leading-tight tracking-[0.05em] text-foreground-tertiary">
            {category}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-0.5 text-right">
        <div className="flex items-center justify-end gap-1.5">
          <span
            data-metric
            className="tabular-nums whitespace-nowrap text-[12.5px] font-semibold leading-tight text-foreground"
          >
            {value}
          </span>
          {badge ? (
            <span
              data-metric
              className={cn(
                "tabular-nums inline-flex items-center whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-none",
                TICKER_BADGE_TONE[badgeTone]
              )}
            >
              {badge}
            </span>
          ) : null}
        </div>
        {subtext ? (
          <span
            data-metric
            className="tabular-nums whitespace-nowrap text-[10.5px] leading-tight text-foreground-tertiary"
          >
            {subtext}
          </span>
        ) : null}
      </div>
    </>
  );

  if (href) {
    if (/^https?:\/\//i.test(href)) {
      return (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={tileClass}
        >
          {content}
        </a>
      );
    }
    return (
      <Link href={href} className={tileClass}>
        {content}
      </Link>
    );
  }

  return <div className={tileClass}>{content}</div>;
}
