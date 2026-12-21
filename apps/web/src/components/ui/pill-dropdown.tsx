"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";

export interface PillDropdownOption {
  value: string;
  label: string;
  suffix?: string;
}

export interface PillDropdownProps {
  value: string;
  options: PillDropdownOption[];
  onChange: (value: string) => void;
  icon?: React.ReactNode;
  ariaLabel: string;
  className?: string;
}

export function PillDropdown({
  value,
  options,
  onChange,
  icon,
  ariaLabel,
  className,
}: PillDropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = options.find((opt) => opt.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;

    function handleOutside(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn("relative inline-block", className)}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex h-[30px] items-center gap-1.5 rounded-md border border-border-default bg-surface-2 px-2.5 text-[12.5px] font-medium text-foreground transition-colors hover:border-border-strong hover:bg-hover max-md:min-h-[44px]"
      >
        {icon ? (
          <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center text-brand-interactive">
            {icon}
          </span>
        ) : null}
        <span className="whitespace-nowrap">{selected?.label ?? value}</span>
        {selected?.suffix ? (
          <span className="whitespace-nowrap font-normal text-foreground-tertiary">
            {selected.suffix}
          </span>
        ) : null}
        <ChevronDown
          className="ml-0.5 h-3 w-3 shrink-0 text-foreground-tertiary"
          strokeWidth={1.5}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <ul
          role="listbox"
          aria-label={ariaLabel}
          className="absolute right-0 z-(--z-popover) mt-1 min-w-[168px] overflow-hidden rounded-md border border-border-default bg-surface-elevated p-1 shadow-popover"
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <li key={opt.value} role="option" aria-selected={isSelected}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-sm px-2.5 py-1.5 text-left text-[12.5px] transition-colors",
                    isSelected
                      ? "bg-active font-medium text-foreground"
                      : "text-foreground-secondary hover:bg-hover hover:text-foreground"
                  )}
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <span>{opt.label}</span>
                    {opt.suffix ? (
                      <span className="text-foreground-tertiary">{opt.suffix}</span>
                    ) : null}
                  </span>
                  {isSelected ? (
                    <Check
                      className="h-3.5 w-3.5 shrink-0 text-brand-interactive"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
