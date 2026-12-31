import type { EnvConfig } from '../config/env.schema';
import type { SecretsStatusPayload } from '../config/secrets';
import type { DatabaseHealthStatus } from '../database';
import type { MonitoringSummaryPayload } from '../monitoring';
import type { RbacStatusPayload } from '../rbac';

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

export interface HealthResponse {
  status: 'ok' | 'error';
  service: 'api';
  env: EnvConfig['NODE_ENV'];
  timestamp: string;
  uptimeSeconds: number;
  database: DatabaseHealthStatus;
  cache: CacheHealthStatus;
  storage: StorageHealthStatus;
  rbac: RbacStatusPayload;
  monitoring: MonitoringSummaryPayload;
  secrets: Pick<SecretsStatusPayload, 'status' | 'source' | 'loadedCount' | 'requiredCount' | 'missingRequired'>;
}
