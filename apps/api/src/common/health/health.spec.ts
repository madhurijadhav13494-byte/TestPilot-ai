import { mkdtemp, rm } from 'node:fs/promises';
import * as net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import type { EnvConfig } from '../config/env.schema';
import { SecretsService } from '../config/secrets';
import { DatabaseHealthStatus, DatabaseService } from '../database';
import { MetricsService } from '../monitoring';
import { ORGANIZATION_ID_HEADER, ORGANIZATION_ROLES, ROLE_LABELS, RbacService } from '../rbac';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { checkRedisHealth } from './redis-health.util';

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

async function startFakeRespServer(
  handler: (data: string, socket: net.Socket) => void,
): Promise<{ port: number; close: () => Promise<void> }> {
  const server = net.createServer((socket) => {
    socket.on('data', (chunk) => handler(chunk.toString('utf8'), socket));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    port,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

describe('HealthModule', () => {
  const healthyDatabase: DatabaseHealthStatus = {
    status: 'ok',
    latencyMs: 3,
    database: 'teatpilot',
    serverVersion: '16.6',
    migrations: {
      table: 'schema_migrations',
      tableExists: true,
      directory: '/app/db/migrations',
      appliedCount: 1,
      pendingCount: 0,
      applied: ['0001_initial_auth_and_orgs.sql'],
      pending: [],
      latest: '0001_initial_auth_and_orgs.sql',
    },
  };

  const rbacStatus = {
    status: 'ok' as const,
    roles: ORGANIZATION_ROLES,
    roleLabels: ROLE_LABELS,
    organizationHeader: ORGANIZATION_ID_HEADER,
    tenantIsolationEnforced: true as const,
  };

  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'teatpilot-health-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('pings Redis over RESP and handles healthy response, auth, and unreachable port', async () => {
    const server = await startFakeRespServer((data, socket) => {
      if (data.includes('PING')) {
        socket.write('+PONG\r\n');
      }
    });

    try {
      const okResult = await checkRedisHealth(`redis://127.0.0.1:${server.port}`, 1000);
      expect(okResult.status).toBe('ok');
      expect(okResult.type).toBe('redis');
      expect(okResult.response).toBe('PONG');
    } finally {
      await server.close();
    }

    const authServer = await startFakeRespServer((data, socket) => {
      if (data.includes('AUTH')) {
        socket.write('+OK\r\n');
      } else if (data.includes('PING')) {
        socket.write('+PONG\r\n');
      }
    });

    try {
      const authOk = await checkRedisHealth(`redis://:secretpass@127.0.0.1:${authServer.port}`, 1000);
      expect(authOk.status).toBe('ok');
    } finally {
      await authServer.close();
    }

    const closedPortResult = await checkRedisHealth(`redis://127.0.0.1:${server.port}`, 500);
    expect(closedPortResult.status).toBe('error');
    expect(closedPortResult.error).toBeDefined();
  });

  it('returns 200 with real database, cache, storage, rbac, monitoring, and secrets health', async () => {
    const server = await startFakeRespServer((data, socket) => {
      if (data.includes('PING')) socket.write('+PONG\r\n');
    });

    try {
      const config = new ConfigService<EnvConfig, true>({
        NODE_ENV: 'test',
        REDIS_URL: `redis://127.0.0.1:${server.port}`,
        REDIS_HEALTH_TIMEOUT_MS: 1000,
        DATABASE_URL: 'postgresql://teatpilot:teatpilot@localhost:5432/teatpilot',
        SESSION_SECRET: 'a-very-secure-session-secret-with-at-least-32-chars',
        ARTIFACTS_DIR: tempDir,
      } as EnvConfig);
      const database = {
        checkHealth: vi.fn(async () => healthyDatabase),
      } as unknown as DatabaseService;
      const rbac = {
        getStatus: vi.fn(() => rbacStatus),
      } as unknown as RbacService;
      const metrics = new MetricsService();
      const secrets = new SecretsService(config);

      const service = new HealthService(config, database, rbac, metrics, secrets);
      const controller = new HealthController(service);
      const res = createMockResponse();

      const health = await controller.getHealth(res);
      expect(res.status).toHaveBeenCalledWith(HttpStatus.OK);
      expect(health.status).toBe('ok');
      expect(health.service).toBe('api');
      expect(health.database).toEqual(healthyDatabase);
      expect(health.cache).toMatchObject({ status: 'ok', type: 'redis', response: 'PONG' });
      expect(health.storage).toMatchObject({ status: 'ok', type: 'filesystem', writable: true });
      expect(health.rbac).toEqual(rbacStatus);
      expect(health.monitoring.status).toBe('ok');
      expect(health.secrets).toMatchObject({
        status: 'ok',
        source: 'environment',
        requiredCount: 3,
        missingRequired: [],
      });

      const cacheRes = createMockResponse();
      const cacheHealth = await controller.getCacheHealth(cacheRes);
      expect(cacheRes.status).toHaveBeenCalledWith(HttpStatus.OK);
      expect(cacheHealth.status).toBe('ok');

      const storageRes = createMockResponse();
      const storageHealth = await controller.getStorageHealth(storageRes);
      expect(storageRes.status).toHaveBeenCalledWith(HttpStatus.OK);
      expect(storageHealth.writable).toBe(true);
    } finally {
      await server.close();
    }
  });

  it('returns 503 when Redis cache is unreachable', async () => {
    const config = new ConfigService<EnvConfig, true>({
      NODE_ENV: 'test',
      REDIS_URL: 'redis://127.0.0.1:1',
      REDIS_HEALTH_TIMEOUT_MS: 500,
      DATABASE_URL: 'postgresql://teatpilot:teatpilot@localhost:5432/teatpilot',
      SESSION_SECRET: 'a-very-secure-session-secret-with-at-least-32-chars',
      ARTIFACTS_DIR: tempDir,
    } as EnvConfig);
    const database = {
      checkHealth: vi.fn(async () => healthyDatabase),
    } as unknown as DatabaseService;
    const rbac = {
      getStatus: vi.fn(() => rbacStatus),
    } as unknown as RbacService;
    const service = new HealthService(
      config,
      database,
      rbac,
      new MetricsService(),
      new SecretsService(config),
    );
    const controller = new HealthController(service);
    const res = createMockResponse();

    const health = await controller.getHealth(res);
    expect(res.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(health.status).toBe('error');
    expect(health.database.status).toBe('ok');
    expect(health.cache.status).toBe('error');
    expect(health.storage.status).toBe('ok');
  });
});
