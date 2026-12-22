"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeftFromLine,
  ArrowRightFromLine,
  CheckCircle2,
} from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api-client";
import { useToast } from "@/lib/toast-context";
import {
  Button,
  Input,
  ModeCard,
  MonospaceField,
  Skeleton,
} from "@/components/ui";

interface RegisterResponse {
  memberCode?: string;
  user?: {
    memberCode?: string;
  };
  authenticated?: boolean;
}

function SignUpForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const initialSponsor =
    searchParams.get("code") ?? searchParams.get("ref") ?? "";

  const [sponsorCode, setSponsorCode] = useState(initialSponsor.toUpperCase());
  const [positionLeg, setPositionLeg] = useState<"left" | "right">("left");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdCode, setCreatedCode] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (!sponsorCode.trim()) {
      setError("A valid sponsor User ID is required.");
      return;
    }
    if (!fullName.trim()) {
      setError("Enter your full legal name.");
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Password confirmation does not match.");
      return;
    }

    if (!phone.trim() || phone.trim().length < 6) {
      setError("Enter a valid mobile number (at least 6 characters).");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<RegisterResponse>("/api/v1/auth/signup", {
        method: "POST",
        json: {
          sponsor_code: sponsorCode.trim().toUpperCase(),
          position_leg: positionLeg,
          full_name: fullName.trim(),
          email: email.trim().toLowerCase(),
          mobile: phone.trim(),
          password,
          confirm_password: confirmPassword,
        },
        skipAuthRefresh: true,
      });

      const assigned = res?.memberCode ?? res?.user?.memberCode ?? null;
      toast({
        title: "Account created",
        description: assigned
          ? `Your Vantora ID is ${assigned}.`
          : "Registration complete.",
        tone: "success",
      });

      if (res?.user?.memberCode || res?.authenticated) {
        router.push("/dashboard");
        router.refresh();
        return;
      }

      setCreatedCode(assigned ?? "VNT");
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Unable to complete registration. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (createdCode) {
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
              Account created
            </h1>
            <p className="mt-1.5 text-[13px] leading-[1.5] text-foreground-tertiary">
              Save your newly assigned Vantora member ID. You will use it to
              sign in and share your referral link.
            </p>
          </div>
        </div>

        <MonospaceField label="Assigned Member ID" value={createdCode} />

        <Link
          href={`/signin?code=${encodeURIComponent(createdCode)}`}
          className="bg-brand-gradient inline-flex h-10 w-full items-center justify-center rounded-lg text-[13px] font-semibold text-on-brand transition-opacity hover:opacity-95 max-md:min-h-[44px]"
        >
          Proceed to sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[20px] font-bold leading-[1.25] tracking-[-0.02em] text-foreground">
          Create account
        </h1>
        <p className="mt-1.5 text-[13px] leading-[1.5] text-foreground-tertiary">
          Register under an existing sponsor to receive your new VNT member ID.
        </p>
      </div>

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

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <Input
          label="Sponsor User ID"
          name="sponsorCode"
          placeholder="VNT1000001 or MFX1001"
          value={sponsorCode}
          onChange={(e) => setSponsorCode(e.target.value.toUpperCase())}
          className="tabular-nums font-mono uppercase"
          disabled={submitting}
          required
        />

        <div className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-medium leading-[1.3] text-foreground">
            Binary placement leg
          </span>
          <div
            role="radiogroup"
            aria-label="Binary placement leg"
            className="grid grid-cols-1 gap-3 sm:grid-cols-2"
          >
            <ModeCard
              icon={<ArrowLeftFromLine className="h-[18px] w-[18px]" strokeWidth={1.75} />}
              title="LEFT leg"
              description="Place under your sponsor's left binary team branch."
              selected={positionLeg === "left"}
              onSelect={() => setPositionLeg("left")}
              disabled={submitting}
            />
            <ModeCard
              icon={<ArrowRightFromLine className="h-[18px] w-[18px]" strokeWidth={1.75} />}
              title="RIGHT leg"
              description="Place under your sponsor's right binary team branch."
              selected={positionLeg === "right"}
              onSelect={() => setPositionLeg("right")}
              disabled={submitting}
            />
          </div>
        </div>

        <Input
          label="Full name"
          name="fullName"
          autoComplete="name"
          placeholder="As shown on official records"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          disabled={submitting}
          required
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Email address"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="name@domain.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={submitting}
            required
          />
          <Input
            label="Mobile number"
            name="phone"
            type="tel"
            autoComplete="tel"
            placeholder="+1 000 000 0000"
            className="tabular-nums"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            disabled={submitting}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Password"
            name="password"
            type="password"
            autoComplete="new-password"
            placeholder="Min 8 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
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
        </div>

        <Button
          type="submit"
          variant="primary"
          loading={submitting}
          className="mt-1 h-10 w-full"
        >
          Create Vantora account
        </Button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-4 text-[12.5px] text-foreground-tertiary">
        <span>Already have an account?</span>
        <Link
          href="/signin"
          className="font-semibold text-brand underline-offset-2 transition-colors hover:underline"
        >
          Sign in
        </Link>
      </div>
    </div>
  );
}

export default function SignUpPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <Skeleton className="h-6 w-36 rounded-md" />
          <Skeleton className="h-4 w-full rounded-md" />
          <Skeleton className="h-[38px] w-full rounded-lg" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Skeleton className="h-[112px] w-full rounded-xl" />
            <Skeleton className="h-[112px] w-full rounded-xl" />
          </div>
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
      }
    >
      <SignUpForm />
    </Suspense>
  );
}
