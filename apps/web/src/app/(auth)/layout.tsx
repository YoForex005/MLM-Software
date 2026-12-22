import Link from "next/link";
import { BrandLockup, ThemeToggle } from "@/components/ui";
import { BrandEmblem } from "@/components/ui/brand-lockup";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="vantora-auth-backdrop flex min-h-screen flex-col">
      <header className="sticky top-0 z-(--z-sticky) flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface-1 px-4 md:px-6">
        <Link
          href="/"
          className="inline-flex min-w-0 shrink items-center gap-2.5 rounded-lg py-1 pr-2 transition-opacity hover:opacity-90"
        >
          <BrandEmblem size={34} />
          <span className="truncate text-[14px] font-semibold tracking-[-0.015em] text-foreground">
            Vantora Asset Management
          </span>
        </Link>
        <ThemeToggle compact borderless />
      </header>

      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10 md:py-14">
        <div className="mb-7 flex flex-col items-center">
          <BrandLockup variant="auth" showTagline />
        </div>
        <div className="relative w-full max-w-[460px] overflow-hidden rounded-2xl border border-border-default bg-surface-1 p-7 shadow-card md:p-8">
          <span
            aria-hidden="true"
            className="mode-card-sheen pointer-events-none absolute inset-x-0 top-0 h-px"
          />
          {children}
        </div>
        <footer className="mt-6 flex max-w-[460px] flex-col items-center gap-1.5 text-center text-[11.5px] leading-[1.5] text-foreground-tertiary">
          <p className="tabular-nums">
            © 2026 Vantora Asset Management · Secured Portal
          </p>
          <p className="max-w-[420px]">
            Protected by server-authoritative double-entry accounting and
            session isolation. Never share your password, OTP, or transaction
            PIN.
          </p>
        </footer>
      </main>
    </div>
  );
}
