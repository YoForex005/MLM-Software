"use client";

import { ShieldAlert, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "./button";
import { StatusChip } from "./status-chip";

export interface MakerCheckerBarProps {
  status: string;
  makerName?: string | null;
  checkerName?: string | null;
  canMakerApprove?: boolean;
  canCheckerApprove?: boolean;
  onMakerApprove?: () => void;
  onCheckerApprove?: () => void;
  onReject?: () => void;
  loading?: boolean;
  className?: string;
}

export function MakerCheckerBar({
  status,
  makerName,
  checkerName,
  canMakerApprove = false,
  canCheckerApprove = false,
  onMakerApprove,
  onCheckerApprove,
  onReject,
  loading = false,
  className,
}: MakerCheckerBarProps) {
  const normalized = status.trim().toLowerCase();
  const isMakerApproved = normalized === "maker_approved";
  const showDualControlNotice =
    isMakerApproved && Boolean(makerName) && !canCheckerApprove;

  return (
    <div
      className={cn(
        "flex flex-col gap-3 border-t border-border-accent bg-surface-2 px-5 py-3.5",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px] leading-[1.4]">
          <StatusChip status={status} />
          <span className="inline-flex items-center gap-1.5 text-foreground-secondary">
            <ShieldCheck
              className="h-3.5 w-3.5 text-foreground-tertiary"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>
              Maker:{" "}
              <strong className="font-semibold text-foreground">
                {makerName ?? "Pending"}
              </strong>
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-foreground-secondary">
            <ShieldCheck
              className="h-3.5 w-3.5 text-foreground-tertiary"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>
              Checker:{" "}
              <strong className="font-semibold text-foreground">
                {checkerName ?? "Pending"}
              </strong>
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onReject &&
          !["settled", "completed", "rejected", "cancelled"].includes(normalized) ? (
            <Button
              variant="danger"
              size="sm"
              loading={loading}
              onClick={onReject}
            >
              Reject &amp; release
            </Button>
          ) : null}

          {onMakerApprove && canMakerApprove ? (
            <Button
              variant="primary"
              size="sm"
              loading={loading}
              onClick={onMakerApprove}
            >
              Maker approve
            </Button>
          ) : null}

          {onCheckerApprove && isMakerApproved ? (
            <Button
              variant="primary"
              size="sm"
              loading={loading}
              disabled={!canCheckerApprove}
              aria-disabled={!canCheckerApprove || undefined}
              onClick={canCheckerApprove ? onCheckerApprove : undefined}
            >
              Approve &amp; queue payout
            </Button>
          ) : null}
        </div>
      </div>

      {showDualControlNotice ? (
        <p className="flex items-center gap-1.5 text-[12px] leading-[1.4] text-status-warning-text">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          <span>Dual control requires a different approving officer.</span>
        </p>
      ) : null}
    </div>
  );
}
