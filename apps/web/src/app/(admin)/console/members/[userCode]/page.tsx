'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Eye,
  KeyRound,
  MessageSquare,
  Pencil,
  Save,
  XCircle,
} from 'lucide-react';
import {
  Button,
  Input,
  Modal,
  MonospaceField,
  PageHeader,
  SectionHeader,
  SettingsGroup,
  SettingsRow,
  Skeleton,
  StatusChip,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import { mapAdminStatusTone } from '../../_lib/admin-helpers';

interface KycDocumentRecord {
  docType: 'pan' | 'aadhar_front' | 'aadhar_back';
  label: string;
  status: string;
  previewUrl: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
}

interface MemberDetailResponse {
  userCode: string;
  fullName: string;
  sponsorCode: string | null;
  gender: string;
  email: string;
  mobileNo: string;
  addressLine1: string;
  addressLine2: string;
  country: string;
  state: string;
  district: string;
  city: string;
  pinCode: string;
  joinedAt: string;
  activationDate: string | null;
  rank: string;
  status: string;
  totalTopup: string;
  profileState: string;
  wallet: {
    accountName: string;
    accountNo: string;
    bank: string;
    ifsc: string;
    upiId: string;
    btcWallet: string;
    trxWallet: string;
    xrpWallet: string;
    bnbWallet: string;
  };
  kycDocuments: KycDocumentRecord[];
}

export default function AdminMemberCrmPage() {
  const params = useParams<{ userCode: string }>();
  const userCode = decodeURIComponent(params.userCode);
  const { toast } = useToast();

  const [member, setMember] = useState<MemberDetailResponse | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [blocking, setBlocking] = useState(false);

  // Activation Code Modal (Path B)
  const [activationModalOpen, setActivationModalOpen] = useState(false);
  const [activationReason, setActivationReason] = useState('');
  const [activationTicket, setActivationTicket] = useState('');
  const [activationTotp, setActivationTotp] = useState('');
  const [issuingCode, setIssuingCode] = useState(false);
  const [issuedCode, setIssuedCode] = useState<string | null>(null);

  // Impersonation Modal (Login as User)
  const [impModalOpen, setImpModalOpen] = useState(false);
  const [impReason, setImpReason] = useState('');
  const [impTotp, setImpTotp] = useState('');
  const [startingImp, setStartingImp] = useState(false);

  // KYC review
  const [kycRemarks, setKycRemarks] = useState<Record<string, string>>({});
  const [kycBusy, setKycBusy] = useState<string | null>(null);

  const loadMember = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<MemberDetailResponse>(
        `/api/v1/admin/members/${encodeURIComponent(userCode)}`,
      );
      setMember(res);
      setForm({
        fullName: res.fullName || '',
        gender: res.gender || '',
        email: res.email || '',
        mobileNo: res.mobileNo || '',
        addressLine1: res.addressLine1 || '',
        addressLine2: res.addressLine2 || '',
        country: res.country || '',
        state: res.state || '',
        district: res.district || '',
        city: res.city || '',
        pinCode: res.pinCode || '',
        rank: res.rank || '',
      });
    } catch (err) {
      toast({
        title: 'Failed to load member profile',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [toast, userCode]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadMember();
    });
  }, [loadMember]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch(`/api/v1/admin/members/${encodeURIComponent(userCode)}`, {
        method: 'PATCH',
        json: {
          full_name: form.fullName?.trim() || undefined,
          email: form.email?.trim() || undefined,
          phone: form.mobileNo?.trim() || undefined,
          rank_name: form.rank?.trim() || undefined,
          profile_json: {
            gender: form.gender || '',
            addressLine1: form.addressLine1 || '',
            addressLine2: form.addressLine2 || '',
            country: form.country || '',
            state: form.state || '',
            district: form.district || '',
            city: form.city || '',
            pinCode: form.pinCode || '',
          },
        },
      });
      toast({ title: 'Profile saved', tone: 'success' });
      setEditing(false);
      await loadMember();
    } catch (err) {
      toast({
        title: 'Profile update failed',
        description: err instanceof Error ? err.message : 'Unable to save changes.',
        tone: 'danger',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleBlock = async () => {
    if (!member) return;
    const isBlockedNow =
      member.status.toLowerCase() === 'blocked' || member.status.toLowerCase() === 'suspended';
    setBlocking(true);
    try {
      await apiFetch(`/api/v1/admin/members/${encodeURIComponent(userCode)}`, {
        method: 'PATCH',
        json: { status: isBlockedNow ? 'active' : 'suspended' },
      });
      toast({
        title: isBlocked ? 'Member unblocked' : 'Member blocked',
        tone: isBlocked ? 'success' : 'warning',
      });
      await loadMember();
    } catch (err) {
      toast({
        title: 'Status update failed',
        description: err instanceof Error ? err.message : 'Unable to update status.',
        tone: 'danger',
      });
    } finally {
      setBlocking(false);
    }
  };

  const handleIssueActivationCode = async (e: FormEvent) => {
    e.preventDefault();
    if (activationReason.trim().length < 5 || !/^\d{6}$/.test(activationTotp.trim())) {
      toast({ title: 'Reason (min 5 characters) and 6-digit TOTP required', tone: 'warning' });
      return;
    }
    setIssuingCode(true);
    setIssuedCode(null);
    try {
      const res = await apiFetch<{ activationCode: string; expiresAt: string }>(
        `/api/v1/admin/members/${encodeURIComponent(userCode)}/activation-code`,
        {
          method: 'POST',
          json: {
            reason: activationReason.trim(),
            ticket_ref: activationTicket.trim() || undefined,
            totp_code: activationTotp.trim(),
          },
        },
      );
      setIssuedCode(res.activationCode);
      toast({
        title: '24h activation code issued',
        description: `Expires ${formatDateTime(res.expiresAt)}. Share strictly through verified support channel.`,
        tone: 'success',
      });
    } catch (err) {
      toast({
        title: 'Failed to issue code',
        description: err instanceof Error ? err.message : 'Check TOTP and reason.',
        tone: 'danger',
      });
    } finally {
      setIssuingCode(false);
    }
  };

  const handleStartImpersonation = async (e: FormEvent) => {
    e.preventDefault();
    if (!impReason.trim() || !/^\d{6}$/.test(impTotp.trim())) {
      toast({ title: 'Reason and 6-digit TOTP required', tone: 'warning' });
      return;
    }
    setStartingImp(true);
    try {
      const res = await apiFetch<{ redirectUrl?: string; handoffUrl?: string; code?: string; portalOrigin?: string }>(
        `/api/v1/admin/members/${encodeURIComponent(userCode)}/impersonate`,
        {
          method: 'POST',
          json: {
            reason: impReason.trim(),
            totp_code: impTotp.trim(),
          },
        },
      );
      // Handoff code MUST travel exclusively in the URL #fragment (never query string).
      const targetUrl =
        res.redirectUrl ||
        res.handoffUrl ||
        `${res.portalOrigin || ''}/impersonate#code=${encodeURIComponent(res.code || '')}`;
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
      toast({
        title: 'Read-only impersonation opened',
        description: 'New tab launched using single-use fragment handoff (max 15 minutes).',
        tone: 'info',
      });
      setImpModalOpen(false);
      setImpReason('');
      setImpTotp('');
    } catch (err) {
      toast({
        title: 'Impersonation failed',
        description: err instanceof Error ? err.message : 'Check permissions and TOTP.',
        tone: 'danger',
      });
    } finally {
      setStartingImp(false);
    }
  };

  const handleKycDecision = async (docType: 'pan' | 'aadhar_front' | 'aadhar_back', decision: 'approved' | 'rejected') => {
    setKycBusy(`${docType}:${decision}`);
    try {
      await apiFetch(
        `/api/v1/admin/members/${encodeURIComponent(userCode)}/kyc/${encodeURIComponent(docType)}`,
        {
          method: 'POST',
          json: {
            decision,
            review_note: (kycRemarks[docType] || '').trim() || undefined,
          },
        },
      );
      toast({
        title: `${docType.replace('_', ' ').toUpperCase()} ${decision}`,
        tone: decision === 'approved' ? 'success' : 'warning',
      });
      await loadMember();
    } catch (err) {
      toast({
        title: 'KYC decision failed',
        description: err instanceof Error ? err.message : 'Unable to save review.',
        tone: 'danger',
      });
    } finally {
      setKycBusy(null);
    }
  };

  if (loading && !member) {
    return (
      <div className="mx-auto max-w-[1440px] space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!member) {
    return (
      <div className="mx-auto max-w-[1440px] space-y-4">
        <PageHeader title={`Member ${userCode}`} subtitle="Profile could not be loaded." />
        <Link href="/console/members">
          <Button variant="secondary" size="sm">
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            Back to Directory
          </Button>
        </Link>
      </div>
    );
  }

  const isBlocked =
    member.status.toLowerCase() === 'blocked' || member.status.toLowerCase() === 'suspended';

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title={`${member.fullName} (${member.userCode})`}
        subtitle={`Joined ${formatDateTime(member.joinedAt)} · Rank: ${member.rank || 'New Member'} · Total Topup: ${formatUsd(member.totalTopup)}`}
        onRefresh={loadMember}
        refreshing={loading}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip status={member.status} tone={mapAdminStatusTone(member.status)} />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setEditing((prev) => !prev)}
            >
              <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              {editing ? 'Cancel Edit' : 'Open All Fields'}
            </Button>
            <Button
              variant={isBlocked ? 'secondary' : 'danger'}
              size="sm"
              loading={blocking}
              onClick={handleToggleBlock}
            >
              <Ban className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              {isBlocked ? 'Unblock' : 'Block User'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setIssuedCode(null);
                setActivationModalOpen(true);
              }}
            >
              <KeyRound className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              Issue Activation Code
            </Button>
            <Button variant="primary" size="sm" onClick={() => setImpModalOpen(true)}>
              <Eye className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              Login as User
            </Button>
          </div>
        }
      />

      {/* Quick Cross-Links */}
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-border-default bg-surface-1 p-3">
        <Link href={`/console/support?user=${encodeURIComponent(member.userCode)}`}>
          <Button variant="secondary" size="sm">
            <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            Support Chat
          </Button>
        </Link>
        <Link href={`/console/commissions/roi?username=${encodeURIComponent(member.userCode)}`}>
          <Button variant="ghost" size="sm">ROI Income</Button>
        </Link>
        <Link href={`/console/commissions/level?to_username=${encodeURIComponent(member.userCode)}`}>
          <Button variant="ghost" size="sm">Level Income</Button>
        </Link>
        <Link href={`/console/commissions/salary?to_username=${encodeURIComponent(member.userCode)}`}>
          <Button variant="ghost" size="sm">Salary Income</Button>
        </Link>
        <span className="ml-auto font-mono text-xs tabular-nums text-foreground-tertiary">
          Exact topup: {formatExact6(member.totalTopup)} USDT
        </span>
      </div>

      {/* Profile Form / View */}
      <form onSubmit={handleSaveProfile} className="space-y-2">
        <SectionHeader
          title="Member Profile Details"
          action={
            editing ? (
              <Button type="submit" variant="primary" size="sm" loading={saving}>
                <Save className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                Save Changes
              </Button>
            ) : undefined
          }
        />
        <SettingsGroup>
          <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { key: 'fullName', label: 'Member Name' },
              { key: 'email', label: 'Email' },
              { key: 'mobileNo', label: 'Mobile No.' },
              { key: 'gender', label: 'Gender' },
              { key: 'rank', label: 'Rank' },
              { key: 'addressLine1', label: 'Address Line 1' },
              { key: 'addressLine2', label: 'Address Line 2' },
              { key: 'country', label: 'Country' },
              { key: 'state', label: 'State' },
              { key: 'district', label: 'District' },
              { key: 'city', label: 'City' },
              { key: 'pinCode', label: 'PIN Code' },
            ].map((field) => (
              <Input
                key={field.key}
                label={field.label}
                value={form[field.key] ?? ''}
                disabled={!editing || saving}
                onChange={(e) => setForm((prev) => ({ ...prev, [field.key]: e.target.value }))}
              />
            ))}
          </div>
          <SettingsRow
            label="User ID / Sponsor ID"
            right={
              <div className="flex flex-wrap items-center gap-3">
                <MonospaceField value={member.userCode} copyable={true} />
                {member.sponsorCode ? (
                  <Link
                    href={`/console/members/${encodeURIComponent(member.sponsorCode)}`}
                    className="font-mono text-xs text-brand hover:underline"
                  >
                    Sponsor: {member.sponsorCode}
                  </Link>
                ) : null}
              </div>
            }
          />
          <SettingsRow
            label="Activation Date"
            right={
              <span className="text-xs tabular-nums text-foreground-secondary">
                {member.activationDate ? formatDateTime(member.activationDate) : 'Inactive'}
              </span>
            }
          />
        </SettingsGroup>
      </form>

      {/* Bank / Wallet Card */}
      <div className="space-y-2">
        <SectionHeader title="Bank & Crypto Wallet Bindings" />
        <SettingsGroup>
          <SettingsRow label="Account Name" right={<span className="text-[13px] text-foreground">{member.wallet.accountName || '—'}</span>} />
          <SettingsRow label="Account No. / IFSC" stackOnMobile={true} right={<span className="font-mono text-xs break-all tabular-nums text-foreground">{member.wallet.accountNo || '—'} {member.wallet.ifsc ? `· ${member.wallet.ifsc}` : ''}</span>} />
          <SettingsRow label="Bank / UPI ID" stackOnMobile={true} right={<span className="text-[13px] break-all text-foreground">{member.wallet.bank || '—'} {member.wallet.upiId ? `· ${member.wallet.upiId}` : ''}</span>} />
          <SettingsRow label="BNB / BEP20 Wallet" stackOnMobile={true} right={member.wallet.bnbWallet ? <MonospaceField value={member.wallet.bnbWallet} copyable={true} /> : <span className="text-xs text-foreground-tertiary">Not bound</span>} />
          <SettingsRow label="BTC / TRX / XRP" stackOnMobile={true} right={<span className="font-mono text-xs break-all text-foreground-tertiary">{member.wallet.btcWallet || '—'} / {member.wallet.trxWallet || '—'} / {member.wallet.xrpWallet || '—'}</span>} />
        </SettingsGroup>
      </div>

      {/* Admin-Only Per-Document KYC Review (PAN / Aadhar Front / Aadhar Back) */}
      <div className="space-y-2">
        <SectionHeader
          title="KYC Document Review (Admin Only)"
          description="Legacy compliance review panel. Member-side KYC upload UI is disabled per locked product scope."
        />
        <div className="grid gap-4 md:grid-cols-3">
          {member.kycDocuments.map((doc) => {
            const approved = doc.status.toLowerCase() === 'approved';
            return (
              <div key={doc.docType} className="space-y-3 rounded-md border border-border-default bg-surface-1 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-foreground">{doc.label}</span>
                  <StatusChip status={doc.status} tone={mapAdminStatusTone(doc.status)} />
                </div>

                {doc.previewUrl ? (
                  <a
                    href={doc.previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block rounded-sm border border-border-subtle bg-surface-2 px-3 py-2 text-center text-xs font-medium text-brand hover:bg-hover"
                  >
                    Open Authenticated Document
                  </a>
                ) : (
                  <div className="rounded-sm border border-border-subtle bg-surface-2 px-3 py-4 text-center text-xs text-foreground-tertiary">
                    No document uploaded
                  </div>
                )}

                <Input
                  label="Review Note"
                  placeholder="Optional remark"
                  value={kycRemarks[doc.docType] ?? doc.reviewNote ?? ''}
                  onChange={(e) => setKycRemarks((prev) => ({ ...prev, [doc.docType]: e.target.value }))}
                />

                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={approved || !doc.previewUrl}
                    loading={kycBusy === `${doc.docType}:approved`}
                    onClick={() => handleKycDecision(doc.docType, 'approved')}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-status-success-text" strokeWidth={1.5} aria-hidden="true" />
                    Approve
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={!doc.previewUrl}
                    loading={kycBusy === `${doc.docType}:rejected`}
                    onClick={() => handleKycDecision(doc.docType, 'rejected')}
                  >
                    <XCircle className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    Reject
                  </Button>
                </div>
                {doc.reviewedAt ? (
                  <p className="text-[11px] tabular-nums text-foreground-tertiary">
                    Reviewed {formatDateTime(doc.reviewedAt)}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {/* Issue 24h One-Time Activation Code Modal */}
      <Modal
        open={activationModalOpen}
        onClose={() => setActivationModalOpen(false)}
        title="Issue 24h One-Time Activation Code"
        description={`For Path B legacy password setup on ${member.userCode}. Invalidates any prior unused code.`}
      >
        {issuedCode ? (
          <div className="space-y-4">
            <p className="text-xs text-foreground-secondary">
              Copy this code now. It is stored solely as an HMAC-SHA256 digest and will not be displayed again.
            </p>
            <MonospaceField label="One-Time Activation Code (24h TTL)" value={issuedCode} copyable={true} />
            <div className="flex justify-end">
              <Button variant="primary" size="sm" onClick={() => setActivationModalOpen(false)}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleIssueActivationCode} className="space-y-4">
            <Input
              label="Reason"
              placeholder="Duplicate email quarantine / off-band ID verified"
              value={activationReason}
              onChange={(e) => setActivationReason(e.target.value)}
              required
            />
            <Input
              label="Support Ticket Reference"
              placeholder="TKT-..."
              value={activationTicket}
              onChange={(e) => setActivationTicket(e.target.value)}
            />
            <Input
              label="Step-Up TOTP Code"
              inputMode="numeric"
              maxLength={6}
              placeholder="6-digit TOTP"
              value={activationTotp}
              onChange={(e) => setActivationTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="font-mono tabular-nums"
              required
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" type="button" size="sm" onClick={() => setActivationModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" size="sm" loading={issuingCode}>
                Generate Code
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Read-Only Impersonation Modal */}
      <Modal
        open={impModalOpen}
        onClose={() => setImpModalOpen(false)}
        title={`Login as ${member.userCode} (Read-Only)`}
        description="Launches a 15-minute non-renewable read-only session via single-use #code= fragment handoff. All mutations return 403."
      >
        <form onSubmit={handleStartImpersonation} className="space-y-4">
          <Input
            label="Audit Reason / Ticket Reference"
            placeholder="Investigating missing ROI ticket #..."
            value={impReason}
            onChange={(e) => setImpReason(e.target.value)}
            required
          />
          <Input
            label="Fresh 6-Digit TOTP Code"
            inputMode="numeric"
            maxLength={6}
            placeholder="000000"
            value={impTotp}
            onChange={(e) => setImpTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            className="font-mono tabular-nums"
            required
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" size="sm" onClick={() => setImpModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" size="sm" loading={startingImp}>
              Launch Read-Only Tab
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
