-- Save the first known text for audit and use the currently visible text in
-- the transcript. This field is intentionally omitted from the API schema.
ALTER TABLE messages ADD COLUMN original_text_before_edit TEXT;

CREATE VIEW whatsapp_message_changes AS
SELECT id, received_at,
       event_type = 'message.revoked' AS revoked,
       lower(coalesce(nullif(payload->>'chat_id', ''), payload->>'revoked_chat')) AS chat_jid,
       lower(nullif(payload->>'chat_lid', '')) AS chat_lid,
       coalesce(payload->>'original_message_id', payload->>'revoked_message_id') AS target_id,
       payload->>'id' AS event_message_id,
       CASE WHEN coalesce(payload->>'is_from_me', payload->>'revoked_from_me') = 'true'
         THEN 'outbound' ELSE 'inbound' END AS direction,
       payload->>'body' AS body,
       CASE WHEN pg_input_is_valid(payload->>'timestamp', 'timestamp with time zone')
         THEN (payload->>'timestamp')::timestamptz ELSE received_at END AS happened_at
FROM message_events
WHERE event_type = 'message.revoked' AND nullif(payload->>'revoked_message_id', '') IS NOT NULL
   OR event_type = 'message.edited' AND nullif(payload->>'original_message_id', '') IS NOT NULL
      AND jsonb_typeof(payload->'body') = 'string';

CREATE INDEX message_events_whatsapp_change_target_idx
  ON message_events ((coalesce(payload->>'original_message_id', payload->>'revoked_message_id')))
  WHERE event_type IN ('message.edited', 'message.revoked');

CREATE FUNCTION latest_whatsapp_message_change(conversation_id UUID, chat_jid TEXT, contact_lid TEXT, target_id TEXT, direction TEXT)
RETURNS SETOF whatsapp_message_changes LANGUAGE sql STABLE AS $$
  SELECT w.* FROM whatsapp_message_changes w
  WHERE w.target_id = $4 AND (w.chat_jid IN ($2, $3) OR w.chat_lid IN ($2, $3))
    AND (w.direction = $5 OR NOT EXISTS (
      SELECT 1 FROM messages m WHERE m.conversation_id = $1 AND m.external_message_id = $4
        AND m.direction <> $5 AND m.duplicate_of_id IS NULL
        AND m.source IN ('webhook', 'gowa_history', 'dashboard')
    ))
  ORDER BY w.revoked DESC, w.happened_at DESC, w.received_at DESC, w.id DESC
  LIMIT 1;
$$;

-- The conversation lock serializes message storage and mutation replay, so a
-- change that arrives during import or before its original is also applied.
CREATE FUNCTION apply_pending_whatsapp_message_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  chat RECORD;
  change whatsapp_message_changes%ROWTYPE;
  known_author TEXT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.conversation_id::text, 0));
  IF NEW.direction = 'outbound' THEN
    SELECT authorship INTO known_author FROM outgoing_messages
    WHERE conversation_id = NEW.conversation_id AND external_message_id = NEW.external_message_id
    ORDER BY sent_at DESC NULLS LAST, created_at DESC, id LIMIT 1;
    IF FOUND THEN
      NEW.authorship := known_author;
      NEW.learning_eligible := NEW.learning_eligible AND known_author IN ('owner_human', 'ai_approved_edited');
    END IF;
  END IF;
  SELECT c.chat_jid, p.lid INTO chat FROM conversations c JOIN contacts p ON p.id = c.contact_id
  WHERE c.id = NEW.conversation_id;
  SELECT * INTO change FROM latest_whatsapp_message_change(NEW.conversation_id, chat.chat_jid, chat.lid, NEW.external_message_id, NEW.direction);
  IF FOUND THEN
    IF change.revoked THEN
      NEW.is_deleted := TRUE;
    ELSE
      NEW.original_text_before_edit := NEW.original_text;
      NEW.original_text := change.body;
      NEW.normalized_text := btrim(change.body);
      NEW.is_edited := TRUE;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER apply_pending_whatsapp_message_change BEFORE INSERT ON messages
FOR EACH ROW WHEN (NEW.source IN ('webhook', 'gowa_history', 'dashboard'))
EXECUTE FUNCTION apply_pending_whatsapp_message_change();

-- A send receipt can attach the external ID after the history row was saved.
CREATE FUNCTION apply_whatsapp_send_authorship() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  affected_examples UUID[];
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.conversation_id::text, 0));
  WITH corrected AS (
    UPDATE messages SET authorship = NEW.authorship,
      learning_eligible = learning_eligible AND NEW.authorship IN ('owner_human', 'ai_approved_edited')
    WHERE conversation_id = NEW.conversation_id AND direction = 'outbound'
      AND external_message_id = NEW.external_message_id AND authorship <> NEW.authorship
      AND source IN ('webhook', 'gowa_history', 'dashboard')
    RETURNING id
  ), archived AS (
    UPDATE training_examples t SET approved = FALSE
    WHERE t.conversation_id = NEW.conversation_id AND t.approved
      AND NEW.authorship NOT IN ('owner_human', 'ai_approved_edited')
      AND EXISTS (SELECT 1 FROM corrected m WHERE t.source_message_ids ? m.id::text)
    RETURNING id
  ) SELECT array_agg(id) INTO affected_examples FROM archived;
  UPDATE training_example_embeddings SET is_active = FALSE WHERE example_id = ANY(affected_examples) AND is_active;
  RETURN NEW;
END;
$$;

CREATE TRIGGER apply_whatsapp_send_authorship AFTER INSERT OR UPDATE OF external_message_id, authorship ON outgoing_messages
FOR EACH ROW WHEN (NEW.external_message_id IS NOT NULL) EXECUTE FUNCTION apply_whatsapp_send_authorship();

CREATE FUNCTION replay_whatsapp_message_change(event_id UUID) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  event whatsapp_message_changes%ROWTYPE;
  change whatsapp_message_changes%ROWTYPE;
  chat RECORD;
  previous RECORD;
  affected INTEGER := 0;
  changed_ids UUID[];
  changed_texts TEXT[];
  affected_examples UUID[];
BEGIN
  SELECT * INTO event FROM whatsapp_message_changes WHERE id = event_id;
  IF NOT FOUND THEN RETURN 0; END IF;

  FOR chat IN SELECT c.id, c.chat_jid, p.lid FROM conversations c JOIN contacts p ON p.id = c.contact_id
    WHERE c.chat_jid IN (event.chat_jid, event.chat_lid) OR p.lid IN (event.chat_jid, event.chat_lid)
    ORDER BY c.id
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(chat.id::text, 0));
    change := event;
    changed_ids := ARRAY[]::UUID[];
    changed_texts := ARRAY[]::TEXT[];

    FOR previous IN SELECT m.id, m.original_text, w AS applicable FROM messages m
      CROSS JOIN LATERAL latest_whatsapp_message_change(chat.id, chat.chat_jid, chat.lid, event.target_id, m.direction) w
      WHERE m.conversation_id = chat.id AND m.external_message_id = event.target_id
        AND m.source IN ('webhook', 'gowa_history', 'dashboard') AND NOT m.is_deleted
        AND (w.revoked OR NOT m.is_edited OR m.original_text IS DISTINCT FROM w.body)
    LOOP
      change := previous.applicable;
      UPDATE messages SET
        is_deleted = change.revoked,
        is_edited = is_edited OR NOT change.revoked,
        original_text_before_edit = CASE WHEN change.revoked THEN original_text_before_edit ELSE coalesce(original_text_before_edit, original_text) END,
        original_text = CASE WHEN change.revoked THEN original_text ELSE change.body END,
        normalized_text = CASE WHEN change.revoked THEN normalized_text ELSE btrim(change.body) END
      WHERE id = previous.id;
      changed_ids := array_append(changed_ids, previous.id);
      IF btrim(previous.original_text) <> '' THEN
        changed_texts := array_append(changed_texts, btrim(previous.original_text));
      END IF;
    END LOOP;

    -- The old receiver stored the edit event itself as a second chat message.
    FOR previous IN UPDATE messages SET is_deleted = TRUE
      WHERE conversation_id = chat.id AND external_message_id = event.event_message_id
        AND external_message_id <> event.target_id AND source = 'webhook' AND NOT is_deleted
      RETURNING id, original_text
    LOOP
      changed_ids := array_append(changed_ids, previous.id);
    END LOOP;

    IF cardinality(changed_ids) = 0 THEN CONTINUE; END IF;
    affected := affected + cardinality(changed_ids);

    UPDATE messages SET quoted_text = CASE WHEN change.revoked THEN NULL ELSE change.body END
    WHERE conversation_id = chat.id AND quoted_external_id = event.target_id;

    WITH archived AS (
      UPDATE training_examples t SET approved = FALSE
      WHERE t.conversation_id = chat.id AND t.approved AND (
        t.source_message_ids ?| ARRAY(SELECT unnest(changed_ids)::text)
        OR EXISTS (SELECT 1 FROM jsonb_array_elements(t.context_turns) AS turn(value)
             WHERE turn.value->>'text' = ANY(changed_texts))
      ) RETURNING id
    ) SELECT array_agg(id) INTO affected_examples FROM archived;

    UPDATE training_example_embeddings SET is_active = FALSE WHERE example_id = ANY(affected_examples) AND is_active;
    UPDATE memories SET is_active = FALSE, updated_at = now() WHERE source_message_id = ANY(changed_ids) AND is_active;

    INSERT INTO conversation_states(conversation_id, revision) VALUES (chat.id, 1)
    ON CONFLICT (conversation_id) DO UPDATE SET revision = conversation_states.revision + 1, updated_at = now();
    UPDATE ai_generations SET status = 'discarded_stale' WHERE conversation_id = chat.id AND status = 'pending_review';
  END LOOP;
  RETURN affected;
END;
$$;

-- Recover mutations already received by the older webhook receiver.
SELECT replay_whatsapp_message_change(id) FROM whatsapp_message_changes;
