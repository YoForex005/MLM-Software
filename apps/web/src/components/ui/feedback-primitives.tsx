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
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-md border border-border-default bg-surface-1 px-6 py-10 text-center",
        className
      )}
    >
      {icon ? (
        <span
          className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-md border border-border-subtle bg-surface-2 text-foreground-tertiary"
          aria-hidden="true"
        >
          {icon}
        </span>
      ) : null}
      <p className="text-[13px] font-semibold text-foreground">{title}</p>
      {description ? (
        <p className="mt-1 max-w-[44ch] text-[12px] leading-[1.45] text-foreground-tertiary">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
