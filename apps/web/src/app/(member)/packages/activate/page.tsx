'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, Layers, ShieldAlert, Sparkles, UserCheck } from 'lucide-react';
import {
  Button,
  Input,
  ModeCard,
  PageHeader,
  SectionHeader,
  SettingsGroup,
  SettingsRow,
  Skeleton,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import {
  formatMicrosToExact6,
  formatMicrosToUsd2,
  isMultipleOfStep,
  parseDecimalToMicros,
} from '../../_lib/member-helpers';

interface TopupConfigResponse {
  fundWalletBalance: string;
  activationFeeAmount: string;
  minAmount: string;
  stepAmount: string;
  impersonating?: boolean;
}

interface LookupRecipientResponse {
  userCode: string;
  maskedName: string;
  isFirstTopup?: boolean;
}

export default function ActivatePackagePage() {
  const { toast } = useToast();
  const [config, setConfig] = useState<TopupConfigResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [targetCode, setTargetCode] = useState('');
  const [recipient, setRecipient] = useState<LookupRecipientResponse | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [planType, setPlanType] = useState<'investment' | 'zero'>('investment');
  const [amount, setAmount] = useState('100');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<TopupConfigResponse>('/api/v1/member/topups?meta=1');
      setConfig(res);
    } catch (err) {
      toast({
        title: 'Unable to load activation limits',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadConfig();
    });
  }, [loadConfig]);

  const handleLookup = async () => {
    const code = targetCode.trim().toUpperCase();
    if (!code) return;
    setLookingUp(true);
    setRecipient(null);
    setError(undefined);
    try {
      const res = await apiFetch<LookupRecipientResponse>(
        `/api/v1/member/transfers/lookup-recipient?userCode=${encodeURIComponent(code)}`,
      );
      setRecipient(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Member ID not found.');
    } finally {
      setLookingUp(false);
    }
  };

  const amountMicros = parseDecimalToMicros(planType === 'zero' && amount.trim() === '' ? '0' : amount) ?? 0n;
  const feeMicros =
    recipient?.isFirstTopup && config?.activationFeeAmount
      ? parseDecimalToMicros(config.activationFeeAmount) ?? 0n
      : 0n;
  const totalDebitMicros = amountMicros + feeMicros;
  const fundBalanceMicros = config?.fundWalletBalance ? parseDecimalToMicros(config.fundWalletBalance) ?? 0n : 0n;
  const isImpersonating = Boolean(config?.impersonating);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    const code = targetCode.trim().toUpperCase();
    if (!code) {
      setError('Enter a valid target User ID (VNT... or MFX...).');
      return;
    }
    if (planType === 'investment') {
      if (!isMultipleOfStep(amount, 100n) || amountMicros < 100_000_000n) {
        setError('Investment packages require a minimum of $100.00 in strict $100.00 multiples.');
        return;
      }
    } else if (amountMicros < 0n) {
      setError('Amount cannot be negative.');
      return;
    }
    if (totalDebitMicros > fundBalanceMicros) {
      setError('Insufficient Fund Wallet balance for this activation and fee.');
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch('/api/v1/member/topups', {
        method: 'POST',
        json: {
          target_member_code: code,
          plan_type: planType,
          amount: Number(formatMicrosToExact6(amountMicros)),
        },
      });
      toast({
        title: 'Activation completed',
        description: `${planType === 'investment' ? 'Investment' : 'Zero'} activation posted for ${code}.`,
        tone: 'success',
      });
      setAmount(planType === 'investment' ? '100' : '0');
      setRecipient(null);
      await loadConfig();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Activation request failed.';
      setError(msg);
      toast({ title: 'Activation failed', description: msg, tone: 'danger' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-[624px] space-y-6">
      <PageHeader
        title="Activate / Top Up"
        subtitle="Activate your own or any valid member ID directly from your Fund Wallet."
        onRefresh={loadConfig}
        refreshing={loading}
      />

      {isImpersonating ? (
        <div className="flex items-center gap-2 rounded-md border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-xs text-status-danger-text">
          <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          Self and cross-member topups are blocked during read-only impersonation.
        </div>
      ) : null}

      {loading && !config ? (
        <Skeleton className="h-20 w-full" />
      ) : (
        <SettingsGroup>
          <SettingsRow
            label="Available Fund Wallet"
            description="All package purchases and optional first-topup activation fees debit Fund Wallet."
            right={
              <span
                className="text-base font-semibold tabular-nums text-foreground"
                title={config ? formatExact6(config.fundWalletBalance) : '0.000000'}
              >
                {config ? formatUsd(config.fundWalletBalance) : '$0.00'}
              </span>
            }
          />
        </SettingsGroup>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="space-y-2.5">
          <SectionHeader title="Select Plan Type" description="Choose between standard Investment allocation or Zero activation slot." />
          <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Activation plan type">
            <ModeCard
              icon={<Layers className="h-5 w-5" strokeWidth={1.75} />}
              title="Investment Plan"
              description="Min $100.00 in strict $100.00 steps. Earns configured monthly ROI & binary volume."
              selected={planType === 'investment'}
              onSelect={() => {
                setPlanType('investment');
                setAmount('100');
              }}
              disabled={isImpersonating || submitting}
            />
            <ModeCard
              icon={<Sparkles className="h-5 w-5" strokeWidth={1.75} />}
              title="Zero Plan"
              description="Admin-governed activation slot. Eligibility follows active DB plan rules."
              selected={planType === 'zero'}
              onSelect={() => {
                setPlanType('zero');
                setAmount('0');
              }}
              disabled={isImpersonating || submitting}
            />
          </div>
        </div>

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
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Input
                  label="Beneficiary User ID"
                  placeholder="VNT1000001 or MFX..."
                  value={targetCode}
                  onChange={(e) => {
                    setTargetCode(e.target.value);
                    setRecipient(null);
                  }}
                  className="font-mono uppercase"
                  disabled={isImpersonating || submitting}
                  required
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                loading={lookingUp}
                disabled={isImpersonating || !targetCode.trim()}
                onClick={handleLookup}
              >
                <UserCheck className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                Verify
              </Button>
            </div>

            {recipient ? (
              <div className="flex items-center justify-between rounded-sm border border-status-success-border bg-status-success-bg px-3 py-2 text-xs text-status-success-text">
                <span>
                  Verified: <strong className="font-mono">{recipient.userCode}</strong> ({recipient.maskedName})
                </span>
                {recipient.isFirstTopup && feeMicros > 0n ? (
                  <span className="font-semibold tabular-nums">
                    First-topup fee applies
                  </span>
                ) : null}
              </div>
            ) : null}

            <Input
              label={planType === 'investment' ? 'Package Amount (USD, step $100)' : 'Zero Plan Amount (USD)'}
              type="number"
              min={planType === 'investment' ? '100' : '0'}
              step={planType === 'investment' ? '100' : '1'}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={isImpersonating || submitting}
              className="tabular-nums"
              hint={
                planType === 'investment'
                  ? 'Minimum $100.00, strict $100.00 increments.'
                  : 'Server validates Zero plan rules and first-topup activation fee.'
              }
            />
          </div>

          <SettingsRow
            label="Package Principal"
            right={<span className="text-[13px] font-medium tabular-nums text-foreground">{formatMicrosToUsd2(amountMicros)}</span>}
          />
          <SettingsRow
            label="First-Topup Activation Fee"
            description="Applies only if beneficiary is activating for the first time and fee is enabled."
            right={<span className="text-[13px] tabular-nums text-foreground-secondary">{formatMicrosToUsd2(feeMicros)}</span>}
          />
          <SettingsRow
            label="Total Fund Wallet Debit"
            right={
              <span
                className="text-sm font-semibold tabular-nums text-brand"
                title={formatMicrosToExact6(totalDebitMicros)}
              >
                {formatMicrosToUsd2(totalDebitMicros)}
              </span>
            }
          />
        </SettingsGroup>

        <div className="flex justify-end">
          <Button type="submit" variant="primary" loading={submitting} disabled={isImpersonating}>
            Confirm Activation
          </Button>
        </div>
      </form>
    </div>
  );
}
