import { z } from 'zod';
import {
  ISSUE_KINDS,
  ISSUE_SEVERITIES,
  ISSUE_SOURCES,
  ISSUE_STATUSES,
} from './issues.types';

export const runFailureAnalysisSchema = z.object({
  sourceFiles: z
    .array(
      z.object({
        path: z.string().trim().min(1).max(512),
        content: z.string().max(100_000),
      }),
    )
    .max(50)
    .optional(),
  dependencies: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        version: z.string().trim().min(1).max(100),
        ecosystem: z.string().trim().max(40).optional(),
        filePath: z.string().trim().max(512).optional(),
      }),
    )
    .max(200)
    .optional(),
  slowTestThresholdMs: z.number().int().min(100).max(300_000).optional(),
  replaceExisting: z.boolean().optional(),
});

export const listIssuesQuerySchema = z.object({
  severity: z.enum(ISSUE_SEVERITIES).optional(),
  kind: z.enum(ISSUE_KINDS).optional(),
  file: z.string().trim().max(512).optional(),
  source: z.enum(ISSUE_SOURCES).optional(),
  status: z.enum(ISSUE_STATUSES).optional(),
  repositoryId: z.string().uuid().optional(),
  executionId: z.string().uuid().optional(),
});

export const updateIssueStatusSchema = z.object({
  status: z.enum(ISSUE_STATUSES),
});
