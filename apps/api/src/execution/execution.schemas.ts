import { z } from 'zod';
import { WORKER_NETWORK_POLICIES } from './orchestrator/orchestrator.schemas';

export const createExecutionSchema = z.object({
  branch: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/^[a-zA-Z0-9._/-]+$/, 'Branch name contains invalid characters')
    .default('main'),
  commitSha: z.string().trim().min(1).max(64).optional(),
  prNumber: z.coerce.number().int().min(1).optional(),
  analysisId: z.string().uuid('analysisId must be a valid UUID').optional(),
  generationId: z.string().uuid('generationId must be a valid UUID').optional(),
  language: z.string().trim().min(1).max(64).optional(),
  framework: z.string().trim().min(1).max(64).optional(),
  testTargets: z.array(z.string().trim().min(1).max(512)).max(200).default([]),
  command: z.array(z.string().trim().min(1).max(256)).max(32).optional(),
  networkPolicy: z.enum(WORKER_NETWORK_POLICIES).default('none'),
  timeoutMs: z.coerce.number().int().min(1000).max(3_600_000).default(300_000),
  resourceLimits: z
    .object({
      memoryMb: z.coerce.number().int().min(64).max(4096).default(512),
      cpus: z.coerce.number().min(0.25).max(8).default(1),
      pidsLimit: z.coerce.number().int().min(16).max(2048).default(128),
    })
    .default({ memoryMb: 512, cpus: 1, pidsLimit: 128 }),
});
