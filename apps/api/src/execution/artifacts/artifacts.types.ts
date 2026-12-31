import type {
  ExecutionActorType,
  ExecutionArtifactType,
  ExecutionHistoryEventType,
  ExecutionStatus,
} from '../execution.types';

export interface StoreArtifactInput {
  executionId: string;
  organizationId: string;
  repositoryId: string;
  name: string;
  artifactType: ExecutionArtifactType;
  mimeType?: string;
  content: string;
  metadata?: Record<string, unknown>;
}

export interface ExecutionArtifactResponse {
  id: string;
  artifactId: string;
  executionId: string;
  organizationId: string;
  repositoryId: string;
  name: string;
  artifactType: ExecutionArtifactType;
  mimeType: string;
  sizeBytes: number;
  storageKey: string | null;
  contentText: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ExecutionArtifactListResponse {
  executionId: string;
  artifacts: ExecutionArtifactResponse[];
}

export interface RecordHistoryInput {
  executionId: string;
  organizationId: string;
  repositoryId: string;
  eventType: ExecutionHistoryEventType;
  status: ExecutionStatus;
  actorType: ExecutionActorType;
  actorId?: string | null;
  message: string;
  payload?: Record<string, unknown>;
}

export interface ExecutionHistoryEntryResponse {
  id: string;
  historyId: string;
  executionId: string;
  organizationId: string;
  repositoryId: string;
  eventType: ExecutionHistoryEventType;
  status: ExecutionStatus;
  actorType: ExecutionActorType;
  actorId: string | null;
  message: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface ExecutionHistoryListResponse {
  executionId: string;
  history: ExecutionHistoryEntryResponse[];
}
