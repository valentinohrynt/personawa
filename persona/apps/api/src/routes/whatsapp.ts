import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { devices, importSessions, type Database } from '@persona/database';
import { GowaClient } from '@persona/gowa';
import { parseWhatsAppExportTxt } from '@persona/shared';
import type { AppConfig } from '@persona/config';
import type { AppQueues } from '../queues.js';
import { ingestNormalizedMessage } from '../services/ingest.js';

export function createWhatsappRouter(db: Database, config: AppConfig, queues: AppQueues): Router {
  const router = Router();
  const gowa = new GowaClient({
    baseUrl: config.GOWA_BASE_URL,
    username: config.GOWA_BASIC_AUTH_USER,
    password: config.GOWA_BASIC_AUTH_PASS,
    deviceId: config.GOWA_DEVICE_ID,
  });

  router.get('/status', async (_req, res) => {
    try {
      const healthy = await gowa.health();
      if (!healthy) {
        res.json({ healthy: false, is_connected: false, is_logged_in: false });
        return;
      }
      try {
        const status = await gowa.getStatus();
        // Persist the owner's own JID so it can be excluded from the contact directory.
        if (status.jid) {
          const deviceId = status.device_id ?? config.GOWA_DEVICE_ID;
          await db
            .insert(devices)
            .values({ gowaDeviceId: deviceId, jid: status.jid, status: 'connected', lastSeenAt: new Date() })
            .onConflictDoUpdate({
              target: devices.gowaDeviceId,
              set: { jid: status.jid, status: 'connected', lastSeenAt: new Date(), updatedAt: new Date() },
            });
        }
        res.json({ healthy: true, ...status });
      } catch {
        res.json({ healthy: true, is_connected: false, is_logged_in: false });
      }
    } catch (err) {
      res.json({ healthy: false, is_connected: false, is_logged_in: false, error: String(err) });
    }
  });

  router.get('/qr', async (_req, res) => {
    try {
      const qr = await gowa.loginQr();
      // If GOWA returns an internal URL like http://gowa:3000/statics/..., proxy or fetch as data URL
      if (qr.qr_link && /^https?:\/\/gowa:/i.test(qr.qr_link)) {
        const imgRes = await fetch(qr.qr_link);
        if (imgRes.ok) {
          const buf = Buffer.from(await imgRes.arrayBuffer());
          const ct = imgRes.headers.get('content-type') || 'image/png';
          qr.qr_link = `data:${ct};base64,${buf.toString('base64')}`;
        }
      }
      res.json(qr);
    } catch (err) {
      res.status(502).json({ error: String(err) });
    }
  });

  router.post('/pair-code', async (req, res) => {
    const parsed = z.object({ phone: z.string().min(6) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid phone number required' });
      return;
    }
    try {
      const result = await gowa.loginWithCode(parsed.data.phone);
      res.json(result);
    } catch (err) {
      res.status(502).json({ error: String(err) });
    }
  });

  router.post('/reconnect', async (_req, res) => {
    try {
      await gowa.reconnect();
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({ error: String(err) });
    }
  });

  router.post('/import/gowa', async (req, res) => {
    const body = z.object({ maxMessagesPerChat: z.number().int().min(10).max(5000).default(500) }).safeParse(req.body ?? {});
    const [session] = await db
      .insert(importSessions)
      .values({ source: 'gowa_history', status: 'running' })
      .returning();

    await queues.historyImport.add('gowa-history-import', {
      sessionId: session!.id,
      maxMessagesPerChat: body.success ? body.data.maxMessagesPerChat : 500,
    });
    res.json({ session });
  });

  router.post('/import/txt', async (req, res) => {
    const parsed = z.object({
      chatJid: z.string().min(3),
      ownerName: z.string().min(1),
      content: z.string().min(1),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'chatJid, ownerName, and content are required' });
      return;
    }

    const [session] = await db
      .insert(importSessions)
      .values({ source: 'whatsapp_txt', status: 'running', totalChats: 1 })
      .returning();

    const lines = parseWhatsAppExportTxt(parsed.data.content);
    let imported = 0;
    let deduplicated = 0;
    let skipped = 0;

    for (const line of lines) {
      if (line.isSystem) {
        skipped++;
        continue;
      }
      const isFromMe = line.senderName.toLowerCase() === parsed.data.ownerName.toLowerCase();
      const resIngest = await ingestNormalizedMessage(db, {
        deviceGowaId: 'txt-import',
        externalMessageId: `txt-${line.lineNumber}-${line.timestamp.getTime()}`,
        chatJid: parsed.data.chatJid,
        senderJid: isFromMe ? 'owner@s.whatsapp.net' : parsed.data.chatJid,
        senderName: line.senderName,
        body: line.body,
        timestamp: line.timestamp,
        isFromMe,
        source: 'whatsapp_txt',
      });
      if (resIngest.savedMsg) imported++;
      else deduplicated++;
    }

    const [updated] = await db
      .update(importSessions)
      .set({
        status: 'completed',
        importedChats: 1,
        importedMessages: imported,
        deduplicatedMessages: deduplicated,
        skippedRecords: skipped,
        completedAt: new Date(),
      })
      .where(eq(importSessions.id, session!.id))
      .returning();

    res.json({ session: updated });
  });

  router.get('/imports', async (_req, res) => {
    const rows = await db.select().from(importSessions).orderBy(desc(importSessions.startedAt)).limit(20);
    res.json({ imports: rows });
  });

  return router;
}
