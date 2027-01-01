import { chmod, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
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
import { extractWorkflowEnvironments, HealthService } from './health.service';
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
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      ),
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
      const authOk = await checkRedisHealth(
        `redis://:secretpass@127.0.0.1:${authServer.port}`,
        1000,
      );
      expect(authOk.status).toBe('ok');
    } finally {
      await authServer.close();
    }

    const closedPortResult = await checkRedisHealth(`redis://127.0.0.1:${server.port}`, 500);
    expect(closedPortResult.status).toBe('error');
    expect(closedPortResult.error).toBeDefined();
  });

  it('returns 200 with real database, cache, storage, deployment, backup, rbac, monitoring, and secrets health', async () => {
    const server = await startFakeRespServer((data, socket) => {
      if (data.includes('PING')) socket.write('+PONG\r\n');
    });

    try {
      const backupDir = join(tempDir, 'backups');
      const config = new ConfigService<EnvConfig, true>({
        NODE_ENV: 'test',
        REDIS_URL: `redis://127.0.0.1:${server.port}`,
        REDIS_HEALTH_TIMEOUT_MS: 1000,
        DATABASE_URL: 'postgresql://teatpilot:teatpilot@localhost:5432/teatpilot',
        SESSION_SECRET: 'a-very-secure-session-secret-with-at-least-32-chars',
        ARTIFACTS_DIR: tempDir,
        BACKUP_DIR: backupDir,
        BACKUP_RETENTION_DAYS: 14,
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
      expect(health.deployment).toMatchObject({
        status: 'ok',
        activeEnvironment: 'test',
        pipelineConfigured: true,
        pipelinePath: '.github/workflows/deploy.yml',
        environments: ['dev', 'staging', 'production'],
      });
      expect(health.backup).toMatchObject({
        status: 'ok',
        scriptAvailable: true,
        scriptPath: 'db/backup/backup.sh',
        backupDirWritable: true,
        retentionDays: 14,
        scheduleIntervalHours: 24,
        rtoHours: 4,
        rpoHours: 24,
        recoveryRunbookAvailable: true,
        recoveryRunbookPath: 'db/backup/RECOVERY.md',
        backupCount: 0,
        latestBackup: null,
      });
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

      const deploymentRes = createMockResponse();
      const deploymentHealth = await controller.getDeploymentHealth(deploymentRes);
      expect(deploymentRes.status).toHaveBeenCalledWith(HttpStatus.OK);
      expect(deploymentHealth.environments).toEqual(['dev', 'staging', 'production']);

      const backupRes = createMockResponse();
      const backupHealth = await controller.getBackupHealth(backupRes);
      expect(backupRes.status).toHaveBeenCalledWith(HttpStatus.OK);
      expect(backupHealth.scriptAvailable).toBe(true);
    } finally {
      await server.close();
    }
  });

  it('reports existing backup archives accurately and returns 503 for missing workflow or backup script', async () => {
    const olderArchive = join(tempDir, 'teatpilot-20261201T000000Z.dump');
    const newerArchive = join(tempDir, 'teatpilot-20261230T120000Z.sql.gz');
    await writeFile(olderArchive, 'older-dump-data', 'utf8');
    await writeFile(newerArchive, 'newer-compressed-sql-backup-payload', 'utf8');
    await utimes(olderArchive, new Date('2026-12-01T00:00:00Z'), new Date('2026-12-01T00:00:00Z'));
    await utimes(newerArchive, new Date('2026-12-30T12:00:00Z'), new Date('2026-12-30T12:00:00Z'));
    await writeFile(join(tempDir, 'notes.txt'), 'not-a-backup', 'utf8');

    const config = new ConfigService<EnvConfig, true>({
      NODE_ENV: 'staging',
      REDIS_URL: 'redis://127.0.0.1:6379',
      REDIS_HEALTH_TIMEOUT_MS: 500,
      DATABASE_URL: 'postgresql://teatpilot:teatpilot@localhost:5432/teatpilot',
      SESSION_SECRET: 'a-very-secure-session-secret-with-at-least-32-chars',
      ARTIFACTS_DIR: tempDir,
      BACKUP_DIR: tempDir,
      BACKUP_RETENTION_DAYS: 30,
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

    const backupRes = createMockResponse();
    const backup = await controller.getBackupHealth(backupRes);
    expect(backupRes.status).toHaveBeenCalledWith(HttpStatus.OK);
    expect(backup.backupCount).toBe(2);
    expect(backup.retentionDays).toBe(30);
    expect(backup.latestBackup).toMatchObject({
      file: 'teatpilot-20261230T120000Z.sql.gz',
      sizeBytes: 'newer-compressed-sql-backup-payload'.length,
    });

    const partialWorkflowPath = join(tempDir, 'deploy-partial.yml');
    await writeFile(
      partialWorkflowPath,
      'jobs:\n  deploy-dev:\n    environment:\n      name: dev\n',
      'utf8',
    );
    const nonExecScriptPath = join(tempDir, 'backup-not-exec.sh');
    await writeFile(nonExecScriptPath, '#!/usr/bin/env bash\n', 'utf8');
    await chmod(nonExecScriptPath, 0o644);

    const brokenConfig = new ConfigService<EnvConfig, true>({
      NODE_ENV: 'production',
      REDIS_URL: 'redis://127.0.0.1:6379',
      REDIS_HEALTH_TIMEOUT_MS: 500,
      DATABASE_URL: 'postgresql://teatpilot:teatpilot@localhost:5432/teatpilot',
      SESSION_SECRET: 'a-very-secure-session-secret-with-at-least-32-chars',
      ARTIFACTS_DIR: tempDir,
      BACKUP_DIR: tempDir,
      BACKUP_RETENTION_DAYS: 14,
      DEPLOY_WORKFLOW_PATH: partialWorkflowPath,
      BACKUP_SCRIPT_PATH: nonExecScriptPath,
    } as EnvConfig);

    const brokenController = new HealthController(
      new HealthService(
        brokenConfig,
        database,
        rbac,
        new MetricsService(),
        new SecretsService(brokenConfig),
      ),
    );

    const deployRes = createMockResponse();
    const deployStatus = await brokenController.getDeploymentHealth(deployRes);
    expect(deployRes.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(deployStatus.pipelineConfigured).toBe(false);
    expect(deployStatus.environments).toEqual(['dev']);
    expect(deployStatus.error).toContain('staging');

    const brokenBackupRes = createMockResponse();
    const brokenBackupStatus = await brokenController.getBackupHealth(brokenBackupRes);
    expect(brokenBackupRes.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(brokenBackupStatus.scriptAvailable).toBe(false);
  });

  it('extracts both inline and block GitHub Actions environment names', () => {
    const sample = [
      'jobs:',
      '  a:',
      '    environment: dev',
      '  b:',
      '    environment:',
      '      name: staging',
      '      url: https://staging.example.com',
      '  c:',
      '    environment:',
      '      name: production',
    ].join('\n');

    expect(extractWorkflowEnvironments(sample)).toEqual(['dev', 'staging', 'production']);
  });

  it('returns 503 when Redis cache is unreachable', async () => {
    const config = new ConfigService<EnvConfig, true>({
      NODE_ENV: 'test',
      REDIS_URL: 'redis://127.0.0.1:1',
      REDIS_HEALTH_TIMEOUT_MS: 500,
      DATABASE_URL: 'postgresql://teatpilot:teatpilot@localhost:5432/teatpilot',
      SESSION_SECRET: 'a-very-secure-session-secret-with-at-least-32-chars',
      ARTIFACTS_DIR: tempDir,
      BACKUP_DIR: join(tempDir, 'backups'),
      BACKUP_RETENTION_DAYS: 14,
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
    expect(health.deployment.status).toBe('ok');
    expect(health.backup.status).toBe('ok');
    expect(health.nfr).toBeDefined();
    expect(health.nfr?.security.status).toBe('ok');
    expect(health.nfr?.availability.targetPercent).toBe(99.5);
  });

  it('reports NFR-003, NFR-005, NFR-006, and NFR-007 compliance using stored availability probes', async () => {
    const config = new ConfigService<EnvConfig, true>({
      NODE_ENV: 'test',
      REDIS_URL: 'redis://127.0.0.1:6379',
      REDIS_HEALTH_TIMEOUT_MS: 500,
      DATABASE_URL: 'postgresql://teatpilot:teatpilot@localhost:5432/teatpilot',
      SESSION_SECRET: 'a-very-secure-session-secret-with-at-least-32-chars',
      DATA_ENCRYPTION_KEY: 'dedicated-data-encryption-key-at-least-32-chars-01',
      ARTIFACTS_DIR: tempDir,
      BACKUP_DIR: join(tempDir, 'backups'),
      BACKUP_RETENTION_DAYS: 14,
    } as EnvConfig);
    const database = {
      checkHealth: vi.fn(async () => healthyDatabase),
      query: vi.fn(async (sql: string) => {
        if (sql.includes('FROM availability_probes')) {
          return { rows: [{ total: '200', successful: '200' }] };
        }
        return { rows: [] };
      }),
    } as unknown as DatabaseService;
    const rbac = {
      getStatus: vi.fn(() => rbacStatus),
    } as unknown as RbacService;
    const metrics = new MetricsService();
    metrics.recordWebhookAck(30);
    metrics.recordDashboardLoad(210);

    const controller = new HealthController(
      new HealthService(config, database, rbac, metrics, new SecretsService(config)),
    );
    const res = createMockResponse();
    const nfr = await controller.getNfrCompliance(res);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.OK);
    expect(nfr.status).toBe('ok');
    expect(nfr.security).toMatchObject({
      requirement: 'NFR-003',
      status: 'ok',
      unauthorizedAccessBlocked: true,
      encryptionAtRest: {
        enabled: true,
        algorithm: 'aes-256-gcm',
        keySource: 'DATA_ENCRYPTION_KEY',
        roundTripVerified: true,
      },
      encryptionInTransit: {
        hstsEnabled: true,
        securityHeadersEnabled: true,
      },
    });
    expect(nfr.webhooks).toMatchObject({
      requirement: 'NFR-005',
      slaTargetMs: 5000,
      totalDeliveries: 1,
      status: 'ok',
    });
    expect(nfr.dashboard).toMatchObject({
      requirement: 'NFR-006',
      targetP95Ms: 3000,
      samples: 1,
      withinSla: true,
      status: 'ok',
    });
    expect(nfr.availability).toMatchObject({
      requirement: 'NFR-007',
      targetPercent: 99.5,
      totalChecks: 200,
      successfulChecks: 200,
      availabilityPercent: 100,
      meetsTarget: true,
      status: 'ok',
    });
  });

  it('reports NFR-008 through NFR-012 compliance using stored worker jobs, telemetry, and findings', async () => {
    const config = new ConfigService<EnvConfig, true>({
      NODE_ENV: 'test',
      REDIS_URL: 'redis://127.0.0.1:6379',
      REDIS_HEALTH_TIMEOUT_MS: 500,
      DATABASE_URL: 'postgresql://teatpilot:teatpilot@localhost:5432/teatpilot',
      SESSION_SECRET: 'a-very-secure-session-secret-with-at-least-32-chars',
      ARTIFACTS_DIR: tempDir,
      BACKUP_DIR: join(tempDir, 'backups'),
      BACKUP_RETENTION_DAYS: 14,
      BACKUP_SCHEDULE_INTERVAL_HOURS: 24,
      BACKUP_RTO_HOURS: 4,
      BACKUP_RPO_HOURS: 24,
      WORKER_MAX_CONCURRENT_CONTAINERS: 50,
      TELEMETRY_RETENTION_DAYS: 90,
    } as EnvConfig);
    const database = {
      checkHealth: vi.fn(async () => healthyDatabase),
      query: vi.fn(async (sql: string) => {
        if (sql.includes('FROM availability_probes')) {
          return { rows: [{ total: '200', successful: '200' }] };
        }
        if (sql.includes('FROM worker_jobs')) {
          return { rows: [{ active_workers: '50', running_jobs: '50', queued_jobs: '12' }] };
        }
        if (sql.includes('FROM telemetry_events')) {
          return { rows: [{ execution_count: '42', ai_action_count: '18' }] };
        }
        if (sql.includes('FROM detected_issues')) {
          return { rows: [{ total: '5', missing_confidence: '0' }] };
        }
        if (sql.includes('FROM security_findings')) {
          return { rows: [{ total: '8', missing_confidence: '0' }] };
        }
        return { rows: [] };
      }),
    } as unknown as DatabaseService;
    const rbac = {
      getStatus: vi.fn(() => rbacStatus),
    } as unknown as RbacService;

    const controller = new HealthController(
      new HealthService(config, database, rbac, new MetricsService(), new SecretsService(config)),
    );
    const res = createMockResponse();
    const nfr = await controller.getNfrCompliance(res);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.OK);
    expect(nfr.status).toBe('ok');
    expect(nfr.workerScaling).toMatchObject({
      requirement: 'NFR-008',
      minConcurrentTarget: 50,
      configuredMaxContainers: 50,
      activeWorkers: 50,
      runningJobs: 50,
      queuedJobs: 12,
      claimStrategy: 'postgres_skip_locked',
      statelessWorker: true,
      meetsTarget: true,
      status: 'ok',
    });
    expect(nfr.accessibility).toMatchObject({
      requirement: 'NFR-009',
      standard: 'WCAG 2.1 AA',
      skipNavigation: true,
      keyboardFocusVisible: true,
      semanticLandmarks: true,
      ariaCurrentNavigation: true,
      minTextContrastRatio: 4.5,
      status: 'ok',
    });
    expect(nfr.observability).toMatchObject({
      requirement: 'NFR-010',
      structuredLogging: true,
      metricsEnabled: true,
      tracingEnabled: true,
      coversExecutions: true,
      coversAiActions: true,
      retentionDays: 90,
      minRetentionDays: 90,
      executionEventsCount: 42,
      aiActionEventsCount: 18,
      meetsTarget: true,
      status: 'ok',
    });
    expect(nfr.backupRecovery).toMatchObject({
      requirement: 'NFR-011',
      scheduleIntervalHours: 24,
      rtoHours: 4,
      rpoHours: 24,
      recoveryRunbookAvailable: true,
      recoveryRunbookPath: 'db/backup/RECOVERY.md',
      meetsTarget: true,
      status: 'ok',
    });
    expect(nfr.aiFindings).toMatchObject({
      requirement: 'NFR-012',
      confidenceRequired: true,
      visualDistinctionEnforced: true,
      findingKinds: ['confirmed_failure', 'ai_potential'],
      confidenceRange: { min: 0, max: 1 },
      detectedIssuesCount: 5,
      aiIssuesMissingConfidence: 0,
      securityFindingsCount: 8,
      aiSecurityMissingConfidence: 0,
      meetsTarget: true,
      status: 'ok',
    });
  });

  it('degrades NFR-012 compliance when stored AI findings are missing a valid confidence level', async () => {
    const config = new ConfigService<EnvConfig, true>({
      NODE_ENV: 'test',
      REDIS_URL: 'redis://127.0.0.1:6379',
      REDIS_HEALTH_TIMEOUT_MS: 500,
      DATABASE_URL: 'postgresql://teatpilot:teatpilot@localhost:5432/teatpilot',
      SESSION_SECRET: 'a-very-secure-session-secret-with-at-least-32-chars',
      ARTIFACTS_DIR: tempDir,
      BACKUP_DIR: join(tempDir, 'backups'),
      BACKUP_RETENTION_DAYS: 14,
    } as EnvConfig);
    const database = {
      checkHealth: vi.fn(async () => healthyDatabase),
      query: vi.fn(async (sql: string) => {
        if (sql.includes('FROM detected_issues')) {
          return { rows: [{ total: '3', missing_confidence: '1' }] };
        }
        if (sql.includes('FROM security_findings')) {
          return { rows: [{ total: '2', missing_confidence: '0' }] };
        }
        return { rows: [] };
      }),
    } as unknown as DatabaseService;
    const rbac = {
      getStatus: vi.fn(() => rbacStatus),
    } as unknown as RbacService;

    const controller = new HealthController(
      new HealthService(config, database, rbac, new MetricsService(), new SecretsService(config)),
    );
    const res = createMockResponse();
    const nfr = await controller.getNfrCompliance(res);

    expect(nfr.aiFindings).toMatchObject({
      requirement: 'NFR-012',
      detectedIssuesCount: 3,
      aiIssuesMissingConfidence: 1,
      securityFindingsCount: 2,
      aiSecurityMissingConfidence: 0,
      meetsTarget: false,
      status: 'degraded',
    });
    expect(nfr.status).toBe('degraded');
  });
});
