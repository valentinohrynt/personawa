import { Router } from 'express';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { memories, memoryVersions, trainingExamples, type Database } from '@persona/database';
import { evaluateStyleMetrics, exportDatasetFormat } from '@persona/memory';
import { AI_PROVIDER_TYPES, MEMORY_TYPES } from '@persona/shared';
import type { AppConfig } from '@persona/config';
import { generateConversationReply } from '../services/orchestrator.js';

export function createMemoriesAndDatasetsRouter(db: Database, config: AppConfig): Router {
  const router = Router();
  // The database may be one migration behind during a no-data-change deployment.
  // Read the optional turn key from the row JSON so PostgreSQL works both before
  // and after 0010 adds the physical column.
  const trainingDatasetSelection = {
    id: trainingExamples.id,
    conversationId: trainingExamples.conversationId,
    contactId: trainingExamples.contactId,
    contextTurns: trainingExamples.contextTurns,
    incomingText: trainingExamples.incomingText,
    ownerResponseText: trainingExamples.ownerResponseText,
    language: trainingExamples.language,
    relationshipScope: trainingExamples.relationshipScope,
    sourceMessageIds: trainingExamples.sourceMessageIds,
    dedupeHash: trainingExamples.dedupeHash,
    inboundTurnKey: sql<string | null>`to_jsonb(${trainingExamples})->>'inbound_turn_key'`,
    qualityScore: trainingExamples.qualityScore,
    privacyStatus: trainingExamples.privacyStatus,
    humanVerified: trainingExamples.humanVerified,
    approved: trainingExamples.approved,
    split: trainingExamples.split,
    occurredAt: trainingExamples.occurredAt,
    createdAt: trainingExamples.createdAt,
  };

  router.get('/memories', async (req, res) => {
    const contactId = typeof req.query.contactId === 'string' ? req.query.contactId : undefined;
    const rows = contactId
      ? await db.select().from(memories).where(eq(memories.contactId, contactId)).orderBy(desc(memories.updatedAt)).limit(200)
      : await db.select().from(memories).orderBy(desc(memories.updatedAt)).limit(200);
    res.json({ memories: rows });
  });

  router.post('/memories', async (req, res) => {
    const parsed = z.object({
      contactId: z.string().uuid().nullable().optional(),
      memoryType: z.enum(MEMORY_TYPES),
      content: z.string().min(1).max(2000),
      confidence: z.number().min(0).max(1).default(0.9),
      ownerApproved: z.boolean().default(true),
    }).safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Invalid memory' });
    const [created] = await db.insert(memories).values({
      contactId: parsed.data.contactId ?? null,
      memoryType: parsed.data.memoryType,
      content: parsed.data.content,
      confidence: parsed.data.confidence,
      ownerApproved: parsed.data.ownerApproved,
    }).returning();
    res.json({ memory: created });
  });

  router.patch('/memories/:id', async (req, res) => {
    const parsed = z.object({ content: z.string().min(1).optional(), ownerApproved: z.boolean().optional(), isActive: z.boolean().optional() }).safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Invalid update' });
    const [existing] = await db.select().from(memories).where(eq(memories.id, req.params.id)).limit(1);
    if (!existing) return void res.status(404).json({ error: 'Memory not found' });
    if (parsed.data.content && parsed.data.content !== existing.content) {
      await db.insert(memoryVersions).values({ memoryId: existing.id, previousContent: existing.content });
    }
    const [updated] = await db.update(memories).set({ ...parsed.data, updatedAt: new Date() }).where(eq(memories.id, req.params.id)).returning();
    res.json({ memory: updated });
  });

  router.delete('/memories/:id', async (req, res) => {
    await db.delete(memories).where(eq(memories.id, req.params.id));
    res.json({ ok: true });
  });

  router.get('/datasets', async (_req, res) => {
    const rows = await db
      .select(trainingDatasetSelection)
      .from(trainingExamples)
      .where(and(eq(trainingExamples.approved, true), eq(trainingExamples.humanVerified, true), ne(trainingExamples.privacyStatus, 'excluded')))
      .orderBy(
        desc(trainingExamples.occurredAt),
        desc(trainingExamples.createdAt),
      )
      .limit(10_000);
    const seenTurns = new Set<string>();
    const examples = rows.filter((row) => {
      if (!row.inboundTurnKey) return true;
      const key = `${row.contactId}|${row.inboundTurnKey}`;
      if (seenTurns.has(key)) return false;
      seenTurns.add(key);
      return true;
    }).slice(0, 200);
    res.json({ examples });
  });

  router.get('/datasets/export', async (req, res) => {
    const format = z.enum(['json', 'jsonl', 'csv', 'openai_sft', 'gemini_sft']).catch('jsonl').parse(req.query.format);
    const rows = await db
      .select(trainingDatasetSelection)
      .from(trainingExamples)
      .where(and(eq(trainingExamples.approved, true), eq(trainingExamples.humanVerified, true), ne(trainingExamples.privacyStatus, 'excluded')))
      .orderBy(
        desc(trainingExamples.occurredAt),
        desc(trainingExamples.createdAt),
      )
      .limit(10_000);
    const seenTurns = new Set<string>();
    const examples = rows.filter((row) => {
      if (!row.inboundTurnKey) return true;
      const key = `${row.contactId}|${row.inboundTurnKey}`;
      if (seenTurns.has(key)) return false;
      seenTurns.add(key);
      return true;
    });
    const body = exportDatasetFormat(examples, format);
    res.setHeader('Content-Type', format === 'csv' ? 'text/csv' : 'application/json');
    res.send(body);
  });

  router.post('/playground', async (req, res) => {
    const parsed = z.object({
      conversationId: z.string().uuid(),
      simulatedMessage: z.string().min(1),
      providerSlug: z.enum(AI_PROVIDER_TYPES).optional(),
    }).safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Invalid playground request' });
    try {
      res.json(await generateConversationReply(db, config, parsed.data.conversationId, {
        dryRun: true,
        simulatedMessage: parsed.data.simulatedMessage,
        overrideProviderSlug: parsed.data.providerSlug,
      }));
    } catch (err) {
      res.status(500).json({ error: String(err) });
    }
  });

  router.post('/evaluation/run', async (req, res) => {
    const parsed = z.object({ samples: z.array(z.object({ expected: z.string(), generated: z.string() })).min(1) }).safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Samples array required' });
    res.json({ metrics: evaluateStyleMetrics(parsed.data.samples, [config.ENCRYPTION_KEY, config.SESSION_SECRET]) });
  });

  return router;
}
