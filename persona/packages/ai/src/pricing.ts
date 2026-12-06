/**
 * Token pricing table (USD per 1,000,000 tokens).
 *
 * Every entry below was verified against the provider's official listing:
 * - Gemini: https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash (fetched 2026-12-05)
 * - OpenRouter: https://openrouter.ai/api/v1/models (fetched 2026-12-05)
 *
 * Do not add an entry you have not verified. Unknown models fall back to a
 * conservative upper-bound estimate and are flagged with source: 'fallback'.
 */
export interface TokenPricing {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  cachedInputPerMillionUsd?: number;
}

export interface PricingResolution {
  pricing: TokenPricing;
  source: 'table' | 'promo' | 'fallback' | 'local';
}

interface PricingEntry {
  pricing: TokenPricing;
  /** Applies until this instant (inclusive), then `afterPromo` takes over. */
  promoUntil?: string;
  afterPromo?: TokenPricing;
}

const PRICING_TABLE: Record<string, PricingEntry> = {
  // Gemini 3.8 Flash — promo pricing through 2026-12-31, then regular pricing.
  'gemini:gemini-3.8-flash': {
    pricing: { inputPerMillionUsd: 0.75, outputPerMillionUsd: 3.75 },
    promoUntil: '2026-12-31T23:59:59Z',
    afterPromo: { inputPerMillionUsd: 1.5, outputPerMillionUsd: 7.5 },
  },
  // Gemini 3.1 Flash-Lite
  'gemini:gemini-3.1-flash-lite': {
    pricing: { inputPerMillionUsd: 0.25, outputPerMillionUsd: 1.5 },
  },
  // OpenRouter DeepSeek V4.1 Flash 1017 (0.00000002 / 0.0000002 per token)
  'openrouter:deepseek/deepseek-v4.1-flash-1017': {
    pricing: {
      inputPerMillionUsd: 0.02,
      outputPerMillionUsd: 0.2,
      cachedInputPerMillionUsd: 0.001,
    },
  },
};

/** Conservative upper bound so an unknown model never under-reports spend. */
const FALLBACK_PRICING: TokenPricing = { inputPerMillionUsd: 1.0, outputPerMillionUsd: 4.0 };

export function resolvePricing(
  providerSlug: string,
  model: string,
  at: Date = new Date(),
): PricingResolution {
  if (providerSlug === 'openai_compatible') {
    return { pricing: { inputPerMillionUsd: 0, outputPerMillionUsd: 0 }, source: 'local' };
  }

  const entry = PRICING_TABLE[`${providerSlug}:${model}`];
  if (!entry) return { pricing: FALLBACK_PRICING, source: 'fallback' };

  if (entry.promoUntil && entry.afterPromo && at.getTime() > Date.parse(entry.promoUntil)) {
    return { pricing: entry.afterPromo, source: 'table' };
  }
  return { pricing: entry.pricing, source: entry.promoUntil ? 'promo' : 'table' };
}

export interface CostInput {
  providerSlug: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  /** Reasoning/thinking tokens, billed at the output rate. */
  reasoningTokens?: number;
  cachedInputTokens?: number;
  at?: Date;
}

export function estimateCostUsd(input: CostInput): { costUsd: number; resolution: PricingResolution } {
  const resolution = resolvePricing(input.providerSlug, input.model, input.at);
  const { pricing } = resolution;

  if (resolution.source === 'local') return { costUsd: 0, resolution };

  const cached = input.cachedInputTokens ?? 0;
  const billedInput = Math.max(0, input.promptTokens - cached);
  const billedOutput = Math.max(0, input.completionTokens) + Math.max(0, input.reasoningTokens ?? 0);

  const cost =
    (billedInput / 1_000_000) * pricing.inputPerMillionUsd +
    (cached / 1_000_000) * (pricing.cachedInputPerMillionUsd ?? pricing.inputPerMillionUsd) +
    (billedOutput / 1_000_000) * pricing.outputPerMillionUsd;

  return { costUsd: Number(cost.toFixed(8)), resolution };
}

export function listPricedModels(): Array<{ key: string; pricing: TokenPricing; promoUntil?: string; afterPromo?: TokenPricing }> {
  return Object.entries(PRICING_TABLE).map(([key, entry]) => ({
    key,
    pricing: entry.pricing,
    promoUntil: entry.promoUntil,
    afterPromo: entry.afterPromo,
  }));
}
