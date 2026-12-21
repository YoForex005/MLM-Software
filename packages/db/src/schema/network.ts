import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  check,
  date,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { ltree } from './custom-types.js';
import { users } from './users.js';

export const POSITION_LEGS = ['left', 'right', 'none'] as const;
export type PositionLeg = (typeof POSITION_LEGS)[number];

export const LEG_VOLUME_EVENT_TYPES = ['volume', 'first_activation'] as const;
export type LegVolumeEventType = (typeof LEG_VOLUME_EVENT_TYPES)[number];

export const networkNodes = pgTable(
  'network_nodes',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'restrict' }),
    nodeSeq: bigserial('node_seq', { mode: 'bigint' }).notNull().unique(),
    pathLabel: text('path_label'),
    sponsorId: uuid('sponsor_id').references(() => users.id, { onDelete: 'restrict' }),
    placementId: uuid('placement_id').references(() => users.id, { onDelete: 'restrict' }),
    positionLeg: text('position_leg').$type<PositionLeg>().notNull().default('none'),
    // Optional sponsor_path ltree (NO placement_path ltree — avoids 8,191-byte GiST crash!)
    sponsorPath: ltree('sponsor_path'),
    isActive: boolean('is_active').notNull().default(false),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    sponsorDepth: integer('sponsor_depth').notNull().default(0),
    directCount: integer('direct_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_network_placement_leg')
      .on(t.placementId, t.positionLeg)
      .where(sql`${t.placementId} IS NOT NULL AND ${t.positionLeg} IN ('left', 'right')`),
    // Note: SQL DDL adds INCLUDE (user_id, is_active) covering clause on idx_network_placement_covering
    index('idx_network_placement_covering').on(t.placementId, t.positionLeg),
    index('idx_network_sponsor').on(t.sponsorId),
    check('ck_network_sponsor_not_self', sql`${t.sponsorId} IS NULL OR ${t.sponsorId} <> ${t.userId}`),
    check(
      'ck_network_placement_not_self',
      sql`${t.placementId} IS NULL OR ${t.placementId} <> ${t.userId}`,
    ),
    check('ck_network_position_leg', sql`${t.positionLeg} IN ('left', 'right', 'none')`),
    check(
      'ck_network_placement_leg_pair',
      sql`(${t.placementId} IS NULL AND ${t.positionLeg} = 'none') OR (${t.placementId} IS NOT NULL AND ${t.positionLeg} IN ('left', 'right'))`,
    ),
    check('ck_network_sponsor_path_depth', sql`${t.sponsorPath} IS NULL OR nlevel(${t.sponsorPath}) <= 400`),
    check('ck_network_sponsor_depth', sql`${t.sponsorDepth} >= 0`),
    check('ck_network_direct_count', sql`${t.directCount} >= 0`),
  ],
);

export const sponsorClosure = pgTable(
  'sponsor_closure',
  {
    ancestorId: uuid('ancestor_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    descendantId: uuid('descendant_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    depth: smallint('depth').notNull(),
  },
  (t) => [
    primaryKey({ name: 'pk_sponsor_closure', columns: [t.ancestorId, t.descendantId] }),
    index('idx_sponsor_closure_ancestor_depth').on(t.ancestorId, t.depth),
    index('idx_sponsor_closure_descendant').on(t.descendantId),
    check('ck_sponsor_closure_depth', sql`${t.depth} BETWEEN 0 AND 20`),
    check(
      'ck_sponsor_closure_self_depth',
      sql`(${t.depth} = 0 AND ${t.ancestorId} = ${t.descendantId}) OR (${t.depth} > 0 AND ${t.ancestorId} <> ${t.descendantId})`,
    ),
  ],
);

export const memberLegVolumeMonthly = pgTable(
  'member_leg_volume_monthly',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    periodMonth: date('period_month', { mode: 'string' }).notNull(),
    leftBusiness: numeric('left_business', { precision: 20, scale: 6 }).notNull().default('0'),
    rightBusiness: numeric('right_business', { precision: 20, scale: 6 }).notNull().default('0'),
    leftActiveCount: integer('left_active_count').notNull().default(0),
    rightActiveCount: integer('right_active_count').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'pk_member_leg_volume_monthly', columns: [t.userId, t.periodMonth] }),
    index('idx_leg_vol_period').on(t.periodMonth),
    check('ck_leg_vol_non_negative', sql`${t.leftBusiness} >= 0 AND ${t.rightBusiness} >= 0`),
    check(
      'ck_leg_active_non_negative',
      sql`${t.leftActiveCount} >= 0 AND ${t.rightActiveCount} >= 0`,
    ),
  ],
);

// Note: FK topup_id -> topups(id) enforced directly in SQL DDL (avoids circular Drizzle import cycle)
export const legVolumeEvents = pgTable(
  'leg_volume_events',
  {
    id: uuid('id').primaryKey(),
    topupId: uuid('topup_id').notNull(),
    beneficiaryUserId: uuid('beneficiary_user_id')
      .notNull()
      .references(() => users.id),
    eventType: text('event_type').$type<LegVolumeEventType>().notNull(),
    periodMonth: date('period_month', { mode: 'string' }).notNull(),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_leg_event_topup_type').on(t.topupId, t.eventType),
    index('idx_leg_events_unprocessed').on(t.id).where(sql`${t.processedAt} IS NULL`),
    index('idx_leg_events_period_unprocessed')
      .on(t.periodMonth, t.id)
      .where(sql`${t.processedAt} IS NULL`),
    check('ck_leg_event_type', sql`${t.eventType} IN ('volume', 'first_activation')`),
    check('ck_leg_event_amount_non_neg', sql`${t.amount} >= 0`),
  ],
);
