-- TEA-13: File structure, call graph, test graph nodes, assertion basis oracles,
-- approved-only saved repository tests (T052), and test execution records (T057)

ALTER TABLE repository_analyses
  ADD COLUMN IF NOT EXISTS file_structure JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS call_graph JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE code_nodes
  DROP CONSTRAINT IF EXISTS code_nodes_type_check;

ALTER TABLE code_nodes
  ADD CONSTRAINT code_nodes_type_check
    CHECK (node_type IN ('file', 'module', 'function', 'class', 'endpoint', 'model', 'test'));

ALTER TABLE test_generations
  ADD COLUMN IF NOT EXISTS assertion_basis JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS validation_pipeline JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS repository_saved_tests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  generation_id UUID NOT NULL REFERENCES test_generations(id) ON DELETE CASCADE,
  test_case_id VARCHAR(128) NOT NULL,
  category VARCHAR(40) NOT NULL,
  title VARCHAR(512) NOT NULL,
  file_path VARCHAR(512) NOT NULL,
  framework VARCHAR(64) NOT NULL,
  language VARCHAR(64) NOT NULL,
  target_symbol VARCHAR(512) NOT NULL,
  assertion_basis JSONB NOT NULL DEFAULT '{}'::jsonb,
  code TEXT NOT NULL,
  review_status VARCHAR(20) NOT NULL DEFAULT 'approved',
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  saved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT repository_saved_tests_approved_only CHECK (review_status = 'approved'),
  CONSTRAINT repository_saved_tests_unique UNIQUE (generation_id, test_case_id)
);

CREATE INDEX IF NOT EXISTS repository_saved_tests_org_repo_idx
  ON repository_saved_tests (organization_id, repository_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_repository_saved_tests_updated_at ON repository_saved_tests;
CREATE TRIGGER trg_repository_saved_tests_updated_at
  BEFORE UPDATE ON repository_saved_tests
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS test_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  analysis_id UUID REFERENCES repository_analyses(id) ON DELETE SET NULL,
  generation_id UUID REFERENCES test_generations(id) ON DELETE SET NULL,
  worker_job_id UUID REFERENCES worker_jobs(id) ON DELETE SET NULL,
  triggered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  branch VARCHAR(255) NOT NULL DEFAULT 'main',
  commit_sha VARCHAR(64),
  language VARCHAR(64) NOT NULL,
  framework VARCHAR(64) NOT NULL,
  environment VARCHAR(64) NOT NULL,
  dockerfile_path VARCHAR(512) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'queued',
  test_targets JSONB NOT NULL DEFAULT '[]'::jsonb,
  command JSONB NOT NULL DEFAULT '[]'::jsonb,
  resource_limits JSONB NOT NULL DEFAULT '{"memoryMb":512,"cpus":1,"pidsLimit":128}'::jsonb,
  network_policy VARCHAR(20) NOT NULL DEFAULT 'none',
  timeout_ms INTEGER NOT NULL DEFAULT 300000,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  logs JSONB NOT NULL DEFAULT '[]'::jsonb,
  error TEXT,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT test_executions_status_check
    CHECK (status IN ('queued', 'running', 'completed', 'failed', 'timeout', 'cancelled')),
  CONSTRAINT test_executions_network_policy_check
    CHECK (network_policy IN ('none', 'restricted', 'allowlist'))
);

CREATE INDEX IF NOT EXISTS test_executions_org_repo_idx
  ON test_executions (organization_id, repository_id, created_at DESC);

CREATE INDEX IF NOT EXISTS test_executions_worker_job_idx
  ON test_executions (worker_job_id)
  WHERE worker_job_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_test_executions_updated_at ON test_executions;
CREATE TRIGGER trg_test_executions_updated_at
  BEFORE UPDATE ON test_executions
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
