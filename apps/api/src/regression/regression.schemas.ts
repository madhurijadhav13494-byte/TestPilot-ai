import { z } from 'zod';

const manualCandidateSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  target: z.string().trim().min(1).max(512),
  name: z.string().trim().min(1).max(255).optional(),
  category: z.string().trim().min(1).max(64).optional(),
  sourceFile: z.string().trim().min(1).max(512).optional(),
  tags: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  previouslyFailed: z.boolean().optional(),
});

export const createRegressionSelectionSchema = z.object({
  mode: z.enum(['smart', 'full']).default('smart'),
  baseRef: z.string().trim().min(1).max(255).optional(),
  headRef: z.string().trim().min(1).max(255).optional(),
  changedFiles: z.array(z.string().trim().min(1).max(512)).max(200).optional(),
  candidateTests: z.array(manualCandidateSchema).max(200).optional(),
  maxDepth: z.number().int().min(1).max(8).optional(),
  maxResults: z.number().int().min(1).max(200).optional(),
  includeSavedTests: z.boolean().default(true),
  includeGeneratedTests: z.boolean().default(true),
});
