-- Repository sync (branches, commits, sync runs), code analysis, knowledge graph, and test generation (TEA-11)

CREATE TABLE IF NOT EXISTS repository_branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  head_sha VARCHAR(64),
  is_default BOOLEAN NOT NULL DEFAULT false,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT repository_branches_repo_name_unique UNIQUE (repository_id, name),
  CONSTRAINT repository_branches_name_not_blank CHECK (btrim(name) <> '')
);

CREATE INDEX IF NOT EXISTS repository_branches_org_repo_idx
  ON repository_branches (organization_id, repository_id, name);

DROP TRIGGER IF EXISTS trg_repository_branches_updated_at ON repository_branches;
CREATE TRIGGER trg_repository_branches_updated_at
  BEFORE UPDATE ON repository_branches
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS repository_commits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  sha VARCHAR(64) NOT NULL,
  branch VARCHAR(255),
  message TEXT NOT NULL DEFAULT '',
  author_name VARCHAR(255),
  committed_at TIMESTAMPTZ,
  added_files JSONB NOT NULL DEFAULT '[]'::jsonb,
  modified_files JSONB NOT NULL DEFAULT '[]'::jsonb,
  removed_files JSONB NOT NULL DEFAULT '[]'::jsonb,
  changed_files JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT repository_commits_repo_sha_unique UNIQUE (repository_id, sha),
  CONSTRAINT repository_commits_sha_not_blank CHECK (btrim(sha) <> '')
);

CREATE INDEX IF NOT EXISTS repository_commits_org_repo_idx
  ON repository_commits (organization_id, repository_id, committed_at DESC NULLS LAST, created_at DESC);

CREATE INDEX IF NOT EXISTS repository_commits_branch_idx
  ON repository_commits (repository_id, branch);

CREATE TABLE IF NOT EXISTS repository_sync_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  triggered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  trigger_type VARCHAR(20) NOT NULL DEFAULT 'manual',
  status VARCHAR(20) NOT NULL DEFAULT 'synced',
  branches_synced INTEGER NOT NULL DEFAULT 0,
  commits_synced INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT repository_sync_runs_trigger_check
    CHECK (trigger_type IN ('manual', 'scheduled', 'webhook')),
  CONSTRAINT repository_sync_runs_status_check
    CHECK (status IN ('queued', 'running', 'synced', 'error'))
);

CREATE INDEX IF NOT EXISTS repository_sync_runs_repo_idx
  ON repository_sync_runs (organization_id, repository_id, created_at DESC);

CREATE TABLE IF NOT EXISTS repository_analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  worker_job_id UUID REFERENCES worker_jobs(id) ON DELETE SET NULL,
  branch VARCHAR(255) NOT NULL DEFAULT 'main',
  commit_sha VARCHAR(64),
  status VARCHAR(20) NOT NULL DEFAULT 'completed',
  languages JSONB NOT NULL DEFAULT '[]'::jsonb,
  frameworks JSONB NOT NULL DEFAULT '[]'::jsonb,
  functions JSONB NOT NULL DEFAULT '[]'::jsonb,
  classes JSONB NOT NULL DEFAULT '[]'::jsonb,
  imports JSONB NOT NULL DEFAULT '[]'::jsonb,
  dependencies JSONB NOT NULL DEFAULT '[]'::jsonb,
  endpoints JSONB NOT NULL DEFAULT '[]'::jsonb,
  models JSONB NOT NULL DEFAULT '[]'::jsonb,
  complexity JSONB NOT NULL DEFAULT '{}'::jsonb,
  conventions JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT repository_analyses_status_check
    CHECK (status IN ('queued', 'running', 'completed', 'failed'))
);

CREATE INDEX IF NOT EXISTS repository_analyses_org_repo_idx
  ON repository_analyses (organization_id, repository_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_repository_analyses_updated_at ON repository_analyses;
CREATE TRIGGER trg_repository_analyses_updated_at
  BEFORE UPDATE ON repository_analyses
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS code_nodes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  analysis_id UUID NOT NULL REFERENCES repository_analyses(id) ON DELETE CASCADE,
  node_type VARCHAR(40) NOT NULL,
  name VARCHAR(255) NOT NULL,
  qualified_name VARCHAR(512) NOT NULL,
  file_path VARCHAR(512) NOT NULL,
  line_start INTEGER,
  line_end INTEGER,
  language VARCHAR(64),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT code_nodes_type_check
    CHECK (node_type IN ('file', 'module', 'function', 'class', 'endpoint', 'model'))
);

CREATE INDEX IF NOT EXISTS code_nodes_org_repo_idx
  ON code_nodes (organization_id, repository_id, analysis_id);

CREATE INDEX IF NOT EXISTS code_nodes_search_idx
  ON code_nodes (repository_id, node_type, LOWER(name));

CREATE INDEX IF NOT EXISTS code_nodes_qualified_idx
  ON code_nodes (repository_id, LOWER(qualified_name));

CREATE TABLE IF NOT EXISTS code_edges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  analysis_id UUID NOT NULL REFERENCES repository_analyses(id) ON DELETE CASCADE,
  source_node_id UUID NOT NULL REFERENCES code_nodes(id) ON DELETE CASCADE,
  target_node_id UUID NOT NULL REFERENCES code_nodes(id) ON DELETE CASCADE,
  edge_type VARCHAR(40) NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT code_edges_type_check
    CHECK (edge_type IN ('contains', 'imports', 'depends_on', 'exposes', 'uses_model', 'calls'))
);

CREATE INDEX IF NOT EXISTS code_edges_org_repo_idx
  ON code_edges (organization_id, repository_id, analysis_id);

CREATE INDEX IF NOT EXISTS code_edges_source_idx
  ON code_edges (source_node_id);

CREATE INDEX IF NOT EXISTS code_edges_target_idx
  ON code_edges (target_node_id);

CREATE TABLE IF NOT EXISTS test_generations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  analysis_id UUID REFERENCES repository_analyses(id) ON DELETE SET NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  framework VARCHAR(64) NOT NULL,
  language VARCHAR(64) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'generated',
  validation_status VARCHAR(20) NOT NULL DEFAULT 'valid',
  validation_issues JSONB NOT NULL DEFAULT '[]'::jsonb,
  conventions_used JSONB NOT NULL DEFAULT '{}'::jsonb,
  generated_tests JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT test_generations_status_check
    CHECK (status IN ('generated', 'validated', 'approved', 'rejected')),
  CONSTRAINT test_generations_validation_check
    CHECK (validation_status IN ('valid', 'warning', 'invalid'))
);

CREATE INDEX IF NOT EXISTS test_generations_org_repo_idx
  ON test_generations (organization_id, repository_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_test_generations_updated_at ON test_generations;
CREATE TRIGGER trg_test_generations_updated_at
  BEFORE UPDATE ON test_generations
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
