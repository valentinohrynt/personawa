import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type RequestListener, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { and, eq, inArray } from '../../apps/api/node_modules/drizzle-orm/index.js';
import { expect, it, vi } from 'vitest';
import { loadConfig } from '@persona/config';
import { aiGenerations, aiProviders, contacts, conversations, createDb, createPool, devices, messageEvents, messages, settings, trainingExamples } from '@persona/database';
import { createApp } from '../../apps/api/src/app.js';
import { createQueues } from '../../apps/api/src/queues.js';
import { handleInboundMessageJob } from '../../apps/worker/src/handlers/inbound.js';
import { handleLearningJob } from '../../apps/worker/src/handlers/learning.js';
import { getReplyState } from '../../apps/worker/src/handlers/inbound-context.js';

const require = createRequire(new URL('../../apps/worker/package.json', import.meta.url));
const { Worker } = require('bullmq') as typeof import('../../apps/worker/node_modules/bullmq');
const databaseUrl = process.env.PERSONA_REPLY_TEST_DATABASE_URL ?? '';
const redisUrl = process.env.REDIS_TEST_URL ?? '';

async function listen(handler: RequestListener): Promise<{ server: Server; url: string }> {
  const server = createServer(handler).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No TCP address for test server');
  return { server, url: `http://127.0.0.1:${address.port}` };
}

it.skipIf(!databaseUrl || !redisUrl)('answers a WhatsApp burst even when messages arrive during generation', async () => {
  const pool = createPool(databaseUrl);
  const db = createDb(pool);
  const queues = createQueues(redisUrl);
  const prompts: string[] = [];
  const sends: string[] = [];
  let startFirstGeneration!: () => void;
  let releaseFirstGeneration!: () => void;
  const firstGenerationStarted = new Promise<void>((resolve) => { startFirstGeneration = resolve; });
  const firstGenerationReleased = new Promise<void>((resolve) => { releaseFirstGeneration = resolve; });
  const stub = await listen(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/chat/completions') {
      prompts.push(body);
      const first = prompts.length === 1;
      if (first) {
        startFirstGeneration();
        await firstGenerationReleased;
      }
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
        action: 'reply', messages: [{ content: first ? 'stale draft' : 'the bundled answer' }], confidence: 0.9,
      }) } }] }));
    } else if (req.url === '/send/message') {
      sends.push(JSON.parse(body).message);
      res.end(JSON.stringify({ results: { message_id: 'fake-wa-reply', status: 'sent' } }));
    } else {
      res.statusCode = 404;
      res.end('{}');
    }
  });
  const config = loadConfig({ LOG_LEVEL: 'fatal', GOWA_BASE_URL: stub.url });
  const api = await listen(createApp(db, config, queues));
  const worker = new Worker('inbound-message', (job) => handleInboundMessageJob(db, config, job.data), {
    connection: queues.redis, concurrency: 2, autorun: false,
  });
  const privateJid = '628000000012@s.whatsapp.net';
  const newJid = '628000000013@s.whatsapp.net';
  const deviceId = `test-device-${randomUUID()}`;

  const webhook = (id: string, text: string, event = 'message', extra: Record<string, unknown> = {}) => {
    const body = JSON.stringify({ event, device_id: deviceId, payload: {
      id, chat_id: newJid, from: newJid, timestamp: new Date().toISOString(), body: text, ...extra,
    } });
    return fetch(`${api.url}/api/webhooks/gowa`, { method: 'POST', body, headers: {
      'Content-Type': 'application/json',
      'X-Hub-Signature-256': `sha256=${createHmac('sha256', config.GOWA_WEBHOOK_SECRET).update(body).digest('hex')}`,
    } });
  };

  try {
    await db.update(settings).set({ value: 'automatic' }).where(eq(settings.key, 'operation_mode'));
    await db.update(settings).set({ value: 500 }).where(eq(settings.key, 'message_buffer_ms'));
    await db.update(aiProviders).set({ isActive: false });
    await db.update(aiProviders).set({ isActive: true, baseUrl: stub.url }).where(eq(aiProviders.slug, 'openai_compatible'));
    const [privateContact] = await db.insert(contacts).values({ jid: privateJid }).returning();
    const [privateConv] = await db.insert(conversations).values({ contactId: privateContact!.id, chatJid: privateJid }).returning();
    const [privateReply] = await db.insert(messages).values({
      conversationId: privateConv!.id, contactId: privateContact!.id, externalMessageId: 'style-private',
      senderJid: privateJid, sentAt: new Date(), direction: 'outbound', authorship: 'owner_human',
      originalText: 'iya nih confidential-phrase',
    }).returning();
    await db.insert(messages).values({
      conversationId: privateConv!.id, contactId: privateContact!.id, externalMessageId: 'style-private-inbound',
      senderJid: privateJid, sentAt: new Date(Date.now() - 1000), direction: 'inbound', authorship: 'incoming_contact',
      originalText: 'private question',
    });
    const learningJob = { conversationId: privateConv!.id, messageId: privateReply!.id };
    await db.update(settings).set({ value: false }).where(eq(settings.key, 'auto_learning_enabled'));
    await handleLearningJob(db, learningJob);
    const getExamples = () => db.select().from(trainingExamples).where(eq(trainingExamples.contactId, privateContact!.id));
    expect(await getExamples()).toHaveLength(0);
    await db.update(settings).set({ value: true }).where(eq(settings.key, 'auto_learning_enabled'));
    await handleLearningJob(db, learningJob);
    expect(await getExamples()).toHaveLength(1);

    const enqueue = vi.spyOn(queues.inbound, 'add').mockRejectedValueOnce(new Error('temporary queue failure'));
    expect((await webhook('burst-1', 'are you around?')).status).toBe(500);
    expect((await webhook('burst-1', 'are you around?')).status).toBe(200);
    enqueue.mockRestore();
    expect((await webhook('burst-2', 'quick question')).status).toBe(200);
    expect(await queues.inbound.getJobCountByTypes('delayed')).toBe(1);
    void worker.run();
    await firstGenerationStarted;

    expect((await webhook('burst-3', 'do you have time tomorrow?')).status).toBe(200);
    expect((await webhook('burst-4', 'morning is best')).status).toBe(200);
    releaseFirstGeneration();

    await vi.waitFor(async () => {
      const generations = await db.select({ status: aiGenerations.status }).from(aiGenerations)
        .innerJoin(conversations, eq(conversations.id, aiGenerations.conversationId))
        .where(eq(conversations.chatJid, newJid));
      expect(generations.map((row) => row.status).sort()).toEqual(['discarded_stale', 'sent']);
    }, { timeout: 5000 });
    expect(sends).toEqual(['[Persona AI] the bundled answer']);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('do you have time tomorrow?');
    expect(prompts[1]).toContain('morning is best');
    expect(prompts[1]).toContain('Average message length in characters');
    expect(prompts[1]).not.toContain('confidential-phrase');
    const [newConv] = await db.select().from(conversations).where(eq(conversations.chatJid, newJid));
    const replayed = await db.select().from(messages).where(and(
      eq(messages.conversationId, newConv!.id), eq(messages.externalMessageId, 'burst-1'),
    ));
    expect(replayed).toHaveLength(1);

    // GOWA can forward a change before the corresponding original arrives.
    const pendingEdit = await webhook('early-edit-event', 'final text', 'message.edited', {
      chat_id: privateJid, original_message_id: 'early-original',
    });
    expect(pendingEdit.status).toBe(200);
    await db.insert(messages).values({
      conversationId: privateConv!.id, contactId: privateContact!.id, externalMessageId: 'early-original',
      senderJid: privateJid, sentAt: new Date(), direction: 'inbound', authorship: 'incoming_contact',
      originalText: 'superseded text', source: 'gowa_history',
    });
    const earlyRows = () => db.select().from(messages).where(and(
      eq(messages.conversationId, privateConv!.id), eq(messages.externalMessageId, 'early-original'),
    ));
    expect(await earlyRows()).toMatchObject([{ originalText: 'final text', isEdited: true }]);
    const alternateDevice = await db.insert(messages).values({
      conversationId: privateConv!.id, contactId: privateContact!.id, externalMessageId: 'early-original',
      deviceGowaId: deviceId, senderJid: privateJid, sentAt: new Date(), direction: 'inbound', authorship: 'incoming_contact',
      originalText: 'superseded text', source: 'webhook',
    }).onConflictDoNothing().returning();
    expect(alternateDevice).toHaveLength(0);
    expect((await webhook('revoke-history', '', 'message.revoked', {
      chat_id: privateJid, revoked_message_id: 'early-original', revoked_from_me: true,
    })).status).toBe(200);
    expect((await webhook('late-edit', 'must stay hidden', 'message.edited', { chat_id: privateJid, original_message_id: 'early-original' })).status).toBe(200);
    expect(await earlyRows()).toMatchObject([{ originalText: 'final text', isDeleted: true }]);
    expect((await webhook('edit-reply', 'corrected response', 'message.edited', {
      chat_id: privateJid, original_message_id: 'style-private', is_from_me: true,
    })).status).toBe(200);
    expect(await getExamples()).toMatchObject([{ approved: false }]);

    await db.update(contacts).set({ aiMode: 'disabled' }).where(eq(contacts.id, privateContact!.id));
    expect(await getReplyState(db, config, privateConv!.id)).toBeNull();
    await db.update(conversations).set({ aiMode: 'draft' }).where(eq(conversations.id, privateConv!.id));
    expect(await getReplyState(db, config, privateConv!.id)).toMatchObject({ effectiveMode: 'draft' });

    const login = await fetch(api.url + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: config.OWNER_USERNAME, password: config.OWNER_PASSWORD }) });
    expect(login.ok).toBe(true);
    const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    const listing = await fetch(api.url + '/api/conversations', { headers: { cookie } });
    expect(listing.ok).toBe(true);
    const listed = (await listing.json()).conversations.find((item: { id: string }) => item.id === privateConv!.id);
    expect(listed).toMatchObject({ contactMode: 'disabled', effectiveMode: 'draft', lastMessageText: 'corrected response' });

    const stream = await fetch(api.url + '/api/events', { headers: { cookie }, signal: AbortSignal.timeout(8000) });
    const reader = stream.body!.getReader();
    const decoder = new TextDecoder();
    try {
      expect(decoder.decode((await reader.read()).value)).toContain('event: connected');
      expect((await webhook('live-edit-event', 'updated while the dashboard is open', 'message.edited', {
        original_message_id: 'burst-4',
      })).status).toBe(200);
      const notification = decoder.decode((await reader.read()).value);
      expect(notification).toContain('event: message');
    } finally {
      await reader.cancel();
    }
  } finally {
    releaseFirstGeneration();
    await worker.close();
    await queues.close();
    await db.delete(contacts).where(inArray(contacts.jid, [privateJid, newJid]));
    await db.delete(messageEvents).where(eq(messageEvents.deviceGowaId, deviceId));
    await db.delete(devices).where(eq(devices.gowaDeviceId, deviceId));
    await pool.end();
    await Promise.all([api.server, stub.server].map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  }
}, 30_000);
