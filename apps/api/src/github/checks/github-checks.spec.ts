import * as http from 'node:http';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { QueryResult, QueryResultRow } from 'pg';
import type { EnvConfig } from '../../common/config';
import type { DatabaseService } from '../../common/database';
import { WorkerOrchestratorService } from '../../execution/orchestrator';
import { OrganizationsService } from '../../organizations';
import {
  deriveCheckOutcome,
  formatPrTestSummary,
  GithubChecksService,
} from './github-checks.service';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const USER_ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_DEV_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const USER_VIEWER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

function createFakeChecksDb() {
  let seq = 1;
  const members = [
    { organization_id: ORG_A, user_id: USER_ADMIN_A, role: 'admin' },
    { organization_id: ORG_A, user_id: USER_DEV_A, role: 'developer' },
    { organization_id: ORG_A, user_id: USER_VIEWER_A, role: 'viewer' },
    { organization_id: ORG_B, user_id: USER_ADMIN_B, role: 'admin' },
  ];
  const repos = [
    {
      id: REPO_A,
      organization_id: ORG_A,
      full_name: 'org-alpha/web-app',
      default_branch: 'main',
    },
  ];
  const settings = new Map<string, Record<string, unknown>>();
  const checkRuns: Array<Record<string, unknown>> = [];
  const workerJobs: Array<Record<string, unknown>> = [];

  // Seed realistic pre-existing org settings and a prior PR check run
  settings.set(ORG_A, {
    organization_id: ORG_A,
    pr_status_checks_enabled: true,
    pr_comments_enabled: false,
    check_name: 'TestPilot AI Tests',
    updated_by: USER_ADMIN_A,
    updated_at: '2026-12-30T09:00:00.000Z',
  });
  checkRuns.push({
    id: '88888888-8888-4888-8888-000000000001',
    organization_id: ORG_A,
    repository_id: REPO_A,
    worker_job_id: null,
    triggered_by: USER_DEV_A,
    pr_number: 10,
    head_sha: '1111111aaaaaaa',
    branch: 'feat/login',
    check_name: 'TestPilot AI Tests',
    execution_status: 'completed',
    conclusion: 'success',
    commit_status_state: 'success',
    tests_passed: 24,
    tests_failed: 0,
    tests_skipped: 1,
    tests_total: 25,
    duration_ms: 4200,
    coverage_percent: 88.5,
    summary: 'SUCCESS: 24/25 passed, 0 failed, 1 skipped (4.20s)',
    details_url: null,
    github_check_run_id: null,
    status_delivery_mode: 'recorded',
    status_delivery_state: 'recorded_local',
    status_delivery_error: null,
    comment_enabled: false,
    comment_posted: false,
    github_comment_id: null,
    comment_body: null,
    comment_delivery_state: 'disabled',
    comment_delivery_error: null,
    completed_at: '2026-12-30T09:05:00.000Z',
    created_at: '2026-12-30T09:05:00.000Z',
    updated_at: '2026-12-30T09:05:00.000Z',
  });

  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> => {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql.startsWith('SELECT om.role FROM organization_members om')) {
      const m = members.find((r) => r.organization_id === values[0] && r.user_id === values[1]);
      return makeResult((m ? [{ role: m.role }] : []) as unknown as T[]);
    }

    if (sql.startsWith('SELECT id, organization_id, full_name, default_branch FROM repositories')) {
      const found = repos.find((r) => r.id === values[0]);
      return makeResult((found ? [found] : []) as unknown as T[]);
    }

    if (
      sql.startsWith(
        'SELECT id, organization_id, full_name FROM repositories WHERE id = $1 AND organization_id = $2',
      )
    ) {
      const found = repos.find((r) => r.id === values[0] && r.organization_id === values[1]);
      return makeResult((found ? [found] : []) as unknown as T[]);
    }

    if (sql.startsWith('SELECT organization_id, pr_status_checks_enabled')) {
      const row = settings.get(String(values[0]));
      return makeResult((row ? [row] : []) as unknown as T[]);
    }

    if (sql.startsWith('INSERT INTO organization_github_settings')) {
      const row = {
        organization_id: String(values[0]),
        pr_status_checks_enabled: Boolean(values[1]),
        pr_comments_enabled: Boolean(values[2]),
        check_name: String(values[3]),
        updated_by: String(values[4]),
        updated_at: new Date().toISOString(),
      };
      settings.set(row.organization_id, row);
      return makeResult([row] as unknown as T[]);
    }

    if (sql.startsWith('INSERT INTO pr_check_runs')) {
      const now = new Date().toISOString();
      const row = {
        id: `88888888-8888-4888-8888-${String(++seq).padStart(12, '0')}`,
        organization_id: values[0],
        repository_id: values[1],
        worker_job_id: values[2],
        triggered_by: values[3],
        pr_number: values[4],
        head_sha: values[5],
        branch: values[6],
        check_name: values[7],
        execution_status: values[8],
        conclusion: values[9],
        commit_status_state: values[10],
        tests_passed: values[11],
        tests_failed: values[12],
        tests_skipped: values[13],
        tests_total: values[14],
        duration_ms: values[15],
        coverage_percent: values[16],
        summary: values[17],
        details_url: values[18],
        github_check_run_id: values[19],
        status_delivery_mode: values[20],
        status_delivery_state: values[21],
        status_delivery_error: values[22],
        comment_enabled: values[23],
        comment_posted: values[24],
        github_comment_id: values[25],
        comment_body: values[26],
        comment_delivery_state: values[27],
        comment_delivery_error: values[28],
        completed_at: now,
        created_at: now,
        updated_at: now,
      };
      checkRuns.unshift(row);
      return makeResult([row] as unknown as T[]);
    }

    if (sql.startsWith('SELECT * FROM pr_check_runs WHERE id = $1')) {
      const found = checkRuns.find(
        (r) => r.id === values[0] && r.repository_id === values[1] && r.organization_id === values[2],
      );
      return makeResult((found ? [found] : []) as unknown as T[]);
    }

    if (sql.startsWith('SELECT * FROM pr_check_runs WHERE repository_id = $1')) {
      let filtered = checkRuns.filter(
        (r) => r.repository_id === values[0] && r.organization_id === values[1],
      );
      if (sql.includes('pr_number = $3')) {
        filtered = filtered.filter((r) => r.pr_number === values[2]);
      }
      return makeResult(filtered as unknown as T[]);
    }

    if (sql.startsWith('UPDATE worker_jobs SET status = $3')) {
      const job = workerJobs.find((j) => j.id === values[0] && j.worker_id === values[1]);
      if (!job) return makeResult([] as unknown as T[]);
      job.status = values[2];
      job.result = values[3] ? JSON.parse(String(values[3])) : null;
      job.error = values[4];
      job.finished_at = new Date().toISOString();
      return makeResult([job] as unknown as T[]);
    }

    throw new Error(`Unexpected SQL in fake checks DB: ${sql}`);
  };

  return {
    db: { query } as unknown as DatabaseService,
    settings,
    checkRuns,
    workerJobs,
  };
}

describe('GithubChecksService (Story 2.4)', () => {
  it('maps execution statuses and test counts to GitHub Check conclusions and commit states', () => {
    expect(deriveCheckOutcome({ executionStatus: 'completed', testsFailed: 0 })).toEqual({
      conclusion: 'success',
      commitStatusState: 'success',
    });
    expect(deriveCheckOutcome({ executionStatus: 'completed', testsFailed: 2 })).toEqual({
      conclusion: 'failure',
      commitStatusState: 'failure',
    });
    expect(deriveCheckOutcome({ executionStatus: 'timeout', testsFailed: 0 })).toEqual({
      conclusion: 'timed_out',
      commitStatusState: 'error',
    });
    expect(deriveCheckOutcome({ executionStatus: 'cancelled', testsFailed: 0 })).toEqual({
      conclusion: 'cancelled',
      commitStatusState: 'error',
    });
  });

  it('formats markdown PR test summaries with counts, duration, and coverage', () => {
    const formatted = formatPrTestSummary({
      checkName: 'TestPilot AI Tests',
      conclusion: 'success',
      prNumber: 42,
      headSha: 'abc1234def5678',
      branch: 'feat/pr-checks',
      testsPassed: 18,
      testsFailed: 0,
      testsSkipped: 2,
      testsTotal: 20,
      durationMs: 3450,
      coveragePercent: 91.4,
    });
    expect(formatted.shortSummary).toContain('18/20 passed');
    expect(formatted.markdownComment).toContain('PR #42');
    expect(formatted.markdownComment).toContain('`abc1234`');
    expect(formatted.markdownComment).toContain('91.4%');
  });

  it('delivers check run, commit status, and optional PR comment via GitHub REST API', async () => {
    const receivedRequests: Array<{ method: string; url: string; body: Record<string, unknown> }> =
      [];

    const server = http.createServer((req, res) => {
      let bodyStr = '';
      req.on('data', (chunk) => {
        bodyStr += chunk.toString('utf8');
      });
      req.on('end', () => {
        receivedRequests.push({
          method: req.method ?? '',
          url: req.url ?? '',
          body: JSON.parse(bodyStr || '{}') as Record<string, unknown>,
        });
        res.writeHead(201, { 'Content-Type': 'application/json' });
        if (req.url?.endsWith('/check-runs')) {
          res.end(JSON.stringify({ id: 9001 }));
        } else if (req.url?.includes('/comments')) {
          res.end(JSON.stringify({ id: 7002 }));
        } else {
          res.end(JSON.stringify({ id: 5003 }));
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      const { db } = createFakeChecksDb();
      const orgsService = new OrganizationsService(db);
      const config = new ConfigService<EnvConfig, true>({
        GITHUB_TOKEN: 'ghp_test_token_value',
        GITHUB_API_URL: `http://127.0.0.1:${port}`,
      } as EnvConfig);
      const orchestrator = new WorkerOrchestratorService(db, config, orgsService);
      const service = new GithubChecksService(db, config, orgsService, orchestrator);

      // With PR comments disabled (pre-existing org setting), no comment request is sent
      const noCommentRun = await service.publishPrCheck(USER_DEV_A, REPO_A, {
        prNumber: 42,
        headSha: 'abc1234def5678',
        branch: 'feat/no-comments',
        executionStatus: 'completed',
        testsPassed: 10,
        testsFailed: 0,
        testsSkipped: 0,
        durationMs: 1200,
      });

      expect(noCommentRun.conclusion).toBe('success');
      expect(noCommentRun.statusDeliveryMode).toBe('github_api');
      expect(noCommentRun.statusDeliveryState).toBe('delivered');
      expect(noCommentRun.githubCheckRunId).toBe('9001');
      expect(noCommentRun.commentEnabled).toBe(false);
      expect(noCommentRun.commentPosted).toBe(false);
      expect(noCommentRun.commentDeliveryState).toBe('disabled');
      expect(receivedRequests.map((r) => r.url)).toEqual([
        '/repos/org-alpha/web-app/check-runs',
        '/repos/org-alpha/web-app/statuses/abc1234def5678',
      ]);

      // Admin enables PR comments for the organization
      const updatedSettings = await service.updateOrgGithubSettings(USER_ADMIN_A, ORG_A, {
        prCommentsEnabled: true,
        checkName: 'TesyPilot PR Gate',
      });
      expect(updatedSettings.prCommentsEnabled).toBe(true);
      expect(updatedSettings.checkName).toBe('TesyPilot PR Gate');

      receivedRequests.length = 0;

      // Failing PR execution posts check run, failure status, AND markdown summary comment
      const withCommentRun = await service.publishPrCheck(USER_DEV_A, REPO_A, {
        prNumber: 43,
        headSha: 'def5678abc1234',
        branch: 'feat/failing-test',
        executionStatus: 'completed',
        testsPassed: 8,
        testsFailed: 2,
        testsSkipped: 1,
        durationMs: 2500,
        coveragePercent: 74.2,
      });

      expect(withCommentRun.conclusion).toBe('failure');
      expect(withCommentRun.commitStatusState).toBe('failure');
      expect(withCommentRun.commentEnabled).toBe(true);
      expect(withCommentRun.commentPosted).toBe(true);
      expect(withCommentRun.githubCommentId).toBe('7002');
      expect(withCommentRun.commentDeliveryState).toBe('delivered');
      expect(withCommentRun.commentBody).toContain('TesyPilot PR Gate');
      expect(withCommentRun.commentBody).toContain('FAILED');
      expect(receivedRequests.map((r) => r.url)).toEqual([
        '/repos/org-alpha/web-app/check-runs',
        '/repos/org-alpha/web-app/statuses/def5678abc1234',
        '/repos/org-alpha/web-app/issues/43/comments',
      ]);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });

  it('auto-updates PR check when a worker PR execution job completes and enforces RBAC/isolation', async () => {
    const { db, workerJobs } = createFakeChecksDb();
    const orgsService = new OrganizationsService(db);
    const config = new ConfigService<EnvConfig, true>({} as EnvConfig);
    const orchestrator = new WorkerOrchestratorService(db, config, orgsService);
    const service = new GithubChecksService(db, config, orgsService, orchestrator);
    service.onModuleInit();

    const jobId = '99999999-9999-4999-8999-000000000001';
    workerJobs.push({
      id: jobId,
      organization_id: ORG_A,
      created_by: USER_DEV_A,
      kind: 'pr-test-execution',
      status: 'running',
      payload: {
        repositoryId: REPO_A,
        prNumber: 77,
        headSha: '7777777abcdef0',
        branch: 'feat/worker-hook',
      },
      result: null,
      error: null,
      resource_limits: { memoryMb: 512, cpus: 1, pidsLimit: 128 },
      network_policy: 'none',
      timeout_ms: 60000,
      worker_id: 'worker-1',
      attempts: 1,
      max_attempts: 3,
      started_at: '2026-12-31T10:00:00.000Z',
      finished_at: null,
      created_at: '2026-12-31T10:00:00.000Z',
      updated_at: '2026-12-31T10:00:00.000Z',
    });

    await orchestrator.completeJob(jobId, 'worker-1', {
      status: 'completed',
      result: { testsPassed: 15, testsFailed: 0, testsSkipped: 1, durationMs: 1800 },
    });

    const list = await service.listPrChecks(USER_ADMIN_A, REPO_A, { prNumber: 77 });
    expect(list.checkRuns).toHaveLength(1);
    expect(list.checkRuns[0].workerJobId).toBe(jobId);
    expect(list.checkRuns[0].conclusion).toBe('success');
    expect(list.checkRuns[0].statusDeliveryMode).toBe('recorded');
    expect(list.checkRuns[0].statusDeliveryState).toBe('recorded_local');

    // Existing seeded check run is still accessible alongside new one
    const allChecks = await service.listPrChecks(USER_ADMIN_A, REPO_A);
    expect(allChecks.checkRuns.length).toBe(2);

    // RBAC: viewer cannot publish PR checks; developer cannot change org GitHub settings
    await expect(
      service.publishPrCheck(USER_VIEWER_A, REPO_A, {
        prNumber: 78,
        headSha: 'abcdef1234567',
        testsPassed: 1,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await expect(
      service.updateOrgGithubSettings(USER_DEV_A, ORG_A, { prCommentsEnabled: true }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Cross-org isolation: org B admin gets 404 on org A repo checks and settings
    await expect(service.listPrChecks(USER_ADMIN_B, REPO_A)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.getOrgGithubSettings(USER_ADMIN_B, ORG_A)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
