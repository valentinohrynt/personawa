import { z } from 'zod';

export const OPERATION_MODES = [
  'disabled',
  'observe',
  'draft',
  'assisted',
  'automatic',
  'manual_takeover',
] as const;
export type OperationMode = (typeof OPERATION_MODES)[number];
export const TRANSCRIPT_UPDATES_CHANNEL = 'persona:transcript-updated';

export function resolveOperationMode(conversationMode: string, contactMode: string, globalMode: OperationMode): OperationMode {
  return OPERATION_MODES.find((mode) => mode === conversationMode)
    ?? OPERATION_MODES.find((mode) => mode === contactMode)
    ?? globalMode;
}

export const AUTHORSHIP_TYPES = [
  'incoming_contact',
  'owner_human',
  'ai_generated',
  'ai_approved_edited',
  'ai_approved_verbatim',
  'forwarded',
  'system',
  'unknown',
] as const;
export type AuthorshipType = (typeof AUTHORSHIP_TYPES)[number];

export const MESSAGE_DIRECTIONS = ['inbound', 'outbound', 'system'] as const;
export type MessageDirection = (typeof MESSAGE_DIRECTIONS)[number];

export const MEMORY_TYPES = [
  'short_term',
  'working',
  'episodic',
  'semantic',
  'relationship',
  'style',
  'behavioral',
] as const;
export type MemoryType = (typeof MEMORY_TYPES)[number];

export const RELATIONSHIP_TYPES = [
  'close_friend',
  'family',
  'acquaintance',
  'coworker',
  'professional',
  'partner',
  'custom',
  'unknown',
] as const;
export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export const AI_PROVIDER_TYPES = [
  'openrouter',
  'gemini',
  'openai_compatible',
] as const;
export type AiProviderType = (typeof AI_PROVIDER_TYPES)[number];

export const MemoryCandidateSchema = z.object({
  type: z.enum(['episodic', 'semantic', 'relationship', 'behavioral']),
  content: z.string().min(1).max(1000),
  confidence: z.number().min(0).max(1),
  evidence: z.string().max(500).optional(),
});

export const StructuredAiResponseSchema = z.object({
  action: z.enum(['reply', 'draft', 'ignore', 'clarify']),
  messages: z
    .array(
      z.object({
        type: z.enum(['text']).default('text'),
        content: z.string().min(1).max(4000),
      }),
    )
    .max(5),
  confidence: z.number().min(0).max(1),
  requiresReview: z.boolean().default(false),
  reasoningSummary: z.string().max(500).optional(),
  memoryCandidates: z.array(MemoryCandidateSchema).max(5).default([]),
});

export type StructuredAiResponse = z.infer<typeof StructuredAiResponseSchema>;
export type MemoryCandidate = z.infer<typeof MemoryCandidateSchema>;

export interface ImportReport {
  sessionId: string;
  source: 'gowa_history' | 'whatsapp_txt';
  status: 'running' | 'completed' | 'failed' | 'paused';
  totalChats: number;
  importedChats: number;
  importedMessages: number;
  deduplicatedMessages: number;
  failedRecords: number;
  skippedRecords: number;
  historyCompleteVerified: boolean;
  startedAt: string;
  completedAt?: string;
}

export function formatJakartaTime(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d);
}

export function normalizeJid(jid: string): string {
  const trimmed = jid.trim();
  if (trimmed.includes('@')) return trimmed.toLowerCase();
  const digits = trimmed.replace(/[^\d]/g, '');
  return digits ? `${digits}@s.whatsapp.net` : trimmed.toLowerCase();
}

export function isGroupJid(jid: string): boolean {
  return jid.toLowerCase().endsWith('@g.us');
}
