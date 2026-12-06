-- Remove messages that were stored twice (same conversation, direction, text and
-- timestamp) because the live webhook and history import use different message ids.
DELETE FROM messages a
 USING messages b
 WHERE a.conversation_id = b.conversation_id
   AND a.direction = b.direction
   AND a.normalized_text = b.normalized_text
   AND a.normalized_text <> ''
   AND a.sent_at BETWEEN b.sent_at - interval '5 seconds' AND b.sent_at + interval '5 seconds'
   AND a.ctid > b.ctid;
