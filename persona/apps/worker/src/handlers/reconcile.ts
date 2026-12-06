import { and, eq, gte, lte } from 'drizzle-orm';
import {
  conversations, outgoingMessages, type Database,
} from '@persona/database';
import { GowaClient, normalizeOutgoingText } from '@persona/gowa';
import type { AppConfig } from '@persona/config';

/**
 * Reconciliation for sends whose HTTP response was lost ("uncertain").
 * WhatsApp does not always echo API-originated messages back, so we actively look the
 * message up in the chat history before deciding the delivery state.
 *
 * - found in history  -> mark `sent` with the real message id
 * - older than 24h     -> mark `failed` (needs manual review), never re-send automatically
 */
export async function handleReconcileJob(db: Database, config: AppConfig): Promise<{
  checked: number;
  confirmed: number;
  expired: number;
}> {
  const gowa = new GowaClient({
    baseUrl: config.GOWA_BASE_URL,
    username: config.GOWA_BASIC_AUTH_USER,
    password: config.GOWA_BASIC_AUTH_PASS,
    deviceId: config.GOWA_DEVICE_ID,
  });

  const pending = await db
    .select({
      id: outgoingMessages.id,
      conversationId: outgoingMessages.conversationId,
      content: outgoingMessages.content,
      createdAt: outgoingMessages.createdAt,
      chatJid: conversations.chatJid,
    })
    .from(outgoingMessages)
    .innerJoin(conversations, eq(conversations.id, outgoingMessages.conversationId))
    .where(eq(outgoingMessages.status, 'uncertain'))
    .limit(20);

  let confirmed = 0;
  let expired = 0;

  for (const row of pending) {
    const ageMs = Date.now() - row.createdAt.getTime();

    if (ageMs > 24 * 60 * 60_000) {
      await db
        .update(outgoingMessages)
        .set({ status: 'failed', error: 'unreconciled after 24h (manual review)' })
        .where(eq(outgoingMessages.id, row.id));
      expired++;
      continue;
    }

    try {
      const history = await gowa.getChatMessages(row.chatJid, { limit: 50, offset: 0 });
      const target = normalizeOutgoingText(row.content);
      const match = history.data.find(
        (m) =>
          m.is_from_me &&
          normalizeOutgoingText(m.content ?? '') === target &&
          Math.abs(new Date(m.timestamp).getTime() - row.createdAt.getTime()) <= 15 * 60_000,
      );

      if (match) {
        await db
          .update(outgoingMessages)
          .set({ status: 'sent', externalMessageId: match.id, sentAt: new Date(match.timestamp), error: null })
          .where(eq(outgoingMessages.id, row.id));
        confirmed++;
      }
    } catch {
      // GOWA unreachable: leave it uncertain and retry on the next run
    }
  }

  return { checked: pending.length, confirmed, expired };
}
