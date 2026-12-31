import { z } from 'zod';

const optionalNonEmptyString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().min(1).optional(),
);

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
  REDIS_URL: urlWithProtocols(['redis:', 'rediss:'], 'REDIS_URL'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters long'),
  GITHUB_CLIENT_ID: optionalNonEmptyString,
  GITHUB_CLIENT_SECRET: optionalNonEmptyString,
  GITHUB_WEBHOOK_SECRET: optionalNonEmptyString,
  LLM_PROVIDER: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.enum(['openai', 'anthropic', 'google', 'custom']).optional(),
  ),
  LLM_API_KEY: optionalNonEmptyString,
  WORKER_TIMEOUT_MS: z.coerce.number().int().min(1000).max(3600000).default(300000),
  WORKER_MEMORY_MB: z.coerce.number().int().min(64).max(16384).default(512),
  ARTIFACTS_DIR: z.string().trim().min(1).default('./artifacts'),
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
