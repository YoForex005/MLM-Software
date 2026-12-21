"use client";

import { cn } from "@/lib/cn";

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}

export function ToggleSwitch({
  checked,
  onChange,
  label,
  disabled = false,
  className,
}: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-1 transition-colors",
        "disabled:cursor-not-allowed disabled:opacity-48",
        className
      )}
      style={{
        backgroundColor: checked
          ? "var(--toggle-track-on)"
          : "var(--toggle-track-off)",
      }}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none block h-4 w-4 rounded-full transition-transform ease-standard",
          checked ? "translate-x-5" : "translate-x-0"
        )}
        style={{
          backgroundColor: checked
            ? "var(--toggle-thumb-on)"
            : "var(--toggle-thumb)",
        }}
      />
    </button>
  );
}
