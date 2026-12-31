import type { WorkerNetworkPolicy, WorkerResourceLimits } from './orchestrator';

export const EXECUTION_STATUSES = [
  'queued',
  'running',
  'completed',
  'failed',
  'timeout',
  'cancelled',
] as const;

export type ExecutionStatus = (typeof EXECUTION_STATUSES)[number];

export type ExecutionEnvironmentId = 'python-3.12' | 'node-22' | 'java-21' | 'go-1.23';

export interface ExecutionEnvironmentSpec {
  id: ExecutionEnvironmentId;
  language: 'python' | 'node' | 'java' | 'go';
  displayName: string;
  dockerfilePath: string;
  frameworks: string[];
  defaultCommand: string[];
  resourceLimits: WorkerResourceLimits;
  networkPolicy: WorkerNetworkPolicy;
  timeoutMs: number;
}

export interface ExecutionSummary {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  coveragePercent: number | null;
}

export interface TestExecutionResponse {
  id: string;
  executionId: string;
  organizationId: string;
  repositoryId: string;
  analysisId: string | null;
  generationId: string | null;
  workerJobId: string | null;
  triggeredBy: string | null;
  branch: string;
  commitSha: string | null;
  language: string;
  framework: string;
  environment: ExecutionEnvironmentId;
  dockerfilePath: string;
  status: ExecutionStatus;
  testTargets: string[];
  command: string[];
  resourceLimits: WorkerResourceLimits;
  networkPolicy: WorkerNetworkPolicy;
  timeoutMs: number;
  summary: ExecutionSummary;
  logs: string[];
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExecutionListResponse {
  repositoryId: string;
  executions: TestExecutionResponse[];
}
