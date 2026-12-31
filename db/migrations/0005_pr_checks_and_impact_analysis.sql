-- Pull request status updates, GitHub Checks, org PR comment settings, and impact analysis (TEA-12: Story 2.4, T046)

CREATE TABLE IF NOT EXISTS organization_github_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  pr_status_checks_enabled BOOLEAN NOT NULL DEFAULT true,
  pr_comments_enabled BOOLEAN NOT NULL DEFAULT false,
  check_name VARCHAR(120) NOT NULL DEFAULT 'TesyPilot AI Tests',
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT org_github_settings_org_unique UNIQUE (organization_id),
  CONSTRAINT org_github_settings_check_name_not_blank CHECK (btrim(check_name) <> '')
);

CREATE INDEX IF NOT EXISTS org_github_settings_org_idx
  ON organization_github_settings (organization_id);

DROP TRIGGER IF EXISTS trg_org_github_settings_updated_at ON organization_github_settings;
CREATE TRIGGER trg_org_github_settings_updated_at
  BEFORE UPDATE ON organization_github_settings
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS pr_check_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  worker_job_id UUID REFERENCES worker_jobs(id) ON DELETE SET NULL,
  triggered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  pr_number INTEGER NOT NULL,
  head_sha VARCHAR(64) NOT NULL,
  branch VARCHAR(255),
  check_name VARCHAR(120) NOT NULL DEFAULT 'TesyPilot AI Tests',
  execution_status VARCHAR(20) NOT NULL DEFAULT 'completed',
  conclusion VARCHAR(20) NOT NULL DEFAULT 'success',
  commit_status_state VARCHAR(20) NOT NULL DEFAULT 'success',
  tests_passed INTEGER NOT NULL DEFAULT 0,
  tests_failed INTEGER NOT NULL DEFAULT 0,
  tests_skipped INTEGER NOT NULL DEFAULT 0,
  tests_total INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  coverage_percent NUMERIC(5,2),
  summary TEXT NOT NULL DEFAULT '',
  details_url VARCHAR(1024),
  github_check_run_id VARCHAR(64),
  status_delivery_mode VARCHAR(20) NOT NULL DEFAULT 'recorded',
  status_delivery_state VARCHAR(20) NOT NULL DEFAULT 'recorded_local',
  status_delivery_error TEXT,
  comment_enabled BOOLEAN NOT NULL DEFAULT false,
  comment_posted BOOLEAN NOT NULL DEFAULT false,
  github_comment_id VARCHAR(64),
  comment_body TEXT,
  comment_delivery_state VARCHAR(20) NOT NULL DEFAULT 'disabled',
  comment_delivery_error TEXT,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pr_check_runs_pr_number_check CHECK (pr_number > 0),
  CONSTRAINT pr_check_runs_head_sha_not_blank CHECK (btrim(head_sha) <> ''),
  CONSTRAINT pr_check_runs_execution_status_check
    CHECK (execution_status IN ('queued', 'in_progress', 'completed', 'failed', 'timeout', 'cancelled')),
  CONSTRAINT pr_check_runs_conclusion_check
    CHECK (conclusion IN ('success', 'failure', 'neutral', 'cancelled', 'timed_out')),
  CONSTRAINT pr_check_runs_commit_state_check
    CHECK (commit_status_state IN ('success', 'failure', 'pending', 'error')),
  CONSTRAINT pr_check_runs_delivery_mode_check
    CHECK (status_delivery_mode IN ('github_api', 'recorded')),
  CONSTRAINT pr_check_runs_status_delivery_state_check
    CHECK (status_delivery_state IN ('delivered', 'recorded_local', 'disabled', 'failed')),
  CONSTRAINT pr_check_runs_comment_delivery_state_check
    CHECK (comment_delivery_state IN ('delivered', 'recorded_local', 'disabled', 'failed')),
  CONSTRAINT pr_check_runs_counts_non_negative
    CHECK (tests_passed >= 0 AND tests_failed >= 0 AND tests_skipped >= 0 AND tests_total >= 0 AND duration_ms >= 0)
);

CREATE INDEX IF NOT EXISTS pr_check_runs_org_repo_idx
  ON pr_check_runs (organization_id, repository_id, created_at DESC);

CREATE INDEX IF NOT EXISTS pr_check_runs_repo_pr_idx
  ON pr_check_runs (repository_id, pr_number, created_at DESC);

DROP TRIGGER IF EXISTS trg_pr_check_runs_updated_at ON pr_check_runs;
CREATE TRIGGER trg_pr_check_runs_updated_at
  BEFORE UPDATE ON pr_check_runs
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS impact_analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  analysis_id UUID REFERENCES repository_analyses(id) ON DELETE SET NULL,
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  base_ref VARCHAR(255),
  head_ref VARCHAR(255),
  pr_number INTEGER,
  changed_files JSONB NOT NULL DEFAULT '[]'::jsonb,
  impacted_files JSONB NOT NULL DEFAULT '[]'::jsonb,
  impacted_symbols JSONB NOT NULL DEFAULT '[]'::jsonb,
  impacted_endpoints JSONB NOT NULL DEFAULT '[]'::jsonb,
  impacted_models JSONB NOT NULL DEFAULT '[]'::jsonb,
  impacted_tests JSONB NOT NULL DEFAULT '[]'::jsonb,
  risk_score INTEGER NOT NULL DEFAULT 0,
  risk_level VARCHAR(20) NOT NULL DEFAULT 'low',
  recommended_scope VARCHAR(20) NOT NULL DEFAULT 'targeted',
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT impact_analyses_risk_score_check CHECK (risk_score >= 0 AND risk_score <= 100),
  CONSTRAINT impact_analyses_risk_level_check
    CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
  CONSTRAINT impact_analyses_scope_check
    CHECK (recommended_scope IN ('targeted', 'expanded', 'full_suite'))
);

CREATE INDEX IF NOT EXISTS impact_analyses_org_repo_idx
  ON impact_analyses (organization_id, repository_id, created_at DESC);
