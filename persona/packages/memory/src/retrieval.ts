import { and, desc, eq, isNull, ne, or, sql } from 'drizzle-orm';
import {
  memories,
  memoryEmbeddings,
  trainingExamples,
  trainingExampleEmbeddings,
  type Database,
} from '@persona/database';

export interface RetrievedMemory {
  id: string;
  memoryType: string;
  content: string;
  confidence: number;
  score: number;
}

export interface RetrievedStyleExample {
  id: string;
  incomingText: string;
  ownerResponseText: string;
  score: number;
}

export function getInboundTurnText(history: Array<{ direction: string; originalText: string; normalizedText: string }>): string {
  let latest = history.length - 1;
  while (latest >= 0 && history[latest]!.direction !== 'inbound') latest--;
  const parts: string[] = [];
  for (let i = latest; i >= 0; i--) {
    const message = history[i]!;
    if (message.direction !== 'inbound') break;
    parts.push(message.normalizedText || message.originalText);
  }
  return parts.reverse().filter(Boolean).join('\n').slice(-2000);
}

function textOverlap(column: typeof trainingExamples.incomingText | typeof memories.content, queryText: string) {
  return sql<number>`cardinality(ARRAY(
    SELECT unnest(tsvector_to_array(to_tsvector('simple', ${queryText})))
    INTERSECT
    SELECT unnest(tsvector_to_array(to_tsvector('simple', ${column})))
  ))`;
}

/**
 * Contact-scoped retrieval enforced at the SQL query level:
 * Only returns memories belonging to `contactId` OR owner-global (`contact_id IS NULL`).
 * Never returns another contact's private memories.
 */
export async function retrieveContactScopedMemories(
  db: Database,
  contactId: string,
  queryText: string,
  queryVector?: number[],
  embeddingModel?: string,
  limit = 6,
): Promise<RetrievedMemory[]> {
  const scopeFilter = and(
    eq(memories.isActive, true),
    or(eq(memories.contactId, contactId), isNull(memories.contactId)),
    or(isNull(memories.expiresAt), sql`${memories.expiresAt} > NOW()`),
  );

  if (queryVector && queryVector.length > 0 && embeddingModel) {
    const vecLiteral = `[${queryVector.join(',')}]`;
    const rows = await db
      .select({
        id: memories.id,
        memoryType: memories.memoryType,
        content: memories.content,
        confidence: memories.confidence,
        score: sql<number>`1 - (${memoryEmbeddings.embedding} <=> ${vecLiteral}::vector)`,
      })
      .from(memories)
      .innerJoin(memoryEmbeddings, eq(memoryEmbeddings.memoryId, memories.id))
      .where(
        and(
          scopeFilter,
          eq(memoryEmbeddings.isActive, true),
          eq(memoryEmbeddings.embeddingModel, embeddingModel),
          eq(memoryEmbeddings.dimensions, queryVector.length),
        ),
      )
      .orderBy(sql`${memoryEmbeddings.embedding} <=> ${vecLiteral}::vector`)
      .limit(limit);

    if (rows.length > 0) return rows;
  }

  // Fallback: PostgreSQL Full-Text Search + confidence/recency
  const score = sql<number>`${textOverlap(memories.content, queryText)} + ${memories.confidence} * 0.5`;
  const ftsRows = await db
    .select({
      id: memories.id,
      memoryType: memories.memoryType,
      content: memories.content,
      confidence: memories.confidence,
      score,
    })
    .from(memories)
    .where(scopeFilter)
    .orderBy(desc(score), desc(memories.updatedAt))
    .limit(limit);

  return ftsRows;
}

/**
 * Contact-scoped style example retrieval enforced at SQL level.
 */
export async function retrieveStyleExamples(
  db: Database,
  contactId: string,
  queryText: string,
  queryVector?: number[],
  embeddingModel?: string,
  limit = 5,
): Promise<RetrievedStyleExample[]> {
  const baseFilter = and(
    eq(trainingExamples.contactId, contactId),
    eq(trainingExamples.approved, true),
    eq(trainingExamples.humanVerified, true),
    ne(trainingExamples.privacyStatus, 'excluded'),
  );

  if (queryVector && queryVector.length > 0 && embeddingModel) {
    const vecLiteral = `[${queryVector.join(',')}]`;
    const rows = await db
      .select({
        id: trainingExamples.id,
        incomingText: trainingExamples.incomingText,
        ownerResponseText: trainingExamples.ownerResponseText,
        score: sql<number>`1 - (${trainingExampleEmbeddings.embedding} <=> ${vecLiteral}::vector)`,
      })
      .from(trainingExamples)
      .innerJoin(
        trainingExampleEmbeddings,
        eq(trainingExampleEmbeddings.exampleId, trainingExamples.id),
      )
      .where(
        and(
          baseFilter,
          eq(trainingExampleEmbeddings.isActive, true),
          eq(trainingExampleEmbeddings.embeddingModel, embeddingModel),
          eq(trainingExampleEmbeddings.dimensions, queryVector.length),
        ),
      )
      .orderBy(sql`${trainingExampleEmbeddings.embedding} <=> ${vecLiteral}::vector`)
      .limit(limit);

    if (rows.length > 0) return rows;
  }

  const score = textOverlap(trainingExamples.incomingText, queryText);
  return db
    .select({
      id: trainingExamples.id,
      incomingText: trainingExamples.incomingText,
      ownerResponseText: trainingExamples.ownerResponseText,
      score,
    })
    .from(trainingExamples)
    .where(baseFilter)
    .orderBy(desc(score), desc(trainingExamples.qualityScore), desc(trainingExamples.occurredAt))
    .limit(limit);
}
