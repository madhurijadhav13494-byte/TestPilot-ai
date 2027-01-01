import type { EnvConfig } from '../config/env.schema';
import type { SecretsStatusPayload } from '../config/secrets';
import type { DatabaseHealthStatus } from '../database';
import type {
  AvailabilitySlaSnapshot,
  DashboardSlaSnapshot,
  MonitoringSummaryPayload,
  WebhookSlaSnapshot,
} from '../monitoring';
import type { RbacStatusPayload } from '../rbac';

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

export interface NfrComplianceStatus {
  status: 'ok' | 'degraded';
  security: SourceCodeSecurityStatus;
  webhooks: WebhookSlaSnapshot;
  dashboard: DashboardSlaSnapshot;
  availability: AvailabilitySlaSnapshot;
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
