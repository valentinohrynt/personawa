/**
 * Send-failure policy for outgoing WhatsApp messages.
 *
 * Retrying a message that may already have been delivered creates duplicate
 * messages, so failures are classified instead of retried blindly:
 *
 * - `retryable`  : the request never reached WhatsApp (connection refused, DNS,
 *                  GOWA unreachable). Safe to resend with the same idempotency key.
 * - `uncertain`  : the request was submitted but the outcome is unknown (timeout).
 *                  Must NOT be retried automatically; reconcile first.
 * - `permanent`  : the request was rejected (invalid JID, unsupported payload).
 *                  Retrying cannot succeed.
 */
export type SendFailureClass = 'retryable' | 'uncertain' | 'permanent';

export interface SendOutcome {
  status: 'sent' | 'uncertain' | 'failed';
  messageId?: string;
  error?: string;
  failureClass?: SendFailureClass;
  attempts: number;
}

const RETRYABLE_PATTERNS: RegExp[] = [
  /ECONNREFUSED/i,
  /ECONNRESET/i,
  /ENOTFOUND/i,
  /EAI_AGAIN/i,
  /EHOSTUNREACH/i,
  /ENETUNREACH/i,
  /socket hang up/i,
  /fetch failed/i,
  /GOWA (POST|GET) .* failed \((502|503|504)\)/i,
];

const PERMANENT_PATTERNS: RegExp[] = [
  /failed \(400\)/i,
  /failed \(403\)/i,
  /failed \(404\)/i,
  /failed \(422\)/i,
  /invalid (jid|phone|number)/i,
];

const UNCERTAIN_PATTERNS: RegExp[] = [/timed out/i, /AbortError/i, /failed \(504\)/i];

export function classifySendError(err: unknown): SendFailureClass {
  const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);

  if (UNCERTAIN_PATTERNS.some((re) => re.test(message))) return 'uncertain';
  if (PERMANENT_PATTERNS.some((re) => re.test(message))) return 'permanent';
  if (RETRYABLE_PATTERNS.some((re) => re.test(message))) return 'retryable';

  // Unknown failures are treated as uncertain: sending again is riskier than
  // waiting for a human to reconcile.
  return 'uncertain';
}

export interface SendRetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  /** Injectable sleep so tests do not need real delays. */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Sends a text message, retrying only when the previous attempt provably never
 * reached WhatsApp. Never retries an `uncertain` outcome.
 */
export async function sendTextWithRetry(
  send: () => Promise<{ message_id: string }>,
  options: SendRetryOptions = {},
): Promise<SendOutcome> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const baseDelayMs = options.baseDelayMs ?? 1500;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  let lastError = '';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const sent = await send();
      return { status: 'sent', messageId: sent.message_id, attempts: attempt };
    } catch (err) {
      lastError = String(err);
      const failureClass = classifySendError(err);

      if (failureClass === 'uncertain') {
        return { status: 'uncertain', error: lastError, failureClass, attempts: attempt };
      }
      if (failureClass === 'permanent') {
        return { status: 'failed', error: lastError, failureClass, attempts: attempt };
      }
      if (attempt === maxAttempts) {
        return { status: 'failed', error: lastError, failureClass, attempts: attempt };
      }

      const jitter = Math.floor(Math.random() * 300);
      await sleep(baseDelayMs * Math.pow(2, attempt - 1) + jitter);
    }
  }

  return { status: 'failed', error: lastError, failureClass: 'retryable', attempts: maxAttempts };
}

/** Normalizes message text so an echoed message can be matched against the ledger. */
export function normalizeOutgoingText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Finds the ledger row that most likely produced an echoed (is_from_me) message,
 * used to reconcile sends whose response was lost.
 */
export function findReconcilableOutgoing<T extends { content: string; status: string; idempotencyKey: string }>(
  candidates: T[],
  echoedText: string,
  olderThanMs = 15 * 60_000,
  now: Date = new Date(),
): T | undefined {
  const target = normalizeOutgoingText(echoedText);
  if (!target) return undefined;

  return candidates.find((c) => {
    if (c.status !== 'sending' && c.status !== 'uncertain') return false;
    if (normalizeOutgoingText(c.content) !== target) return false;
    return true;
  });
}
