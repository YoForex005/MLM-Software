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
  className,
}: KpiCardProps) {
  return (
    <div
      className={cn(
        "flex flex-col justify-between rounded-md border border-border-default bg-surface-1 p-4",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-foreground-tertiary">
          <span>{label}</span>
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
        {icon ? (
          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-foreground-tertiary">
            {icon}
          </span>
        ) : null}
      </div>
      <div
        data-metric
        className={cn(
          "tabular-nums mt-2 text-[22px] font-semibold leading-[1.2] tracking-[-0.02em]",
          VALUE_TONE_CLASS[tone]
        )}
      >
        {value}
      </div>
      {subtext ? (
        <p className="tabular-nums mt-1 text-[12px] leading-[1.4] text-foreground-tertiary">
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
        "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4",
        className
      )}
    >
      {children}
    </div>
  );
}
