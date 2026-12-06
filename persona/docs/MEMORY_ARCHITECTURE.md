# Memory Architecture

Persona maintains multi-layer memory in PostgreSQL + `pgvector`:
- **Short-term**: Token-budgeted recent conversation window.
- **Working**: `conversation_states` (topic, unresolved questions, revision counter, takeover status).
- **Episodic / Semantic / Relationship / Style / Behavioral**: Stored in `memories` and `memory_versions` with provenance, confidence, and optional `expires_at`.
- **Embeddings**: `memory_embeddings` and `training_example_embeddings` store `embedding_model` and `dimensions` alongside `is_active` so model changes never corrupt active indexes.
- **Gemini embeddings**: The default model is `gemini-embedding-001` (3072 dimensions). The worker periodically finds missing vectors and enqueues stable, retryable jobs; failed jobs are retained for inspection. PostgreSQL uses exact vector-distance scans because the vector column is not fixed to one dimension.
- **Isolation**: `retrieveContactScopedMemories` and `retrieveStyleExamples` enforce `contact_id` filtering at the SQL query level.

Cross-source message deduplication at ingest and in migration `0009` is limited to matching webhook/history-import pairs. The original `0006` cleanup migration used a five-second same-text heuristic and was already applied before this restriction; migration `0009` only cleans surviving known cross-source pairs and cannot restore same-source repeated messages removed by `0006`. Review backups if any same-source repeats appear to have been affected.
