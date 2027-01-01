-- NFR-008 (worker horizontal scaling config), NFR-010 (structured telemetry & 90d retention), NFR-011 (daily backup & DR RTO/RPO tracking)

CREATE TABLE IF NOT EXISTS telemetry_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trace_id VARCHAR(64) NOT NULL,
  span_id VARCHAR(32) NOT NULL,
  parent_span_id VARCHAR(32),
  event_type VARCHAR(32) NOT NULL,
  action VARCHAR(128) NOT NULL,
  service VARCHAR(64) NOT NULL DEFAULT 'api',
  organization_id UUID,
  actor_user_id UUID,
  resource_id VARCHAR(128),
  status VARCHAR(32) NOT NULL DEFAULT 'ok',
  duration_ms DOUBLE PRECISION NOT NULL DEFAULT 0,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  retention_days INTEGER NOT NULL DEFAULT 90,
  retention_until TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '90 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT telemetry_events_type_check
    CHECK (event_type IN ('execution', 'ai_action')),
  CONSTRAINT telemetry_events_status_check
    CHECK (status IN ('ok', 'queued', 'running', 'completed', 'failed', 'timeout', 'cancelled', 'error')),
  CONSTRAINT telemetry_events_retention_check
    CHECK (retention_days >= 1)
);

CREATE INDEX IF NOT EXISTS telemetry_events_type_created_idx
  ON telemetry_events (event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS telemetry_events_trace_idx
  ON telemetry_events (trace_id);

CREATE INDEX IF NOT EXISTS telemetry_events_org_created_idx
  ON telemetry_events (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS telemetry_events_retention_idx
  ON telemetry_events (retention_until);

CREATE TABLE IF NOT EXISTS backup_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  backup_file VARCHAR(255) NOT NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  sha256 VARCHAR(128),
  format VARCHAR(16) NOT NULL DEFAULT 'custom',
  status VARCHAR(32) NOT NULL DEFAULT 'completed',
  rto_hours DOUBLE PRECISION NOT NULL DEFAULT 4,
  rpo_hours DOUBLE PRECISION NOT NULL DEFAULT 24,
  schedule_interval_hours INTEGER NOT NULL DEFAULT 24,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT backup_records_status_check
    CHECK (status IN ('completed', 'verified', 'failed')),
  CONSTRAINT backup_records_format_check
    CHECK (format IN ('custom', 'plain'))
);

CREATE INDEX IF NOT EXISTS backup_records_created_idx
  ON backup_records (created_at DESC);
