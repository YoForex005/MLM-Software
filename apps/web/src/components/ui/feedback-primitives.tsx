import { cn } from "@/lib/cn";

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("skeleton-shimmer rounded-xs", className)}
    />
  );
}

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  borderless?: boolean;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  borderless = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center px-6 py-12 text-center",
        borderless
          ? ""
          : "rounded-2xl border border-border-default bg-surface-1 shadow-card",
        className
      )}
    >
      {icon ? (
        <span
          className="mx-auto mb-3.5 flex h-11 w-11 items-center justify-center rounded-xl border border-border-subtle bg-surface-2 text-foreground-tertiary"
          aria-hidden="true"
        >
          {icon}
        </span>
      ) : null}
      <p className="text-[14px] font-semibold text-foreground">{title}</p>
      {description ? (
        <p className="mx-auto mt-1 max-w-[44ch] text-[12.5px] leading-[1.45] text-foreground-tertiary">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
