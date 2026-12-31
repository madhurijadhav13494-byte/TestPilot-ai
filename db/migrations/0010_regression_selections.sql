-- TEA-16: Regression selection runs (T071, T072, T073)

CREATE TABLE IF NOT EXISTS regression_selections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  analysis_id UUID REFERENCES repository_analyses(id) ON DELETE SET NULL,
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  mode VARCHAR(20) NOT NULL DEFAULT 'smart',
  base_ref VARCHAR(255) NOT NULL DEFAULT 'main',
  head_ref VARCHAR(255) NOT NULL DEFAULT 'HEAD',
  changed_files JSONB NOT NULL DEFAULT '[]'::jsonb,
  changed_functions JSONB NOT NULL DEFAULT '[]'::jsonb,
  dependency_map JSONB NOT NULL DEFAULT '{}'::jsonb,
  selected_tests JSONB NOT NULL DEFAULT '[]'::jsonb,
  full_suite_tests JSONB NOT NULL DEFAULT '[]'::jsonb,
  rationale TEXT NOT NULL DEFAULT '',
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  prioritization JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT regression_selections_mode_check CHECK (mode IN ('smart', 'full'))
);

CREATE INDEX IF NOT EXISTS regression_selections_org_repo_idx
  ON regression_selections (organization_id, repository_id, created_at DESC);
