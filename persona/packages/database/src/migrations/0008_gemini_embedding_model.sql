-- Upgrade only the retired Gemini embedding default. Preserve an owner's explicit
-- provider/model choice; the old default never successfully produced vectors.
UPDATE settings
SET value = to_jsonb('gemini-embedding-001'::text), updated_at = NOW()
WHERE key = 'embedding_model'
  AND value = to_jsonb('text-embedding-004'::text)
  AND EXISTS (
    SELECT 1
    FROM settings provider
    WHERE provider.key = 'embedding_provider'
      AND provider.value = to_jsonb('gemini'::text)
  );