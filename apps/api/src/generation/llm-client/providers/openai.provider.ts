import { joinUrl, normalizeBaseUrl, postJsonWithRetry } from '../llm-client.http';
import {
  DEFAULT_LLM_BASE_URLS,
  DEFAULT_LLM_MODELS,
  LlmClientError,
  type LlmCompletionRequest,
  type LlmCompletionResponse,
  type LlmFinishReason,
  type LlmProviderAdapter,
  type LlmProviderConfig,
  type LlmProviderName,
} from '../llm-client.types';

interface OpenAiChatResponse {
  id?: string;
  model?: string;
  choices?: Array<{
    message?: {
      role?: string;
      content?: string | null;
    };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

function mapFinishReason(raw?: string | null): LlmFinishReason {
  switch (raw) {
    case 'stop':
      return 'stop';
    case 'length':
      return 'length';
    case 'content_filter':
      return 'content_filter';
    default:
      return 'unknown';
  }
}

export class OpenAiCompatibleProvider implements LlmProviderAdapter {
  readonly provider: LlmProviderName;
  readonly defaultModel: string;
  private readonly apiKey?: string;
  private readonly baseUrl: string;
  private readonly timeoutMs?: number;
  private readonly maxRetries?: number;
  private readonly retryBaseDelayMs?: number;
  private readonly extraHeaders?: Record<string, string>;
  private readonly fetchImpl?: typeof fetch;

  constructor(config: LlmProviderConfig) {
    this.provider = config.provider;
    this.apiKey = config.apiKey?.trim() || undefined;
    this.defaultModel = config.model?.trim() || DEFAULT_LLM_MODELS[config.provider];

    if (config.provider === 'custom') {
      if (!config.baseUrl?.trim()) {
        throw new LlmClientError({
          code: 'NOT_CONFIGURED',
          provider: 'custom',
          message: 'LLM_BASE_URL is required when LLM_PROVIDER is "custom"',
        });
      }
      this.baseUrl = normalizeBaseUrl(config.baseUrl, 'custom');
    } else {
      if (!this.apiKey) {
        throw new LlmClientError({
          code: 'NOT_CONFIGURED',
          provider: config.provider,
          message: `LLM_API_KEY is required when LLM_PROVIDER is "${config.provider}"`,
        });
      }
      this.baseUrl = normalizeBaseUrl(
        config.baseUrl?.trim() || DEFAULT_LLM_BASE_URLS.openai,
        config.provider,
      );
    }

    this.timeoutMs = config.timeoutMs;
    this.maxRetries = config.maxRetries;
    this.retryBaseDelayMs = config.retryBaseDelayMs;
    this.extraHeaders = config.headers;
    this.fetchImpl = config.fetchImpl;
  }

  async complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse> {
    const model = request.model?.trim() || this.defaultModel;
    const messages = request.systemPrompt
      ? [{ role: 'system' as const, content: request.systemPrompt }, ...request.messages]
      : [...request.messages];

    const body: Record<string, unknown> = {
      model,
      messages,
    };
    if (request.temperature !== undefined) {
      body.temperature = request.temperature;
    }
    if (request.maxTokens !== undefined) {
      body.max_tokens = request.maxTokens;
    }
    if (request.stopSequences && request.stopSequences.length > 0) {
      body.stop = request.stopSequences;
    }
    if (request.responseFormat === 'json') {
      body.response_format = { type: 'json_object' };
    }

    const headers: Record<string, string> = {
      ...this.extraHeaders,
    };
    if (this.apiKey) {
      headers.authorization = `Bearer ${this.apiKey}`;
    }

    const { data, latencyMs } = await postJsonWithRetry<OpenAiChatResponse>({
      provider: this.provider,
      url: joinUrl(this.baseUrl, '/chat/completions'),
      headers,
      body,
      apiKey: this.apiKey,
      timeoutMs: request.timeoutMs ?? this.timeoutMs,
      maxRetries: this.maxRetries,
      retryBaseDelayMs: this.retryBaseDelayMs,
      signal: request.signal,
      fetchImpl: this.fetchImpl,
    });

    const firstChoice = data.choices?.[0];
    const content = firstChoice?.message?.content;
    if (typeof content !== 'string') {
      throw new LlmClientError({
        code: 'INVALID_RESPONSE',
        provider: this.provider,
        message: `LLM provider "${this.provider}" returned no text completion choice`,
      });
    }

    const promptTokens = data.usage?.prompt_tokens ?? 0;
    const completionTokens = data.usage?.completion_tokens ?? 0;
    const totalTokens = data.usage?.total_tokens ?? promptTokens + completionTokens;

    return {
      provider: this.provider,
      model: data.model ?? model,
      content,
      finishReason: mapFinishReason(firstChoice?.finish_reason),
      usage: {
        promptTokens,
        completionTokens,
        totalTokens,
      },
      latencyMs,
      rawId: data.id,
    };
  }
}
