-- Subscriptions and durable worker job queue schema (TEA-9: T029, T056)

CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  plan VARCHAR(50) NOT NULL DEFAULT 'free',
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  billing_details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT subscriptions_org_unique UNIQUE (organization_id),
  CONSTRAINT subscriptions_plan_check
    CHECK (plan IN ('free', 'startup', 'agency', 'enterprise')),
  CONSTRAINT subscriptions_status_check
    CHECK (status IN ('active', 'past_due', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS subscriptions_organization_id_idx
  ON subscriptions (organization_id);

DROP TRIGGER IF EXISTS trg_subscriptions_updated_at ON subscriptions;
CREATE TRIGGER trg_subscriptions_updated_at
  BEFORE UPDATE ON subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS worker_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  kind VARCHAR(50) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'queued',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  result JSONB,
  error TEXT,
  resource_limits JSONB NOT NULL DEFAULT '{"memoryMb":512,"cpus":1,"pidsLimit":128}'::jsonb,
  network_policy VARCHAR(20) NOT NULL DEFAULT 'none',
  timeout_ms INTEGER NOT NULL DEFAULT 300000,
  worker_id VARCHAR(120),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT worker_jobs_status_check
    CHECK (status IN ('queued', 'running', 'completed', 'failed', 'timeout', 'cancelled')),
  CONSTRAINT worker_jobs_network_policy_check
    CHECK (network_policy IN ('none', 'restricted', 'allowlist')),
  CONSTRAINT worker_jobs_timeout_check
    CHECK (timeout_ms >= 1000 AND timeout_ms <= 3600000)
);

CREATE INDEX IF NOT EXISTS worker_jobs_org_created_idx
  ON worker_jobs (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS worker_jobs_queue_lookup_idx
  ON worker_jobs (created_at ASC)
  WHERE status = 'queued';

DROP TRIGGER IF EXISTS trg_worker_jobs_updated_at ON worker_jobs;
CREATE TRIGGER trg_worker_jobs_updated_at
  BEFORE UPDATE ON worker_jobs
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
