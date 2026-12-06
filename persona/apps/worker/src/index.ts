import { Worker, Queue } from 'bullmq';
import { Redis } from 'ioredis';
import pino from 'pino';
import { loadConfig } from '@persona/config';
import { createDb, createPool, jobRecords } from '@persona/database';
import { embedMemory, embedTrainingExample, resolveEmbeddingProvider } from '@persona/memory';
import { TRANSCRIPT_UPDATES_CHANNEL } from '@persona/shared';
import { handleInboundMessageJob } from './handlers/inbound.js';
import { handleHistoryImportJob } from './handlers/history-import.js';
import { handleLearningJob } from './handlers/learning.js';
import { handleReconcileJob } from './handlers/reconcile.js';

async function main() {
  const config = loadConfig();
  const logger = pino({ level: config.LOG_LEVEL });
  const pool = createPool(config.DATABASE_URL);
  const db = createDb(pool);
  const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
  const notifyTranscriptUpdate = () => {
    void redis.publish(TRANSCRIPT_UPDATES_CHANNEL, '').catch(() => logger.warn('Could not publish transcript update'));
  };
  const embeddingQueue = new Queue('embedding', {
    connection: redis,
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: { count: 500 },
      // Keep terminal failures in BullMQ so they remain inspectable/retryable.
      removeOnFail: false,
    },
  });

  const enqueueEmbedding = async (kind: 'memory' | 'example', id: string, model: string) => {
    const modelKey = model.replace(/[^a-zA-Z0-9_-]/g, '_');
    const jobId = `embedding_${kind}_${id}_${modelKey}`;
    const existing = await embeddingQueue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === 'failed') {
        await existing.retry();
        return;
      }
      if (state !== 'completed') return;
      // A completed job may outlive a manually removed vector; free the stable ID
      // so the periodic scan can actually repair that missing row.
      await existing.remove();
    }
    await embeddingQueue.add(`embed-${kind}`, { kind, id }, { jobId });
  };

  // Repair embeddings that predate the worker, were lost by an older queue policy,
  // or became stale after the configured model changed. Stable job IDs make this
  // safe to repeat at startup and on the periodic scan.
  const enqueueMissingEmbeddings = async () => {
    const runtime = await resolveEmbeddingProvider(db, config.ENCRYPTION_KEY);
    if (!runtime) {
      logger.warn('embedding provider is not configured; missing embeddings remain queued for a later scan');
      return;
    }
    const missingMemories = await pool.query<{ id: string }>(
      `SELECT m.id FROM memories m
       WHERE m.is_active = TRUE
         AND NOT EXISTS (
           SELECT 1 FROM memory_embeddings e
           WHERE e.memory_id = m.id AND e.embedding_model = $1 AND e.is_active = TRUE
         )`,
      [runtime.model],
    );
    const missingExamples = await pool.query<{ id: string }>(
      `SELECT t.id FROM training_examples t
       WHERE t.approved = TRUE AND t.human_verified = TRUE AND t.privacy_status <> 'excluded'
         AND NOT EXISTS (
           SELECT 1 FROM training_example_embeddings e
           WHERE e.example_id = t.id AND e.embedding_model = $1 AND e.is_active = TRUE
         )`,
      [runtime.model],
    );
    for (const row of missingMemories.rows) await enqueueEmbedding('memory', row.id, runtime.model);
    for (const row of missingExamples.rows) await enqueueEmbedding('example', row.id, runtime.model);
    if (missingMemories.rowCount || missingExamples.rowCount) {
      logger.info({ memories: missingMemories.rowCount, examples: missingExamples.rowCount, model: runtime.model }, 'queued missing embeddings');
    }
  };
  await enqueueMissingEmbeddings().catch((err) => logger.error({ err: String(err) }, 'embedding backfill scan failed'));
  const embeddingScanTimer = setInterval(() => {
    void enqueueMissingEmbeddings().catch((err) => logger.error({ err: String(err) }, 'embedding backfill scan failed'));
  }, 5 * 60_000);
  embeddingScanTimer.unref();

  const recordJob = async (
    queueName: string,
    jobId: string,
    status: string,
    attempts: number,
    durationMs?: number,
    err?: unknown,
  ) => {
    await db.insert(jobRecords).values({
      queueName,
      jobId,
      status,
      attempts,
      durationMs: durationMs ?? null,
      errorCategory: err ? 'runtime' : null,
      sanitizedError: err ? String(err).slice(0, 300) : null,
    });
  };

  const inboundWorker = new Worker(
    'inbound-message',
    async (job) => {
      const t0 = Date.now();
      await handleInboundMessageJob(db, config, job.data, embeddingQueue);
      notifyTranscriptUpdate();
      await recordJob('inbound-message', job.id ?? '', 'completed', job.attemptsMade + 1, Date.now() - t0)
        .catch((err) => logger.error({ err: String(err) }, 'Failed to record inbound job completion'));
    },
    { connection: redis, concurrency: config.WORKER_CONCURRENCY },
  );

  const importWorker = new Worker(
    'history-import',
    async (job) => {
      const t0 = Date.now();
      await handleHistoryImportJob(db, config, job.data);
      notifyTranscriptUpdate();
      await recordJob('history-import', job.id ?? '', 'completed', job.attemptsMade + 1, Date.now() - t0);
    },
    { connection: redis, concurrency: 1 },
  );

  const learningWorker = new Worker(
    'learning',
    async (job) => {
      const t0 = Date.now();
      await handleLearningJob(db, job.data, embeddingQueue);
      await recordJob('learning', job.id ?? '', 'completed', job.attemptsMade + 1, Date.now() - t0);
    },
    { connection: redis, concurrency: 1 },
  );

  // Recurring reconciliation of "uncertain" sends (every 5 minutes).
  const reconcileQueue = new Queue('reconcile', { connection: redis });
  await reconcileQueue.upsertJobScheduler(
    'reconcile-uncertain-sends',
    { every: 5 * 60_000 },
    { name: 'reconcile', data: {} },
  );

  const reconcileWorker = new Worker(
    'reconcile',
    async (job) => {
      const t0 = Date.now();
      const result = await handleReconcileJob(db, config);
      logger.info(result, 'reconcile run');
      await recordJob('reconcile', job.id ?? '', 'completed', job.attemptsMade + 1, Date.now() - t0);
    },
    { connection: redis, concurrency: 1 },
  );

  // Embedding worker: turns memories/examples into vectors for retrieval.
  const embeddingWorker = new Worker(
    'embedding',
    async (job) => {
      const t0 = Date.now();
      const runtime = await resolveEmbeddingProvider(db, config.ENCRYPTION_KEY);
      if (!runtime) throw new Error('Embedding provider is not configured; retaining job for retry');
      const stored = job.data.kind === 'memory'
        ? await embedMemory(db, runtime, job.data.id)
        : await embedTrainingExample(db, runtime, job.data.id);
      if (!stored) throw new Error(`Embedding was not stored for ${job.data.kind} ${job.data.id}`);
      await recordJob('embedding', job.id ?? '', 'completed', job.attemptsMade + 1, Date.now() - t0);
    },
    { connection: redis, concurrency: 1 },
  );

  for (const [name, w] of [
    ['inbound-message', inboundWorker],
    ['history-import', importWorker],
    ['learning', learningWorker],
    ['embedding', embeddingWorker],
    ['reconcile', reconcileWorker],
  ] as const) {
    w.on('failed', async (job, err) => {
      logger.error({ queue: name, jobId: job?.id, err: String(err) }, 'Job failed');
      if (job) await recordJob(name, job.id ?? '', 'failed', job.attemptsMade, undefined, err)
        .catch((recordErr) => logger.error({ err: String(recordErr) }, 'Failed to record job failure'));
    });
  }

  logger.info('Persona Worker started');

  const shutdown = async () => {
    logger.info('Shutting down Persona Worker...');
    clearInterval(embeddingScanTimer);
    await Promise.all([inboundWorker.close(), importWorker.close(), learningWorker.close(), embeddingWorker.close(), reconcileWorker.close()]);
    await embeddingQueue.close();
    await reconcileQueue.close();
    redis.disconnect();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Fatal worker error:', err);
  process.exit(1);
});
