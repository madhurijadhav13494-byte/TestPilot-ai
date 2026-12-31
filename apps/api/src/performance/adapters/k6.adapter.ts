import {
  clampPerformanceLimits,
  type PerformanceAdapter,
  type PerformanceAdapterPlan,
  type PerformanceAdapterRequest,
} from './adapter.types';

export class K6PerformanceAdapter implements PerformanceAdapter {
  readonly tool = 'k6' as const;
  readonly environment = 'controlled-k6-sandbox';

  buildExecutionPlan(request: PerformanceAdapterRequest): PerformanceAdapterPlan {
    const limits = clampPerformanceLimits(request.limits);
    const scriptPath = request.scriptPath?.trim() || 'performance/load-test.js';
    const command = [
      'k6',
      'run',
      '--vus',
      String(limits.virtualUsers),
      '--duration',
      `${limits.durationSeconds}s`,
      '--summary-export',
      'k6-summary.json',
      '--no-color',
      scriptPath,
    ];
    const resourceFlags = [
      `--memory=${limits.maxMemoryMb}m`,
      `--cpus=${limits.maxCpus}`,
      '--pids-limit=128',
      '--read-only',
      `--stop-timeout=${limits.timeoutSeconds}`,
    ];
    return {
      tool: this.tool,
      environment: this.environment,
      isolated: true,
      command,
      resourceFlags,
      env: {
        K6_TARGET_URL: request.targetUrl,
        K6_SCENARIO: request.scenarioName,
        K6_MAX_RPS: String(limits.maxRequestsPerSecond),
        K6_NO_USAGE_REPORT: 'true',
      },
      limits,
      summary: `k6 controlled run: ${limits.virtualUsers} VUs for ${limits.durationSeconds}s (max ${limits.maxRequestsPerSecond} req/s, ${limits.maxMemoryMb}MB RAM, ${limits.maxCpus} CPU).`,
    };
  }
}
