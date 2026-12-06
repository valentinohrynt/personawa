import { and, desc, eq, isNull } from 'drizzle-orm';
import {
  contacts, conversations, conversationStates, messages,
  personalityProfiles, personalityProfileVersions, relationshipProfiles,
  type Database,
} from '@persona/database';
import { getInboundTurnText, loadOwnerStyleSummary, retrieveContactScopedMemories, retrieveStyleExamples, resolveEmbeddingProvider } from '@persona/memory';
import { detectPromptInjection, wrapUntrustedMessage } from '@persona/shared';

export async function loadConversationContext(
  db: Database,
  conversationId: string,
  simulatedMessage?: string,
  encryptionKey?: string,
) {
  const [conv] = await db.select().from(conversations).where(eq(conversations.id, conversationId)).limit(1);
  if (!conv) throw new Error('Conversation not found');

  const [stateRow] = await db.select().from(conversationStates).where(eq(conversationStates.conversationId, conversationId)).limit(1);
  const [contactRow] = await db.select().from(contacts).where(eq(contacts.id, conv.contactId)).limit(1);
  const [relRow] = await db.select().from(relationshipProfiles).where(eq(relationshipProfiles.contactId, conv.contactId)).limit(1);
  const [profile] = await db.select().from(personalityProfiles).limit(1);
  const profileVer = profile?.activeVersionId
    ? (await db.select().from(personalityProfileVersions).where(eq(personalityProfileVersions.id, profile.activeVersionId)).limit(1))[0]
    : undefined;

  const recentRows = await db.select().from(messages)
    .where(and(eq(messages.conversationId, conversationId), eq(messages.isDeleted, false), isNull(messages.duplicateOfId)))
    .orderBy(desc(messages.sentAt), desc(messages.createdAt), desc(messages.id)).limit(40);
  const chronological = recentRows.reverse();
  const recentFormatted = chronological.map((m) => ({
    sender: m.senderName ?? m.senderJid,
    text: m.direction === 'inbound'
      ? wrapUntrustedMessage(m.senderName ?? 'Contact', m.normalizedText || m.originalText)
      : m.normalizedText || m.originalText,
    isOwner: m.direction === 'outbound',
  }));
  if (simulatedMessage) {
    recentFormatted.push({
      sender: contactRow?.displayName ?? 'Contact',
      text: wrapUntrustedMessage(contactRow?.displayName ?? 'Contact', simulatedMessage),
      isOwner: false,
    });
  }

  const latestInbound = simulatedMessage ?? getInboundTurnText(chronological);
  const recentOwnReplies = [...chronological]
    .reverse()
    .filter((m) => m.direction === 'outbound')
    .slice(0, 3)
    .map((m) => m.normalizedText || m.originalText)
    .filter(Boolean);
  let queryVector: number[] | undefined;
  let embeddingModel: string | undefined;
  if (encryptionKey) {
    try {
      const runtime = await resolveEmbeddingProvider(db, encryptionKey);
      if (runtime && latestInbound) {
        const embedded = await runtime.provider.embedText(latestInbound, AbortSignal.timeout(5_000));
        if (embedded.vector.length > 0) {
          queryVector = embedded.vector;
          embeddingModel = runtime.model;
        }
      }
    } catch {
      queryVector = undefined;
    }
  }

  const [memoriesList, styleExamplesList, styleSummary] = await Promise.all([
    retrieveContactScopedMemories(db, conv.contactId, latestInbound, queryVector, embeddingModel, 6),
    retrieveStyleExamples(db, conv.contactId, latestInbound, queryVector, embeddingModel, 5),
    loadOwnerStyleSummary(db, profileVer?.styleStats),
  ]);

  return {
    conv,
    revisionAtStart: stateRow?.revision ?? 0,
    relRow,
    profileVer,
    recentFormatted,
    memoriesList,
    styleExamplesList,
    styleSummary,
    injectionDetected: detectPromptInjection(latestInbound),
    recentOwnReplies,
  };
}
