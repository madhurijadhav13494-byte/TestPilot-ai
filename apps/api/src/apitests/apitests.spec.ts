import { ForbiddenException, NotFoundException, NotImplementedException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import { describe, expect, it } from 'vitest';
import type { DatabaseService } from '../common/database';
import { OrganizationsService } from '../organizations';
import { ApiTestsService } from './apitests.service';
import {
  discoverEndpointsFromSource,
  importOpenApiSpec,
  isGraphQlSpecInput,
} from './discovery';
import { buildApiTestReport } from './report';
import { validateEndpoint } from './validation';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const USER_ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_VIEWER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

const SAMPLE_OPENAPI = {
  openapi: '3.0.3',
  info: { title: 'Users API', version: '1.0.0' },
  servers: [{ url: 'https://api.example.com' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer' },
    },
    schemas: {
      User: {
        type: 'object',
        required: ['id', 'email'],
        properties: {
          id: { type: 'string' },
          email: { type: 'string' },
        },
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/users/{id}': {
      get: {
        operationId: 'getUser',
        summary: 'Fetch user by id',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'User found',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/User' },
              },
            },
          },
          '404': { description: 'Not found' },
        },
      },
    },
  },
};

describe('API Testing Engine (T089-T092)', () => {
  it('imports OpenAPI specs and discovers endpoints from source files (T089)', () => {
    const imported = importOpenApiSpec(SAMPLE_OPENAPI);
    expect(imported.title).toBe('Users API');
    expect(imported.baseUrl).toBe('https://api.example.com');
    expect(imported.securitySchemes).toEqual(['bearerAuth']);
    expect(imported.endpoints).toHaveLength(1);
    expect(imported.endpoints[0].requiresAuth).toBe(true);
    expect(imported.endpoints[0].responses[0].schema?.required).toEqual(['id', 'email']);

    const discovered = discoverEndpointsFromSource([
      {
        path: 'src/users.controller.ts',
        content: `
          @Controller('users')
          @UseGuards(SessionAuthGuard)
          export class UsersController {
            @Get(':id') getOne() {}
            @Post() create() {}
          }
        `,
      },
    ]);
    expect(discovered.map((d) => `${d.method} ${d.path}`)).toEqual([
      'GET /users/:id',
      'POST /users',
    ]);
    expect(discovered[0].requiresAuth).toBe(true);
  });

  it('validates method, parameter, header, status, schema, auth, invalid input, and error response (T090)', () => {
    const [endpoint] = importOpenApiSpec(SAMPLE_OPENAPI).endpoints;

    const passResult = validateEndpoint(endpoint, {
      method: 'GET',
      path: '/users/{id}',
      requestParams: { id: 'u-1' },
      statusCode: 200,
      responseHeaders: { 'content-type': 'application/json; charset=utf-8' },
      responseBody: { id: 'u-1', email: 'dev@example.com' },
      durationMs: 42,
      unauthenticatedStatusCode: 401,
      invalidInputStatusCode: 400,
      invalidInputBody: { statusCode: 400, message: 'Bad request' },
    });

    expect(passResult.status).toBe('passed');
    expect(passResult.checks.map((c) => c.category)).toEqual([
      'method',
      'parameter',
      'header',
      'status',
      'schema',
      'auth',
      'invalid_input',
      'error_response',
    ]);

    const failResult = validateEndpoint(endpoint, {
      method: 'GET',
      path: '/users/{id}',
      requestParams: {},
      statusCode: 500,
      responseHeaders: { 'content-type': 'text/plain' },
      responseBody: { id: 'u-1' },
      durationMs: 750,
      unauthenticatedStatusCode: 200,
      invalidInputStatusCode: 200,
    });

    expect(failResult.status).toBe('failed');
    expect(failResult.failedCount).toBeGreaterThanOrEqual(5);

    const report = buildApiTestReport([passResult, failResult], 500);
    expect(report.endpointsTotal).toBe(2);
    expect(report.responseTime.slaBreaches).toBe(1);
    expect(report.responseTime.maxMs).toBe(750);
    expect(report.responseTime.minMs).toBe(42);
    expect(report.categoryBreakdown).toHaveLength(8);
  });

  it('persists and retrieves API test runs with tenant isolation (T092)', async () => {
    let seq = 0;
    const runs: Array<Record<string, unknown>> = [];
    const members = [
      { organization_id: ORG_A, user_id: USER_ADMIN_A, role: 'admin' },
      { organization_id: ORG_A, user_id: USER_VIEWER_A, role: 'viewer' },
      { organization_id: ORG_B, user_id: USER_ADMIN_B, role: 'admin' },
    ];

    const db = {
      query: async <T extends QueryResultRow = QueryResultRow>(
        text: string,
        values: unknown[] = [],
      ): Promise<QueryResult<T>> => {
        const sql = text.replace(/\s+/g, ' ').trim();
        if (sql.startsWith('SELECT om.role FROM organization_members')) {
          const m = members.find((r) => r.organization_id === values[0] && r.user_id === values[1]);
          return makeResult((m ? [{ role: m.role }] : []) as unknown as T[]);
        }
        if (sql.startsWith('SELECT id, organization_id, full_name FROM repositories')) {
          return makeResult([
            { id: REPO_A, organization_id: ORG_A, full_name: 'org-a/users-api' },
          ] as unknown as T[]);
        }
        if (sql.startsWith('SELECT id, endpoints FROM repository_analyses')) {
          return makeResult([
            {
              id: '66666666-6666-4666-8666-666666666601',
              endpoints: [{ method: 'GET', path: '/api/v1/health', handler: 'health' }],
            },
          ] as unknown as T[]);
        }
        if (sql.startsWith('INSERT INTO api_test_runs')) {
          const row = {
            id: `99999999-9999-4999-8999-${String(++seq).padStart(12, '0')}`,
            organization_id: values[0],
            repository_id: values[1],
            analysis_id: values[2],
            execution_id: null,
            triggered_by: values[3],
            source_type: values[4],
            base_url: values[5],
            status: 'completed',
            sla_threshold_ms: values[6],
            endpoints: JSON.parse(String(values[7])),
            results: JSON.parse(String(values[8])),
            report: JSON.parse(String(values[9])),
            summary: JSON.parse(String(values[10])),
            error: null,
            started_at: new Date(),
            finished_at: new Date(),
            created_at: new Date(),
            updated_at: new Date(),
          };
          runs.push(row);
          return makeResult([row] as unknown as T[]);
        }
        if (sql.startsWith('SELECT * FROM api_test_runs WHERE id = $1')) {
          const found = runs.find((r) => r.id === values[0]);
          return makeResult((found ? [found] : []) as unknown as T[]);
        }
        if (sql.startsWith('SELECT * FROM api_test_runs WHERE repository_id = $1')) {
          const found = runs.filter((r) => r.repository_id === values[0] && r.organization_id === values[1]);
          return makeResult(found as unknown as T[]);
        }
        return makeResult([] as unknown as T[]);
      },
    } as unknown as DatabaseService;

    const orgs = new OrganizationsService(db);
    const service = new ApiTestsService(db, orgs);

    await expect(service.runApiTests(USER_VIEWER_A, REPO_A, {})).rejects.toThrow(
      ForbiddenException,
    );

    const run = await service.runApiTests(USER_ADMIN_A, REPO_A, {
      openApiSpec: SAMPLE_OPENAPI,
      slaThresholdMs: 250,
      observations: [
        {
          method: 'GET',
          path: '/users/{id}',
          requestParams: { id: 'u-1' },
          statusCode: 200,
          responseHeaders: { 'content-type': 'application/json' },
          responseBody: { id: 'u-1', email: 'qa@example.com' },
          durationMs: 35,
          unauthenticatedStatusCode: 401,
          invalidInputStatusCode: 400,
          invalidInputBody: { statusCode: 400, message: 'invalid' },
        },
      ],
    });

    expect(run.sourceType).toBe('openapi');
    expect(run.summary.endpointsTotal).toBe(1);
    expect(run.summary.endpointsPassed).toBe(1);
    expect(run.summary.passRatePercent).toBe(100);
    expect(run.report.responseTime.avgMs).toBe(35);

    const fetched = await service.getApiTestRun(USER_ADMIN_A, run.runId);
    expect(fetched.runId).toBe(run.runId);

    // Cross-tenant outsider gets 404
    await expect(service.getApiTestRun(USER_ADMIN_B, run.runId)).rejects.toThrow(
      NotFoundException,
    );

    // Falls back to real stored repository analysis endpoints when no spec supplied
    const analysisRun = await service.runApiTests(USER_ADMIN_A, REPO_A, {});
    expect(analysisRun.sourceType).toBe('analysis');
    expect(analysisRun.protocol).toBe('rest');
    expect(analysisRun.roadmap.graphql.status).toBe('future_enhancement');
    expect(analysisRun.roadmap.graphql.supported).toBe(false);
    expect(analysisRun.endpoints[0].path).toBe('/api/v1/health');
  });

  it('validates parameter types and required request headers (TEA-23)', () => {
    const endpoint = importOpenApiSpec({
      openapi: '3.0.3',
      info: { title: 'Typed Params API', version: '1.0.0' },
      paths: {
        '/items/{itemId}': {
          post: {
            parameters: [
              { name: 'itemId', in: 'path', required: true, schema: { type: 'integer' } },
              { name: 'x-trace-id', in: 'header', required: true, schema: { type: 'string' } },
            ],
            requestBody: {
              content: {
                'application/json': {
                  schema: { type: 'object', required: ['name'] },
                },
              },
            },
            responses: { '201': { description: 'Created' } },
          },
        },
      },
    }).endpoints[0];

    const failed = validateEndpoint(endpoint, {
      method: 'POST',
      path: '/items/{itemId}',
      requestParams: { itemId: 'not-an-int' },
      requestHeaders: { 'x-trace-id': 'trace-1' },
      statusCode: 201,
      responseHeaders: { 'content-type': 'application/json' },
      responseBody: { ok: true },
      durationMs: 18,
    });

    const paramCheck = failed.checks.find((c) => c.category === 'parameter');
    expect(paramCheck?.passed).toBe(false);
    expect(paramCheck?.message).toContain('expected integer');

    const headerCheck = failed.checks.find((c) => c.category === 'header');
    expect(headerCheck?.passed).toBe(false);
    expect(headerCheck?.message).toContain('Content-Type');
  });

  it('exposes REST capabilities, discovers endpoints, and marks GraphQL as future enhancement (TEA-23)', async () => {
    const members = [
      { organization_id: ORG_A, user_id: USER_ADMIN_A, role: 'admin' },
      { organization_id: ORG_B, user_id: USER_ADMIN_B, role: 'admin' },
    ];
    const db = {
      query: async <T extends QueryResultRow = QueryResultRow>(
        text: string,
        values: unknown[] = [],
      ): Promise<QueryResult<T>> => {
        const sql = text.replace(/\s+/g, ' ').trim();
        if (sql.startsWith('SELECT om.role FROM organization_members')) {
          const m = members.find((r) => r.organization_id === values[0] && r.user_id === values[1]);
          return makeResult((m ? [{ role: m.role }] : []) as unknown as T[]);
        }
        if (sql.startsWith('SELECT id, organization_id, full_name FROM repositories')) {
          return makeResult([
            { id: REPO_A, organization_id: ORG_A, full_name: 'org-a/users-api' },
          ] as unknown as T[]);
        }
        if (sql.startsWith('SELECT id, endpoints FROM repository_analyses')) {
          return makeResult([
            {
              id: '66666666-6666-4666-8666-666666666601',
              endpoints: [{ method: 'GET', path: '/api/v1/items', handler: 'listItems' }],
            },
          ] as unknown as T[]);
        }
        return makeResult([] as unknown as T[]);
      },
    } as unknown as DatabaseService;

    const service = new ApiTestsService(db, new OrganizationsService(db));
    const caps = service.getCapabilities();
    expect(caps.protocols.rest.status).toBe('implemented');
    expect(caps.protocols.rest.supported).toBe(true);
    expect(caps.protocols.graphql.status).toBe('future_enhancement');
    expect(caps.protocols.graphql.supported).toBe(false);
    expect(caps.validationCategories).toHaveLength(8);

    const preview = await service.discoverEndpoints(USER_ADMIN_A, REPO_A, {
      openApiSpec: SAMPLE_OPENAPI,
    });
    expect(preview.sourceType).toBe('openapi');
    expect(preview.total).toBe(1);
    expect(preview.title).toBe('Users API');
    expect(preview.roadmap.graphql.status).toBe('future_enhancement');

    const storedPreview = await service.discoverEndpoints(USER_ADMIN_A, REPO_A, {});
    expect(storedPreview.sourceType).toBe('analysis');
    expect(storedPreview.endpoints[0].path).toBe('/api/v1/items');

    await expect(service.discoverEndpoints(USER_ADMIN_B, REPO_A, {})).rejects.toThrow(
      NotFoundException,
    );

    expect(isGraphQlSpecInput('type Query { user(id: ID!): User }')).toBe(true);
    await expect(
      service.runApiTests(USER_ADMIN_A, REPO_A, { protocol: 'graphql' }),
    ).rejects.toThrow(NotImplementedException);
    await expect(
      service.discoverEndpoints(USER_ADMIN_A, REPO_A, {
        openApiSpec: 'type Query { users: [User!]! }',
      }),
    ).rejects.toThrow(NotImplementedException);
  });
});
