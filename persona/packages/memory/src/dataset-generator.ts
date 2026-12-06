import { redactSensitiveText, type AuthorshipType } from '@persona/shared';

export interface RawConversationMsg {
  id: string;
  direction: 'inbound' | 'outbound' | 'system';
  authorship: AuthorshipType;
  text: string;
  sentAt: Date;
  isForwarded?: boolean;
  learningEligible?: boolean;
}

export interface GeneratedTrainingPair {
  contextTurns: Array<{ role: 'contact' | 'owner'; text: string }>;
  incomingText: string;
  ownerResponseText: string;
  sourceMessageIds: string[];
  privacyStatus: 'clean' | 'redacted' | 'excluded';
  qualityScore: number;
  occurredAt: Date;
}

const ELIGIBLE_OWNER_AUTHORSHIPS = new Set<AuthorshipType>([
  'owner_human',
  'ai_approved_edited',
]);

function isLearnableMessage(message: RawConversationMsg): boolean {
  if (message.isForwarded || message.learningEligible === false || !message.text.trim()) return false;
  return message.direction === 'inbound' ? message.authorship === 'incoming_contact'
    : message.direction === 'outbound' && ELIGIBLE_OWNER_AUTHORSHIPS.has(message.authorship);
}

export function buildTrainingExamplesFromMessages(
  msgs: RawConversationMsg[],
  maxContextTurns = 4,
): GeneratedTrainingPair[] {
  const sorted = [...msgs].sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
  const pairs: GeneratedTrainingPair[] = [];

  let i = 0;
  while (i < sorted.length) {
    const cur = sorted[i]!;
    if (cur.direction !== 'inbound' || !isLearnableMessage(cur)) {
      i++;
      continue;
    }

    // Group consecutive inbound messages
    const inboundGroup: RawConversationMsg[] = [cur];
    let j = i + 1;
    while (
      j < sorted.length &&
      sorted[j]!.direction === 'inbound' &&
      isLearnableMessage(sorted[j]!) &&
      sorted[j]!.sentAt.getTime() - sorted[j - 1]!.sentAt.getTime() < 5 * 60_000
    ) {
      inboundGroup.push(sorted[j]!);
      j++;
    }

    // Group consecutive verified owner-human responses immediately following
    const ownerGroup: RawConversationMsg[] = [];
    while (
      j < sorted.length &&
      sorted[j]!.direction === 'outbound' &&
      isLearnableMessage(sorted[j]!) &&
      sorted[j]!.sentAt.getTime() - (ownerGroup[ownerGroup.length - 1] ?? inboundGroup[inboundGroup.length - 1]!).sentAt.getTime() < 30 * 60_000
    ) {
      ownerGroup.push(sorted[j]!);
      j++;
    }

    if (ownerGroup.length > 0) {
      const rawIncoming = inboundGroup.map((m) => m.text.trim()).filter(Boolean).join('\n');
      const rawOwner = ownerGroup.map((m) => m.text.trim()).filter(Boolean).join('\n');

      const inRed = redactSensitiveText(rawIncoming);
      const outRed = redactSensitiveText(rawOwner);
      if (rawIncoming && rawOwner && !inRed.hadSensitive && !outRed.hadSensitive) {
        const ctxStart = Math.max(0, i - maxContextTurns);
        const contextTurns = sorted
          .slice(ctxStart, i)
          .filter(isLearnableMessage)
          .map((m) => ({
            role: (m.direction === 'inbound' ? 'contact' : 'owner') as 'contact' | 'owner',
            text: redactSensitiveText(m.text.trim()).sanitized,
          }));

        const qualityScore = Math.min(1, 0.5 + (rawOwner.length > 8 ? 0.2 : 0) + (contextTurns.length > 0 ? 0.2 : 0));
        pairs.push({
          contextTurns,
          incomingText: inRed.sanitized,
          ownerResponseText: outRed.sanitized,
          sourceMessageIds: [...inboundGroup, ...ownerGroup].map((m) => m.id),
          privacyStatus: 'clean',
          qualityScore,
          occurredAt: ownerGroup[ownerGroup.length - 1]!.sentAt,
        });
      }
    }

    i = Math.max(i + 1, j);
  }

  return pairs;
}

export function exportDatasetFormat(
  examples: Array<{
    contextTurns: Array<{ role: string; text: string }>;
    incomingText: string;
    ownerResponseText: string;
    split: string;
  }>,
  format: 'json' | 'jsonl' | 'csv' | 'openai_sft' | 'gemini_sft',
): string {
  if (format === 'json') {
    return JSON.stringify(examples, null, 2);
  }
  if (format === 'jsonl') {
    return examples.map((e) => JSON.stringify(e)).join('\n');
  }
  if (format === 'csv') {
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const rows = ['split,incoming_text,owner_response_text'];
    for (const e of examples) {
      rows.push(`${esc(e.split)},${esc(e.incomingText)},${esc(e.ownerResponseText)}`);
    }
    return rows.join('\n');
  }
  if (format === 'openai_sft') {
    return examples
      .map((e) =>
        JSON.stringify({
          messages: [
            ...e.contextTurns.map((t) => ({
              role: t.role === 'owner' ? 'assistant' : 'user',
              content: t.text,
            })),
            { role: 'user', content: e.incomingText },
            { role: 'assistant', content: e.ownerResponseText },
          ],
        }),
      )
      .join('\n');
  }
  // gemini_sft
  return examples
    .map((e) =>
      JSON.stringify({
        contents: [
          ...e.contextTurns.map((t) => ({
            role: t.role === 'owner' ? 'model' : 'user',
            parts: [{ text: t.text }],
          })),
          { role: 'user', parts: [{ text: e.incomingText }] },
          { role: 'model', parts: [{ text: e.ownerResponseText }] },
        ],
      }),
    )
    .join('\n');
}
