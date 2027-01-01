import {
  LlmClientError,
  type LlmProviderAdapter,
  type LlmProviderConfig,
} from '../llm-client.types';
import { AnthropicProvider } from './anthropic.provider';
import { GoogleGeminiProvider } from './google.provider';
import { OpenAiCompatibleProvider } from './openai.provider';

export { AnthropicProvider } from './anthropic.provider';
export { GoogleGeminiProvider } from './google.provider';
export { OpenAiCompatibleProvider } from './openai.provider';

export function createLlmProviderAdapter(config: LlmProviderConfig): LlmProviderAdapter {
  switch (config.provider) {
    case 'openai':
    case 'custom':
      return new OpenAiCompatibleProvider(config);
    case 'anthropic':
      return new AnthropicProvider(config);
    case 'google':
      return new GoogleGeminiProvider(config);
    default:
      throw new LlmClientError({
        code: 'UNSUPPORTED_PROVIDER',
        message: `Unsupported LLM provider: "${String((config as { provider?: unknown }).provider)}"`,
      });
  }
}
