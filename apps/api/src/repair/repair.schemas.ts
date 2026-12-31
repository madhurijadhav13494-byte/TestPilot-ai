import { z } from 'zod';

export const createRepairSchema = z.object({
  testName: z.string().trim().min(1).max(512).optional(),
  filePath: z.string().trim().max(512).optional(),
  sourceContent: z.string().max(200_000).optional(),
  testContent: z.string().max(200_000).optional(),
  errorMessage: z.string().max(10_000).optional(),
  stackTrace: z.string().max(50_000).optional(),
  logs: z.array(z.string().max(4000)).max(200).optional(),
});

export const approveRepairSchema = z.object({
  note: z.string().trim().max(1000).optional(),
});

export type CreateRepairInput = z.infer<typeof createRepairSchema>;
export type ApproveRepairInput = z.infer<typeof approveRepairSchema>;
