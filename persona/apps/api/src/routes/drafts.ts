import { Router } from 'express';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { aiGenerations, conversations, feedback, outgoingMessages, type Database } from '@persona/database';
import { GowaClient, sendTextWithRetry } from '@persona/gowa';
import type { AppConfig } from '@persona/config';
import { generateConversationReply } from '../services/orchestrator.js';

export function createDraftsRouter(db: Database, config: AppConfig): Router {
  const router = Router();
  const gowa = new GowaClient({
    baseUrl: config.GOWA_BASE_URL,
    username: config.GOWA_BASIC_AUTH_USER,
    password: config.GOWA_BASIC_AUTH_PASS,
    deviceId: config.GOWA_DEVICE_ID,
  });

  router.post('/:id/drafts/:genId/approve', async (req, res) => {
    const body = z.object({ editedContent: z.string().optional(), sendNow: z.boolean().default(true) }).safeParse(req.body ?? {});
    if (!body.success) return void res.status(400).json({ error: 'Invalid request' });
    const [gen] = await db.select().from(aiGenerations).where(and(
      eq(aiGenerations.id, req.params.genId), eq(aiGenerations.conversationId, req.params.id),
    )).limit(1);
    const [conv] = await db.select().from(conversations).where(eq(conversations.id, req.params.id)).limit(1);
    if (!gen || !conv) return void res.status(404).json({ error: 'Draft or conversation not found' });
    if (gen.status === 'discarded_stale') return void res.status(409).json({ error: 'This draft is out of date. Generate a new draft.' });

    const originalText = gen.generatedMessages.map((m) => m.content).join('\n');
    const finalContent = body.data.editedContent?.trim() || originalText;
    const isEdited = Boolean(body.data.editedContent && body.data.editedContent.trim() !== originalText);
    if (!finalContent.trim()) return void res.status(400).json({ error: 'Draft is empty' });

    const [send] = body.data.sendNow ? await db.insert(outgoingMessages).values({
      conversationId: conv.id,
      generationId: gen.id,
      idempotencyKey: `draft-${gen.id}`,
      content: finalContent,
      authorship: isEdited ? 'ai_approved_edited' : 'ai_approved_verbatim',
      status: 'sending',
    }).onConflictDoUpdate({
      target: outgoingMessages.idempotencyKey,
      set: {
        status: 'sending', error: null, content: finalContent, createdAt: new Date(),
        authorship: isEdited ? 'ai_approved_edited' : 'ai_approved_verbatim',
      },
      setWhere: eq(outgoingMessages.status, 'failed'),
    }).returning({ id: outgoingMessages.id }) : [];
    if (body.data.sendNow && !send) return void res.status(409).json({ error: 'This draft already has a delivery attempt' });

    await db.update(aiGenerations).set({ status: isEdited ? 'edited_approved' : 'approved' }).where(eq(aiGenerations.id, gen.id));
    await db.insert(feedback).values({ generationId: gen.id, conversationId: conv.id, ratingType: isEdited ? 'edit' : 'approve', correctedText: isEdited ? finalContent : null });

    if (send) {
      const outcome = await sendTextWithRetry(() => gowa.sendTextMessage(conv.chatJid, finalContent), {
        maxAttempts: 3,
        baseDelayMs: 1200,
      });

      if (outcome.status === 'sent') {
        await db.update(outgoingMessages).set({
          externalMessageId: outcome.messageId ?? null,
          status: 'sent',
          sentAt: new Date(),
        }).where(and(eq(outgoingMessages.id, send.id), eq(outgoingMessages.status, 'sending')));
      } else {
        const [changed] = await db.update(outgoingMessages).set({
          status: outcome.status,
          error: `${outcome.error ?? 'unknown error'} [${outcome.failureClass}, attempts=${outcome.attempts}]`,
        }).where(and(eq(outgoingMessages.id, send.id), eq(outgoingMessages.status, 'sending')))
          .returning({ id: outgoingMessages.id });
        if (!changed) return void res.json({ ok: true, edited: isEdited });

        res.status(502).json({
          ok: false,
          edited: isEdited,
          error: outcome.error ?? 'Send failed',
          failureClass: outcome.failureClass,
          attempts: outcome.attempts,
        });
        return;
      }
    }
    res.json({ ok: true, edited: isEdited });
  });

  router.post('/:id/drafts/:genId/reject', async (req, res) => {
    const body = z.object({ reason: z.string().optional(), preferredText: z.string().optional() }).safeParse(req.body ?? {});
    await db.update(aiGenerations).set({ status: 'rejected' }).where(eq(aiGenerations.id, req.params.genId));
    await db.insert(feedback).values({
      generationId: req.params.genId,
      conversationId: req.params.id,
      ratingType: 'reject',
      correctedText: body.success ? body.data.preferredText : undefined,
      notes: body.success ? body.data.reason : undefined,
    });
    res.json({ ok: true });
  });

  router.post('/:id/regenerate', async (req, res) => {
    try { res.json(await generateConversationReply(db, config, req.params.id)); }
    catch (err) { res.status(500).json({ error: String(err) }); }
  });

  return router;
}
