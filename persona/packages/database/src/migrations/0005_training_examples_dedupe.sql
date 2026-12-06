-- Deduplicate training examples: the learning job re-scans a sliding window of recent
-- messages, so the same pair was inserted again on every new owner reply.
ALTER TABLE training_examples ADD COLUMN IF NOT EXISTS dedupe_hash TEXT;

UPDATE training_examples
   SET dedupe_hash = md5(
     contact_id::text || '|' ||
     lower(regexp_replace(incoming_text, '\s+', ' ', 'g')) || '|' ||
     lower(regexp_replace(owner_response_text, '\s+', ' ', 'g')) || '|' ||
     to_char(occurred_at, 'YYYY-MM-DD"T"HH24:MI:SS')
   )
 WHERE dedupe_hash IS NULL;

-- Keep only the earliest copy of each duplicated pair.
DELETE FROM training_examples a
 USING training_examples b
 WHERE a.dedupe_hash = b.dedupe_hash
   AND a.contact_id = b.contact_id
   AND a.ctid > b.ctid;

ALTER TABLE training_examples ALTER COLUMN dedupe_hash SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS training_examples_dedupe_idx
  ON training_examples(contact_id, dedupe_hash);
