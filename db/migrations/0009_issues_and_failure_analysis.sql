-- TEA-15: Detected issues and failure analysis reports (T064-T069)

CREATE TABLE IF NOT EXISTS detected_issues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  execution_id UUID REFERENCES test_executions(id) ON DELETE SET NULL,
  title VARCHAR(512) NOT NULL,
  description TEXT NOT NULL,
  source VARCHAR(40) NOT NULL,
  category VARCHAR(64) NOT NULL,
  kind VARCHAR(40) NOT NULL,
  severity VARCHAR(20) NOT NULL,
  file_path VARCHAR(512) NOT NULL DEFAULT '',
  line_start INTEGER,
  line_end INTEGER,
  reproduction TEXT NOT NULL DEFAULT '',
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  remediation TEXT NOT NULL DEFAULT '',
  confidence NUMERIC(4,3) NOT NULL DEFAULT 0.500,
  status VARCHAR(20) NOT NULL DEFAULT 'open',
  classification_rationale TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT detected_issues_source_check
    CHECK (source IN ('static', 'runtime', 'dependency', 'combined')),
  CONSTRAINT detected_issues_kind_check
    CHECK (kind IN ('confirmed_failure', 'ai_potential')),
  CONSTRAINT detected_issues_severity_check
    CHECK (severity IN ('critical', 'high', 'medium', 'low', 'info')),
  CONSTRAINT detected_issues_status_check
    CHECK (status IN ('open', 'acknowledged', 'resolved', 'dismissed')),
  CONSTRAINT detected_issues_confidence_check
    CHECK (confidence >= 0 AND confidence <= 1)
);

CREATE INDEX IF NOT EXISTS detected_issues_org_repo_idx
  ON detected_issues (organization_id, repository_id, created_at DESC);

CREATE INDEX IF NOT EXISTS detected_issues_execution_idx
  ON detected_issues (execution_id)
  WHERE execution_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS detected_issues_filter_idx
  ON detected_issues (organization_id, severity, kind);

DROP TRIGGER IF EXISTS trg_detected_issues_updated_at ON detected_issues;
CREATE TRIGGER trg_detected_issues_updated_at
  BEFORE UPDATE ON detected_issues
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
