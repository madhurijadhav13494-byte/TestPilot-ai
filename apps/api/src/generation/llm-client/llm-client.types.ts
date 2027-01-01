export const LLM_PROVIDERS = ['openai', 'anthropic', 'google', 'custom'] as const;

export type LlmProviderName = (typeof LLM_PROVIDERS)[number];

export const LLM_CLIENT_OPTIONS = Symbol('LLM_CLIENT_OPTIONS');

export const DEFAULT_LLM_MODELS: Readonly<Record<LlmProviderName, string>> = {
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-sonnet-latest',
  google: 'gemini-2.0-flash',
  custom: 'default',
};

export const DEFAULT_LLM_BASE_URLS: Readonly<Record<Exclude<LlmProviderName, 'custom'>, string>> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta',
};

export const DEFAULT_LLM_TIMEOUT_MS = 30_000;
export const DEFAULT_LLM_MAX_RETRIES = 2;
export const DEFAULT_ANTHROPIC_MAX_TOKENS = 4096;

export type LlmRole = 'system' | 'user' | 'assistant';

export interface LlmMessage {
  role: LlmRole;
  content: string;
}

export interface LlmRequestMetadata {
  organizationId?: string;
  repositoryId?: string;
  purpose?: string;
  requestId?: string;
}

export interface LlmCompletionRequest {
  messages: LlmMessage[];
  systemPrompt?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  stopSequences?: string[];
  responseFormat?: 'text' | 'json';
  timeoutMs?: number;
  signal?: AbortSignal;
  metadata?: LlmRequestMetadata;
}

export type LlmFinishReason = 'stop' | 'length' | 'content_filter' | 'unknown';

export interface LlmTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface LlmCompletionResponse {
  provider: LlmProviderName;
  model: string;
  content: string;
  finishReason: LlmFinishReason;
  usage: LlmTokenUsage;
  latencyMs: number;
  rawId?: string;
}

export interface LlmProviderConfig {
  provider: LlmProviderName;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
}

export interface LlmProviderAdapter {
  readonly provider: LlmProviderName;
  readonly defaultModel: string;
  complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse>;
}

export type LlmClientErrorCode =
  | 'NOT_CONFIGURED'
  | 'UNSUPPORTED_PROVIDER'
  | 'INVALID_REQUEST'
  | 'AUTHENTICATION_ERROR'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'PROVIDER_ERROR'
  | 'INVALID_RESPONSE';

export interface LlmClientErrorOptions {
  code: LlmClientErrorCode;
  message: string;
  provider?: LlmProviderName;
  statusCode?: number;
  retryable?: boolean;
  cause?: unknown;
}

export class LlmClientError extends Error {
  readonly code: LlmClientErrorCode;
  readonly provider?: LlmProviderName;
  readonly statusCode?: number;
  readonly retryable: boolean;

  constructor(options: LlmClientErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'LlmClientError';
    this.code = options.code;
    this.provider = options.provider;
    this.statusCode = options.statusCode;
    this.retryable = options.retryable ?? false;
  }
}

export interface LlmClientStatus {
  configured: boolean;
  provider: LlmProviderName | null;
  model: string | null;
  baseUrl: string | null;
  hasApiKey: boolean;
  timeoutMs: number;
  maxRetries: number;
}

export interface LlmUsageBucket {
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface LlmUsageSummary {
  totalRequests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  byProvider: Partial<Record<LlmProviderName, LlmUsageBucket>>;
  byOrganization: Record<string, LlmUsageBucket>;
}
