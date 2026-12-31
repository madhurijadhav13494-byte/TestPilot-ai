import { HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { AppController } from './app.controller';
import { DatabaseHealthStatus } from './common/database';
import { HealthResponse, HealthService } from './common/health';
import { ORGANIZATION_ID_HEADER, ORGANIZATION_ROLES, ROLE_LABELS } from './common/rbac';

function createMockResponse() {
  const res = {
    statusCode: 200,
    status: vi.fn((code: number) => {
      res.statusCode = code;
      return res;
    }),
  };
  return res as unknown as Response & { statusCode: number; status: ReturnType<typeof vi.fn> };
}

describe('AppController', () => {
  const healthyDatabase: DatabaseHealthStatus = {
    status: 'ok',
    latencyMs: 3,
    database: 'teatpilot',
    serverVersion: '16.6',
    migrations: {
      table: 'schema_migrations',
      tableExists: true,
      directory: '/app/db/migrations',
      appliedCount: 2,
      pendingCount: 0,
      applied: ['0001_users.sql', '0002_organizations.sql'],
      pending: [],
      latest: '0002_organizations.sql',
    },
  };

  const healthyPayload: HealthResponse = {
    status: 'ok',
    service: 'api',
    env: 'test',
    timestamp: '2026-12-31T10:00:00.000Z',
    uptimeSeconds: 12,
    database: healthyDatabase,
    cache: {
      status: 'ok',
      type: 'redis',
      latencyMs: 2,
      response: 'PONG',
    },
    storage: {
      status: 'ok',
      type: 'filesystem',
      path: '/tmp/teatpilot-artifacts',
      writable: true,
      latencyMs: 1,
    },
    deployment: {
      status: 'ok',
      activeEnvironment: 'test',
      pipelineConfigured: true,
      pipelinePath: '.github/workflows/deploy.yml',
      environments: ['dev', 'staging', 'production'],
    },
    backup: {
      status: 'ok',
      scriptAvailable: true,
      scriptPath: 'db/backup/backup.sh',
      backupDir: '/tmp/teatpilot-backups',
      backupDirWritable: true,
      retentionDays: 14,
      backupCount: 0,
      latestBackup: null,
      latencyMs: 1,
    },
    rbac: {
      status: 'ok',
      roles: ORGANIZATION_ROLES,
      roleLabels: ROLE_LABELS,
      organizationHeader: ORGANIZATION_ID_HEADER,
      tenantIsolationEnforced: true,
    },
    monitoring: {
      status: 'ok',
      totalRequests: 10,
      totalErrors: 0,
      errorRatePercent: 0,
      activeAlerts: 0,
      registeredHooks: 1,
      uptimeSeconds: 12,
    },
    secrets: {
      status: 'ok',
      source: 'environment',
      loadedCount: 3,
      requiredCount: 3,
      missingRequired: [],
    },
  };

  it('delegates /health to HealthService and returns 200 when healthy', async () => {
    const healthService = {
      getHealth: vi.fn(async () => healthyPayload),
      checkDatabase: vi.fn(async () => healthyDatabase),
    } as unknown as HealthService;
    const controller = new AppController(healthService);
    const res = createMockResponse();

    const result = await controller.getHealth(res);
    expect(res.status).toHaveBeenCalledWith(HttpStatus.OK);
    expect(result).toEqual(healthyPayload);
  });

  it('returns 503 when HealthService reports error status', async () => {
    const failedPayload: HealthResponse = {
      ...healthyPayload,
      status: 'error',
      database: {
        status: 'error',
        latencyMs: 12,
        error: 'connect ECONNREFUSED postgres:5432',
      },
    };
    const healthService = {
      getHealth: vi.fn(async () => failedPayload),
    } as unknown as HealthService;
    const controller = new AppController(healthService);
    const res = createMockResponse();

    const result = await controller.getHealth(res);
    expect(res.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(result).toEqual(failedPayload);
  });

  it('returns dedicated database health status for /health/database', async () => {
    const healthService = {
      checkDatabase: vi.fn(async () => healthyDatabase),
    } as unknown as HealthService;
    const controller = new AppController(healthService);
    const res = createMockResponse();

    const result = await controller.getDatabaseHealth(res);
    expect(res.status).toHaveBeenCalledWith(HttpStatus.OK);
    expect(result).toEqual(healthyDatabase);
  });
});
