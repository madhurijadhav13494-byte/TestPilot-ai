import { z } from 'zod';

const forbidAutoMerge = z
  .boolean()
  .optional()
  .refine((val) => val !== true, {
    message: 'Auto-merge is prohibited: repair patches must never be auto-merged without explicit human review',
  });

export const createRepairSchema = z.object({
  testName: z.string().trim().min(1).max(512).optional(),
  filePath: z.string().trim().max(512).optional(),
  sourceContent: z.string().max(200_000).optional(),
  testContent: z.string().max(200_000).optional(),
  errorMessage: z.string().max(10_000).optional(),
  stackTrace: z.string().max(50_000).optional(),
  logs: z.array(z.string().max(4000)).max(200).optional(),
  autoMerge: forbidAutoMerge,
});

export const approveRepairSchema = z.object({
  note: z.string().trim().max(1000).optional(),
  relevantTests: z.array(z.string().trim().min(1).max(512)).max(100).optional(),
  autoMerge: forbidAutoMerge,
});

export const rejectRepairSchema = z.object({
  note: z.string().trim().max(1000).optional(),
  autoMerge: forbidAutoMerge,
});

export type CreateRepairInput = z.infer<typeof createRepairSchema>;
export type ApproveRepairInput = z.infer<typeof approveRepairSchema>;
export type RejectRepairInput = z.infer<typeof rejectRepairSchema>;
