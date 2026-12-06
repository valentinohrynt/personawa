import { CircuitBreaker, ProviderError, withRetry } from '../resilience.js';
import { parseStructuredJsonResponse } from '../prompt.js';
import { estimateCostUsd } from '../pricing.js';
import type { AiGenerateRequest, AiGenerateResult, AiProvider, AiProviderConfig } from '../types.js';

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    action: { type: 'STRING', enum: ['reply', 'draft', 'ignore', 'clarify'] },
    messages: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          type: { type: 'STRING' },
          content: { type: 'STRING' },
        },
        required: ['content'],
      },
    },
    confidence: { type: 'NUMBER' },
    requiresReview: { type: 'BOOLEAN' },
    reasoningSummary: { type: 'STRING' },
  },
  required: ['action', 'messages', 'confidence'],
} as const;

export class GeminiProvider implements AiProvider {
  readonly slug = 'gemini' as const;
  private readonly breaker = new CircuitBreaker(5, 60_000);

  constructor(private readonly config: AiProviderConfig) {}

  async generateStructuredReply(req: AiGenerateRequest): Promise<AiGenerateResult> {
    if (this.breaker.isOpen()) {
      throw new ProviderError('Gemini circuit breaker is open', 'server', false);
    }
    if (!this.config.apiKey) {
      throw new ProviderError('Gemini API key is not configured', 'auth', false);
    }

    const start = Date.now();
    const baseUrl = (this.config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta').replace(
      /\/+$/,
      '',
    );

    const runCall = async (): Promise<AiGenerateResult> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
      const requestedMax = req.maxOutputTokens ?? this.config.maxOutputTokens;
      try {
        const contents = req.messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        }));

        const res = await fetch(
          `${baseUrl}/models/${encodeURIComponent(this.config.model)}:generateContent?key=${encodeURIComponent(this.config.apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: req.systemPrompt }] },
              contents,
              generationConfig: {
                temperature: req.temperature ?? this.config.temperature,
                maxOutputTokens: requestedMax,
                responseMimeType: 'application/json',
                // Schema-enforced structured output: without it Gemini sometimes answers
                // in plain prose and the JSON parse fails (job then dies after retries).
                responseSchema: RESPONSE_SCHEMA,
                ...(this.config.thinkingLevel
                  ? { thinkingConfig: { thinkingLevel: this.config.thinkingLevel } }
                  : {}),
                ...(typeof this.config.thinkingBudget === 'number'
                  ? { thinkingConfig: { thinkingBudget: this.config.thinkingBudget } }
                  : {}),
              },
            }),
            signal: controller.signal,
          },
        );

        if (res.status === 401 || res.status === 403) {
          throw new ProviderError('Gemini authentication failed', 'auth', false);
        }
        if (res.status === 429) {
          throw new ProviderError('Gemini rate limit exceeded', 'rate_limit', true);
        }
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new ProviderError(`Gemini HTTP ${res.status}: ${text.slice(0, 180)}`, 'server', res.status >= 500);
        }

        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          usageMetadata?: {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            thoughtsTokenCount?: number;
            cachedContentTokenCount?: number;
            totalTokenCount?: number;
          };
        };
        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        const finishReason = (data.candidates?.[0] as { finishReason?: string } | undefined)?.finishReason;
        let structured;
        try {
          structured = parseStructuredJsonResponse(rawText);
        } catch (parseErr) {
          // Surface why structured output failed: truncation (MAX_TOKENS) is the usual
          // cause when thinking consumes the output budget.
          throw new ProviderError(
            `Gemini structured output invalid (finish=${finishReason ?? 'unknown'}): ${String(parseErr)}\nPreview: ${rawText.slice(0, 200)}`,
            'invalid_output',
            true,
          );
        }
        const promptTokens = data.usageMetadata?.promptTokenCount ?? 0;
        const completionTokens = data.usageMetadata?.candidatesTokenCount ?? 0;
        const reasoningTokens = data.usageMetadata?.thoughtsTokenCount ?? 0;
        const cachedInputTokens = data.usageMetadata?.cachedContentTokenCount ?? 0;
        const totalTokens =
          data.usageMetadata?.totalTokenCount ?? promptTokens + completionTokens + reasoningTokens;
        const { costUsd, resolution } = estimateCostUsd({
          providerSlug: 'gemini',
          model: this.config.model,
          promptTokens,
          completionTokens,
          reasoningTokens,
          cachedInputTokens,
        });

        return {
          structured,
          rawText,
          providerSlug: 'gemini',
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
          throw new ProviderError('Gemini request timed out', 'timeout', true);
        }
        throw err;
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      let result: AiGenerateResult;
      try {
        result = await withRetry(runCall, this.config.maxRetries);
      } catch (err) {
        // Truncated JSON (finish=MAX_TOKENS) is recovered by retrying once with a much
        // larger output budget so a short WhatsApp reply is never lost.
        if (err instanceof ProviderError && /MAX_TOKENS/.test(err.message)) {
          this.config.maxOutputTokens = Math.min(8192, Math.max(2048, this.config.maxOutputTokens * 2));
          result = await runCall();
        } else {
          throw err;
        }
      }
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
      const baseUrl = (this.config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta').replace(
        /\/+$/,
        '',
      );
      const res = await fetch(`${baseUrl}/models?key=${encodeURIComponent(this.config.apiKey)}`);
      if (!res.ok) {
        return { ok: false, latencyMs: Date.now() - start, error: `HTTP ${res.status}` };
      }
      return { ok: true, latencyMs: Date.now() - start };
    } catch (err) {
      return { ok: false, latencyMs: Date.now() - start, error: String(err) };
    }
  }
}
