export interface StyleAnalysisResult {
  sampleCount: number;
  preferredLanguages: string[];
  avgMessageLengthChars: number;
  lowercaseRatio: number;
  emojiFrequency: number;
  questionRatio: number;
  commonSlang: string[];
  topWords: Array<{ word: string; count: number }>;
  avgMessagesPerTurn: number;
}

const INDONESIAN_MARKERS = new Set([
  'yg', 'gak', 'ga', 'nggak', 'enggak', 'bgt', 'udh', 'udah', 'blm', 'belum',
  'kalo', 'kalau', 'aja', 'sih', 'nih', 'dong', 'deh', 'kok', 'mah', 'bisa',
  'mau', 'lagi', 'nih', 'gw', 'gue', 'aku', 'kamu', 'lu', 'lo', 'oke', 'siap',
  'makasih', 'thanks', 'wkwk', 'haha', 'iya', 'gt', 'gitu', 'gimana', 'gmn',
]);

const ENGLISH_MARKERS = new Set([
  'the', 'is', 'are', 'you', 'what', 'when', 'where', 'why', 'how', 'can',
  'will', 'just', 'like', 'know', 'think', 'good', 'sure', 'okay', 'yeah',
]);

const EMOJI_RE = /\p{Extended_Pictographic}/gu;

export function analyzeOwnerWritingStyle(
  ownerMessages: Array<{ text: string; turnGroupId?: string }>,
): StyleAnalysisResult {
  if (ownerMessages.length === 0) {
    return {
      sampleCount: 0,
      preferredLanguages: ['id', 'en'],
      avgMessageLengthChars: 0,
      lowercaseRatio: 0,
      emojiFrequency: 0,
      questionRatio: 0,
      commonSlang: [],
      topWords: [],
      avgMessagesPerTurn: 1,
    };
  }

  let totalChars = 0;
  let lowercaseCount = 0;
  let emojiMsgCount = 0;
  let questionCount = 0;
  let idHits = 0;
  let enHits = 0;
  const wordFreq = new Map<string, number>();
  const slangFreq = new Map<string, number>();

  for (const m of ownerMessages) {
    const text = m.text.trim();
    totalChars += text.length;
    if (text.length > 0 && text === text.toLowerCase()) lowercaseCount++;
    if (EMOJI_RE.test(text)) emojiMsgCount++;
    EMOJI_RE.lastIndex = 0;
    if (text.includes('?')) questionCount++;

    const words = text.toLowerCase().split(/[\s,.!?;:"'()]+/).filter((w) => w.length >= 2);
    for (const w of words) {
      wordFreq.set(w, (wordFreq.get(w) ?? 0) + 1);
      if (INDONESIAN_MARKERS.has(w)) {
        idHits++;
        slangFreq.set(w, (slangFreq.get(w) ?? 0) + 1);
      }
      if (ENGLISH_MARKERS.has(w)) enHits++;
    }
  }

  const preferredLanguages: string[] = [];
  if (idHits >= enHits * 0.4) preferredLanguages.push('id');
  if (enHits >= idHits * 0.3) preferredLanguages.push('en');
  if (preferredLanguages.length === 0) preferredLanguages.push('id');

  const topWords = [...wordFreq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([word, count]) => ({ word, count }));

  const commonSlang = [...slangFreq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([w]) => w);

  const turnIds = new Set(ownerMessages.map((m, idx) => m.turnGroupId ?? String(idx)));

  return {
    sampleCount: ownerMessages.length,
    preferredLanguages,
    avgMessageLengthChars: Math.round(totalChars / ownerMessages.length),
    lowercaseRatio: Number((lowercaseCount / ownerMessages.length).toFixed(2)),
    emojiFrequency: Number((emojiMsgCount / ownerMessages.length).toFixed(2)),
    questionRatio: Number((questionCount / ownerMessages.length).toFixed(2)),
    commonSlang,
    topWords,
    avgMessagesPerTurn: Number((ownerMessages.length / Math.max(1, turnIds.size)).toFixed(2)),
  };
}
import { and, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { contacts, conversations, messages, type Database } from '@persona/database';
import { redactSensitiveText } from '@persona/shared';


export async function loadOwnerStyleSamples(db: Database, limit = 500): Promise<Array<{ text: string }>> {
  const rows = await db.select({ text: messages.originalText }).from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .innerJoin(contacts, eq(contacts.id, conversations.contactId))
    .where(and(
      eq(messages.direction, 'outbound'),
      inArray(messages.authorship, ['owner_human', 'ai_approved_edited']),
      eq(messages.isForwarded, false),
      eq(messages.isDeleted, false),
      isNull(messages.duplicateOfId),
      eq(messages.learningEligible, true),
      eq(conversations.isGroup, false),
      eq(conversations.learningEligible, true),
      eq(contacts.learningEligible, true),
      sql`${conversations.chatJid} NOT LIKE '%@broadcast'`,
      ne(messages.originalText, ''),
    ))
    .orderBy(desc(messages.sentAt), desc(messages.createdAt)).limit(limit);
  return rows.filter(({ text }) => text.trim() && !redactSensitiveText(text).hadSensitive);
}

export function summarizeOwnerStyle(stats: Record<string, unknown>): string {
  if (typeof stats.sampleCount !== 'number' || stats.sampleCount < 1) {
    return 'Use concise, natural WhatsApp wording in the language of the current message.';
  }
  const fields = [
    ['Average message length in characters', stats.avgMessageLengthChars],
    ['Share of messages written in lowercase', stats.lowercaseRatio],
    ['Share of messages containing emoji', stats.emojiFrequency],
    ['Share of messages containing a question', stats.questionRatio],
  ];
  const lines = fields.filter(([, value]) => typeof value === 'number' && Number.isFinite(value))
    .map(([label, value]) => `${label}: ${value}`);
  const slang = Array.isArray(stats.commonSlang)
    ? stats.commonSlang.filter((word): word is string => typeof word === 'string' && INDONESIAN_MARKERS.has(word)).slice(0, 10)
    : [];
  if (slang.length) lines.push(`Common casual words when the contact uses a similar register: ${slang.join(', ')}`);
  return lines.join('\n');
}

export async function loadOwnerStyleSummary(db: Database, activeStats?: Record<string, unknown>): Promise<string> {
  if (typeof activeStats?.sampleCount === 'number' && activeStats.sampleCount > 0) return summarizeOwnerStyle(activeStats);
  const { sampleCount, avgMessageLengthChars, lowercaseRatio, emojiFrequency, questionRatio, commonSlang } =
    analyzeOwnerWritingStyle(await loadOwnerStyleSamples(db));
  return summarizeOwnerStyle({ sampleCount, avgMessageLengthChars, lowercaseRatio, emojiFrequency, questionRatio, commonSlang });
}
