import Link from "next/link";
import { ArrowRight, KeyRound, ShieldCheck, Wallet } from "lucide-react";
import { BrandLockup, ThemeToggle } from "@/components/ui";
import { BrandEmblem } from "@/components/ui/brand-lockup";

export default function HomePage() {
  return (
    <div className="vantora-auth-backdrop flex min-h-screen flex-col">
      <header className="sticky top-0 z-(--z-sticky) flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface-1 px-4 md:px-8">
        <Link
          href="/"
          className="inline-flex min-w-0 shrink items-center gap-2.5 rounded-lg py-1 pr-2 transition-opacity hover:opacity-90"
        >
          <BrandEmblem size={34} />
          <span className="truncate text-[14px] font-semibold tracking-[-0.015em] text-foreground">
            Vantora<span className="hidden sm:inline"> Asset Management</span>
          </span>
        </Link>
        <div className="flex shrink-0 items-center gap-2">
          <ThemeToggle compact borderless />
          <Link
            href="/signin"
            className="inline-flex h-8 items-center rounded-lg border border-border-default bg-surface-1 px-3.5 text-[12.5px] font-medium whitespace-nowrap text-foreground transition-colors hover:border-border-strong hover:bg-hover max-md:min-h-[36px]"
          >
            Sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1040px] flex-1 flex-col justify-center px-4 py-10 md:px-8 md:py-16">
        <section className="relative overflow-hidden rounded-2xl border border-border-default bg-surface-1 px-6 py-10 shadow-card sm:px-10 md:px-12 md:py-14">
          <span
            aria-hidden="true"
            className="mode-card-sheen pointer-events-none absolute inset-x-0 top-0 h-px"
          />
          <div className="mx-auto flex w-full max-w-[660px] flex-col items-center text-center">
            <BrandLockup variant="auth" showTagline />
            <h1 className="mt-8 text-[26px] font-bold leading-[1.2] tracking-[-0.025em] text-foreground md:text-[36px]">
              Institutional portfolio &amp; network management
            </h1>
            <p className="mt-3.5 max-w-[54ch] text-[14px] leading-[1.6] text-foreground-secondary">
              Double-entry USD accounting, BSC BEP20 settlement verification,
              and real-time binary genealogy — engineered with quiet obsidian
              restraint.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/signin"
                className="bg-brand-gradient inline-flex h-10 items-center gap-2 rounded-lg px-5 text-[13px] font-semibold text-on-brand transition-opacity hover:opacity-95 max-md:min-h-[44px]"
              >
                Sign In to Portal
                <ArrowRight
                  className="h-4 w-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </Link>
              <Link
                href="/signup"
                className="inline-flex h-10 items-center rounded-lg border border-border-default bg-surface-2 px-5 text-[13px] font-semibold text-foreground transition-colors hover:border-border-strong hover:bg-hover max-md:min-h-[44px]"
              >
                Create Account
              </Link>
            </div>
            <Link
              href="/legacy-setup"
              className="mt-5 text-[12.5px] font-medium text-brand underline-offset-2 transition-colors hover:underline"
            >
              Migrated MFX account? Complete one-time legacy setup
            </Link>
          </div>
        </section>

        <section
          aria-label="Platform architecture highlights"
          className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3"
        >
          <div className="rounded-xl border border-border-default bg-surface-1 p-5 shadow-card">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-surface-2 text-brand-interactive"
            >
              <Wallet className="h-4 w-4" strokeWidth={1.5} />
            </span>
            <h2 className="mt-4 text-[14px] font-semibold tracking-[-0.015em] text-foreground">
              Double-entry ledger
            </h2>
            <p className="tabular-nums mt-1.5 text-[12.5px] leading-[1.55] text-foreground-tertiary">
              Fixed-point 6-decimal accounting separating Fund, Working, and
              locked withdrawal escrow wallets.
            </p>
          </div>
          <div className="rounded-xl border border-border-default bg-surface-1 p-5 shadow-card">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-surface-2 text-brand-interactive"
            >
              <ShieldCheck className="h-4 w-4" strokeWidth={1.5} />
            </span>
            <h2 className="mt-4 text-[14px] font-semibold tracking-[-0.015em] text-foreground">
              Zero-key BEP20 custody
            </h2>
            <p className="tabular-nums mt-1.5 text-[12.5px] leading-[1.55] text-foreground-tertiary">
              Unique per-member static BSC addresses derived from xpub with
              finalized block quorum verification.
            </p>
          </div>
          <div className="rounded-xl border border-border-default bg-surface-1 p-5 shadow-card">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-surface-2 text-brand-interactive"
            >
              <KeyRound className="h-4 w-4" strokeWidth={1.5} />
            </span>
            <h2 className="mt-4 text-[14px] font-semibold tracking-[-0.015em] text-foreground">
              Dual-control security
            </h2>
            <p className="mt-1.5 text-[12.5px] leading-[1.55] text-foreground-tertiary">
              Maker-Checker governance, transaction password protection, and
              isolated operational controls.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-border-subtle bg-surface-1 px-4 py-4 text-center text-[11.5px] text-foreground-tertiary md:px-8">
        <span className="tabular-nums">
          © 2026 Vantora Asset Management · Capital With A Global Perspective
        </span>
      </footer>
    </div>
  );
}
