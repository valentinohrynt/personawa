import { CircuitBreaker, ProviderError, withRetry } from '../resilience.js';
import { parseStructuredJsonResponse } from '../prompt.js';
import { estimateCostUsd } from '../pricing.js';
import type { AiGenerateRequest, AiGenerateResult, AiProvider, AiProviderConfig } from '../types.js';

export class OpenRouterProvider implements AiProvider {
  readonly slug = 'openrouter' as const;
  private readonly breaker = new CircuitBreaker(5, 60_000);

  constructor(private readonly config: AiProviderConfig) {}

  async generateStructuredReply(req: AiGenerateRequest): Promise<AiGenerateResult> {
    if (this.breaker.isOpen()) {
      throw new ProviderError('OpenRouter circuit breaker is open', 'server', false);
    }
    if (!this.config.apiKey) {
      throw new ProviderError('OpenRouter API key is not configured', 'auth', false);
    }

    const start = Date.now();
    const baseUrl = (this.config.baseUrl ?? 'https://openrouter.ai/api/v1').replace(/\/+$/, '');

    const runCall = async (): Promise<AiGenerateResult> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
      try {
        const body: Record<string, unknown> = {
          model: this.config.model,
          messages: [
            { role: 'system', content: req.systemPrompt },
            ...req.messages,
          ],
          temperature: req.temperature ?? this.config.temperature,
          max_tokens: req.maxOutputTokens ?? this.config.maxOutputTokens,
          response_format: { type: 'json_object' },
        };
        if (this.config.zdrOnly) {
          body.provider = { data_collection: 'deny', zdr: true };
        }
        if (this.config.reasoningEffort) {
          body.reasoning = { effort: this.config.reasoningEffort };
        }

        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.config.apiKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': 'https://persona.local',
            'X-Title': 'Persona WhatsApp Replica',
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        if (res.status === 401 || res.status === 403) {
          throw new ProviderError('OpenRouter authentication failed', 'auth', false);
        }
        if (res.status === 429) {
          throw new ProviderError('OpenRouter rate limit exceeded', 'rate_limit', true);
        }
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new ProviderError(
            `OpenRouter HTTP ${res.status}: ${text.slice(0, 180)}`,
            'server',
            res.status >= 500,
          );
        }

        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          usage?: {
            prompt_tokens?: number;
            completion_tokens?: number;
            total_tokens?: number;
            completion_tokens_details?: { reasoning_tokens?: number };
            prompt_tokens_details?: { cached_tokens?: number };
          };
        };
        const rawText = data.choices?.[0]?.message?.content ?? '';
        const structured = parseStructuredJsonResponse(rawText);
        const promptTokens = data.usage?.prompt_tokens ?? 0;
        const completionTokens = data.usage?.completion_tokens ?? 0;
        const reasoningTokens = data.usage?.completion_tokens_details?.reasoning_tokens ?? 0;
        const cachedInputTokens = data.usage?.prompt_tokens_details?.cached_tokens ?? 0;
        const totalTokens = data.usage?.total_tokens ?? promptTokens + completionTokens + reasoningTokens;
        const { costUsd, resolution } = estimateCostUsd({
          providerSlug: 'openrouter',
          model: this.config.model,
          promptTokens,
          completionTokens,
          reasoningTokens,
          cachedInputTokens,
        });

        return {
          structured,
          rawText,
          providerSlug: 'openrouter',
          model: this.config.model,
          promptTokens,
          completionTokens,
          reasoningTokens,
          totalTokens,
          estimatedCostUsd: costUsd,
          pricingSource: resolution.source,
          latencyMs: Date.now() - start,
        };
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw new ProviderError('OpenRouter request timed out', 'timeout', true);
        }
        throw err;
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
      const baseUrl = (this.config.baseUrl ?? 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
      const res = await fetch(`${baseUrl}/auth/key`, {
        headers: { Authorization: `Bearer ${this.config.apiKey}` },
      });
      if (!res.ok) {
        return { ok: false, latencyMs: Date.now() - start, error: `HTTP ${res.status}` };
      }
      return { ok: true, latencyMs: Date.now() - start };
    } catch (err) {
      return { ok: false, latencyMs: Date.now() - start, error: String(err) };
    }
  }
}
