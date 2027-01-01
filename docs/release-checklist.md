# Production Release Checklist (T124)

**Platform:** TeatPilot AI (UI brand: *TesyPilot AI*)  
**Scope:** Full-stack production releases (`api`, `web`, `worker`, `postgres`, `redis`)  
**Deployment Workflow:** [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml)  
**Related Runbooks:** [Database Backup & Recovery](../db/backup/RECOVERY.md) · [Security Hardening Review](./security-hardening.md) · [Load Testing Guide](../apps/e2e/load/README.md) · [API Reference](./api-reference.md)

Use this checklist for every production release (`workflow_dispatch` with `environment=production`). Complete each section in order before and immediately after promoting the release candidate.

## Release Record & Evidence

| Field | Value |
| --- | --- |
| Release Version / Image Tag | `sha-<commit-sha>` |
| Previous Known-Good Tag | `sha-<previous-commit-sha>` |
| Target Environment | `production` |
| Release URL (`vars.APP_URL`) | `https://<production-web-host>` |
| API URL (`vars.API_URL`) | `https://<production-api-host>` |
| Deployment Log URL | `<GitHub Actions run URL>` |
| Pre-Deploy Backup Artifact | `db-backup-production-<run_id>` |
| Rollback Command | `gh workflow run deploy.yml -f environment=production -f image_tag=sha-<previous-commit-sha>` |
| Release Owner | `<name / handle>` |
| Deployment Reviewer (`deployment_review`) | `<name / timestamp>` |
| Production Approver (`prod_approval`) | `<name / timestamp>` |

Required release loop evidence:
- `deployment_log`: GitHub Actions run logs for `verify`, `build`, `deploy-staging`, and `deploy-production`.
- `release_url`: Verified reachable web and API URLs.
- `health_check`: Captured JSON responses from `/api/v1/health`, `/api/v1/health/backup`, `/api/v1/health/database`, and `/api/v1/health/nfr`.
- `rollback_command`: Tested tag-pinned re-deploy command and verified pre-deploy backup archive path.
- `approval_history`: Sign-off recorded for both `deployment_review` and `prod_approval` gates.

---

## 1. Pre-Release Verification & Gates

- [ ] CI `verify` job passed on the target commit:
  - [ ] `npm ci`
  - [ ] `npm run format:check`
  - [ ] `npm run lint`
  - [ ] `npm run typecheck`
  - [ ] `npm run build`
  - [ ] `npm test`
  - [ ] `bash -n db/backup/backup.sh`
  - [ ] `bash -n db/backup/restore.sh`
- [ ] Container images built and pushed for `api`, `web`, and `worker` with immutable `sha-<commit-sha>` tags in `ghcr.io`.
- [ ] Staging rollout (`deploy-staging`) succeeded and `scripts/smoke.sh` passed against staging.
- [ ] Playwright E2E suite passed against staging with `PLAYWRIGHT_BASE_URL=<staging-web-url>`.
- [ ] Load test baseline reviewed for major performance-sensitive changes (`node apps/e2e/load/load-test.mjs` or k6 `apps/e2e/load/platform-api.k6.js`).
- [ ] Security hardening controls verified per [`docs/security-hardening.md`](./security-hardening.md):
  - [ ] `SESSION_SECRET` (≥ 32 chars) and `DATA_ENCRYPTION_KEY` (recommended dedicated key) set via secret store.
  - [ ] `GITHUB_WEBHOOK_SECRET`, `INTERNAL_WORKER_TOKEN`, `DATABASE_URL`, and `REDIS_URL` are non-default production values.
  - [ ] `CORS_ORIGIN` restricted to the production web origin.
  - [ ] No unapproved destructive production testing enabled (FR-046 guardrail verified).
- [ ] Database migrations in `db/migrations/` (`0001`–`0016`+) are backward-compatible with the currently running release or include a tested down/recovery plan.
- [ ] `deployment_review` and `prod_approval` human approvals recorded.

---

## 2. Backups Verified (NFR-011)

Reference: [`db/backup/RECOVERY.md`](../db/backup/RECOVERY.md)

| Policy / Target | Production Value | Env / Artifact |
| --- | --- | --- |
| Backup Schedule | At least every **24 hours** | `BACKUP_SCHEDULE_INTERVAL_HOURS=24` |
| Recovery Point Objective (RPO) | **≤ 24 hours** | `BACKUP_RPO_HOURS=24` |
| Recovery Time Objective (RTO) | **≤ 4 hours** | `BACKUP_RTO_HOURS=4` |
| Retention (Staging / Production) | 14 days / **30 days** | `BACKUP_RETENTION_DAYS` (deploy workflow sets `30` for prod) |
| Checksum & Format | SHA-256 sidecar (`.sha256`), custom `.dump` or plain `.sql.gz` | `db/backup/backup.sh` / `db/backup/restore.sh` |

- [ ] Confirm `db/backup/backup.sh` and `db/backup/restore.sh` are executable and pass dry-run validation:
  ```bash
  DATABASE_URL="postgresql://<user>:<password>@<host>:5432/<db>" \
    BACKUP_DIR="/var/backups/teatpilot" \
    BACKUP_RETENTION_DAYS=30 \
    bash db/backup/backup.sh --dry-run
  ```
- [ ] Confirm the pre-deploy production backup step succeeded in `deploy-production` and uploaded artifact `db-backup-production-<run_id>` (retention: 30 days).
- [ ] Verify archive integrity and SHA-256 checksum on the latest backup before destructive migrations or high-risk changes:
  ```bash
  bash db/backup/restore.sh --verify-only /var/backups/teatpilot/<archive>.dump
  ```
- [ ] Verify backup health endpoint reports writable storage, available script, available recovery runbook, and compliant RPO/RTO:
  ```bash
  curl -fsS "${API_URL%/}/api/v1/health/backup"
  ```
  Expected fields: `"status":"ok"`, `"scriptAvailable":true`, `"backupDirWritable":true`, `"recoveryRunbookAvailable":true`, `"rtoHours":4`, `"rpoHours":24`.
- [ ] Confirm `backup_records` table (migration `0016_telemetry_and_backups.sql`) has a recent verified entry and record the restore test timestamp if a drill was executed.

---

## 3. Monitoring Alerts & Observability (NFR-005, NFR-006, NFR-007, NFR-010)

### Telemetry & Alert Hook Configuration

- [ ] `ALERT_WEBHOOK_URL` is configured to deliver critical/warning alerts to the on-call paging channel (Slack/PagerDuty/webhook receiver).
- [ ] `TELEMETRY_RETENTION_DAYS` is set to **≥ 90** (`MIN_TELEMETRY_RETENTION_DAYS=90`).
- [ ] `LOG_LEVEL` is set appropriately (`info` recommended in production); structured JSON logs include `X-Request-Id` and `X-Trace-Id` with automatic secret redaction.
- [ ] Prometheus scraper is polling `GET /api/v1/metrics/prometheus` (exempt from rate limiting in `rate-limit.middleware.ts`).
- [ ] Confirm monitoring endpoints respond cleanly:
  ```bash
  curl -fsS "${API_URL%/}/api/v1/metrics"
  curl -fsS "${API_URL%/}/api/v1/metrics/prometheus"
  curl -fsS "${API_URL%/}/api/v1/metrics/telemetry"
  ```

### Built-In Application Alerts (`MetricsService`)

Verify the following alert events are routed through `ALERT_WEBHOOK_URL` and monitored in logs:

| Alert Name | Severity | Trigger Condition | Source / Requirement |
| --- | --- | --- | --- |
| `dependency_unhealthy_<name>` | `critical` | Dependency (`database`, `cache`, `storage`, `deployment`, `backup`) fails **3 consecutive** health checks | `health` |
| `webhook_ack_sla_breach` | `warning` | GitHub webhook acknowledgment exceeds **5000 ms** | `webhook` (NFR-005) |
| `dashboard_p95_sla_breach` | `warning` | Dashboard p95 load time exceeds **3000 ms** (≥ 5 samples) | `dashboard` (NFR-006) |

### Recommended Prometheus Alert Rules

- [ ] **API Dependency Down:** `teatpilot_dependency_up == 0` for ≥ 1 minute (page on-call).
- [ ] **HTTP 5xx Error Spike:** `rate(teatpilot_http_errors_total[5m]) / clamp_min(rate(teatpilot_http_requests_total[5m]), 1) > 0.01` for 5 minutes.
- [ ] **Availability Budget Breach (NFR-007):** `teatpilot_availability_percent < 99.5` (30-day rolling error budget target: 99.5%).
- [ ] **Webhook SLA Violations (NFR-005):** `increase(teatpilot_webhook_ack_sla_violations_total[15m]) > 0`.
- [ ] **Dashboard Load Latency (NFR-006):** `teatpilot_dashboard_load_p95_ms > 3000` for 10 minutes.
- [ ] **Alerts Surge:** `increase(teatpilot_alerts_emitted_total[10m]) > 0` (triage emitted warning/critical events).
- [ ] **Telemetry Retention Misconfiguration (NFR-010):** `teatpilot_telemetry_retention_days < 90`.

---

## 4. Health Checks & Post-Deploy Smoke Verification

Verify every service health endpoint returns `200 OK` and expected payload fields:

| Service / Endpoint | Expected Status & Key Assertions |
| --- | --- |
| `GET ${API_URL}/api/v1/health` | `200`, `"status":"ok"`, `"service":"api"`, sub-checks `database`, `cache`, `storage`, `deployment`, `backup`, `rbac`, `monitoring`, `secrets` all `"ok"` |
| `GET ${API_URL}/api/v1/health/database` | `200`, `"status":"ok"`, `"table":"schema_migrations"`, `"tableExists":true`, `"pendingCount":0`, includes `0001`–`0016_telemetry_and_backups.sql` |
| `GET ${API_URL}/api/v1/health/cache` | `200`, `"status":"ok"`, `"response":"PONG"` |
| `GET ${API_URL}/api/v1/health/storage` | `200`, `"status":"ok"`, `"writable":true` |
| `GET ${API_URL}/api/v1/health/deployment` | `200`, `"status":"ok"`, `"pipelineConfigured":true`, environments include `dev`, `staging`, `production` |
| `GET ${API_URL}/api/v1/health/backup` | `200`, `"status":"ok"`, `"scriptAvailable":true`, `"backupDirWritable":true`, `"recoveryRunbookAvailable":true` |
| `GET ${API_URL}/api/v1/health/nfr` | `200`, checks `NFR-003`, `NFR-005`, `NFR-006`, `NFR-007`, `NFR-008`, `NFR-009`, `NFR-010`, `NFR-011`, `NFR-012` (`roundTripVerified:true`, `recoveryRunbookAvailable:true`) |
| `GET ${WEB_URL}/health` | `200`, `"status":"ok"` |
| `GET http://127.0.0.1:3001/health` (worker container) | `200`, healthy inside container network (`docker-compose.yml` healthcheck) |

- [ ] Run the full automated smoke suite against production:
  ```bash
  AIDLC_URL_WEB="https://<production-web-host>" \
  AIDLC_URL_API="https://<production-api-host>" \
  bash scripts/smoke.sh
  ```
- [ ] Confirm security & tracing headers are present on API responses:
  - `X-Request-Id`, `X-Trace-Id`
  - `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`
  - `Content-Security-Policy`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`, `Cross-Origin-Resource-Policy: same-origin`
  - `X-RateLimit-Limit`, `X-RateLimit-Remaining`
- [ ] Verify web root `/` loads `TesyPilot AI` and its compiled JS asset returns `200`.
- [ ] Verify synthetic/real user login, RBAC tenant isolation, and GitHub webhook signature verification (`401` on bad HMAC, `200` on valid HMAC).

---

## 5. Rollback Plan

Trigger rollback immediately if any of the following occur after deployment:
- `scripts/smoke.sh` fails against production.
- Any dependency health check stays unhealthy (`teatpilot_dependency_up == 0`) for > 2 minutes.
- HTTP 5xx error rate exceeds 1% sustained for 5 minutes or `NFR-003` encryption round-trip fails.
- Severe regression impacting auth, tenant isolation, webhook processing, or test execution workers.

### Step A: Application Rollback (Target: < 15 minutes)

1. Re-deploy the previous known-good immutable image tag (`sha-<previous-commit-sha>`) using the deployment workflow:
   ```bash
   gh workflow run deploy.yml \
     -f environment=production \
     -f image_tag=sha-<previous-commit-sha>
   ```
   *(If dispatching via the deploy webhook directly, send `{"environment":"production","imageTag":"sha-<previous-commit-sha>","commit":"<previous-commit-sha>"}` with `Authorization: Bearer $DEPLOY_TOKEN` to `$DEPLOY_WEBHOOK_URL`.)*
2. Wait for `api`, `web`, and `worker` health checks to return `200 OK`.
3. Re-run smoke checks against production:
   ```bash
   AIDLC_URL_WEB="https://<production-web-host>" \
   AIDLC_URL_API="https://<production-api-host>" \
   bash scripts/smoke.sh
   ```

### Step B: Database Rollback (Only if Schema/Data Is Affected — Target RTO: ≤ 4 hours)

> **Caution:** Migrations in `db/migrations/` are forward-only SQL files. Only restore from backup when a release introduced irreversible data corruption or incompatible schema changes that cannot be fixed forward.

1. Pause incoming traffic or scale down `api` and `worker` writers to prevent split-brain writes.
2. Retrieve the pre-deploy production backup artifact (`db-backup-production-<run_id>`) and its `.sha256` sidecar.
3. Verify archive checksum and structure **before** restoring:
   ```bash
   bash db/backup/restore.sh --verify-only /var/backups/teatpilot/<archive>.dump
   ```
4. Restore the database per [`db/backup/RECOVERY.md`](../db/backup/RECOVERY.md):
   ```bash
   DATABASE_URL="postgresql://<user>:<password>@<target-host>:5432/<db>" \
     bash db/backup/restore.sh /var/backups/teatpilot/<archive>.dump
   ```
5. Start the previous known-good application release tag (`sha-<previous-commit-sha>`).
6. Confirm recovery endpoints:
   ```bash
   curl -fsS "${API_URL%/}/api/v1/health/database"
   curl -fsS "${API_URL%/}/api/v1/health/backup"
   curl -fsS "${API_URL%/}/api/v1/health/nfr"
   ```
7. Re-enable traffic, record the recovery timestamp in `backup_records`, and log the incident timeline.

---

## 6. Post-Release Monitoring & Sign-Off

- [ ] Observe dashboards, logs, and alerts for **30 minutes** post-deploy:
  - [ ] No new `dependency_unhealthy_*` critical alerts.
  - [ ] No sustained `webhook_ack_sla_breach` or `dashboard_p95_sla_breach` warnings.
  - [ ] Error rate remains < 1% and availability remains ≥ 99.5%.
- [ ] Verify backup artifact and smoke check logs are attached to the release record.
- [ ] Mark `deployment_review` complete and notify stakeholders in the release channel with the release URL and image tag.
