import { afterEach, describe, expect, it, vi } from 'vitest';
import { GeminiEmbeddingProvider } from '@persona/ai';

describe('Gemini embedding provider', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('defaults to gemini-embedding-001 and parses the returned vector', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ embedding: { values: [0.1, -0.2, 0.3] } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ));
    vi.stubGlobal('fetch', fetchMock);

    const provider = new GeminiEmbeddingProvider('test-api-key');
    const result = await provider.embedText('hello');

    expect(provider.model).toBe('gemini-embedding-001');
    expect(result).toEqual({ vector: [0.1, -0.2, 0.3], dimensions: 3, model: 'gemini-embedding-001' });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/models/gemini-embedding-001:embedContent');
  });
});