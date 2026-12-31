import { z } from 'zod';
import { TEST_CATEGORIES } from './generation.types';

export const createTestGenerationSchema = z.object({
  analysisId: z.string().uuid('analysisId must be a valid UUID').optional(),
  categories: z
    .array(z.enum(TEST_CATEGORIES))
    .min(1, 'At least one test category is required')
    .max(TEST_CATEGORIES.length)
    .default([...TEST_CATEGORIES]),
  framework: z.enum(['vitest', 'jest', 'pytest', 'go-test', 'playwright']).optional(),
  targetFiles: z.array(z.string().trim().min(1).max(512)).max(50).optional(),
  requirements: z.array(z.string().trim().min(1).max(500)).max(50).optional(),
});

export const reviewTestGenerationSchema = z.object({
  status: z.enum(['approved', 'rejected']),
  testId: z.string().trim().min(1).max(128).optional(),
});
