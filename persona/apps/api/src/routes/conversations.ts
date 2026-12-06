import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  aiGenerations, auditLogs, contacts, conversations,
  conversationStates, messages, outgoingMessages, type Database,
} from '@persona/database';
import { GowaClient, sendTextWithRetry } from '@persona/gowa';
import { OPERATION_MODES, resolveOperationMode, type OperationMode } from '@persona/shared';
import type { AppConfig } from '@persona/config';
import { ingestNormalizedMessage } from '../services/ingest.js';
import { getSettingValue } from '../services/settings.js';

export function createConversationsRouter(db: Database, config: AppConfig): Router {
  const router = Router();
  const gowa = new GowaClient({
    baseUrl: config.GOWA_BASE_URL,
    username: config.GOWA_BASIC_AUTH_USER,
    password: config.GOWA_BASIC_AUTH_PASS,
    deviceId: config.GOWA_DEVICE_ID,
  });

  router.get('/', async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.toLowerCase() : '';
    const globalMode = await getSettingValue<OperationMode>(db, 'operation_mode', config.DEFAULT_OPERATION_MODE);
    const latest = db.select({ text: messages.normalizedText, sentAt: messages.sentAt, direction: messages.direction })
      .from(messages).where(and(eq(messages.conversationId, conversations.id), eq(messages.isDeleted, false), isNull(messages.duplicateOfId)))
      .orderBy(desc(messages.sentAt), desc(messages.createdAt)).limit(1);
    const rows = await db
      .select({
        id: conversations.id,
        chatJid: conversations.chatJid,
        title: conversations.title,
        isGroup: conversations.isGroup,
        aiMode: conversations.aiMode,
        contactMode: contacts.aiMode,
        learningEligible: conversations.learningEligible,
        lastMessageAt: sql<string | null>`latest_message.sent_at`,
        lastMessageText: sql<string | null>`latest_message.normalized_text`,
        lastMessageDirection: sql<string | null>`latest_message.direction`,
        contactId: contacts.id,
        takeoverActive: conversationStates.takeoverActive,
      })
      .from(conversations)
      .innerJoin(contacts, eq(conversations.contactId, contacts.id))
      .leftJoin(conversationStates, eq(conversations.id, conversationStates.conversationId))
      .leftJoin(sql`LATERAL (${latest}) AS latest_message`, sql`true`)
      .orderBy(sql`latest_message.sent_at DESC NULLS LAST`, desc(conversations.updatedAt))
      .limit(100);
    const withModes = rows.map((r) => ({ ...r, effectiveMode: resolveOperationMode(r.aiMode, r.contactMode, globalMode) }));
    res.json({
      conversations: search ? withModes.filter((r) => `${r.title ?? ''} ${r.chatJid}`.toLowerCase().includes(search)) : withModes,
    });
  });

  router.post('/takeover/end-all', async (_req, res) => {
    const updated = await db
      .update(conversationStates)
      .set({ takeoverActive: false, takeoverUntil: null, updatedAt: new Date() })
      .where(eq(conversationStates.takeoverActive, true))
      .returning({ conversationId: conversationStates.conversationId });

    await db.insert(auditLogs).values({
      action: 'end_all_conversation_takeovers',
      resourceType: 'conversation_states',
      details: { endedCount: updated.length },
    });

    res.json({ ok: true, endedCount: updated.length });
  });

  router.get('/:id/messages', async (req, res) => {
    const msgs = await db.select().from(messages)
      .where(and(eq(messages.conversationId, req.params.id), eq(messages.isDeleted, false), isNull(messages.duplicateOfId)))
      .orderBy(desc(messages.sentAt)).limit(100);
    const drafts = await db.select().from(aiGenerations).where(eq(aiGenerations.conversationId, req.params.id)).orderBy(desc(aiGenerations.createdAt)).limit(10);
    res.json({ messages: msgs.reverse(), drafts });
  });

  router.post('/:id/send', async (req, res) => {
    const parsed = z.object({ content: z.string().min(1), replyMessageId: z.string().optional() }).safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Message content required' });
    const [conv] = await db.select().from(conversations).where(eq(conversations.id, req.params.id)).limit(1);
    if (!conv) return void res.status(404).json({ error: 'Conversation not found' });

    const [out] = await db.insert(outgoingMessages).values({
      conversationId: conv.id,
      idempotencyKey: `manual-${conv.id}-${crypto.randomUUID()}`,
      content: parsed.data.content,
      authorship: 'owner_human',
      status: 'sending',
    }).returning();

    try {
      const outcome = await sendTextWithRetry(
        () => gowa.sendTextMessage(conv.chatJid, parsed.data.content, { replyMessageId: parsed.data.replyMessageId }),
        { maxAttempts: 3, baseDelayMs: 1200 },
      );

      if (outcome.status !== 'sent') {
        await db
          .update(outgoingMessages)
          .set({
            status: outcome.status,
            error: `${outcome.error ?? 'unknown error'} [${outcome.failureClass}, attempts=${outcome.attempts}]`,
          })
          .where(eq(outgoingMessages.id, out!.id));
        res.status(502).json({
          error: outcome.error ?? 'Send failed',
          failureClass: outcome.failureClass,
          attempts: outcome.attempts,
        });
        return;
      }

      await db.update(outgoingMessages).set({ status: 'sent', externalMessageId: outcome.messageId ?? null, sentAt: new Date() }).where(eq(outgoingMessages.id, out!.id));
      await ingestNormalizedMessage(db, {
        deviceGowaId: config.GOWA_DEVICE_ID,
        externalMessageId: outcome.messageId!,
        chatJid: conv.chatJid,
        senderJid: 'owner@s.whatsapp.net',
        senderName: 'Owner',
        body: parsed.data.content,
        timestamp: new Date(),
        isFromMe: true,
        source: 'dashboard',
      });
      res.json({ ok: true, messageId: outcome.messageId, attempts: outcome.attempts });
    } catch (err) {
      await db.update(outgoingMessages).set({ status: 'uncertain', error: String(err) }).where(eq(outgoingMessages.id, out!.id));
      res.status(502).json({ error: String(err) });
    }
  });

  router.patch('/:id/mode', async (req, res) => {
    const parsed = z.object({ aiMode: z.enum(['inherit', ...OPERATION_MODES]) }).safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Invalid mode' });
    await db.update(conversations).set({ aiMode: parsed.data.aiMode, updatedAt: new Date() }).where(eq(conversations.id, req.params.id));
    await db.insert(auditLogs).values({ action: 'update_conversation_mode', resourceType: 'conversation', resourceId: req.params.id, details: parsed.data });
    res.json({ ok: true });
  });

  router.get('/:id/diagnose', async (req, res) => {
    const [row] = await db.select({ conv: conversations, contactMode: contacts.aiMode }).from(conversations)
      .innerJoin(contacts, eq(contacts.id, conversations.contactId)).where(eq(conversations.id, req.params.id)).limit(1);
    if (!row) return void res.status(404).json({ error: 'Conversation not found' });
    const { conv, contactMode } = row;

    const [state] = await db
      .select()
      .from(conversationStates)
      .where(eq(conversationStates.conversationId, conv.id))
      .limit(1);
    const lastMsgs = await db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, conv.id), eq(messages.isDeleted, false), isNull(messages.duplicateOfId)))
      .orderBy(desc(messages.sentAt))
      .limit(3);
    const [lastGen] = await db
      .select()
      .from(aiGenerations)
      .where(eq(aiGenerations.conversationId, conv.id))
      .orderBy(desc(aiGenerations.createdAt))
      .limit(1);

    const globalMode = await getSettingValue<OperationMode>(db, 'operation_mode', config.DEFAULT_OPERATION_MODE);
    const emergencyStop = await getSettingValue<boolean>(db, 'emergency_stop', false);
    const whitelistEnabled = await getSettingValue<boolean>(db, 'reply_whitelist_enabled', false);
    const whitelistJids = await getSettingValue<string[]>(db, 'reply_whitelist_jids', []);
    const respondToMedia = await getSettingValue<boolean>(db, 'respond_to_media', true);
    const allowGroup = await getSettingValue<boolean>(db, 'allow_group_auto_reply', false);

    const effectiveMode = resolveOperationMode(conv.aiMode, contactMode, globalMode);
    const takeoverActive = Boolean(state?.takeoverActive && (!state.takeoverUntil || state.takeoverUntil > new Date()));
    const whitelisted = !whitelistEnabled || whitelistJids.includes(conv.chatJid);
    const latest = lastMsgs[0];
    const latestIsMediaOnly = Boolean(latest && latest.messageType !== 'text' && !latest.originalText.trim());

    const blockers: string[] = [];
    if (emergencyStop) blockers.push('Emergency stop aktif — semua job inbound dihentikan.');
    if (effectiveMode === 'disabled') blockers.push('Mode percakapan = disabled.');
    if (effectiveMode === 'observe') blockers.push('Mode = observe (hanya belajar, tidak membalas).');
    if (effectiveMode === 'manual_takeover') blockers.push('Mode = manual_takeover.');
    if (takeoverActive) blockers.push(`Takeover manual aktif sampai ${state?.takeoverUntil?.toISOString()}.`);
    if (!whitelisted) blockers.push('Chat tidak ada di Reply Whitelist.');
    if (conv.isGroup && !allowGroup) blockers.push('Chat grup dan Allow Group Auto-Reply mati.');
    if (latestIsMediaOnly && !respondToMedia) blockers.push('Pesan terakhir media tanpa caption dan Reply to Media mati.');
    if (latest && latest.direction === 'outbound') blockers.push('Pesan terakhir adalah pesan keluar (tidak ada yang perlu dibalas).');

    res.json({
      chatJid: conv.chatJid,
      effectiveMode,
      takeoverActive,
      takeoverUntil: state?.takeoverUntil ?? null,
      revision: state?.revision ?? 0,
      whitelisted,
      emergencyStop,
      latestMessage: latest
        ? {
            direction: latest.direction,
            authorship: latest.authorship,
            messageType: latest.messageType,
            text: latest.originalText || latest.normalizedText,
            sentAt: latest.sentAt,
          }
        : null,
      lastGeneration: lastGen
        ? { status: lastGen.status, action: lastGen.action, createdAt: lastGen.createdAt }
        : null,
      willReply: blockers.length === 0,
      blockers,
    });
  });

  router.post('/:id/takeover', async (req, res) => {
    const parsed = z.object({ active: z.boolean(), minutes: z.number().int().min(1).max(1440).default(60) }).safeParse(req.body ?? {});
    if (!parsed.success) return void res.status(400).json({ error: 'Invalid takeover payload' });
    const takeoverUntil = parsed.data.active ? new Date(Date.now() + parsed.data.minutes * 60_000) : null;
    await db.insert(conversationStates).values({ conversationId: req.params.id, takeoverActive: parsed.data.active, takeoverUntil })
      .onConflictDoUpdate({
        target: conversationStates.conversationId,
        set: { takeoverActive: parsed.data.active, takeoverUntil, updatedAt: new Date() },
      });
    res.json({ ok: true });
  });

  return router;
}
