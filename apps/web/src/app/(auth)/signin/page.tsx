"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api-client";
import { useToast } from "@/lib/toast-context";
import { Button, Input, Skeleton } from "@/components/ui";

interface LoginResponse {
  mustResetPassword?: boolean;
  user?: {
    memberCode?: string;
    fullName?: string;
  };
}

function SignInForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const [identifier, setIdentifier] = useState(
    searchParams.get("code") ?? ""
  );
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const suspendedError =
    searchParams.get("error") === "suspended"
      ? "This account is suspended or closed. Please contact support."
      : null;
  const visibleError = error ?? suspendedError;

  const nextPath = searchParams.get("next");
  const safeNext =
    nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")
      ? nextPath
      : "/dashboard";

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const trimmedId = identifier.trim();
    if (!trimmedId || !password) {
      setError("Enter your User ID or email and password.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<LoginResponse>("/api/v1/auth/signin", {
        method: "POST",
        json: {
          member_code: trimmedId,
          password,
        },
        skipAuthRefresh: true,
      });

      if (res?.mustResetPassword) {
        const query = trimmedId
          ? `?code=${encodeURIComponent(trimmedId.toUpperCase())}`
          : "";
        router.push(`/legacy-setup${query}`);
        return;
      }

      toast({
        title: "Signed in",
        description: res?.user?.memberCode
          ? `Welcome back, ${res.user.memberCode}.`
          : "Session established.",
        tone: "success",
      });
      router.push(safeNext);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        if (
          err.code === "LEGACY_PASSWORD_SETUP_REQUIRED" ||
          err.code === "MUST_RESET_PASSWORD"
        ) {
          const query = trimmedId
            ? `?code=${encodeURIComponent(trimmedId.toUpperCase())}`
            : "";
          router.push(`/legacy-setup${query}`);
          return;
        }
        setError(err.message);
      } else {
        setError("Unable to sign in right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[20px] font-bold leading-[1.25] tracking-[-0.02em] text-foreground">
          Sign in
        </h1>
        <p className="mt-1.5 text-[13px] leading-[1.5] text-foreground-tertiary">
          Access your Vantora member portal with your User ID (VNT or MFX) or
          verified email.
        </p>
      </div>

      {visibleError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-status-danger-border bg-status-danger-bg px-3.5 py-3 text-[12.5px] leading-[1.45] text-status-danger-text"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span>{visibleError}</span>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <Input
          label="User ID or email"
          name="identifier"
          autoComplete="username"
          placeholder="VNT1000001 or name@domain.com"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          disabled={submitting}
          required
        />

        <Input
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          placeholder="Enter password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={submitting}
          required
        />

        <Button
          type="submit"
          variant="primary"
          loading={submitting}
          className="mt-1 h-10 w-full"
        >
          Sign in
        </Button>
      </form>

      <div className="space-y-2.5 border-t border-border-subtle pt-4 text-[12.5px] text-foreground-tertiary">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>New to Vantora?</span>
          <Link
            href="/signup"
            className="font-semibold text-brand underline-offset-2 transition-colors hover:underline"
          >
            Create account
          </Link>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>Migrated MFX member?</span>
          <Link
            href="/legacy-setup"
            className="font-semibold text-brand underline-offset-2 transition-colors hover:underline"
          >
            One-time legacy setup
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <Skeleton className="h-6 w-32 rounded-md" />
          <Skeleton className="h-4 w-full rounded-md" />
          <Skeleton className="h-[38px] w-full rounded-lg" />
          <Skeleton className="h-[38px] w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
      }
    >
      <SignInForm />
    </Suspense>
  );
}
