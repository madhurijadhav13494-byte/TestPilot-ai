import { z } from 'zod';

const optionalNonEmptyString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().min(1).optional(),
);

const booleanString = (defaultValue: boolean) =>
  z.preprocess((value) => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (normalized === '') return undefined;
      if (normalized === 'true' || normalized === '1') return true;
      if (normalized === 'false' || normalized === '0') return false;
    }
    return value;
  }, z.boolean().default(defaultValue));

const urlWithProtocols = (protocols: string[], label: string) =>
  z
    .string()
    .min(1, `${label} is required`)
    .refine(
      (raw) => {
        try {
          const parsed = new URL(raw);
          return protocols.includes(parsed.protocol);
        } catch {
          return false;
        }
      },
      { message: `${label} must be a valid URL using protocol ${protocols.join(' or ')}` },
    );

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  API_PREFIX: z
    .string()
    .trim()
    .min(1)
    .default('api/v1')
    .transform((prefix) => prefix.replace(/^\/+|\/+$/g, '')),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  CORS_ORIGIN: z.string().trim().min(1).default('http://localhost:5173'),
  DATABASE_URL: urlWithProtocols(['postgres:', 'postgresql:'], 'DATABASE_URL'),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DATABASE_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(500).max(60000).default(5000),
  DATABASE_RUN_MIGRATIONS: booleanString(true),
  DATABASE_MIGRATIONS_DIR: optionalNonEmptyString,
  REDIS_URL: urlWithProtocols(['redis:', 'rediss:'], 'REDIS_URL'),
  REDIS_HEALTH_TIMEOUT_MS: z.coerce.number().int().min(100).max(30000).default(2000),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters long'),
  DATA_ENCRYPTION_KEY: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().min(32, 'DATA_ENCRYPTION_KEY must be at least 32 characters long').optional(),
  ),
  GITHUB_CLIENT_ID: optionalNonEmptyString,
  GITHUB_CLIENT_SECRET: optionalNonEmptyString,
  GITHUB_APP_ID: optionalNonEmptyString,
  GITHUB_APP_SLUG: optionalNonEmptyString,
  GITHUB_WEBHOOK_SECRET: optionalNonEmptyString,
  GITHUB_TOKEN: optionalNonEmptyString,
  GITHUB_API_URL: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    urlWithProtocols(['http:', 'https:'], 'GITHUB_API_URL').default('https://api.github.com'),
  ),
  LLM_PROVIDER: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.enum(['openai', 'anthropic', 'google', 'custom']).optional(),
  ),
  LLM_API_KEY: optionalNonEmptyString,
  LLM_MODEL: optionalNonEmptyString,
  LLM_BASE_URL: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    urlWithProtocols(['http:', 'https:'], 'LLM_BASE_URL').optional(),
  ),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300000).default(30000),
  LLM_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  WORKER_TIMEOUT_MS: z.coerce.number().int().min(1000).max(3600000).default(300000),
  WORKER_MEMORY_MB: z.coerce.number().int().min(64).max(16384).default(512),
  WORKER_MAX_CONCURRENT_CONTAINERS: z.coerce.number().int().min(1).max(1000).default(50),
  INTERNAL_WORKER_TOKEN: optionalNonEmptyString,
  ARTIFACTS_DIR: z.string().trim().min(1).default('./artifacts'),
  BACKUP_DIR: z.string().trim().min(1).default('./backups'),
  BACKUP_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(14),
  BACKUP_SCHEDULE_INTERVAL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  BACKUP_RTO_HOURS: z.coerce.number().min(0.1).max(72).default(4),
  BACKUP_RPO_HOURS: z.coerce.number().min(0.1).max(168).default(24),
  BACKUP_SCRIPT_PATH: optionalNonEmptyString,
  BACKUP_RUNBOOK_PATH: optionalNonEmptyString,
  DEPLOY_WORKFLOW_PATH: optionalNonEmptyString,
  TELEMETRY_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(90),
  ALERT_WEBHOOK_URL: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    urlWithProtocols(['http:', 'https:'], 'ALERT_WEBHOOK_URL').optional(),
  ),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): EnvConfig {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}
