import { eq } from 'drizzle-orm';
import type { Queue } from 'bullmq';
import { aiGenerations, aiUsage, conversationStates, messages, type Database } from '@persona/database';
import { createAiProvider } from '@persona/ai';
import { isNearDuplicateReply, validateAiOutputSafety, type AiProviderType } from '@persona/shared';
import type { AppConfig } from '@persona/config';
import { dispatchAutoReply } from './inbound-send.js';
import { getReplyState, getWorkerSetting, prepareInboundGeneration } from './inbound-context.js';
import { persistMemoryCandidates } from './memory-writer.js';

export async function handleInboundMessageJob(
  db: Database,
  config: AppConfig,
  data: { conversationId: string; messageId: string },
  embeddingQueue?: Queue,
): Promise<void> {
  const prepared = await prepareInboundGeneration(db, config, data.conversationId);
  if (!prepared) return;

  const { conv, effectiveMode, revisionAtStart, prompt, providerCfg, apiKey, runtime, recentOwnReplies, latestInboundRow } = prepared;

  const result = await createAiProvider({
    slug: providerCfg.slug as AiProviderType,
    apiKey,
    model: providerCfg.model,
    baseUrl: providerCfg.baseUrl ?? undefined,
    temperature: providerCfg.temperature,
    maxOutputTokens: providerCfg.maxOutputTokens,
    timeoutMs: providerCfg.timeoutMs,
    maxRetries: providerCfg.maxRetries,
    zdrOnly: providerCfg.zdrOnly,
    ...runtime,
  }).generateStructuredReply(prompt);

  for (const m of result.structured.messages) {
    if (!validateAiOutputSafety(m.content, [apiKey, config.ENCRYPTION_KEY, config.SESSION_SECRET]).safe) {
      return;
    }
  }

  const [afterState] = await db
    .select()
    .from(conversationStates)
    .where(eq(conversationStates.conversationId, conv.id))
    .limit(1);
  const stale = (afterState?.revision ?? 0) !== revisionAtStart;

  // Repetition guard: never auto-send a near-duplicate of the last replies.
  // It becomes a draft for the owner instead of another robotic "sorry baru buka wa".
  const candidate = result.structured.messages.map((m) => m.content).join('\n');
  const duplicate = isNearDuplicateReply(candidate, recentOwnReplies);

  const [gen] = await db
    .insert(aiGenerations)
    .values({
      conversationId: conv.id,
      providerSlug: result.providerSlug,
      model: result.model,
      action: result.structured.action,
      generatedMessages: result.structured.messages,
      confidence: result.structured.confidence,
      status: stale ? 'discarded_stale' : 'pending_review',
      revisionAtStart,
      latencyMs: result.latencyMs,
    })
    .returning();

  await db.insert(aiUsage).values({
    generationId: gen?.id ?? null,
    providerSlug: result.providerSlug,
    model: result.model,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    reasoningTokens: result.reasoningTokens,
    totalTokens: result.totalTokens,
    estimatedCostUsd: result.estimatedCostUsd,
  });

  // Persist LLM-proposed memories as PENDING rows (never active until approved).
  if (!stale && result.structured.memoryCandidates.length > 0) {
    try {
      const createdMemoryIds = await persistMemoryCandidates(
        db,
        conv.contactId,
        result.structured.memoryCandidates,
        latestInboundRow.id,
      );
      if (embeddingQueue) {
        for (const id of createdMemoryIds) {
          await embeddingQueue.add('embed-memory', { kind: 'memory', id }, {
            attempts: 5,
            backoff: { type: 'exponential', delay: 5_000 },
            removeOnComplete: true,
            removeOnFail: false,
          });
        }
      }
    } catch (err) {
      // Preserve the already-created generation but make the failed memory write visible.
      // The worker's periodic embedding scan repairs missing vectors, not missing memories.
      console.error('Memory candidate persistence/enqueue failed:', err);
    }
  }

  if (stale) return;
  if (effectiveMode === 'automatic' && !duplicate && !result.structured.requiresReview &&
      (result.structured.action === 'reply' || result.structured.action === 'clarify') && candidate.trim()) {
    const prefix = await getWorkerSetting<string>(db, 'ai_disclosure_prefix', '');
    const current = await getReplyState(db, config, conv.id);
    if (current && current.revisionAtStart !== revisionAtStart) {
      await db.update(aiGenerations).set({ status: 'discarded_stale' }).where(eq(aiGenerations.id, gen!.id));
      return;
    }
    if (current?.effectiveMode === 'automatic') {
      await dispatchAutoReply(db, config, {
        conversationId: conv.id,
        contactId: conv.contactId,
        deviceGowaId: latestInboundRow.deviceGowaId,
        chatJid: conv.chatJid,
        messageId: latestInboundRow.id,
        generationId: gen!.id,
        prefix,
        messages: result.structured.messages,
      });
    }
  }

  await db.update(messages).set({ processingStatus: 'reply_processed' }).where(eq(messages.id, latestInboundRow.id));
}
