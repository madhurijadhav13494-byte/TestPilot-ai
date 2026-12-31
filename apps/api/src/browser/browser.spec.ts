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

function createFakeBrowserDb(options?: {
  seedAnalysisEndpoints?: Array<{ path: string; method?: string }>;
  seedRuns?: Array<Record<string, unknown>>;
}) {
  const members = [
    { organization_id: ORG_A, user_id: USER_ADMIN, role: 'admin' },
    { organization_id: ORG_A, user_id: USER_VIEWER, role: 'viewer' },
  ];
  const repos = [{ id: REPO_A, organization_id: ORG_A, full_name: 'acme/web' }];
  const runs: Array<Record<string, unknown>> = [...(options?.seedRuns ?? [])];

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
      if (options?.seedAnalysisEndpoints) {
        return makeResult([
          { api_endpoints: options.seedAnalysisEndpoints },
        ] as unknown as T[]);
      }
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

    // Verify login route covers both login and logout actions
    const loginScenario = scenarios.find((s) => s.route === '/login' && s.category === 'auth');
    expect(loginScenario).toBeDefined();
    expect(loginScenario!.steps.some((st) => st.action === 'login')).toBe(true);
    expect(loginScenario!.steps.some((st) => st.action === 'logout')).toBe(true);
    expect(loginScenario!.playwrightCode).toContain('logout-button');

    // Verify /buttons route infers button category
    const buttonScenarios = generateBrowserScenarios({ routes: ['/buttons', '/home'] });
    expect(buttonScenarios.some((s) => s.category === 'button')).toBe(true);
    expect(buttonScenarios.some((s) => s.category === 'navigation')).toBe(true);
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
    expect(artifacts.failureScreenshots).toHaveLength(
      results.filter((r) => r.status === 'failed').length,
    );
    expect(artifacts.failureTraces).toHaveLength(
      results.filter((r) => r.status === 'failed').length,
    );
    expect(artifacts.failureScreenshots.every((s) => s.fullPage)).toBe(true);
    expect(artifacts.consoleErrors.length).toBeGreaterThanOrEqual(1);
    expect(artifacts.failedRequests.length).toBeGreaterThanOrEqual(1);
    expect(artifacts.browserMatrix).toHaveLength(2);
    expect(artifacts.browserMatrix.find((b) => b.browser === 'firefox')?.status).toBe('failed');
    expect(artifacts.browserMatrix.find((b) => b.browser === 'chromium')?.status).toBe('passed');
    expect(artifacts.responsiveMatrix).toHaveLength(2);
    expect(artifacts.responsiveMatrix.every((r) => r.layoutValidated)).toBe(true);
    expect(artifacts.responsiveMatrix.find((r) => r.viewport === 'mobile')?.status).toBe('failed');
    expect(artifacts.responsiveMatrix.find((r) => r.viewport === 'desktop')?.status).toBe('passed');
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
    expect(created.summary.failureScreenshotCount).toBe(1);
    expect(created.summary.failureTraceCount).toBe(1);
    expect(created.summary.coveredCategories).toContain('auth');
    expect(created.summary.coveredCategories).toContain('user_journey');
    expect(created.artifacts.browserMatrix).toHaveLength(2);

    const loaded = await service.getE2ERun(USER_ADMIN, created.runId);
    expect(loaded.id).toBe(created.runId);
    expect(loaded.scenarios.length).toBeGreaterThanOrEqual(2);

    const artifactsResp = await service.getE2ERunArtifacts(USER_ADMIN, created.runId);
    expect(artifactsResp.runId).toBe(created.runId);
    expect(artifactsResp.artifacts.failureScreenshots).toHaveLength(1);
    expect(artifactsResp.artifacts.failureTraces).toHaveLength(1);
    expect(artifactsResp.artifacts.failedRequests).toHaveLength(1);
    expect(artifactsResp.artifacts.consoleErrors).toHaveLength(1);

    const list = await service.listE2ERuns(USER_ADMIN, REPO_A);
    expect(list.runs).toHaveLength(1);

    await expect(service.getE2ERun(USER_OUTSIDER, created.runId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.getE2ERunArtifacts(USER_OUTSIDER, created.runId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('discovers routes from seeded repository analysis and hydrates legacy run artifacts', async () => {
    const legacyRunId = '55555555-5555-4555-8555-555555555501';
    const now = new Date().toISOString();
    const fakeDb = createFakeBrowserDb({
      seedAnalysisEndpoints: [
        { path: '/api/v1/health', method: 'GET' },
        { path: '/login', method: 'GET' },
        { path: '/settings', method: 'GET' },
        { path: '/dashboard', method: 'GET' },
      ],
      seedRuns: [
        {
          id: legacyRunId,
          organization_id: ORG_A,
          repository_id: REPO_A,
          triggered_by: USER_ADMIN,
          base_url: null,
          status: 'failed',
          browsers: ['chromium'],
          viewports: ['mobile'],
          inputs: { routes: ['/login'] },
          scenarios: [
            {
              id: 'scn-legacy',
              title: 'Legacy login',
              category: 'auth',
              route: '/login',
              source: 'route',
              description: 'Legacy',
              priority: 'critical',
              steps: [],
              assertions: [],
              playwrightCode: 'test("legacy", async () => {});',
            },
          ],
          results: [
            {
              scenarioId: 'scn-legacy',
              title: 'Legacy login',
              category: 'auth',
              browser: 'chromium',
              viewport: { preset: 'mobile', width: 390, height: 844 },
              status: 'failed',
              durationMs: 120,
              stepResults: [],
              errorMessage: 'Overflow detected on mobile viewport',
              failedStepOrder: 1,
            },
          ],
          artifacts: {
            screenshots: [
              {
                id: 'scn-legacy-chromium-mobile',
                scenarioId: 'scn-legacy',
                browser: 'chromium',
                viewport: 'mobile',
                width: 390,
                height: 844,
                label: 'Failure snapshot (mobile)',
                mimeType: 'image/png',
                storageKey: `e2e/${legacyRunId}/screenshots/scn-legacy-chromium-mobile.png`,
                capturedAt: now,
                fullPage: true,
              },
            ],
            consoleErrors: [],
            failedRequests: [],
            traces: [
              {
                scenarioId: 'scn-legacy',
                browser: 'chromium',
                viewport: 'mobile',
                storageKey: `e2e/${legacyRunId}/traces/scn-legacy-chromium-mobile.zip`,
                durationMs: 120,
                events: [],
              },
            ],
            browserMatrix: [{ browser: 'chromium', total: 1, passed: 0, failed: 1, durationMs: 120 }],
            responsiveMatrix: [{ viewport: 'mobile', width: 390, height: 844, total: 1, passed: 0, failed: 1 }],
          },
          summary: {
            scenariosTotal: 1,
            executionsTotal: 1,
            passed: 0,
            failed: 1,
            skipped: 0,
            passRatePercent: 0,
            totalDurationMs: 120,
            screenshotCount: 1,
            consoleErrorCount: 0,
            failedRequestCount: 0,
            traceCount: 1,
          },
          error: null,
          started_at: now,
          finished_at: now,
          created_at: now,
          updated_at: now,
        },
      ],
    });
    const orgs = new OrganizationsService(fakeDb as unknown as DatabaseService);
    const service = new BrowserService(fakeDb as unknown as DatabaseService, orgs);

    const discoveredRun = await service.runE2ETests(USER_ADMIN, REPO_A, {
      browsers: ['chromium'],
      viewports: ['desktop'],
    });
    expect(discoveredRun.inputs.routes).toEqual(['/login', '/settings', '/dashboard']);
    expect(discoveredRun.summary.coveredCategories).toEqual(
      expect.arrayContaining(['auth', 'form', 'user_journey']),
    );

    const hydratedArtifacts = await service.getE2ERunArtifacts(USER_ADMIN, legacyRunId);
    expect(hydratedArtifacts.artifacts.failureScreenshots).toHaveLength(1);
    expect(hydratedArtifacts.artifacts.failureTraces).toHaveLength(1);
    expect(hydratedArtifacts.artifacts.browserMatrix[0]?.status).toBe('failed');
    expect(hydratedArtifacts.artifacts.responsiveMatrix[0]?.layoutValidated).toBe(true);
    expect(hydratedArtifacts.summary.failureScreenshotCount).toBe(1);
    expect(hydratedArtifacts.summary.failureTraceCount).toBe(1);
  });
});
