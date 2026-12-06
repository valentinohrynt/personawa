import { describe, expect, it } from 'vitest';
import { estimateCostUsd, listPricedModels, resolvePricing } from '@persona/ai';

describe('verified model pricing', () => {
  it('prices Gemini 3.8 Flash promo rate before 2027 and regular rate after', () => {
    const promo = resolvePricing('gemini', 'gemini-3.8-flash', new Date('2026-12-05T00:00:00Z'));
    expect(promo.source).toBe('promo');
    expect(promo.pricing.inputPerMillionUsd).toBe(0.75);
    expect(promo.pricing.outputPerMillionUsd).toBe(3.75);

    const regular = resolvePricing('gemini', 'gemini-3.8-flash', new Date('2027-01-02T00:00:00Z'));
    expect(regular.source).toBe('table');
    expect(regular.pricing.inputPerMillionUsd).toBe(1.5);
    expect(regular.pricing.outputPerMillionUsd).toBe(7.5);
  });

  it('charges thinking tokens at the output rate', () => {
    const at = new Date('2026-12-05T00:00:00Z');
    const withoutThinking = estimateCostUsd({
      providerSlug: 'gemini',
      model: 'gemini-3.8-flash',
      promptTokens: 1200,
      completionTokens: 80,
      at,
    }).costUsd;
    const withThinking = estimateCostUsd({
      providerSlug: 'gemini',
      model: 'gemini-3.8-flash',
      promptTokens: 1200,
      completionTokens: 80,
      reasoningTokens: 500,
      at,
    }).costUsd;

    // 1200 * 0.75/1M = 0.0009 ; 80 * 3.75/1M = 0.0003
    expect(withoutThinking).toBeCloseTo(0.0012, 6);
    // + 500 * 3.75/1M = 0.001875
    expect(withThinking).toBeCloseTo(0.003075, 6);
    expect(withThinking).toBeGreaterThan(withoutThinking);
  });

  it('uses verified OpenRouter DeepSeek pricing (0.02 / 0.20 per 1M)', () => {
    const { costUsd, resolution } = estimateCostUsd({
      providerSlug: 'openrouter',
      model: 'deepseek/deepseek-v4.1-flash-1017',
      promptTokens: 1200,
      completionTokens: 80,
    });
    expect(resolution.source).toBe('table');
    expect(costUsd).toBeCloseTo(0.00004, 6);
  });

  it('flags unknown models with a conservative fallback instead of under-reporting', () => {
    const { resolution, costUsd } = estimateCostUsd({
      providerSlug: 'gemini',
      model: 'gemini-unknown-model',
      promptTokens: 1000,
      completionTokens: 1000,
    });
    expect(resolution.source).toBe('fallback');
    expect(costUsd).toBeCloseTo(0.005, 6);
  });

  it('treats openai-compatible local endpoints as free', () => {
    const { resolution, costUsd } = estimateCostUsd({
      providerSlug: 'openai_compatible',
      model: 'llama-local',
      promptTokens: 5000,
      completionTokens: 500,
    });
    expect(resolution.source).toBe('local');
    expect(costUsd).toBe(0);
  });

  it('exposes only verified models in the pricing list', () => {
    const keys = listPricedModels().map((m) => m.key);
    expect(keys).toContain('gemini:gemini-3.8-flash');
    expect(keys).toContain('openrouter:deepseek/deepseek-v4.1-flash-1017');
  });
});
