import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { contacts, conversations } from './core.js';

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    deviceGowaId: text('device_gowa_id').notNull().default('default'),
    externalMessageId: text('external_message_id').notNull(),
    senderJid: text('sender_jid').notNull(),
    senderName: text('sender_name'),
    direction: text('direction').notNull(),
    authorship: text('authorship').notNull(),
    messageType: text('message_type').notNull().default('text'),
    originalText: text('original_text').notNull().default(''),
    originalTextBeforeEdit: text('original_text_before_edit'),
    normalizedText: text('normalized_text').notNull().default(''),
    quotedExternalId: text('quoted_external_id'),
    quotedText: text('quoted_text'),
    mediaMetadata: jsonb('media_metadata').$type<Record<string, unknown>>(),
    isForwarded: boolean('is_forwarded').notNull().default(false),
    isEdited: boolean('is_edited').notNull().default(false),
    isDeleted: boolean('is_deleted').notNull().default(false),
    duplicateOfId: uuid('duplicate_of_id'),
    source: text('source').notNull().default('webhook'),
    learningEligible: boolean('learning_eligible').notNull().default(true),
    processingStatus: text('processing_status').notNull().default('pending'),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('messages_dedup_idx').on(t.deviceGowaId, t.conversationId, t.externalMessageId),
    uniqueIndex('messages_whatsapp_identity_idx').on(t.conversationId, t.direction, t.externalMessageId)
      .where(sql`${t.duplicateOfId} IS NULL AND ${t.source} IN ('webhook', 'gowa_history', 'dashboard')`),
    index('messages_conv_sent_idx').on(t.conversationId, t.sentAt),
    index('messages_authorship_idx').on(t.authorship),
  ],
);

export const messageEvents = pgTable(
  'message_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    eventType: text('event_type').notNull(),
    deviceGowaId: text('device_gowa_id').notNull().default('default'),
    externalEventKey: text('external_event_key').notNull().unique(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    processed: boolean('processed').notNull().default(false),
    error: text('error'),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('message_events_processed_idx').on(t.processed)],
);

export const outgoingMessages = pgTable(
  'outgoing_messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    generationId: uuid('generation_id'),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    externalMessageId: text('external_message_id'),
    content: text('content').notNull(),
    authorship: text('authorship').notNull(),
    status: text('status').notNull().default('queued'),
    error: text('error'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('outgoing_external_id_idx').on(t.externalMessageId)],
);

export const conversationStates = pgTable('conversation_states', {
  conversationId: uuid('conversation_id')
    .primaryKey()
    .references(() => conversations.id, { onDelete: 'cascade' }),
  revision: integer('revision').notNull().default(0),
  workingTopic: text('working_topic'),
  unresolvedQuestions: jsonb('unresolved_questions').$type<string[]>().default([]).notNull(),
  activeEntities: jsonb('active_entities').$type<string[]>().default([]).notNull(),
  takeoverActive: boolean('takeover_active').notNull().default(false),
  takeoverUntil: timestamp('takeover_until', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const conversationSummaries = pgTable('conversation_summaries', {
  id: uuid('id').defaultRandom().primaryKey(),
  conversationId: uuid('conversation_id')
    .notNull()
    .references(() => conversations.id, { onDelete: 'cascade' }),
  summary: text('summary').notNull(),
  fromMessageAt: timestamp('from_message_at', { withTimezone: true }).notNull(),
  toMessageAt: timestamp('to_message_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
