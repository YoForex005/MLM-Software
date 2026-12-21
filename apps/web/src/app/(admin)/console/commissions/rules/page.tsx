'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, Play, Plus, Save, Search, Trash2 } from 'lucide-react';
import {
  Button,
  Input,
  PageHeader,
  SectionHeader,
  Select,
  SettingsGroup,
  SettingsRow,
  Skeleton,
  ToggleSwitch,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';

interface LevelRateRule {
  planId?: string;
  levelDepth: number;
  ratePct: string;
  minDirectRequired: number;
  isActive: boolean;
}

interface SalarySlabRule {
  slabCode: string;
  targetBusiness: string;
  weakMinPct: string;
  strongCapPct: string;
  monthlyRewardPct: string;
  monthlyRewardAmount: string;
  isActive: boolean;
}

interface CommissionRulesPayload {
  monthlyRoiPct: string;
  roiClosingDay: number;
  compoundingWindowDays: number;
  investmentPlanEnabled: boolean;
  zeroPlanEnabled: boolean;
  activationFeeAmount: string;
  earningCapMultiplier: string;
  withdrawalFeePct: string;
  plans?: Array<{ id: string; plan_type: string; status?: string }>;
  levelRules: LevelRateRule[];
  salarySlabs: SalarySlabRule[];
}

function parsePercentToBps(raw: string): number | null {
  const cleaned = raw.trim();
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const [intPart = '0', fracPart = ''] = cleaned.split('.');
  const trimmedFrac = fracPart.replace(/0+$/, '');
  if (trimmedFrac.length > 2) return null;
  const bps = BigInt(intPart) * 100n + BigInt(trimmedFrac.padEnd(2, '0'));
  if (bps < 0n || bps > 10000n) return null;
  return Number(bps);
}

interface RunPreviewResult {
  jobType: string;
  eligibleCount: number;
  totalEstimatedPayout: string;
  notes?: string;
}

export default function AdminCommissionRulesPage() {
  const { toast } = useToast();
  const [rules, setRules] = useState<CommissionRulesPayload | null>(null);
  const [initialSlabs, setInitialSlabs] = useState<SalarySlabRule[]>([]);
  const [removedSlabs, setRemovedSlabs] = useState<SalarySlabRule[]>([]);
  const [saveError, setSaveError] = useState<string | undefined>(undefined);
  const [totpCode, setTotpCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [runType, setRunType] = useState<'roi' | 'salary' | 'rollup'>('roi');
  const [periodMonth, setPeriodMonth] = useState(new Date().toISOString().slice(0, 7));
  const [preview, setPreview] = useState<RunPreviewResult | null>(null);
  const [runningPreview, setRunningPreview] = useState(false);
  const [runningLive, setRunningLive] = useState(false);

  const loadRules = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<CommissionRulesPayload>('/api/v1/admin/commissions/rules');
      setRules(res);
      setInitialSlabs(res.salarySlabs);
      setRemovedSlabs([]);
      setSaveError(undefined);
    } catch (err) {
      toast({
        title: 'Failed to load commission rules',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadRules();
    });
  }, [loadRules]);

  const handleSaveRules = async (e: FormEvent) => {
    e.preventDefault();
    if (!rules) return;
    setSaveError(undefined);

    const roiBps = parsePercentToBps(rules.monthlyRoiPct);
    if (roiBps === null) {
      setSaveError('Monthly ROI Rate must be between 0% and 100% with at most 2 decimal places.');
      return;
    }

    const trimmedTotp = totpCode.trim();
    if (trimmedTotp.length > 0 && !/^\d{6}$/.test(trimmedTotp)) {
      setSaveError('Enter a valid 6-digit authenticator TOTP code.');
      return;
    }

    setSaving(true);
    try {
      const invPlan = rules.plans?.find((p) => p.plan_type === 'investment');
      const zeroPlan = rules.plans?.find((p) => p.plan_type === 'zero');
      const plansPayload: Array<Record<string, unknown>> = [];
      if (invPlan) {
        plansPayload.push({
          id: invPlan.id,
          status: rules.investmentPlanEnabled ? 'active' : 'inactive',
          yield_rate_bps: roiBps,
          closing_day: rules.roiClosingDay,
          capping_multiplier: Number(rules.earningCapMultiplier),
          activation_fee_amount: Number(rules.activationFeeAmount),
        });
      }
      if (zeroPlan) {
        plansPayload.push({
          id: zeroPlan.id,
          status: rules.zeroPlanEnabled ? 'active' : 'inactive',
        });
      }

      const levelRulesPayload = invPlan
        ? rules.levelRules.map((lr) => ({
            plan_id: lr.planId ?? invPlan.id,
            level_depth: lr.levelDepth,
            rate_pct: Number(lr.ratePct),
            min_direct_required: Number(lr.minDirectRequired),
            is_active: lr.isActive,
          }))
        : undefined;

      const activeSlabCodes = new Set(rules.salarySlabs.map((s) => s.slabCode.trim()));
      const deactivatedSlabs = removedSlabs
        .filter((s) => !activeSlabCodes.has(s.slabCode.trim()))
        .map((s) => ({ ...s, isActive: false }));

      await apiFetch('/api/v1/admin/commissions/rules', {
        method: 'PUT',
        json: {
          ...(trimmedTotp ? { totp_code: trimmedTotp } : {}),
          settings: {
            roi_closing_day: rules.roiClosingDay,
            compounding_window_days: rules.compoundingWindowDays,
            activation_fee_amount: rules.activationFeeAmount,
            capping_multiplier: rules.earningCapMultiplier,
            default_withdrawal_fee_pct: rules.withdrawalFeePct,
          },
          plans: plansPayload.length > 0 ? plansPayload : undefined,
          level_rules: levelRulesPayload,
          salary_slabs: [...rules.salarySlabs, ...deactivatedSlabs].map((s) => ({
            slab_code: s.slabCode,
            target_business: Number(s.targetBusiness),
            power_cap_pct: Number(s.strongCapPct),
            weaker_min_pct: Number(s.weakMinPct),
            monthly_reward_pct: Number(s.monthlyRewardPct),
            monthly_reward_amount: Number(s.monthlyRewardAmount),
            is_active: s.isActive,
          })),
        },
      });
      toast({
        title: 'Commission rules submitted',
        description: 'Changes are persisted and audited under Maker-Checker governance.',
        tone: 'success',
      });
      setTotpCode('');
      await loadRules();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save commission rules.';
      setSaveError(msg);
      toast({
        title: 'Save failed',
        description: msg,
        tone: 'danger',
      });
    } finally {
      setSaving(false);
    }
  };

  const handlePreviewRun = async () => {
    setRunningPreview(true);
    setPreview(null);
    const apiRunType =
      runType === 'roi' ? 'roi_income' : runType === 'salary' ? 'salary_income' : 'leg_rollup';
    try {
      const res = await apiFetch<RunPreviewResult>('/api/v1/admin/commissions/run-preview', {
        method: 'POST',
        json: { run_type: apiRunType, period_month: `${periodMonth}-01` },
      });
      setPreview(res);
      toast({ title: 'Dry-run preview completed', tone: 'info' });
    } catch (err) {
      toast({
        title: 'Preview failed',
        description: err instanceof Error ? err.message : 'Unable to preview run.',
        tone: 'danger',
      });
    } finally {
      setRunningPreview(false);
    }
  };

  const handleExecuteRun = async () => {
    setRunningLive(true);
    const apiRunType =
      runType === 'roi' ? 'roi_income' : runType === 'salary' ? 'salary_income' : 'leg_rollup';
    try {
      await apiFetch('/api/v1/admin/commissions/run', {
        method: 'POST',
        json: { run_type: apiRunType, period_month: `${periodMonth}-01` },
      });
      toast({
        title: 'Commission run executed',
        description: `${runType.toUpperCase()} completed synchronously with idempotent run key.`,
        tone: 'success',
      });
      setPreview(null);
    } catch (err) {
      toast({
        title: 'Trigger failed',
        description: err instanceof Error ? err.message : 'Unable to start run.',
        tone: 'danger',
      });
    } finally {
      setRunningLive(false);
    }
  };

  if (loading && !rules) {
    return (
      <div className="mx-auto max-w-[1040px] space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (!rules) return null;

  return (
    <div className="mx-auto max-w-[1040px] space-y-6">
      <PageHeader
        title="Commission & Plan Rules"
        subtitle="Maker-Checker editable database rules for ROI, 5-day Compounding, Plans, Level Income (<=20), and 30:70 Salary slabs."
        onRefresh={loadRules}
        refreshing={loading}
      />

      <form onSubmit={handleSaveRules} className="space-y-6">
        {saveError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-sm border border-status-danger-border bg-status-danger-bg px-3 py-2.5 text-[12.5px] leading-[1.45] text-status-danger-text"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span>{saveError}</span>
          </div>
        ) : null}
        <div className="space-y-2">
          <SectionHeader title="Core Rates, Schedules & Fees" />
          <SettingsGroup>
            <SettingsRow
              label="Monthly ROI Rate (%)"
              description="Platform default: 7% monthly ROI"
              right={
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={rules.monthlyRoiPct}
                  onChange={(e) => setRules({ ...rules, monthlyRoiPct: e.target.value })}
                  className="w-28 text-right tabular-nums"
                />
              }
            />
            <SettingsRow
              label="ROI Closing Day (UTC)"
              description="Day of month when monthly ROI distributes (default: 11th at 00:00 UTC)."
              right={
                <Input
                  type="number"
                  min="1"
                  max="28"
                  value={String(rules.roiClosingDay)}
                  onChange={(e) =>
                    setRules({ ...rules, roiClosingDay: Number.parseInt(e.target.value || '11', 10) })
                  }
                  className="w-28 text-right tabular-nums"
                />
              }
            />
            <SettingsRow
              label="Compounding Window (Days)"
              description="Days post-ROI credit during which compounding is available (default: 5)."
              right={
                <Input
                  type="number"
                  min="1"
                  max="30"
                  value={String(rules.compoundingWindowDays)}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      compoundingWindowDays: Number.parseInt(e.target.value || '5', 10),
                    })
                  }
                  className="w-28 text-right tabular-nums"
                />
              }
            />
            <SettingsRow
              label="Investment Plan Enabled"
              right={
                <ToggleSwitch
                  label="Investment Plan Enabled"
                  checked={rules.investmentPlanEnabled}
                  onChange={(checked) => setRules({ ...rules, investmentPlanEnabled: checked })}
                />
              }
            />
            <SettingsRow
              label="Zero Plan Enabled"
              right={
                <ToggleSwitch
                  label="Zero Plan Enabled"
                  checked={rules.zeroPlanEnabled}
                  onChange={(checked) => setRules({ ...rules, zeroPlanEnabled: checked })}
                />
              }
            />
            <SettingsRow
              label="First-Topup Activation Fee (USD)"
              right={
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={rules.activationFeeAmount}
                  onChange={(e) => setRules({ ...rules, activationFeeAmount: e.target.value })}
                  className="w-28 text-right tabular-nums"
                />
              }
            />
            <SettingsRow
              label="Earning Cap Multiplier (×)"
              description="Enforced atomically inside subscriptions FOR UPDATE."
              right={
                <Input
                  type="number"
                  step="0.5"
                  min="1"
                  value={rules.earningCapMultiplier}
                  onChange={(e) => setRules({ ...rules, earningCapMultiplier: e.target.value })}
                  className="w-28 text-right tabular-nums"
                />
              }
            />
            <SettingsRow
              label="Withdrawal Fee (%)"
              description="Platform default: 0%."
              right={
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  max="50"
                  value={rules.withdrawalFeePct}
                  onChange={(e) => setRules({ ...rules, withdrawalFeePct: e.target.value })}
                  className="w-28 text-right tabular-nums"
                />
              }
            />
          </SettingsGroup>
        </div>

        {/* Level Income % Table */}
        <div className="space-y-2">
          <SectionHeader
            title="Level Income Percentages (Depth 1–20)"
            description="Bounded strictly to sponsor_closure depth <= 20."
            action={
              rules.levelRules.length < 20 &&
              Math.max(0, ...rules.levelRules.map((r) => r.levelDepth)) < 20 ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setRules({
                      ...rules,
                      levelRules: [
                        ...rules.levelRules,
                        {
                          levelDepth: Math.max(0, ...rules.levelRules.map((r) => r.levelDepth)) + 1,
                          ratePct: '0',
                          minDirectRequired: 0,
                          isActive: true,
                        },
                      ],
                    })
                  }
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  Add Level
                </Button>
              ) : undefined
            }
          />
          <SettingsGroup>
            <div className="overflow-x-auto p-4">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-border-default text-xs font-semibold text-foreground">
                    <th className="py-2 pr-4">Level</th>
                    <th className="py-2 pr-4">Rate (%)</th>
                    <th className="py-2 pr-4">Min Directs</th>
                    <th className="py-2 text-right">Active</th>
                  </tr>
                </thead>
                <tbody>
                  {rules.levelRules.map((lvl, idx) => (
                    <tr key={lvl.levelDepth} className="border-b border-border-subtle last:border-b-0">
                      <td className="py-2.5 pr-4 font-mono text-xs font-medium text-brand">
                        L{lvl.levelDepth}
                      </td>
                      <td className="py-2.5 pr-4">
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          aria-label={`Level ${lvl.levelDepth} rate percent`}
                          value={lvl.ratePct}
                          onChange={(e) => {
                            const next = [...rules.levelRules];
                            next[idx] = { ...lvl, ratePct: e.target.value };
                            setRules({ ...rules, levelRules: next });
                          }}
                          className="h-8 w-28 tabular-nums"
                        />
                      </td>
                      <td className="py-2.5 pr-4">
                        <Input
                          type="number"
                          min="0"
                          aria-label={`Level ${lvl.levelDepth} min directs`}
                          value={String(lvl.minDirectRequired)}
                          onChange={(e) => {
                            const next = [...rules.levelRules];
                            next[idx] = {
                              ...lvl,
                              minDirectRequired: Number.parseInt(e.target.value || '0', 10),
                            };
                            setRules({ ...rules, levelRules: next });
                          }}
                          className="h-8 w-24 tabular-nums"
                        />
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex justify-end">
                          <ToggleSwitch
                            label={`Toggle Level ${lvl.levelDepth}`}
                            checked={lvl.isActive}
                            onChange={(checked) => {
                              const next = [...rules.levelRules];
                              next[idx] = { ...lvl, isActive: checked };
                              setRules({ ...rules, levelRules: next });
                            }}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SettingsGroup>
        </div>

        {/* 30:70 Salary Slabs Editor */}
        <div className="space-y-2">
          <SectionHeader
            title="30:70 Salary Slabs"
            description="Platform defaults: $2,000 → $40/mo & $5,000 → $100/mo (2% monthly)."
            action={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  setRules({
                    ...rules,
                    salarySlabs: [
                      ...rules.salarySlabs,
                      {
                        slabCode: `SLAB_${rules.salarySlabs.length + 1}`,
                        targetBusiness: '10000',
                        weakMinPct: '30',
                        strongCapPct: '70',
                        monthlyRewardPct: '2',
                        monthlyRewardAmount: '200',
                        isActive: true,
                      },
                    ],
                  })
                }
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                Add Slab
              </Button>
            }
          />
          <SettingsGroup>
            <div className="overflow-x-auto p-4">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-border-default text-xs font-semibold text-foreground">
                    <th className="py-2 pr-3">Code</th>
                    <th className="py-2 pr-3">Target ($)</th>
                    <th className="py-2 pr-3">Weak / Strong %</th>
                    <th className="py-2 pr-3">Monthly ($)</th>
                    <th className="py-2 pr-3">Active</th>
                    <th className="py-2 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody>
                  {rules.salarySlabs.map((slab, idx) => (
                    <tr key={`${slab.slabCode}-${idx}`} className="border-b border-border-subtle last:border-b-0">
                      <td className="py-2.5 pr-3">
                        <Input
                          aria-label="Slab Code"
                          value={slab.slabCode}
                          onChange={(e) => {
                            const next = [...rules.salarySlabs];
                            next[idx] = { ...slab, slabCode: e.target.value };
                            setRules({ ...rules, salarySlabs: next });
                          }}
                          className="h-8 w-32 font-mono text-xs"
                        />
                      </td>
                      <td className="py-2.5 pr-3">
                        <Input
                          type="number"
                          aria-label="Target Business USD"
                          value={slab.targetBusiness}
                          onChange={(e) => {
                            const next = [...rules.salarySlabs];
                            next[idx] = { ...slab, targetBusiness: e.target.value };
                            setRules({ ...rules, salarySlabs: next });
                          }}
                          className="h-8 w-28 tabular-nums"
                        />
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="font-mono text-xs tabular-nums text-foreground-secondary">
                          {slab.weakMinPct}:{slab.strongCapPct}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <Input
                          type="number"
                          step="0.01"
                          aria-label="Monthly Reward USD"
                          value={slab.monthlyRewardAmount}
                          onChange={(e) => {
                            const next = [...rules.salarySlabs];
                            next[idx] = { ...slab, monthlyRewardAmount: e.target.value };
                            setRules({ ...rules, salarySlabs: next });
                          }}
                          className="h-8 w-28 tabular-nums"
                        />
                      </td>
                      <td className="py-2.5 pr-3">
                        <ToggleSwitch
                          label={`Toggle ${slab.slabCode}`}
                          checked={slab.isActive}
                          onChange={(checked) => {
                            const next = [...rules.salarySlabs];
                            next[idx] = { ...slab, isActive: checked };
                            setRules({ ...rules, salarySlabs: next });
                          }}
                        />
                      </td>
                      <td className="py-2.5 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Remove ${slab.slabCode}`}
                          onClick={() => {
                            const removed = rules.salarySlabs[idx];
                            const persisted = initialSlabs.find(
                              (s) => s.slabCode === removed?.slabCode,
                            );
                            if (persisted) {
                              setRemovedSlabs((prev) =>
                                prev.some((p) => p.slabCode === persisted.slabCode)
                                  ? prev
                                  : [...prev, { ...persisted, isActive: false }],
                              );
                            }
                            setRules({
                              ...rules,
                              salarySlabs: rules.salarySlabs.filter((_, i) => i !== idx),
                            });
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-status-danger-text" strokeWidth={1.5} />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {removedSlabs.length > 0 ? (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3 text-xs text-foreground-tertiary">
                  <span>
                    {removedSlabs.length} removed slab(s) will be deactivated on save.
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setRules({
                        ...rules,
                        salarySlabs: [...rules.salarySlabs, ...removedSlabs.map((s) => ({ ...s, isActive: true }))],
                      });
                      setRemovedSlabs([]);
                    }}
                  >
                    Undo removals
                  </Button>
                </div>
              ) : null}
            </div>
          </SettingsGroup>
        </div>

        <SettingsGroup>
          <div className="flex flex-wrap items-end justify-between gap-4 p-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-48">
                <Input
                  label="Admin Step-Up TOTP"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="000000"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="font-mono tabular-nums"
                />
              </div>
              <p className="pb-2 text-xs text-foreground-tertiary">
                6-digit authenticator code required when TOTP step-up is enforced.
              </p>
            </div>
            <Button type="submit" variant="primary" loading={saving}>
              <Save className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              Save Commission Rules
            </Button>
          </div>
        </SettingsGroup>
      </form>

      {/* Manual Preview & Trigger Controls */}
      <div className="space-y-2 pt-2">
        <SectionHeader
          title="Manual Preview & Run Triggers"
          description="Execute dry-run simulations before running idempotent commission batches."
        />
        <SettingsGroup>
          <div className="flex flex-wrap items-end gap-3 p-4">
            <div className="w-56">
              <Select
                id="run-job-type"
                label="Batch Job"
                value={runType}
                onChange={(e) => setRunType(e.target.value as 'roi' | 'salary' | 'rollup')}
              >
                <option value="roi">Monthly ROI Run</option>
                <option value="salary">Monthly 30:70 Salary Run</option>
                <option value="rollup">Leg Volume Rollup</option>
              </Select>
            </div>
            <Input
              type="month"
              label="Period Month (UTC)"
              value={periodMonth}
              onChange={(e) => setPeriodMonth(e.target.value)}
              className="w-44 font-mono"
            />
            <Button type="button" variant="secondary" loading={runningPreview} onClick={handlePreviewRun}>
              <Search className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              Dry-Run Preview
            </Button>
            <Button type="button" variant="primary" loading={runningLive} onClick={handleExecuteRun}>
              <Play className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              Run {runType.toUpperCase()}
            </Button>
          </div>

          {preview ? (
            <div className="border-t border-border-subtle bg-surface-2 px-4 py-3 text-xs text-foreground-secondary">
              <span className="font-semibold text-foreground">Preview ({preview.jobType.toUpperCase()}):</span>{' '}
              Eligible records:{' '}
              <strong className="tabular-nums text-foreground">{preview.eligibleCount}</strong> · Estimated payout:{' '}
              <strong className="tabular-nums text-brand">{formatUsd(preview.totalEstimatedPayout)}</strong>
              {preview.notes ? ` · ${preview.notes}` : ''}
            </div>
          ) : null}
        </SettingsGroup>
      </div>
    </div>
  );
}
