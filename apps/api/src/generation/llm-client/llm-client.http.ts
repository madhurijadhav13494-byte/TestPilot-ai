import { REDACTED_VALUE, redactString } from '../../common/config/secrets';
import {
  DEFAULT_LLM_MAX_RETRIES,
  DEFAULT_LLM_TIMEOUT_MS,
  LlmClientError,
  type LlmProviderName,
} from './llm-client.types';

const DEFAULT_RETRY_BASE_DELAY_MS = 250;
const MAX_RETRY_DELAY_MS = 4_000;
const MAX_ERROR_BODY_LENGTH = 500;

const COMMON_SECRET_PATTERNS = [
  /Bearer\s+[A-Za-z0-9._-]+/gi,
  /\bsk-[A-Za-z0-9_-]{8,}\b/g,
  /\bAIza[0-9A-Za-z_-]{16,}\b/g,
];

export function redactProviderMessage(raw: string, apiKey?: string): string {
  let sanitized = redactString(raw);
  const trimmedKey = apiKey?.trim();
  if (trimmedKey && trimmedKey.length >= 4) {
    sanitized = sanitized.split(trimmedKey).join(REDACTED_VALUE);
  }
  for (const pattern of COMMON_SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, (match) =>
      match.toLowerCase().startsWith('bearer ') ? `Bearer ${REDACTED_VALUE}` : REDACTED_VALUE,
    );
  }
  return sanitized.length > MAX_ERROR_BODY_LENGTH
    ? `${sanitized.slice(0, MAX_ERROR_BODY_LENGTH)}...`
    : sanitized;
}

export function normalizeBaseUrl(raw: string, provider: LlmProviderName): string {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new LlmClientError({
      code: 'NOT_CONFIGURED',
      provider,
      message: `Invalid LLM base URL for provider "${provider}"`,
    });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new LlmClientError({
      code: 'NOT_CONFIGURED',
      provider,
      message: `LLM base URL for provider "${provider}" must use http or https`,
    });
  }
  return trimmed.replace(/\/+$/, '');
}

export function joinUrl(baseUrl: string, path: string): string {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

function extractErrorMessage(bodyText: string): string {
  const trimmed = bodyText.trim();
  if (!trimmed) {
    return 'Empty error response';
  }
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const nestedError = parsed.error;
    if (typeof nestedError === 'string' && nestedError.trim().length > 0) {
      return nestedError;
    }
    if (
      nestedError &&
      typeof nestedError === 'object' &&
      typeof (nestedError as Record<string, unknown>).message === 'string'
    ) {
      return String((nestedError as Record<string, unknown>).message);
    }
    if (typeof parsed.message === 'string' && parsed.message.trim().length > 0) {
      return parsed.message;
    }
  } catch {
    // Non-JSON error body; fall through to raw text
  }
  return trimmed;
}

export function mapHttpStatusToError(
  status: number,
  bodyText: string,
  provider: LlmProviderName,
  apiKey?: string,
): LlmClientError {
  const detail = redactProviderMessage(extractErrorMessage(bodyText), apiKey);
  if (status === 401 || status === 403) {
    return new LlmClientError({
      code: 'AUTHENTICATION_ERROR',
      provider,
      statusCode: status,
      retryable: false,
      message: `LLM authentication failed for provider "${provider}" (${status}): ${detail}`,
    });
  }
  if (status === 429) {
    return new LlmClientError({
      code: 'RATE_LIMITED',
      provider,
      statusCode: status,
      retryable: true,
      message: `LLM rate limit exceeded for provider "${provider}" (429): ${detail}`,
    });
  }
  if (status === 400 || status === 404 || status === 422) {
    return new LlmClientError({
      code: 'INVALID_REQUEST',
      provider,
      statusCode: status,
      retryable: false,
      message: `LLM rejected request for provider "${provider}" (${status}): ${detail}`,
    });
  }
  const retryable = status === 408 || status >= 500;
  return new LlmClientError({
    code: 'PROVIDER_ERROR',
    provider,
    statusCode: status,
    retryable,
    message: `LLM provider "${provider}" returned HTTP ${status}: ${detail}`,
  });
}

function parseRetryAfterMs(headerValue: string | null): number | undefined {
  if (!headerValue) {
    return undefined;
  }
  const trimmed = headerValue.trim();
  const numericSeconds = Number(trimmed);
  if (Number.isFinite(numericSeconds) && numericSeconds >= 0) {
    return Math.min(numericSeconds * 1000, MAX_RETRY_DELAY_MS);
  }
  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    const delta = parsedDate - Date.now();
    return delta > 0 ? Math.min(delta, MAX_RETRY_DELAY_MS) : 0;
  }
  return undefined;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error('Aborted'));
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

export interface PostJsonOptions {
  provider: LlmProviderName;
  url: string;
  headers: Record<string, string>;
  body: unknown;
  apiKey?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export async function postJsonWithRetry<T>(
  options: PostJsonOptions,
): Promise<{ data: T; latencyMs: number }> {
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS;
  const maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_LLM_MAX_RETRIES);
  const retryBaseDelayMs = Math.max(0, options.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS);
  const startedAt = Date.now();
  const payload = JSON.stringify(options.body);

  let lastError: LlmClientError | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (options.signal?.aborted) {
      throw new LlmClientError({
        code: 'NETWORK_ERROR',
        provider: options.provider,
        retryable: false,
        message: `LLM request aborted for provider "${options.provider}"`,
        cause: options.signal.reason,
      });
    }

    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const onExternalAbort = () => controller.abort(options.signal?.reason);
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });

    let response: Response;
    try {
      response = await fetchFn(options.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...options.headers,
        },
        body: payload,
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timeoutId);
      options.signal?.removeEventListener('abort', onExternalAbort);

      if (timedOut) {
        throw new LlmClientError({
          code: 'TIMEOUT',
          provider: options.provider,
          retryable: false,
          message: `LLM request to provider "${options.provider}" timed out after ${timeoutMs}ms`,
          cause: error,
        });
      }
      if (options.signal?.aborted) {
        throw new LlmClientError({
          code: 'NETWORK_ERROR',
          provider: options.provider,
          retryable: false,
          message: `LLM request aborted for provider "${options.provider}"`,
          cause: error,
        });
      }

      const message = error instanceof Error ? error.message : String(error);
      lastError = new LlmClientError({
        code: 'NETWORK_ERROR',
        provider: options.provider,
        retryable: true,
        message: `Network error calling LLM provider "${options.provider}": ${redactProviderMessage(message, options.apiKey)}`,
        cause: error,
      });

      if (attempt < maxRetries) {
        const delayMs = Math.min(retryBaseDelayMs * 2 ** attempt, MAX_RETRY_DELAY_MS);
        await sleep(delayMs, options.signal);
        continue;
      }
      throw lastError;
    }

    clearTimeout(timeoutId);
    options.signal?.removeEventListener('abort', onExternalAbort);

    if (!response.ok) {
      let bodyText = '';
      try {
        bodyText = await response.text();
      } catch {
        bodyText = '';
      }
      const err = mapHttpStatusToError(response.status, bodyText, options.provider, options.apiKey);
      lastError = err;

      if (err.retryable && attempt < maxRetries) {
        const retryAfter = parseRetryAfterMs(response.headers?.get?.('retry-after') ?? null);
        const delayMs =
          retryAfter ?? Math.min(retryBaseDelayMs * 2 ** attempt, MAX_RETRY_DELAY_MS);
        await sleep(delayMs, options.signal);
        continue;
      }
      throw err;
    }

    let rawText = '';
    try {
      rawText = await response.text();
    } catch (error) {
      throw new LlmClientError({
        code: 'INVALID_RESPONSE',
        provider: options.provider,
        statusCode: response.status,
        retryable: false,
        message: `Failed to read response body from LLM provider "${options.provider}"`,
        cause: error,
      });
    }

    try {
      const data = JSON.parse(rawText) as T;
      return { data, latencyMs: Date.now() - startedAt };
    } catch (error) {
      throw new LlmClientError({
        code: 'INVALID_RESPONSE',
        provider: options.provider,
        statusCode: response.status,
        retryable: false,
        message: `LLM provider "${options.provider}" returned non-JSON response: ${redactProviderMessage(rawText, options.apiKey)}`,
        cause: error,
      });
    }
  }

  throw (
    lastError ??
    new LlmClientError({
      code: 'PROVIDER_ERROR',
      provider: options.provider,
      retryable: false,
      message: `LLM request failed for provider "${options.provider}"`,
    })
  );
}
