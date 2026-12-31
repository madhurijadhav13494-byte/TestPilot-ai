-- TEA-14: Internal worker execution results, stack traces, artifacts, and execution history (T061, T062)

ALTER TABLE test_executions
  ADD COLUMN IF NOT EXISTS stack_traces JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS exit_code INTEGER,
  ADD COLUMN IF NOT EXISTS test_results JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS worker_id VARCHAR(255);

CREATE TABLE IF NOT EXISTS execution_artifacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  execution_id UUID NOT NULL REFERENCES test_executions(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  artifact_type VARCHAR(40) NOT NULL DEFAULT 'other',
  mime_type VARCHAR(128) NOT NULL DEFAULT 'text/plain',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  storage_key VARCHAR(1024),
  content_text TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT execution_artifacts_type_check
    CHECK (artifact_type IN ('log', 'junit', 'coverage', 'screenshot', 'trace', 'report', 'stack_trace', 'other')),
  CONSTRAINT execution_artifacts_size_check CHECK (size_bytes >= 0)
);

CREATE INDEX IF NOT EXISTS execution_artifacts_execution_idx
  ON execution_artifacts (execution_id, created_at ASC);

CREATE INDEX IF NOT EXISTS execution_artifacts_org_repo_idx
  ON execution_artifacts (organization_id, repository_id, created_at DESC);

CREATE TABLE IF NOT EXISTS execution_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  execution_id UUID NOT NULL REFERENCES test_executions(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  event_type VARCHAR(40) NOT NULL,
  status VARCHAR(20) NOT NULL,
  actor_type VARCHAR(20) NOT NULL DEFAULT 'system',
  actor_id VARCHAR(255),
  message TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT execution_history_event_type_check
    CHECK (event_type IN ('queued', 'started', 'results_received', 'completed', 'failed', 'timeout', 'cancelled', 'artifact_stored')),
  CONSTRAINT execution_history_status_check
    CHECK (status IN ('queued', 'running', 'completed', 'failed', 'timeout', 'cancelled')),
  CONSTRAINT execution_history_actor_type_check
    CHECK (actor_type IN ('user', 'worker', 'system'))
);

CREATE INDEX IF NOT EXISTS execution_history_execution_idx
  ON execution_history (execution_id, created_at ASC);

CREATE INDEX IF NOT EXISTS execution_history_org_repo_idx
  ON execution_history (organization_id, repository_id, created_at DESC);
