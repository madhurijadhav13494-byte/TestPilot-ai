import type { EnvConfig } from '../config/env.schema';
import type { SecretsStatusPayload } from '../config/secrets';
import type { DatabaseHealthStatus } from '../database';
import type {
  AvailabilitySlaSnapshot,
  DashboardSlaSnapshot,
  MonitoringSummaryPayload,
  ObservabilityStatus,
  WebhookSlaSnapshot,
} from '../monitoring';
import type { RbacStatusPayload } from '../rbac';

export interface WorkerScalingStatus {
  requirement: 'NFR-008';
  minConcurrentTarget: number;
  configuredMaxContainers: number;
  activeWorkers: number;
  runningJobs: number;
  queuedJobs: number;
  claimStrategy: 'postgres_skip_locked';
  statelessWorker: true;
  meetsTarget: boolean;
  status: 'ok' | 'degraded';
}

export interface AccessibilityStatus {
  requirement: 'NFR-009';
  standard: 'WCAG 2.1 AA';
  skipNavigation: true;
  keyboardFocusVisible: true;
  semanticLandmarks: true;
  ariaCurrentNavigation: true;
  minTextContrastRatio: number;
  status: 'ok';
}

export interface BackupRecoveryStatus {
  requirement: 'NFR-011';
  scheduleIntervalHours: number;
  maxScheduleIntervalHours: number;
  rtoHours: number;
  maxRtoHours: number;
  rpoHours: number;
  maxRpoHours: number;
  retentionDays: number;
  backupCount: number;
  recoveryRunbookAvailable: boolean;
  recoveryRunbookPath: string;
  meetsTarget: boolean;
  status: 'ok' | 'degraded';
}

export interface SourceCodeSecurityStatus {
  requirement: 'NFR-003';
  status: 'ok' | 'error';
  encryptionAtRest: {
    enabled: boolean;
    algorithm: 'aes-256-gcm';
    keySource: 'DATA_ENCRYPTION_KEY' | 'SESSION_SECRET';
    roundTripVerified: boolean;
  };
  encryptionInTransit: {
    hstsEnabled: boolean;
    securityHeadersEnabled: boolean;
    tlsTermination: 'reverse_proxy_or_ingress';
  };
  unauthorizedAccessBlocked: boolean;
}

export interface AiFindingsDistinctionStatus {
  requirement: 'NFR-012';
  confidenceRequired: true;
  visualDistinctionEnforced: true;
  findingKinds: ['confirmed_failure', 'ai_potential'];
  confidenceRange: { min: 0; max: 1 };
  detectedIssuesCount: number;
  aiIssuesMissingConfidence: number;
  securityFindingsCount: number;
  aiSecurityMissingConfidence: number;
  meetsTarget: boolean;
  status: 'ok' | 'degraded';
}

export interface NfrComplianceStatus {
  status: 'ok' | 'degraded';
  security: SourceCodeSecurityStatus;
  webhooks: WebhookSlaSnapshot;
  dashboard: DashboardSlaSnapshot;
  availability: AvailabilitySlaSnapshot;
  workerScaling: WorkerScalingStatus;
  accessibility: AccessibilityStatus;
  observability: ObservabilityStatus;
  backupRecovery: BackupRecoveryStatus;
  aiFindings: AiFindingsDistinctionStatus;
}

export interface CacheHealthStatus {
  status: 'ok' | 'error';
  type: 'redis';
  latencyMs: number;
  response?: string;
  error?: string;
}

export interface StorageHealthStatus {
  status: 'ok' | 'error';
  type: 'filesystem';
  path: string;
  writable: boolean;
  latencyMs: number;
  error?: string;
}

export interface DeploymentHealthStatus {
  status: 'ok' | 'error';
  activeEnvironment: EnvConfig['NODE_ENV'];
  pipelineConfigured: boolean;
  pipelinePath: string;
  environments: string[];
  error?: string;
}

export interface BackupArchiveInfo {
  file: string;
  sizeBytes: number;
  createdAt: string;
}

export interface BackupHealthStatus {
  status: 'ok' | 'error';
  scriptAvailable: boolean;
  scriptPath: string;
  backupDir: string;
  backupDirWritable: boolean;
  retentionDays: number;
  scheduleIntervalHours: number;
  rtoHours: number;
  rpoHours: number;
  recoveryRunbookAvailable: boolean;
  recoveryRunbookPath: string;
  backupCount: number;
  latestBackup: BackupArchiveInfo | null;
  latencyMs: number;
  error?: string;
}

export interface HealthResponse {
  status: 'ok' | 'error';
  service: 'api';
  env: EnvConfig['NODE_ENV'];
  timestamp: string;
  uptimeSeconds: number;
  database: DatabaseHealthStatus;
  cache: CacheHealthStatus;
  storage: StorageHealthStatus;
  deployment: DeploymentHealthStatus;
  backup: BackupHealthStatus;
  rbac: RbacStatusPayload;
  monitoring: MonitoringSummaryPayload;
  secrets: Pick<
    SecretsStatusPayload,
    'status' | 'source' | 'loadedCount' | 'requiredCount' | 'missingRequired'
  >;
  nfr?: NfrComplianceStatus;
}
