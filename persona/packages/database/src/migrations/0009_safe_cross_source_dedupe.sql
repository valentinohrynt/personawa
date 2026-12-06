-- Restrict the legacy five-second text heuristic to pairs with distinct, known
-- ingestion sources. Preserve repeated identical messages received by one source.
DELETE FROM messages a
USING messages b
WHERE a.conversation_id = b.conversation_id
  AND a.direction = b.direction
  AND a.normalized_text = b.normalized_text
  AND a.normalized_text <> ''
  AND a.source <> b.source
  AND a.source IN ('webhook', 'gowa_history')
  AND b.source IN ('webhook', 'gowa_history')
  AND a.sent_at BETWEEN b.sent_at - interval '5 seconds' AND b.sent_at + interval '5 seconds'
  AND a.ctid > b.ctid;