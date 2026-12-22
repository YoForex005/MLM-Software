import { cn } from "@/lib/cn";

export interface BrandLockupProps {
  variant?: "sidebar" | "auth" | "compact";
  showTagline?: boolean;
  className?: string;
}

const VARIANT_WIDTH: Record<"sidebar" | "auth" | "compact", number> = {
  compact: 63,
  sidebar: 180,
  auth: 224,
};

export function BrandLockup({
  variant = "sidebar",
  showTagline = true,
  className,
}: BrandLockupProps) {
  const width = VARIANT_WIDTH[variant];
  const height = variant === "compact" ? 28 : Math.round(width / 2.25);
  const imgClass = variant === "compact" ? "h-7 max-h-7 w-auto object-contain" : "h-auto";
  const imgStyle =
    variant === "compact"
      ? { aspectRatio: "2.25 / 1" }
      : { width, aspectRatio: "2.25 / 1" };

  return (
    <div
      className={cn(
        "flex flex-col gap-1",
        variant === "auth" ? "items-center" : "items-start",
        variant === "compact" ? "shrink-0 justify-center gap-0" : "",
        className
      )}
    >
      <img
        src="/brand/vantora-lockup-dark.webp"
        alt="Vantora Asset Management"
        width={width}
        height={height}
        className={cn("brand-lockup-dark select-none", imgClass)}
        style={imgStyle}
      />
      <img
        src="/brand/vantora-lockup-light.webp"
        alt="Vantora Asset Management"
        width={width}
        height={height}
        className={cn("brand-lockup-light select-none", imgClass)}
        style={imgStyle}
      />
      {showTagline ? (
        <span
          className={cn(
            "text-[10px] font-medium uppercase leading-none tracking-[0.22em] text-foreground-tertiary",
            variant === "auth" ? "mt-1.5 text-center" : "mt-0.5"
          )}
        >
          Capital With A Global Perspective
        </span>
      ) : null}
    </div>
  );
}

export interface BrandMarkProps {
  size?: number;
  className?: string;
}

export function BrandMark({ size = 32, className }: BrandMarkProps) {
  const clamped = Math.max(24, size);
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: clamped, height: clamped }}
    >
      <img
        src="/brand/vantora-mark-dark.webp"
        alt="Vantora"
        width={clamped}
        height={clamped}
        className="brand-lockup-dark h-full w-full select-none object-contain"
      />
      <img
        src="/brand/vantora-mark-light.webp"
        alt="Vantora"
        width={clamped}
        height={clamped}
        className="brand-lockup-light h-full w-full select-none object-contain"
      />
    </span>
  );
}

export interface BrandEmblemProps {
  size?: number;
  className?: string;
}

export function BrandEmblem({ size = 36, className }: BrandEmblemProps) {
  const clamped = Math.max(24, size);
  const innerSize = Math.round(clamped * 0.72);
  return (
    <span
      className={cn(
        "bg-emblem border-border-emblem inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border",
        className
      )}
      style={{ width: clamped, height: clamped }}
    >
      <img
        src="/brand/vantora-mark-dark.webp"
        alt="Vantora"
        width={innerSize}
        height={innerSize}
        className="h-[72%] w-[72%] select-none object-contain"
      />
    </span>
  );
}
