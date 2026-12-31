import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from './env.schema';

export type SecretKey =
  | 'SESSION_SECRET'
  | 'DATABASE_URL'
  | 'REDIS_URL'
  | 'GITHUB_CLIENT_SECRET'
  | 'GITHUB_WEBHOOK_SECRET'
  | 'LLM_API_KEY'
  | 'ALERT_WEBHOOK_URL';

export interface SecretDefinition {
  key: SecretKey;
  required: boolean;
  description: string;
  minLength?: number;
}

export interface SecretMetadataEntry {
  key: SecretKey;
  required: boolean;
  configured: boolean;
  source: 'environment';
  description: string;
  maskedPreview: string | null;
}

export interface SecretsStatusPayload {
  status: 'ok' | 'error';
  source: 'environment';
  loadedCount: number;
  requiredCount: number;
  optionalConfiguredCount: number;
  missingRequired: SecretKey[];
  entries: SecretMetadataEntry[];
}

export const SECRET_DEFINITIONS: readonly SecretDefinition[] = [
  {
    key: 'SESSION_SECRET',
    required: true,
    description: 'HMAC secret used to hash session tokens',
    minLength: 32,
  },
  {
    key: 'DATABASE_URL',
    required: true,
    description: 'PostgreSQL connection string',
  },
  {
    key: 'REDIS_URL',
    required: true,
    description: 'Redis connection string for cache and queues',
  },
  {
    key: 'GITHUB_CLIENT_SECRET',
    required: false,
    description: 'GitHub OAuth application secret',
  },
  {
    key: 'GITHUB_WEBHOOK_SECRET',
    required: false,
    description: 'GitHub webhook signature verification secret',
  },
  {
    key: 'LLM_API_KEY',
    required: false,
    description: 'API key for the configured AI/LLM provider',
  },
  {
    key: 'ALERT_WEBHOOK_URL',
    required: false,
    description: 'Optional webhook endpoint for operational alerts',
  },
] as const;

const SENSITIVE_KEY_PATTERN =
  /(password|passwd|pwd|secret|token|authorization|cookie|set-cookie|api[_-]?key|private[_-]?key|credential|database[_-]?url|redis[_-]?url)/i;

const CONNECTION_URL_CREDENTIALS_PATTERN = /((?:postgres(?:ql)?|rediss?|mysql|mongodb(?:\+srv)?|amqp):\/\/[^:\s/]+:)([^@\s]+)(@)/gi;

export const REDACTED_VALUE = '[REDACTED]';

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key);
}

export function maskSecret(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return '';
  }
  if (trimmed.length <= 8) {
    return '****';
  }
  return `****${trimmed.slice(-4)}`;
}

export function redactString(input: string): string {
  return input.replace(CONNECTION_URL_CREDENTIALS_PATTERN, `$1${REDACTED_VALUE}$3`);
}

export function redactValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'string') {
    return redactString(value);
  }
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
    };
  }
  if (seen.has(value)) {
    return '[Circular]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, seen));
  }

  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveKey(key)) {
      output[key] = entry === undefined || entry === null ? entry : REDACTED_VALUE;
    } else {
      output[key] = redactValue(entry, seen);
    }
  }
  return output;
}

@Injectable()
export class SecretsService {
  constructor(private readonly config: ConfigService<EnvConfig, true>) {}

  private readRaw(key: SecretKey): string | undefined {
    const raw = this.config.get(key, { infer: true });
    if (typeof raw !== 'string') {
      return undefined;
    }
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  hasSecret(key: SecretKey): boolean {
    return this.readRaw(key) !== undefined;
  }

  getOptionalSecret(key: SecretKey): string | undefined {
    return this.readRaw(key);
  }

  getSecret(key: SecretKey): string {
    const definition = SECRET_DEFINITIONS.find((item) => item.key === key);
    const value = this.readRaw(key);

    if (!value) {
      throw new Error(`Missing required secret: ${key}`);
    }
    if (definition?.minLength && value.length < definition.minLength) {
      throw new Error(`Secret ${key} must be at least ${definition.minLength} characters long`);
    }
    return value;
  }

  getMaskedSecret(key: SecretKey): string | null {
    const value = this.readRaw(key);
    return value ? maskSecret(value) : null;
  }

  getStatus(): SecretsStatusPayload {
    const entries: SecretMetadataEntry[] = [];
    const missingRequired: SecretKey[] = [];
    let loadedCount = 0;
    let requiredCount = 0;
    let optionalConfiguredCount = 0;

    for (const def of SECRET_DEFINITIONS) {
      const value = this.readRaw(def.key);
      const validLength = !def.minLength || (value !== undefined && value.length >= def.minLength);
      const configured = value !== undefined && validLength;

      if (def.required) {
        requiredCount += 1;
        if (!configured) {
          missingRequired.push(def.key);
        }
      } else if (configured) {
        optionalConfiguredCount += 1;
      }

      if (configured) {
        loadedCount += 1;
      }

      entries.push({
        key: def.key,
        required: def.required,
        configured,
        source: 'environment',
        description: def.description,
        maskedPreview: value ? maskSecret(value) : null,
      });
    }

    return {
      status: missingRequired.length === 0 ? 'ok' : 'error',
      source: 'environment',
      loadedCount,
      requiredCount,
      optionalConfiguredCount,
      missingRequired,
      entries,
    };
  }
}
