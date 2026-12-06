import { Router } from 'express';
import { and, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { contacts, conversations, conversations as convTable, messages, type Database } from '@persona/database';
import { GowaClient } from '@persona/gowa';
import { normalizeJid } from '@persona/shared';
import type { AppConfig } from '@persona/config';
import { ingestNormalizedMessage } from '../services/ingest.js';
import { buildStatusContactNameMap, resolveStatusSenderName } from '../services/status-names.js';
import { isAllowedInlineMime } from '../services/media-policy.js';

const STATUS_BROADCAST = 'status@broadcast';

/**
 * Thin, authenticated proxy over the GOWA REST API so the owner can do everything
 * from the dashboard without opening the GOWA UI. Every mutating call is validated
 * and, where it produces a message, recorded in our own transcript.
 */
export function createGowaRouter(db: Database, config: AppConfig): Router {
  const router = Router();
  const gowa = new GowaClient({
    baseUrl: config.GOWA_BASE_URL,
    username: config.GOWA_BASIC_AUTH_USER,
    password: config.GOWA_BASIC_AUTH_PASS,
    deviceId: config.GOWA_DEVICE_ID,
    timeoutMs: 30_000,
  });

  const fail = (res: import('express').Response, err: unknown, code = 502) =>
    res.status(code).json({ error: err instanceof Error ? err.message : String(err) });

  // --- Device / account ---------------------------------------------------

  router.get('/status', async (_req, res) => {
    try {
      const [status, info] = await Promise.all([
        gowa.getStatus().catch(() => null),
        gowa.getAppInfo().catch(() => null),
      ]);
      res.json({ status, info });
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/metrics', async (_req, res) => {
    try {
      res.json(await gowa.getAppMetrics());
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/user', async (_req, res) => {
    try {
      res.json(await gowa.getUserInfo());
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/avatar', async (req, res) => {
    const phone = String(req.query.phone ?? '');
    if (!phone) return void res.status(400).json({ error: 'phone required' });
    try {
      const { buffer, contentType } = await gowa.getUserAvatar(phone);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(buffer);
    } catch {
      res.status(404).json({ error: 'avatar unavailable' });
    }
  });

  router.post('/reconnect', async (_req, res) => {
    try {
      await gowa.reconnect();
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/logout', async (_req, res) => {
    try {
      await gowa.logout();
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  // --- Directory ----------------------------------------------------------

  router.get('/chats', async (_req, res) => {
    try {
      res.json({ chats: await gowa.listAllChats() });
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/contacts', async (_req, res) => {
    try {
      res.json({ contacts: await gowa.getMyContacts() });
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/check', async (req, res) => {
    const phone = String(req.query.phone ?? '');
    if (!phone) return void res.status(400).json({ error: 'phone required' });
    try {
      res.json(await gowa.checkUser(phone));
    } catch (err) {
      fail(res, err);
    }
  });

  // --- Messaging ----------------------------------------------------------

  router.post('/send', async (req, res) => {
    const parsed = z
      .object({ jid: z.string().min(3), text: z.string().min(1).max(4000), replyMessageId: z.string().optional() })
      .safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'jid dan text wajib diisi' });

    const chatJid = normalizeJid(parsed.data.jid);
    try {
      const sent = await gowa.sendTextMessage(chatJid, parsed.data.text, {
        replyMessageId: parsed.data.replyMessageId,
      });
      await ingestNormalizedMessage(db, {
        deviceGowaId: config.GOWA_DEVICE_ID,
        externalMessageId: sent.message_id,
        chatJid,
        senderJid: 'owner@s.whatsapp.net',
        senderName: 'Owner',
        body: parsed.data.text,
        timestamp: new Date(),
        isFromMe: true,
        source: 'dashboard',
      });
      res.json({ ok: true, messageId: sent.message_id });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/send-media', async (req, res) => {
    const parsed = z
      .object({
        jid: z.string().min(3),
        kind: z.enum(['image', 'video', 'file', 'audio']),
        url: z.string().url().optional(),
        base64: z.string().max(8 * 1024 * 1024).optional(),
        mimeType: z.string().max(120).optional(),
        caption: z.string().max(1000).optional(),
        filename: z.string().max(200).optional(),
        replyMessageId: z.string().optional(),
        ptt: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Payload media tidak valid' });
    const { jid, kind, url, base64, mimeType, caption, filename, replyMessageId, ptt } = parsed.data;
    if (!url && !base64) return void res.status(400).json({ error: 'url atau base64 wajib' });
    if (url && base64) return void res.status(400).json({ error: 'Pilih URL atau file, jangan keduanya' });
    if (ptt && kind !== 'audio') return void res.status(400).json({ error: 'Voice note harus berupa audio' });
    if (ptt && url) return void res.status(400).json({ error: 'Voice note harus diunggah sebagai file audio' });
    if (base64 && (!mimeType || !isAllowedInlineMime(kind, mimeType))) {
      return void res.status(400).json({ error: 'Tipe file tidak cocok dengan jenis media' });
    }
    if (base64 && Buffer.from(base64.replace(/^data:[^;]+;base64,/, ''), 'base64').byteLength > 6 * 1024 * 1024) {
      return void res.status(413).json({ error: 'Ukuran file maksimal 6 MB' });
    }

    const chatJid = normalizeJid(jid);
    try {
      const sent = url
        ? await gowa.sendMediaByUrl(kind, chatJid, url, { caption, replyMessageId, filename, ptt })
        : await gowa.sendMediaBase64(kind, chatJid, base64!, { caption, filename, replyMessageId, ptt, mimeType });

      const label = caption?.trim() || `[${kind}] ${filename ?? url ?? ''}`.trim();
      await ingestNormalizedMessage(db, {
        deviceGowaId: config.GOWA_DEVICE_ID,
        externalMessageId: sent.message_id,
        chatJid,
        senderJid: 'owner@s.whatsapp.net',
        senderName: 'Owner',
        body: caption ?? '',
        promptText: label,
        messageKind: kind === 'file' ? 'document' : kind,
        mediaMetadata: { kind, reference: url ?? undefined, filename, caption, ptt: Boolean(ptt) },
        timestamp: new Date(),
        isFromMe: true,
        source: 'dashboard',
      });
      res.json({ ok: true, messageId: sent.message_id });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/presence', async (req, res) => {
    const parsed = z
      .object({ jid: z.string().min(3), action: z.enum(['start', 'stop']) })
      .safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Payload presence tidak valid' });
    try {
      await gowa.sendChatPresence(normalizeJid(parsed.data.jid), parsed.data.action);
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  // --- Message actions ----------------------------------------------------

  router.post('/messages/:messageId/:action', async (req, res) => {
    const parsed = z
      .object({
        phone: z.string().min(3),
        reaction: z.string().max(8).optional(),
        message: z.string().max(4000).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Payload tidak valid' });

    const phone = normalizeJid(parsed.data.phone);
    const id = req.params.messageId;
    try {
      switch (req.params.action) {
        case 'react':
          if (!parsed.data.reaction) return void res.status(400).json({ error: 'reaction wajib' });
          await gowa.reactToMessage(phone, id, parsed.data.reaction);
          break;
        case 'edit':
          if (!parsed.data.message?.trim()) return void res.status(400).json({ error: 'message wajib' });
          {
            const ownedMessage = await findOutgoingMessage(id, phone);
            if (!ownedMessage) return void res.status(404).json({ error: 'Pesan keluar tidak ditemukan' });
            if (ownedMessage.messageType !== 'text') {
              return void res.status(400).json({ error: 'Edit hanya tersedia untuk pesan teks' });
            }
            await gowa.editMessage(phone, id, parsed.data.message);
            const updated = await db.update(messages).set({
              originalTextBeforeEdit: sql`coalesce(${messages.originalTextBeforeEdit}, ${messages.originalText})`,
              originalText: parsed.data.message,
              normalizedText: parsed.data.message.trim(),
              isEdited: true,
            }).where(eq(messages.id, ownedMessage.id)).returning({ id: messages.id });
            if (!updated.length) throw new Error('WhatsApp mengedit pesan, tetapi arsip chat gagal diperbarui.');
          }
          break;
        case 'revoke':
          {
            const ownedMessage = await findOutgoingMessage(id, phone);
            if (!ownedMessage) {
              return void res.status(404).json({ error: 'Pesan keluar tidak ditemukan' });
            }
            await gowa.revokeMessage(phone, id);
            const revoked = await db.update(messages).set({ isDeleted: true })
              .where(eq(messages.id, ownedMessage.id)).returning({ id: messages.id });
            if (!revoked.length) throw new Error('WhatsApp menarik pesan, tetapi arsip chat gagal diperbarui.');
          }
          break;
        case 'forward':
          await gowa.forwardMessage(phone, id);
          break;
        default:
          return void res.status(400).json({ error: `action ${req.params.action} tidak dikenal` });
      }
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  async function findOutgoingMessage(messageId: string, chatJid: string) {
    const [message] = await db.select({ id: messages.id, messageType: messages.messageType }).from(messages)
      .innerJoin(convTable, eq(convTable.id, messages.conversationId))
      .where(and(
        eq(messages.externalMessageId, messageId),
        eq(messages.deviceGowaId, config.GOWA_DEVICE_ID),
        eq(messages.direction, 'outbound'),
        eq(messages.isDeleted, false),
        isNull(messages.duplicateOfId),
        eq(convTable.chatJid, chatJid),
      )).limit(1);
    return message;
  }

  router.get('/messages/:messageId/download', async (req, res) => {
    const phone = String(req.query.phone ?? '');
    if (!phone) return void res.status(400).json({ error: 'phone wajib' });
    try {
      const saved = await gowa.downloadMessageMedia(
        req.params.messageId,
        normalizeJid(phone),
      );
      const reference = saved.file_url || saved.file_path;
      if (!reference) return void res.status(409).json({ error: 'GOWA did not return a stored media path' });
      const file = await gowa.downloadStoredMediaPath(reference, { maxBytes: 64 * 1024 * 1024 });
      const filename = (saved.filename || `wa-${req.params.messageId}`).replace(/[\r\n"\\/]/g, '_').slice(0, 120);
      const inlineType = req.query.inline === '1' ? sniffPlayableMedia(file.buffer, file.contentType) : null;
      res.setHeader('Content-Type', inlineType ?? 'application/octet-stream');
      res.setHeader('Content-Disposition', `${inlineType ? 'inline' : 'attachment'}; filename="${filename}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (inlineType && (inlineType.startsWith('video/') || inlineType.startsWith('audio/'))) {
        res.setHeader('Accept-Ranges', 'bytes');
        const ranges = req.range(file.buffer.length);
        if (ranges === -1) {
          res.setHeader('Content-Range', `bytes */${file.buffer.length}`);
          res.status(416).end();
          return;
        }
        if (Array.isArray(ranges) && ranges.type === 'bytes' && ranges.length === 1) {
          const range = ranges[0]!;
          res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${file.buffer.length}`);
          res.status(206).send(file.buffer.subarray(range.start, range.end + 1));
          return;
        }
      }
      res.send(file.buffer);
    } catch (err) {
      fail(res, err);
    }
  });

  // --- Chat actions -------------------------------------------------------

  router.post('/chats/:jid/:action', async (req, res) => {
    const chatJid = normalizeJid(req.params.jid);
    const parsed = z.object({ value: z.boolean().default(true) }).safeParse(req.body ?? {});
    const value = parsed.success ? parsed.data.value : true;
    try {
      if (req.params.action === 'read') await gowa.setChatRead(chatJid, value);
      else if (req.params.action === 'archive') await gowa.setChatArchived(chatJid, value);
      else if (req.params.action === 'pin') await gowa.setChatPinned(chatJid, value);
      else return void res.status(400).json({ error: `action ${req.params.action} tidak dikenal` });

      if (req.params.action === 'read') {
        await db.update(conversations).set({ unreadCount: 0 }).where(eq(conversations.chatJid, chatJid));
      }
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  // --- Groups -------------------------------------------------------------

  router.post('/groups', async (req, res) => {
    const parsed = z
      .object({ title: z.string().min(1).max(100), participants: z.array(z.string()).min(1) })
      .safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'title dan participants wajib' });
    try {
      res.json(
        await gowa.createGroup(
          parsed.data.title,
          parsed.data.participants.map((p) => normalizeJid(p)),
        ),
      );
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/groups/:jid', async (req, res) => {
    try {
      res.json(await gowa.getGroupInfo(normalizeJid(req.params.jid)));
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/groups/:jid/invite', async (req, res) => {
    try {
      res.json(await gowa.getGroupInviteLink(normalizeJid(req.params.jid)));
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/groups/:jid/participants', async (req, res) => {
    const parsed = z
      .object({ action: z.enum(['add', 'remove']), participants: z.array(z.string()).min(1) })
      .safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Payload tidak valid' });
    const groupJid = normalizeJid(req.params.jid);
    const list = parsed.data.participants.map((p) => normalizeJid(p));
    try {
      res.json(
        parsed.data.action === 'add'
          ? await gowa.addGroupParticipants(groupJid, list)
          : await gowa.removeGroupParticipants(groupJid, list),
      );
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/groups/:jid/leave', async (req, res) => {
    try {
      await gowa.leaveGroup(normalizeJid(req.params.jid));
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  // --- Status (WhatsApp stories) ------------------------------------------

  router.get('/status-feed', async (_req, res) => {
    const activeSince = new Date(Date.now() - 24 * 60 * 60_000);
    const storedContacts = await db.select({
      jid: contacts.jid,
      lid: contacts.lid,
      displayName: contacts.displayName,
      pushName: contacts.pushName,
    }).from(contacts).where(eq(contacts.isGroup, false)).catch(() => []);
    const contactNames = buildStatusContactNameMap(storedContacts);
    try {
      const live = await gowa.getActiveStatuses(activeSince);
      res.json({ source: 'gowa', statuses: live.map((m) => ({
        id: m.id,
        externalMessageId: m.id,
        senderJid: m.sender_jid,
        senderName: resolveStatusSenderName(m.sender_jid, m.sender_name, contactNames),
        messageType: m.media_type || 'text',
        text: m.content ?? '',
        sentAt: m.timestamp,
      })) });
      return;
    } catch {
      // Keep the dashboard usable when the linked device cannot serve history.
    }
    const rows = await db
      .select({
        id: messages.id,
        externalMessageId: messages.externalMessageId,
        senderJid: messages.senderJid,
        senderName: messages.senderName,
        messageType: messages.messageType,
        text: sql<string>`coalesce(nullif(${messages.normalizedText}, ''), ${messages.originalText})`,
        media: messages.mediaMetadata,
        sentAt: messages.sentAt,
      })
      .from(messages)
      .innerJoin(convTable, eq(convTable.id, messages.conversationId))
      .where(and(eq(convTable.chatJid, STATUS_BROADCAST), eq(messages.direction, 'inbound'),
        eq(messages.isDeleted, false), isNull(messages.duplicateOfId), gte(messages.sentAt, activeSince)))
      .orderBy(desc(messages.sentAt))
      .limit(100);
    res.json({ source: 'archive', statuses: rows.map((row) => ({
      ...row,
      senderName: resolveStatusSenderName(row.senderJid, row.senderName, contactNames),
    })) });
  });

  router.get('/statuses/:id/media', async (req, res) => {
    const [status] = await db
      .select({
        externalMessageId: messages.externalMessageId,
        senderJid: messages.senderJid,
        messageType: messages.messageType,
      })
      .from(messages)
      .innerJoin(convTable, eq(convTable.id, messages.conversationId))
      .where(and(
        eq(messages.id, req.params.id),
        eq(messages.direction, 'inbound'),
        eq(convTable.chatJid, STATUS_BROADCAST),
        eq(messages.isDeleted, false),
        isNull(messages.duplicateOfId),
      ))
      .limit(1);

    if (!status) return void res.status(404).json({ error: 'Status tidak ditemukan' });
    if (!['image', 'video', 'media'].includes(status.messageType)) {
      return void res.status(409).json({ error: 'Status ini tidak berisi media gambar/video.' });
    }

    try {
      const saved = await gowa.downloadMessageMedia(
        status.externalMessageId,
        STATUS_BROADCAST,
        { timeoutMs: 60_000 },
      );
      const reference = saved.file_url || saved.file_path;
      if (!reference) return void res.status(409).json({ error: 'GOWA tidak mengembalikan lokasi media status.' });

      const file = await gowa.downloadStoredMediaPath(reference, {
        timeoutMs: 60_000,
        maxBytes: 64 * 1024 * 1024,
      });
      const sniffedType = sniffImageOrVideo(file.buffer);
      if (!sniffedType) {
        return void res.status(415).json({ error: 'Isi file status bukan gambar atau video yang didukung.' });
      }

      const filename = (saved.filename || `status-${req.params.id}`).replace(/[\r\n"\\/]/g, '_').slice(0, 120);
      res.setHeader('Content-Type', sniffedType);
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(file.buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/does not contain downloadable media|message.*not found|not found in chat|not found for current device/i.test(message)) {
        return void res.status(409).json({ error: 'Media status tidak lagi tersedia di GOWA. Jika status masih aktif, coba buka statusnya di WhatsApp lalu muat ulang.' });
      }
      fail(res, err);
    }
  });

  router.post('/status/post', async (req, res) => {
    const parsed = z
      .object({
        text: z.string().max(1000).optional(),
        imageUrl: z.string().url().optional(),
        caption: z.string().max(300).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success || (!parsed.data.text && !parsed.data.imageUrl)) {
      return void res.status(400).json({ error: 'text atau imageUrl wajib' });
    }
    try {
      const out = parsed.data.imageUrl
        ? await gowa.postImageStatus(parsed.data.imageUrl, parsed.data.caption)
        : await gowa.postTextStatus(parsed.data.text!);
      res.json({ ok: true, messageId: out.message_id });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/status/reply', async (req, res) => {
    const parsed = z
      .object({
        authorJid: z.string().min(3),
        statusMessageId: z.string().min(3),
        text: z.string().min(1).max(1000),
      })
      .safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Payload tidak valid' });
    try {
      const sent = await gowa.sendTextMessage(normalizeJid(parsed.data.authorJid), parsed.data.text, {
        replyMessageId: parsed.data.statusMessageId,
      });
      res.json({ ok: true, messageId: sent.message_id });
    } catch (err) {
      fail(res, err);
    }
  });

  return router;
}

function sniffImageOrVideo(buffer: Buffer): string | null {
  if (
    buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  ) return 'image/jpeg';
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 && buffer.subarray(1, 4).toString('ascii') === 'PNG' &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) return 'image/png';
  if (buffer.subarray(0, 6).toString('ascii') === 'GIF87a' || buffer.subarray(0, 6).toString('ascii') === 'GIF89a') {
    return 'image/gif';
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') return 'video/mp4';
  if (buffer.length >= 4 && buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return 'video/webm';
  }
  return null;
}

function sniffPlayableMedia(buffer: Buffer, declaredType: string): string | null {
  const visual = sniffImageOrVideo(buffer);
  if (visual === 'video/mp4' && declaredType.startsWith('audio/mp4')) return 'audio/mp4';
  if (visual === 'video/webm' && declaredType.startsWith('audio/webm')) return 'audio/webm';
  if (visual) return visual;
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') return 'audio/ogg';
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WAVE') return 'audio/wav';
  if (buffer.subarray(0, 3).toString('ascii') === 'ID3' ||
      (declaredType.startsWith('audio/mpeg') && buffer.length > 2 && buffer[0] === 0xff && (buffer[1]! & 0xe0) === 0xe0)) return 'audio/mpeg';
  return null;
}
