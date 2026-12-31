import { z } from 'zod';

export const approveOrRejectTestsSchema = z.object({
  testId: z.string().trim().min(1).max(128).optional(),
  testIds: z.array(z.string().trim().min(1).max(128)).max(100).optional(),
  reason: z.string().trim().max(500).optional(),
  comment: z.string().trim().max(500).optional(),
});

export const saveApprovedTestsSchema = z.object({
  testIds: z.array(z.string().trim().min(1).max(128)).max(100).optional(),
});
