'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, Clock, Mail, ShieldAlert } from 'lucide-react';
import {
  Button,
  Input,
  MonospaceField,
  PageHeader,
  SectionHeader,
  SettingsGroup,
  SettingsRow,
  Skeleton,
  StatusChip,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import { isValidBep20Address } from '../../_lib/member-helpers';

interface WalletDetailsResponse {
  payoutAddress: string | null;
  cooldownUntil: string | null;
  impersonating?: boolean;
}

export default function MemberWalletSettingsPage() {
  const { toast } = useToast();
  const [details, setDetails] = useState<WalletDetailsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [address, setAddress] = useState('');
  const [otp, setOtp] = useState('');
  const [requestingOtp, setRequestingOtp] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  const loadWallet = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<WalletDetailsResponse>('/api/v1/member/wallet-details');
      setDetails(data);
      setAddress((prev) => prev || data.payoutAddress || '');
    } catch (err) {
      toast({
        title: 'Unable to load wallet details',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadWallet();
    });
  }, [loadWallet]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const isImpersonating = Boolean(details?.impersonating);

  const handleRequestOtp = async () => {
    setError(undefined);
    if (!isValidBep20Address(address)) {
      setError('Enter a valid BNB Smart Chain BEP20 address (0x followed by 40 hex characters).');
      return;
    }
    setRequestingOtp(true);
    try {
      await apiFetch('/api/v1/member/wallet-details/request-otp', {
        method: 'POST',
        json: { payout_address: address.trim() },
      });
      setOtpSent(true);
      setResendCooldown(60);
      toast({
        title: 'Verification code sent',
        description: 'Check your email for the payload-bound 6-digit code.',
        tone: 'success',
      });
    } catch (err) {
      toast({
        title: 'Could not send verification code',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setRequestingOtp(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    if (!isValidBep20Address(address)) {
      setError('Enter a valid BNB Smart Chain BEP20 address (0x followed by 40 hex characters).');
      return;
    }
    if (!/^\d{6}$/.test(otp.trim())) {
      setError('Enter the 6-digit Email verification code.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/v1/member/wallet-details', {
        method: 'POST',
        json: { payout_address: address.trim(), otp_code: otp.trim() },
      });
      toast({
        title: 'USDT BEP20 wallet updated',
        description: 'A 48-hour withdrawal security cooldown applies to this change.',
        tone: 'success',
      });
      setOtp('');
      setOtpSent(false);
      await loadWallet();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to update payout wallet.';
      setError(message);
      toast({ title: 'Wallet update failed', description: message, tone: 'danger' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-[624px] space-y-6">
      <PageHeader
        title="USDT BEP20 Payout Wallet"
        subtitle="Bind your BNB Smart Chain withdrawal destination with Email OTP verification."
        onRefresh={loadWallet}
        refreshing={loading}
      />

      <div className="flex items-start gap-3 rounded-md border border-status-warning-border bg-status-warning-bg p-3.5 text-xs text-status-warning-text">
        <Clock className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold">48-Hour Withdrawal Security Cooldown</p>
          <p className="text-foreground-secondary">
            Every newly bound or updated USDT BEP20 (<span className="font-mono">chain_id = 56</span>) address triggers a mandatory 48-hour cooldown before withdrawals can be dispatched. Burn and contract addresses are rejected.
          </p>
        </div>
      </div>

      {loading && !details ? (
        <Skeleton className="h-32 w-full" />
      ) : (
        <div className="space-y-2">
          <SectionHeader title="Current Bound Address" />
          <SettingsGroup>
            <SettingsRow
              label="Active Destination"
              description="Only BEP20 USDT on BNB Smart Chain is supported."
              right={
                details?.payoutAddress ? (
                  <MonospaceField value={details.payoutAddress} copyable={true} />
                ) : (
                  <StatusChip status="Not Bound" tone="warning" />
                )
              }
            />
            {details?.cooldownUntil ? (
              <SettingsRow
                label="Cooldown Ends"
                right={
                  <span className="text-xs font-semibold tabular-nums text-status-warning-text">
                    {formatDateTime(details.cooldownUntil)}
                  </span>
                }
              />
            ) : null}
          </SettingsGroup>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-2">
        <SectionHeader
          title="Bind or Update BEP20 Address"
          description="Request a payload-bound Email OTP after entering your destination address."
        />
        <SettingsGroup>
          <div className="space-y-4 p-4">
            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-sm border border-status-danger-border bg-status-danger-bg px-3 py-2.5 text-[12.5px] leading-[1.45] text-status-danger-text"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>{error}</span>
              </div>
            ) : null}
            <Input
              label="USDT BEP20 Address"
              name="payoutAddress"
              placeholder="0x followed by 40 hexadecimal characters"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              disabled={isImpersonating || submitting}
              className="font-mono"
              hint="Double-check carefully. Transfers on BNB Smart Chain are irreversible."
            />

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border-subtle bg-surface-2 px-3 py-2">
              <span className="text-xs text-foreground-tertiary">
                Verification code binds strictly to this address payload (10-min TTL).
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={requestingOtp}
                disabled={isImpersonating || resendCooldown > 0}
                onClick={handleRequestOtp}
              >
                <Mail className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Request Email Verification Code'}
              </Button>
            </div>

            <Input
              label="Email Verification Code"
              name="emailOtp"
              inputMode="numeric"
              maxLength={6}
              placeholder="Enter 6-digit OTP"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              disabled={isImpersonating || submitting}
              className="font-mono tabular-nums"
            />
            {otpSent ? (
              <p className="text-[11.5px] text-foreground-tertiary">
                Verification code dispatched. Enter the 6-digit code from your email.
              </p>
            ) : null}

            {isImpersonating ? (
              <div className="flex items-center gap-2 text-xs text-status-danger-text">
                <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                Blocked during read-only impersonation.
              </div>
            ) : null}

            <div className="flex justify-end pt-1">
              <Button
                type="submit"
                variant="primary"
                loading={submitting}
                disabled={isImpersonating}
              >
                Save BEP20 Wallet
              </Button>
            </div>
          </div>
        </SettingsGroup>
      </form>
    </div>
  );
}
