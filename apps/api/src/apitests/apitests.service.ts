import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  NotImplementedException,
} from '@nestjs/common';
import { DatabaseService } from '../common/database';
import { assertValidOrganizationId } from '../common/rbac';
import { OrganizationsService } from '../organizations';
import { createApiTestRunSchema, discoverEndpointsSchema } from './apitests.schemas';
import {
  API_TESTING_CAPABILITIES,
  type ApiTestRunListResponse,
  type ApiTestRunResponse,
  type ApiTestRunSourceType,
  type ApiTestRunStatus,
  type ApiTestRunSummary,
  type ApiTestingCapabilitiesResponse,
  type DiscoverEndpointsResponse,
} from './apitests.types';
import {
  discoverEndpointsFromSource,
  importOpenApiSpec,
  isGraphQlSpecInput,
  mergeDiscoveredEndpoints,
  type DiscoveredApiEndpoint,
  type HttpMethod,
} from './discovery';
import { buildApiTestReport, type ApiTestReport } from './report';
import { validateEndpoint, type ApiObservation, type EndpointValidationResult } from './validation';

interface ApiTestRunRow {
  id: string;
  organization_id: string;
  repository_id: string;
  analysis_id: string | null;
  execution_id: string | null;
  triggered_by: string | null;
  source_type: string;
  base_url: string | null;
  status: string;
  sla_threshold_ms: number;
  endpoints: DiscoveredApiEndpoint[] | null;
  results: EndpointValidationResult[] | null;
  report: ApiTestReport | null;
  summary: Partial<ApiTestRunSummary> | null;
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

function toResponse(row: ApiTestRunRow): ApiTestRunResponse {
  const report = row.report ?? buildApiTestReport([], row.sla_threshold_ms || 500);
  const summary = row.summary ?? {};
  return {
    id: row.id,
    runId: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    analysisId: row.analysis_id,
    executionId: row.execution_id,
    triggeredBy: row.triggered_by,
    sourceType: (row.source_type as ApiTestRunSourceType) || 'discovery',
    protocol: 'rest',
    baseUrl: row.base_url,
    status: (row.status as ApiTestRunStatus) || 'completed',
    slaThresholdMs: Number(row.sla_threshold_ms ?? 500),
    endpoints: Array.isArray(row.endpoints) ? row.endpoints : [],
    results: Array.isArray(row.results) ? row.results : [],
    report,
    summary: {
      endpointsTotal: Number(summary.endpointsTotal ?? report.endpointsTotal),
      endpointsPassed: Number(summary.endpointsPassed ?? report.endpointsPassed),
      endpointsFailed: Number(summary.endpointsFailed ?? report.endpointsFailed),
      checksTotal: Number(summary.checksTotal ?? report.checksTotal),
      checksPassed: Number(summary.checksPassed ?? report.checksPassed),
      checksFailed: Number(summary.checksFailed ?? report.checksFailed),
      passRatePercent: Number(summary.passRatePercent ?? report.passRatePercent),
      avgLatencyMs: Number(summary.avgLatencyMs ?? report.responseTime.avgMs),
      p95LatencyMs: Number(summary.p95LatencyMs ?? report.responseTime.p95Ms),
      slaBreaches: Number(summary.slaBreaches ?? report.responseTime.slaBreaches),
    },
    roadmap: {
      graphql: API_TESTING_CAPABILITIES.protocols.graphql,
    },
    error: row.error ?? null,
    startedAt: toIso(row.started_at) ?? new Date().toISOString(),
    finishedAt: toIso(row.finished_at),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

function normalizeAnalysisEndpoints(
  rawEndpoints: unknown,
): DiscoveredApiEndpoint[] {
  if (!Array.isArray(rawEndpoints)) return [];
  const results: DiscoveredApiEndpoint[] = [];
  for (const item of rawEndpoints) {
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const methodRaw = typeof obj.method === 'string' ? obj.method.trim().toUpperCase() : 'GET';
    const method = (['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(methodRaw)
      ? methodRaw
      : 'GET') as HttpMethod;
    const path = typeof obj.path === 'string' && obj.path.trim().length > 0
      ? obj.path.trim()
      : null;
    if (!path) continue;
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    const pathParams = Array.from(cleanPath.matchAll(/[:{]([a-zA-Z0-9_]+)\}?/g)).map((m) => ({
      name: m[1],
      in: 'path' as const,
      required: true,
      schema: { type: 'string' },
    }));
    results.push({
      method,
      path: cleanPath,
      summary: typeof obj.handler === 'string' ? `Handler: ${obj.handler}` : undefined,
      source: 'analysis',
      parameters: pathParams,
      requestHeaders:
        method === 'POST' || method === 'PUT' || method === 'PATCH' ? ['Content-Type'] : [],
      responses: [
        { statusCode: method === 'POST' ? 201 : 200, contentType: 'application/json' },
      ],
      requiresAuth: false,
      authSchemes: [],
      tags: [],
    });
  }
  return results;
}

@Injectable()
export class ApiTestsService {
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
      throw new NotFoundException('Repository not found');
    }
    const membership = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      repo.organization_id,
    );
    return { repo, role: membership.role };
  }

  private assertRestProtocol(protocol: string, openApiSpec?: unknown): void {
    if (protocol === 'graphql' || isGraphQlSpecInput(openApiSpec)) {
      throw new NotImplementedException({
        code: 'GRAPHQL_FUTURE_ENHANCEMENT',
        protocol: 'graphql',
        status: 'future_enhancement',
        implemented: false,
        message: API_TESTING_CAPABILITIES.protocols.graphql.message,
      });
    }
  }

  getCapabilities(): ApiTestingCapabilitiesResponse {
    return API_TESTING_CAPABILITIES;
  }

  private async resolveEndpointsForInput(
    repo: { id: string; organization_id: string },
    input: {
      baseUrl?: string;
      openApiSpec?: unknown;
      sourceFiles: Array<{ path: string; content: string }>;
      endpoints: Array<{
        method: HttpMethod;
        path: string;
        summary?: string;
        requiresAuth: boolean;
        authSchemes: string[];
        expectedStatus?: number;
      }>;
    },
  ): Promise<{
    endpoints: DiscoveredApiEndpoint[];
    sourceType: ApiTestRunSourceType;
    analysisId: string | null;
    title: string | null;
    baseUrl: string | null;
    securitySchemes: string[];
  }> {
    let resolvedBaseUrl = input.baseUrl ?? null;
    let analysisId: string | null = null;
    let title: string | null = null;
    let securitySchemes: string[] = [];

    const sourcesUsed = new Set<ApiTestRunSourceType>();
    const openApiEndpoints: DiscoveredApiEndpoint[] = [];
    if (input.openApiSpec !== undefined) {
      try {
        const imported = importOpenApiSpec(input.openApiSpec);
        openApiEndpoints.push(...imported.endpoints);
        resolvedBaseUrl = resolvedBaseUrl ?? imported.baseUrl;
        title = imported.title;
        securitySchemes = imported.securitySchemes;
        sourcesUsed.add('openapi');
      } catch (err) {
        throw new BadRequestException(
          err instanceof Error ? err.message : 'Invalid OpenAPI specification',
        );
      }
    }

    const sourceEndpoints =
      input.sourceFiles.length > 0 ? discoverEndpointsFromSource(input.sourceFiles) : [];
    if (sourceEndpoints.length > 0) sourcesUsed.add('discovery');

    const manualEndpoints: DiscoveredApiEndpoint[] = input.endpoints.map((ep) => {
      const cleanPath = ep.path.startsWith('/') ? ep.path : `/${ep.path}`;
      return {
        method: ep.method,
        path: cleanPath,
        summary: ep.summary,
        source: 'manual',
        parameters: Array.from(cleanPath.matchAll(/[:{]([a-zA-Z0-9_]+)\}?/g)).map((m) => ({
          name: m[1],
          in: 'path' as const,
          required: true,
          schema: { type: 'string' },
        })),
        requestHeaders:
          ep.method === 'POST' || ep.method === 'PUT' || ep.method === 'PATCH'
            ? ['Content-Type']
            : [],
        responses: [
          {
            statusCode: ep.expectedStatus ?? (ep.method === 'POST' ? 201 : 200),
            contentType: 'application/json',
          },
        ],
        requiresAuth: ep.requiresAuth,
        authSchemes: ep.authSchemes,
        tags: [],
      };
    });
    if (manualEndpoints.length > 0) sourcesUsed.add('manual');

    let analysisEndpoints: DiscoveredApiEndpoint[] = [];
    if (
      openApiEndpoints.length === 0 &&
      sourceEndpoints.length === 0 &&
      manualEndpoints.length === 0
    ) {
      const analysisRes = await this.database.query<{
        id: string;
        endpoints: unknown;
      }>(
        `SELECT id, endpoints
         FROM repository_analyses
         WHERE repository_id = $1 AND organization_id = $2
         ORDER BY created_at DESC
         LIMIT 1`,
        [repo.id, repo.organization_id],
      );
      const analysisRow = analysisRes.rows[0];
      if (analysisRow) {
        analysisId = analysisRow.id;
        analysisEndpoints = normalizeAnalysisEndpoints(analysisRow.endpoints);
        if (analysisEndpoints.length > 0) sourcesUsed.add('analysis');
      }
    }

    const endpoints = mergeDiscoveredEndpoints(
      openApiEndpoints,
      sourceEndpoints,
      manualEndpoints,
      analysisEndpoints,
    );

    const sourceType: ApiTestRunSourceType =
      sourcesUsed.size === 0
        ? 'discovery'
        : sourcesUsed.size === 1
          ? Array.from(sourcesUsed)[0]
          : 'mixed';

    return { endpoints, sourceType, analysisId, title, baseUrl: resolvedBaseUrl, securitySchemes };
  }

  async discoverEndpoints(
    actorUserId: string,
    rawRepositoryId: string,
    rawInput: unknown = {},
  ): Promise<DiscoverEndpointsResponse> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const parsed = discoverEndpointsSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => i.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid endpoint discovery payload',
        errors: details,
      });
    }

    this.assertRestProtocol(parsed.data.protocol, parsed.data.openApiSpec);
    const resolved = await this.resolveEndpointsForInput(repo, parsed.data);

    return {
      repositoryId: repo.id,
      sourceType: resolved.sourceType,
      protocol: 'rest',
      title: resolved.title,
      baseUrl: resolved.baseUrl,
      securitySchemes: resolved.securitySchemes,
      endpoints: resolved.endpoints,
      total: resolved.endpoints.length,
      roadmap: {
        graphql: API_TESTING_CAPABILITIES.protocols.graphql,
      },
    };
  }

  async runApiTests(
    actorUserId: string,
    rawRepositoryId: string,
    rawInput: unknown = {},
  ): Promise<ApiTestRunResponse> {
    const { repo, role } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot run API tests');
    }

    const parsed = createApiTestRunSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => i.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid API test run payload',
        errors: details,
      });
    }

    const input = parsed.data;
    this.assertRestProtocol(input.protocol, input.openApiSpec);

    const { endpoints, sourceType, analysisId, baseUrl: resolvedBaseUrl } =
      await this.resolveEndpointsForInput(repo, input);

    const observationsByKey = new Map<string, ApiObservation>();
    for (const obs of input.observations) {
      const cleanPath = obs.path.startsWith('/') ? obs.path : `/${obs.path}`;
      observationsByKey.set(`${obs.method} ${cleanPath}`, {
        ...obs,
        path: cleanPath,
      });
    }

    const results = endpoints.map((ep) =>
      validateEndpoint(ep, observationsByKey.get(`${ep.method} ${ep.path}`), {
        includeAuthTests: input.includeAuthTests,
        includeInvalidInputTests: input.includeInvalidInputTests,
      }),
    );

    const report = buildApiTestReport(results, input.slaThresholdMs);
    const summary: ApiTestRunSummary = {
      endpointsTotal: report.endpointsTotal,
      endpointsPassed: report.endpointsPassed,
      endpointsFailed: report.endpointsFailed,
      checksTotal: report.checksTotal,
      checksPassed: report.checksPassed,
      checksFailed: report.checksFailed,
      passRatePercent: report.passRatePercent,
      avgLatencyMs: report.responseTime.avgMs,
      p95LatencyMs: report.responseTime.p95Ms,
      slaBreaches: report.responseTime.slaBreaches,
    };

    const insertRes = await this.database.query<ApiTestRunRow>(
      `INSERT INTO api_test_runs (
         organization_id, repository_id, analysis_id, triggered_by,
         source_type, base_url, status, sla_threshold_ms,
         endpoints, results, report, summary, finished_at
       )
       VALUES (
         $1, $2, $3, $4,
         $5, $6, 'completed', $7,
         $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb, NOW()
       )
       RETURNING *`,
      [
        repo.organization_id,
        repo.id,
        analysisId,
        actorUserId,
        sourceType,
        resolvedBaseUrl,
        input.slaThresholdMs,
        JSON.stringify(endpoints),
        JSON.stringify(results),
        JSON.stringify(report),
        JSON.stringify(summary),
      ],
    );

    return toResponse(insertRes.rows[0]);
  }

  async listApiTestRuns(
    actorUserId: string,
    rawRepositoryId: string,
  ): Promise<ApiTestRunListResponse> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const res = await this.database.query<ApiTestRunRow>(
      `SELECT *
       FROM api_test_runs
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

  async getApiTestRun(actorUserId: string, rawRunId: string): Promise<ApiTestRunResponse> {
    const runId = assertValidOrganizationId(rawRunId);
    const res = await this.database.query<ApiTestRunRow>(
      `SELECT * FROM api_test_runs WHERE id = $1 LIMIT 1`,
      [runId],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('API test run not found');
    }
    await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      row.organization_id,
    );
    return toResponse(row);
  }
}
