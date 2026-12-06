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

export const importSessions = pgTable('import_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  source: text('source').notNull(),
  status: text('status').notNull().default('running'),
  totalChats: integer('total_chats').notNull().default(0),
  importedChats: integer('imported_chats').notNull().default(0),
  importedMessages: integer('imported_messages').notNull().default(0),
  deduplicatedMessages: integer('deduplicated_messages').notNull().default(0),
  failedRecords: integer('failed_records').notNull().default(0),
  skippedRecords: integer('skipped_records').notNull().default(0),
  historyCompleteVerified: boolean('history_complete_verified').notNull().default(false),
  errorSummary: text('error_summary'),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
});

export const importCheckpoints = pgTable(
  'import_checkpoints',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => importSessions.id, { onDelete: 'cascade' }),
    chatJid: text('chat_jid').notNull(),
    lastOffset: integer('last_offset').notNull().default(0),
    completed: boolean('completed').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('import_cp_session_chat_idx').on(t.sessionId, t.chatJid)],
);

export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').$type<unknown>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actor: text('actor').notNull().default('owner'),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id'),
    details: jsonb('details').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('audit_logs_created_idx').on(t.createdAt)],
);

export const jobRecords = pgTable(
  'job_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    queueName: text('queue_name').notNull(),
    jobId: text('job_id').notNull(),
    status: text('status').notNull(),
    attempts: integer('attempts').notNull().default(0),
    durationMs: integer('duration_ms'),
    errorCategory: text('error_category'),
    sanitizedError: text('sanitized_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('job_records_queue_status_idx').on(t.queueName, t.status)],
);
