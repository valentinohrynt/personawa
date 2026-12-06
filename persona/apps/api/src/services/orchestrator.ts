import { eq } from 'drizzle-orm';
import {
  aiGenerations, aiProviderCredentials, aiProviders, aiUsage,
  conversationStates, settings, type Database,
} from '@persona/database';
import { assembleTokenBudgetedPrompt, createAiProvider, type AiGenerateResult } from '@persona/ai';
import { decryptSecret, validateAiOutputSafety, type AiProviderType } from '@persona/shared';
import type { AppConfig } from '@persona/config';
import { getSettingValue } from './settings.js';
import { loadConversationContext } from './context.js';

export interface OrchestratorOutput {
  generationId?: string;
  result: AiGenerateResult;
  stale: boolean;
  retrievedMemoriesCount: number;
  retrievedExamplesCount: number;
  injectionDetected: boolean;
}

export interface ProviderRuntimeSettings {
  thinkingLevel?: 'low' | 'medium' | 'high';
  thinkingBudget?: number;
  reasoningEffort?: 'low' | 'medium' | 'high';
}

export async function loadProviderRuntimeSettings(db: Database): Promise<ProviderRuntimeSettings> {
  const rows = await db.select().from(settings);
  const map = new Map(rows.map((r) => [r.key, r.value]));

  const rawThinking = String(map.get('gemini_thinking_level') ?? 'low');
  const rawEffort = String(map.get('openrouter_reasoning_effort') ?? '');
  const rawBudget = map.get('gemini_thinking_budget');
  const budget =
    typeof rawBudget === 'number' && Number.isFinite(rawBudget) && rawBudget >= 0
      ? Math.min(32768, Math.floor(rawBudget))
      : undefined;

  const levels = ['low', 'medium', 'high'] as const;
  return {
    thinkingLevel: levels.includes(rawThinking as (typeof levels)[number])
      ? (rawThinking as 'low' | 'medium' | 'high')
      : 'low',
    thinkingBudget: budget,
    reasoningEffort: levels.includes(rawEffort as (typeof levels)[number])
      ? (rawEffort as 'low' | 'medium' | 'high')
      : undefined,
  };
}

export async function generateConversationReply(
  db: Database,
  config: AppConfig,
  conversationId: string,
  options: { overrideProviderSlug?: AiProviderType; dryRun?: boolean; simulatedMessage?: string } = {},
): Promise<OrchestratorOutput> {
  const ctx = await loadConversationContext(db, conversationId, options.simulatedMessage, config.ENCRYPTION_KEY);
  const tokenBudget = await getSettingValue<number>(db, 'context_token_budget', config.CONTEXT_TOKEN_BUDGET);

  const prompt = assembleTokenBudgetedPrompt({
    ownerDisplayName: 'Owner',
    personalityInstructions: ctx.profileVer?.customInstructions ?? 'Reply naturally in the owner style.',
    styleSummary: ctx.styleSummary,
    relationshipProfileText: ctx.relRow?.enabled && ctx.relRow.ownerApproved
      ? `Type: ${ctx.relRow.relationshipType}, Tone: ${ctx.relRow.tonePreference}. ${ctx.relRow.behavioralNotes}`
      : 'No special relationship profile. Use a friendly, neutral tone and infer familiarity only from the current chat.',
    memoriesText: ctx.memoriesList.map((m) => `[${m.memoryType}] ${m.content}`),
    styleExamples: ctx.styleExamplesList.map((e) => ({ incoming: e.incomingText, response: e.ownerResponseText })),
    recentMessages: ctx.recentFormatted,
    tokenBudget,
    recentOwnReplies: ctx.recentOwnReplies,
  });

  const providerCfg = options.overrideProviderSlug
    ? (await db.select().from(aiProviders).where(eq(aiProviders.slug, options.overrideProviderSlug)).limit(1))[0]
    : (await db.select().from(aiProviders).where(eq(aiProviders.isActive, true)).limit(1))[0];
  if (!providerCfg) throw new Error('No active AI provider configured');

  const [credRow] = await db.select().from(aiProviderCredentials).where(eq(aiProviderCredentials.providerSlug, providerCfg.slug)).limit(1);
  const apiKey = credRow ? decryptSecret(credRow.encryptedApiKey, config.ENCRYPTION_KEY) : '';

  const provider = createAiProvider({
    slug: providerCfg.slug as AiProviderType,
    apiKey,
    model: providerCfg.model,
    baseUrl: providerCfg.baseUrl ?? undefined,
    temperature: providerCfg.temperature,
    maxOutputTokens: providerCfg.maxOutputTokens,
    timeoutMs: providerCfg.timeoutMs,
    maxRetries: providerCfg.maxRetries,
    zdrOnly: providerCfg.zdrOnly,
    ...(await loadProviderRuntimeSettings(db)),
  });

  const result = await provider.generateStructuredReply(prompt);
  for (const msg of result.structured.messages) {
    const check = validateAiOutputSafety(msg.content, [apiKey, config.ENCRYPTION_KEY, config.SESSION_SECRET]);
    if (!check.safe) throw new Error(`Unsafe AI output blocked: ${check.reason}`);
  }

  const [afterState] = await db.select().from(conversationStates).where(eq(conversationStates.conversationId, conversationId)).limit(1);
  const stale = (afterState?.revision ?? 0) !== ctx.revisionAtStart;
  if (options.dryRun) {
    return {
      result,
      stale,
      retrievedMemoriesCount: ctx.memoriesList.length,
      retrievedExamplesCount: ctx.styleExamplesList.length,
      injectionDetected: ctx.injectionDetected,
    };
  }

  const [gen] = await db.insert(aiGenerations).values({
    conversationId,
    providerSlug: result.providerSlug,
    model: result.model,
    action: result.structured.action,
    generatedMessages: result.structured.messages,
    confidence: result.structured.confidence,
    status: stale ? 'discarded_stale' : 'pending_review',
    revisionAtStart: ctx.revisionAtStart,
    latencyMs: result.latencyMs,
  }).returning();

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

  return {
    generationId: gen?.id,
    result,
    stale,
    retrievedMemoriesCount: ctx.memoriesList.length,
    retrievedExamplesCount: ctx.styleExamplesList.length,
    injectionDetected: ctx.injectionDetected,
  };
}
