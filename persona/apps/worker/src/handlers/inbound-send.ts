import { eq } from 'drizzle-orm';
import { aiGenerations, messages, outgoingMessages, type Database } from '@persona/database';
import { GowaClient, sendTextWithRetry } from '@persona/gowa';
import type { AppConfig } from '@persona/config';

const SENSITIVE_AUTO_SEND_RE = /\b(transfer|rekening|pin|otp|password|setuju|agreement|contract|ktp|nik)\b/i;

export async function dispatchAutoReply(
  db: Database,
  config: AppConfig,
  params: {
    conversationId: string;
    contactId: string;
    deviceGowaId: string;
    chatJid: string;
    messageId: string;
    generationId: string;
    prefix: string;
    messages: Array<{ content: string }>;
  },
): Promise<void> {
  const textBody = `${params.prefix}${params.messages.map((m) => m.content).join('\n')}`;
  if (SENSITIVE_AUTO_SEND_RE.test(textBody)) return;

  const idempotencyKey = `auto-${params.conversationId}-${params.messageId}`;
  const insertedOut = await db
    .insert(outgoingMessages)
    .values({
      conversationId: params.conversationId,
      generationId: params.generationId,
      idempotencyKey,
      content: textBody,
      authorship: 'ai_generated',
      status: 'sending',
    })
    .onConflictDoNothing({ target: outgoingMessages.idempotencyKey })
    .returning();

  if (insertedOut.length === 0) return;

  const gowa = new GowaClient({
    baseUrl: config.GOWA_BASE_URL,
    username: config.GOWA_BASIC_AUTH_USER,
    password: config.GOWA_BASIC_AUTH_PASS,
    deviceId: config.GOWA_DEVICE_ID,
  });

  const outcome = await sendTextWithRetry(() => gowa.sendTextMessage(params.chatJid, textBody), {
    maxAttempts: 3,
    baseDelayMs: 1500,
  });

  if (outcome.status === 'sent') {
    await db
      .update(outgoingMessages)
      .set({ status: 'sent', externalMessageId: outcome.messageId ?? null, sentAt: new Date() })
      .where(eq(outgoingMessages.id, insertedOut[0]!.id));
    await db
      .update(aiGenerations)
      .set({ status: 'sent' })
      .where(eq(aiGenerations.id, params.generationId));

    // Record the AI message in the transcript. Without this the bot cannot see its
    // own recent replies (WhatsApp does not always echo API sends back), which is
    // what made it repeat the same phrasing and made the UI look one-sided.
    // learningEligible=false: AI output must never enter the training dataset.
    await db
      .insert(messages)
      .values({
        conversationId: params.conversationId,
        contactId: params.contactId,
        deviceGowaId: params.deviceGowaId,
        externalMessageId: outcome.messageId ?? `ai-${params.generationId}`,
        senderJid: 'owner@s.whatsapp.net',
        senderName: 'Persona AI',
        direction: 'outbound',
        authorship: 'ai_generated',
        messageType: 'text',
        originalText: textBody,
        normalizedText: textBody,
        source: 'dashboard',
        learningEligible: false,
        sentAt: new Date(),
      })
      .onConflictDoNothing();
    return;
  }

  // 'uncertain' means the request may have been delivered: never resend automatically.
  // 'failed' means it provably never reached WhatsApp and retries were exhausted.
  await db
    .update(outgoingMessages)
    .set({
      status: outcome.status,
      error: `${outcome.error ?? 'unknown error'} [${outcome.failureClass}, attempts=${outcome.attempts}]`,
    })
    .where(eq(outgoingMessages.id, insertedOut[0]!.id));
}
