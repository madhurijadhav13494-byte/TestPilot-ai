import { z } from 'zod';

const limitsSchema = z
  .object({
    virtualUsers: z.number().finite().min(1).max(500).optional(),
    spawnRate: z.number().finite().min(1).max(100).optional(),
    durationSeconds: z.number().finite().min(1).max(300).optional(),
    timeoutSeconds: z.number().finite().min(1).max(360).optional(),
    maxMemoryMb: z.number().finite().min(128).max(2048).optional(),
    maxCpus: z.number().finite().min(0.25).max(4).optional(),
    maxRequestsPerSecond: z.number().finite().min(1).max(2000).optional(),
  })
  .optional();

const metricsInputSchema = z
  .object({
    responseTimesMs: z.array(z.number().finite().min(0)).max(10000).optional(),
    totalRequests: z.number().finite().min(0).optional(),
    failedRequests: z.number().finite().min(0).optional(),
    durationSeconds: z.number().finite().min(1).optional(),
    concurrency: z.number().finite().min(1).optional(),
    peakConcurrency: z.number().finite().min(1).optional(),
    cpuPercent: z.number().finite().min(0).max(100).optional(),
    memoryMb: z.number().finite().min(0).optional(),
    peakMemoryMb: z.number().finite().min(0).optional(),
    networkInKb: z.number().finite().min(0).optional(),
    networkOutKb: z.number().finite().min(0).optional(),
  })
  .optional();

const thresholdsSchema = z
  .object({
    p95LatencyMs: z.number().finite().min(1).max(60000).optional(),
    errorRatePercent: z.number().finite().min(0).max(100).optional(),
    regressionPercent: z.number().finite().min(1).max(500).optional(),
  })
  .optional();

export const createPerformanceRunSchema = z.object({
  tool: z.enum(['k6', 'locust']).default('k6'),
  scenarioName: z.string().trim().min(1).max(255).default('Default load test'),
  targetUrl: z
    .string()
    .trim()
    .url('targetUrl must be a valid URL')
    .refine(
      (value) => value.startsWith('http://') || value.startsWith('https://'),
      'targetUrl must use http:// or https://',
    )
    .optional(),
  scriptPath: z.string().trim().max(512).optional(),
  branch: z.string().trim().min(1).max(255).default('main'),
  commitSha: z.string().trim().max(128).optional(),
  baselineRunId: z.string().uuid().optional(),
  limits: limitsSchema,
  metrics: metricsInputSchema,
  thresholds: thresholdsSchema,
});

export const comparePerformanceRunsSchema = z.object({
  baselineRunId: z.string().uuid('baselineRunId must be a valid UUID'),
  candidateRunId: z.string().uuid('candidateRunId must be a valid UUID'),
  thresholds: thresholdsSchema,
});

export const performanceThresholdsQuerySchema = z.object({
  p95LatencyMs: z.coerce.number().finite().min(1).max(60000).optional(),
  errorRatePercent: z.coerce.number().finite().min(0).max(100).optional(),
  regressionPercent: z.coerce.number().finite().min(1).max(500).optional(),
});
