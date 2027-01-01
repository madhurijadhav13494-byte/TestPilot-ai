import { randomUUID } from 'node:crypto';
import { constants, existsSync } from 'node:fs';
import { access, mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ENCRYPTION_ALGORITHM, verifyEncryptionRoundTrip } from '../config/encryption.util';
import type { EnvConfig } from '../config/env.schema';
import { SecretsService } from '../config/secrets';
import { DatabaseHealthStatus, DatabaseService } from '../database';
import { MetricsService } from '../monitoring';
import { RbacService } from '../rbac';
import type {
  BackupArchiveInfo,
  BackupHealthStatus,
  CacheHealthStatus,
  DeploymentHealthStatus,
  HealthResponse,
  NfrComplianceStatus,
  SourceCodeSecurityStatus,
  StorageHealthStatus,
} from './health.types';
import { checkRedisHealth } from './redis-health.util';

const REQUIRED_DEPLOY_ENVIRONMENTS = ['dev', 'staging', 'production'] as const;
const BACKUP_ARCHIVE_PATTERN = /\.(dump|sql\.gz)$/;

function resolveRepoPath(explicitPath: string | undefined, ...segments: string[]): string {
  if (explicitPath && explicitPath.trim().length > 0) {
    return resolve(explicitPath.trim());
  }

  const candidates = [
    resolve(process.cwd(), ...segments),
    resolve(process.cwd(), '..', '..', ...segments),
    resolve(__dirname, '..', '..', '..', '..', '..', ...segments),
    resolve(__dirname, '..', '..', '..', '..', ...segments),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  return candidates[0];
}

export function extractWorkflowEnvironments(yamlContent: string): string[] {
  const environments: string[] = [];
  const lines = yamlContent.split(/\r?\n/);
  let inEnvironmentBlock = false;
  let environmentIndent = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const indent = line.search(/\S/);
    if (inEnvironmentBlock) {
      if (indent <= environmentIndent) {
        inEnvironmentBlock = false;
      } else {
        const nameMatch = trimmed.match(/^name:\s*['"]?([a-zA-Z0-9_-]+)['"]?\s*$/);
        if (nameMatch && !environments.includes(nameMatch[1])) {
          environments.push(nameMatch[1]);
        }
        continue;
      }
    }

    const inlineMatch = trimmed.match(/^environment:\s*['"]?([a-zA-Z0-9_-]+)['"]?\s*$/);
    if (inlineMatch) {
      if (!environments.includes(inlineMatch[1])) {
        environments.push(inlineMatch[1]);
      }
      continue;
    }

    if (/^environment:\s*$/.test(trimmed)) {
      inEnvironmentBlock = true;
      environmentIndent = indent;
    }
  }

  return environments;
}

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

  async checkDeployment(): Promise<DeploymentHealthStatus> {
    const activeEnvironment = this.config.get('NODE_ENV', { infer: true });
    const configuredPath = this.config.get('DEPLOY_WORKFLOW_PATH', { infer: true });
    const pipelinePath = resolveRepoPath(configuredPath, '.github', 'workflows', 'deploy.yml');
    const displayPath = configuredPath ? pipelinePath : '.github/workflows/deploy.yml';

    try {
      const content = await readFile(pipelinePath, 'utf8');
      const environments = extractWorkflowEnvironments(content);
      const missing = REQUIRED_DEPLOY_ENVIRONMENTS.filter((env) => !environments.includes(env));
      const pipelineConfigured = missing.length === 0;

      const status: DeploymentHealthStatus = {
        status: pipelineConfigured ? 'ok' : 'error',
        activeEnvironment,
        pipelineConfigured,
        pipelinePath: displayPath,
        environments,
        ...(missing.length > 0
          ? { error: `Deployment workflow missing environments: ${missing.join(', ')}` }
          : {}),
      };
      this.metrics.recordDependencyCheck('deployment', status.status, 0, status.error);
      return status;
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      const status: DeploymentHealthStatus = {
        status: 'error',
        activeEnvironment,
        pipelineConfigured: false,
        pipelinePath: displayPath,
        environments: [],
        error,
      };
      this.metrics.recordDependencyCheck('deployment', 'error', 0, error);
      return status;
    }
  }

  async checkBackup(): Promise<BackupHealthStatus> {
    const startedAt = Date.now();
    const rawBackupDir = this.config.get('BACKUP_DIR', { infer: true }) ?? './backups';
    const retentionDays = this.config.get('BACKUP_RETENTION_DAYS', { infer: true }) ?? 14;
    const configuredScript = this.config.get('BACKUP_SCRIPT_PATH', { infer: true });
    const scriptPath = resolveRepoPath(configuredScript, 'db', 'backup', 'backup.sh');
    const displayScriptPath = configuredScript ? scriptPath : 'db/backup/backup.sh';
    const backupDir = resolve(rawBackupDir);
    const probePath = resolve(backupDir, `.backup-probe-${randomUUID()}`);

    let scriptAvailable = false;
    let backupDirWritable = false;
    let backupCount = 0;
    let latestBackup: BackupArchiveInfo | null = null;
    const errors: string[] = [];

    try {
      await access(scriptPath, constants.R_OK | constants.X_OK);
      scriptAvailable = true;
    } catch (err) {
      errors.push(
        `Backup script unavailable (${displayScriptPath}): ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    try {
      await mkdir(backupDir, { recursive: true });
      await access(backupDir, constants.R_OK | constants.W_OK);
      await writeFile(probePath, 'ok', 'utf8');
      await unlink(probePath);
      backupDirWritable = true;

      const entries = await readdir(backupDir, { withFileTypes: true });
      const archives = entries.filter(
        (entry) => entry.isFile() && BACKUP_ARCHIVE_PATTERN.test(entry.name),
      );
      backupCount = archives.length;

      if (archives.length > 0) {
        const stats = await Promise.all(
          archives.map(async (entry) => {
            const fileStats = await stat(join(backupDir, entry.name));
            return {
              file: entry.name,
              sizeBytes: fileStats.size,
              mtimeMs: fileStats.mtimeMs,
              createdAt: fileStats.mtime.toISOString(),
            };
          }),
        );
        stats.sort((a, b) => b.mtimeMs - a.mtimeMs || b.file.localeCompare(a.file));
        const newest = stats[0];
        latestBackup = {
          file: newest.file,
          sizeBytes: newest.sizeBytes,
          createdAt: newest.createdAt,
        };
      }
    } catch (err) {
      errors.push(
        `Backup directory unavailable (${backupDir}): ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    const ok = scriptAvailable && backupDirWritable;
    const status: BackupHealthStatus = {
      status: ok ? 'ok' : 'error',
      scriptAvailable,
      scriptPath: displayScriptPath,
      backupDir,
      backupDirWritable,
      retentionDays,
      backupCount,
      latestBackup,
      latencyMs: Date.now() - startedAt,
      ...(errors.length > 0 ? { error: errors.join('; ') } : {}),
    };
    this.metrics.recordDependencyCheck('backup', status.status, status.latencyMs, status.error);
    return status;
  }

  private checkSourceCodeSecurity(): SourceCodeSecurityStatus {
    const dedicatedKey = this.config.get('DATA_ENCRYPTION_KEY', { infer: true });
    const sessionSecret = this.config.get('SESSION_SECRET', { infer: true });
    const keySource: 'DATA_ENCRYPTION_KEY' | 'SESSION_SECRET' = dedicatedKey
      ? 'DATA_ENCRYPTION_KEY'
      : 'SESSION_SECRET';
    const keyMaterial = dedicatedKey ?? sessionSecret;

    let roundTripVerified = false;
    try {
      roundTripVerified = Boolean(keyMaterial) && verifyEncryptionRoundTrip(keyMaterial);
    } catch {
      roundTripVerified = false;
    }

    const rbacStatus = this.rbac.getStatus();
    const unauthorizedAccessBlocked = rbacStatus.tenantIsolationEnforced === true;
    const ok = roundTripVerified && unauthorizedAccessBlocked;

    return {
      requirement: 'NFR-003',
      status: ok ? 'ok' : 'error',
      encryptionAtRest: {
        enabled: roundTripVerified,
        algorithm: ENCRYPTION_ALGORITHM,
        keySource,
        roundTripVerified,
      },
      encryptionInTransit: {
        hstsEnabled: true,
        securityHeadersEnabled: true,
        tlsTermination: 'reverse_proxy_or_ingress',
      },
      unauthorizedAccessBlocked,
    };
  }

  private async queryAvailabilityTotals(): Promise<{ total: number; successful: number } | undefined> {
    if (typeof this.database?.query !== 'function') {
      return undefined;
    }
    try {
      const res = await this.database.query<{ total: string | number; successful: string | number }>(
        `SELECT COUNT(*) AS total,
                COUNT(*) FILTER (WHERE status = 'ok') AS successful
         FROM availability_probes
         WHERE recorded_at >= NOW() - INTERVAL '30 days'`,
      );
      const row = res.rows[0];
      if (!row) return undefined;
      return {
        total: Number(row.total) || 0,
        successful: Number(row.successful) || 0,
      };
    } catch {
      return undefined;
    }
  }

  private async recordAvailabilityProbe(healthy: boolean, latencyMs: number): Promise<void> {
    this.metrics.recordAvailabilityCheck(healthy);
    if (typeof this.database?.query !== 'function') {
      return;
    }
    try {
      await this.database.query(
        `INSERT INTO availability_probes (service, status, latency_ms)
         VALUES ('api', $1, $2)`,
        [healthy ? 'ok' : 'error', latencyMs],
      );
    } catch {
      // Non-fatal: in-memory metrics continue tracking availability if DB write is unavailable.
    }
  }

  async checkNfrCompliance(): Promise<NfrComplianceStatus> {
    const security = this.checkSourceCodeSecurity();
    const dbTotals = await this.queryAvailabilityTotals();
    const sla = this.metrics.getSlaSnapshot(dbTotals);
    const allOk =
      security.status === 'ok' &&
      sla.webhooks.status === 'ok' &&
      sla.dashboard.status === 'ok' &&
      sla.availability.status === 'ok';

    return {
      status: allOk ? 'ok' : 'degraded',
      security,
      webhooks: sla.webhooks,
      dashboard: sla.dashboard,
      availability: sla.availability,
    };
  }

  async getHealth(): Promise<HealthResponse> {
    const startedAt = Date.now();
    const [database, cache, storage, deployment, backup] = await Promise.all([
      this.checkDatabase(),
      this.checkCache(),
      this.checkStorage(),
      this.checkDeployment(),
      this.checkBackup(),
    ]);

    const secretsStatus = this.secrets.getStatus();
    const monitoring = this.metrics.getSummary();
    const healthy =
      database.status === 'ok' &&
      cache.status === 'ok' &&
      storage.status === 'ok' &&
      deployment.status === 'ok' &&
      backup.status === 'ok' &&
      secretsStatus.status === 'ok';

    if (database.status === 'ok') {
      await this.recordAvailabilityProbe(healthy, Date.now() - startedAt);
    } else {
      this.metrics.recordAvailabilityCheck(false);
    }

    const nfr = await this.checkNfrCompliance();

    return {
      status: healthy ? 'ok' : 'error',
      service: 'api',
      env: this.config.get('NODE_ENV', { infer: true }),
      timestamp: new Date().toISOString(),
      uptimeSeconds: monitoring.uptimeSeconds,
      database,
      cache,
      storage,
      deployment,
      backup,
      rbac: this.rbac.getStatus(),
      monitoring,
      secrets: {
        status: secretsStatus.status,
        source: secretsStatus.source,
        loadedCount: secretsStatus.loadedCount,
        requiredCount: secretsStatus.requiredCount,
        missingRequired: secretsStatus.missingRequired,
      },
      nfr,
    };
  }
}
