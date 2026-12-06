import { CircuitBreaker, ProviderError, withRetry } from '../resilience.js';
import { parseStructuredJsonResponse } from '../prompt.js';
import { estimateCostUsd } from '../pricing.js';
import type { AiGenerateRequest, AiGenerateResult, AiProvider, AiProviderConfig } from '../types.js';

export class OpenAiCompatibleProvider implements AiProvider {
  readonly slug = 'openai_compatible' as const;
  private readonly breaker = new CircuitBreaker(5, 60_000);

  constructor(private readonly config: AiProviderConfig) {}

  async generateStructuredReply(req: AiGenerateRequest): Promise<AiGenerateResult> {
    if (this.breaker.isOpen()) {
      throw new ProviderError('OpenAI-compatible circuit breaker is open', 'server', false);
    }
    const baseUrl = (this.config.baseUrl ?? '').replace(/\/+$/, '');
    if (!baseUrl) {
      throw new ProviderError('OpenAI-compatible baseUrl is not configured', 'auth', false);
    }

    const start = Date.now();
    const runCall = async (): Promise<AiGenerateResult> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (this.config.apiKey) headers.Authorization = `Bearer ${this.config.apiKey}`;
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: this.config.model,
            messages: [{ role: 'system', content: req.systemPrompt }, ...req.messages],
            temperature: req.temperature ?? this.config.temperature,
            max_tokens: req.maxOutputTokens ?? this.config.maxOutputTokens,
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new ProviderError(`Endpoint HTTP ${res.status}`, 'server', res.status >= 500);
        }
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          usage?: {
            prompt_tokens?: number;
            completion_tokens?: number;
            total_tokens?: number;
            completion_tokens_details?: { reasoning_tokens?: number };
          };
        };
        const rawText = data.choices?.[0]?.message?.content ?? '';
        const structured = parseStructuredJsonResponse(rawText);
        const promptTokens = data.usage?.prompt_tokens ?? 0;
        const completionTokens = data.usage?.completion_tokens ?? 0;
        const reasoningTokens = data.usage?.completion_tokens_details?.reasoning_tokens ?? 0;
        const { costUsd, resolution } = estimateCostUsd({
          providerSlug: 'openai_compatible',
          model: this.config.model,
          promptTokens,
          completionTokens,
          reasoningTokens,
        });
        return {
          structured,
          rawText,
          providerSlug: 'openai_compatible',
          model: this.config.model,
          promptTokens,
          completionTokens,
          reasoningTokens,
          totalTokens: data.usage?.total_tokens ?? promptTokens + completionTokens + reasoningTokens,
          estimatedCostUsd: costUsd,
          pricingSource: resolution.source,
          latencyMs: Date.now() - start,
        };
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      const result = await withRetry(runCall, this.config.maxRetries);
      this.breaker.recordSuccess();
      return result;
    } catch (err) {
      this.breaker.recordFailure();
      throw err;
    }
  }

  async testConnection(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
    const start = Date.now();
    try {
      const baseUrl = (this.config.baseUrl ?? '').replace(/\/+$/, '');
      const headers: Record<string, string> = {};
      if (this.config.apiKey) headers.Authorization = `Bearer ${this.config.apiKey}`;
      const res = await fetch(`${baseUrl}/models`, { headers });
      return res.ok
        ? { ok: true, latencyMs: Date.now() - start }
        : { ok: false, latencyMs: Date.now() - start, error: `HTTP ${res.status}` };
    } catch (err) {
      return { ok: false, latencyMs: Date.now() - start, error: String(err) };
    }
  }
}
