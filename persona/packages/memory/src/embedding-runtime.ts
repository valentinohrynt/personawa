import { eq } from 'drizzle-orm';
import {
  aiProviderCredentials, memoryEmbeddings, memories, settings,
  trainingExampleEmbeddings, trainingExamples, type Database,
} from '@persona/database';
import {
  GeminiEmbeddingProvider, OpenAiCompatEmbeddingProvider, type EmbeddingProvider,
} from '@persona/ai';
import { decryptSecret } from '@persona/shared';

export interface EmbeddingRuntime {
  provider: EmbeddingProvider;
  model: string;
}

async function getSetting<T>(db: Database, key: string, fallback: T): Promise<T> {
  const [row] = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  return row ? (row.value as T) : fallback;
}

async function getKey(db: Database, slug: string, encryptionKey: string): Promise<string> {
  const [row] = await db
    .select()
    .from(aiProviderCredentials)
    .where(eq(aiProviderCredentials.providerSlug, slug))
    .limit(1);
  return row ? decryptSecret(row.encryptedApiKey, encryptionKey) : '';
}

/** Resolves the configured embedding provider (Gemini or OpenAI-compatible). */
export async function resolveEmbeddingProvider(
  db: Database,
  encryptionKey: string,
): Promise<EmbeddingRuntime | null> {
  const slug = await getSetting<string>(db, 'embedding_provider', 'gemini');
  const model = await getSetting<string>(db, 'embedding_model', 'gemini-embedding-001');

  if (slug === 'openai_compatible') {
    const baseUrl = await getSetting<string>(db, 'embedding_base_url', '');
    if (!baseUrl) return null;
    const key = await getKey(db, 'openai_compatible', encryptionKey);
    return { provider: new OpenAiCompatEmbeddingProvider(baseUrl, key, model), model };
  }

  const key = await getKey(db, 'gemini', encryptionKey);
  if (!key) return null;
  return { provider: new GeminiEmbeddingProvider(key, model), model };
}

/** Embeds a single memory and stores the vector for the configured model. */
export async function embedMemory(
  db: Database,
  runtime: EmbeddingRuntime,
  memoryId: string,
): Promise<boolean> {
  const [memory] = await db.select().from(memories).where(eq(memories.id, memoryId)).limit(1);
  if (!memory) return false;

  const result = await runtime.provider.embedText(memory.content);
  if (result.vector.length === 0) return false;

  await db
    .insert(memoryEmbeddings)
    .values({
      memoryId,
      embeddingModel: runtime.model,
      dimensions: result.dimensions,
      embedding: result.vector,
      isActive: true,
    })
    .onConflictDoUpdate({
      target: [memoryEmbeddings.memoryId, memoryEmbeddings.embeddingModel],
      set: { embedding: result.vector, dimensions: result.dimensions, isActive: true },
    });
  return true;
}

/** Embeds a training example (incoming + owner response) for style retrieval. */
export async function embedTrainingExample(
  db: Database,
  runtime: EmbeddingRuntime,
  exampleId: string,
): Promise<boolean> {
  const [example] = await db
    .select()
    .from(trainingExamples)
    .where(eq(trainingExamples.id, exampleId))
    .limit(1);
  if (!example || !example.approved || !example.humanVerified || example.privacyStatus === 'excluded') return true;

  const result = await runtime.provider.embedText(
    `${example.incomingText}\n${example.ownerResponseText}`,
  );
  if (result.vector.length === 0) return false;

  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(trainingExamples).where(eq(trainingExamples.id, exampleId)).for('update');
    if (!current?.approved || !current.humanVerified || current.privacyStatus === 'excluded' ||
        current.incomingText !== example.incomingText || current.ownerResponseText !== example.ownerResponseText) return;
    await tx.insert(trainingExampleEmbeddings).values({
      exampleId,
      embeddingModel: runtime.model,
      dimensions: result.dimensions,
      embedding: result.vector,
      isActive: true,
    }).onConflictDoUpdate({
      target: [trainingExampleEmbeddings.exampleId, trainingExampleEmbeddings.embeddingModel],
      set: { embedding: result.vector, dimensions: result.dimensions, isActive: true },
    });
  });
  return true;
}
