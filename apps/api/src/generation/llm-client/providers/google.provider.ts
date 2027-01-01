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
} from '../llm-client.types';

interface GeminiGenerateContentResponse {
  responseId?: string;
  modelVersion?: string;
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

function mapFinishReason(raw?: string): LlmFinishReason {
  switch (raw) {
    case 'STOP':
      return 'stop';
    case 'MAX_TOKENS':
      return 'length';
    case 'SAFETY':
    case 'RECITATION':
    case 'BLOCKLIST':
    case 'PROHIBITED_CONTENT':
      return 'content_filter';
    default:
      return 'unknown';
  }
}

export class GoogleGeminiProvider implements LlmProviderAdapter {
  readonly provider = 'google' as const;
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
        provider: 'google',
        message: 'LLM_API_KEY is required when LLM_PROVIDER is "google"',
      });
    }
    this.apiKey = apiKey;
    this.defaultModel = config.model?.trim() || DEFAULT_LLM_MODELS.google;
    this.baseUrl = normalizeBaseUrl(
      config.baseUrl?.trim() || DEFAULT_LLM_BASE_URLS.google,
      'google',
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

    const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
    for (const message of request.messages) {
      if (message.role === 'system') {
        systemParts.push(message.content);
      } else {
        contents.push({
          role: message.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: message.content }],
        });
      }
    }

    if (contents.length === 0) {
      throw new LlmClientError({
        code: 'INVALID_REQUEST',
        provider: 'google',
        message: 'Google Gemini requests require at least one non-system message',
      });
    }

    const generationConfig: Record<string, unknown> = {};
    if (request.temperature !== undefined) {
      generationConfig.temperature = request.temperature;
    }
    if (request.maxTokens !== undefined) {
      generationConfig.maxOutputTokens = request.maxTokens;
    }
    if (request.stopSequences && request.stopSequences.length > 0) {
      generationConfig.stopSequences = request.stopSequences;
    }
    if (request.responseFormat === 'json') {
      generationConfig.responseMimeType = 'application/json';
    }

    const body: Record<string, unknown> = {
      contents,
    };
    if (systemParts.length > 0) {
      body.systemInstruction = {
        parts: systemParts.map((text) => ({ text })),
      };
    }
    if (Object.keys(generationConfig).length > 0) {
      body.generationConfig = generationConfig;
    }

    const { data, latencyMs } = await postJsonWithRetry<GeminiGenerateContentResponse>({
      provider: 'google',
      url: joinUrl(this.baseUrl, `/models/${encodeURIComponent(model)}:generateContent`),
      headers: {
        ...this.extraHeaders,
        'x-goog-api-key': this.apiKey,
      },
      body,
      apiKey: this.apiKey,
      timeoutMs: request.timeoutMs ?? this.timeoutMs,
      maxRetries: this.maxRetries,
      retryBaseDelayMs: this.retryBaseDelayMs,
      signal: request.signal,
      fetchImpl: this.fetchImpl,
    });

    const candidate = data.candidates?.[0];
    const textParts = (candidate?.content?.parts ?? [])
      .filter((part) => typeof part.text === 'string')
      .map((part) => part.text as string);

    if (textParts.length === 0) {
      throw new LlmClientError({
        code: 'INVALID_RESPONSE',
        provider: 'google',
        message: 'Google Gemini provider returned no text candidates',
      });
    }

    const promptTokens = data.usageMetadata?.promptTokenCount ?? 0;
    const completionTokens = data.usageMetadata?.candidatesTokenCount ?? 0;
    const totalTokens = data.usageMetadata?.totalTokenCount ?? promptTokens + completionTokens;

    return {
      provider: 'google',
      model: data.modelVersion ?? model,
      content: textParts.join(''),
      finishReason: mapFinishReason(candidate?.finishReason),
      usage: {
        promptTokens,
        completionTokens,
        totalTokens,
      },
      latencyMs,
      rawId: data.responseId,
    };
  }
}
