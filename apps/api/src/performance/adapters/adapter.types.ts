export type PerformanceTool = 'k6' | 'locust';

export interface PerformanceLimits {
  virtualUsers: number;
  spawnRate: number;
  durationSeconds: number;
  timeoutSeconds: number;
  maxMemoryMb: number;
  maxCpus: number;
  maxRequestsPerSecond: number;
}

export interface PerformanceAdapterRequest {
  tool: PerformanceTool;
  targetUrl: string;
  scenarioName: string;
  scriptPath?: string;
  limits: PerformanceLimits;
}

export interface PerformanceAdapterPlan {
  tool: PerformanceTool;
  environment: string;
  isolated: true;
  command: string[];
  env: Record<string, string>;
  limits: PerformanceLimits;
  resourceFlags: string[];
  summary: string;
}

export interface PerformanceAdapter {
  readonly tool: PerformanceTool;
  readonly environment: string;
  buildExecutionPlan(request: PerformanceAdapterRequest): PerformanceAdapterPlan;
}

export const HARD_MAX_LIMITS: Readonly<PerformanceLimits> = {
  virtualUsers: 500,
  spawnRate: 100,
  durationSeconds: 300,
  timeoutSeconds: 360,
  maxMemoryMb: 2048,
  maxCpus: 4,
  maxRequestsPerSecond: 2000,
};

export const DEFAULT_PERFORMANCE_LIMITS: Readonly<PerformanceLimits> = {
  virtualUsers: 10,
  spawnRate: 2,
  durationSeconds: 30,
  timeoutSeconds: 60,
  maxMemoryMb: 512,
  maxCpus: 1,
  maxRequestsPerSecond: 100,
};

export function clampPerformanceLimits(
  input: Partial<PerformanceLimits> = {},
): PerformanceLimits {
  const clamp = (value: number | undefined, fallback: number, min: number, max: number) => {
    const candidate = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
    return Math.min(max, Math.max(min, candidate));
  };

  const durationSeconds = Math.round(
    clamp(input.durationSeconds, DEFAULT_PERFORMANCE_LIMITS.durationSeconds, 1, HARD_MAX_LIMITS.durationSeconds),
  );
  const timeoutSeconds = Math.round(
    clamp(
      input.timeoutSeconds,
      Math.max(DEFAULT_PERFORMANCE_LIMITS.timeoutSeconds, durationSeconds + 15),
      durationSeconds,
      HARD_MAX_LIMITS.timeoutSeconds,
    ),
  );

  return {
    virtualUsers: Math.round(
      clamp(input.virtualUsers, DEFAULT_PERFORMANCE_LIMITS.virtualUsers, 1, HARD_MAX_LIMITS.virtualUsers),
    ),
    spawnRate: Math.round(
      clamp(input.spawnRate, DEFAULT_PERFORMANCE_LIMITS.spawnRate, 1, HARD_MAX_LIMITS.spawnRate),
    ),
    durationSeconds,
    timeoutSeconds,
    maxMemoryMb: Math.round(
      clamp(input.maxMemoryMb, DEFAULT_PERFORMANCE_LIMITS.maxMemoryMb, 128, HARD_MAX_LIMITS.maxMemoryMb),
    ),
    maxCpus: Number(
      clamp(input.maxCpus, DEFAULT_PERFORMANCE_LIMITS.maxCpus, 0.25, HARD_MAX_LIMITS.maxCpus).toFixed(2),
    ),
    maxRequestsPerSecond: Math.round(
      clamp(
        input.maxRequestsPerSecond,
        DEFAULT_PERFORMANCE_LIMITS.maxRequestsPerSecond,
        1,
        HARD_MAX_LIMITS.maxRequestsPerSecond,
      ),
    ),
  };
}
