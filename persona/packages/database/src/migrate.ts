import { loadConfig } from '@persona/config';
import { createDb, createPool, runMigrations } from './client.js';
import { seedDefaults } from './seed.js';

async function main() {
  const config = loadConfig();
  const pool = createPool(config.DATABASE_URL);
  try {
    console.log('Running database migrations...');
    await runMigrations(pool);
    const db = createDb(pool);
    await seedDefaults(db, config);
    console.log('Database migrations and default seeding complete.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
