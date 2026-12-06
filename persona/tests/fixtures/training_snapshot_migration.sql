\set ON_ERROR_STOP on
BEGIN;

CREATE TABLE contacts (id uuid PRIMARY KEY);
CREATE TABLE conversations (id uuid PRIMARY KEY);
CREATE TABLE messages (id uuid PRIMARY KEY, direction text NOT NULL);
CREATE TABLE training_examples (
  id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  context_turns jsonb NOT NULL,
  incoming_text text NOT NULL,
  owner_response_text text NOT NULL,
  source_message_ids jsonb NOT NULL,
  dedupe_hash text NOT NULL,
  quality_score real NOT NULL DEFAULT 0.7,
  privacy_status text NOT NULL DEFAULT 'clean',
  human_verified boolean NOT NULL DEFAULT true,
  approved boolean NOT NULL DEFAULT true,
  split text NOT NULL DEFAULT 'train',
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX training_examples_dedupe_idx ON training_examples(contact_id, dedupe_hash);
CREATE TABLE training_example_embeddings (
  id uuid PRIMARY KEY,
  example_id uuid NOT NULL REFERENCES training_examples(id) ON DELETE CASCADE
);

INSERT INTO contacts VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
INSERT INTO conversations VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
INSERT INTO messages VALUES
  ('11111111-1111-4111-8111-111111111111', 'inbound'),
  ('22222222-2222-4222-8222-222222222222', 'outbound'),
  ('33333333-3333-4333-8333-333333333333', 'outbound'),
  ('44444444-4444-4444-8444-444444444444', 'outbound'),
  ('55555555-5555-4555-8555-555555555555', 'inbound'),
  ('66666666-6666-4666-8666-666666666666', 'outbound');

-- A and B are progressive snapshots for one inbound turn: A is a strict prefix of B.
-- C has the same inbound ID but a divergent message path and must be retained.
-- D repeats the same visible text for a different inbound ID and must be retained.
INSERT INTO training_examples (
  id, conversation_id, contact_id, context_turns, incoming_text, owner_response_text,
  source_message_ids, dedupe_hash, occurred_at
) VALUES
  ('77777777-7777-4777-8777-777777777777', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '[]', 'same visible text', 'short snapshot', '["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"]', 'legacy-a', '2026-01-01T00:00:01Z'),
  ('88888888-8888-4888-8888-888888888888', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '[]', 'same visible text', 'long snapshot', '["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"]', 'legacy-b', '2026-01-01T00:00:02Z'),
  ('99999999-9999-4999-8999-999999999999', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '[]', 'same visible text', 'different branch', '["11111111-1111-4111-8111-111111111111", "44444444-4444-4444-8444-444444444444"]', 'legacy-c', '2026-01-01T00:00:03Z'),
  ('aaaaaaaa-1111-4111-8111-111111111111', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '[]', 'same visible text', 'different real inbound turn', '["55555555-5555-4555-8555-555555555555", "66666666-6666-4666-8666-666666666666"]', 'legacy-d', '2026-01-01T00:00:04Z');
INSERT INTO training_example_embeddings VALUES
  ('bbbbbbbb-1111-4111-8111-111111111111', '77777777-7777-4777-8777-777777777777');

\i /tmp/0010_training_turn_snapshots.sql

DO $$
BEGIN
  IF (SELECT count(*) FROM training_examples) <> 3 THEN
    RAISE EXCEPTION 'expected 3 preserved training turns after snapshot collapse';
  END IF;
  IF EXISTS (SELECT 1 FROM training_examples WHERE id = '77777777-7777-4777-8777-777777777777') THEN
    RAISE EXCEPTION 'strict-prefix snapshot was not removed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM training_examples WHERE id = '88888888-8888-4888-8888-888888888888') THEN
    RAISE EXCEPTION 'longest snapshot was not preserved';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM training_examples WHERE id = '99999999-9999-4999-8999-999999999999') THEN
    RAISE EXCEPTION 'divergent message branch was incorrectly removed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM training_examples WHERE id = 'aaaaaaaa-1111-4111-8111-111111111111') THEN
    RAISE EXCEPTION 'separate repeated-text inbound turn was incorrectly removed';
  END IF;
  IF EXISTS (SELECT 1 FROM training_example_embeddings WHERE id = 'bbbbbbbb-1111-4111-8111-111111111111') THEN
    RAISE EXCEPTION 'orphan embedding for deleted snapshot remains';
  END IF;
  IF (SELECT count(DISTINCT inbound_turn_key) FROM training_examples WHERE inbound_turn_key IS NOT NULL) <> 3 THEN
    RAISE EXCEPTION 'retained turns do not have distinct keys';
  END IF;
END $$;

ROLLBACK;