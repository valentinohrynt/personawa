import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  real,
  timestamp,
  jsonb,
  index,
} from 'drizzle-orm/pg-core';
import { conversations } from './core.js';

export const aiProviders = pgTable('ai_providers', {
  id: uuid('id').defaultRandom().primaryKey(),
  slug: text('slug').notNull().unique(),
  displayName: text('display_name').notNull(),
  model: text('model').notNull(),
  baseUrl: text('base_url'),
  temperature: real('temperature').notNull().default(0.7),
  maxOutputTokens: integer('max_output_tokens').notNull().default(2048),
  timeoutMs: integer('timeout_ms').notNull().default(30000),
  maxRetries: integer('max_retries').notNull().default(2),
  zdrOnly: boolean('zdr_only').notNull().default(true),
  isActive: boolean('is_active').notNull().default(false),
  isFallback: boolean('is_fallback').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const aiProviderCredentials = pgTable('ai_provider_credentials', {
  id: uuid('id').defaultRandom().primaryKey(),
  providerSlug: text('provider_slug')
    .notNull()
    .unique()
    .references(() => aiProviders.slug, { onDelete: 'cascade' }),
  encryptedApiKey: text('encrypted_api_key').notNull(),
  maskedKey: text('masked_key').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const aiGenerations = pgTable(
  'ai_generations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    providerSlug: text('provider_slug').notNull(),
    model: text('model').notNull(),
    action: text('action').notNull(),
    generatedMessages: jsonb('generated_messages').$type<Array<{ type: string; content: string }>>().notNull(),
    confidence: real('confidence').notNull(),
    status: text('status').notNull().default('pending_review'),
    revisionAtStart: integer('revision_at_start').notNull().default(0),
    latencyMs: integer('latency_ms').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('ai_gen_conv_idx').on(t.conversationId, t.createdAt)],
);

export const aiUsage = pgTable('ai_usage', {
  id: uuid('id').defaultRandom().primaryKey(),
  generationId: uuid('generation_id').references(() => aiGenerations.id, { onDelete: 'set null' }),
  providerSlug: text('provider_slug').notNull(),
  model: text('model').notNull(),
  promptTokens: integer('prompt_tokens').notNull().default(0),
  completionTokens: integer('completion_tokens').notNull().default(0),
  reasoningTokens: integer('reasoning_tokens').notNull().default(0),
  cachedInputTokens: integer('cached_input_tokens').notNull().default(0),
  totalTokens: integer('total_tokens').notNull().default(0),
  estimatedCostUsd: real('estimated_cost_usd').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const feedback = pgTable('feedback', {
  id: uuid('id').defaultRandom().primaryKey(),
  generationId: uuid('generation_id').references(() => aiGenerations.id, { onDelete: 'set null' }),
  conversationId: uuid('conversation_id').references(() => conversations.id, { onDelete: 'cascade' }),
  ratingType: text('rating_type').notNull(),
  correctedText: text('corrected_text'),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
