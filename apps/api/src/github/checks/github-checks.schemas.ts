import { z } from 'zod';

export const PR_EXECUTION_STATUSES = [
  'queued',
  'in_progress',
  'completed',
  'failed',
  'timeout',
  'cancelled',
] as const;

export const updateOrgGithubSettingsSchema = z
  .object({
    prStatusChecksEnabled: z.boolean().optional(),
    prCommentsEnabled: z.boolean().optional(),
    checkName: z
      .string()
      .trim()
      .min(2, 'Check name must be at least 2 characters')
      .max(120, 'Check name must be 120 characters or fewer')
      .optional(),
  })
  .refine(
    (data) =>
      data.prStatusChecksEnabled !== undefined ||
      data.prCommentsEnabled !== undefined ||
      data.checkName !== undefined,
    { message: 'Provide at least one setting to update' },
  );

export const publishPrCheckSchema = z.object({
  prNumber: z.coerce.number().int().min(1, 'prNumber must be a positive integer'),
  headSha: z
    .string()
    .trim()
    .min(7, 'headSha must be at least 7 characters')
    .max(64, 'headSha must be 64 characters or fewer')
    .regex(/^[a-fA-F0-9]+$/, 'headSha must be a valid hex commit SHA'),
  branch: z.string().trim().min(1).max(255).optional(),
  workerJobId: z.string().uuid('workerJobId must be a valid UUID').optional(),
  checkName: z.string().trim().min(2).max(120).optional(),
  executionStatus: z.enum(PR_EXECUTION_STATUSES).default('completed'),
  testsPassed: z.coerce.number().int().min(0).default(0),
  testsFailed: z.coerce.number().int().min(0).default(0),
  testsSkipped: z.coerce.number().int().min(0).default(0),
  durationMs: z.coerce.number().int().min(0).default(0),
  coveragePercent: z.coerce.number().min(0).max(100).optional(),
  summary: z.string().trim().max(4000).optional(),
  detailsUrl: z.string().trim().url('detailsUrl must be a valid URL').max(1024).optional(),
});

export const listPrChecksQuerySchema = z.object({
  prNumber: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
