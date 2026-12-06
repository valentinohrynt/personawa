import type { AiProvider, AiProviderConfig } from './types.js';
import { OpenRouterProvider } from './providers/openrouter.js';
import { GeminiProvider } from './providers/gemini.js';
import { OpenAiCompatibleProvider } from './providers/openai-compat.js';

export function createAiProvider(config: AiProviderConfig): AiProvider {
  switch (config.slug) {
    case 'openrouter':
      return new OpenRouterProvider(config);
    case 'gemini':
      return new GeminiProvider(config);
    case 'openai_compatible':
      return new OpenAiCompatibleProvider(config);
  }
}
