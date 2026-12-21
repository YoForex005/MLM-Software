import Link from "next/link";
import { ArrowRight, KeyRound, ShieldCheck, Wallet } from "lucide-react";
import { BrandLockup, ThemeToggle } from "@/components/ui";

export default function HomePage() {
  return (
    <div className="vantora-auth-backdrop flex min-h-screen flex-col">
      <header className="flex h-10 shrink-0 items-center justify-between border-b border-border-subtle px-4 max-md:h-12 md:px-8">
        <Link href="/" className="inline-flex shrink-0 items-center rounded-sm">
          <BrandLockup variant="compact" showTagline={false} />
        </Link>
        <div className="flex items-center gap-2">
          <ThemeToggle compact />
          <Link
            href="/signin"
            className="inline-flex h-7 items-center rounded-sm border border-border-default bg-surface-1 px-3 text-[12.5px] font-medium text-foreground transition-colors hover:border-border-strong hover:bg-hover max-md:min-h-[36px]"
          >
            Sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[920px] flex-1 flex-col justify-center px-4 py-12 md:px-8 md:py-16">
        <div className="mx-auto flex w-full max-w-[640px] flex-col items-center text-center">
          <BrandLockup variant="auth" showTagline />
          <h1 className="mt-8 text-[24px] font-semibold leading-[1.25] tracking-[-0.025em] text-foreground md:text-[32px]">
            Institutional portfolio &amp; network management
          </h1>
          <p className="mt-3 max-w-[52ch] text-[13.5px] leading-[1.6] text-foreground-secondary">
            Double-entry USD accounting, BSC BEP20 settlement verification, and
            real-time binary genealogy — engineered with quiet obsidian
            restraint.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/signin"
              className="bg-brand-gradient inline-flex h-9 items-center gap-2 rounded-sm px-5 text-[13px] font-semibold text-on-brand transition-opacity max-md:min-h-[44px]"
            >
              Sign in to portal
              <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </Link>
            <Link
              href="/signup"
              className="inline-flex h-9 items-center rounded-sm border border-border-default bg-surface-1 px-5 text-[13px] font-medium text-foreground transition-colors hover:border-border-strong hover:bg-hover max-md:min-h-[44px]"
            >
              Create account
            </Link>
          </div>
          <Link
            href="/legacy-setup"
            className="mt-4 text-[12.5px] text-brand underline-offset-2 transition-colors hover:underline"
          >
            Migrated MFX account? Complete one-time legacy setup
          </Link>
        </div>

        <div className="mt-14 grid grid-cols-1 overflow-hidden rounded-md border border-border-default bg-surface-1 md:grid-cols-3 md:divide-x md:divide-border-subtle max-md:divide-y max-md:divide-border-subtle">
          <div className="p-5">
            <Wallet
              className="h-4 w-4 text-brand-interactive"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <h2 className="mt-3 text-[13px] font-semibold text-foreground">
              Double-entry ledger
            </h2>
            <p className="mt-1 text-[12px] leading-[1.5] text-foreground-tertiary">
              Fixed-point 6-decimal accounting separating Fund, Working, and
              locked withdrawal escrow wallets.
            </p>
          </div>
          <div className="p-5">
            <ShieldCheck
              className="h-4 w-4 text-brand-interactive"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <h2 className="mt-3 text-[13px] font-semibold text-foreground">
              Zero-key BEP20 custody
            </h2>
            <p className="mt-1 text-[12px] leading-[1.5] text-foreground-tertiary">
              Unique per-member static BSC addresses derived from xpub with
              finalized block quorum verification.
            </p>
          </div>
          <div className="p-5">
            <KeyRound
              className="h-4 w-4 text-brand-interactive"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <h2 className="mt-3 text-[13px] font-semibold text-foreground">
              Dual-control security
            </h2>
            <p className="mt-1 text-[12px] leading-[1.5] text-foreground-tertiary">
              Maker-Checker governance, transaction password protection, and
              isolated operational controls.
            </p>
          </div>
        </div>
      </main>

      <footer className="border-t border-border-subtle px-4 py-4 text-center text-[11.5px] text-foreground-tertiary md:px-8">
        <span>Vantora Asset Management · Capital With A Global Perspective</span>
      </footer>
    </div>
  );
}
