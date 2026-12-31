import { z } from 'zod';
import { EXECUTION_ARTIFACT_TYPES, EXECUTION_STATUSES } from '../execution.types';

export const stackTraceSchema = z.object({
  testName: z.string().trim().min(1).max(512).default('unknown'),
  message: z.string().trim().min(1).max(4000),
  file: z.string().trim().min(1).max(512).nullable().optional(),
  line: z.coerce.number().int().min(1).nullable().optional(),
  column: z.coerce.number().int().min(1).nullable().optional(),
  raw: z.string().max(32_000),
});

export const testCaseResultSchema = z.object({
  name: z.string().trim().min(1).max(512),
  file: z.string().trim().min(1).max(512).nullable().optional(),
  status: z.enum(['passed', 'failed', 'skipped', 'error']),
  durationMs: z.coerce.number().int().min(0).default(0),
  errorMessage: z.string().max(4000).nullable().optional(),
  stackTrace: z.string().max(32_000).nullable().optional(),
});

export const workerArtifactInputSchema = z.object({
  name: z.string().trim().min(1).max(255),
  artifactType: z.enum(EXECUTION_ARTIFACT_TYPES).default('other'),
  mimeType: z.string().trim().min(1).max(128).optional(),
  content: z.string().max(512_000),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const submitWorkerResultsSchema = z.object({
  workerId: z.string().trim().min(1).max(255).optional(),
  status: z.enum(EXECUTION_STATUSES),
  exitCode: z.coerce.number().int().min(-255).max(255).nullable().optional(),
  summary: z
    .object({
      total: z.coerce.number().int().min(0).default(0),
      passed: z.coerce.number().int().min(0).default(0),
      failed: z.coerce.number().int().min(0).default(0),
      skipped: z.coerce.number().int().min(0).default(0),
      durationMs: z.coerce.number().int().min(0).default(0),
      coveragePercent: z.coerce.number().min(0).max(100).nullable().optional(),
    })
    .optional(),
  testResults: z.array(testCaseResultSchema).max(2000).default([]),
  logs: z.array(z.string().max(16_000)).max(5000).default([]),
  stackTraces: z.array(stackTraceSchema).max(500).default([]),
  artifacts: z.array(workerArtifactInputSchema).max(50).default([]),
  error: z.string().max(8000).nullable().optional(),
  startedAt: z.string().datetime().optional(),
  finishedAt: z.string().datetime().optional(),
});

export type SubmitWorkerResultsInput = z.infer<typeof submitWorkerResultsSchema>;
