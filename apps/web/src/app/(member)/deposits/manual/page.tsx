'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertCircle, ExternalLink } from 'lucide-react';
import {
  Button,
  DataTable,
  FileDropzone,
  Input,
  MonospaceField,
  PageHeader,
  SectionHeader,
  SettingsGroup,
  SettingsRow,
  StatusChip,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import {
  isMultipleOfStep,
  mapStatusTone,
  parseDecimalToMicros,
  triggerExportDownload,
} from '../../_lib/member-helpers';

interface ManualDepositRow {
  id: string;
  createdAt: string;
  amount: string;
  transactionId: string;
  slipUrl: string | null;
  remark: string | null;
  status: string;
}

interface ManualDepositResponse {
  items: ManualDepositRow[];
  total: number;
  page: number;
  perPage: number;
  receiverDetail?: {
    ticker: string;
    network: string;
    address: string;
    note?: string;
  } | null;
}

const MAX_SLIP_BYTES = 5 * 1024 * 1024;

export default function ManualFundRequestPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<ManualDepositRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [search, setSearch] = useState('');
  const [receiver, setReceiver] = useState<ManualDepositResponse['receiverDetail']>(null);
  const [loading, setLoading] = useState(true);

  const [amount, setAmount] = useState('100');
  const [transactionId, setTransactionId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | undefined>(undefined);
  const [fileError, setFileError] = useState<string | undefined>(undefined);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        perPage: String(perPage),
      });
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<ManualDepositResponse>(
        `/api/v1/member/deposits/manual?${qs.toString()}`,
      );
      setRows(res.items);
      setTotal(res.total);
      if (res.receiverDetail !== undefined) setReceiver(res.receiverDetail);
    } catch (err) {
      toast({
        title: 'Failed to load manual fund requests',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [page, perPage, search, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(undefined);
    setFileError(undefined);

    const micros = parseDecimalToMicros(amount);
    if (micros === null || micros < 100_000_000n || !isMultipleOfStep(amount, 10n)) {
      setFormError('Minimum deposit is $100.00 in strict $10.00 increments.');
      return;
    }
    if (!transactionId.trim()) {
      setFormError('Transaction ID / reference hash is required.');
      return;
    }
    if (!file) {
      setFileError('Upload a payment slip (JPG, JPEG, PNG, WEBP, or PDF up to 5 MB).');
      return;
    }
    if (file.size > MAX_SLIP_BYTES) {
      setFileError('File exceeds the 5 MB application limit.');
      return;
    }

    const body = new FormData();
    body.append('amount', amount.trim());
    body.append('transaction_id', transactionId.trim());
    body.append('payment_slip', file);

    setSubmitting(true);
    try {
      await apiFetch('/api/v1/member/deposits/manual', {
        method: 'POST',
        body,
      });
      toast({
        title: 'Manual fund request submitted',
        description: 'Your payment slip has been encrypted and queued for finance review.',
        tone: 'success',
      });
      setAmount('100');
      setTransactionId('');
      setFile(null);
      setPage(1);
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to submit manual fund request.';
      setFormError(msg);
      toast({ title: 'Submission failed', description: msg, tone: 'danger' });
    } finally {
      setSubmitting(false);
    }
  };

  const columns = useMemo<ColumnDef<ManualDepositRow, unknown>[]>(
    () => [
      {
        accessorKey: 'createdAt',
        header: 'Date',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        accessorKey: 'amount',
        header: 'Amount',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div
            className="text-right font-semibold tabular-nums text-foreground"
            title={formatExact6(row.original.amount)}
          >
            {formatUsd(row.original.amount)}
          </div>
        ),
      },
      {
        accessorKey: 'transactionId',
        header: 'Transaction ID',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground">{row.original.transactionId}</span>
        ),
      },
      {
        accessorKey: 'slipUrl',
        header: 'Slip',
        cell: ({ row }) =>
          row.original.slipUrl ? (
            <a
              href={row.original.slipUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-brand underline-offset-2 hover:underline"
            >
              View
              <ExternalLink className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
            </a>
          ) : (
            <span className="text-xs text-foreground-tertiary">—</span>
          ),
      },
      {
        accessorKey: 'remark',
        header: 'Remark',
        cell: ({ row }) => (
          <span className="text-xs text-foreground-secondary">{row.original.remark || '—'}</span>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <StatusChip status={row.original.status} tone={mapStatusTone(row.original.status)} />
        ),
      },
    ],
    [],
  );

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Manual Fund Request"
        subtitle="Submit an off-band payment proof to credit your Fund Wallet after review (min $100, step $10)."
        onRefresh={loadData}
        refreshing={loading}
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <form onSubmit={handleSubmit} className="space-y-2 lg:col-span-7">
          <SectionHeader title="New Fund Request" />
          <SettingsGroup>
            <div className="space-y-4 p-4">
              {formError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-sm border border-status-danger-border bg-status-danger-bg px-3 py-2.5 text-[12.5px] leading-[1.45] text-status-danger-text"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Amount (USD)"
                  type="number"
                  min="100"
                  step="10"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  disabled={submitting}
                  className="tabular-nums"
                  hint="Minimum $100.00, step $10.00."
                  required
                />
                <Input
                  label="Transaction ID"
                  placeholder="Reference / TX hash"
                  value={transactionId}
                  onChange={(e) => setTransactionId(e.target.value)}
                  disabled={submitting}
                  className="font-mono"
                  required
                />
              </div>

              <FileDropzone
                accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                maxBytes={MAX_SLIP_BYTES}
                helperText="Accepted: JPG, JPEG, PNG, WEBP, PDF · Max 5 MB. Raster files are re-encoded securely."
                file={file}
                onFileChange={(f) => {
                  setFile(f);
                  setFileError(undefined);
                }}
                error={fileError}
              />

              <div className="flex justify-end">
                <Button type="submit" variant="primary" loading={submitting}>
                  Submit Fund Request
                </Button>
              </div>
            </div>
          </SettingsGroup>
        </form>

        <div className="space-y-2 lg:col-span-5">
          <SectionHeader
            title="Receiver Payment Details"
            description="Transfer strictly to the active verified treasury instruction below."
          />
          <SettingsGroup>
            <SettingsRow
              label="Asset & Network"
              right={
                <span className="text-[13px] font-medium text-foreground">
                  {receiver ? `${receiver.ticker} · ${receiver.network}` : 'USDT · BEP20 (BSC)'}
                </span>
              }
            />
            <SettingsRow
              label="Receiver Address"
              stackOnMobile={true}
              right={
                receiver?.address ? (
                  <MonospaceField value={receiver.address} copyable={true} />
                ) : (
                  <span className="text-xs text-foreground-tertiary">Loading active treasury address</span>
                )
              }
            />
            <SettingsRow
              label="Processing SLA"
              right={<span className="text-xs text-foreground-secondary">Finance Maker-Checker verification</span>}
            />
            {receiver?.note ? (
              <SettingsRow
                label="Instruction"
                right={<span className="text-xs text-foreground-secondary">{receiver.note}</span>}
              />
            ) : null}
          </SettingsGroup>
        </div>
      </div>

      <div className="space-y-2">
        <SectionHeader title="Manual Request History" />
        <DataTable
          columns={columns}
          data={rows}
          loading={loading}
          total={total}
          page={page}
          perPage={perPage}
          onPageChange={setPage}
          onPerPageChange={(n) => {
            setPerPage(n);
            setPage(1);
          }}
          search={search}
          onSearchChange={(s) => {
            setSearch(s);
            setPage(1);
          }}
          searchPlaceholder="Search Transaction ID"
          onResetFilters={() => {
            setSearch('');
            setPage(1);
          }}
          onExportCsv={() => triggerExportDownload('/api/v1/member/deposits/manual', { search }, 'csv')}
          onExportXlsx={() => triggerExportDownload('/api/v1/member/deposits/manual', { search }, 'xlsx')}
          onExportPdf={() => triggerExportDownload('/api/v1/member/deposits/manual', { search }, 'pdf')}
          emptyTitle="No manual fund requests"
          emptyDescription="Submitted deposit slips and approval statuses will appear here."
        />
      </div>
    </div>
  );
}
