export type WorkerJobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'timeout'
  | 'cancelled';

export type WorkerNetworkPolicy = 'none' | 'restricted' | 'allowlist';

export interface WorkerResourceLimits {
  memoryMb: number;
  cpus: number;
  pidsLimit: number;
}

export interface WorkerJobSummary {
  jobId: string;
  id: string;
  organizationId: string;
  createdBy: string | null;
  kind: string;
  status: WorkerJobStatus;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  error: string | null;
  resourceLimits: WorkerResourceLimits;
  networkPolicy: WorkerNetworkPolicy;
  timeoutMs: number;
  workerId: string | null;
  attempts: number;
  maxAttempts: number;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkerJobListResponse {
  organizationId: string;
  jobs: WorkerJobSummary[];
}

export interface WorkerQueueStats {
  queued: number;
  running: number;
  completed: number;
  failed: number;
  timeout: number;
  cancelled: number;
}
