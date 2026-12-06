import { eq } from 'drizzle-orm';
import { settings, type Database } from '@persona/database';

export async function getSettingValue<T>(db: Database, key: string, fallback: T): Promise<T> {
  const rows = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  return rows[0] ? (rows[0].value as T) : fallback;
}

export async function setSettingValue(db: Database, key: string, value: unknown): Promise<void> {
  // `settings.value` is NOT NULL: an explicit `null` means "unset", so drop the row and
  // let readers fall back to their defaults.
  if (value === null || value === undefined) {
    await db.delete(settings).where(eq(settings.key, key));
    return;
  }
  await db
    .insert(settings)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value, updatedAt: new Date() },
    });
}
