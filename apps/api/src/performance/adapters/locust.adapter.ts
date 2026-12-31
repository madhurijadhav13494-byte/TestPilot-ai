import {
  clampPerformanceLimits,
  type PerformanceAdapter,
  type PerformanceAdapterPlan,
  type PerformanceAdapterRequest,
} from './adapter.types';

export class LocustPerformanceAdapter implements PerformanceAdapter {
  readonly tool = 'locust' as const;
  readonly environment = 'controlled-locust-sandbox';

  buildExecutionPlan(request: PerformanceAdapterRequest): PerformanceAdapterPlan {
    const limits = clampPerformanceLimits(request.limits);
    const scriptPath = request.scriptPath?.trim() || 'performance/locustfile.py';
    const command = [
      'locust',
      '-f',
      scriptPath,
      '--headless',
      '--host',
      request.targetUrl,
      '--users',
      String(limits.virtualUsers),
      '--spawn-rate',
      String(limits.spawnRate),
      '--run-time',
      `${limits.durationSeconds}s`,
      '--csv',
      'locust-report',
      '--only-summary',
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
        LOCUST_HOST: request.targetUrl,
        LOCUST_SCENARIO: request.scenarioName,
        LOCUST_MAX_RPS: String(limits.maxRequestsPerSecond),
        LOCUST_SKIP_MONKEY_PATCH: 'false',
      },
      limits,
      summary: `Locust controlled run: ${limits.virtualUsers} users at ${limits.spawnRate}/s for ${limits.durationSeconds}s (max ${limits.maxRequestsPerSecond} req/s, ${limits.maxMemoryMb}MB RAM, ${limits.maxCpus} CPU).`,
    };
  }
}
