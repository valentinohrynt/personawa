import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  contacts, conversations, importCheckpoints, importSessions,
  messages, outgoingMessages, type Database,
} from '@persona/database';
import { GowaClient } from '@persona/gowa';
import { isGroupJid, normalizeJid } from '@persona/shared';
import type { AppConfig } from '@persona/config';

export async function handleHistoryImportJob(
  db: Database,
  config: AppConfig,
  data: { sessionId: string; maxMessagesPerChat: number },
): Promise<void> {
  const gowa = new GowaClient({
    baseUrl: config.GOWA_BASE_URL,
    username: config.GOWA_BASIC_AUTH_USER,
    password: config.GOWA_BASIC_AUTH_PASS,
    deviceId: config.GOWA_DEVICE_ID,
  });

  try {
    const chats = (await gowa.listAllChats()).filter((chat) => chat.jid !== 'status@broadcast');

    await db.update(importSessions).set({ totalChats: chats.length }).where(eq(importSessions.id, data.sessionId));

    let importedChats = 0;
    let importedMessages = 0;
    let deduplicatedMessages = 0;
    let skippedLidChats = 0;

    for (const chat of chats) {
      // Resolve LID chats to their canonical phone JID when we already know the mapping
      // (learned from live webhooks). Otherwise history import would create a second
      // conversation for a contact that already exists under @s.whatsapp.net.
      const remoteChatJid = normalizeJid(chat.jid);
      let chatJid = remoteChatJid;
      if (chatJid.endsWith('@lid')) {
        const [byLid] = await db.select().from(contacts).where(eq(contacts.lid, chatJid)).limit(1);
        if (byLid && !byLid.jid.endsWith('@lid')) {
          chatJid = byLid.jid;
        } else {
          skippedLidChats++;
          continue;
        }
      }
      const isGroup = isGroupJid(chatJid);

      const [cp] = await db
        .select()
        .from(importCheckpoints)
        .where(and(eq(importCheckpoints.sessionId, data.sessionId), eq(importCheckpoints.chatJid, chatJid)))
        .limit(1);

      if (cp?.completed) {
        importedChats++;
        continue;
      }

      const [contact] = await db
        .insert(contacts)
        .values({ jid: chatJid, displayName: chat.name ?? chatJid.split('@')[0], isGroup })
        .onConflictDoUpdate({ target: contacts.jid, set: { updatedAt: new Date() } })
        .returning();

      const [conv] = await db
        .insert(conversations)
        .values({ contactId: contact!.id, chatJid, title: chat.name ?? chatJid, isGroup })
        .onConflictDoUpdate({ target: conversations.chatJid, set: { updatedAt: new Date() } })
        .returning();

      let offset = cp?.lastOffset ?? 0;
      const pageSize = 50;

      while (offset < data.maxMessagesPerChat) {
        const limit = Math.min(pageSize, data.maxMessagesPerChat - offset);
        const msgRes = await gowa.getChatMessages(remoteChatJid, { limit, offset });
        if (msgRes.data.length === 0) break;

        const outboundIds = msgRes.data.filter((m) => m.is_from_me).map((m) => m.id);
        const knownSends = outboundIds.length ? await db.select({
          externalMessageId: outgoingMessages.externalMessageId, authorship: outgoingMessages.authorship,
        }).from(outgoingMessages).where(and(
          eq(outgoingMessages.conversationId, conv!.id), inArray(outgoingMessages.externalMessageId, outboundIds),
        )).orderBy(asc(outgoingMessages.createdAt), asc(outgoingMessages.id)) : [];
        const knownAuthors = new Map(knownSends.map((m) => [m.externalMessageId, m.authorship]));

        for (const m of msgRes.data) {
          const authorship = m.is_from_me ? knownAuthors.get(m.id) ?? 'owner_human' : 'incoming_contact';
          const inserted = await db
            .insert(messages)
            .values({
              conversationId: conv!.id,
              contactId: contact!.id,
              deviceGowaId: config.GOWA_DEVICE_ID,
              externalMessageId: m.id,
              senderJid: m.sender_jid || chatJid,
              direction: m.is_from_me ? 'outbound' : 'inbound',
              authorship,
              messageType: historyMessageKind(m.media_type),
              originalText: m.content ?? '',
              normalizedText: (m.content ?? '').trim(),
              source: 'gowa_history',
              learningEligible: contact!.learningEligible && conv!.learningEligible &&
                (authorship === 'owner_human' || authorship === 'ai_approved_edited' || authorship === 'incoming_contact'),
              sentAt: new Date(m.timestamp),
            })
            .onConflictDoNothing()
            .returning();

          if (inserted.length > 0) importedMessages++;
          else deduplicatedMessages++;
        }

        offset += msgRes.data.length;
        await db
          .insert(importCheckpoints)
          .values({ sessionId: data.sessionId, chatJid, lastOffset: offset, completed: false })
          .onConflictDoUpdate({
            target: [importCheckpoints.sessionId, importCheckpoints.chatJid],
            set: { lastOffset: offset, updatedAt: new Date() },
          });

        if (msgRes.data.length < limit) break;
      }

      await db
        .insert(importCheckpoints)
        .values({ sessionId: data.sessionId, chatJid, lastOffset: offset, completed: true })
        .onConflictDoUpdate({
          target: [importCheckpoints.sessionId, importCheckpoints.chatJid],
          set: { completed: true, updatedAt: new Date() },
        });

      importedChats++;
      await db
        .update(importSessions)
        .set({ importedChats, importedMessages, deduplicatedMessages })
        .where(eq(importSessions.id, data.sessionId));
    }

    await db
      .update(importSessions)
      .set({
        status: 'completed',
        importedChats,
        importedMessages,
        deduplicatedMessages,
        skippedRecords: skippedLidChats,
        completedAt: new Date(),
      })
      .where(eq(importSessions.id, data.sessionId));
  } catch (err) {
    await db
      .update(importSessions)
      .set({ status: 'failed', errorSummary: String(err) })
      .where(eq(importSessions.id, data.sessionId));
    throw err;
  }
}

function historyMessageKind(value?: string): string {
  if (!value) return 'text';
  if (['image', 'video', 'audio', 'sticker', 'document', 'video_note'].includes(value)) return value;
  const mainType = value.split('/')[0]!;
  return ['image', 'video', 'audio'].includes(mainType) ? mainType : 'media';
}
