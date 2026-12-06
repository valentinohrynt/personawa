import os from 'node:os';
import { Router } from 'express';
import { desc, eq, sql } from 'drizzle-orm';
import {
  aiGenerations,
  aiProviders,
  aiUsage,
  auditLogs,
  conversations,
  devices,
  jobRecords,
  memories,
  messages,
  trainingExamples,
  type Database,
} from '@persona/database';
import { addSseClient } from '../sse.js';
import { getSettingValue } from '../services/settings.js';
import { GowaClient } from '@persona/gowa';
import { loadConfig } from '@persona/config';
import { resolvePricing } from '@persona/ai';

export function createOverviewRouter(db: Database): Router {
  const router = Router();
  const cfg = loadConfig();
  const gowa = new GowaClient({
    baseUrl: cfg.GOWA_BASE_URL,
    username: cfg.GOWA_BASIC_AUTH_USER,
    password: cfg.GOWA_BASIC_AUTH_PASS,
    deviceId: cfg.GOWA_DEVICE_ID,
    timeoutMs: 3000,
  });

  router.get('/events', (_req, res) => {
    addSseClient(res);
  });

  router.get('/overview', async (_req, res) => {
    const [
      [convCount],
      [msgCount],
      [ownerMsgCount],
      [exampleCount],
      [memoryCount],
      [pendingJobs],
      [failedJobs],
      [usageAgg],
      [latencyAgg],
      activeProviderRows,
      deviceRows,
      recentAudit,
      operationMode,
      emergencyStop,
    ] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(conversations),
      db.select({ count: sql<number>`count(*)::int` }).from(messages),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(messages)
        .where(eq(messages.authorship, 'owner_human')),
      db.select({ count: sql<number>`count(*)::int` }).from(trainingExamples),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(memories)
        .where(eq(memories.isActive, true)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(jobRecords)
        .where(eq(jobRecords.status, 'waiting')),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(jobRecords)
        .where(eq(jobRecords.status, 'failed')),
      db
        .select({
          totalTokens: sql<number>`coalesce(sum(${aiUsage.totalTokens}), 0)::int`,
          promptTokens: sql<number>`coalesce(sum(${aiUsage.promptTokens}), 0)::int`,
          completionTokens: sql<number>`coalesce(sum(${aiUsage.completionTokens}), 0)::int`,
          reasoningTokens: sql<number>`coalesce(sum(${aiUsage.reasoningTokens}), 0)::int`,
          estimatedCostUsd: sql<number>`coalesce(sum(${aiUsage.estimatedCostUsd}), 0)::real`,
        })
        .from(aiUsage),
      db
        .select({
          avgLatencyMs: sql<number>`coalesce(avg(${aiGenerations.latencyMs}), 0)::int`,
        })
        .from(aiGenerations),
      db.select().from(aiProviders).where(eq(aiProviders.isActive, true)).limit(1),
      db.select().from(devices).limit(5),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(10),
      getSettingValue<string>(db, 'operation_mode', 'observe'),
      getSettingValue<boolean>(db, 'emergency_stop', false),
    ]);

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    let gowaConnected = deviceRows.some((d) => d.status === 'connected');
    try {
      const st = await gowa.getStatus();
      gowaConnected = Boolean(st.is_connected && st.is_logged_in);
    } catch { /* fallback to DB */ }

    res.json({
      gowa: {
        connected: gowaConnected,
        devices: deviceRows,
      },
      aiProvider: activeProviderRows[0] ?? null,
      operationMode,
      emergencyStop,
      counts: {
        conversations: convCount?.count ?? 0,
        messages: msgCount?.count ?? 0,
        ownerMessages: ownerMsgCount?.count ?? 0,
        trainingExamples: exampleCount?.count ?? 0,
        memories: memoryCount?.count ?? 0,
        pendingJobs: pendingJobs?.count ?? 0,
        failedJobs: failedJobs?.count ?? 0,
      },
      performance: {
        avgLatencyMs: latencyAgg?.avgLatencyMs ?? 0,
        totalTokens: usageAgg?.totalTokens ?? 0,
        promptTokens: usageAgg?.promptTokens ?? 0,
        completionTokens: usageAgg?.completionTokens ?? 0,
        reasoningTokens: usageAgg?.reasoningTokens ?? 0,
        estimatedCostUsd: usageAgg?.estimatedCostUsd ?? 0,
        pricing: activeProviderRows[0]
          ? (() => {
              const r = resolvePricing(activeProviderRows[0].slug, activeProviderRows[0].model);
              return {
                source: r.source,
                inputPerMillionUsd: r.pricing.inputPerMillionUsd,
                outputPerMillionUsd: r.pricing.outputPerMillionUsd,
              };
            })()
          : null,
      },
      system: {
        ramUsedMb: Math.round((totalMem - freeMem) / 1024 / 1024),
        ramTotalMb: Math.round(totalMem / 1024 / 1024),
        uptimeSec: Math.round(process.uptime()),
      },
      recentActivity: recentAudit,
    });
  });

  return router;
}
