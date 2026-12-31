import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdir, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../config/env.schema';
import { SecretsService } from '../config/secrets';
import { DatabaseHealthStatus, DatabaseService } from '../database';
import { MetricsService } from '../monitoring';
import { RbacService } from '../rbac';
import type { CacheHealthStatus, HealthResponse, StorageHealthStatus } from './health.types';
import { checkRedisHealth } from './redis-health.util';

@Injectable()
export class HealthService {
  constructor(
    private readonly config: ConfigService<EnvConfig, true>,
    private readonly database: DatabaseService,
    private readonly rbac: RbacService,
    private readonly metrics: MetricsService,
    private readonly secrets: SecretsService,
  ) {}

  async checkDatabase(): Promise<DatabaseHealthStatus> {
    const result = await this.database.checkHealth();
    this.metrics.recordDependencyCheck('database', result.status, result.latencyMs, result.error);
    return result;
  }

  async checkCache(): Promise<CacheHealthStatus> {
    const redisUrl = this.config.get('REDIS_URL', { infer: true });
    const timeoutMs = this.config.get('REDIS_HEALTH_TIMEOUT_MS', { infer: true }) ?? 2000;
    const result = await checkRedisHealth(redisUrl, timeoutMs);
    this.metrics.recordDependencyCheck('cache', result.status, result.latencyMs, result.error);
    return result;
  }

  async checkStorage(): Promise<StorageHealthStatus> {
    const startedAt = Date.now();
    const rawDir = this.config.get('ARTIFACTS_DIR', { infer: true });
    const targetDir = resolve(rawDir);
    const probePath = resolve(targetDir, `.health-probe-${randomUUID()}`);

    try {
      await mkdir(targetDir, { recursive: true });
      await access(targetDir, constants.R_OK | constants.W_OK);
      await writeFile(probePath, 'ok', 'utf8');
      await unlink(probePath);

      const status: StorageHealthStatus = {
        status: 'ok',
        type: 'filesystem',
        path: targetDir,
        writable: true,
        latencyMs: Date.now() - startedAt,
      };
      this.metrics.recordDependencyCheck('storage', 'ok', status.latencyMs);
      return status;
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      const status: StorageHealthStatus = {
        status: 'error',
        type: 'filesystem',
        path: targetDir,
        writable: false,
        latencyMs: Date.now() - startedAt,
        error,
      };
      this.metrics.recordDependencyCheck('storage', 'error', status.latencyMs, error);
      return status;
    }
  }

  async getHealth(): Promise<HealthResponse> {
    const [database, cache, storage] = await Promise.all([
      this.checkDatabase(),
      this.checkCache(),
      this.checkStorage(),
    ]);

    const secretsStatus = this.secrets.getStatus();
    const monitoring = this.metrics.getSummary();
    const healthy =
      database.status === 'ok' &&
      cache.status === 'ok' &&
      storage.status === 'ok' &&
      secretsStatus.status === 'ok';

    return {
      status: healthy ? 'ok' : 'error',
      service: 'api',
      env: this.config.get('NODE_ENV', { infer: true }),
      timestamp: new Date().toISOString(),
      uptimeSeconds: monitoring.uptimeSeconds,
      database,
      cache,
      storage,
      rbac: this.rbac.getStatus(),
      monitoring,
      secrets: {
        status: secretsStatus.status,
        source: secretsStatus.source,
        loadedCount: secretsStatus.loadedCount,
        requiredCount: secretsStatus.requiredCount,
        missingRequired: secretsStatus.missingRequired,
      },
    };
  }
}
