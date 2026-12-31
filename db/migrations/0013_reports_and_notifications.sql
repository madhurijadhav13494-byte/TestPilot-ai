-- TEA-21: Reports, notifications, weekly quality reports, and PR execution linkage (Stories 9.1-9.3)

ALTER TABLE test_executions
  ADD COLUMN IF NOT EXISTS pr_number INTEGER;

CREATE INDEX IF NOT EXISTS test_executions_org_pr_idx
  ON test_executions (organization_id, pr_number, created_at DESC)
  WHERE pr_number IS NOT NULL;

CREATE TABLE IF NOT EXISTS organization_notification_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email_on_failed_tests BOOLEAN NOT NULL DEFAULT true,
  email_on_critical_issues BOOLEAN NOT NULL DEFAULT true,
  pr_summaries_enabled BOOLEAN NOT NULL DEFAULT true,
  weekly_report_enabled BOOLEAN NOT NULL DEFAULT true,
  weekly_report_day INTEGER NOT NULL DEFAULT 1,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT org_notification_settings_org_unique UNIQUE (organization_id),
  CONSTRAINT org_notification_settings_day_check CHECK (weekly_report_day >= 0 AND weekly_report_day <= 6)
);

CREATE INDEX IF NOT EXISTS org_notification_settings_org_idx
  ON organization_notification_settings (organization_id);

DROP TRIGGER IF EXISTS trg_org_notification_settings_updated_at ON organization_notification_settings;
CREATE TRIGGER trg_org_notification_settings_updated_at
  BEFORE UPDATE ON organization_notification_settings
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS notification_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email_on_failed_tests BOOLEAN NOT NULL DEFAULT true,
  email_on_critical_issues BOOLEAN NOT NULL DEFAULT true,
  weekly_report BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT notification_subscriptions_org_user_unique UNIQUE (organization_id, user_id)
);

CREATE INDEX IF NOT EXISTS notification_subscriptions_org_idx
  ON notification_subscriptions (organization_id);

DROP TRIGGER IF EXISTS trg_notification_subscriptions_updated_at ON notification_subscriptions;
CREATE TRIGGER trg_notification_subscriptions_updated_at
  BEFORE UPDATE ON notification_subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS notifications_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID REFERENCES repositories(id) ON DELETE SET NULL,
  execution_id UUID REFERENCES test_executions(id) ON DELETE SET NULL,
  issue_id UUID REFERENCES detected_issues(id) ON DELETE SET NULL,
  event_type VARCHAR(40) NOT NULL,
  channel VARCHAR(24) NOT NULL DEFAULT 'email',
  recipient_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  recipient_email VARCHAR(255),
  subject VARCHAR(512) NOT NULL,
  body TEXT NOT NULL,
  delivery_mode VARCHAR(24) NOT NULL DEFAULT 'recorded',
  delivery_state VARCHAR(24) NOT NULL DEFAULT 'recorded_local',
  error TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT notifications_log_event_type_check
    CHECK (event_type IN ('execution_failed', 'critical_issue', 'pr_summary', 'weekly_report')),
  CONSTRAINT notifications_log_channel_check
    CHECK (channel IN ('email', 'github_pr')),
  CONSTRAINT notifications_log_delivery_mode_check
    CHECK (delivery_mode IN ('webhook', 'smtp', 'github_api', 'recorded')),
  CONSTRAINT notifications_log_delivery_state_check
    CHECK (delivery_state IN ('delivered', 'recorded_local', 'skipped', 'failed'))
);

CREATE INDEX IF NOT EXISTS notifications_log_org_created_idx
  ON notifications_log (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS notifications_log_execution_idx
  ON notifications_log (execution_id)
  WHERE execution_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS weekly_quality_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'generated',
  metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary_text TEXT NOT NULL DEFAULT '',
  generated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT weekly_quality_reports_period_check CHECK (period_end > period_start),
  CONSTRAINT weekly_quality_reports_status_check CHECK (status IN ('generated', 'failed')),
  CONSTRAINT weekly_quality_reports_org_period_unique UNIQUE (organization_id, period_start, period_end)
);

CREATE INDEX IF NOT EXISTS weekly_quality_reports_org_created_idx
  ON weekly_quality_reports (organization_id, period_end DESC, created_at DESC);

DROP TRIGGER IF EXISTS trg_weekly_quality_reports_updated_at ON weekly_quality_reports;
CREATE TRIGGER trg_weekly_quality_reports_updated_at
  BEFORE UPDATE ON weekly_quality_reports
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
