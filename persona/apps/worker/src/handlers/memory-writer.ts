import { and, eq } from 'drizzle-orm';
import { memories, type Database } from '@persona/database';
import type { MemoryCandidate } from '@persona/shared';

/**
 * Persists LLM-proposed memories as *pending* rows (ownerApproved=false, isActive=false)
 * so they never influence prompts until the owner approves them in Memory Explorer.
 * Deduplicates by exact content per contact.
 */
export async function persistMemoryCandidates(
  db: Database,
  contactId: string | null,
  candidates: MemoryCandidate[],
  sourceMessageId?: string | null,
): Promise<string[]> {
  const created: string[] = [];

  for (const candidate of candidates) {
    const content = candidate.content.trim();
    if (content.length < 4) continue;

    const duplicate = await db
      .select({ id: memories.id })
      .from(memories)
      .where(
        and(
          contactId ? eq(memories.contactId, contactId) : eq(memories.memoryType, candidate.type),
          eq(memories.content, content),
        ),
      )
      .limit(1);
    if (duplicate.length > 0) continue;

    const [row] = await db
      .insert(memories)
      .values({
        contactId,
        memoryType: candidate.type,
        content,
        confidence: candidate.confidence,
        ownerApproved: false,
        isActive: false,
        sourceMessageId: sourceMessageId ?? null,
        evidence: candidate.evidence ?? null,
      })
      .returning({ id: memories.id });

    if (row) created.push(row.id);
  }

  return created;
}
