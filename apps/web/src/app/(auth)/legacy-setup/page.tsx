"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api-client";
import {
  Button,
  Input,
  SegmentedToggle,
  Skeleton,
} from "@/components/ui";

const TAB_OPTIONS = [
  { value: "otp", label: "Email OTP" },
  { value: "activation", label: "Activation Code" },
];

const GENERIC_OTP_DISPATCH_NOTICE =
  "If this account is eligible for self-service setup and has a unique verified contact on file, a 6-digit verification code has been dispatched. If no email arrives, request a 24-hour Activation Code from support.";

function LegacySetupForm() {
  const searchParams = useSearchParams();
  const [mode, setMode] = useState<"otp" | "activation">("otp");

  const [memberCode, setMemberCode] = useState(
    (searchParams.get("code") ?? "").toUpperCase()
  );
  const [otpRequested, setOtpRequested] = useState(false);
  const [otp, setOtp] = useState("");
  const [activationCode, setActivationCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  async function handleRequestOtp(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const trimmed = memberCode.trim().toUpperCase();
    if (!trimmed) {
      setError("Enter your migrated MFX member ID.");
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch("/api/v1/auth/legacy-setup/request-otp", {
        method: "POST",
        json: { member_code: trimmed },
        skipAuthRefresh: true,
      });
    } catch {
      // Intentionally swallow non-rate-limit errors to prevent account/contact enumeration.
    } finally {
      setOtpRequested(true);
      setSubmitting(false);
    }
  }

  async function handleVerifyOtp(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const trimmed = memberCode.trim().toUpperCase();
    if (!trimmed) {
      setError("Enter your migrated MFX member ID.");
      return;
    }
    if (!/^\d{6}$/.test(otp.trim())) {
      setError("Enter the 6-digit verification code sent to your email.");
      return;
    }
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Password confirmation does not match.");
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch("/api/v1/auth/legacy-setup/verify-otp", {
        method: "POST",
        json: {
          member_code: trimmed,
          otp_code: otp.trim(),
          new_password: newPassword,
        },
        skipAuthRefresh: true,
      });

      setCompleted(true);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Unable to verify code. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleActivationCode(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const trimmed = memberCode.trim().toUpperCase();
    if (!trimmed) {
      setError("Enter your migrated MFX member ID.");
      return;
    }
    if (!activationCode.trim()) {
      setError("Enter the 24-hour Admin Activation Code.");
      return;
    }
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Password confirmation does not match.");
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch("/api/v1/auth/legacy-setup/activate-code", {
        method: "POST",
        json: {
          member_code: trimmed,
          activation_code: activationCode.trim(),
          new_password: newPassword,
        },
        skipAuthRefresh: true,
      });
      setCompleted(true);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Activation code is invalid or expired.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (completed) {
    return (
      <div className="space-y-5">
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-status-success-border bg-status-success-bg text-status-success-text"
          >
            <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <h1 className="text-[20px] font-bold leading-[1.25] tracking-[-0.02em] text-foreground">
              Password activated
            </h1>
            <p className="mt-1.5 text-[13px] leading-[1.5] text-foreground-tertiary">
              Your migrated account is now ready. After signing in, open
              Settings &amp; Security to bind your USDT BEP20 payout address and
              set a fresh Transaction Password via Email OTP.
            </p>
          </div>
        </div>

        <Link
          href={`/signin?code=${encodeURIComponent(memberCode.trim().toUpperCase())}`}
          className="bg-brand-gradient inline-flex h-10 w-full items-center justify-center rounded-lg text-[13px] font-semibold text-on-brand transition-opacity hover:opacity-95 max-md:min-h-[44px]"
        >
          Sign in to portal
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[20px] font-bold leading-[1.25] tracking-[-0.02em] text-foreground">
          Legacy account setup
        </h1>
        <p className="mt-1.5 text-[13px] leading-[1.5] text-foreground-tertiary">
          One-time activation for migrated MFX accounts. Choose Email OTP or an
          admin-issued 24-hour Activation Code.
        </p>
      </div>

      <SegmentedToggle
        ariaLabel="Legacy setup verification method"
        options={TAB_OPTIONS}
        value={mode}
        onChange={(next) => {
          setMode(next === "activation" ? "activation" : "otp");
          setError(null);
        }}
        className="w-fit"
      />

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-status-danger-border bg-status-danger-bg px-3.5 py-3 text-[12.5px] leading-[1.45] text-status-danger-text"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span>{error}</span>
        </div>
      ) : null}

      {mode === "otp" ? (
        !otpRequested ? (
          <form onSubmit={handleRequestOtp} className="space-y-4" noValidate>
            <Input
              label="Migrated Member ID"
              name="memberCode"
              placeholder="MFX100001"
              value={memberCode}
              onChange={(e) => setMemberCode(e.target.value.toUpperCase())}
              className="tabular-nums font-mono uppercase"
              hint="For privacy protection, no masked email or phone hint is displayed prior to verification."
              disabled={submitting}
              required
            />
            <Button
              type="submit"
              variant="primary"
              loading={submitting}
              className="mt-1 h-10 w-full"
            >
              Request verification code
            </Button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4" noValidate>
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-status-info-border bg-status-info-bg px-3.5 py-3 text-[12px] leading-[1.5] text-status-info-text"
            >
              <Info
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>{GENERIC_OTP_DISPATCH_NOTICE}</span>
            </div>

            <Input
              label="Migrated Member ID"
              name="memberCode"
              value={memberCode}
              onChange={(e) => setMemberCode(e.target.value.toUpperCase())}
              className="tabular-nums font-mono uppercase"
              disabled={submitting}
              required
            />
            <Input
              label="Email OTP code"
              name="otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6-digit code"
              maxLength={6}
              className="tabular-nums font-mono tracking-[0.16em]"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
              disabled={submitting}
              required
            />
            <Input
              label="New login password"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              placeholder="Min 8 characters"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={submitting}
              required
            />
            <Input
              label="Confirm password"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              placeholder="Repeat password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={submitting}
              required
            />

            <Button
              type="submit"
              variant="primary"
              loading={submitting}
              className="mt-1 h-10 w-full"
            >
              Verify &amp; set password
            </Button>

            <button
              type="button"
              onClick={() => {
                setOtpRequested(false);
                setError(null);
              }}
              className="inline-flex w-full items-center justify-center rounded-lg py-1.5 text-[12.5px] font-medium text-foreground-tertiary transition-colors hover:bg-hover hover:text-foreground max-md:min-h-[40px]"
            >
              Request another code
            </button>
          </form>
        )
      ) : (
        <form onSubmit={handleActivationCode} className="space-y-4" noValidate>
          <Input
            label="Migrated Member ID"
            name="memberCode"
            placeholder="MFX100001"
            value={memberCode}
            onChange={(e) => setMemberCode(e.target.value.toUpperCase())}
            className="tabular-nums font-mono uppercase"
            disabled={submitting}
            required
          />
          <Input
            label="24-hour Activation Code"
            name="activationCode"
            placeholder="Issued by Vantora support"
            className="tabular-nums font-mono"
            value={activationCode}
            onChange={(e) => setActivationCode(e.target.value)}
            disabled={submitting}
            hint="Use this option if your account has a shared or unreachable legacy email/phone."
            required
          />
          <Input
            label="New login password"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            placeholder="Min 8 characters"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            disabled={submitting}
            required
          />
          <Input
            label="Confirm password"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            placeholder="Repeat password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={submitting}
            required
          />

          <Button
            type="submit"
            variant="primary"
            loading={submitting}
            className="mt-1 h-10 w-full"
          >
            Activate account
          </Button>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-4 text-[12.5px] text-foreground-tertiary">
        <span>Already activated?</span>
        <Link
          href="/signin"
          className="font-semibold text-brand underline-offset-2 transition-colors hover:underline"
        >
          Back to sign in
        </Link>
      </div>
    </div>
  );
}

export default function LegacySetupPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <Skeleton className="h-6 w-40 rounded-md" />
          <Skeleton className="h-4 w-full rounded-md" />
          <Skeleton className="h-8 w-52 rounded-lg" />
          <Skeleton className="h-[38px] w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
      }
    >
      <LegacySetupForm />
    </Suspense>
  );
}
