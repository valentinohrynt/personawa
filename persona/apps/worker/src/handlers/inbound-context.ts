import { and, desc, eq, isNull } from 'drizzle-orm';
import {
  aiProviderCredentials, aiProviders, contacts, conversations, conversationStates,
  messages, personalityProfiles, personalityProfileVersions,
  relationshipProfiles, settings, type Database,
} from '@persona/database';
import { assembleTokenBudgetedPrompt } from '@persona/ai';
import {
  getInboundTurnText, loadOwnerStyleSummary, resolveEmbeddingProvider, retrieveContactScopedMemories, retrieveStyleExamples,
} from '@persona/memory';
import { decryptSecret, resolveOperationMode, wrapUntrustedMessage, type OperationMode } from '@persona/shared';
import type { AppConfig } from '@persona/config';

export async function getWorkerSetting<T>(db: Database, key: string, fallback: T): Promise<T> {
  const [row] = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  return row ? (row.value as T) : fallback;
}

const THINKING_LEVELS = ['low', 'medium', 'high'] as const;

export async function getProviderRuntimeSettings(db: Database): Promise<{
  thinkingLevel?: 'low' | 'medium' | 'high';
  thinkingBudget?: number;
  reasoningEffort?: 'low' | 'medium' | 'high';
}> {
  const rawThinking = await getWorkerSetting<string>(db, 'gemini_thinking_level', 'low');
  const rawEffort = await getWorkerSetting<string>(db, 'openrouter_reasoning_effort', '');
  const rawBudget = await getWorkerSetting<number | null>(db, 'gemini_thinking_budget', null);
  const budget = typeof rawBudget === 'number' && Number.isFinite(rawBudget) && rawBudget >= 0
    ? Math.min(32768, Math.floor(rawBudget))
    : undefined;
  return {
    thinkingLevel: THINKING_LEVELS.includes(rawThinking as (typeof THINKING_LEVELS)[number])
      ? (rawThinking as 'low' | 'medium' | 'high')
      : 'low',
    thinkingBudget: budget,
    reasoningEffort: THINKING_LEVELS.includes(rawEffort as (typeof THINKING_LEVELS)[number])
      ? (rawEffort as 'low' | 'medium' | 'high')
      : undefined,
  };
}

export async function getReplyState(
  db: Database,
  config: AppConfig,
  conversationId: string,
) {
  if (await getWorkerSetting<boolean>(db, 'emergency_stop', false)) return null;
  const [row] = await db.select({ conv: conversations, contactMode: contacts.aiMode }).from(conversations)
    .innerJoin(contacts, eq(contacts.id, conversations.contactId)).where(eq(conversations.id, conversationId)).limit(1);
  if (!row || row.conv.chatJid.endsWith('@broadcast')) return null;
  const { conv, contactMode } = row;
  if (conv.isGroup && !(await getWorkerSetting<boolean>(db, 'allow_group_auto_reply', config.ALLOW_GROUP_AUTO_REPLY))) return null;

  const whitelistEnabled = await getWorkerSetting<boolean>(db, 'reply_whitelist_enabled', false);
  const whitelistJids = await getWorkerSetting<string[]>(db, 'reply_whitelist_jids', []);
  if (whitelistEnabled && !whitelistJids.includes(conv.chatJid)) return null;

  const [state] = await db.select().from(conversationStates).where(eq(conversationStates.conversationId, conv.id)).limit(1);
  if (state?.takeoverActive && (!state.takeoverUntil || state.takeoverUntil > new Date())) return null;

  const globalMode = await getWorkerSetting<OperationMode>(db, 'operation_mode', config.DEFAULT_OPERATION_MODE);
  const effectiveMode = resolveOperationMode(conv.aiMode, contactMode, globalMode);
  if (effectiveMode === 'disabled' || effectiveMode === 'observe' || effectiveMode === 'manual_takeover') return null;

  return { conv, effectiveMode, revisionAtStart: state?.revision ?? 0 };
}

export async function prepareInboundGeneration(db: Database, config: AppConfig, conversationId: string) {
  const state = await getReplyState(db, config, conversationId);
  if (!state) return null;
  const { conv } = state;
  const recent = await db.select().from(messages)
    .where(and(eq(messages.conversationId, conv.id), eq(messages.isDeleted, false), isNull(messages.duplicateOfId)))
    .orderBy(desc(messages.sentAt), desc(messages.createdAt), desc(messages.id)).limit(40);
  const respondToMedia = await getWorkerSetting<boolean>(db, 'respond_to_media', true);
  const latestInboundRow = recent.find((m) => m.direction === 'inbound' &&
    (respondToMedia || m.messageType === 'text' || m.originalText.trim()));
  const latestHumanReply = recent.find((m) => m.direction === 'outbound' && m.authorship === 'owner_human');
  if (!latestInboundRow || latestInboundRow.processingStatus === 'reply_processed' ||
      (latestHumanReply && recent.indexOf(latestHumanReply) < recent.indexOf(latestInboundRow))) return null;
  const chronological = [...recent].reverse();
  const latestInbound = getInboundTurnText(chronological);

  // The last few replies we already sent to this contact, so the model can avoid
  // repeating the same apology/opening like a robot.
  const recentOwnReplies = recent
    .filter((m) => m.direction === 'outbound')
    .slice(0, 3)
    .map((m) => m.normalizedText || m.originalText)
    .filter(Boolean);

  const [relRow] = await db.select().from(relationshipProfiles).where(eq(relationshipProfiles.contactId, conv.contactId)).limit(1);
  const [profile] = await db.select().from(personalityProfiles).limit(1);
  const profileVer = profile?.activeVersionId
    ? (await db.select().from(personalityProfileVersions).where(eq(personalityProfileVersions.id, profile.activeVersionId)).limit(1))[0]
    : undefined;

  // Vector retrieval when an embedding provider is configured; otherwise the helpers
  // fall back to PostgreSQL full-text search.
  let queryVector: number[] | undefined;
  let embeddingModel: string | undefined;
  try {
    const runtime = await resolveEmbeddingProvider(db, config.ENCRYPTION_KEY);
    if (runtime && latestInbound) {
      const embedded = await runtime.provider.embedText(latestInbound, AbortSignal.timeout(5_000));
      if (embedded.vector.length > 0) {
        queryVector = embedded.vector;
        embeddingModel = runtime.model;
      }
    }
  } catch {
    queryVector = undefined;
    embeddingModel = undefined;
  }

  const [memoriesList, styleExamplesList, styleSummary] = await Promise.all([
    retrieveContactScopedMemories(db, conv.contactId, latestInbound, queryVector, embeddingModel, 6),
    retrieveStyleExamples(db, conv.contactId, latestInbound, queryVector, embeddingModel, 5),
    loadOwnerStyleSummary(db, profileVer?.styleStats),
  ]);

  const prompt = assembleTokenBudgetedPrompt({
    ownerDisplayName: 'Owner',
    personalityInstructions: profileVer?.customInstructions ?? 'Reply naturally in the owner style.',
    styleSummary,
    relationshipProfileText: relRow?.enabled && relRow.ownerApproved
      ? `Type: ${relRow.relationshipType}, Tone: ${relRow.tonePreference}. ${relRow.behavioralNotes}`
      : 'No special relationship profile. Use a friendly, neutral tone and infer familiarity only from the current chat.',
    memoriesText: memoriesList.map((m) => `[${m.memoryType}] ${m.content}`),
    styleExamples: styleExamplesList.map((e) => ({ incoming: e.incomingText, response: e.ownerResponseText })),
    recentMessages: chronological.map((m) => ({
      sender: m.senderName ?? m.senderJid,
      // normalizedText carries the media placeholder (e.g. "[mengirim gambar]")
      // for messages that have no caption, so the model knows what arrived.
      text: m.direction === 'inbound'
        ? wrapUntrustedMessage(m.senderName ?? 'Contact', m.normalizedText || m.originalText)
        : m.normalizedText || m.originalText,
      isOwner: m.direction === 'outbound',
    })),
    tokenBudget: await getWorkerSetting<number>(db, 'context_token_budget', config.CONTEXT_TOKEN_BUDGET),
    recentOwnReplies,
  });

  const [providerCfg] = await db.select().from(aiProviders).where(eq(aiProviders.isActive, true)).limit(1);
  if (!providerCfg) throw new Error('No active AI provider configured');
  const [cred] = await db.select().from(aiProviderCredentials).where(eq(aiProviderCredentials.providerSlug, providerCfg.slug)).limit(1);
  const apiKey = cred ? decryptSecret(cred.encryptedApiKey, config.ENCRYPTION_KEY) : '';

  return {
    ...state,
    latestInboundRow,
    prompt,
    providerCfg,
    apiKey,
    runtime: await getProviderRuntimeSettings(db),
    recentOwnReplies,
  };
}
