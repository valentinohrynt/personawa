// Clears settled (completed/failed) jobs that can block new jobs sharing the same
// jobId, and reports queue counts. Uses the BullMQ API (Redis key types differ).
// Usage: node scripts/purge-queue.mjs
import fs from 'node:fs';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

let redisUrl = process.env.REDIS_URL;
if (!redisUrl && fs.existsSync('.env')) {
  redisUrl = /^REDIS_URL=(.*)$/m.exec(fs.readFileSync('.env', 'utf8'))?.[1]?.trim();
}
redisUrl ||= 'redis://localhost:6379';

const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
const names = ['inbound-message', 'history-import', 'learning', 'embedding'];

for (const name of names) {
  const q = new Queue(name, { connection });
  const before = await q.getJobCounts('wait', 'active', 'delayed', 'completed', 'failed');
  console.log(`${name} before ${JSON.stringify(before)}`);

  if (name === 'inbound-message') {
    const c = await q.clean(0, 10_000, 'completed');
    const f = await q.clean(0, 10_000, 'failed');
    console.log(`  cleaned completed=${c.length} failed=${f.length}`);
  }

  const after = await q.getJobCounts('wait', 'active', 'delayed', 'completed', 'failed');
  console.log(`${name} after  ${JSON.stringify(after)}`);
  await q.close();
}

connection.disconnect();
