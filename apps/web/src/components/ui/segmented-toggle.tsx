"use client";

import { cn } from "@/lib/cn";

export interface SegmentedOption {
  value: string;
  label: string;
}

export interface SegmentedToggleProps {
  options: SegmentedOption[];
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  wrap?: boolean;
  className?: string;
}

export function SegmentedToggle({
  options,
  value,
  onChange,
  ariaLabel,
  wrap = false,
  className,
}: SegmentedToggleProps) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        "rounded-lg border border-border-subtle bg-surface-2 p-0.5",
        wrap
          ? "flex min-h-8 w-full flex-wrap items-center gap-0.5"
          : "inline-flex h-8 items-center gap-0.5",
        className
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              "inline-flex h-[26px] items-center justify-center rounded-md border px-2.5 text-[12.5px] leading-none whitespace-nowrap tabular-nums transition-colors",
              active
                ? "border-border-default bg-surface-1 font-semibold text-foreground shadow-card"
                : "border-transparent bg-transparent font-medium text-foreground-tertiary hover:text-foreground"
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
