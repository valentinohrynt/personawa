import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  real,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { contacts, conversations } from './core.js';
import { vector } from './memory.js';

export const trainingExamples = pgTable(
  'training_examples',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    contextTurns: jsonb('context_turns').$type<Array<{ role: string; text: string }>>().notNull(),
    incomingText: text('incoming_text').notNull(),
    ownerResponseText: text('owner_response_text').notNull(),
    language: text('language').notNull().default('mixed'),
    relationshipScope: text('relationship_scope').notNull().default('unknown'),
    sourceMessageIds: jsonb('source_message_ids').$type<string[]>().notNull(),
    dedupeHash: text('dedupe_hash').notNull(),
    inboundTurnKey: text('inbound_turn_key'),
    qualityScore: real('quality_score').notNull().default(0.7),
    privacyStatus: text('privacy_status').notNull().default('clean'),
    humanVerified: boolean('human_verified').notNull().default(true),
    approved: boolean('approved').notNull().default(true),
    split: text('split').notNull().default('train'),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('training_examples_contact_idx').on(t.contactId, t.approved),
    uniqueIndex('training_examples_dedupe_idx').on(t.contactId, t.dedupeHash),
    uniqueIndex('training_examples_inbound_turn_idx').on(t.contactId, t.inboundTurnKey),
  ],
);

export const trainingExampleEmbeddings = pgTable(
  'training_example_embeddings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    exampleId: uuid('example_id')
      .notNull()
      .references(() => trainingExamples.id, { onDelete: 'cascade' }),
    embeddingModel: text('embedding_model').notNull(),
    dimensions: integer('dimensions').notNull(),
    embedding: vector('embedding').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('te_emb_model_idx').on(t.exampleId, t.embeddingModel),
    index('te_emb_active_idx').on(t.isActive, t.embeddingModel),
  ],
);

export const datasets = pgTable('datasets', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  format: text('format').notNull(),
  exampleCount: integer('example_count').notNull().default(0),
  splitCounts: jsonb('split_counts').$type<Record<string, number>>().default({}).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
