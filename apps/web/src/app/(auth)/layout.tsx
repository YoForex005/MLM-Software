import Link from "next/link";
import { BrandLockup, ThemeToggle } from "@/components/ui";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="vantora-auth-backdrop flex min-h-screen flex-col">
      <header className="flex h-10 shrink-0 items-center justify-between border-b border-border-subtle px-4 max-md:h-12 md:px-6">
        <Link href="/" className="inline-flex shrink-0 items-center rounded-sm">
          <BrandLockup variant="compact" showTagline={false} />
        </Link>
        <ThemeToggle compact />
      </header>

      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10 md:py-12">
        <div className="mb-7 flex flex-col items-center">
          <BrandLockup variant="auth" showTagline />
        </div>
        <div className="w-full max-w-[460px] overflow-hidden rounded-lg border border-border-default bg-surface-1 p-6 md:p-7">
          {children}
        </div>
        <p className="mt-6 max-w-[420px] text-center text-[11.5px] leading-[1.45] text-foreground-tertiary">
          Protected by server-authoritative double-entry accounting and session
          isolation. Never share your password, OTP, or transaction PIN.
        </p>
      </main>
    </div>
  );
}
