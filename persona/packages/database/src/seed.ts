import { eq } from 'drizzle-orm';
import type { AppConfig } from '@persona/config';
import { encryptSecret, hashPassword, maskSecret } from '@persona/shared';
import * as schema from './schema/index.js';
import type { Database } from './client.js';

export async function seedDefaults(db: Database, config: AppConfig): Promise<void> {
  const existingUsers = await db.select().from(schema.users).limit(1);
  if (existingUsers.length === 0) {
    const passwordHash = await hashPassword(config.OWNER_PASSWORD);
    await db.insert(schema.users).values({
      username: config.OWNER_USERNAME,
      passwordHash,
      displayName: 'Owner',
      role: 'owner',
    });
  }

  const defaultSettings: Array<{ key: string; value: unknown }> = [
    { key: 'operation_mode', value: config.DEFAULT_OPERATION_MODE },
    { key: 'emergency_stop', value: false },
    { key: 'allow_group_auto_reply', value: config.ALLOW_GROUP_AUTO_REPLY },
    { key: 'message_buffer_ms', value: config.MESSAGE_BUFFER_MS },
    { key: 'worker_concurrency', value: config.WORKER_CONCURRENCY },
    { key: 'context_token_budget', value: config.CONTEXT_TOKEN_BUDGET },
    { key: 'auto_learning_enabled', value: true },
    { key: 'ai_disclosure_prefix', value: '[Persona AI] ' },
    { key: 'timezone', value: config.TIMEZONE },
    { key: 'language', value: 'en' },
    { key: 'theme', value: 'light' },
    { key: 'embedding_provider', value: 'gemini' },
    { key: 'embedding_model', value: config.GEMINI_EMBEDDING_MODEL },
    { key: 'reply_whitelist_enabled', value: false },
    { key: 'reply_whitelist_jids', value: [] },
    { key: 'respond_to_media', value: true },
    { key: 'gemini_thinking_level', value: 'low' },
    { key: 'openrouter_reasoning_effort', value: '' },
  ];

  for (const s of defaultSettings) {
    await db
      .insert(schema.settings)
      .values({ key: s.key, value: s.value })
      .onConflictDoNothing({ target: schema.settings.key });
  }

  const providers = [
    {
      slug: 'openrouter',
      displayName: 'OpenRouter (DeepSeek)',
      model: config.OPENROUTER_MODEL,
      baseUrl: 'https://openrouter.ai/api/v1',
      zdrOnly: config.OPENROUTER_ZDR_ONLY,
      isActive: config.DEFAULT_AI_PROVIDER === 'openrouter',
      isFallback: config.DEFAULT_AI_PROVIDER !== 'openrouter',
    },
    {
      slug: 'gemini',
      displayName: 'Google Gemini',
      model: config.GEMINI_MODEL,
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      zdrOnly: false,
      isActive: config.DEFAULT_AI_PROVIDER === 'gemini',
      isFallback: config.DEFAULT_AI_PROVIDER !== 'gemini',
    },
    {
      slug: 'openai_compatible',
      displayName: 'OpenAI-Compatible Endpoint',
      model: config.OPENAI_COMPAT_MODEL || 'gpt-4o-mini',
      baseUrl: config.OPENAI_COMPAT_BASE_URL || 'http://localhost:11434/v1',
      zdrOnly: false,
      isActive: config.DEFAULT_AI_PROVIDER === 'openai_compatible',
      isFallback: false,
    },
  ];

  for (const p of providers) {
    await db
      .insert(schema.aiProviders)
      .values(p)
      .onConflictDoNothing({ target: schema.aiProviders.slug });
  }

  const keyMap: Array<{ slug: string; key: string }> = [
    { slug: 'openrouter', key: config.OPENROUTER_API_KEY },
    { slug: 'gemini', key: config.GEMINI_API_KEY },
    { slug: 'openai_compatible', key: config.OPENAI_COMPAT_API_KEY },
  ];
  for (const item of keyMap) {
    if (!item.key) continue;
    const existing = await db
      .select()
      .from(schema.aiProviderCredentials)
      .where(eq(schema.aiProviderCredentials.providerSlug, item.slug))
      .limit(1);
    if (existing.length === 0) {
      await db.insert(schema.aiProviderCredentials).values({
        providerSlug: item.slug,
        encryptedApiKey: encryptSecret(item.key, config.ENCRYPTION_KEY),
        maskedKey: maskSecret(item.key),
      });
    }
  }

  const profiles = await db.select().from(schema.personalityProfiles).limit(1);
  if (profiles.length === 0) {
    const [profile] = await db
      .insert(schema.personalityProfiles)
      .values({ name: 'Primary Persona', isActive: true })
      .returning();
    if (profile) {
      const [ver] = await db
        .insert(schema.personalityProfileVersions)
        .values({
          profileId: profile.id,
          versionNumber: 1,
          styleStats: {
            preferredLanguages: ['id', 'en'],
            avgMessageLengthChars: 42,
            lowercaseRatio: 0.75,
            emojiFrequency: 0.15,
            commonSlang: ['yg', 'gak', 'bgt', 'udh', 'blm', 'kalo', 'siap', 'oke'],
          },
          behavioralStats: {
            avgMessagesPerTurn: 1.4,
            asksFollowUpRatio: 0.3,
            directness: 'high',
          },
          communicationTraits: {
            tone: 'casual, warm, concise',
            humor: 'dry and situational',
          },
          customInstructions:
            'Reply naturally like the owner in Indonesian/English casual chat. Keep replies concise, avoid AI assistant clichés.',
          confidence: 0.5,
          evidenceRefs: [],
        })
        .returning();
      if (ver) {
        await db
          .update(schema.personalityProfiles)
          .set({ activeVersionId: ver.id })
          .where(eq(schema.personalityProfiles.id, profile.id));
      }
    }
  }
}
