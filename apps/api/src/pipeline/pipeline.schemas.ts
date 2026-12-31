import { z } from 'zod';

const fileInputSchema = z.object({
  path: z.string().trim().min(1).max(512),
  content: z.string().max(200_000),
});

export const pipelineEnvironmentSchema = z.enum([
  'local',
  'dev',
  'staging',
  'ci',
  'production',
]);

export const triggerPipelineSchema = z.object({
  repositoryId: z.string().uuid('repositoryId must be a valid UUID').optional(),
  branch: z.string().trim().min(1).max(255).optional(),
  baseRef: z.string().trim().min(1).max(255).optional(),
  commitSha: z
    .string()
    .trim()
    .min(7, 'commitSha must be at least 7 characters')
    .max(64, 'commitSha must be 64 characters or fewer')
    .regex(/^[a-fA-F0-9]+$/, 'commitSha must be a valid hex commit SHA')
    .optional(),
  prNumber: z.coerce.number().int().min(1).optional(),
  eventType: z.enum(['push', 'pull_request', 'manual', 'ci_trigger']).default('ci_trigger'),
  environment: pipelineEnvironmentSchema.default('ci'),
  targetUrl: z.string().trim().max(1024).optional(),
  authorized: z.boolean().default(false),
  destructiveTestingRequested: z.boolean().default(false),
  allowedHosts: z.array(z.string().trim().min(1).max(255)).max(50).optional(),
  changedFiles: z.array(z.string().trim().min(1).max(512)).max(200).optional(),
  files: z.array(fileInputSchema).max(50).optional(),
  mode: z.enum(['smart', 'full']).default('smart'),
});

export const listPipelineRunsQuerySchema = z.object({
  prNumber: z.coerce.number().int().min(1).optional(),
  status: z.enum(['queued', 'running', 'completed', 'failed', 'blocked']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
