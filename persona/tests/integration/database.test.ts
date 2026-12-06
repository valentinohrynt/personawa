import { afterAll, describe, expect, it } from 'vitest';
import { createDb, createPool, contacts, memories, type Database } from '@persona/database';
import { retrieveContactScopedMemories, embedMemory, type EmbeddingRuntime } from '@persona/memory';

const databaseUrl = process.env.DATABASE_URL ?? '';
const enabled = databaseUrl.length > 0;

describe.skipIf(!enabled)('database integration', () => {
  const pool = createPool(databaseUrl);
  const db: Database = createDb(pool);
  afterAll(async () => {
    await pool.end();
  });

  it('has pgvector and the memory embedding table', async () => {
    const ext = await pool.query(`SELECT extname FROM pg_extension WHERE extname = 'vector'`);
    expect(ext.rowCount).toBe(1);
    const table = await pool.query(`SELECT to_regclass('public.memory_embeddings') AS name`);
    expect(table.rows[0]?.name).toBe('memory_embeddings');
  });

  it('has the candidate-hash index and messages.content_hash column', async () => {
    const index = await pool.query(
      `SELECT indexname FROM pg_indexes WHERE indexname = 'memories_candidate_hash_idx'`,
    );
    expect(index.rowCount).toBe(1);
    const column = await pool.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_name = 'messages' AND column_name = 'content_hash'`,
    );
    expect(column.rowCount).toBe(1);
  });

  it('has the progressive training-turn key and partial unique index', async () => {
    const column = await pool.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'training_examples'
          AND column_name = 'inbound_turn_key'`,
    );
    expect(column.rowCount).toBe(1);
    const index = await pool.query(
      `SELECT indexname FROM pg_indexes
        WHERE schemaname = 'public' AND indexname = 'training_examples_inbound_turn_idx'`,
    );
    expect(index.rowCount).toBe(1);
  });

  it('stores a pending memory and removes it again', async () => {
    const inserted = await pool.query(
      `INSERT INTO memories (memory_type, content, confidence, owner_approved, is_active)
       VALUES ('semantic', $1, 0.5, false, false) RETURNING id`,
      [`integration test ${Date.now()}`],
    );
    expect(inserted.rowCount).toBe(1);
    await pool.query(`DELETE FROM memories WHERE id = $1`, [inserted.rows[0].id]);
  });

  it('stores a memory embedding and retrieves it with a deterministic test vector', async () => {
    const jid = `integration-${Date.now()}-${Math.random().toString(16).slice(2)}@s.whatsapp.net`;
    const [contact] = await db.insert(contacts).values({ jid }).returning({ id: contacts.id });
    expect(contact).toBeDefined();

    let memoryId: string | undefined;
    try {
      const [memory] = await db
        .insert(memories)
        .values({
          contactId: contact!.id,
          memoryType: 'semantic',
          content: 'integration-only memory embedding probe',
          ownerApproved: true,
          isActive: true,
        })
        .returning({ id: memories.id });
      memoryId = memory!.id;

      const runtime: EmbeddingRuntime = {
        model: 'integration-fake-3d',
        provider: {
          model: 'integration-fake-3d',
          async embedText() {
            return { vector: [1, 0, 0], dimensions: 3, model: 'integration-fake-3d' };
          },
          async embedBatch(texts: string[]) {
            return texts.map(() => ({ vector: [1, 0, 0], dimensions: 3, model: 'integration-fake-3d' }));
          },
        },
      };

      expect(await embedMemory(db, runtime, memoryId)).toBe(true);
      const retrieved = await retrieveContactScopedMemories(
        db,
        contact!.id,
        'embedding probe',
        [1, 0, 0],
        runtime.model,
      );
      expect(retrieved.map((row) => row.id)).toContain(memoryId);
    } finally {
      if (memoryId) await pool.query('DELETE FROM memories WHERE id = $1', [memoryId]);
      await pool.query('DELETE FROM contacts WHERE id = $1', [contact!.id]);
    }
  });
});
