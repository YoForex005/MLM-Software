import Link from "next/link";
import { BrandMark } from "@/components/ui";

export default function NotFoundPage() {
  return (
    <div className="vantora-auth-backdrop flex min-h-screen flex-col items-center justify-center px-4 py-12 text-center">
      <BrandMark size={40} />
      <p className="tabular-nums mt-6 font-mono text-[12px] font-medium uppercase tracking-[0.16em] text-brand">
        404 · Not found
      </p>
      <h1 className="mt-2 text-[22px] font-semibold tracking-[-0.02em] text-foreground">
        Page unavailable
      </h1>
      <p className="mt-2 max-w-[40ch] text-[13px] leading-[1.5] text-foreground-tertiary">
        The requested resource does not exist or is not accessible from this
        host.
      </p>
      <Link
        href="/signin"
        className="mt-6 inline-flex h-8 items-center rounded-sm border border-border-default bg-surface-1 px-4 text-[13px] font-medium text-foreground transition-colors hover:border-border-strong hover:bg-hover max-md:min-h-[44px]"
      >
        Return to portal
      </Link>
    </div>
  );
}
