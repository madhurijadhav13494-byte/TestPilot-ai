import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ZodType } from 'zod';
import type { EnvConfig } from '../../common/config/env.schema';
import { SecretsService } from '../../common/config/secrets';
import {
  DEFAULT_LLM_BASE_URLS,
  DEFAULT_LLM_MAX_RETRIES,
  DEFAULT_LLM_MODELS,
  DEFAULT_LLM_TIMEOUT_MS,
  LLM_CLIENT_OPTIONS,
  LLM_PROVIDERS,
  LlmClientError,
  type LlmClientStatus,
  type LlmCompletionRequest,
  type LlmCompletionResponse,
  type LlmProviderConfig,
  type LlmProviderName,
  type LlmTokenUsage,
  type LlmUsageBucket,
  type LlmUsageSummary,
} from './llm-client.types';
import { createLlmProviderAdapter } from './providers';

function emptyBucket(): LlmUsageBucket {
  return {
    requests: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
  };
}

function addToBucket(bucket: LlmUsageBucket, usage: LlmTokenUsage): void {
  bucket.requests += 1;
  bucket.promptTokens += usage.promptTokens;
  bucket.completionTokens += usage.completionTokens;
  bucket.totalTokens += usage.totalTokens;
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

function isSupportedProvider(value: unknown): value is LlmProviderName {
  return typeof value === 'string' && (LLM_PROVIDERS as readonly string[]).includes(value);
}

function validateCompletionRequest(request: LlmCompletionRequest): void {
  if (!request || !Array.isArray(request.messages) || request.messages.length === 0) {
    throw new LlmClientError({
      code: 'INVALID_REQUEST',
      message: 'LLM completion request must include at least one message',
    });
  }
  for (const message of request.messages) {
    if (
      !message ||
      (message.role !== 'system' && message.role !== 'user' && message.role !== 'assistant') ||
      typeof message.content !== 'string' ||
      message.content.trim().length === 0
    ) {
      throw new LlmClientError({
        code: 'INVALID_REQUEST',
        message: 'Each LLM message must have a valid role and non-empty string content',
      });
    }
  }
  if (
    request.temperature !== undefined &&
    (!Number.isFinite(request.temperature) || request.temperature < 0 || request.temperature > 2)
  ) {
    throw new LlmClientError({
      code: 'INVALID_REQUEST',
      message: 'LLM temperature must be a finite number between 0 and 2',
    });
  }
  if (
    request.maxTokens !== undefined &&
    (!Number.isInteger(request.maxTokens) || request.maxTokens <= 0)
  ) {
    throw new LlmClientError({
      code: 'INVALID_REQUEST',
      message: 'LLM maxTokens must be a positive integer',
    });
  }
  if (
    request.timeoutMs !== undefined &&
    (!Number.isInteger(request.timeoutMs) || request.timeoutMs <= 0)
  ) {
    throw new LlmClientError({
      code: 'INVALID_REQUEST',
      message: 'LLM timeoutMs must be a positive integer',
    });
  }
}

@Injectable()
export class LlmClientService {
  private readonly defaultOptions: Partial<LlmProviderConfig>;
  private totalUsage: LlmUsageBucket = emptyBucket();
  private providerUsage = new Map<LlmProviderName, LlmUsageBucket>();
  private orgUsage = new Map<string, LlmUsageBucket>();
  private orgProviderUsage = new Map<string, Map<LlmProviderName, LlmUsageBucket>>();

  constructor(
    @Optional() private readonly config?: ConfigService<EnvConfig, true>,
    @Optional() private readonly secrets?: SecretsService,
    @Optional() @Inject(LLM_CLIENT_OPTIONS) options?: Partial<LlmProviderConfig>,
  ) {
    this.defaultOptions = options ?? {};
  }

  private readEnvProvider(): string | undefined {
    return this.defaultOptions.provider ?? this.config?.get('LLM_PROVIDER', { infer: true });
  }

  private readEnvApiKey(): string | undefined {
    const raw =
      this.defaultOptions.apiKey ??
      this.secrets?.getOptionalSecret('LLM_API_KEY') ??
      this.config?.get('LLM_API_KEY', { infer: true });
    return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
  }

  private readEnvBaseUrl(): string | undefined {
    const raw = this.defaultOptions.baseUrl ?? this.config?.get('LLM_BASE_URL', { infer: true });
    return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
  }

  private readEnvModel(): string | undefined {
    const raw = this.defaultOptions.model ?? this.config?.get('LLM_MODEL', { infer: true });
    return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
  }

  private readEnvTimeoutMs(): number {
    return (
      this.defaultOptions.timeoutMs ??
      this.config?.get('LLM_TIMEOUT_MS', { infer: true }) ??
      DEFAULT_LLM_TIMEOUT_MS
    );
  }

  private readEnvMaxRetries(): number {
    return (
      this.defaultOptions.maxRetries ??
      this.config?.get('LLM_MAX_RETRIES', { infer: true }) ??
      DEFAULT_LLM_MAX_RETRIES
    );
  }

  private resolveConfig(override?: Partial<LlmProviderConfig>): LlmProviderConfig {
    const providerRaw = override?.provider ?? this.readEnvProvider();
    if (!providerRaw) {
      throw new LlmClientError({
        code: 'NOT_CONFIGURED',
        message: 'LLM provider is not configured (set LLM_PROVIDER)',
      });
    }
    if (!isSupportedProvider(providerRaw)) {
      throw new LlmClientError({
        code: 'UNSUPPORTED_PROVIDER',
        message: `Unsupported LLM provider: "${String(providerRaw)}"`,
      });
    }

    const apiKey = (override?.apiKey ?? this.readEnvApiKey())?.trim() || undefined;
    const baseUrl = (override?.baseUrl ?? this.readEnvBaseUrl())?.trim() || undefined;
    const model =
      (override?.model ?? this.readEnvModel())?.trim() || DEFAULT_LLM_MODELS[providerRaw];

    return {
      provider: providerRaw,
      apiKey,
      baseUrl,
      model,
      timeoutMs: override?.timeoutMs ?? this.readEnvTimeoutMs(),
      maxRetries: override?.maxRetries ?? this.readEnvMaxRetries(),
      retryBaseDelayMs: override?.retryBaseDelayMs ?? this.defaultOptions.retryBaseDelayMs,
      headers: {
        ...this.defaultOptions.headers,
        ...override?.headers,
      },
      fetchImpl: override?.fetchImpl ?? this.defaultOptions.fetchImpl,
    };
  }

  isConfigured(override?: Partial<LlmProviderConfig>): boolean {
    try {
      const resolved = this.resolveConfig(override);
      if (resolved.provider === 'custom') {
        return Boolean(resolved.baseUrl);
      }
      return Boolean(resolved.apiKey);
    } catch {
      return false;
    }
  }

  getStatus(override?: Partial<LlmProviderConfig>): LlmClientStatus {
    const providerRaw = override?.provider ?? this.readEnvProvider();
    const provider = isSupportedProvider(providerRaw) ? providerRaw : null;
    const apiKey = (override?.apiKey ?? this.readEnvApiKey())?.trim() || undefined;
    const customBaseUrl = (override?.baseUrl ?? this.readEnvBaseUrl())?.trim() || undefined;
    const baseUrl =
      customBaseUrl ??
      (provider && provider !== 'custom' ? DEFAULT_LLM_BASE_URLS[provider] : null);
    const model =
      (override?.model ?? this.readEnvModel())?.trim() ||
      (provider ? DEFAULT_LLM_MODELS[provider] : null);
    const timeoutMs = override?.timeoutMs ?? this.readEnvTimeoutMs();
    const maxRetries = override?.maxRetries ?? this.readEnvMaxRetries();

    const configured =
      provider !== null && (provider === 'custom' ? Boolean(customBaseUrl) : Boolean(apiKey));

    return {
      configured,
      provider,
      model,
      baseUrl,
      hasApiKey: Boolean(apiKey),
      timeoutMs,
      maxRetries,
    };
  }

  async complete(
    request: LlmCompletionRequest,
    overrideConfig?: Partial<LlmProviderConfig>,
  ): Promise<LlmCompletionResponse> {
    validateCompletionRequest(request);
    const resolvedConfig = this.resolveConfig(overrideConfig);
    const adapter = createLlmProviderAdapter(resolvedConfig);
    const response = await adapter.complete(request);
    this.recordUsage(response.provider, response.usage, request.metadata?.organizationId);
    return response;
  }

  async completeJson<T = unknown>(
    request: LlmCompletionRequest,
    schema?: ZodType<T>,
    overrideConfig?: Partial<LlmProviderConfig>,
  ): Promise<{ data: T; response: LlmCompletionResponse }> {
    const response = await this.complete(
      {
        ...request,
        responseFormat: 'json',
      },
      overrideConfig,
    );

    const jsonText = stripJsonCodeFence(response.content);
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch (error) {
      throw new LlmClientError({
        code: 'INVALID_RESPONSE',
        provider: response.provider,
        retryable: false,
        message: `LLM provider "${response.provider}" returned invalid JSON content`,
        cause: error,
      });
    }

    if (schema) {
      const result = schema.safeParse(parsed);
      if (!result.success) {
        const issues = result.error.issues
          .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
          .join('; ');
        throw new LlmClientError({
          code: 'INVALID_RESPONSE',
          provider: response.provider,
          retryable: false,
          message: `LLM JSON response failed schema validation: ${issues}`,
        });
      }
      return { data: result.data, response };
    }

    return { data: parsed as T, response };
  }

  private recordUsage(
    provider: LlmProviderName,
    usage: LlmTokenUsage,
    organizationId?: string,
  ): void {
    addToBucket(this.totalUsage, usage);

    const providerBucket = this.providerUsage.get(provider) ?? emptyBucket();
    addToBucket(providerBucket, usage);
    this.providerUsage.set(provider, providerBucket);

    if (organizationId && organizationId.trim().length > 0) {
      const key = organizationId.trim();
      const orgBucket = this.orgUsage.get(key) ?? emptyBucket();
      addToBucket(orgBucket, usage);
      this.orgUsage.set(key, orgBucket);

      const perProvider = this.orgProviderUsage.get(key) ?? new Map<LlmProviderName, LlmUsageBucket>();
      const orgProviderBucket = perProvider.get(provider) ?? emptyBucket();
      addToBucket(orgProviderBucket, usage);
      perProvider.set(provider, orgProviderBucket);
      this.orgProviderUsage.set(key, perProvider);
    }
  }

  getUsageSummary(organizationId?: string): LlmUsageSummary {
    if (organizationId) {
      const orgKey = organizationId.trim();
      const bucket = this.orgUsage.get(orgKey) ?? emptyBucket();
      const byProvider: Partial<Record<LlmProviderName, LlmUsageBucket>> = {};
      const perProvider = this.orgProviderUsage.get(orgKey);
      if (perProvider) {
        for (const [provider, providerBucket] of perProvider.entries()) {
          byProvider[provider] = { ...providerBucket };
        }
      }
      return {
        totalRequests: bucket.requests,
        promptTokens: bucket.promptTokens,
        completionTokens: bucket.completionTokens,
        totalTokens: bucket.totalTokens,
        byProvider,
        byOrganization: this.orgUsage.has(orgKey) ? { [orgKey]: { ...bucket } } : {},
      };
    }

    const byProvider: Partial<Record<LlmProviderName, LlmUsageBucket>> = {};
    for (const [provider, bucket] of this.providerUsage.entries()) {
      byProvider[provider] = { ...bucket };
    }

    const byOrganization: Record<string, LlmUsageBucket> = {};
    for (const [orgId, bucket] of this.orgUsage.entries()) {
      byOrganization[orgId] = { ...bucket };
    }

    return {
      totalRequests: this.totalUsage.requests,
      promptTokens: this.totalUsage.promptTokens,
      completionTokens: this.totalUsage.completionTokens,
      totalTokens: this.totalUsage.totalTokens,
      byProvider,
      byOrganization,
    };
  }

  resetUsage(): void {
    this.totalUsage = emptyBucket();
    this.providerUsage.clear();
    this.orgUsage.clear();
    this.orgProviderUsage.clear();
  }
}

export function createLlmClient(options?: Partial<LlmProviderConfig>): LlmClientService {
  return new LlmClientService(undefined, undefined, options);
}
