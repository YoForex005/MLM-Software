'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Save } from 'lucide-react';
import {
  Button,
  FileDropzone,
  Input,
  PageHeader,
  SectionHeader,
  SettingsGroup,
  SettingsRow,
  Skeleton,
  StatusChip,
  ToggleSwitch,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { useToast } from '@/lib/toast-context';

interface PopupConfig {
  id: string;
  title: string;
  imageUrl: string | null;
  enabled: boolean;
  updatedAt: string;
}

const MAX_POPUP_BYTES = 2 * 1024 * 1024;

export default function AdminDashboardPopupPage() {
  const { toast } = useToast();
  const [config, setConfig] = useState<PopupConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);

  const loadPopup = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<PopupConfig>('/api/v1/admin/popups');
      setConfig(res);
      setTitle(res.title || '');
      setEnabled(Boolean(res.enabled));
    } catch (err) {
      toast({
        title: 'Failed to load popup config',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadPopup();
    });
  }, [loadPopup]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFileError(undefined);
    if (file && file.size > MAX_POPUP_BYTES) {
      setFileError('Popup artwork exceeds 2 MB limit.');
      return;
    }

    const body = new FormData();
    body.append('title', title.trim());
    body.append('enabled', String(enabled));
    if (file) {
      body.append('popup_image', file);
    }

    setSaving(true);
    try {
      await apiFetch('/api/v1/admin/popups', {
        method: 'POST',
        body,
      });
      toast({
        title: 'Dashboard popup saved',
        description: enabled
          ? 'Popup is now visible on the Member Dashboard (sharp re-encoded to 600×450).'
          : 'Popup is hidden from members.',
        tone: 'success',
      });
      setFile(null);
      await loadPopup();
    } catch (err) {
      toast({
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Unable to save popup.',
        tone: 'danger',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-[720px] space-y-6">
      <PageHeader
        title="Dashboard Popup Manager"
        subtitle="Upload dismissible Member Dashboard artwork (JPG/PNG/WEBP, max 2 MB, server re-encoded to 600×450px)."
        onRefresh={loadPopup}
        refreshing={loading}
      />

      {loading && !config ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <form onSubmit={handleSave} className="space-y-6">
          <div className="space-y-2">
            <SectionHeader title="Visibility & Metadata" />
            <SettingsGroup>
              <SettingsRow
                label="Popup Visibility"
                description={enabled ? 'On / Show on Member Dashboard' : 'Off / Hide from Member Dashboard'}
                right={
                  <div className="flex items-center gap-3">
                    <StatusChip status={enabled ? 'On / Show' : 'Off / Hide'} tone={enabled ? 'success' : 'neutral'} />
                    <ToggleSwitch
                      label="Toggle dashboard popup visibility"
                      checked={enabled}
                      onChange={setEnabled}
                    />
                  </div>
                }
              />
              {config?.updatedAt ? (
                <SettingsRow
                  label="Last Updated"
                  right={<span className="text-xs tabular-nums text-foreground-secondary">{formatDateTime(config.updatedAt)}</span>}
                />
              ) : null}
              <div className="space-y-4 p-4">
                <Input
                  label="Popup Title"
                  placeholder="Monthly Closing Update"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
                <FileDropzone
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  maxBytes={MAX_POPUP_BYTES}
                  helperText="Accepted: JPG, PNG, WEBP · Max 2 MB · Target dimensions 600×450px (EXIF stripped)."
                  file={file}
                  onFileChange={(f) => {
                    setFile(f);
                    setFileError(undefined);
                  }}
                  error={fileError}
                />
                <div className="flex justify-end">
                  <Button type="submit" variant="primary" loading={saving}>
                    <Save className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    Save Popup
                  </Button>
                </div>
              </div>
            </SettingsGroup>
          </div>

          {config?.imageUrl ? (
            <div className="space-y-2">
              <SectionHeader title="Current Live Preview (600×450)" />
              <SettingsGroup className="p-4">
                <div className="mx-auto max-w-[600px] overflow-hidden rounded-md border border-border-default bg-surface-2">
                  <img
                    src={config.imageUrl}
                    alt={config.title || 'Current dashboard popup preview'}
                    width={600}
                    height={450}
                    className="aspect-[4/3] w-full object-cover"
                  />
                </div>
              </SettingsGroup>
            </div>
          ) : null}
        </form>
      )}
    </div>
  );
}
