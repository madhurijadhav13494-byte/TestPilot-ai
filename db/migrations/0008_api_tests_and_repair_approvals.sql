-- TEA-17: API test runs (T089-T092) and test repair approval requests (T107)

CREATE TABLE IF NOT EXISTS api_test_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  analysis_id UUID REFERENCES repository_analyses(id) ON DELETE SET NULL,
  execution_id UUID REFERENCES test_executions(id) ON DELETE SET NULL,
  triggered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  source_type VARCHAR(40) NOT NULL DEFAULT 'discovery',
  base_url VARCHAR(512),
  status VARCHAR(20) NOT NULL DEFAULT 'completed',
  sla_threshold_ms INTEGER NOT NULL DEFAULT 500,
  endpoints JSONB NOT NULL DEFAULT '[]'::jsonb,
  results JSONB NOT NULL DEFAULT '[]'::jsonb,
  report JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT api_test_runs_source_type_check
    CHECK (source_type IN ('openapi', 'discovery', 'analysis', 'manual', 'mixed')),
  CONSTRAINT api_test_runs_status_check
    CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  CONSTRAINT api_test_runs_sla_check CHECK (sla_threshold_ms >= 1)
);

CREATE INDEX IF NOT EXISTS api_test_runs_org_repo_idx
  ON api_test_runs (organization_id, repository_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_api_test_runs_updated_at ON api_test_runs;
CREATE TRIGGER trg_api_test_runs_updated_at
  BEFORE UPDATE ON api_test_runs
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS repair_approval_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  source_execution_id UUID REFERENCES test_executions(id) ON DELETE SET NULL,
  rerun_execution_id UUID REFERENCES test_executions(id) ON DELETE SET NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  decided_by UUID REFERENCES users(id) ON DELETE SET NULL,
  title VARCHAR(255) NOT NULL,
  file_path VARCHAR(512) NOT NULL,
  branch VARCHAR(255) NOT NULL DEFAULT 'main',
  rationale TEXT NOT NULL DEFAULT '',
  original_content TEXT NOT NULL,
  proposed_content TEXT NOT NULL,
  review_patch TEXT NOT NULL DEFAULT '',
  relevant_tests JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(40) NOT NULL DEFAULT 'pending_review',
  merge_status VARCHAR(40) NOT NULL DEFAULT 'never_auto_merged',
  auto_merge BOOLEAN NOT NULL DEFAULT false,
  decision_note TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT repair_approval_status_check
    CHECK (status IN ('pending_review', 'approved_pending_rerun', 'rejected')),
  CONSTRAINT repair_approval_merge_status_check
    CHECK (merge_status IN ('never_auto_merged', 'review_required')),
  CONSTRAINT repair_approval_never_auto_merge CHECK (auto_merge = false)
);

CREATE INDEX IF NOT EXISTS repair_approval_requests_org_repo_idx
  ON repair_approval_requests (organization_id, repository_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_repair_approval_requests_updated_at ON repair_approval_requests;
CREATE TRIGGER trg_repair_approval_requests_updated_at
  BEFORE UPDATE ON repair_approval_requests
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
