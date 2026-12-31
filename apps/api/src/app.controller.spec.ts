import { HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { AppController } from './app.controller';
import { EnvConfig } from './common/config';
import { DatabaseHealthStatus, DatabaseService } from './common/database';
import { ORGANIZATION_ID_HEADER, ORGANIZATION_ROLES, ROLE_LABELS, RbacService } from './common/rbac';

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

  const rbacStatus = {
    status: 'ok' as const,
    roles: ORGANIZATION_ROLES,
    roleLabels: ROLE_LABELS,
    organizationHeader: ORGANIZATION_ID_HEADER,
    tenantIsolationEnforced: true as const,
  };

  const createRbacService = () =>
    ({
      getStatus: vi.fn(() => rbacStatus),
    }) as unknown as RbacService;

  it('returns healthy status payload with environment, database migrations, and rbac status', async () => {
    const configService = new ConfigService<EnvConfig, true>({ NODE_ENV: 'test' } as EnvConfig);
    const databaseService = {
      checkHealth: vi.fn(async () => healthyDatabase),
    } as unknown as DatabaseService;
    const controller = new AppController(configService, databaseService, createRbacService());
    const res = createMockResponse();

    const result = await controller.getHealth(res);
    expect(res.status).toHaveBeenCalledWith(HttpStatus.OK);
    expect(result.status).toBe('ok');
    expect(result.service).toBe('api');
    expect(result.env).toBe('test');
    expect(typeof result.timestamp).toBe('string');
    expect(result.database).toEqual(healthyDatabase);
    expect(result.rbac).toEqual(rbacStatus);
  });

  it('returns 503 when PostgreSQL is unavailable', async () => {
    const configService = new ConfigService<EnvConfig, true>({ NODE_ENV: 'test' } as EnvConfig);
    const failedDatabase: DatabaseHealthStatus = {
      status: 'error',
      latencyMs: 12,
      error: 'connect ECONNREFUSED postgres:5432',
    };
    const databaseService = {
      checkHealth: vi.fn(async () => failedDatabase),
    } as unknown as DatabaseService;
    const controller = new AppController(configService, databaseService, createRbacService());
    const res = createMockResponse();

    const result = await controller.getHealth(res);
    expect(res.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(result.status).toBe('error');
    expect(result.database).toEqual(failedDatabase);
    expect(result.rbac).toEqual(rbacStatus);
  });

  it('returns dedicated database health status for /health/database', async () => {
    const configService = new ConfigService<EnvConfig, true>({ NODE_ENV: 'test' } as EnvConfig);
    const databaseService = {
      checkHealth: vi.fn(async () => healthyDatabase),
    } as unknown as DatabaseService;
    const controller = new AppController(configService, databaseService, createRbacService());
    const res = createMockResponse();

    const result = await controller.getDatabaseHealth(res);
    expect(res.status).toHaveBeenCalledWith(HttpStatus.OK);
    expect(result).toEqual(healthyDatabase);
  });
});
