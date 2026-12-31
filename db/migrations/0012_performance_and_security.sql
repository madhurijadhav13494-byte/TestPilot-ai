-- TEA-19: Performance test runs (T109-T112) and Security scan runs & findings (T114-T117)

CREATE TABLE IF NOT EXISTS performance_test_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  triggered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  baseline_run_id UUID REFERENCES performance_test_runs(id) ON DELETE SET NULL,
  tool VARCHAR(24) NOT NULL,
  scenario_name VARCHAR(255) NOT NULL DEFAULT 'Default load test',
  target_url VARCHAR(1024),
  branch VARCHAR(255) NOT NULL DEFAULT 'main',
  commit_sha VARCHAR(128),
  status VARCHAR(24) NOT NULL DEFAULT 'completed',
  environment VARCHAR(64) NOT NULL DEFAULT 'controlled-sandbox',
  limits JSONB NOT NULL DEFAULT '{}'::jsonb,
  command JSONB NOT NULL DEFAULT '[]'::jsonb,
  metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  comparison JSONB,
  report JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT performance_test_runs_tool_check
    CHECK (tool IN ('k6', 'locust')),
  CONSTRAINT performance_test_runs_status_check
    CHECK (status IN ('queued', 'running', 'completed', 'failed', 'timeout', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS performance_test_runs_org_repo_idx
  ON performance_test_runs (organization_id, repository_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_performance_test_runs_updated_at ON performance_test_runs;
CREATE TRIGGER trg_performance_test_runs_updated_at
  BEFORE UPDATE ON performance_test_runs
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS security_scans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  triggered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  environment VARCHAR(32) NOT NULL DEFAULT 'staging',
  target_url VARCHAR(1024),
  branch VARCHAR(255) NOT NULL DEFAULT 'main',
  commit_sha VARCHAR(128),
  status VARCHAR(24) NOT NULL DEFAULT 'completed',
  scanners JSONB NOT NULL DEFAULT '["semgrep","gitleaks","osv-scanner","trivy"]'::jsonb,
  policy JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  report JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT security_scans_env_check
    CHECK (environment IN ('local', 'dev', 'staging', 'ci', 'production')),
  CONSTRAINT security_scans_status_check
    CHECK (status IN ('queued', 'running', 'completed', 'blocked', 'failed'))
);

CREATE INDEX IF NOT EXISTS security_scans_org_repo_idx
  ON security_scans (organization_id, repository_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_security_scans_updated_at ON security_scans;
CREATE TRIGGER trg_security_scans_updated_at
  BEFORE UPDATE ON security_scans
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS security_findings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id UUID NOT NULL REFERENCES security_scans(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  scanner VARCHAR(32) NOT NULL,
  category VARCHAR(48) NOT NULL,
  kind VARCHAR(32) NOT NULL DEFAULT 'confirmed_failure',
  severity VARCHAR(20) NOT NULL,
  title VARCHAR(512) NOT NULL,
  description TEXT NOT NULL,
  file_path VARCHAR(512) NOT NULL DEFAULT '',
  line_start INTEGER,
  line_end INTEGER,
  reproduction TEXT NOT NULL DEFAULT '',
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  remediation TEXT NOT NULL DEFAULT '',
  confidence NUMERIC(4,3) NOT NULL DEFAULT 0.800,
  rule_id VARCHAR(128),
  cve_id VARCHAR(64),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT security_findings_scanner_check
    CHECK (scanner IN ('semgrep', 'gitleaks', 'osv-scanner', 'trivy', 'policy-engine')),
  CONSTRAINT security_findings_category_check
    CHECK (category IN ('secret', 'insecure_config', 'sql_injection', 'xss', 'auth', 'dependency_vulnerability', 'container_vulnerability', 'other')),
  CONSTRAINT security_findings_kind_check
    CHECK (kind IN ('confirmed_failure', 'ai_potential')),
  CONSTRAINT security_findings_severity_check
    CHECK (severity IN ('critical', 'high', 'medium', 'low', 'info')),
  CONSTRAINT security_findings_confidence_check
    CHECK (confidence >= 0 AND confidence <= 1)
);

CREATE INDEX IF NOT EXISTS security_findings_scan_idx
  ON security_findings (scan_id, severity);

CREATE INDEX IF NOT EXISTS security_findings_org_repo_idx
  ON security_findings (organization_id, repository_id, created_at DESC);
