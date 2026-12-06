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
  customType,
} from 'drizzle-orm/pg-core';
import { contacts } from './core.js';
import { messages } from './messages.js';

export const vector = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return 'vector';
  },
  toDriver(value: number[]): string {
    return `[${value.join(',')}]`;
  },
  fromDriver(value: string): number[] {
    return value
      .replace(/^\[|\]$/g, '')
      .split(',')
      .filter(Boolean)
      .map(Number);
  },
});

export const personalityProfiles = pgTable('personality_profiles', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().default('Primary Persona'),
  activeVersionId: uuid('active_version_id'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const personalityProfileVersions = pgTable('personality_profile_versions', {
  id: uuid('id').defaultRandom().primaryKey(),
  profileId: uuid('profile_id')
    .notNull()
    .references(() => personalityProfiles.id, { onDelete: 'cascade' }),
  versionNumber: integer('version_number').notNull(),
  styleStats: jsonb('style_stats').$type<Record<string, unknown>>().notNull(),
  behavioralStats: jsonb('behavioral_stats').$type<Record<string, unknown>>().notNull(),
  communicationTraits: jsonb('communication_traits').$type<Record<string, unknown>>().notNull(),
  customInstructions: text('custom_instructions').notNull().default(''),
  confidence: real('confidence').notNull().default(0.5),
  evidenceRefs: jsonb('evidence_refs').$type<string[]>().default([]).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const relationshipProfiles = pgTable('relationship_profiles', {
  id: uuid('id').defaultRandom().primaryKey(),
  contactId: uuid('contact_id')
    .notNull()
    .unique()
    .references(() => contacts.id, { onDelete: 'cascade' }),
  relationshipType: text('relationship_type').notNull().default('unknown'),
  ownerApproved: boolean('owner_approved').notNull().default(false),
  enabled: boolean('enabled').notNull().default(true),
  tonePreference: text('tone_preference').notNull().default('natural'),
  styleOverrides: jsonb('style_overrides').$type<Record<string, unknown>>().default({}).notNull(),
  behavioralNotes: text('behavioral_notes').notNull().default(''),
  confidence: real('confidence').notNull().default(0.5),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const memories = pgTable(
  'memories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'cascade' }),
    memoryType: text('memory_type').notNull(),
    content: text('content').notNull(),
    confidence: real('confidence').notNull().default(0.7),
    ownerApproved: boolean('owner_approved').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    sourceMessageId: uuid('source_message_id').references(() => messages.id, { onDelete: 'set null' }),
    evidence: text('evidence'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('memories_contact_type_idx').on(t.contactId, t.memoryType, t.isActive)],
);

export const memoryVersions = pgTable('memory_versions', {
  id: uuid('id').defaultRandom().primaryKey(),
  memoryId: uuid('memory_id')
    .notNull()
    .references(() => memories.id, { onDelete: 'cascade' }),
  previousContent: text('previous_content').notNull(),
  changedBy: text('changed_by').notNull().default('owner'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const memoryEmbeddings = pgTable(
  'memory_embeddings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    memoryId: uuid('memory_id')
      .notNull()
      .references(() => memories.id, { onDelete: 'cascade' }),
    embeddingModel: text('embedding_model').notNull(),
    dimensions: integer('dimensions').notNull(),
    embedding: vector('embedding').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('mem_emb_model_idx').on(t.memoryId, t.embeddingModel),
    index('mem_emb_active_idx').on(t.isActive, t.embeddingModel),
  ],
);
