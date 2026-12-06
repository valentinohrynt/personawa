import { loadConfig } from '@persona/config';
import { createDb, createPool, runMigrations, seedDefaults } from '@persona/database';
import { TRANSCRIPT_UPDATES_CHANNEL } from '@persona/shared';
import { createApp } from './app.js';
import { createQueues } from './queues.js';
import { broadcastSseEvent } from './sse.js';

async function main() {
  const config = loadConfig();
  const pool = createPool(config.DATABASE_URL);
  await runMigrations(pool);
  const db = createDb(pool);
  await seedDefaults(db, config);

  const queues = createQueues(config.REDIS_URL);
  const updates = queues.redis.duplicate();
  updates.on('message', (channel) => {
    if (channel === TRANSCRIPT_UPDATES_CHANNEL) broadcastSseEvent('message', {});
  });
  updates.on('error', () => console.warn('Redis connection for live transcript updates is unavailable'));
  void updates.subscribe(TRANSCRIPT_UPDATES_CHANNEL).catch(() => console.warn('Could not subscribe to live transcript updates'));
  const app = createApp(db, config, queues);

  const server = app.listen(config.APP_PORT, '0.0.0.0', () => {
    console.log(`Persona API listening on port ${config.APP_PORT}`);
  });

  const shutdown = async () => {
    console.log('Shutting down Persona API...');
    server.close();
    updates.disconnect();
    await queues.close();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Fatal API startup error:', err);
  process.exit(1);
});
