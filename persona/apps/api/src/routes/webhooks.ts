import { Router, type Request, type Response } from 'express';
import { eq, sql } from 'drizzle-orm';
import { devices, messageEvents, type Database } from '@persona/database';
import {
  buildGowaEventDedupKey,
  describeMessageForPrompt,
  detectMessageKind,
  extractGowaMessagePayload,
  extractMediaMetadata,
  parseGowaWebhookEvent,
  verifyGowaWebhookSignature,
} from '@persona/gowa';
import type { AppConfig } from '@persona/config';
import { enqueueInboundReply, type AppQueues } from '../queues.js';
import { broadcastSseEvent } from '../sse.js';
import { getSettingValue } from '../services/settings.js';
import { ingestNormalizedMessage } from '../services/ingest.js';

export interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

export function createWebhookRouter(db: Database, config: AppConfig, queues: AppQueues): Router {
  const router = Router();

  router.post('/gowa', (req: RawBodyRequest, res, next) => {
    void handleGowa(req, res).catch(next);
  });

  async function handleGowa(req: RawBodyRequest, res: Response) {
    const sig = req.header('x-hub-signature-256');
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));

    if (!verifyGowaWebhookSignature(raw, sig, config.GOWA_WEBHOOK_SECRET)) {
      res.status(401).json({ error: 'Invalid webhook signature' });
      return;
    }

    let event;
    try {
      event = parseGowaWebhookEvent(req.body);
    } catch {
      res.status(400).json({ error: 'Invalid webhook payload' });
      return;
    }

    const dedupKey = buildGowaEventDedupKey(event);
    const insertedEvent = await db
      .insert(messageEvents)
      .values({
        eventType: event.event,
        deviceGowaId: event.device_id,
        externalEventKey: dedupKey,
        payload: event.payload,
        processed: false,
      })
      .onConflictDoNothing({ target: messageEvents.externalEventKey })
      .returning();

    const storedEvent = insertedEvent[0] ?? (await db.select().from(messageEvents)
      .where(eq(messageEvents.externalEventKey, dedupKey)).limit(1))[0];
    if (!storedEvent || storedEvent.processed) {
      res.status(200).json({ ok: true, deduplicated: true });
      return;
    }
    const markProcessed = () => db.update(messageEvents).set({ processed: true }).where(eq(messageEvents.id, storedEvent.id));

    if (event.event === 'message.edited' || event.event === 'message.revoked') {
      await db.execute(sql`SELECT replay_whatsapp_message_change(${storedEvent.id}::uuid)`);
      await markProcessed();
      broadcastSseEvent('message', {});
      res.status(200).json({ ok: true });
      return;
    }

    const msgPayload = extractGowaMessagePayload(event);
    if (!msgPayload) {
      const deviceEvents = ['device.logged_out', 'device.temporary_ban', 'device.reachout_timelock'];
      if (deviceEvents.includes(event.event)) {
        await db
          .insert(devices)
          .values({
            gowaDeviceId: event.device_id,
            status: event.event === 'device.logged_out' ? 'logged_out' : 'restricted',
            lastSeenAt: new Date(),
          })
          .onConflictDoUpdate({
            target: devices.gowaDeviceId,
            set: {
              status: event.event === 'device.logged_out' ? 'logged_out' : 'restricted',
              lastSeenAt: new Date(),
              updatedAt: new Date(),
            },
          });
        broadcastSseEvent('device', { event: event.event, deviceId: event.device_id });
      }
      await markProcessed();
      res.status(200).json({ ok: true, ignored: true });
      return;
    }

    await db
      .insert(devices)
      .values({ gowaDeviceId: event.device_id, jid: event.device_id.includes('@') ? event.device_id : null, status: 'connected', lastSeenAt: new Date() })
      .onConflictDoUpdate({
        target: devices.gowaDeviceId,
        set: {
          jid: event.device_id.includes('@') ? event.device_id : undefined,
          status: 'connected',
          lastSeenAt: new Date(),
          updatedAt: new Date(),
        },
      });

    const timestamp = new Date(msgPayload.timestamp);
    if (!Number.isFinite(timestamp.getTime())) {
      res.status(400).json({ error: 'Invalid WhatsApp message timestamp' });
      return;
    }
    const messageKind = detectMessageKind(msgPayload as unknown as Record<string, unknown>);
    const media = extractMediaMetadata(msgPayload as unknown as Record<string, unknown>, messageKind);

    const { conversation, savedMsg, authorship, isGroup, deduplicated, recovered } = await ingestNormalizedMessage(db, {
      deviceGowaId: event.device_id,
      externalMessageId: msgPayload.id,
      chatJid: msgPayload.chat_id,
      senderJid: msgPayload.from,
      senderName: msgPayload.sender_display_name ?? msgPayload.from_name,
      fromLid: msgPayload.from_lid,
      body: msgPayload.body,
      timestamp,
      isFromMe: msgPayload.is_from_me,
      isForwarded: msgPayload.is_forwarded,
      quotedExternalId: msgPayload.replied_to_id,
      quotedText: msgPayload.quoted_body,
      source: 'webhook',
      messageKind,
      mediaMetadata: media ? { ...media } : null,
      promptText: describeMessageForPrompt(messageKind, msgPayload.body, media),
      recoverWebhook: insertedEvent.length === 0,
      startManualTakeover: event.event === 'message',
    });

    if (savedMsg && !savedMsg.isDeleted) {
      if (!recovered && (!deduplicated || msgPayload.is_from_me)) {
        broadcastSseEvent('message', { conversationId: conversation.id });
      }
      const isChatMessage = !conversation.chatJid.endsWith('@broadcast');

      if (isChatMessage && msgPayload.is_from_me && (!deduplicated || savedMsg.source === 'dashboard') &&
          (authorship === 'owner_human' || authorship === 'ai_approved_edited')) {
        if (await getSettingValue<boolean>(db, 'auto_learning_enabled', true)) {
          await queues.learning.add('learn-owner-reply', { conversationId: conversation.id, messageId: savedMsg.id }, {
            jobId: `learn-${savedMsg.id}`,
          });
        }
      } else if (isChatMessage && !msgPayload.is_from_me && !deduplicated &&
                 !(await getSettingValue<boolean>(db, 'emergency_stop', false))) {
        const respondToMedia = await getSettingValue<boolean>(db, 'respond_to_media', true);
        const isMediaOnly = messageKind !== 'text' && msgPayload.body.trim().length === 0;
        if (isMediaOnly && !respondToMedia) {
          await markProcessed();
          res.status(200).json({ ok: true, skipped: 'media_reply_disabled' });
          return;
        }

        const whitelistEnabled = await getSettingValue<boolean>(db, 'reply_whitelist_enabled', false);
        const whitelistJids = await getSettingValue<string[]>(db, 'reply_whitelist_jids', []);
        if (whitelistEnabled && !whitelistJids.includes(conversation.chatJid)) {
          await markProcessed();
          res.status(200).json({ ok: true, skipped: 'not_whitelisted' });
          return;
        }
        const allowGroup = await getSettingValue<boolean>(db, 'allow_group_auto_reply', false);
        if (!isGroup || allowGroup) {
          const configuredBuffer = await getSettingValue<number>(db, 'message_buffer_ms', config.MESSAGE_BUFFER_MS);
          const bufferMs = Number.isInteger(configuredBuffer) && configuredBuffer >= 500 && configuredBuffer <= 30_000
            ? configuredBuffer : config.MESSAGE_BUFFER_MS;
          await enqueueInboundReply(queues.inbound, { conversationId: conversation.id, messageId: savedMsg.id }, bufferMs);
        }
      }
    }

    await markProcessed();
    res.status(200).json({ ok: true });
  }

  return router;
}
