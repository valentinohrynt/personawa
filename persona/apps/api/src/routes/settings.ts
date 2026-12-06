import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  aiProviderCredentials, aiProviders, auditLogs,
  jobRecords, settings, type Database,
} from '@persona/database';
import { createAiProvider } from '@persona/ai';
import { encryptSecret, maskSecret, OPERATION_MODES, type AiProviderType } from '@persona/shared';
import type { AppConfig } from '@persona/config';
import type { AppQueues } from '../queues.js';
import { setSettingValue } from '../services/settings.js';

export function createSettingsRouter(db: Database, config: AppConfig, queues: AppQueues): Router {
  const router = Router();

  router.get('/providers', async (_req, res) => {
    const providers = await db.select().from(aiProviders);
    const creds = await db.select({
      providerSlug: aiProviderCredentials.providerSlug,
      maskedKey: aiProviderCredentials.maskedKey,
    }).from(aiProviderCredentials);
    const credMap = new Map(creds.map((c) => [c.providerSlug, c.maskedKey]));
    res.json({ providers: providers.map((p) => ({ ...p, maskedKey: credMap.get(p.slug) ?? '' })) });
  });

  router.put('/providers/:slug', async (req, res) => {
    const parsed = z.object({
      model: z.string().min(1).optional(),
      baseUrl: z.string().nullable().optional(),
      temperature: z.number().min(0).max(2).optional(),
      maxOutputTokens: z.number().int().min(64).max(8192).optional(),
      timeoutMs: z.number().int().min(2000).max(120000).optional(),
      zdrOnly: z.boolean().optional(),
      isActive: z.boolean().optional(),
      apiKey: z.string().optional(),
    }).safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Invalid provider settings' });

    const { apiKey, ...rest } = parsed.data;
    if (rest.isActive) await db.update(aiProviders).set({ isActive: false });
    await db.update(aiProviders).set({ ...rest, updatedAt: new Date() }).where(eq(aiProviders.slug, req.params.slug));

    if (apiKey && apiKey.trim().length > 0) {
      const encryptedApiKey = encryptSecret(apiKey.trim(), config.ENCRYPTION_KEY);
      const maskedKey = maskSecret(apiKey.trim());
      await db.insert(aiProviderCredentials).values({
        providerSlug: req.params.slug,
        encryptedApiKey,
        maskedKey,
      }).onConflictDoUpdate({
        target: aiProviderCredentials.providerSlug,
        set: { encryptedApiKey, maskedKey, updatedAt: new Date() },
      });
    }

    await db.insert(auditLogs).values({ action: 'update_provider', resourceType: 'ai_provider', resourceId: req.params.slug });
    res.json({ ok: true });
  });

  router.post('/providers/:slug/test', async (req, res) => {
    const [p] = await db.select().from(aiProviders).where(eq(aiProviders.slug, req.params.slug)).limit(1);
    if (!p) return void res.status(404).json({ error: 'Provider not found' });
    const bodyKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey : '';
    const provider = createAiProvider({
      slug: p.slug as AiProviderType,
      apiKey: bodyKey,
      model: p.model,
      baseUrl: p.baseUrl ?? undefined,
      temperature: p.temperature,
      maxOutputTokens: p.maxOutputTokens,
      timeoutMs: p.timeoutMs,
      maxRetries: 0,
      zdrOnly: p.zdrOnly,
    });
    res.json(await provider.testConnection());
  });

  router.get('/queues', async (_req, res) => {
    const [inboundCounts, importCounts, learningCounts, embeddingCounts, recentJobs] = await Promise.all([
      queues.inbound.getJobCounts(),
      queues.historyImport.getJobCounts(),
      queues.learning.getJobCounts(),
      queues.embedding.getJobCounts(),
      db.select().from(jobRecords).orderBy(desc(jobRecords.updatedAt)).limit(50),
    ]);
    res.json({
      queues: { inbound: inboundCounts, historyImport: importCounts, learning: learningCounts, embedding: embeddingCounts },
      recentJobs,
    });
  });

  router.post('/queues/:name/:action', async (req, res) => {
    const map = { inbound: queues.inbound, historyImport: queues.historyImport, learning: queues.learning, embedding: queues.embedding } as const;
    const q = map[req.params.name as keyof typeof map];
    if (!q) return void res.status(404).json({ error: 'Queue not found' });
    if (req.params.action === 'pause') await q.pause();
    else if (req.params.action === 'resume') await q.resume();
    else return void res.status(400).json({ error: 'Unknown action' });
    res.json({ ok: true });
  });

  router.get('/system', async (_req, res) => {
    const rows = await db.select().from(settings);
    const map: Record<string, unknown> = {};
    for (const r of rows) map[r.key] = r.value;
    res.json({ settings: map });
  });

  router.put('/system', async (req, res) => {
    const parsed = z.record(z.unknown()).safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Invalid settings object' });
    if (parsed.data.operation_mode && !OPERATION_MODES.includes(parsed.data.operation_mode as never)) {
      return void res.status(400).json({ error: 'Invalid operation_mode' });
    }
    for (const [k, v] of Object.entries(parsed.data)) await setSettingValue(db, k, v);
    await db.insert(auditLogs).values({ action: 'update_system_settings', resourceType: 'settings', details: parsed.data });
    res.json({ ok: true });
  });

  router.post('/emergency-stop', async (req, res) => {
    const active = Boolean(req.body?.active ?? true);
    await setSettingValue(db, 'emergency_stop', active);
    if (active) await queues.inbound.pause();
    else await queues.inbound.resume();
    await db.insert(auditLogs).values({ action: active ? 'emergency_stop_on' : 'emergency_stop_off', resourceType: 'system' });
    res.json({ ok: true, emergencyStop: active });
  });

  return router;
}
