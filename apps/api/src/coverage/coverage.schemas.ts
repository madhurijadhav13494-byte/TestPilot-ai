import { z } from 'zod';
import { COVERAGE_ADAPTER_IDS } from '../adapters/coverage';

export const ingestCoverageSchema = z.object({
  format: z.enum(COVERAGE_ADAPTER_IDS).optional(),
  formatHint: z.string().trim().max(64).optional(),
  payload: z.string().min(1).max(2_000_000).optional(),
  commitSha: z.string().trim().max(128).optional(),
  branch: z.string().trim().max(255).optional(),
  files: z
    .array(
      z.object({
        filePath: z.string().trim().min(1).max(512),
        linesTotal: z.number().int().min(0),
        linesCovered: z.number().int().min(0),
        uncoveredLines: z.array(z.number().int().min(1)).optional().default([]),
        branchesTotal: z.number().int().min(0).optional().default(0),
        branchesCovered: z.number().int().min(0).optional().default(0),
        uncoveredBranches: z.array(z.number().int().min(1)).optional().default([]),
        functionsTotal: z.number().int().min(0).optional().default(0),
        functionsCovered: z.number().int().min(0).optional().default(0),
        uncoveredFunctions: z.array(z.string().trim().max(255)).optional().default([]),
      }),
    )
    .max(500)
    .optional(),
});

export type IngestCoverageInput = z.infer<typeof ingestCoverageSchema>;
