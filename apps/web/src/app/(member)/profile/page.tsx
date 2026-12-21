'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Button,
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
import { mapStatusTone } from '../_lib/member-helpers';

interface MemberProfileResponse {
  memberCode: string;
  fullName: string;
  email: string;
  mobileNo: string;
  status: string;
  joinedAt: string;
  activationDate: string | null;
  sponsorCode: string | null;
  sponsorName: string | null;
  payoutAddress: string | null;
}

export default function MemberProfilePage() {
  const { toast } = useToast();
  const [profile, setProfile] = useState<MemberProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<MemberProfileResponse>('/api/v1/member/profile');
      setProfile(data);
    } catch (err) {
      toast({
        title: 'Unable to load profile',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadProfile();
    });
  }, [loadProfile]);

  return (
    <div className="mx-auto max-w-[624px] space-y-6">
      <PageHeader
        title="Member Profile"
        subtitle="Read-only account identity, sponsor lineage, and bound settlement wallet."
        onRefresh={loadProfile}
        refreshing={loading}
      />

      {loading && !profile ? (
        <div className="space-y-2 rounded-md border border-border-default bg-surface-1 p-4">
          {Array.from({ length: 9 }).map((_, idx) => (
            <Skeleton key={idx} className="h-10 w-full" />
          ))}
        </div>
      ) : profile ? (
        <>
          <div className="space-y-2">
            <SectionHeader title="Account Identity" description="Contact updates require verified support review." />
            <SettingsGroup>
              <SettingsRow
                label="Name"
                right={<span className="text-[13px] font-medium text-foreground">{profile.fullName}</span>}
              />
              <SettingsRow
                label="User ID"
                right={<MonospaceField value={profile.memberCode} copyable={true} />}
              />
              <SettingsRow
                label="Status"
                right={<StatusChip status={profile.status} tone={mapStatusTone(profile.status)} />}
              />
              <SettingsRow
                label="Joining Date"
                right={<span className="text-[13px] tabular-nums text-foreground-secondary">{formatDateTime(profile.joinedAt)}</span>}
              />
              <SettingsRow
                label="Activation Date"
                right={
                  <span className="text-[13px] tabular-nums text-foreground-secondary">
                    {profile.activationDate ? formatDateTime(profile.activationDate) : 'Not yet activated'}
                  </span>
                }
              />
              <SettingsRow
                label="Email"
                right={<span className="text-[13px] text-foreground">{profile.email}</span>}
              />
              <SettingsRow
                label="Mobile"
                right={<span className="text-[13px] tabular-nums text-foreground">{profile.mobileNo || '—'}</span>}
              />
            </SettingsGroup>
          </div>

          <div className="space-y-2">
            <SectionHeader title="Sponsor & Settlement" />
            <SettingsGroup>
              <SettingsRow
                label="Sponsor ID"
                right={
                  profile.sponsorCode ? (
                    <MonospaceField value={profile.sponsorCode} copyable={true} />
                  ) : (
                    <span className="text-[13px] text-foreground-tertiary">—</span>
                  )
                }
              />
              <SettingsRow
                label="Sponsor Name"
                right={<span className="text-[13px] text-foreground">{profile.sponsorName || '—'}</span>}
              />
              <SettingsRow
                label="USDT BEP20"
                description="Bound BNB Smart Chain withdrawal destination."
                right={
                  profile.payoutAddress ? (
                    <MonospaceField value={profile.payoutAddress} copyable={true} />
                  ) : (
                    <Link href="/settings/wallet">
                      <Button variant="secondary" size="sm">Bind Wallet</Button>
                    </Link>
                  )
                }
              />
            </SettingsGroup>
          </div>
        </>
      ) : null}
    </div>
  );
}
