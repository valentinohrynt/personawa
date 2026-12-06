/** Token-set Jaccard similarity in [0,1] — cheap guard against robotic repetition. */
export function textSimilarity(a: string, b: string): number {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1);

  const setA = new Set(norm(a));
  const setB = new Set(norm(b));
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const w of setA) if (setB.has(w)) intersection++;
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Stable hash for a training pair so re-running the learning job cannot insert the
 * same example again (the job re-scans a sliding window of recent messages).
 */
export function exampleDedupeHashKey(input: {
  contactId: string;
  incomingText: string;
  ownerResponseText: string;
  occurredAt: Date | string;
}): string {
  const normalize = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const occurred =
    typeof input.occurredAt === 'string'
      ? input.occurredAt
      : input.occurredAt.toISOString().slice(0, 19);
  return [
    input.contactId,
    normalize(input.incomingText),
    normalize(input.ownerResponseText),
    occurred,
  ].join('|');
}

/** Stable key for one observed inbound turn; later owner messages extend its snapshot. */
export function trainingTurnKey(input: {
  contactId: string;
  inboundMessageIds: string[];
}): string {
  return `training-turn-v1:${input.contactId}|${[...input.inboundMessageIds].sort().join(',')}`;
}

/**
 * Used to stop the bot from repeating "sorry baru buka wa" style templates.
 */
export function isNearDuplicateReply(
  candidate: string,
  recentReplies: string[],
  threshold = 0.72,
): boolean {
  return recentReplies.some((r) => replyOverlapScore(candidate, r) >= threshold);
}

function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1),
  );
}

/**
 * Similarity tuned for "is this the same canned apology again?".
 * Uses Jaccard, but also containment for longer texts (a near-copy that merely adds
 * a suffix like "aja" still counts). Short acknowledgements ("oke", "sip") are left to
 * Jaccard so the guard does not block legitimate brief replies.
 */
export function replyOverlapScore(a: string, b: string): number {
  const setA = tokens(a);
  const setB = tokens(b);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const w of setA) if (setB.has(w)) intersection++;
  const union = new Set([...setA, ...setB]).size;
  const jaccard = union === 0 ? 0 : intersection / union;

  const bothLongEnough = setA.size >= 4 && setB.size >= 4;
  const containment = intersection / Math.min(setA.size, setB.size);

  return bothLongEnough ? Math.max(jaccard, containment) : jaccard;
}
