import { cn } from "@/lib/cn";

export type DonutTone = "success" | "brand" | "warning" | "danger";

export interface DonutProgressRingProps {
  percent: number;
  tone?: DonutTone;
  size?: number;
  label?: string;
  showPercent?: boolean;
  className?: string;
}

const RING_STROKE: Record<DonutTone, string> = {
  success: "var(--status-success-ring)",
  brand: "var(--ring-brand)",
  warning: "var(--ring-warning)",
  danger: "var(--ring-danger)",
};

export function DonutProgressRing({
  percent,
  tone = "success",
  size = 32,
  label,
  showPercent = true,
  className,
}: DonutProgressRingProps) {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
  const r = 12;
  const circumference = 2 * Math.PI * r;
  const offset = circumference * (1 - clamped / 100);
  const rounded = Math.round(clamped);
  const roundedLabel = `${rounded}%`;
  const normalizedLabel = label?.trim();
  const displayLabel =
    normalizedLabel && !(showPercent && normalizedLabel === roundedLabel)
      ? normalizedLabel
      : null;

  return (
    <div className={cn("inline-flex items-center gap-2.5", className)}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        className="-rotate-90 shrink-0"
        role="img"
        aria-label={displayLabel ? `${displayLabel}: ${roundedLabel}` : roundedLabel}
      >
        <circle
          cx={16}
          cy={16}
          r={r}
          fill="none"
          stroke="var(--ring-track)"
          strokeWidth={3.5}
        />
        <circle
          cx={16}
          cy={16}
          r={r}
          fill="none"
          stroke={RING_STROKE[tone]}
          strokeWidth={3.5}
          strokeLinecap="butt"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      {showPercent || displayLabel ? (
        <div className="flex flex-col leading-tight">
          {showPercent ? (
            <span className="tabular-nums text-[13px] font-semibold text-foreground">
              {roundedLabel}
            </span>
          ) : null}
          {displayLabel ? (
            <span className="text-[11.5px] text-foreground-tertiary">{displayLabel}</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
