import { and, asc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import type { Queue } from 'bullmq';
import { contacts, conversations, messages, trainingExampleEmbeddings, trainingExamples, type Database } from '@persona/database';
import { buildTrainingExamplesFromMessages } from '@persona/memory';
import { trainingTurnKey, type AuthorshipType } from '@persona/shared';
import { getWorkerSetting } from './inbound-context.js';

export async function handleLearningJob(
  db: Database,
  data: { conversationId: string; messageId: string },
  embeddingQueue?: Queue,
): Promise<void> {
  if (!(await getWorkerSetting<boolean>(db, 'auto_learning_enabled', true))) return;
  const changedExamples = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${data.conversationId}::text, 0))`);
    const [row] = await tx
      .select({ conv: conversations, contactCanLearn: contacts.learningEligible })
      .from(conversations)
      .innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .where(eq(conversations.id, data.conversationId))
      .limit(1);
    if (!row?.contactCanLearn || !row.conv.learningEligible || row.conv.isGroup || row.conv.chatJid.endsWith('@broadcast')) return [];
    const { conv } = row;

    const [trigger] = await tx
      .select({ sentAt: messages.sentAt })
      .from(messages)
      .where(and(eq(messages.id, data.messageId), eq(messages.conversationId, conv.id),
        eq(messages.isDeleted, false), isNull(messages.duplicateOfId)))
      .limit(1);
    if (!trigger) return [];

    const recent = await tx
      .select()
      .from(messages)
      .where(and(
        eq(messages.conversationId, conv.id),
        isNull(messages.duplicateOfId),
        gte(messages.sentAt, new Date(trigger.sentAt.getTime() - 60 * 60_000)),
        lte(messages.sentAt, new Date(trigger.sentAt.getTime() + 30 * 60_000)),
      ))
      .orderBy(asc(messages.sentAt), asc(messages.createdAt), asc(messages.id));

    const pairs = buildTrainingExamplesFromMessages(
      recent.map((m) => ({
        id: m.id,
        direction: m.direction as 'inbound' | 'outbound' | 'system',
        authorship: m.authorship as AuthorshipType,
        text: m.originalText,
        sentAt: m.sentAt,
        isForwarded: m.isForwarded,
        learningEligible: m.learningEligible && !m.isDeleted,
      })),
    );

    const changedExamples: Array<{ id: string; lastMessageId: string }> = [];
    for (const pair of pairs) {
      if (!pair.sourceMessageIds.includes(data.messageId)) continue;
      const inboundMessageIds = pair.sourceMessageIds.filter((id) =>
        recent.some((message) => message.id === id && message.direction === 'inbound'),
      );
      if (inboundMessageIds.length === 0) continue;

      // The same inbound turn may be re-read with a longer owner-response group.
      // Keep one row for that turn and update it as the owner's turn grows.
      const inboundTurnKey = trainingTurnKey({ contactId: conv.contactId, inboundMessageIds });
      const [existing] = await tx
        .select({
          id: trainingExamples.id,
          ownerResponseText: trainingExamples.ownerResponseText,
          sourceMessageIds: trainingExamples.sourceMessageIds,
        })
        .from(trainingExamples)
        .where(and(
          eq(trainingExamples.contactId, conv.contactId),
          eq(trainingExamples.inboundTurnKey, inboundTurnKey),
        ))
        .limit(1);

      let exampleId: string | undefined;
      if (existing) {
        if (
          existing.ownerResponseText === pair.ownerResponseText &&
          JSON.stringify(existing.sourceMessageIds) === JSON.stringify(pair.sourceMessageIds)
        ) continue;

        const oldSourceIds = new Set(existing.sourceMessageIds);
        // A progressive snapshot must retain its prior evidence and only append owner
        // replies. Same inbound text with a different source sequence is a real branch.
        if (!existing.sourceMessageIds.every((id) => pair.sourceMessageIds.includes(id))) continue;
        const addsOnlyOwnerMessages = pair.sourceMessageIds.every((id) =>
          oldSourceIds.has(id) || recent.some((message) => message.id === id && message.direction === 'outbound'),
        );
        if (!addsOnlyOwnerMessages) continue;

        const [updated] = await tx.update(trainingExamples).set({
          contextTurns: pair.contextTurns,
          incomingText: pair.incomingText,
          ownerResponseText: pair.ownerResponseText,
          sourceMessageIds: pair.sourceMessageIds,
          qualityScore: pair.qualityScore,
          privacyStatus: pair.privacyStatus,
          occurredAt: pair.occurredAt,
        }).where(eq(trainingExamples.id, existing.id)).returning({ id: trainingExamples.id });
        if (updated) {
          await tx.update(trainingExampleEmbeddings).set({ isActive: false })
            .where(eq(trainingExampleEmbeddings.exampleId, updated.id));
          exampleId = updated.id;
        }
      } else {
        const [created] = await tx
          .insert(trainingExamples)
          .values({
            conversationId: conv.id,
            contactId: conv.contactId,
            contextTurns: pair.contextTurns,
            incomingText: pair.incomingText,
            ownerResponseText: pair.ownerResponseText,
            sourceMessageIds: pair.sourceMessageIds,
            dedupeHash: inboundTurnKey,
            inboundTurnKey,
            qualityScore: pair.qualityScore,
            privacyStatus: pair.privacyStatus,
            humanVerified: true,
            approved: true,
            occurredAt: pair.occurredAt,
          })
          .onConflictDoNothing({
            target: [trainingExamples.contactId, trainingExamples.inboundTurnKey],
          })
          .returning({ id: trainingExamples.id });
        exampleId = created?.id;
      }

      if (exampleId) changedExamples.push({ id: exampleId, lastMessageId: pair.sourceMessageIds.at(-1)! });
    }
    return changedExamples;
  });

  if (!embeddingQueue) return;
  for (const example of changedExamples) {
    await embeddingQueue.add('embed-example', { kind: 'example', id: example.id }, {
      jobId: `learning_example_${example.id}_${example.lastMessageId}`,
      attempts: 5,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: true,
      removeOnFail: false,
    });
  }
}
