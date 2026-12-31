-- TEA-18: Browser E2E runs (T094-T097), coverage reports (T099-T102), and test repairs (T104-T106)

CREATE TABLE IF NOT EXISTS e2e_test_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  triggered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  base_url VARCHAR(512),
  status VARCHAR(20) NOT NULL DEFAULT 'completed',
  browsers JSONB NOT NULL DEFAULT '["chromium"]'::jsonb,
  viewports JSONB NOT NULL DEFAULT '["desktop","tablet","mobile"]'::jsonb,
  inputs JSONB NOT NULL DEFAULT '{}'::jsonb,
  scenarios JSONB NOT NULL DEFAULT '[]'::jsonb,
  results JSONB NOT NULL DEFAULT '[]'::jsonb,
  artifacts JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT e2e_test_runs_status_check
    CHECK (status IN ('queued', 'running', 'completed', 'failed'))
);

CREATE INDEX IF NOT EXISTS e2e_test_runs_org_repo_idx
  ON e2e_test_runs (organization_id, repository_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_e2e_test_runs_updated_at ON e2e_test_runs;
CREATE TRIGGER trg_e2e_test_runs_updated_at
  BEFORE UPDATE ON e2e_test_runs
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS coverage_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  execution_id UUID NOT NULL REFERENCES test_executions(id) ON DELETE CASCADE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  adapter VARCHAR(40) NOT NULL,
  commit_sha VARCHAR(128),
  branch VARCHAR(255) NOT NULL DEFAULT 'main',
  metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  modules JSONB NOT NULL DEFAULT '[]'::jsonb,
  uncovered_code JSONB NOT NULL DEFAULT '[]'::jsonb,
  comparison JSONB,
  scorecard JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT coverage_reports_adapter_check
    CHECK (adapter IN ('coverage-py', 'istanbul', 'vitest-coverage', 'jacoco', 'go-coverage'))
);

CREATE INDEX IF NOT EXISTS coverage_reports_org_repo_idx
  ON coverage_reports (organization_id, repository_id, created_at DESC);

CREATE INDEX IF NOT EXISTS coverage_reports_execution_idx
  ON coverage_reports (execution_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_coverage_reports_updated_at ON coverage_reports;
CREATE TRIGGER trg_coverage_reports_updated_at
  BEFORE UPDATE ON coverage_reports
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS test_repairs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  execution_id UUID NOT NULL REFERENCES test_executions(id) ON DELETE CASCADE,
  approval_proposal_id UUID REFERENCES repair_approval_requests(id) ON DELETE SET NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  decided_by UUID REFERENCES users(id) ON DELETE SET NULL,
  test_id VARCHAR(255) NOT NULL,
  test_name VARCHAR(512) NOT NULL,
  file_path VARCHAR(512) NOT NULL DEFAULT '',
  line_number INTEGER,
  classification VARCHAR(32) NOT NULL,
  confidence NUMERIC(4,3) NOT NULL DEFAULT 0.500,
  status VARCHAR(40) NOT NULL DEFAULT 'proposed',
  merge_status VARCHAR(40) NOT NULL DEFAULT 'never_auto_merged',
  auto_merge BOOLEAN NOT NULL DEFAULT false,
  diagnosis JSONB NOT NULL DEFAULT '{}'::jsonb,
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  incorrect_assumptions JSONB NOT NULL DEFAULT '[]'::jsonb,
  original_content TEXT NOT NULL DEFAULT '',
  proposed_content TEXT NOT NULL DEFAULT '',
  patch_diff TEXT NOT NULL DEFAULT '',
  decision_note TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT test_repairs_classification_check
    CHECK (classification IN ('bug', 'broken_test', 'environment')),
  CONSTRAINT test_repairs_confidence_check
    CHECK (confidence >= 0 AND confidence <= 1),
  CONSTRAINT test_repairs_status_check
    CHECK (status IN ('proposed', 'approved_pending_rerun', 'rejected')),
  CONSTRAINT test_repairs_merge_status_check
    CHECK (merge_status IN ('never_auto_merged', 'review_required')),
  CONSTRAINT test_repairs_never_auto_merge CHECK (auto_merge = false)
);

CREATE INDEX IF NOT EXISTS test_repairs_org_repo_idx
  ON test_repairs (organization_id, repository_id, created_at DESC);

CREATE INDEX IF NOT EXISTS test_repairs_execution_idx
  ON test_repairs (execution_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_test_repairs_updated_at ON test_repairs;
CREATE TRIGGER trg_test_repairs_updated_at
  BEFORE UPDATE ON test_repairs
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
