#!/usr/bin/env node
/**
 * Zero-dependency Node.js load test runner for the TeatPilot AI platform API (T120).
 *
 * Supports both live execution and --dry-run validation so CI/unit tests can verify
 * scenario configuration without starting a server.
 *
 * Examples:
 *   node apps/e2e/load/load-test.mjs --url http://127.0.0.1:3000 --vus 10 --requests 200
 *   node apps/e2e/load/load-test.mjs --dry-run --json
 */
import { performance } from 'node:perf_hooks';

export const DEFAULT_SCENARIO = [
  { name: 'health', method: 'GET', path: '/api/v1/health', expectedStatus: 200 },
  { name: 'health_database', method: 'GET', path: '/api/v1/health/database', expectedStatus: 200 },
  { name: 'health_nfr', method: 'GET', path: '/api/v1/health/nfr', expectedStatus: 200 },
  { name: 'rbac_roles', method: 'GET', path: '/api/v1/rbac/roles', expectedStatus: 200 },
  { name: 'metrics', method: 'GET', path: '/api/v1/metrics', expectedStatus: 200 },
  {
    name: 'dashboard_timing',
    method: 'POST',
    path: '/api/v1/metrics/dashboard-timing',
    expectedStatus: 202,
    body: { loadTimeMs: 140, route: '/dashboard' },
  },
];

function parseArgs(argv) {
  const options = {
    url: (process.env.LOAD_TEST_BASE_URL || process.env.AIDLC_URL_API || 'http://127.0.0.1:3000').replace(
      /\/$/,
      '',
    ),
    vus: 10,
    requests: 120,
    timeoutMs: 5000,
    p95ThresholdMs: 500,
    errorRateThreshold: 0.01,
    dryRun: false,
    json: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      i += 1;
      if (i >= argv.length) {
        throw new Error(`Missing value for ${arg}`);
      }
      return argv[i];
    };

    if (arg === '--url') options.url = next().replace(/\/$/, '');
    else if (arg === '--vus') options.vus = Number(next());
    else if (arg === '--requests') options.requests = Number(next());
    else if (arg === '--timeout-ms') options.timeoutMs = Number(next());
    else if (arg === '--p95-threshold-ms') options.p95ThresholdMs = Number(next());
    else if (arg === '--error-rate-threshold') options.errorRateThreshold = Number(next());
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!Number.isInteger(options.vus) || options.vus < 1 || options.vus > 500) {
    throw new Error('--vus must be an integer between 1 and 500');
  }
  if (!Number.isInteger(options.requests) || options.requests < 1 || options.requests > 100000) {
    throw new Error('--requests must be an integer between 1 and 100000');
  }
  if (!Number.isFinite(options.p95ThresholdMs) || options.p95ThresholdMs <= 0) {
    throw new Error('--p95-threshold-ms must be a positive number');
  }
  if (
    !Number.isFinite(options.errorRateThreshold) ||
    options.errorRateThreshold < 0 ||
    options.errorRateThreshold > 1
  ) {
    throw new Error('--error-rate-threshold must be between 0 and 1');
  }

  return options;
}

export function percentile(sortedValues, pct) {
  if (sortedValues.length === 0) return 0;
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil((pct / 100) * sortedValues.length) - 1),
  );
  return Number(sortedValues[idx].toFixed(2));
}

export function summarizeResults(samples, totalDurationMs, options) {
  const latencies = samples.map((s) => s.durationMs).sort((a, b) => a - b);
  const errors = samples.filter((s) => !s.ok);
  const statusCounts = {};
  const perEndpoint = {};

  for (const sample of samples) {
    const statusKey = String(sample.status ?? 'ERR');
    statusCounts[statusKey] = (statusCounts[statusKey] || 0) + 1;

    if (!perEndpoint[sample.name]) {
      perEndpoint[sample.name] = { count: 0, errors: 0, latencies: [] };
    }
    const bucket = perEndpoint[sample.name];
    bucket.count += 1;
    if (!sample.ok) bucket.errors += 1;
    bucket.latencies.push(sample.durationMs);
  }

  const endpoints = Object.fromEntries(
    Object.entries(perEndpoint).map(([name, bucket]) => {
      const sorted = bucket.latencies.sort((a, b) => a - b);
      const sum = sorted.reduce((acc, v) => acc + v, 0);
      return [
        name,
        {
          count: bucket.count,
          errors: bucket.errors,
          avgMs: Number((sum / sorted.length).toFixed(2)),
          p95Ms: percentile(sorted, 95),
          maxMs: Number(sorted[sorted.length - 1].toFixed(2)),
        },
      ];
    }),
  );

  const totalRequests = samples.length;
  const failedRequests = errors.length;
  const errorRate = totalRequests > 0 ? failedRequests / totalRequests : 0;
  const sumLatency = latencies.reduce((acc, v) => acc + v, 0);
  const p95Ms = percentile(latencies, 95);
  const rps = totalDurationMs > 0 ? (totalRequests / totalDurationMs) * 1000 : 0;

  const checks = {
    p95WithinThreshold: p95Ms <= options.p95ThresholdMs,
    errorRateWithinThreshold: errorRate <= options.errorRateThreshold,
  };

  return {
    baseUrl: options.url,
    vus: options.vus,
    totalRequests,
    failedRequests,
    errorRate: Number(errorRate.toFixed(4)),
    totalDurationMs: Number(totalDurationMs.toFixed(2)),
    rps: Number(rps.toFixed(2)),
    latencyMs: {
      min: latencies.length ? Number(latencies[0].toFixed(2)) : 0,
      avg: latencies.length ? Number((sumLatency / latencies.length).toFixed(2)) : 0,
      p50: percentile(latencies, 50),
      p95: p95Ms,
      p99: percentile(latencies, 99),
      max: latencies.length ? Number(latencies[latencies.length - 1].toFixed(2)) : 0,
    },
    statusCounts,
    endpoints,
    thresholds: {
      p95Ms: options.p95ThresholdMs,
      errorRate: options.errorRateThreshold,
    },
    checks,
    passed: checks.p95WithinThreshold && checks.errorRateWithinThreshold,
  };
}

async function runLoadTest(options) {
  let cursor = 0;
  const samples = [];
  const startedAt = performance.now();

  async function worker() {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= options.requests) return;

      const target = DEFAULT_SCENARIO[index % DEFAULT_SCENARIO.length];
      const url = `${options.url}${target.path}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.timeoutMs);
      const reqStart = performance.now();

      try {
        const response = await fetch(url, {
          method: target.method,
          headers: target.body ? { 'Content-Type': 'application/json' } : undefined,
          body: target.body ? JSON.stringify(target.body) : undefined,
          signal: controller.signal,
        });
        await response.arrayBuffer();
        const durationMs = performance.now() - reqStart;
        samples.push({
          name: target.name,
          status: response.status,
          durationMs,
          ok: response.status === target.expectedStatus,
        });
      } catch (err) {
        const durationMs = performance.now() - reqStart;
        samples.push({
          name: target.name,
          status: null,
          durationMs,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        clearTimeout(timer);
      }
    }
  }

  const workers = Array.from({ length: Math.min(options.vus, options.requests) }, () => worker());
  await Promise.all(workers);

  const totalDurationMs = performance.now() - startedAt;
  return summarizeResults(samples, totalDurationMs, options);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(
      'Usage: node apps/e2e/load/load-test.mjs [--url URL] [--vus N] [--requests N] [--timeout-ms MS] [--p95-threshold-ms MS] [--error-rate-threshold RATE] [--dry-run] [--json]',
    );
    return;
  }

  if (options.dryRun) {
    const plan = {
      mode: 'dry-run',
      baseUrl: options.url,
      vus: options.vus,
      requests: options.requests,
      thresholds: {
        p95Ms: options.p95ThresholdMs,
        errorRate: options.errorRateThreshold,
      },
      endpoints: DEFAULT_SCENARIO.map(({ name, method, path, expectedStatus }) => ({
        name,
        method,
        path,
        expectedStatus,
      })),
    };
    if (options.json) {
      console.log(JSON.stringify(plan, null, 2));
    } else {
      console.log(
        `DRY_RUN: baseUrl=${plan.baseUrl} vus=${plan.vus} requests=${plan.requests} endpoints=${plan.endpoints.length}`,
      );
    }
    return;
  }

  const report = await runLoadTest(options);
  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Load test report for ${report.baseUrl}`);
    console.log(
      `  VUs=${report.vus} Requests=${report.totalRequests} Failed=${report.failedRequests} (${(report.errorRate * 100).toFixed(2)}%) RPS=${report.rps}`,
    );
    console.log(
      `  Latency (ms): min=${report.latencyMs.min} avg=${report.latencyMs.avg} p50=${report.latencyMs.p50} p95=${report.latencyMs.p95} p99=${report.latencyMs.p99} max=${report.latencyMs.max}`,
    );
    console.log(`  Status counts: ${JSON.stringify(report.statusCounts)}`);
    console.log(`  Result: ${report.passed ? 'PASS' : 'FAIL'}`);
  }

  if (!report.passed) {
    process.exitCode = 1;
  }
}

const isCli =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === `file://${process.argv[1]}`;

if (isCli) {
  main().catch((err) => {
    console.error(`LOAD_TEST_ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
