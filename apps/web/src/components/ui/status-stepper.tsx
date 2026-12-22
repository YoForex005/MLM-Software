import { AlertTriangle, Check, Clock, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";

export const DEPOSIT_STEPS = [
  { key: "created", label: "Created" },
  { key: "opened", label: "Awaiting payment" },
  { key: "tx_submitted", label: "TX submitted" },
  { key: "confirmed", label: "Confirmed" },
  { key: "credited", label: "Credited" },
] as const;

export type DepositStepStatus =
  | "created"
  | "opened"
  | "tx_submitted"
  | "confirmed"
  | "credited"
  | "expired"
  | "failed"
  | "rejected";

export interface StatusStepperProps {
  status: string;
  mismatchDetail?: string | null;
  txHash?: string | null;
  timestamp?: string | null;
  className?: string;
}

const EXCEPTION_META: Record<
  "expired" | "failed" | "rejected",
  { label: string; description: string; tone: "warning" | "danger" }
> = {
  expired: {
    label: "Expired",
    description:
      "The 10-minute payment window elapsed before a finalized transfer was detected.",
    tone: "warning",
  },
  failed: {
    label: "Failed",
    description:
      "On-chain verification failed or could not be matched to this deposit intent.",
    tone: "danger",
  },
  rejected: {
    label: "Rejected",
    description:
      "This deposit intent was rejected during review or compliance validation.",
    tone: "danger",
  },
};

export function StatusStepper({
  status,
  mismatchDetail,
  txHash,
  timestamp,
  className,
}: StatusStepperProps) {
  const normalized = status.trim().toLowerCase();
  const happyIndex = DEPOSIT_STEPS.findIndex((step) => step.key === normalized);
  const isException =
    normalized === "expired" ||
    normalized === "failed" ||
    normalized === "rejected";
  const exceptionInfo = isException
    ? EXCEPTION_META[normalized as "expired" | "failed" | "rejected"]
    : null;

  return (
    <div className={cn("flex flex-col gap-3.5", className)}>
      <ol
        aria-label="Deposit status progression"
        className="flex flex-col gap-3 md:flex-row md:items-center md:gap-0"
      >
        {DEPOSIT_STEPS.map((step, idx) => {
          const isCompleted =
            happyIndex >= 0
              ? idx < happyIndex || (normalized === "credited" && idx === happyIndex)
              : false;
          const isActive = happyIndex === idx && normalized !== "credited";
          const isLast = idx === DEPOSIT_STEPS.length - 1;

          return (
            <li
              key={step.key}
              aria-current={isActive ? "step" : undefined}
              className={cn(
                "relative flex items-center gap-2.5 md:flex-1 md:flex-col md:items-start md:gap-1.5",
                isLast ? "md:flex-none" : ""
              )}
            >
              <div className="flex items-center md:w-full">
                <span
                  className={cn(
                    "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px]",
                    isCompleted
                      ? "border-status-success-solid bg-status-success-solid text-status-success-ink"
                      : isActive
                        ? "border-brand-primary bg-card-selected text-brand"
                        : "border-border-default bg-surface-2 text-foreground-tertiary"
                  )}
                >
                  {isCompleted ? (
                    <Check className="h-3 w-3" strokeWidth={2.25} aria-hidden="true" />
                  ) : isActive ? (
                    <span className="h-2 w-2 rounded-full bg-brand-primary" />
                  ) : (
                    <span className="h-1.5 w-1.5 rounded-full bg-border-strong" />
                  )}
                </span>
                {!isLast ? (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "hidden h-px flex-1 md:mx-2 md:block",
                      isCompleted ? "bg-status-success-solid" : "bg-border-default"
                    )}
                  />
                ) : null}
              </div>
              <span
                className={cn(
                  "text-[12px] leading-tight whitespace-nowrap",
                  isActive
                    ? "font-semibold text-foreground"
                    : isCompleted
                      ? "font-medium text-foreground-secondary"
                      : "text-foreground-tertiary"
                )}
              >
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>

      {exceptionInfo ? (
        <div
          role="status"
          className={cn(
            "flex items-start gap-2.5 rounded-xl border px-4 py-3 text-[12.5px] leading-[1.45]",
            exceptionInfo.tone === "warning"
              ? "border-status-warning-border bg-status-warning-bg text-status-warning-text"
              : "border-status-danger-border bg-status-danger-bg text-status-danger-text"
          )}
        >
          <span
            className={cn(
              "mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full",
              exceptionInfo.tone === "warning"
                ? "bg-status-warning-solid text-status-warning-ink"
                : "bg-status-danger-solid text-status-danger-ink"
            )}
            aria-hidden="true"
          >
            {exceptionInfo.tone === "warning" ? (
              <Clock className="h-2.5 w-2.5" strokeWidth={2.25} />
            ) : (
              <X className="h-2.5 w-2.5" strokeWidth={2.25} />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <span className="font-semibold">{exceptionInfo.label}: </span>
            <span>{exceptionInfo.description}</span>
          </div>
        </div>
      ) : null}

      {mismatchDetail ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-xl border border-status-warning-border bg-status-warning-bg px-4 py-3 text-[12px] text-status-warning-text"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle
              className="mt-0.5 h-3.5 w-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Transfer mismatch detected</p>
              <p className="mt-0.5 leading-[1.45]">{mismatchDetail}</p>
            </div>
          </div>
          {txHash || timestamp ? (
            <div className="tabular-nums flex flex-wrap items-center gap-x-4 gap-y-1 pl-5.5 font-mono text-[11.5px]">
              {txHash ? <span className="break-all">TX: {txHash}</span> : null}
              {timestamp ? <span>{formatDateTime(timestamp)}</span> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
