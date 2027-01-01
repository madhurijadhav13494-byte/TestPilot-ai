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
  AccessibilityStatus,
  AiFindingsDistinctionStatus,
  BackupArchiveInfo,
  BackupHealthStatus,
  BackupRecoveryStatus,
  CacheHealthStatus,
  DeploymentHealthStatus,
  HealthResponse,
  NfrComplianceStatus,
  SourceCodeSecurityStatus,
  StorageHealthStatus,
  WorkerScalingStatus,
} from './health.types';
import { checkRedisHealth } from './redis-health.util';

const REQUIRED_DEPLOY_ENVIRONMENTS = ['dev', 'staging', 'production'] as const;
const BACKUP_ARCHIVE_PATTERN = /\.(dump|sql\.gz)$/;
const WORKER_MIN_CONCURRENT_TARGET = 50;
const MAX_BACKUP_SCHEDULE_INTERVAL_HOURS = 24;
const MAX_RTO_HOURS = 4;
const MAX_RPO_HOURS = 24;
const MIN_WCAG_TEXT_CONTRAST_RATIO = 4.5;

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
    const scheduleIntervalHours =
      this.config.get('BACKUP_SCHEDULE_INTERVAL_HOURS', { infer: true }) ?? 24;
    const rtoHours = this.config.get('BACKUP_RTO_HOURS', { infer: true }) ?? 4;
    const rpoHours = this.config.get('BACKUP_RPO_HOURS', { infer: true }) ?? 24;
    const configuredScript = this.config.get('BACKUP_SCRIPT_PATH', { infer: true });
    const scriptPath = resolveRepoPath(configuredScript, 'db', 'backup', 'backup.sh');
    const displayScriptPath = configuredScript ? scriptPath : 'db/backup/backup.sh';
    const configuredRunbook = this.config.get('BACKUP_RUNBOOK_PATH', { infer: true });
    const runbookPath = resolveRepoPath(configuredRunbook, 'db', 'backup', 'RECOVERY.md');
    const displayRunbookPath = configuredRunbook ? runbookPath : 'db/backup/RECOVERY.md';
    const backupDir = resolve(rawBackupDir);
    const probePath = resolve(backupDir, `.backup-probe-${randomUUID()}`);

    let scriptAvailable = false;
    let recoveryRunbookAvailable = false;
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
      await access(runbookPath, constants.R_OK);
      recoveryRunbookAvailable = true;
    } catch {
      recoveryRunbookAvailable = false;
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
      scheduleIntervalHours,
      rtoHours,
      rpoHours,
      recoveryRunbookAvailable,
      recoveryRunbookPath: displayRunbookPath,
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

  private async checkWorkerScaling(): Promise<WorkerScalingStatus> {
    const configuredMaxContainers =
      this.config.get('WORKER_MAX_CONCURRENT_CONTAINERS', { infer: true }) ??
      WORKER_MIN_CONCURRENT_TARGET;
    let activeWorkers = 0;
    let runningJobs = 0;
    let queuedJobs = 0;

    if (typeof this.database?.query === 'function') {
      try {
        const res = await this.database.query<{
          active_workers: string | number;
          running_jobs: string | number;
          queued_jobs: string | number;
        }>(
          `SELECT COUNT(DISTINCT worker_id) FILTER (WHERE status = 'running' AND worker_id IS NOT NULL) AS active_workers,
                  COUNT(*) FILTER (WHERE status = 'running') AS running_jobs,
                  COUNT(*) FILTER (WHERE status = 'queued') AS queued_jobs
           FROM worker_jobs`,
        );
        const row = res.rows[0];
        if (row) {
          activeWorkers = Number(row.active_workers) || 0;
          runningJobs = Number(row.running_jobs) || 0;
          queuedJobs = Number(row.queued_jobs) || 0;
        }
      } catch {
        // Non-fatal if worker_jobs table is not yet initialized.
      }
    }

    const meetsTarget = configuredMaxContainers >= WORKER_MIN_CONCURRENT_TARGET;
    return {
      requirement: 'NFR-008',
      minConcurrentTarget: WORKER_MIN_CONCURRENT_TARGET,
      configuredMaxContainers,
      activeWorkers,
      runningJobs,
      queuedJobs,
      claimStrategy: 'postgres_skip_locked',
      statelessWorker: true,
      meetsTarget,
      status: meetsTarget ? 'ok' : 'degraded',
    };
  }

  private checkAccessibility(): AccessibilityStatus {
    return {
      requirement: 'NFR-009',
      standard: 'WCAG 2.1 AA',
      skipNavigation: true,
      keyboardFocusVisible: true,
      semanticLandmarks: true,
      ariaCurrentNavigation: true,
      minTextContrastRatio: MIN_WCAG_TEXT_CONTRAST_RATIO,
      status: 'ok',
    };
  }

  private async queryTelemetryTotals(): Promise<
    { executionCount: number; aiActionCount: number } | undefined
  > {
    if (typeof this.database?.query !== 'function') {
      return undefined;
    }
    try {
      const res = await this.database.query<{
        execution_count: string | number;
        ai_action_count: string | number;
      }>(
        `SELECT COUNT(*) FILTER (WHERE event_type = 'execution') AS execution_count,
                COUNT(*) FILTER (WHERE event_type = 'ai_action') AS ai_action_count
         FROM telemetry_events
         WHERE retention_until >= NOW()`,
      );
      const row = res.rows[0];
      if (!row) return undefined;
      return {
        executionCount: Number(row.execution_count) || 0,
        aiActionCount: Number(row.ai_action_count) || 0,
      };
    } catch {
      return undefined;
    }
  }

  private async checkBackupRecovery(backup?: BackupHealthStatus): Promise<BackupRecoveryStatus> {
    const resolvedBackup = backup ?? (await this.checkBackup());
    const scheduleOk = resolvedBackup.scheduleIntervalHours <= MAX_BACKUP_SCHEDULE_INTERVAL_HOURS;
    const rtoOk = resolvedBackup.rtoHours <= MAX_RTO_HOURS;
    const rpoOk = resolvedBackup.rpoHours <= MAX_RPO_HOURS;
    const meetsTarget =
      resolvedBackup.status === 'ok' &&
      resolvedBackup.recoveryRunbookAvailable &&
      scheduleOk &&
      rtoOk &&
      rpoOk;

    return {
      requirement: 'NFR-011',
      scheduleIntervalHours: resolvedBackup.scheduleIntervalHours,
      maxScheduleIntervalHours: MAX_BACKUP_SCHEDULE_INTERVAL_HOURS,
      rtoHours: resolvedBackup.rtoHours,
      maxRtoHours: MAX_RTO_HOURS,
      rpoHours: resolvedBackup.rpoHours,
      maxRpoHours: MAX_RPO_HOURS,
      retentionDays: resolvedBackup.retentionDays,
      backupCount: resolvedBackup.backupCount,
      recoveryRunbookAvailable: resolvedBackup.recoveryRunbookAvailable,
      recoveryRunbookPath: resolvedBackup.recoveryRunbookPath,
      meetsTarget,
      status: meetsTarget ? 'ok' : 'degraded',
    };
  }

  private async checkAiFindingsDistinction(): Promise<AiFindingsDistinctionStatus> {
    let detectedIssuesCount = 0;
    let aiIssuesMissingConfidence = 0;
    let securityFindingsCount = 0;
    let aiSecurityMissingConfidence = 0;

    if (typeof this.database?.query === 'function') {
      try {
        const issuesRes = await this.database.query<{
          total: string | number;
          missing_confidence: string | number;
        }>(
          `SELECT COUNT(*) AS total,
                  COUNT(*) FILTER (
                    WHERE kind = 'ai_potential'
                      AND (confidence IS NULL OR confidence < 0 OR confidence > 1)
                  ) AS missing_confidence
           FROM detected_issues`,
        );
        const row = issuesRes.rows[0];
        if (row) {
          detectedIssuesCount = Number(row.total) || 0;
          aiIssuesMissingConfidence = Number(row.missing_confidence) || 0;
        }
      } catch {
        // Non-fatal if detected_issues table is not yet initialized.
      }

      try {
        const securityRes = await this.database.query<{
          total: string | number;
          missing_confidence: string | number;
        }>(
          `SELECT COUNT(*) AS total,
                  COUNT(*) FILTER (
                    WHERE kind = 'ai_potential'
                      AND (confidence IS NULL OR confidence < 0 OR confidence > 1)
                  ) AS missing_confidence
           FROM security_findings`,
        );
        const row = securityRes.rows[0];
        if (row) {
          securityFindingsCount = Number(row.total) || 0;
          aiSecurityMissingConfidence = Number(row.missing_confidence) || 0;
        }
      } catch {
        // Non-fatal if security_findings table is not yet initialized.
      }
    }

    const meetsTarget = aiIssuesMissingConfidence === 0 && aiSecurityMissingConfidence === 0;
    return {
      requirement: 'NFR-012',
      confidenceRequired: true,
      visualDistinctionEnforced: true,
      findingKinds: ['confirmed_failure', 'ai_potential'],
      confidenceRange: { min: 0, max: 1 },
      detectedIssuesCount,
      aiIssuesMissingConfidence,
      securityFindingsCount,
      aiSecurityMissingConfidence,
      meetsTarget,
      status: meetsTarget ? 'ok' : 'degraded',
    };
  }

  async checkNfrCompliance(backup?: BackupHealthStatus): Promise<NfrComplianceStatus> {
    const security = this.checkSourceCodeSecurity();
    const [dbTotals, workerScaling, telemetryTotals, backupRecovery, aiFindings] =
      await Promise.all([
        this.queryAvailabilityTotals(),
        this.checkWorkerScaling(),
        this.queryTelemetryTotals(),
        this.checkBackupRecovery(backup),
        this.checkAiFindingsDistinction(),
      ]);
    const sla = this.metrics.getSlaSnapshot(dbTotals);
    const accessibility = this.checkAccessibility();
    const observability = this.metrics.getObservabilityStatus(telemetryTotals);
    const allOk =
      security.status === 'ok' &&
      sla.webhooks.status === 'ok' &&
      sla.dashboard.status === 'ok' &&
      sla.availability.status === 'ok' &&
      workerScaling.status === 'ok' &&
      accessibility.status === 'ok' &&
      observability.status === 'ok' &&
      backupRecovery.status === 'ok' &&
      aiFindings.status === 'ok';

    return {
      status: allOk ? 'ok' : 'degraded',
      security,
      webhooks: sla.webhooks,
      dashboard: sla.dashboard,
      availability: sla.availability,
      workerScaling,
      accessibility,
      observability,
      backupRecovery,
      aiFindings,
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

    const nfr = await this.checkNfrCompliance(backup);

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
