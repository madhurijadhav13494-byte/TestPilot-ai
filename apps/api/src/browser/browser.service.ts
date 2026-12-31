import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../common/database';
import { assertValidOrganizationId } from '../common/rbac';
import { OrganizationsService } from '../organizations';
import { createE2ERunSchema } from './browser.schemas';
import type {
  BrowserEngine,
  E2ECaptureArtifacts,
  E2ERunArtifactsResponse,
  E2ERunInputs,
  E2ERunListResponse,
  E2ERunResponse,
  E2ERunStatus,
  E2ERunSummary,
  E2EScenario,
  E2EScenarioExecutionResult,
  ViewportPreset,
} from './browser.types';
import { captureBrowserArtifacts } from './capture';
import { computeCategoryCoverage, generateBrowserScenarios } from './generation';
import { executePlaywrightScenarios } from './runner';

interface E2ERunRow {
  id: string;
  organization_id: string;
  repository_id: string;
  triggered_by: string | null;
  base_url: string | null;
  status: string;
  browsers: BrowserEngine[] | null;
  viewports: ViewportPreset[] | null;
  inputs: Partial<E2ERunInputs> | null;
  scenarios: E2EScenario[] | null;
  results: E2EScenarioExecutionResult[] | null;
  artifacts: Partial<E2ECaptureArtifacts> | null;
  summary: Partial<E2ERunSummary> | null;
  error: string | null;
  started_at: Date | string;
  finished_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function emptyArtifacts(): E2ECaptureArtifacts {
  return {
    screenshots: [],
    failureScreenshots: [],
    consoleErrors: [],
    failedRequests: [],
    traces: [],
    failureTraces: [],
    browserMatrix: [],
    responsiveMatrix: [],
  };
}

function toResponse(row: E2ERunRow): E2ERunResponse {
  const scenarios = Array.isArray(row.scenarios) ? row.scenarios : [];
  const results = Array.isArray(row.results) ? row.results : [];
  const rawArtifacts = row.artifacts ?? {};
  const screenshots = Array.isArray(rawArtifacts.screenshots) ? rawArtifacts.screenshots : [];
  const traces = Array.isArray(rawArtifacts.traces) ? rawArtifacts.traces : [];
  const failedKeys = new Set(
    results
      .filter((r) => r.status === 'failed')
      .map((r) => `${r.scenarioId}:${r.browser}:${r.viewport.preset}`),
  );
  const failureScreenshots = Array.isArray(rawArtifacts.failureScreenshots)
    ? rawArtifacts.failureScreenshots
    : screenshots.filter(
        (s) => s.fullPage || failedKeys.has(`${s.scenarioId}:${s.browser}:${s.viewport}`),
      );
  const failureTraces = Array.isArray(rawArtifacts.failureTraces)
    ? rawArtifacts.failureTraces
    : traces.filter((t) => failedKeys.has(`${t.scenarioId}:${t.browser}:${t.viewport}`));
  const artifacts: E2ECaptureArtifacts = {
    screenshots,
    failureScreenshots,
    consoleErrors: Array.isArray(rawArtifacts.consoleErrors) ? rawArtifacts.consoleErrors : [],
    failedRequests: Array.isArray(rawArtifacts.failedRequests) ? rawArtifacts.failedRequests : [],
    traces,
    failureTraces,
    browserMatrix: Array.isArray(rawArtifacts.browserMatrix)
      ? rawArtifacts.browserMatrix.map((entry) => ({
          ...entry,
          status: entry.status ?? (entry.failed > 0 ? 'failed' : 'passed'),
        }))
      : [],
    responsiveMatrix: Array.isArray(rawArtifacts.responsiveMatrix)
      ? rawArtifacts.responsiveMatrix.map((entry) => ({
          ...entry,
          status: entry.status ?? (entry.failed > 0 ? 'failed' : 'passed'),
          layoutValidated: entry.layoutValidated ?? true,
          horizontalOverflow: entry.horizontalOverflow ?? false,
        }))
      : [],
  };
  const passed = results.filter((r) => r.status === 'passed').length;
  const failed = results.filter((r) => r.status === 'failed').length;
  const skipped = results.filter((r) => r.status === 'skipped').length;
  const totalDurationMs = results.reduce((sum, r) => sum + (r.durationMs || 0), 0);
  const summary = row.summary ?? {};
  const coverage = computeCategoryCoverage(scenarios);

  return {
    id: row.id,
    runId: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    triggeredBy: row.triggered_by,
    baseUrl: row.base_url,
    status: (row.status as E2ERunStatus) || 'completed',
    browsers: Array.isArray(row.browsers) ? row.browsers : ['chromium'],
    viewports: Array.isArray(row.viewports) ? row.viewports : ['desktop'],
    inputs: {
      routes: Array.isArray(row.inputs?.routes) ? row.inputs.routes : [],
      userStories: Array.isArray(row.inputs?.userStories) ? row.inputs.userStories : [],
      acceptanceCriteria: Array.isArray(row.inputs?.acceptanceCriteria)
        ? row.inputs.acceptanceCriteria
        : [],
      behaviors: Array.isArray(row.inputs?.behaviors) ? row.inputs.behaviors : [],
      baseUrl: row.inputs?.baseUrl ?? row.base_url,
    },
    scenarios,
    results,
    artifacts,
    summary: {
      scenariosTotal: Number(summary.scenariosTotal ?? scenarios.length),
      executionsTotal: Number(summary.executionsTotal ?? results.length),
      passed: Number(summary.passed ?? passed),
      failed: Number(summary.failed ?? failed),
      skipped: Number(summary.skipped ?? skipped),
      passRatePercent: Number(
        summary.passRatePercent ??
          (results.length > 0 ? Math.round((passed / results.length) * 1000) / 10 : 100),
      ),
      totalDurationMs: Number(summary.totalDurationMs ?? totalDurationMs),
      screenshotCount: Number(summary.screenshotCount ?? artifacts.screenshots.length),
      failureScreenshotCount: Number(
        summary.failureScreenshotCount ?? artifacts.failureScreenshots.length,
      ),
      consoleErrorCount: Number(summary.consoleErrorCount ?? artifacts.consoleErrors.length),
      failedRequestCount: Number(summary.failedRequestCount ?? artifacts.failedRequests.length),
      traceCount: Number(summary.traceCount ?? artifacts.traces.length),
      failureTraceCount: Number(summary.failureTraceCount ?? artifacts.failureTraces.length),
      coveredCategories: Array.isArray(summary.coveredCategories)
        ? summary.coveredCategories
        : coverage.coveredCategories,
      missingCategories: Array.isArray(summary.missingCategories)
        ? summary.missingCategories
        : coverage.missingCategories,
    },
    error: row.error ?? null,
    startedAt: toIso(row.started_at) ?? new Date().toISOString(),
    finishedAt: toIso(row.finished_at),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

@Injectable()
export class BrowserService {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationsService: OrganizationsService,
  ) {}

  private async getAccessibleRepo(actorUserId: string, rawRepositoryId: string) {
    const repositoryId = assertValidOrganizationId(rawRepositoryId);
    const repoRes = await this.database.query<{
      id: string;
      organization_id: string;
      full_name: string;
    }>(`SELECT id, organization_id, full_name FROM repositories WHERE id = $1 LIMIT 1`, [
      repositoryId,
    ]);
    const repo = repoRes.rows[0];
    if (!repo) {
      throw new NotFoundException('Repository not found.');
    }
    const { role } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      repo.organization_id,
    );
    return { repo, role };
  }

  async runE2ETests(
    actorUserId: string,
    rawRepositoryId: string,
    rawBody: unknown,
  ): Promise<E2ERunResponse> {
    const { repo, role } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot trigger E2E browser test runs.');
    }

    const parsed = createE2ERunSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid E2E run payload.');
    }
    const input = parsed.data;
    const uniqueBrowsers = Array.from(new Set(input.browsers));
    const uniqueViewports = Array.from(new Set(input.viewports));

    let routes = [...input.routes];
    if (
      routes.length === 0 &&
      input.userStories.length === 0 &&
      input.acceptanceCriteria.length === 0 &&
      input.behaviors.length === 0
    ) {
      // Discover routes from the latest repository analysis when available.
      const analysisRes = await this.database.query<{ api_endpoints: unknown }>(
        `SELECT api_endpoints
         FROM repository_analyses
         WHERE repository_id = $1 AND organization_id = $2
         ORDER BY created_at DESC
         LIMIT 1`,
        [repo.id, repo.organization_id],
      );
      const rawEndpoints = analysisRes.rows[0]?.api_endpoints;
      if (Array.isArray(rawEndpoints)) {
        const discovered = rawEndpoints
          .map((item) =>
            typeof item === 'object' && item !== null && typeof (item as Record<string, unknown>).path === 'string'
              ? String((item as Record<string, unknown>).path)
              : null,
          )
          .filter((p): p is string => Boolean(p && !p.startsWith('/api/')))
          .slice(0, 6);
        routes = discovered;
      }
      if (routes.length === 0) {
        routes = ['/', '/login', '/dashboard'];
      }
    }

    const runId = randomUUID();
    const scenarios = generateBrowserScenarios({
      routes,
      userStories: input.userStories,
      acceptanceCriteria: input.acceptanceCriteria,
      behaviors: input.behaviors,
      baseUrl: input.baseUrl,
    });

    const results = executePlaywrightScenarios({
      scenarios,
      browsers: uniqueBrowsers,
      viewports: uniqueViewports,
      simulatedFailures: input.simulatedFailures,
    });

    const artifacts = captureBrowserArtifacts({
      runId,
      scenarios,
      results,
      browsers: uniqueBrowsers,
      viewports: uniqueViewports,
      simulatedFailures: input.simulatedFailures,
    });

    const passed = results.filter((r) => r.status === 'passed').length;
    const failed = results.filter((r) => r.status === 'failed').length;
    const skipped = results.filter((r) => r.status === 'skipped').length;
    const totalDurationMs = results.reduce((sum, r) => sum + r.durationMs, 0);
    const coverage = computeCategoryCoverage(scenarios);
    const summary: E2ERunSummary = {
      scenariosTotal: scenarios.length,
      executionsTotal: results.length,
      passed,
      failed,
      skipped,
      passRatePercent:
        results.length > 0 ? Math.round((passed / results.length) * 1000) / 10 : 100,
      totalDurationMs,
      screenshotCount: artifacts.screenshots.length,
      failureScreenshotCount: artifacts.failureScreenshots.length,
      consoleErrorCount: artifacts.consoleErrors.length,
      failedRequestCount: artifacts.failedRequests.length,
      traceCount: artifacts.traces.length,
      failureTraceCount: artifacts.failureTraces.length,
      coveredCategories: coverage.coveredCategories,
      missingCategories: coverage.missingCategories,
    };

    const inputsPayload: E2ERunInputs = {
      routes,
      userStories: input.userStories,
      acceptanceCriteria: input.acceptanceCriteria,
      behaviors: input.behaviors,
      baseUrl: input.baseUrl ?? null,
    };

    const status: E2ERunStatus = failed > 0 ? 'failed' : 'completed';

    const insertRes = await this.database.query<E2ERunRow>(
      `INSERT INTO e2e_test_runs (
        id, organization_id, repository_id, triggered_by, base_url, status,
        browsers, viewports, inputs, scenarios, results, artifacts, summary,
        started_at, finished_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb, $13::jsonb,
        NOW(), NOW()
      )
      RETURNING *`,
      [
        runId,
        repo.organization_id,
        repo.id,
        actorUserId,
        input.baseUrl ?? null,
        status,
        JSON.stringify(uniqueBrowsers),
        JSON.stringify(uniqueViewports),
        JSON.stringify(inputsPayload),
        JSON.stringify(scenarios),
        JSON.stringify(results),
        JSON.stringify(artifacts ?? emptyArtifacts()),
        JSON.stringify(summary),
      ],
    );

    return toResponse(insertRes.rows[0]);
  }

  async listE2ERuns(
    actorUserId: string,
    rawRepositoryId: string,
  ): Promise<E2ERunListResponse> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const res = await this.database.query<E2ERunRow>(
      `SELECT * FROM e2e_test_runs
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY created_at DESC
       LIMIT 50`,
      [repo.id, repo.organization_id],
    );
    return {
      repositoryId: repo.id,
      runs: res.rows.map(toResponse),
    };
  }

  async getE2ERun(actorUserId: string, rawRunId: string): Promise<E2ERunResponse> {
    const runId = assertValidOrganizationId(rawRunId);
    const res = await this.database.query<E2ERunRow>(
      `SELECT * FROM e2e_test_runs WHERE id = $1 LIMIT 1`,
      [runId],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('E2E test run not found.');
    }
    await this.organizationsService.requireMembershipOrNotFound(actorUserId, row.organization_id);
    return toResponse(row);
  }

  async getE2ERunArtifacts(
    actorUserId: string,
    rawRunId: string,
  ): Promise<E2ERunArtifactsResponse> {
    const run = await this.getE2ERun(actorUserId, rawRunId);
    return {
      runId: run.runId,
      repositoryId: run.repositoryId,
      status: run.status,
      artifacts: run.artifacts,
      summary: {
        screenshotCount: run.summary.screenshotCount,
        failureScreenshotCount: run.summary.failureScreenshotCount,
        consoleErrorCount: run.summary.consoleErrorCount,
        failedRequestCount: run.summary.failedRequestCount,
        traceCount: run.summary.traceCount,
        failureTraceCount: run.summary.failureTraceCount,
      },
    };
  }
}
