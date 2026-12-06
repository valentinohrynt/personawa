CREATE TABLE IF NOT EXISTS personality_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL DEFAULT 'Primary Persona',
  active_version_id UUID,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS personality_profile_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES personality_profiles(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  style_stats JSONB NOT NULL,
  behavioral_stats JSONB NOT NULL,
  communication_traits JSONB NOT NULL,
  custom_instructions TEXT NOT NULL DEFAULT '',
  confidence REAL NOT NULL DEFAULT 0.5,
  evidence_refs JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS relationship_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id UUID NOT NULL UNIQUE REFERENCES contacts(id) ON DELETE CASCADE,
  relationship_type TEXT NOT NULL DEFAULT 'unknown',
  owner_approved BOOLEAN NOT NULL DEFAULT FALSE,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  tone_preference TEXT NOT NULL DEFAULT 'natural',
  style_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  behavioral_notes TEXT NOT NULL DEFAULT '',
  confidence REAL NOT NULL DEFAULT 0.5,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id UUID REFERENCES contacts(id) ON DELETE CASCADE,
  memory_type TEXT NOT NULL,
  content TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.7,
  owner_approved BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  source_message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  evidence TEXT,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS memories_contact_type_idx ON memories(contact_id, memory_type, is_active);
CREATE INDEX IF NOT EXISTS memories_fts_idx ON memories USING gin(to_tsvector('simple', content));

CREATE TABLE IF NOT EXISTS memory_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  memory_id UUID NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  previous_content TEXT NOT NULL,
  changed_by TEXT NOT NULL DEFAULT 'owner',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS training_examples (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  context_turns JSONB NOT NULL,
  incoming_text TEXT NOT NULL,
  owner_response_text TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'mixed',
  relationship_scope TEXT NOT NULL DEFAULT 'unknown',
  source_message_ids JSONB NOT NULL,
  quality_score REAL NOT NULL DEFAULT 0.7,
  privacy_status TEXT NOT NULL DEFAULT 'clean',
  human_verified BOOLEAN NOT NULL DEFAULT TRUE,
  approved BOOLEAN NOT NULL DEFAULT TRUE,
  split TEXT NOT NULL DEFAULT 'train',
  occurred_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS training_examples_contact_idx ON training_examples(contact_id, approved);
CREATE INDEX IF NOT EXISTS training_examples_fts_idx ON training_examples USING gin(to_tsvector('simple', incoming_text || ' ' || owner_response_text));

CREATE TABLE IF NOT EXISTS training_example_embeddings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  example_id UUID NOT NULL REFERENCES training_examples(id) ON DELETE CASCADE,
  embedding_model TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  embedding vector NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS te_emb_model_idx ON training_example_embeddings(example_id, embedding_model);
CREATE INDEX IF NOT EXISTS te_emb_active_idx ON training_example_embeddings(is_active, embedding_model);

CREATE TABLE IF NOT EXISTS memory_embeddings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  memory_id UUID NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  embedding_model TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  embedding vector NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS mem_emb_model_idx ON memory_embeddings(memory_id, embedding_model);
CREATE INDEX IF NOT EXISTS mem_emb_active_idx ON memory_embeddings(is_active, embedding_model);

CREATE TABLE IF NOT EXISTS datasets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  format TEXT NOT NULL,
  example_count INTEGER NOT NULL DEFAULT 0,
  split_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
