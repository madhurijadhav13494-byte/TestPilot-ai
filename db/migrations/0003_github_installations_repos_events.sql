-- GitHub App installations, connected repositories, webhook idempotency, and repository events (TEA-10: T030-T035)

CREATE TABLE IF NOT EXISTS github_installations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  github_installation_id VARCHAR(64) NOT NULL,
  account_login VARCHAR(255) NOT NULL,
  account_type VARCHAR(32) NOT NULL DEFAULT 'Organization',
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  installed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT github_installations_org_gh_id_unique
    UNIQUE (organization_id, github_installation_id),
  CONSTRAINT github_installations_account_type_check
    CHECK (account_type IN ('Organization', 'User')),
  CONSTRAINT github_installations_status_check
    CHECK (status IN ('active', 'pending', 'suspended', 'removed')),
  CONSTRAINT github_installations_login_not_blank
    CHECK (btrim(account_login) <> '')
);

CREATE INDEX IF NOT EXISTS github_installations_org_idx
  ON github_installations (organization_id);

DROP TRIGGER IF EXISTS trg_github_installations_updated_at ON github_installations;
CREATE TRIGGER trg_github_installations_updated_at
  BEFORE UPDATE ON github_installations
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS repositories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  installation_id UUID REFERENCES github_installations(id) ON DELETE SET NULL,
  github_repo_id VARCHAR(64),
  owner VARCHAR(255) NOT NULL,
  name VARCHAR(255) NOT NULL,
  full_name VARCHAR(512) NOT NULL,
  default_branch VARCHAR(255) NOT NULL DEFAULT 'main',
  selected_branches JSONB NOT NULL DEFAULT '["main"]'::jsonb,
  is_selected BOOLEAN NOT NULL DEFAULT true,
  is_private BOOLEAN NOT NULL DEFAULT true,
  sync_status VARCHAR(20) NOT NULL DEFAULT 'idle',
  sync_error TEXT,
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT repositories_org_full_name_unique
    UNIQUE (organization_id, full_name),
  CONSTRAINT repositories_sync_status_check
    CHECK (sync_status IN ('idle', 'pending', 'syncing', 'synced', 'error')),
  CONSTRAINT repositories_full_name_not_blank
    CHECK (btrim(full_name) <> '')
);

CREATE INDEX IF NOT EXISTS repositories_org_idx
  ON repositories (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS repositories_full_name_idx
  ON repositories (LOWER(full_name));

CREATE INDEX IF NOT EXISTS repositories_github_repo_id_idx
  ON repositories (github_repo_id)
  WHERE github_repo_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_repositories_updated_at ON repositories;
CREATE TRIGGER trg_repositories_updated_at
  BEFORE UPDATE ON repositories
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS repository_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  delivery_id VARCHAR(128) NOT NULL,
  event_type VARCHAR(50) NOT NULL,
  action VARCHAR(50),
  branch VARCHAR(255),
  commit_sha VARCHAR(64),
  commit_message TEXT,
  author_name VARCHAR(255),
  pr_number INTEGER,
  pr_title TEXT,
  changed_files JSONB NOT NULL DEFAULT '[]'::jsonb,
  commits JSONB NOT NULL DEFAULT '[]'::jsonb,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT repository_events_delivery_repo_unique
    UNIQUE (delivery_id, repository_id),
  CONSTRAINT repository_events_type_check
    CHECK (event_type IN ('push', 'pull_request', 'ping', 'installation', 'repository', 'other'))
);

CREATE INDEX IF NOT EXISTS repository_events_org_repo_idx
  ON repository_events (organization_id, repository_id, received_at DESC);

CREATE INDEX IF NOT EXISTS repository_events_repo_received_idx
  ON repository_events (repository_id, received_at DESC);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id VARCHAR(128) NOT NULL UNIQUE,
  event_type VARCHAR(50) NOT NULL,
  organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
  repository_id UUID REFERENCES repositories(id) ON DELETE SET NULL,
  signature_valid BOOLEAN NOT NULL DEFAULT true,
  status VARCHAR(20) NOT NULL DEFAULT 'processed',
  payload_hash VARCHAR(64) NOT NULL,
  error TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT webhook_deliveries_status_check
    CHECK (status IN ('processed', 'ignored', 'failed'))
);

CREATE INDEX IF NOT EXISTS webhook_deliveries_received_idx
  ON webhook_deliveries (received_at DESC);
