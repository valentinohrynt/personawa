import type { AiProviderType, StructuredAiResponse } from '@persona/shared';
import type { PricingResolution } from './pricing.js';

export type PricingSource = PricingResolution['source'];

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiGenerateRequest {
  systemPrompt: string;
  messages: AiChatMessage[];
  temperature?: number;
  maxOutputTokens?: number;
}

export interface AiGenerateResult {
  structured: StructuredAiResponse;
  rawText: string;
  providerSlug: AiProviderType;
  model: string;
  promptTokens: number;
  completionTokens: number;
  /** Reasoning/thinking tokens reported separately by the provider; billed as output. */
  reasoningTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  /** How the cost was derived: verified table, promo window, conservative fallback, or local (free). */
  pricingSource: PricingSource;
  latencyMs: number;
}

export interface AiProviderConfig {
  slug: AiProviderType;
  apiKey: string;
  model: string;
  baseUrl?: string;
  temperature: number;
  maxOutputTokens: number;
  timeoutMs: number;
  maxRetries: number;
  zdrOnly: boolean;
  /** Gemini thinking level. `minimal` is not supported by gemini-3.8-flash. */
  thinkingLevel?: 'low' | 'medium' | 'high';
  /** Gemini thinking budget in tokens (0 disables thinking). Overrides the level. */
  thinkingBudget?: number;
  /** OpenRouter reasoning effort (only sent when set). */
  reasoningEffort?: 'low' | 'medium' | 'high';
}

export interface AiProvider {
  readonly slug: AiProviderType;
  generateStructuredReply(req: AiGenerateRequest): Promise<AiGenerateResult>;
  testConnection(): Promise<{ ok: boolean; latencyMs: number; error?: string }>;
}

export interface EmbeddingResult {
  vector: number[];
  dimensions: number;
  model: string;
}

export interface EmbeddingProvider {
  readonly model: string;
  embedText(text: string, signal?: AbortSignal): Promise<EmbeddingResult>;
  embedBatch(texts: string[]): Promise<EmbeddingResult[]>;
}
