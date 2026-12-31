import { z } from 'zod';

export const WORKER_NETWORK_POLICIES = ['none', 'restricted', 'allowlist'] as const;
export const WORKER_JOB_STATUSES = [
  'queued',
  'running',
  'completed',
  'failed',
  'timeout',
  'cancelled',
] as const;

const SENSITIVE_KEY_PATTERN =
  /(secret|password|passwd|pwd|token|api[_-]?key|private[_-]?key|credential|database_url|redis_url)/i;

export const resourceLimitsSchema = z
  .object({
    memoryMb: z.coerce.number().int().min(64).max(4096).default(512),
    cpus: z.coerce.number().min(0.25).max(4).default(1),
    pidsLimit: z.coerce.number().int().min(16).max(1024).default(128),
  })
  .default({ memoryMb: 512, cpus: 1, pidsLimit: 128 });

export const enqueueWorkerJobSchema = z.object({
  kind: z
    .string()
    .trim()
    .min(2, 'Job kind is required')
    .max(50, 'Job kind must be 50 characters or fewer')
    .regex(/^[a-z0-9._-]+$/i, 'Job kind may only contain letters, numbers, dots, underscores, and hyphens'),
  payload: z.record(z.string(), z.unknown()).default({}),
  resourceLimits: resourceLimitsSchema,
  networkPolicy: z.enum(WORKER_NETWORK_POLICIES).default('none'),
  timeoutMs: z.coerce.number().int().min(1000).max(3600000).default(300000),
  maxAttempts: z.coerce.number().int().min(1).max(5).default(3),
});

export function stripSensitiveKeys(
  record: Record<string, unknown>,
  seen = new WeakSet<object>(),
): Record<string, unknown> {
  if (seen.has(record)) {
    return {};
  }
  seen.add(record);
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      continue;
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      output[key] = stripSensitiveKeys(value as Record<string, unknown>, seen);
    } else {
      output[key] = value;
    }
  }
  return output;
}
