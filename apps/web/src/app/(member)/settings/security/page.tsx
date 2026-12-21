'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, Lock, Mail, ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  Button,
  Input,
  PageHeader,
  SectionHeader,
  SettingsGroup,
  SettingsRow,
  StatusChip,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import type { MemberMeResponse } from '../../_lib/member-helpers';

export default function MemberSecuritySettingsPage() {
  const { toast } = useToast();
  const [me, setMe] = useState<MemberMeResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingLoginPwd, setSavingLoginPwd] = useState(false);
  const [loginError, setLoginError] = useState<string | undefined>(undefined);

  const [loginPasswordForTxn, setLoginPasswordForTxn] = useState('');
  const [txnPassword, setTxnPassword] = useState('');
  const [confirmTxnPassword, setConfirmTxnPassword] = useState('');
  const [txnOtp, setTxnOtp] = useState('');
  const [requestingOtp, setRequestingOtp] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [savingTxnPwd, setSavingTxnPwd] = useState(false);
  const [txnError, setTxnError] = useState<string | undefined>(undefined);
  const [nowMs, setNowMs] = useState(0);

  const loadMe = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<MemberMeResponse>('/api/v1/auth/me');
      setMe(data);
    } catch (err) {
      toast({
        title: 'Unable to load security status',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    queueMicrotask(() => {
      setNowMs(Date.now());
      void loadMe();
    });
  }, [loadMe]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const isImpersonating = Boolean(me?.impersonation?.active);
  const failedAttempts = me?.transactionPasswordFailedAttempts ?? 0;
  const lockedUntil = me?.transactionPasswordLockedUntil;
  const isLocked = Boolean(lockedUntil && nowMs > 0 && new Date(lockedUntil).getTime() > nowMs);

  const handleChangeLoginPassword = async (e: FormEvent) => {
    e.preventDefault();
    setLoginError(undefined);
    if (newPassword.length < 8) {
      setLoginError('New login password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setLoginError('New password and confirmation do not match.');
      return;
    }
    setSavingLoginPwd(true);
    try {
      await apiFetch('/api/v1/auth/change-password', {
        method: 'POST',
        json: {
          current_password: currentPassword,
          new_password: newPassword,
          confirm_password: confirmPassword,
        },
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast({
        title: 'Login password updated',
        description: 'Other active sessions have been revoked.',
        tone: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update login password.';
      setLoginError(msg);
      toast({ title: 'Update failed', description: msg, tone: 'danger' });
    } finally {
      setSavingLoginPwd(false);
    }
  };

  const handleRequestTxnOtp = async () => {
    setTxnError(undefined);
    setRequestingOtp(true);
    try {
      await apiFetch('/api/v1/auth/transaction-password/request-otp', {
        method: 'POST',
      });
      setResendCooldown(60);
      toast({
        title: 'Email OTP dispatched',
        description: 'Enter the code received at your verified email to set your Transaction Password.',
        tone: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not send Email OTP.';
      setTxnError(msg);
      toast({ title: 'OTP request failed', description: msg, tone: 'danger' });
    } finally {
      setRequestingOtp(false);
    }
  };

  const handleSaveTxnPassword = async (e: FormEvent) => {
    e.preventDefault();
    setTxnError(undefined);
    if (!loginPasswordForTxn) {
      setTxnError('Enter your current login password to authorize this change.');
      return;
    }
    if (txnPassword.length < 8) {
      setTxnError('Transaction password must be at least 8 characters.');
      return;
    }
    if (txnPassword !== confirmTxnPassword) {
      setTxnError('Transaction password confirmation does not match.');
      return;
    }
    if (!/^\d{6}$/.test(txnOtp.trim())) {
      setTxnError('Enter the 6-digit Email OTP verification code.');
      return;
    }
    setSavingTxnPwd(true);
    try {
      await apiFetch('/api/v1/auth/transaction-password/set', {
        method: 'POST',
        json: {
          login_password: loginPasswordForTxn,
          new_transaction_password: txnPassword,
          otp_code: txnOtp.trim(),
        },
      });
      setLoginPasswordForTxn('');
      setTxnPassword('');
      setConfirmTxnPassword('');
      setTxnOtp('');
      toast({
        title: me?.hasTransactionPassword ? 'Transaction password updated' : 'Transaction password created',
        description: 'You can now authorize Fund Wallet P2P transfers.',
        tone: 'success',
      });
      await loadMe();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save transaction password.';
      setTxnError(msg);
      toast({ title: 'Save failed', description: msg, tone: 'danger' });
    } finally {
      setSavingTxnPwd(false);
    }
  };

  return (
    <div className="mx-auto max-w-[624px] space-y-6">
      <PageHeader
        title="Security & Passwords"
        subtitle="Manage your Login Password and Email-OTP protected Transaction Password."
        onRefresh={loadMe}
        refreshing={loading}
      />

      {isImpersonating ? (
        <div className="flex items-center gap-2 rounded-md border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-xs text-status-danger-text">
          <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          Password and security modifications are blocked during read-only impersonation.
        </div>
      ) : null}

      <div className="space-y-2">
        <SectionHeader title="Protection Status" />
        <SettingsGroup>
          <SettingsRow
            label="Transaction Password"
            description="Required for Fund Wallet P2P transfers. Isolated Argon2id verification with 5-attempt lockout."
            right={
              <StatusChip
                status={isLocked ? 'Locked' : me?.hasTransactionPassword ? 'Configured' : 'Not Set'}
                tone={isLocked ? 'danger' : me?.hasTransactionPassword ? 'success' : 'warning'}
              />
            }
          />
          <SettingsRow
            label="Failed Attempts Counter"
            description={
              isLocked && lockedUntil
                ? `Locked until ${formatDateTime(lockedUntil)}`
                : 'Automatic lockout engages after 5 consecutive failed attempts.'
            }
            right={
              <span
                className={`text-[13px] font-semibold tabular-nums ${
                  isLocked || failedAttempts >= 3 ? 'text-status-danger-text' : 'text-foreground'
                }`}
              >
                {failedAttempts} / 5
              </span>
            }
          />
          <SettingsRow
            label="Two-Factor Authentication (TOTP)"
            right={
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-foreground-tertiary" strokeWidth={1.5} aria-hidden="true" />
                <StatusChip
                  status={me?.totpEnabled ? 'Enabled' : 'Optional'}
                  tone={me?.totpEnabled ? 'success' : 'neutral'}
                />
              </div>
            }
          />
        </SettingsGroup>
      </div>

      <form onSubmit={handleChangeLoginPassword} className="space-y-2">
        <SectionHeader title="Change Login Password" description="Use a strong unique passphrase not reused anywhere else." />
        <SettingsGroup>
          <div className="space-y-4 p-4">
            {loginError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-sm border border-status-danger-border bg-status-danger-bg px-3 py-2.5 text-[12.5px] leading-[1.45] text-status-danger-text"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>{loginError}</span>
              </div>
            ) : null}
            <Input
              label="Current Password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              disabled={isImpersonating || savingLoginPwd}
              required
            />
            <Input
              label="New Password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={isImpersonating || savingLoginPwd}
              required
            />
            <Input
              label="Confirm New Password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={isImpersonating || savingLoginPwd}
              required
            />
            <div className="flex justify-end">
              <Button
                type="submit"
                variant="secondary"
                loading={savingLoginPwd}
                disabled={isImpersonating}
              >
                <Lock className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                Update Login Password
              </Button>
            </div>
          </div>
        </SettingsGroup>
      </form>

      <form onSubmit={handleSaveTxnPassword} className="space-y-2">
        <SectionHeader
          title={me?.hasTransactionPassword ? 'Change Transaction Password' : 'Set Up Transaction Password'}
          description="Step-up Email OTP verification is mandatory to create or rotate your Transaction Password."
        />
        <SettingsGroup>
          <SettingsRow
            label="Email OTP Verification"
            description="Send a single-use code (10-min TTL, max 5 attempts) to your verified email."
            right={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={requestingOtp}
                disabled={isImpersonating || resendCooldown > 0}
                onClick={handleRequestTxnOtp}
                className="w-full justify-center md:w-auto"
              >
                <Mail className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Request Email OTP'}
              </Button>
            }
          />
          <div className="space-y-4 p-4">
            {txnError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-sm border border-status-danger-border bg-status-danger-bg px-3 py-2.5 text-[12.5px] leading-[1.45] text-status-danger-text"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>{txnError}</span>
              </div>
            ) : null}

            <Input
              label="Current Login Password"
              type="password"
              autoComplete="current-password"
              value={loginPasswordForTxn}
              onChange={(e) => setLoginPasswordForTxn(e.target.value)}
              disabled={isImpersonating || savingTxnPwd}
              required
            />
            <Input
              label="Email OTP Code"
              inputMode="numeric"
              maxLength={6}
              placeholder="6-digit verification code"
              value={txnOtp}
              onChange={(e) => setTxnOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              disabled={isImpersonating || savingTxnPwd}
              className="font-mono tabular-nums"
              required
            />
            <Input
              label="New Transaction Password"
              type="password"
              autoComplete="new-password"
              value={txnPassword}
              onChange={(e) => setTxnPassword(e.target.value)}
              disabled={isImpersonating || savingTxnPwd}
              required
            />
            <Input
              label="Confirm Transaction Password"
              type="password"
              autoComplete="new-password"
              value={confirmTxnPassword}
              onChange={(e) => setConfirmTxnPassword(e.target.value)}
              disabled={isImpersonating || savingTxnPwd}
              required
            />
            <div className="flex justify-end">
              <Button
                type="submit"
                variant="primary"
                loading={savingTxnPwd}
                disabled={isImpersonating}
              >
                {me?.hasTransactionPassword ? 'Save Transaction Password' : 'Create Transaction Password'}
              </Button>
            </div>
          </div>
        </SettingsGroup>
      </form>
    </div>
  );
}
