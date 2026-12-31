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

export const EXECUTION_ARTIFACT_TYPES = [
  'log',
  'junit',
  'coverage',
  'screenshot',
  'trace',
  'report',
  'stack_trace',
  'other',
] as const;

export type ExecutionArtifactType = (typeof EXECUTION_ARTIFACT_TYPES)[number];

export const EXECUTION_HISTORY_EVENT_TYPES = [
  'queued',
  'started',
  'results_received',
  'completed',
  'failed',
  'timeout',
  'cancelled',
  'artifact_stored',
] as const;

export type ExecutionHistoryEventType = (typeof EXECUTION_HISTORY_EVENT_TYPES)[number];

export const EXECUTION_ACTOR_TYPES = ['user', 'worker', 'system'] as const;

export type ExecutionActorType = (typeof EXECUTION_ACTOR_TYPES)[number];

export interface ExecutionSummary {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  coveragePercent: number | null;
}

export interface ExecutionStackTrace {
  testName: string;
  message: string;
  file: string | null;
  line: number | null;
  column: number | null;
  raw: string;
}

export interface ExecutionTestCaseResult {
  name: string;
  file: string | null;
  status: 'passed' | 'failed' | 'skipped' | 'error';
  durationMs: number;
  errorMessage: string | null;
  stackTrace: string | null;
}

export interface TestExecutionResponse {
  id: string;
  executionId: string;
  organizationId: string;
  repositoryId: string;
  analysisId: string | null;
  generationId: string | null;
  workerJobId: string | null;
  workerId: string | null;
  triggeredBy: string | null;
  branch: string;
  commitSha: string | null;
  prNumber?: number | null;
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
  exitCode: number | null;
  summary: ExecutionSummary;
  testResults: ExecutionTestCaseResult[];
  logs: string[];
  stackTraces: ExecutionStackTrace[];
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
