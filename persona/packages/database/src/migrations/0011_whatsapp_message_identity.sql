ALTER TABLE messages ADD COLUMN duplicate_of_id UUID;

-- Match the WhatsApp ID within the conversation and direction. The webhook
-- uses the device JID, while history and dashboard use the GOWA slot alias.
WITH copies AS (
  SELECT id, first_value(id) OVER (
    PARTITION BY conversation_id, direction, external_message_id
    ORDER BY is_deleted DESC, is_edited DESC, (processing_status = 'reply_processed') DESC,
             CASE source WHEN 'webhook' THEN 0 WHEN 'dashboard' THEN 1 ELSE 2 END,
             created_at, id
  ) AS canonical_id
  FROM messages WHERE source IN ('webhook', 'gowa_history', 'dashboard')
)
UPDATE messages m SET duplicate_of_id = c.canonical_id
FROM copies c WHERE m.id = c.id AND c.id <> c.canonical_id;

CREATE UNIQUE INDEX messages_whatsapp_identity_idx
  ON messages(conversation_id, direction, external_message_id)
  WHERE duplicate_of_id IS NULL AND source IN ('webhook', 'gowa_history', 'dashboard');

WITH authored AS (
  SELECT DISTINCT ON (m.id) m.id, o.authorship
  FROM messages m JOIN outgoing_messages o
    ON o.conversation_id = m.conversation_id AND o.external_message_id = m.external_message_id
  WHERE m.direction = 'outbound' AND m.source IN ('gowa_history', 'webhook', 'dashboard')
  ORDER BY m.id, o.sent_at DESC NULLS LAST, o.created_at DESC, o.id
)
UPDATE messages m
SET authorship = a.authorship,
    learning_eligible = m.learning_eligible AND a.authorship IN ('owner_human', 'ai_approved_edited')
FROM authored a WHERE m.id = a.id;

-- Archive contaminated examples by approval status, keeping the source rows
-- and their previous evidence available in the database.
UPDATE training_examples t SET approved = FALSE
WHERE approved AND EXISTS (
  SELECT 1 FROM messages m
  WHERE m.conversation_id = t.conversation_id AND t.source_message_ids ? m.id::text
    AND (m.duplicate_of_id IS NOT NULL
         OR (m.direction = 'outbound' AND m.authorship NOT IN ('owner_human', 'ai_approved_edited')))
);

-- Older scans could start in the middle of the incoming turn. When the exact
-- same owner messages answer both examples, retain the complete incoming turn.
WITH evidence AS (
  SELECT t.id, t.conversation_id, t.created_at, t.quality_score,
         array_agg(m.id ORDER BY e.ord) FILTER (WHERE m.direction = 'inbound') AS incoming_ids,
         array_agg(m.id ORDER BY e.ord) FILTER (WHERE m.direction = 'outbound') AS reply_ids
  FROM training_examples t
  CROSS JOIN LATERAL jsonb_array_elements_text(t.source_message_ids) WITH ORDINALITY e(id, ord)
  JOIN messages m ON m.id::text = e.id AND m.conversation_id = t.conversation_id
  WHERE t.approved
  GROUP BY t.id
  HAVING count(*) = jsonb_array_length(t.source_message_ids)
)
UPDATE training_examples t SET approved = FALSE
FROM evidence a WHERE t.id = a.id AND a.incoming_ids IS NOT NULL AND a.reply_ids IS NOT NULL
AND EXISTS (
  SELECT 1 FROM evidence b
  WHERE b.conversation_id = a.conversation_id AND b.reply_ids = a.reply_ids
    AND (
      (cardinality(b.incoming_ids) > cardinality(a.incoming_ids)
        AND b.incoming_ids[cardinality(b.incoming_ids) - cardinality(a.incoming_ids) + 1:] = a.incoming_ids)
      OR (b.incoming_ids = a.incoming_ids
        AND (b.quality_score, b.created_at, b.id) > (a.quality_score, a.created_at, a.id))
    )
);

UPDATE training_example_embeddings e SET is_active = FALSE
FROM training_examples t WHERE t.id = e.example_id AND NOT t.approved AND e.is_active;
