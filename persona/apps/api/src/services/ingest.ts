import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import {
  contacts,
  conversations,
  conversationStates,
  messages,
  outgoingMessages,
  type Database,
} from '@persona/database';
import { findReconcilableOutgoing, type MessageKind } from '@persona/gowa';
import { isGroupJid, normalizeJid, type AuthorshipType } from '@persona/shared';

export interface IngestMessageInput {
  deviceGowaId: string;
  externalMessageId: string;
  chatJid: string;
  senderJid: string;
  senderName?: string;
  fromLid?: string;
  body: string;
  timestamp: Date;
  isFromMe: boolean;
  isForwarded?: boolean;
  quotedExternalId?: string;
  quotedText?: string;
  source: 'webhook' | 'gowa_history' | 'whatsapp_txt' | 'dashboard';
  /** Detected content kind (text/image/video/sticker/...). Defaults to 'text'. */
  messageKind?: MessageKind;
  /** Non-fetching metadata about the media (reference/filename/mimetype). */
  mediaMetadata?: Record<string, unknown> | null;
  /** Text the LLM should see (caption, or a neutral placeholder for media). */
  promptText?: string;
  /** Group subject, when the event carries one (avoids naming a group after a participant). */
  chatName?: string;
  recoverWebhook?: boolean;
  startManualTakeover?: boolean;
}

export async function ingestNormalizedMessage(db: Database, input: IngestMessageInput) {
  let chatJid = normalizeJid(input.chatJid);
  const isGroup = isGroupJid(chatJid);
  const contactLid = !isGroup && !input.isFromMe
    ? chatJid.endsWith('@lid') ? chatJid : input.fromLid
    : undefined;

  // WhatsApp LID (Linked ID) migration: the same chat can arrive as `<num>@lid` from
  // history import while live webhooks use `<phone>@s.whatsapp.net`. Resolve the LID
  // to its canonical phone JID so one contact never becomes two conversations.
  if (chatJid.endsWith('@lid')) {
    const [byLid] = await db.select().from(contacts).where(eq(contacts.lid, chatJid)).limit(1);
    if (byLid && !byLid.jid.endsWith('@lid')) {
      chatJid = byLid.jid;
    } else if (!input.isFromMe && input.senderJid.endsWith('@s.whatsapp.net')) {
      chatJid = normalizeJid(input.senderJid);
    }
  }

  // A group must never be named after the participant who happened to send the message.
  const rawName = isGroup ? input.chatName : input.isFromMe ? undefined : input.senderName;
  const usableName = rawName && !/^\d+$/.test(rawName.trim()) ? rawName.trim() : undefined;

  const [contact] = await db
    .insert(contacts)
    .values({
      jid: chatJid,
      lid: contactLid ?? null,
      displayName: usableName ?? chatJid.split('@')[0],
      pushName: isGroup || input.isFromMe ? null : (input.senderName ?? null),
      isGroup,
    })
    .onConflictDoUpdate({
      target: contacts.jid,
      set: {
        lid: contactLid,
        // Only replace a placeholder (null or raw number) so renames made in the
        // dashboard are not overwritten by the next incoming message.
        displayName: usableName
          ? sql`CASE
                   WHEN ${contacts.displayName} IS NULL
                     OR ${contacts.displayName} = split_part(${contacts.jid}, '@', 1)
                   THEN ${usableName}
                   ELSE ${contacts.displayName}
                 END`
          : undefined,
        pushName: isGroup || input.isFromMe ? undefined : input.senderName,
        updatedAt: new Date(),
      },
    })
    .returning();

  const [conv] = await db
    .insert(conversations)
    .values({
      contactId: contact!.id,
      chatJid,
      title: contact!.displayName ?? chatJid,
      isGroup,
      lastMessageAt: input.timestamp,
    })
    .onConflictDoUpdate({
      target: conversations.chatJid,
      set: {
        lastMessageAt: sql`greatest(${conversations.lastMessageAt}, ${input.timestamp.toISOString()}::timestamptz)`,
        updatedAt: new Date(),
        title: contact!.displayName
          ? sql`CASE
                   WHEN ${conversations.title} IS NULL
                     OR ${conversations.title} = split_part(${conversations.chatJid}, '@', 1)
                   THEN ${contact!.displayName}
                   ELSE ${conversations.title}
                 END`
          : undefined,
      },
    })
    .returning();

  let authorship: AuthorshipType = 'incoming_contact';
  if (input.isFromMe) {
    const [aiOut] = await db
      .select()
      .from(outgoingMessages)
      .where(and(eq(outgoingMessages.conversationId, conv!.id), eq(outgoingMessages.externalMessageId, input.externalMessageId)))
      .limit(1);
    authorship = aiOut ? (aiOut.authorship as AuthorshipType) : 'owner_human';

    // Reconciliation: a send whose HTTP response was lost (timeout) still produces an
    // echo. Match it against unconfirmed ledger rows so the message is not misattributed
    // to the owner (which would trigger manual takeover + false learning).
    if (!aiOut) {
      const pending = await db
        .select()
        .from(outgoingMessages)
        .where(
          and(
            eq(outgoingMessages.conversationId, conv!.id),
            inArray(outgoingMessages.status, ['sending', 'uncertain']),
            gt(outgoingMessages.createdAt, new Date(input.timestamp.getTime() - 15 * 60_000)),
          ),
        );
      const match = findReconcilableOutgoing(pending, input.body);
      if (match) {
        authorship = match.authorship as AuthorshipType;
        await db
          .update(outgoingMessages)
          .set({
            status: 'sent',
            externalMessageId: input.externalMessageId,
            sentAt: input.timestamp,
            error: null,
          })
          .where(eq(outgoingMessages.id, match.id));
      }
    }
  } else if (input.isForwarded) {
    authorship = 'forwarded';
  }

  const direction = input.isFromMe ? 'outbound' : 'inbound';

  const takeover = input.startManualTakeover && authorship === 'owner_human' && !chatJid.endsWith('@broadcast')
    ? { takeoverActive: true, takeoverUntil: new Date(Date.now() + 30 * 60_000) }
    : {};
  const [savedMsg] = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(messages)
      .values({
        conversationId: conv!.id,
        contactId: contact!.id,
        deviceGowaId: input.deviceGowaId,
        externalMessageId: input.externalMessageId,
        senderJid: input.senderJid || chatJid,
        senderName: input.senderName ?? null,
        direction,
        authorship,
        messageType: input.messageKind ?? 'text',
        originalText: input.body,
        normalizedText: (input.promptText ?? input.body).trim(),
        quotedExternalId: input.quotedExternalId ?? null,
        quotedText: input.quotedText ?? null,
        isForwarded: Boolean(input.isForwarded),
        mediaMetadata: input.mediaMetadata ? { ...input.mediaMetadata } : null,
        source: input.source,
        learningEligible: contact!.learningEligible && conv!.learningEligible &&
          (authorship === 'owner_human' || authorship === 'ai_approved_edited' || authorship === 'incoming_contact'),
        sentAt: input.timestamp,
      })
      .onConflictDoNothing()
      .returning();

    if (inserted.length > 0 && authorship !== 'ai_generated') await tx
      .insert(conversationStates)
      .values({ conversationId: conv!.id, revision: 1, ...takeover })
      .onConflictDoUpdate({
        target: conversationStates.conversationId,
        set: { revision: sql`${conversationStates.revision} + 1`, updatedAt: new Date(), ...takeover },
      });
    return inserted;
  });

  if (!savedMsg && input.source === 'webhook') {
    const [existing] = await db.select().from(messages).where(and(
      eq(messages.conversationId, conv!.id),
      eq(messages.externalMessageId, input.externalMessageId),
      eq(messages.direction, direction),
      inArray(messages.source, ['webhook', 'gowa_history', 'dashboard']),
      isNull(messages.duplicateOfId),
    )).limit(1);
    if (existing) {
      const recovered = Boolean(input.recoverWebhook && existing.source === 'webhook');
      return {
        contact: contact!, conversation: conv!, savedMsg: existing,
        authorship: existing.authorship as AuthorshipType, isGroup, deduplicated: !recovered, recovered,
      };
    }
  }

  return { contact: contact!, conversation: conv!, savedMsg: savedMsg ?? null, authorship, isGroup, deduplicated: false };
}
