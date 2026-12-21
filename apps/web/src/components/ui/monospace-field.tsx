"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/cn";
import { truncateHash } from "@/lib/format";

export interface MonospaceFieldProps {
  value: string;
  copyable?: boolean;
  label?: string;
  truncate?: boolean;
  className?: string;
}

export function MonospaceField({
  value,
  copyable = true,
  label,
  truncate = false,
  className,
}: MonospaceFieldProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    if (!copyable || !value || typeof navigator === "undefined") return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API unavailable; silently ignore.
    }
  }

  const display = truncate ? truncateHash(value) : value;

  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      {label ? (
        <span className="text-[11.5px] font-medium text-foreground-tertiary">
          {label}
        </span>
      ) : null}
      <div className="inline-flex min-w-0 items-center gap-2 rounded-sm border border-border-default bg-input px-2.5 py-1.5">
        <span
          title={truncate ? value : undefined}
          className="tabular-nums min-w-0 flex-1 truncate font-mono text-[12.5px] leading-[1.4] text-foreground"
        >
          {display || "\u2014"}
        </span>
        {copyable && value ? (
          <button
            type="button"
            onClick={handleCopy}
            aria-label={copied ? "Copied" : label ? `Copy ${label}` : "Copy value"}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-xs text-foreground-tertiary transition-colors hover:bg-hover hover:text-foreground"
          >
            {copied ? (
              <Check
                className="h-3.5 w-3.5 text-status-success-text"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            ) : (
              <Copy className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            )}
          </button>
        ) : null}
      </div>
    </div>
  );
}
