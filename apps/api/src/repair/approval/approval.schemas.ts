import { z } from 'zod';

export const createRepairProposalSchema = z.object({
  title: z.string().trim().min(1).max(255),
  filePath: z.string().trim().min(1).max(512),
  branch: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/^[a-zA-Z0-9._/-]+$/, 'Branch name contains invalid characters')
    .default('main'),
  rationale: z.string().trim().max(4000).default(''),
  originalContent: z.string().max(100_000),
  proposedContent: z.string().max(100_000),
  relevantTests: z.array(z.string().trim().min(1).max(512)).max(100).default([]),
  sourceExecutionId: z.string().uuid('sourceExecutionId must be a valid UUID').optional(),
  autoMerge: z
    .boolean()
    .optional()
    .refine((val) => val !== true, {
      message: 'Auto-merge is prohibited: repair patches must always be reviewed by a human',
    }),
});

export const decideRepairProposalSchema = z.object({
  note: z.string().trim().max(2000).optional(),
  relevantTests: z.array(z.string().trim().min(1).max(512)).max(100).optional(),
  language: z.string().trim().min(1).max(64).optional(),
  framework: z.string().trim().min(1).max(64).optional(),
  autoMerge: z
    .boolean()
    .optional()
    .refine((val) => val !== true, {
      message: 'Auto-merge is prohibited: repair patches must never be auto-merged',
    }),
});
