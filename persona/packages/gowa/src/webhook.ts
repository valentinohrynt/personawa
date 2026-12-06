import { verifyHmacSha256 } from '@persona/shared';
import {
  GowaMessagePayloadSchema,
  GowaWebhookPayloadSchema,
  type GowaMessagePayload,
  type GowaWebhookEvent,
} from './types.js';

export function verifyGowaWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  return verifyHmacSha256(rawBody, signatureHeader, secret);
}

export function parseGowaWebhookEvent(body: unknown): GowaWebhookEvent {
  return GowaWebhookPayloadSchema.parse(body);
}

export function extractGowaMessagePayload(event: GowaWebhookEvent): GowaMessagePayload | null {
  if (event.event !== 'message' && event.event !== 'message.edited') {
    return null;
  }
  const parsed = GowaMessagePayloadSchema.safeParse(event.payload);
  return parsed.success ? parsed.data : null;
}

export function buildGowaEventDedupKey(event: GowaWebhookEvent): string {
  const payloadId = typeof event.payload.id === 'string' ? event.payload.id : '';
  const chatId = typeof event.payload.chat_id === 'string' ? event.payload.chat_id : '';
  const ts = typeof event.payload.timestamp === 'string' ? event.payload.timestamp : '';
  if (payloadId) {
    return `${event.device_id}:${event.event}:${chatId}:${payloadId}`;
  }
  return `${event.device_id}:${event.event}:${chatId}:${ts}:${JSON.stringify(event.payload).slice(0, 64)}`;
}
