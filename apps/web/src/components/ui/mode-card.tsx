"use client";

import { cn } from "@/lib/cn";

export interface ModeCardProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  selected: boolean;
  onSelect: () => void;
  disabled?: boolean;
  className?: string;
}

export function ModeCard({
  icon,
  title,
  description,
  selected,
  onSelect,
  disabled = false,
  className,
}: ModeCardProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onSelect();
      }}
      className={cn(
        "relative flex min-h-[112px] w-full flex-col items-start overflow-hidden rounded-xl border p-4 text-left transition-colors",
        "disabled:cursor-not-allowed disabled:opacity-48 disabled:pointer-events-none",
        selected
          ? "border-border-accent-strong bg-card-selected shadow-card-active"
          : "border-border-default bg-surface-1 shadow-card hover:border-border-strong hover:bg-hover",
        className
      )}
    >
      {selected ? (
        <span
          aria-hidden="true"
          className="mode-card-sheen pointer-events-none absolute inset-x-0 top-0 h-px"
        />
      ) : null}
      <span
        className={cn(
          "inline-flex h-5 w-5 items-center justify-center",
          selected ? "text-brand-interactive" : "text-foreground-secondary"
        )}
        aria-hidden="true"
      >
        {icon}
      </span>
      <span className="mt-3 text-[13px] font-semibold leading-[1.35] text-foreground">
        {title}
      </span>
      <span className="mt-1 line-clamp-2 text-[12px] leading-[1.45] text-foreground-tertiary">
        {description}
      </span>
    </button>
  );
}
