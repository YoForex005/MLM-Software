"use client";

import { Search } from "lucide-react";
import { cn } from "@/lib/cn";

export interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  shortcut?: string;
  ariaLabel?: string;
  className?: string;
}

export function SearchBar({
  value,
  onChange,
  placeholder = "Search...",
  shortcut,
  ariaLabel = "Search",
  className,
}: SearchBarProps) {
  return (
    <div
      className={cn(
        "relative flex h-8 w-full items-center rounded-md border border-border-default bg-input transition-colors focus-within:border-border-accent-strong max-md:h-10",
        className
      )}
    >
      <Search
        className="pointer-events-none ml-2.5 h-3.5 w-3.5 shrink-0 text-foreground-tertiary"
        strokeWidth={1.5}
        aria-hidden="true"
      />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="h-full min-w-0 flex-1 bg-transparent px-2 text-[12.5px] text-foreground placeholder:text-foreground-tertiary focus:outline-none focus-visible:shadow-none"
      />
      {shortcut ? (
        <kbd className="mr-2 hidden h-[18px] shrink-0 items-center rounded-xs border border-border-subtle bg-surface-1 px-1.5 font-mono text-[10.5px] text-foreground-tertiary sm:inline-flex">
          {shortcut}
        </kbd>
      ) : null}
    </div>
  );
}
