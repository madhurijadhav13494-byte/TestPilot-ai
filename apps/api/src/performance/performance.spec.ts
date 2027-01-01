import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import { describe, expect, it } from 'vitest';
import type { DatabaseService } from '../common/database';
import { OrganizationsService } from '../organizations';
import {
  clampPerformanceLimits,
  getPerformanceAdapter,
} from './adapters';
import { computePerformanceMetrics } from './metrics';
import { PerformanceService } from './performance.service';
import { buildPerformanceReport, comparePerformanceMetrics } from './report';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const RUN_BASE = '55555555-5555-4555-8555-555555555501';
const RUN_NEW = '55555555-5555-4555-8555-555555555502';
const USER_ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_VIEWER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

describe('Performance adapters (T109)', () => {
  it('builds isolated k6 and Locust execution plans with clamped resource limits', () => {
    const k6 = getPerformanceAdapter('k6').buildExecutionPlan({
      tool: 'k6',
      targetUrl: 'https://staging.example.com/api',
      scenarioName: 'checkout-load',
      limits: clampPerformanceLimits({ virtualUsers: 9999, durationSeconds: 1000, maxMemoryMb: 8192 }),
    });
    expect(k6.isolated).toBe(true);
    expect(k6.limits.virtualUsers).toBe(500);
    expect(k6.limits.durationSeconds).toBe(300);
    expect(k6.limits.maxMemoryMb).toBe(2048);
    expect(k6.command[0]).toBe('k6');
    expect(k6.resourceFlags).toContain('--read-only');

    const locust = getPerformanceAdapter('locust').buildExecutionPlan({
      tool: 'locust',
      targetUrl: 'https://staging.example.com',
      scenarioName: 'auth-spike',
      limits: clampPerformanceLimits({ virtualUsers: 25, spawnRate: 5, durationSeconds: 60 }),
    });
    expect(locust.tool).toBe('locust');
    expect(locust.command[0]).toBe('locust');
    expect(locust.command).toContain('--headless');
    expect(locust.command).toContain('--spawn-rate');
  });
});

describe('Performance metrics & regression report (T110, T111)', () => {
  it('computes response-time percentiles, throughput, error rate, and resource usage', () => {
    const limits = clampPerformanceLimits({ virtualUsers: 20, durationSeconds: 10, maxMemoryMb: 512 });
    const snapshot = computePerformanceMetrics(
      {
        responseTimesMs: [10, 20, 30, 40, 50, 60, 70, 80, 90, 200],
        totalRequests: 100,
        failedRequests: 2,
        durationSeconds: 10,
        concurrency: 20,
        cpuPercent: 48.5,
        memoryMb: 210,
        networkInKb: 420,
        networkOutKb: 180,
      },
      limits,
    );
    expect(snapshot.responseTime.minMs).toBe(10);
    expect(snapshot.responseTime.p50Ms).toBe(50);
    expect(snapshot.responseTime.p95Ms).toBe(200);
    expect(snapshot.load.throughputRps).toBe(10);
    expect(snapshot.load.errorRatePercent).toBe(2);
    expect(snapshot.resourceUsage.cpuPercent).toBe(48.5);
  });

  it('detects regressions against baseline run', () => {
    const limits = clampPerformanceLimits();
    const baseline = computePerformanceMetrics(
      { responseTimesMs: [50, 60, 70, 80], totalRequests: 200, failedRequests: 0, durationSeconds: 10, memoryMb: 120 },
      limits,
    );
    const current = computePerformanceMetrics(
      { responseTimesMs: [120, 140, 180, 220], totalRequests: 120, failedRequests: 6, durationSeconds: 10, memoryMb: 180 },
      limits,
    );
    const cmp = comparePerformanceMetrics(RUN_BASE, baseline, current);
    expect(cmp.hasRegression).toBe(true);
    expect(cmp.verdict).toBe('regressed');
    expect(cmp.p95Latency.regressed).toBe(true);
    expect(cmp.throughputRps.regressed).toBe(true);

    const report = buildPerformanceReport(current, cmp, { p95LatencyMs: 200, errorRatePercent: 2 });
    expect(report.status).toBe('failed');
    expect(report.breaches.length).toBeGreaterThan(0);
  });

  it('detects CPU regression as well as improved and stable verdicts', () => {
    const limits = clampPerformanceLimits({ virtualUsers: 20, durationSeconds: 10, maxMemoryMb: 512 });
    const base = computePerformanceMetrics(
      { responseTimesMs: [100, 120], totalRequests: 100, failedRequests: 0, durationSeconds: 10, cpuPercent: 20, memoryMb: 120 },
      limits,
    );
    const cpuRegressed = computePerformanceMetrics(
      { responseTimesMs: [100, 120], totalRequests: 100, failedRequests: 0, durationSeconds: 10, cpuPercent: 50, memoryMb: 120 },
      limits,
    );
    const cmpCpu = comparePerformanceMetrics(RUN_BASE, base, cpuRegressed, undefined, RUN_NEW);
    expect(cmpCpu.currentRunId).toBe(RUN_NEW);
    expect(cmpCpu.cpuPercent?.regressed).toBe(true);
    expect(cmpCpu.hasRegression).toBe(true);
    expect(cmpCpu.verdict).toBe('regressed');
    expect(buildPerformanceReport(cpuRegressed, cmpCpu).status).toBe('warning');

    const improved = computePerformanceMetrics(
      { responseTimesMs: [60, 70], totalRequests: 140, failedRequests: 0, durationSeconds: 10, cpuPercent: 18, memoryMb: 110 },
      limits,
    );
    const cmpImproved = comparePerformanceMetrics(RUN_BASE, base, improved);
    expect(cmpImproved.hasRegression).toBe(false);
    expect(cmpImproved.verdict).toBe('improved');
    expect(buildPerformanceReport(improved, cmpImproved).status).toBe('passed');

    const cmpStable = comparePerformanceMetrics(RUN_BASE, base, base);
    expect(cmpStable.hasRegression).toBe(false);
    expect(cmpStable.verdict).toBe('stable');
  });
});

describe('PerformanceService (T112 & TEA-27)', () => {
  it('runs against existing baseline, compares multiple runs, enforces validation, viewer restriction, and cross-tenant isolation', async () => {
    const baselineMetrics = computePerformanceMetrics(
      {
        responseTimesMs: [20, 30, 40],
        totalRequests: 100,
        failedRequests: 0,
        durationSeconds: 10,
        concurrency: 10,
        cpuPercent: 25,
        memoryMb: 100,
      },
      clampPerformanceLimits(),
    );

    const storedRows = new Map<string, Record<string, unknown>>([
      [
        RUN_BASE,
        {
          id: RUN_BASE,
          organization_id: ORG_A,
          repository_id: REPO_A,
          triggered_by: USER_ADMIN_A,
          baseline_run_id: null,
          tool: 'k6',
          scenario_name: 'baseline',
          target_url: 'https://staging.example.com',
          branch: 'main',
          commit_sha: 'aaa111',
          status: 'completed',
          environment: 'controlled-k6-sandbox',
          limits: clampPerformanceLimits(),
          command: ['k6', 'run'],
          metrics: baselineMetrics,
          comparison: null,
          report: buildPerformanceReport(baselineMetrics, null),
          error: null,
          started_at: '2026-12-31T09:00:00.000Z',
          finished_at: '2026-12-31T09:00:10.000Z',
          created_at: '2026-12-31T09:00:00.000Z',
          updated_at: '2026-12-31T09:00:10.000Z',
        },
      ],
    ]);

    const fakeDb = {
      async query(sql: string, params: unknown[] = []) {
        if (sql.includes('FROM repositories')) {
          return makeResult([{ id: REPO_A, organization_id: ORG_A, full_name: 'alpha/api', default_branch: 'main' }]);
        }
        if (sql.includes('FROM performance_test_runs') && sql.startsWith('SELECT') && sql.includes('WHERE id = $1')) {
          const row = storedRows.get(String(params[0]));
          if (!row) return makeResult([]);
          if (params.length >= 3 && (row.repository_id !== params[1] || row.organization_id !== params[2])) {
            return makeResult([]);
          }
          return makeResult([row]);
        }
        if (sql.includes('FROM performance_test_runs') && sql.startsWith('SELECT') && sql.includes('LIMIT 1')) {
          const candidates = Array.from(storedRows.values()).filter(
            (r) =>
              r.repository_id === params[0] &&
              r.organization_id === params[1] &&
              (!sql.includes('tool = $3') || r.tool === params[2]) &&
              (!sql.includes('id <> $3') || r.id !== params[2]),
          );
          const latest = candidates[candidates.length - 1];
          return makeResult(latest ? [latest] : []);
        }
        if (sql.startsWith('INSERT INTO performance_test_runs')) {
          const row = {
            id: RUN_NEW,
            organization_id: params[0],
            repository_id: params[1],
            triggered_by: params[2],
            baseline_run_id: params[3],
            tool: params[4],
            scenario_name: params[5],
            target_url: params[6],
            branch: params[7],
            commit_sha: params[8],
            status: params[9],
            environment: params[10],
            limits: JSON.parse(String(params[11])),
            command: JSON.parse(String(params[12])),
            metrics: JSON.parse(String(params[13])),
            comparison: params[14] ? JSON.parse(String(params[14])) : null,
            report: JSON.parse(String(params[15])),
            error: null,
            started_at: '2026-12-31T10:00:00.000Z',
            finished_at: '2026-12-31T10:00:10.000Z',
            created_at: '2026-12-31T10:00:00.000Z',
            updated_at: '2026-12-31T10:00:10.000Z',
          };
          storedRows.set(RUN_NEW, row);
          return makeResult([row]);
        }
        return makeResult([]);
      },
    } as unknown as DatabaseService;

    const fakeOrgs = {
      async requireMembershipOrNotFound(userId: string, orgId: string) {
        if (userId === USER_ADMIN_B && orgId === ORG_A) {
          throw new NotFoundException('Organization not found');
        }
        if (userId === USER_VIEWER_A) return { role: 'viewer', organizationId: ORG_A };
        if (userId === USER_ADMIN_A && orgId === ORG_A) return { role: 'admin', organizationId: ORG_A };
        throw new NotFoundException(`No access to ${orgId ?? ORG_B}`);
      },
    } as unknown as OrganizationsService;

    const service = new PerformanceService(fakeDb, fakeOrgs);

    await expect(
      service.runPerformanceTest(USER_ADMIN_A, REPO_A, { targetUrl: 'ftp://invalid.example.com' }),
    ).rejects.toThrow(BadRequestException);

    const created = await service.runPerformanceTest(USER_ADMIN_A, REPO_A, {
      tool: 'locust',
      scenarioName: 'checkout-after-pr',
      targetUrl: 'https://staging.example.com/api',
      baselineRunId: RUN_BASE,
      limits: {
        virtualUsers: 20,
        spawnRate: 5,
        durationSeconds: 10,
        maxMemoryMb: 512,
        maxCpus: 2,
        maxRequestsPerSecond: 150,
      },
      metrics: {
        responseTimesMs: [60, 80, 120],
        totalRequests: 80,
        failedRequests: 0,
        durationSeconds: 10,
        concurrency: 20,
        cpuPercent: 55,
        memoryMb: 160,
      },
    });
    expect(created.id).toBe(RUN_NEW);
    expect(created.tool).toBe('locust');
    expect(created.baselineRunId).toBe(RUN_BASE);
    expect(created.limits.spawnRate).toBe(5);
    expect(created.comparison?.hasRegression).toBe(true);
    expect(created.comparison?.cpuPercent?.regressed).toBe(true);

    // Explicit multi-run comparison (POST compare)
    const explicit = await service.comparePerformanceRuns(USER_ADMIN_A, REPO_A, {
      baselineRunId: RUN_BASE,
      candidateRunId: RUN_NEW,
      thresholds: { p95LatencyMs: 100, errorRatePercent: 1, regressionPercent: 10 },
    });
    expect(explicit.baselineRun.id).toBe(RUN_BASE);
    expect(explicit.candidateRun.id).toBe(RUN_NEW);
    expect(explicit.comparison.currentRunId).toBe(RUN_NEW);
    expect(explicit.comparison.hasRegression).toBe(true);
    expect(explicit.comparison.verdict).toBe('regressed');
    expect(explicit.report.breaches.some((b) => b.includes('p95 latency'))).toBe(true);

    // Query-param compare (GET /performance-runs/:id/compare)
    const viaGet = await service.comparePerformanceRunToBaseline(
      USER_ADMIN_A,
      RUN_NEW,
      RUN_BASE,
      { regressionPercent: '250' },
    );
    expect(viaGet.comparison.hasRegression).toBe(false);
    expect(viaGet.comparison.verdict).toBe('stable');

    // Missing baseline & cross-tenant isolation
    await expect(
      service.comparePerformanceRuns(USER_ADMIN_A, REPO_A, {
        baselineRunId: '00000000-0000-4000-8000-000000000099',
        candidateRunId: RUN_NEW,
      }),
    ).rejects.toThrow(NotFoundException);

    await expect(
      service.comparePerformanceRunToBaseline(USER_ADMIN_B, RUN_NEW, RUN_BASE),
    ).rejects.toThrow(NotFoundException);

    await expect(
      service.comparePerformanceRuns(USER_ADMIN_B, REPO_A, {
        baselineRunId: RUN_BASE,
        candidateRunId: RUN_NEW,
      }),
    ).rejects.toThrow(NotFoundException);

    await expect(service.runPerformanceTest(USER_VIEWER_A, REPO_A, {})).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.getPerformanceRun(USER_ADMIN_B, RUN_NEW)).rejects.toThrow(
      NotFoundException,
    );
  });
});
