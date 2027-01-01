-- NFR-003 (encryption at rest), NFR-005 (webhook async ack SLA), NFR-007 (monthly availability target)

ALTER TABLE repository_events
  ADD COLUMN IF NOT EXISTS payload_encrypted TEXT;

ALTER TABLE webhook_deliveries
  ADD COLUMN IF NOT EXISTS ack_latency_ms DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS processing_mode VARCHAR(32) NOT NULL DEFAULT 'async',
  ADD COLUMN IF NOT EXISTS processed_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS availability_probes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service VARCHAR(64) NOT NULL DEFAULT 'api',
  status VARCHAR(16) NOT NULL,
  latency_ms DOUBLE PRECISION NOT NULL DEFAULT 0,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT availability_probes_status_check
    CHECK (status IN ('ok', 'error'))
);

CREATE INDEX IF NOT EXISTS availability_probes_recorded_idx
  ON availability_probes (recorded_at DESC);

CREATE INDEX IF NOT EXISTS availability_probes_service_recorded_idx
  ON availability_probes (service, recorded_at DESC);
