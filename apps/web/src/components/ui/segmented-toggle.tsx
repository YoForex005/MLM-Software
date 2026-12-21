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
        "rounded-md border border-border-default bg-input p-[2px]",
        wrap
          ? "flex min-h-[30px] w-full flex-wrap items-center gap-1"
          : "inline-flex h-[30px] items-center gap-0.5",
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
              "inline-flex h-6 items-center justify-center rounded-sm border px-2.5 text-[12.5px] font-medium leading-none whitespace-nowrap transition-colors",
              active
                ? "border-border-strong bg-surface-elevated text-foreground"
                : "border-transparent bg-transparent text-foreground-tertiary hover:text-foreground"
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
