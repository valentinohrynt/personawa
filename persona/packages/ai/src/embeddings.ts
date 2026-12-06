import type { EmbeddingProvider, EmbeddingResult } from './types.js';

export class GeminiEmbeddingProvider implements EmbeddingProvider {
  constructor(
    private readonly apiKey: string,
    public readonly model = 'gemini-embedding-001',
    private readonly baseUrl = 'https://generativelanguage.googleapis.com/v1beta',
  ) {}

  async embedText(text: string, signal = AbortSignal.timeout(15_000)): Promise<EmbeddingResult> {
    const res = await fetch(
      `${this.baseUrl}/models/${encodeURIComponent(this.model)}:embedContent?key=${encodeURIComponent(this.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: { parts: [{ text }] } }),
        signal,
      },
    );
    if (!res.ok) {
      throw new Error(`Gemini embedding failed (${res.status})`);
    }
    const data = (await res.json()) as { embedding?: { values?: number[] } };
    const vector = data.embedding?.values ?? [];
    return { vector, dimensions: vector.length, model: this.model };
  }

  async embedBatch(texts: string[]): Promise<EmbeddingResult[]> {
    return Promise.all(texts.map((t) => this.embedText(t)));
  }
}

export class OpenAiCompatEmbeddingProvider implements EmbeddingProvider {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    public readonly model = 'text-embedding-3-small',
  ) {}

  async embedText(text: string, signal?: AbortSignal): Promise<EmbeddingResult> {
    const [first] = await this.embedBatch([text], signal);
    if (!first) throw new Error('Empty embedding response');
    return first;
  }

  async embedBatch(texts: string[], signal = AbortSignal.timeout(15_000)): Promise<EmbeddingResult[]> {
    const res = await fetch(`${this.baseUrl.replace(/\/+$/, '')}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: JSON.stringify({ model: this.model, input: texts }),
      signal,
    });
    if (!res.ok) throw new Error(`Embedding endpoint failed (${res.status})`);
    const data = (await res.json()) as { data?: Array<{ embedding: number[] }> };
    return (data.data ?? []).map((d) => ({
      vector: d.embedding,
      dimensions: d.embedding.length,
      model: this.model,
    }));
  }
}
