import { z } from 'zod';

export const CODE_NODE_TYPES = [
  'file',
  'module',
  'function',
  'class',
  'endpoint',
  'model',
  'test',
] as const;

export const runAnalysisSchema = z.object({
  branch: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/^[a-zA-Z0-9._/-]+$/, 'Branch name contains invalid characters')
    .default('main'),
  commitSha: z.string().trim().min(1).max(64).optional(),
  files: z
    .array(
      z.object({
        path: z.string().trim().min(1).max(512),
        content: z.string().max(200_000),
      }),
    )
    .max(200)
    .optional(),
});

export const graphSearchQuerySchema = z.object({
  q: z.string().trim().max(255).default(''),
  nodeType: z.enum(CODE_NODE_TYPES).optional(),
  language: z.string().trim().min(1).max(64).optional(),
  analysisId: z.string().uuid('analysisId must be a valid UUID').optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const impactAnalysisSchema = z.object({
  changedFiles: z.array(z.string().trim().min(1).max(512)).max(500).optional(),
  baseRef: z.string().trim().min(1).max(255).optional(),
  headRef: z.string().trim().min(1).max(255).optional(),
  prNumber: z.coerce.number().int().min(1).optional(),
  analysisId: z.string().uuid('analysisId must be a valid UUID').optional(),
});
