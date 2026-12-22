import { cn } from "@/lib/cn";
import { InfoTooltip } from "./info-tooltip";

export type KpiTone = "default" | "brand" | "success" | "warning" | "danger";

export interface KpiCardProps {
  label: string;
  value: string;
  exactTooltip?: string;
  subtext?: string;
  tone?: KpiTone;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  className?: string;
}

const VALUE_TONE_CLASS: Record<KpiTone, string> = {
  default: "text-foreground",
  brand: "text-brand",
  success: "text-status-success-text",
  warning: "text-status-warning-text",
  danger: "text-status-danger-text",
};

export function KpiCard({
  label,
  value,
  exactTooltip,
  subtext,
  tone = "default",
  icon,
  badge,
  className,
}: KpiCardProps) {
  return (
    <div
      className={cn(
        "flex flex-col justify-between rounded-2xl border border-border-default bg-surface-1 p-5 shadow-card transition-colors hover:border-border-strong",
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-semibold uppercase leading-[1.35] tracking-[0.05em] text-foreground-tertiary">
          <span className="truncate">{label}</span>
          {exactTooltip ? (
            <InfoTooltip
              content={
                <span className="tabular-nums font-mono text-[12px] text-foreground">
                  {exactTooltip}
                </span>
              }
              label={`Exact precision for ${label}`}
            />
          ) : null}
        </span>
        {badge || icon ? (
          <div className="flex shrink-0 items-center gap-2">
            {badge}
            {icon ? (
              <span
                aria-hidden="true"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface-2 text-brand"
              >
                {icon}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
      <div
        data-metric
        className={cn(
          "tabular-nums mt-2.5 text-[22px] font-bold leading-[1.2] tracking-[-0.02em] md:text-[24px]",
          VALUE_TONE_CLASS[tone]
        )}
      >
        {value}
      </div>
      {subtext ? (
        <p className="tabular-nums mt-1.5 text-[12px] leading-[1.4] text-foreground-tertiary">
          {subtext}
        </p>
      ) : null}
    </div>
  );
}

export function KpiStrip({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4",
        className
      )}
    >
      {children}
    </div>
  );
}
