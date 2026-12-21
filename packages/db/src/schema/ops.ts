import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { inet } from './custom-types.js';
import { approvalRequests } from './finance.js';
import { adminUsers, users } from './users.js';

export const KYC_DOC_TYPES = ['pan', 'aadhar_front', 'aadhar_back'] as const;
export type KycDocType = (typeof KYC_DOC_TYPES)[number];

export const KYC_STATUSES = ['pending', 'approved', 'rejected', 'resubmit_required'] as const;
export type KycStatus = (typeof KYC_STATUSES)[number];

// Admin-only legacy KYC review panel (Member-side KYC upload UI is explicitly skipped)
export const kycSubmissions = pgTable(
  'kyc_submissions',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    docType: text('doc_type').$type<KycDocType>().notNull(),
    objectKey: text('object_key').notNull(),
    keyVersion: smallint('key_version').notNull().default(1),
    status: text('status').$type<KycStatus>().notNull().default('pending'),
    reviewedByAdminId: uuid('reviewed_by_admin_id').references(() => adminUsers.id),
    reviewNote: text('review_note'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_kyc_user_doc').on(t.userId, t.docType),
    index('idx_kyc_status').on(t.status, t.createdAt),
    check('ck_kyc_doc_type', sql`${t.docType} IN ('pan', 'aadhar_front', 'aadhar_back')`),
    check(
      'ck_kyc_status',
      sql`${t.status} IN ('pending', 'approved', 'rejected', 'resubmit_required')`,
    ),
  ],
);

export const supportMessages = pgTable(
  'support_messages',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    senderType: text('sender_type').notNull(),
    senderAdminId: uuid('sender_admin_id').references(() => adminUsers.id),
    body: text('body').notNull(),
    attachmentObjectKey: text('attachment_object_key'),
    attachmentKeyVersion: smallint('attachment_key_version'),
    isInternalNote: boolean('is_internal_note').notNull().default(false),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_support_messages_thread').on(t.userId, t.createdAt),
    check('ck_support_sender_type', sql`${t.senderType} IN ('member', 'admin')`),
    check('ck_support_body_len', sql`char_length(${t.body}) BETWEEN 1 AND 2000`),
  ],
);

export const adminBroadcasts = pgTable(
  'admin_broadcasts',
  {
    id: uuid('id').primaryKey(),
    title: text('title'),
    message: text('message').notNull(),
    targetAudience: text('target_audience').notNull().default('all'),
    targetFilterJson: jsonb('target_filter_json').$type<Record<string, unknown>>().default({}),
    isActive: boolean('is_active').notNull().default(true),
    createdByAdminId: uuid('created_by_admin_id').references(() => adminUsers.id),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_broadcasts_active').on(t.isActive, t.publishedAt),
    check(
      'ck_broadcast_audience',
      sql`${t.targetAudience} IN ('all', 'by_status', 'active_investors', 'by_rank')`,
    ),
    check('ck_broadcast_message_len', sql`char_length(${t.message}) BETWEEN 1 AND 4000`),
  ],
);

export const dashboardPopups = pgTable(
  'dashboard_popups',
  {
    id: uuid('id').primaryKey(),
    title: text('title'),
    imageObjectKey: text('image_object_key').notNull(),
    imageKeyVersion: smallint('image_key_version').notNull().default(1),
    mimeType: text('mime_type').notNull(),
    byteSize: integer('byte_size').notNull(),
    widthPx: smallint('width_px').notNull().default(600),
    heightPx: smallint('height_px').notNull().default(450),
    isVisible: boolean('is_visible').notNull().default(false),
    createdByAdminId: uuid('created_by_admin_id').references(() => adminUsers.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('ck_popup_mime', sql`${t.mimeType} IN ('image/jpeg', 'image/png', 'image/webp')`),
    check('ck_popup_size', sql`${t.byteSize} > 0 AND ${t.byteSize} <= 2097152`),
    check('ck_popup_dims', sql`${t.widthPx} = 600 AND ${t.heightPx} = 450`),
  ],
);

export const exportJobs = pgTable(
  'export_jobs',
  {
    id: uuid('id').primaryKey(),
    requestedByType: text('requested_by_type').notNull(),
    requestedById: uuid('requested_by_id').notNull(),
    reportType: text('report_type').notNull(),
    format: text('format').notNull(),
    filtersJson: jsonb('filters_json').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status').notNull().default('queued'),
    objectKey: text('object_key'),
    keyVersion: smallint('key_version'),
    rowCount: integer('row_count'),
    errorMessage: text('error_message'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_export_jobs_owner').on(t.requestedByType, t.requestedById, t.createdAt),
    check('ck_export_requester_type', sql`${t.requestedByType} IN ('member', 'admin')`),
    check('ck_export_format', sql`${t.format} IN ('csv', 'xlsx', 'pdf')`),
    check('ck_export_status', sql`${t.status} IN ('queued', 'processing', 'completed', 'failed', 'expired')`),
  ],
);

export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  valueJson: jsonb('value_json').notNull(),
  description: text('description'),
  approvalRequestId: uuid('approval_request_id').references(() => approvalRequests.id),
  updatedByAdminId: uuid('updated_by_admin_id').references(() => adminUsers.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Strictly append-only (enforced by forbid_ledger_mutation trigger!)
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey(),
    actorType: text('actor_type').notNull(),
    actorId: uuid('actor_id'),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    ipAddr: inet('ip_addr'),
    userAgent: text('user_agent'),
    reason: text('reason'),
    ticketRef: text('ticket_ref'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_audit_logs_created').on(t.createdAt, t.id),
    index('idx_audit_logs_actor').on(t.actorType, t.actorId, t.createdAt),
    index('idx_audit_logs_action').on(t.action, t.createdAt),
    check('ck_audit_actor_type', sql`${t.actorType} IN ('member', 'admin', 'system', 'anonymous')`),
  ],
);

export const auditCheckpoints = pgTable(
  'audit_checkpoints',
  {
    id: uuid('id').primaryKey(),
    rangeStartId: uuid('range_start_id').notNull(),
    rangeEndId: uuid('range_end_id').notNull(),
    rangeStartAt: timestamp('range_start_at', { withTimezone: true }).notNull(),
    rangeEndAt: timestamp('range_end_at', { withTimezone: true }).notNull(),
    entryCount: integer('entry_count').notNull(),
    merkleRoot: text('merkle_root').notNull(),
    externalAnchorRef: text('external_anchor_ref'),
    sealedAt: timestamp('sealed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_audit_checkpoints_sealed').on(t.sealedAt),
    check('ck_audit_checkpoint_merkle', sql`${t.merkleRoot} ~ '^[0-9a-f]{64}$'`),
    check('ck_audit_checkpoint_count', sql`${t.entryCount} >= 0`),
  ],
);

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: uuid('id').primaryKey(),
    queueName: text('queue_name').notNull(),
    jobName: text('job_name').notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    availableAt: timestamp('available_at', { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_outbox_unpublished')
      .on(t.availableAt, t.id)
      .where(sql`${t.publishedAt} IS NULL`),
    check(
      'ck_outbox_queue',
      sql`${t.queueName} IN ('ledger-batch', 'payouts-and-webhooks', 'background-io')`,
    ),
    check('ck_outbox_attempts', sql`${t.attempts} >= 0`),
  ],
);

export const reconciliationRuns = pgTable(
  'reconciliation_runs',
  {
    id: uuid('id').primaryKey(),
    runType: text('run_type').notNull(),
    status: text('status').notNull(),
    driftCount: integer('drift_count').notNull().default(0),
    summaryJson: jsonb('summary_json').$type<Record<string, unknown>>().notNull().default({}),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [
    index('idx_recon_runs_started').on(t.startedAt),
    check('ck_recon_status', sql`${t.status} IN ('running', 'passed', 'drift_detected', 'failed')`),
    check('ck_recon_drift_non_neg', sql`${t.driftCount} >= 0`),
  ],
);
