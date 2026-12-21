"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2, ShieldCheck } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api-client";

export default function ImpersonateHandoffPage() {
  const router = useRouter();
  const startedRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const rawHash = window.location.hash.startsWith("#")
      ? window.location.hash.slice(1)
      : window.location.hash;

    // Immediately strip fragment from URL bar and history before any network call.
    window.history.replaceState(null, "", window.location.pathname);

    const params = new URLSearchParams(rawHash);
    const code = params.get("code")?.trim() ?? "";

    if (!code) {
      queueMicrotask(() => {
        setError(
          "No handoff code was provided. Launch a fresh read-only session from the Operations Console."
        );
      });
      return;
    }

    (async () => {
      try {
        await apiFetch("/api/v1/auth/impersonation/exchange", {
          method: "POST",
          json: { code },
          skipAuthRefresh: true,
        });
        router.replace("/dashboard");
        router.refresh();
      } catch (err) {
        if (err instanceof ApiError) {
          setError(err.message);
        } else {
          setError(
            "This single-use handoff link has expired or could not be verified."
          );
        }
      }
    })();
  }, [router]);

  return (
    <div className="flex flex-col items-center gap-4 py-4 text-center">
      {error ? (
        <>
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-status-danger-border bg-status-danger-bg text-status-danger-text">
            <AlertCircle className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-[18px] font-semibold tracking-[-0.02em] text-foreground">
              Session handoff failed
            </h1>
            <p className="mt-1.5 max-w-[36ch] text-[12.5px] leading-[1.5] text-foreground-tertiary">
              {error}
            </p>
          </div>
          <Link
            href="/signin"
            className="mt-2 inline-flex h-8 items-center rounded-sm border border-border-default bg-surface-1 px-4 text-[13px] font-medium text-foreground transition-colors hover:border-border-strong hover:bg-hover max-md:min-h-[44px]"
          >
            Return to sign in
          </Link>
        </>
      ) : (
        <>
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-border-accent bg-card-selected text-brand">
            <ShieldCheck className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-[18px] font-semibold tracking-[-0.02em] text-foreground">
              Establishing read-only session
            </h1>
            <p className="mt-1.5 text-[12.5px] leading-[1.5] text-foreground-tertiary">
              Exchanging single-use handoff credential securely. All mutating
              actions remain disabled.
            </p>
          </div>
          <Loader2
            className="h-4 w-4 animate-spin text-brand-interactive"
            strokeWidth={1.75}
            aria-label="Loading"
          />
        </>
      )}
    </div>
  );
}
