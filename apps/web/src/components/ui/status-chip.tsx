import { CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/cn";

export type StatusTone =
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "brand"
  | "neutral";

export interface StatusChipProps {
  status: string;
  label?: string;
  tone?: StatusTone;
  className?: string;
}

const TONE_CLASSES: Record<StatusTone, { chip: string; dot: string }> = {
  success: {
    chip: "border-status-success-border bg-status-success-bg text-status-success-text",
    dot: "bg-status-success-solid",
  },
  warning: {
    chip: "border-status-warning-border bg-status-warning-bg text-status-warning-text",
    dot: "bg-status-warning-solid",
  },
  danger: {
    chip: "border-status-danger-border bg-status-danger-bg text-status-danger-text",
    dot: "bg-status-danger-solid",
  },
  info: {
    chip: "border-status-info-border bg-status-info-bg text-status-info-text",
    dot: "bg-status-info-solid",
  },
  brand: {
    chip: "border-border-accent bg-card-selected text-brand",
    dot: "bg-brand-primary",
  },
  neutral: {
    chip: "border-border-default bg-surface-2 text-foreground-secondary",
    dot: "bg-foreground-tertiary",
  },
};

function inferTone(status: string): StatusTone {
  const key = status.trim().toLowerCase();
  if (
    [
      "credited",
      "completed",
      "approved",
      "active",
      "settled",
      "verified",
      "paid",
      "ok",
      "final_approved",
    ].includes(key)
  ) {
    return "success";
  }
  if (
    [
      "pending",
      "opened",
      "awaiting_payment",
      "tx_submitted",
      "confirming",
      "processing",
      "maker_approved",
      "requested",
      "resubmit_required",
      "manual_reconciliation",
      "frozen_withdrawals",
    ].includes(key)
  ) {
    return "warning";
  }
  if (
    [
      "failed",
      "rejected",
      "expired",
      "suspended",
      "blocked",
      "laps",
      "cancelled",
      "canceled",
      "closed",
      "disabled",
      "revoked",
    ].includes(key)
  ) {
    return "danger";
  }
  if (
    ["created", "confirmed", "dispatching", "pending_setup", "info"].includes(key)
  ) {
    return "info";
  }
  if (["investment", "read_only", "impersonating", "ops", "admin"].includes(key)) {
    return "brand";
  }
  return "neutral";
}

function formatStatusLabel(status: string): string {
  const key = status.trim().toLowerCase();
  if (key === "tx_submitted") return "TX submitted";
  if (key === "laps") return "Lapsed (LAPS)";
  return status
    .trim()
    .replaceAll("_", " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

const LIVE_DOT_STATUSES = new Set([
  "live",
  "online",
  "connected",
  "streaming",
]);

export function StatusChip({ status, label, tone, className }: StatusChipProps) {
  const resolvedTone = tone ?? inferTone(status);
  const styles = TONE_CLASSES[resolvedTone];
  const statusKey = status.trim().toLowerCase();
  const labelKey = label?.trim().toLowerCase();
  const showCheckIcon =
    resolvedTone === "success" &&
    !LIVE_DOT_STATUSES.has(statusKey) &&
    !(labelKey !== undefined && LIVE_DOT_STATUSES.has(labelKey));

  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold tracking-[0.02em] leading-none whitespace-nowrap",
        styles.chip,
        className
      )}
    >
      {showCheckIcon ? (
        <CheckCircle2
          className="h-3 w-3 shrink-0"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      ) : (
        <span
          className={cn("h-1.5 w-1.5 shrink-0 rounded-full", styles.dot)}
          aria-hidden="true"
        />
      )}
      <span>{label ?? formatStatusLabel(status)}</span>
    </span>
  );
}
