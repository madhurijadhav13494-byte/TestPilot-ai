-- TEA-22: Pipeline-triggered quality flow (Story 10.1, FR-046)

CREATE TABLE IF NOT EXISTS pipeline_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  event_id UUID REFERENCES repository_events(id) ON DELETE SET NULL,
  delivery_id VARCHAR(128),
  trigger_type VARCHAR(30) NOT NULL DEFAULT 'webhook',
  event_type VARCHAR(50) NOT NULL DEFAULT 'push',
  branch VARCHAR(255) NOT NULL DEFAULT 'main',
  commit_sha VARCHAR(64),
  pr_number INTEGER,
  environment VARCHAR(32) NOT NULL DEFAULT 'ci',
  status VARCHAR(20) NOT NULL DEFAULT 'completed',
  analysis_id UUID REFERENCES repository_analyses(id) ON DELETE SET NULL,
  regression_selection_id UUID REFERENCES regression_selections(id) ON DELETE SET NULL,
  execution_id UUID REFERENCES test_executions(id) ON DELETE SET NULL,
  pr_check_run_id UUID REFERENCES pr_check_runs(id) ON DELETE SET NULL,
  stages JSONB NOT NULL DEFAULT '[]'::jsonb,
  safety_policy JSONB NOT NULL DEFAULT '{}'::jsonb,
  human_review_gates JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT,
  triggered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pipeline_runs_trigger_type_check
    CHECK (trigger_type IN ('webhook', 'ci_api', 'manual')),
  CONSTRAINT pipeline_runs_event_type_check
    CHECK (event_type IN ('push', 'pull_request', 'manual', 'ci_trigger')),
  CONSTRAINT pipeline_runs_status_check
    CHECK (status IN ('queued', 'running', 'completed', 'failed', 'blocked')),
  CONSTRAINT pipeline_runs_environment_check
    CHECK (environment IN ('local', 'dev', 'staging', 'ci', 'production')),
  CONSTRAINT pipeline_runs_pr_number_check
    CHECK (pr_number IS NULL OR pr_number > 0)
);

CREATE INDEX IF NOT EXISTS pipeline_runs_org_repo_idx
  ON pipeline_runs (organization_id, repository_id, created_at DESC);

CREATE INDEX IF NOT EXISTS pipeline_runs_repo_pr_idx
  ON pipeline_runs (repository_id, pr_number, created_at DESC)
  WHERE pr_number IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS pipeline_runs_delivery_repo_unique
  ON pipeline_runs (delivery_id, repository_id)
  WHERE delivery_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_pipeline_runs_updated_at ON pipeline_runs;
CREATE TRIGGER trg_pipeline_runs_updated_at
  BEFORE UPDATE ON pipeline_runs
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
