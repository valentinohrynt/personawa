import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

export const QUEUE_NAMES = {
  INBOUND_MESSAGE: 'inbound-message',
  HISTORY_IMPORT: 'history-import',
  LEARNING: 'learning',
  EMBEDDING: 'embedding',
} as const;

export interface AppQueues {
  redis: Redis;
  inbound: Queue;
  historyImport: Queue;
  learning: Queue;
  embedding: Queue;
  close: () => Promise<void>;
}

/**
 * Durable retry policy for every background queue: 3 attempts with exponential
 * backoff. Jobs are idempotent (webhook dedupe, import checkpoints, ledger keys),
 * so re-running a failed attempt cannot duplicate writes or messages.
 */
export const DEFAULT_JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 5_000 },
  removeOnComplete: { count: 100 },
  removeOnFail: { count: 500 },
};

export async function enqueueInboundReply(
  queue: Queue,
  data: { conversationId: string; messageId: string },
  bufferMs: number,
): Promise<void> {
  await queue.add('process-inbound', data, {
    jobId: `inbound-${data.messageId}`,
    delay: bufferMs,
    // Replace a delayed burst atomically and retain one successor during generation.
    deduplication: { id: data.conversationId, replace: true, keepLastIfActive: true },
  });
}

export function createQueues(redisUrl: string): AppQueues {
  const redis = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const opts = { connection: redis, defaultJobOptions: DEFAULT_JOB_OPTIONS };
  const inbound = new Queue(QUEUE_NAMES.INBOUND_MESSAGE, opts);
  const historyImport = new Queue(QUEUE_NAMES.HISTORY_IMPORT, opts);
  const learning = new Queue(QUEUE_NAMES.LEARNING, opts);
  const embedding = new Queue(QUEUE_NAMES.EMBEDDING, opts);

  return {
    redis,
    inbound,
    historyImport,
    learning,
    embedding,
    async close() {
      await Promise.all([
        inbound.close(),
        historyImport.close(),
        learning.close(),
        embedding.close(),
      ]);
      redis.disconnect();
    },
  };
}
