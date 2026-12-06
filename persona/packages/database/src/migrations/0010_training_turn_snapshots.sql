-- A learner re-scan can append owner replies to the same inbound turn. Remove only
-- rows whose ordered source IDs are strict prefixes, and only when inbound and
-- outbound message counts show that the suffix consists entirely of owner messages.
-- Repeated text or matching second-level timestamps are deliberately not dedupe keys.
ALTER TABLE training_examples ADD COLUMN IF NOT EXISTS inbound_turn_key TEXT;

CREATE TEMP TABLE training_snapshot_candidates ON COMMIT DROP AS
SELECT t.id,
       t.conversation_id,
       t.contact_id,
       t.source_message_ids,
       jsonb_array_length(t.source_message_ids) AS source_count,
       counts.inbound_count,
       counts.outbound_count,
       counts.inbound_ids
FROM training_examples t
CROSS JOIN LATERAL (
  SELECT count(*) FILTER (WHERE m.direction = 'inbound')::integer AS inbound_count,
         count(*) FILTER (WHERE m.direction = 'outbound')::integer AS outbound_count,
          array_agg(m.id ORDER BY m.id) FILTER (WHERE m.direction = 'inbound') AS inbound_ids
  FROM jsonb_array_elements_text(t.source_message_ids) WITH ORDINALITY AS e(value, ord)
  JOIN messages m ON m.id = e.value::uuid
) counts;

CREATE TEMP TABLE training_snapshot_merge ON COMMIT DROP AS
WITH matches AS (
SELECT shorter.id AS member_id,
       longer.id AS root_id,
       longer.source_count AS root_source_count
FROM training_snapshot_candidates shorter
JOIN training_snapshot_candidates longer
  ON shorter.id <> longer.id
 AND shorter.conversation_id = longer.conversation_id
 AND shorter.contact_id = longer.contact_id
 AND shorter.inbound_ids = longer.inbound_ids
        AND longer.outbound_count = longer.source_count - longer.inbound_count
 AND shorter.inbound_count > 0
 AND shorter.source_count < longer.source_count
 AND shorter.outbound_count = shorter.source_count - shorter.inbound_count
 AND longer.outbound_count = longer.source_count - longer.inbound_count
 AND shorter.source_message_ids = (
   SELECT jsonb_agg(e.value ORDER BY e.ord)
   FROM jsonb_array_elements(longer.source_message_ids) WITH ORDINALITY AS e(value, ord)
   WHERE e.ord <= shorter.source_count
 )
-- Only merge into the maximal snapshot when each extension in the chain adds
-- strictly owner-authored messages to this same inbound turn.
WHERE NOT EXISTS (
  SELECT 1
  FROM training_snapshot_candidates later
  WHERE later.id <> longer.id
    AND later.conversation_id = longer.conversation_id
    AND later.contact_id = longer.contact_id
    AND later.inbound_ids = longer.inbound_ids
    AND later.inbound_count > 0
    AND later.outbound_count = later.source_count - later.inbound_count
    AND later.source_count > longer.source_count
    AND longer.source_message_ids = (
      SELECT jsonb_agg(e.value ORDER BY e.ord)
      FROM jsonb_array_elements(later.source_message_ids) WITH ORDINALITY AS e(value, ord)
      WHERE e.ord <= longer.source_count
    )
)
), max_sizes AS (
  SELECT member_id, max(root_source_count) AS root_source_count
  FROM matches
  GROUP BY member_id
), maximal_roots AS (
  SELECT matches.member_id, max_sizes.root_source_count
  FROM matches
  JOIN max_sizes USING (member_id)
  WHERE matches.root_source_count = max_sizes.root_source_count
  GROUP BY matches.member_id, max_sizes.root_source_count
  HAVING count(*) = 1
)
SELECT matches.member_id, matches.root_id
FROM matches
JOIN maximal_roots
  ON maximal_roots.member_id = matches.member_id
 AND maximal_roots.root_source_count = matches.root_source_count;

-- Give keepers a turn key and hash before removing prefixes, avoiding collisions
-- with the legacy contact/dedupe_hash unique index during migration.
WITH keeper_keys AS (
  SELECT c.id,
         c.contact_id,
         'training-turn-v1:' || c.contact_id::text || '|' || array_to_string(c.inbound_ids, ',') AS base_key
  FROM training_snapshot_candidates c
  WHERE c.inbound_count > 0
    AND NOT EXISTS (SELECT 1 FROM training_snapshot_merge m WHERE m.member_id = c.id)
), unique_keys AS (
  SELECT id,
         contact_id,
         CASE WHEN count(*) OVER (PARTITION BY contact_id, base_key) > 1
              THEN base_key || '|row:' || id::text
              ELSE base_key END AS turn_key
  FROM keeper_keys
)
UPDATE training_examples t
SET inbound_turn_key = u.turn_key,
    dedupe_hash = u.turn_key
FROM unique_keys u
WHERE t.id = u.id;

UPDATE training_examples
SET inbound_turn_key = 'training-legacy-v1:' || id::text,
    dedupe_hash = 'training-legacy-v1:' || id::text
WHERE inbound_turn_key IS NULL;

DELETE FROM training_examples t
USING training_snapshot_merge m
WHERE t.id = m.member_id;

CREATE UNIQUE INDEX IF NOT EXISTS training_examples_inbound_turn_idx
  ON training_examples(contact_id, inbound_turn_key);