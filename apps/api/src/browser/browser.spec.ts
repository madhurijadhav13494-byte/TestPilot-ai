import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import type { DatabaseService } from '../common/database';
import { OrganizationsService } from '../organizations';
import { BrowserService } from './browser.service';
import { captureBrowserArtifacts } from './capture';
import { generateBrowserScenarios } from './generation';
import { executePlaywrightScenarios } from './runner';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const USER_ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_VIEWER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_OUTSIDER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

function createFakeBrowserDb() {
  const members = [
    { organization_id: ORG_A, user_id: USER_ADMIN, role: 'admin' },
    { organization_id: ORG_A, user_id: USER_VIEWER, role: 'viewer' },
  ];
  const repos = [{ id: REPO_A, organization_id: ORG_A, full_name: 'acme/web' }];
  const runs: Array<Record<string, unknown>> = [];

  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> => {
    const sql = text.replace(/\s+/g, ' ').trim();
    if (sql.startsWith('SELECT om.role FROM organization_members om')) {
      const m = members.find((r) => r.organization_id === values[0] && r.user_id === values[1]);
      return makeResult((m ? [{ role: m.role }] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT id, organization_id, full_name FROM repositories')) {
      const r = repos.find((x) => x.id === values[0]);
      return makeResult((r ? [r] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT api_endpoints FROM repository_analyses')) {
      return makeResult([] as unknown as T[]);
    }
    if (sql.startsWith('INSERT INTO e2e_test_runs')) {
      const now = new Date().toISOString();
      const row: Record<string, unknown> = {
        id: values[0],
        organization_id: values[1],
        repository_id: values[2],
        triggered_by: values[3],
        base_url: values[4],
        status: values[5],
        browsers: JSON.parse(String(values[6])),
        viewports: JSON.parse(String(values[7])),
        inputs: JSON.parse(String(values[8])),
        scenarios: JSON.parse(String(values[9])),
        results: JSON.parse(String(values[10])),
        artifacts: JSON.parse(String(values[11])),
        summary: JSON.parse(String(values[12])),
        error: null,
        started_at: now,
        finished_at: now,
        created_at: now,
        updated_at: now,
      };
      runs.push(row);
      return makeResult([row] as unknown as T[]);
    }
    if (sql.startsWith('SELECT * FROM e2e_test_runs WHERE repository_id')) {
      const matched = runs.filter(
        (r) => r.repository_id === values[0] && r.organization_id === values[1],
      );
      return makeResult(matched as unknown as T[]);
    }
    if (sql.startsWith('SELECT * FROM e2e_test_runs WHERE id = $1')) {
      const matched = runs.find((r) => r.id === values[0]);
      return makeResult((matched ? [matched] : []) as unknown as T[]);
    }
    return makeResult([] as unknown as T[]);
  };

  return { query };
}

describe('Browser E2E module (T094-T097)', () => {
  it('generates scenarios across routes, user stories, acceptance criteria, and behaviors', () => {
    const scenarios = generateBrowserScenarios({
      routes: ['/login', '/settings', '/dashboard'],
      userStories: ['As a user, I can click the export button on /reports'],
      acceptanceCriteria: ['Submitting the checkout form shows an order confirmation'],
      behaviors: [{ name: 'Logout redirect', route: '/logout', outcome: 'Redirects to /login' }],
      baseUrl: 'https://app.example.com',
    });

    expect(scenarios.length).toBeGreaterThanOrEqual(6);
    expect(scenarios.some((s) => s.category === 'auth')).toBe(true);
    expect(scenarios.some((s) => s.category === 'form')).toBe(true);
    expect(scenarios.some((s) => s.category === 'button')).toBe(true);
    expect(scenarios.some((s) => s.category === 'user_journey')).toBe(true);
    expect(scenarios.every((s) => s.playwrightCode.includes('test('))).toBe(true);
  });

  it('executes Playwright scenarios and captures screenshots, console errors, failed requests, and traces', () => {
    const scenarios = generateBrowserScenarios({ routes: ['/login', '/dashboard'] });
    const failures = [
      {
        category: 'auth' as const,
        browser: 'firefox' as const,
        viewport: 'mobile' as const,
        message: 'Login redirect timed out',
        consoleError: 'TypeError: Cannot read properties of undefined',
        failedRequest: {
          method: 'POST',
          url: '/api/v1/auth/login',
          statusCode: 500,
          failureText: 'Internal Server Error',
        },
      },
    ];
    const results = executePlaywrightScenarios({
      scenarios,
      browsers: ['chromium', 'firefox'],
      viewports: ['desktop', 'mobile'],
      simulatedFailures: failures,
    });

    expect(results).toHaveLength(scenarios.length * 2 * 2);
    expect(results.some((r) => r.status === 'failed')).toBe(true);

    const artifacts = captureBrowserArtifacts({
      runId: 'run-1',
      scenarios,
      results,
      browsers: ['chromium', 'firefox'],
      viewports: ['desktop', 'mobile'],
      simulatedFailures: failures,
    });
    expect(artifacts.screenshots).toHaveLength(results.length);
    expect(artifacts.traces).toHaveLength(results.length);
    expect(artifacts.consoleErrors.length).toBeGreaterThanOrEqual(1);
    expect(artifacts.failedRequests.length).toBeGreaterThanOrEqual(1);
    expect(artifacts.browserMatrix).toHaveLength(2);
    expect(artifacts.responsiveMatrix).toHaveLength(2);
  });

  it('persists E2E runs, enforces viewer/tenant access, and returns run details by id', async () => {
    const fakeDb = createFakeBrowserDb();
    const orgs = new OrganizationsService(fakeDb as unknown as DatabaseService);
    const service = new BrowserService(fakeDb as unknown as DatabaseService, orgs);

    await expect(
      service.runE2ETests(USER_VIEWER, REPO_A, { routes: ['/'] }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const created = await service.runE2ETests(USER_ADMIN, REPO_A, {
      routes: ['/login', '/dashboard'],
      browsers: ['chromium', 'webkit'],
      viewports: ['desktop', 'mobile'],
      simulatedFailures: [
        {
          category: 'auth',
          browser: 'webkit',
          viewport: 'mobile',
          message: 'Button detached from DOM',
          failedRequest: { method: 'POST', url: '/api/v1/auth/login', statusCode: 503 },
        },
      ],
    });

    expect(created.status).toBe('failed');
    expect(created.summary.failed).toBe(1);
    expect(created.summary.failedRequestCount).toBe(1);
    expect(created.artifacts.browserMatrix).toHaveLength(2);

    const loaded = await service.getE2ERun(USER_ADMIN, created.runId);
    expect(loaded.id).toBe(created.runId);
    expect(loaded.scenarios.length).toBeGreaterThanOrEqual(2);

    const list = await service.listE2ERuns(USER_ADMIN, REPO_A);
    expect(list.runs).toHaveLength(1);

    await expect(service.getE2ERun(USER_OUTSIDER, created.runId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
