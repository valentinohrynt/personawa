-- ============================================================================
-- 0007: Memory provenance, cross-source dedupe columns, learning defaults
--
-- NOTE on vector indexes: `memory_embeddings.embedding` and
-- `training_example_embeddings.embedding` are declared as `vector` without a fixed
-- dimension because the embedding model is configurable. PostgreSQL/pgvector refuses
-- `USING hnsw` on a typmod-less vector column ("column does not have dimensions"), so
-- retrieval uses an exact distance scan (`ORDER BY embedding <=> $1 LIMIT n`).
-- At single-owner scale (thousands of rows) that is fast and always exact. If the
-- corpus grows past ~100k vectors, pin a dimension and add an HNSW index.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS vector;

-- --- Memory provenance ----------------------------------------------------
ALTER TABLE memories ADD COLUMN IF NOT EXISTS source_generation_id UUID;
ALTER TABLE memories ADD COLUMN IF NOT EXISTS source_memory_candidate_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS memories_candidate_hash_idx
  ON memories(contact_id, source_memory_candidate_hash)
  WHERE source_memory_candidate_hash IS NOT NULL;

-- Pending memories (proposed by the AI, not yet approved) are listed in the UI.
CREATE INDEX IF NOT EXISTS memories_pending_idx
  ON memories(owner_approved, is_active);

-- --- Cross-source message dedupe -----------------------------------------
-- Non-unique: two different messages may legitimately have identical text.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS content_hash TEXT;
CREATE INDEX IF NOT EXISTS messages_content_hash_idx
  ON messages(conversation_id, content_hash);

-- --- Learning defaults ---------------------------------------------------
-- Learning is opt-out per conversation/contact; group chats are skipped in code.
ALTER TABLE conversations ALTER COLUMN learning_eligible SET DEFAULT true;
ALTER TABLE contacts ALTER COLUMN learning_eligible SET DEFAULT true;

-- --- Embedding lookup -----------------------------------------------
-- Unique (memory_id/example_id, embedding_model) indexes already exist from 0002.
