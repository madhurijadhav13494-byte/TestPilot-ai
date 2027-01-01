import { joinUrl, normalizeBaseUrl, postJsonWithRetry } from '../llm-client.http';
import {
  DEFAULT_ANTHROPIC_MAX_TOKENS,
  DEFAULT_LLM_BASE_URLS,
  DEFAULT_LLM_MODELS,
  LlmClientError,
  type LlmCompletionRequest,
  type LlmCompletionResponse,
  type LlmFinishReason,
  type LlmProviderAdapter,
  type LlmProviderConfig,
} from '../llm-client.types';

const ANTHROPIC_API_VERSION = '2023-06-01';

interface AnthropicMessageResponse {
  id?: string;
  model?: string;
  content?: Array<{
    type?: string;
    text?: string;
  }>;
  stop_reason?: string | null;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
}

function mapStopReason(raw?: string | null): LlmFinishReason {
  switch (raw) {
    case 'end_turn':
    case 'stop_sequence':
      return 'stop';
    case 'max_tokens':
      return 'length';
    default:
      return 'unknown';
  }
}

export class AnthropicProvider implements LlmProviderAdapter {
  readonly provider = 'anthropic' as const;
  readonly defaultModel: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs?: number;
  private readonly maxRetries?: number;
  private readonly retryBaseDelayMs?: number;
  private readonly extraHeaders?: Record<string, string>;
  private readonly fetchImpl?: typeof fetch;

  constructor(config: LlmProviderConfig) {
    const apiKey = config.apiKey?.trim();
    if (!apiKey) {
      throw new LlmClientError({
        code: 'NOT_CONFIGURED',
        provider: 'anthropic',
        message: 'LLM_API_KEY is required when LLM_PROVIDER is "anthropic"',
      });
    }
    this.apiKey = apiKey;
    this.defaultModel = config.model?.trim() || DEFAULT_LLM_MODELS.anthropic;
    this.baseUrl = normalizeBaseUrl(
      config.baseUrl?.trim() || DEFAULT_LLM_BASE_URLS.anthropic,
      'anthropic',
    );
    this.timeoutMs = config.timeoutMs;
    this.maxRetries = config.maxRetries;
    this.retryBaseDelayMs = config.retryBaseDelayMs;
    this.extraHeaders = config.headers;
    this.fetchImpl = config.fetchImpl;
  }

  async complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse> {
    const model = request.model?.trim() || this.defaultModel;
    const systemParts: string[] = [];
    if (request.systemPrompt?.trim()) {
      systemParts.push(request.systemPrompt.trim());
    }

    const messages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    for (const message of request.messages) {
      if (message.role === 'system') {
        systemParts.push(message.content);
      } else {
        messages.push({ role: message.role, content: message.content });
      }
    }

    if (messages.length === 0) {
      throw new LlmClientError({
        code: 'INVALID_REQUEST',
        provider: 'anthropic',
        message: 'Anthropic requests require at least one non-system message',
      });
    }

    if (request.responseFormat === 'json') {
      systemParts.push('Respond strictly with valid JSON and no surrounding prose.');
    }

    const body: Record<string, unknown> = {
      model,
      max_tokens: request.maxTokens ?? DEFAULT_ANTHROPIC_MAX_TOKENS,
      messages,
    };
    if (systemParts.length > 0) {
      body.system = systemParts.join('\n\n');
    }
    if (request.temperature !== undefined) {
      body.temperature = request.temperature;
    }
    if (request.stopSequences && request.stopSequences.length > 0) {
      body.stop_sequences = request.stopSequences;
    }

    const { data, latencyMs } = await postJsonWithRetry<AnthropicMessageResponse>({
      provider: 'anthropic',
      url: joinUrl(this.baseUrl, '/messages'),
      headers: {
        ...this.extraHeaders,
        'x-api-key': this.apiKey,
        'anthropic-version': ANTHROPIC_API_VERSION,
      },
      body,
      apiKey: this.apiKey,
      timeoutMs: request.timeoutMs ?? this.timeoutMs,
      maxRetries: this.maxRetries,
      retryBaseDelayMs: this.retryBaseDelayMs,
      signal: request.signal,
      fetchImpl: this.fetchImpl,
    });

    const textParts = (data.content ?? [])
      .filter((block) => block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text as string);

    if (textParts.length === 0) {
      throw new LlmClientError({
        code: 'INVALID_RESPONSE',
        provider: 'anthropic',
        message: 'Anthropic provider returned no text content blocks',
      });
    }

    const promptTokens = data.usage?.input_tokens ?? 0;
    const completionTokens = data.usage?.output_tokens ?? 0;

    return {
      provider: 'anthropic',
      model: data.model ?? model,
      content: textParts.join(''),
      finishReason: mapStopReason(data.stop_reason),
      usage: {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
      },
      latencyMs,
      rawId: data.id,
    };
  }
}
