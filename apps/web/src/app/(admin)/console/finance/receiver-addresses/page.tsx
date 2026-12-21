'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertCircle, Plus } from 'lucide-react';
import {
  Button,
  DataTable,
  Input,
  MonospaceField,
  PageHeader,
  SectionHeader,
  SettingsGroup,
  SettingsRow,
  StatusChip,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import { isValidBep20Address } from '../../_lib/admin-helpers';

interface ReceiverAddressRow {
  id: string;
  ticker: string;
  network: string;
  address: string;
  note: string | null;
  isActive: boolean;
  addedBy: string;
  createdAt: string;
}

export default function AdminReceiverAddressesPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<ReceiverAddressRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [ticker, setTicker] = useState('USDT');
  const network = 'BSC (BEP20 · Chain 56)';
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ items: ReceiverAddressRow[] }>(
        '/api/v1/admin/finance/receiver-addresses',
      );
      setRows(res.items);
    } catch (err) {
      toast({
        title: 'Failed to load receiver addresses',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  const activeAddress = rows.find((r) => r.isActive) ?? null;

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    if (!isValidBep20Address(address)) {
      setError('Enter a valid 0x BEP20 address (40 hex characters).');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/v1/admin/finance/receiver-addresses', {
        method: 'POST',
        json: {
          token: ticker.trim().toUpperCase() || 'USDT',
          address: address.trim(),
          label: note.trim() || undefined,
        },
      });
      toast({
        title: 'Receiver address recorded',
        description: 'Rotation logged in audit trail (Maker-Checker / P0 alert rules apply).',
        tone: 'success',
      });
      setAddress('');
      setNote('');
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to add address.';
      setError(msg);
      toast({ title: 'Update failed', description: msg, tone: 'danger' });
    } finally {
      setSubmitting(false);
    }
  };

  const columns = useMemo<ColumnDef<ReceiverAddressRow, unknown>[]>(
    () => [
      {
        accessorKey: 'createdAt',
        header: 'Added On',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        accessorKey: 'ticker',
        header: 'Ticker / Network',
        cell: ({ row }) => (
          <span className="text-foreground">
            {row.original.ticker} · {row.original.network}
          </span>
        ),
      },
      {
        accessorKey: 'address',
        header: 'Address',
        cell: ({ row }) => <MonospaceField value={row.original.address} copyable={true} />,
      },
      {
        accessorKey: 'addedBy',
        header: 'Added By',
        cell: ({ row }) => <span className="text-foreground-secondary">{row.original.addedBy}</span>,
      },
      {
        accessorKey: 'note',
        header: 'Note',
        cell: ({ row }) => <span className="text-xs text-foreground-tertiary">{row.original.note || '—'}</span>,
      },
      {
        accessorKey: 'isActive',
        header: 'State',
        cell: ({ row }) => (
          <StatusChip
            status={row.original.isActive ? 'Active' : 'Historical'}
            tone={row.original.isActive ? 'success' : 'neutral'}
          />
        ),
      },
    ],
    [],
  );

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Treasury & Receiver Addresses"
        subtitle="Active manual-slip payment address registry and historical audit trail. Live auto-deposits use per-user BIP-44 xpub addresses."
        onRefresh={loadData}
        refreshing={loading}
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-2 lg:col-span-6">
          <SectionHeader title="Current Active Receiver Address" />
          <SettingsGroup>
            <SettingsRow
              label="Asset & Network"
              right={
                <span className="text-[13px] font-medium text-foreground">
                  {activeAddress ? `${activeAddress.ticker} · ${activeAddress.network}` : 'None configured'}
                </span>
              }
            />
            <SettingsRow
              label="Address"
              stackOnMobile={true}
              right={
                activeAddress ? (
                  <MonospaceField value={activeAddress.address} copyable={true} />
                ) : (
                  <StatusChip status="Unset" tone="warning" />
                )
              }
            />
            <SettingsRow
              label="Updated"
              right={
                <span className="text-xs tabular-nums text-foreground-secondary">
                  {activeAddress ? formatDateTime(activeAddress.createdAt) : '—'}
                </span>
              }
            />
          </SettingsGroup>
        </div>

        <form onSubmit={handleAdd} className="space-y-2 lg:col-span-6">
          <SectionHeader title="Add / Rotate Receiver Address" description="All rotations trigger immutable audit entries." />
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
              <div className="grid gap-4 sm:grid-cols-2">
                <Input label="Ticker" value={ticker} onChange={(e) => setTicker(e.target.value)} required />
                <Input label="Network" value={network} readOnly disabled hint="Fixed to BNB Smart Chain (BEP20)." />
              </div>
              <Input
                label="BEP20 Address"
                placeholder="0x followed by 40 hex characters"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="font-mono"
                required
              />
              <Input
                label="Note / Reference"
                placeholder="Safe treasury sweep / manual slip instruction"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <div className="flex justify-end">
                <Button type="submit" variant="primary" loading={submitting}>
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  Add Receiver Address
                </Button>
              </div>
            </div>
          </SettingsGroup>
        </form>
      </div>

      <div className="space-y-2">
        <SectionHeader title="Address Registry History" />
        <DataTable
          columns={columns}
          data={rows}
          loading={loading}
          total={rows.length}
          emptyTitle="No receiver addresses recorded"
          emptyDescription="Add a verified BEP20 address above to initialize the registry."
        />
      </div>
    </div>
  );
}
