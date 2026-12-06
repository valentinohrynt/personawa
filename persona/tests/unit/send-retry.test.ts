import { describe, expect, it } from 'vitest';
import {
  classifySendError,
  findReconcilableOutgoing,
  normalizeOutgoingText,
  sendTextWithRetry,
} from '@persona/gowa';

const noSleep = async () => {};

describe('WhatsApp send retry policy', () => {
  it('classifies connection failures before submission as retryable', () => {
    expect(classifySendError(new Error('fetch failed'))).toBe('retryable');
    expect(classifySendError(new Error('connect ECONNREFUSED 172.18.0.2:3000'))).toBe('retryable');
    expect(classifySendError(new Error('GOWA POST /send/message failed (503): unavailable'))).toBe('retryable');
  });

  it('classifies timeouts as uncertain (never auto-retried)', () => {
    expect(classifySendError(new Error('OpenRouter request timed out'))).toBe('uncertain');
    expect(classifySendError(new Error('GOWA POST /send/message failed (504): gateway timeout'))).toBe('uncertain');
  });

  it('classifies client rejections as permanent', () => {
    expect(classifySendError(new Error('GOWA POST /send/message failed (400): invalid phone'))).toBe('permanent');
    expect(classifySendError(new Error('failed (404) chat not found'))).toBe('permanent');
  });

  it('retries retryable failures and succeeds on a later attempt', async () => {
    let calls = 0;
    const outcome = await sendTextWithRetry(
      async () => {
        calls++;
        if (calls < 3) throw new Error('fetch failed');
        return { message_id: 'MSG-OK' };
      },
      { maxAttempts: 3, sleep: noSleep },
    );
    expect(outcome.status).toBe('sent');
    expect(outcome.messageId).toBe('MSG-OK');
    expect(outcome.attempts).toBe(3);
  });

  it('never retries an uncertain outcome (duplicate-delivery protection)', async () => {
    let calls = 0;
    const outcome = await sendTextWithRetry(
      async () => {
        calls++;
        throw new Error('request timed out');
      },
      { maxAttempts: 5, sleep: noSleep },
    );
    expect(calls).toBe(1);
    expect(outcome.status).toBe('uncertain');
    expect(outcome.failureClass).toBe('uncertain');
  });

  it('gives up after maxAttempts on persistent retryable errors', async () => {
    let calls = 0;
    const outcome = await sendTextWithRetry(
      async () => {
        calls++;
        throw new Error('ECONNREFUSED');
      },
      { maxAttempts: 3, sleep: noSleep },
    );
    expect(calls).toBe(3);
    expect(outcome.status).toBe('failed');
    expect(outcome.failureClass).toBe('retryable');
  });

  it('does not retry permanent failures', async () => {
    let calls = 0;
    const outcome = await sendTextWithRetry(
      async () => {
        calls++;
        throw new Error('GOWA POST /send/message failed (400): bad request');
      },
      { maxAttempts: 4, sleep: noSleep },
    );
    expect(calls).toBe(1);
    expect(outcome.failureClass).toBe('permanent');
  });

  it('reconciles an echoed message against an unconfirmed ledger row', () => {
    const rows = [
      { idempotencyKey: 'auto-1', content: 'halo,  ada  yang bisa dibantu?', status: 'uncertain' },
      { idempotencyKey: 'auto-2', content: 'pesan lain', status: 'sent' },
    ];
    const match = findReconcilableOutgoing(rows, 'halo, ada yang bisa dibantu?');
    expect(match?.idempotencyKey).toBe('auto-1');
    expect(normalizeOutgoingText('  A  B ')).toBe('a b');
  });

  it('does not reconcile already-sent rows', () => {
    const rows = [{ idempotencyKey: 'auto-3', content: 'sama', status: 'sent' }];
    expect(findReconcilableOutgoing(rows, 'sama')).toBeUndefined();
  });
});
