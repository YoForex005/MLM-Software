import sharp from 'sharp';
import { v7 as uuidv7 } from 'uuid';
import type { FastifyBaseLogger } from 'fastify';
import type { PoolClient } from './db.js';

let sharpBlocked = false;

export function applySharpHardening(logger?: FastifyBaseLogger): void {
  if (sharpBlocked) return;
  sharpBlocked = true;
  const ops = ['VipsForeignLoadNsgif', 'VipsForeignLoadTiff', 'VipsForeignLoadVips'];
  for (const op of ops) {
    try {
      sharp.block({ operation: [op] });
    } catch (err) {
      logger?.warn(
        { op, err: err instanceof Error ? err.message : String(err) },
        'sharp.block skipped unsupported op',
      );
    }
  }
}

export interface AuditLogInput {
  actorType: 'member' | 'admin' | 'system' | 'anonymous';
  actorId: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  ipAddr?: string | null;
  userAgent?: string | null;
  reason?: string | null;
  ticketRef?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Appends an immutable audit_logs entry inside the caller's DB transaction
 * matching @vantora/db schema (`ip_addr`, `ticket_ref`, `actor_type`).
 */
export async function writeAuditLog(client: PoolClient, input: AuditLogInput): Promise<string> {
  const id = uuidv7();
  await client.query(
    `INSERT INTO public.audit_logs (
      id, actor_type, actor_id, action, target_type, target_id,
      ip_addr, user_agent, reason, ticket_ref, metadata
    ) VALUES ($1, $2, $3, $4, $5, $6, $7::inet, $8, $9, $10, $11::jsonb)`,
    [
      id,
      input.actorType,
      input.actorId,
      input.action,
      input.targetType ?? null,
      input.targetId ?? null,
      input.ipAddr && /^[0-9a-fA-F.:]+$/.test(input.ipAddr) ? input.ipAddr : null,
      input.userAgent ? input.userAgent.slice(0, 500) : null,
      input.reason ? input.reason.slice(0, 500) : null,
      input.ticketRef ? input.ticketRef.slice(0, 120) : null,
      JSON.stringify(input.metadata ?? {}),
    ],
  );
  return id;
}

export async function enqueueOutboxEvent(
  client: PoolClient,
  input: {
    queueName: 'ledger-batch' | 'payouts-and-webhooks' | 'background-io';
    jobName: string;
    payload: Record<string, unknown>;
    availableAt?: Date;
  },
): Promise<string> {
  const id = uuidv7();
  await client.query(
    `INSERT INTO public.outbox_events (
      id, queue_name, job_name, payload_json, available_at
    ) VALUES ($1, $2, $3, $4::jsonb, $5)`,
    [
      id,
      input.queueName,
      input.jobName,
      JSON.stringify(input.payload),
      (input.availableAt ?? new Date()).toISOString(),
    ],
  );
  return id;
}
