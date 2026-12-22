import type { ButtonHTMLAttributes } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  shape?: "default" | "pill";
  loading?: boolean;
}

const VARIANT_CLASSES: Record<NonNullable<ButtonProps["variant"]>, string> = {
  primary:
    "bg-brand-gradient border border-transparent text-on-brand font-semibold",
  secondary:
    "border border-border-default bg-surface-1 text-foreground font-medium hover:bg-hover hover:border-border-strong",
  ghost:
    "border border-transparent bg-transparent text-foreground-secondary font-medium hover:bg-hover hover:text-foreground",
  danger:
    "border border-status-danger-border bg-status-danger-bg text-status-danger-text font-medium hover:border-status-danger-solid",
};

const SIZE_CLASSES: Record<NonNullable<ButtonProps["size"]>, string> = {
  sm: "h-8 px-3 text-[12.5px] gap-1.5 max-md:min-h-[40px]",
  md: "h-9 px-4 text-[13px] gap-2 max-md:min-h-[44px]",
};

export function Button({
  variant = "secondary",
  size = "md",
  shape = "default",
  loading = false,
  disabled,
  className,
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;
  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex shrink-0 items-center justify-center leading-none whitespace-nowrap transition-colors",
        shape === "pill" ? "rounded-full" : "rounded-lg",
        "disabled:cursor-not-allowed disabled:opacity-48 disabled:pointer-events-none",
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className
      )}
      {...rest}
    >
      {loading ? (
        <Loader2
          className="h-3.5 w-3.5 shrink-0 animate-spin"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      ) : null}
      {children}
    </button>
  );
}
