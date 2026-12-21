'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertCircle, ExternalLink, Eye } from 'lucide-react';
import {
  Button,
  DataTable,
  Drawer,
  Input,
  MakerCheckerBar,
  Modal,
  MonospaceField,
  PageHeader,
  SegmentedToggle,
  SettingsGroup,
  SettingsRow,
  StatusChip,
} from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatExact6, formatUsd, truncateHash } from '@/lib/format';
import { useToast } from '@/lib/toast-context';
import {
  isValidTxHash,
  mapAdminStatusTone,
  triggerAdminExport,
  type PaginatedResponse,
} from '../../_lib/admin-helpers';

interface WithdrawalQueueRow {
  id: string;
  srNo: string;
  createdAt: string;
  confirmedAt: string | null;
  userName: string;
  userCode: string;
  amount: string;
  charges: string;
  paidAmount: string;
  wallet: string;
  type: string;
  coin: string;
  txHash: string | null;
  status: string;
  remark: string | null;
  makerName: string | null;
  checkerName: string | null;
  canMakerApprove: boolean;
  canCheckerApprove: boolean;
}

export default function AdminWithdrawalsQueuePage() {
  const { toast } = useToast();
  const [tab, setTab] = useState('pending');
  const [rows, setRows] = useState<WithdrawalQueueRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [selected, setSelected] = useState<WithdrawalQueueRow | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Settle modal (Checker)
  const [settleOpen, setSettleOpen] = useState(false);
  const [txHash, setTxHash] = useState('');
  const [logIndex, setLogIndex] = useState('0');
  const [totpCode, setTotpCode] = useState('');
  const [settleError, setSettleError] = useState<string | undefined>(undefined);

  // Reject modal
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | undefined>(undefined);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        scope: tab,
        page: String(page),
        perPage: String(perPage),
      });
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<PaginatedResponse<WithdrawalQueueRow>>(
        `/api/v1/admin/finance/withdrawals?${qs.toString()}`,
      );
      setRows(res.items);
      setTotal(res.total);
    } catch (err) {
      toast({
        title: 'Failed to load withdrawals',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [page, perPage, search, tab, toast]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadData();
    });
  }, [loadData]);

  const handleMakerApprove = async () => {
    if (!selected) return;
    setActionBusy(true);
    try {
      await apiFetch(
        `/api/v1/admin/finance/withdrawals/${encodeURIComponent(selected.id)}/maker-approve`,
        { method: 'POST' },
      );
      toast({
        title: 'Maker approval recorded',
        description: 'A distinct Checker officer must now settle with Safe Multisig TX hash.',
        tone: 'success',
      });
      setSelected(null);
      await loadData();
    } catch (err) {
      toast({
        title: 'Maker approval failed',
        description: err instanceof Error ? err.message : 'Unable to approve withdrawal.',
        tone: 'danger',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleCheckerSettle = async () => {
    if (!selected) return;
    setSettleError(undefined);
    if (!isValidTxHash(txHash)) {
      setSettleError('Enter a valid BSC Safe Multisig tx_hash (0x followed by 64 hex chars).');
      return;
    }
    const parsedLog = Number.parseInt(logIndex, 10);
    if (Number.isNaN(parsedLog) || parsedLog < 0) {
      setSettleError('log_index must be a non-negative integer.');
      return;
    }
    if (!/^\d{6}$/.test(totpCode.trim())) {
      setSettleError('Enter fresh 6-digit Checker TOTP code.');
      return;
    }
    setActionBusy(true);
    try {
      await apiFetch(
        `/api/v1/admin/finance/withdrawals/${encodeURIComponent(selected.id)}/checker-settle`,
        {
          method: 'POST',
          json: {
            payout_tx_hash: txHash.trim(),
            payout_log_index: parsedLog,
            totp_code: totpCode.trim(),
          },
        },
      );
      toast({
        title: 'Withdrawal settled',
        description: 'On-chain Transfer log verified and escrow released.',
        tone: 'success',
      });
      setSettleOpen(false);
      setSelected(null);
      setTxHash('');
      setLogIndex('0');
      setTotpCode('');
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Settlement failed.';
      setSettleError(msg);
      toast({ title: 'Settlement failed', description: msg, tone: 'danger' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async () => {
    if (!selected) return;
    setRejectError(undefined);
    if (rejectReason.trim().length < 2) {
      setRejectError('Enter a rejection remark (at least 2 characters).');
      return;
    }
    setActionBusy(true);
    try {
      await apiFetch(
        `/api/v1/admin/finance/withdrawals/${encodeURIComponent(selected.id)}/reject`,
        {
          method: 'POST',
          json: { remark: rejectReason.trim() },
        },
      );
      toast({
        title: 'Withdrawal rejected & escrow released',
        description: `Funds returned to ${selected.userCode} Working Wallet.`,
        tone: 'warning',
      });
      setRejectOpen(false);
      setSelected(null);
      setRejectReason('');
      setRejectError(undefined);
      await loadData();
    } catch (err) {
      toast({
        title: 'Rejection failed',
        description: err instanceof Error ? err.message : 'Unable to reject withdrawal.',
        tone: 'danger',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const columns = useMemo<ColumnDef<WithdrawalQueueRow, unknown>[]>(() => {
    const base: ColumnDef<WithdrawalQueueRow, unknown>[] = [
      {
        accessorKey: 'createdAt',
        header: tab === 'history' ? 'Requested' : 'Date',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
    ];

    if (tab === 'history') {
      base.push({
        accessorKey: 'confirmedAt',
        header: 'Confirmed',
        cell: ({ row }) => (
          <span className="tabular-nums text-foreground-secondary">
            {row.original.confirmedAt ? formatDateTime(row.original.confirmedAt) : '—'}
          </span>
        ),
      });
    }

    base.push(
      {
        accessorKey: 'userName',
        header: 'Name',
        cell: ({ row }) => <span className="text-foreground">{row.original.userName}</span>,
      },
      {
        accessorKey: 'userCode',
        header: 'User ID',
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium text-foreground">{row.original.userCode}</span>
        ),
      },
      {
        accessorKey: 'amount',
        header: 'Amount',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div className="text-right tabular-nums text-foreground" title={formatExact6(row.original.amount)}>
            {formatUsd(row.original.amount)}
          </div>
        ),
      },
      {
        accessorKey: 'charges',
        header: 'Charges',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div className="text-right tabular-nums text-foreground-secondary" title={formatExact6(row.original.charges)}>
            {formatUsd(row.original.charges)}
          </div>
        ),
      },
      {
        accessorKey: 'paidAmount',
        header: 'Paid Amount',
        meta: { numeric: true },
        cell: ({ row }) => (
          <div className="text-right font-semibold tabular-nums text-foreground" title={formatExact6(row.original.paidAmount)}>
            {formatUsd(row.original.paidAmount)}
          </div>
        ),
      },
      {
        accessorKey: 'wallet',
        header: 'Wallet',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground-secondary">
            {truncateHash(row.original.wallet)}
          </span>
        ),
      },
      {
        accessorKey: 'txHash',
        header: 'Transaction Hash',
        cell: ({ row }) =>
          row.original.txHash ? (
            <a
              href={`https://bscscan.com/tx/${encodeURIComponent(row.original.txHash)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-xs text-brand hover:underline"
            >
              {truncateHash(row.original.txHash)}
              <ExternalLink className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
            </a>
          ) : (
            <span className="text-xs text-foreground-tertiary">—</span>
          ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <StatusChip status={row.original.status} tone={mapAdminStatusTone(row.original.status)} />
        ),
      },
      {
        id: 'actions',
        header: 'Action',
        meta: { align: 'right' },
        cell: ({ row }) => (
          <div className="text-right">
            <Button variant="secondary" size="sm" onClick={() => setSelected(row.original)}>
              <Eye className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              {tab === 'pending' ? 'Review' : 'Inspect'}
            </Button>
          </div>
        ),
      },
    );

    return base;
  }, [tab]);

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Withdrawals Queue & History"
        subtitle="Maker-Checker dual control for Safe Multisig (MultiSend) BNB Smart Chain USDT payouts."
        onRefresh={loadData}
        refreshing={loading}
        actions={
          <SegmentedToggle
            ariaLabel="Withdrawals view"
            value={tab}
            onChange={(val) => {
              setTab(val);
              setPage(1);
            }}
            options={[
              { value: 'pending', label: 'Pending Queue' },
              { value: 'history', label: 'All History' },
            ]}
          />
        }
      />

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
        searchPlaceholder="Search User ID, Wallet, or TX Hash"
        onResetFilters={() => {
          setSearch('');
          setPage(1);
        }}
        onExportCsv={() => triggerAdminExport('/api/v1/admin/finance/withdrawals', { scope: tab, search }, 'csv')}
        onExportXlsx={() => triggerAdminExport('/api/v1/admin/finance/withdrawals', { scope: tab, search }, 'xlsx')}
        onExportPdf={() => triggerAdminExport('/api/v1/admin/finance/withdrawals', { scope: tab, search }, 'pdf')}
        emptyTitle={tab === 'pending' ? 'No pending withdrawals' : 'No withdrawal history'}
        emptyDescription="Withdrawal requests awaiting Safe Multisig settlement appear here."
      />

      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `Withdrawal ${selected.srNo || selected.id.slice(0, 8)}` : 'Withdrawal'}
        description={selected ? `${selected.userName} (${selected.userCode})` : undefined}
      >
        {selected ? (
          <div className="space-y-5">
            <SettingsGroup>
              <SettingsRow label="Status" right={<StatusChip status={selected.status} tone={mapAdminStatusTone(selected.status)} />} />
              <SettingsRow label="Requested" right={<span className="text-xs tabular-nums text-foreground-secondary">{formatDateTime(selected.createdAt)}</span>} />
              <SettingsRow label="Gross Amount" right={<span className="font-mono text-xs tabular-nums text-foreground">{formatExact6(selected.amount)} USDT</span>} />
              <SettingsRow label="Charges" right={<span className="font-mono text-xs tabular-nums text-foreground-secondary">{formatExact6(selected.charges)} USDT</span>} />
              <SettingsRow label="Net Paid Amount" right={<span className="font-mono text-xs font-semibold tabular-nums text-brand">{formatExact6(selected.paidAmount)} USDT</span>} />
              <SettingsRow label="Destination (BEP20)" stackOnMobile={true} right={<MonospaceField value={selected.wallet} copyable={false} />} />
              {selected.txHash ? (
                <SettingsRow
                  label="Settlement TX Hash"
                  stackOnMobile={true}
                  right={<MonospaceField value={selected.txHash} copyable={true} />}
                />
              ) : null}
              <SettingsRow label="Type / Coin" right={<span className="text-xs text-foreground-secondary">{selected.type || 'Working'} · {selected.coin || 'USDT'}</span>} />
              {selected.remark ? (
                <SettingsRow label="Remark" right={<span className="text-xs text-foreground-secondary">{selected.remark}</span>} />
              ) : null}
            </SettingsGroup>

            {tab === 'pending' ? (
              <MakerCheckerBar
                status={selected.status}
                makerName={selected.makerName}
                checkerName={selected.checkerName}
                canMakerApprove={selected.canMakerApprove}
                canCheckerApprove={selected.canCheckerApprove}
                onMakerApprove={handleMakerApprove}
                onCheckerApprove={() => {
                  setSettleError(undefined);
                  setSettleOpen(true);
                }}
                onReject={() => {
                  setRejectError(undefined);
                  setRejectOpen(true);
                }}
                loading={actionBusy}
              />
            ) : null}
          </div>
        ) : null}
      </Drawer>

      {/* Checker Settle Modal */}
      <Modal
        open={settleOpen}
        onClose={() => setSettleOpen(false)}
        title="Checker Settle — Safe Multisig TX"
        description={
          selected
            ? `Verify finalized on-chain Transfer of ${formatExact6(selected.paidAmount)} USDT to ${truncateHash(selected.wallet)}.`
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setSettleOpen(false)}>Cancel</Button>
            <Button variant="primary" size="sm" loading={actionBusy} onClick={handleCheckerSettle}>
              Verify & Settle Escrow
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {settleError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-sm border border-status-danger-border bg-status-danger-bg px-3 py-2.5 text-[12.5px] leading-[1.45] text-status-danger-text"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <span>{settleError}</span>
            </div>
          ) : null}
          <Input
            label="Safe Multisig TX Hash"
            placeholder="0x followed by 64 hex chars"
            value={txHash}
            onChange={(e) => setTxHash(e.target.value)}
            className="font-mono"
            required
          />
          <Input
            label="Transfer Event log_index"
            type="number"
            min="0"
            step="1"
            value={logIndex}
            onChange={(e) => setLogIndex(e.target.value)}
            className="font-mono tabular-nums"
            required
          />
          <Input
            label="Fresh Checker 6-Digit TOTP"
            inputMode="numeric"
            maxLength={6}
            placeholder="000000"
            value={totpCode}
            onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            className="font-mono tabular-nums"
            required
          />
        </div>
      </Modal>

      {/* Reject Modal */}
      <Modal
        open={rejectOpen}
        onClose={() => {
          setRejectOpen(false);
          setRejectError(undefined);
        }}
        title="Reject Withdrawal & Release Escrow"
        description={
          selected
            ? `Returns ${formatExact6(selected.amount)} USDT atomically back to ${selected.userCode} Working Wallet.`
            : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setRejectOpen(false);
                setRejectError(undefined);
              }}
            >
              Cancel
            </Button>
            <Button variant="danger" size="sm" loading={actionBusy} onClick={handleReject}>
              Reject & Release Escrow
            </Button>
          </>
        }
      >
        <Input
          label="Rejection Remark"
          placeholder="Compliance hold / invalid destination"
          minLength={2}
          required
          value={rejectReason}
          onChange={(e) => {
            setRejectReason(e.target.value);
            if (rejectError) setRejectError(undefined);
          }}
          error={rejectError}
        />
      </Modal>
    </div>
  );
}
