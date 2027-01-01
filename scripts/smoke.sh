#!/usr/bin/env bash
set -euo pipefail

WEB_URL="${AIDLC_URL_WEB:-}"
API_URL="${AIDLC_URL_API:-}"

if [[ -z "${WEB_URL}" ]]; then
  echo "FAIL: AIDLC_URL_WEB is not set" >&2
  exit 1
fi

if [[ -z "${API_URL}" ]]; then
  echo "FAIL: AIDLC_URL_API is not set" >&2
  exit 1
fi

COOKIE_JAR="$(mktemp)"
trap 'rm -f "${COOKIE_JAR}"' EXIT

echo "Checking API health at ${API_URL}/api/v1/health..."
api_body="$(curl -fsS --max-time 10 "${API_URL%/}/api/v1/health")"
echo "${api_body}" | grep -q '"status":"ok"' || {
  echo "FAIL: API health payload unexpected: ${api_body}" >&2
  exit 1
}
echo "${api_body}" | grep -q '"service":"api"' || {
  echo "FAIL: API health service field unexpected: ${api_body}" >&2
  exit 1
}
echo "${api_body}" | grep -q '"database":{"status":"ok"' || {
  echo "FAIL: API health database check not ok: ${api_body}" >&2
  exit 1
}
echo "${api_body}" | grep -q '"rbac":{"status":"ok"' || {
  echo "FAIL: API health rbac status not ok: ${api_body}" >&2
  exit 1
}
echo "${api_body}" | grep -q '"cache":{"status":"ok"' || {
  echo "FAIL: API health cache check not ok: ${api_body}" >&2
  exit 1
}
echo "${api_body}" | grep -q '"storage":{"status":"ok"' || {
  echo "FAIL: API health storage check not ok: ${api_body}" >&2
  exit 1
}
echo "${api_body}" | grep -q '"deployment":{"status":"ok"' || {
  echo "FAIL: API health deployment check not ok: ${api_body}" >&2
  exit 1
}
echo "${api_body}" | grep -q '"backup":{"status":"ok"' || {
  echo "FAIL: API health backup check not ok: ${api_body}" >&2
  exit 1
}
echo "${api_body}" | grep -q '"monitoring":{"status":"ok"' || {
  echo "FAIL: API health monitoring status not ok: ${api_body}" >&2
  exit 1
}
echo "${api_body}" | grep -q '"secrets":{"status":"ok"' || {
  echo "FAIL: API health secrets status not ok: ${api_body}" >&2
  exit 1
}

echo "Checking request ID header and structured error envelope..."
health_headers="$(curl -fsSI --max-time 10 "${API_URL%/}/api/v1/health")"
echo "${health_headers}" | grep -qi '^x-request-id:' || {
  echo "FAIL: API health response missing X-Request-Id header: ${health_headers}" >&2
  exit 1
}
echo "${health_headers}" | grep -qi '^x-trace-id:' || {
  echo "FAIL: API health response missing X-Trace-Id header (NFR-010): ${health_headers}" >&2
  exit 1
}
echo "${health_headers}" | grep -qi '^strict-transport-security:' || {
  echo "FAIL: API response missing Strict-Transport-Security header (NFR-003): ${health_headers}" >&2
  exit 1
}
echo "${health_headers}" | grep -qi '^x-content-type-options: nosniff' || {
  echo "FAIL: API response missing X-Content-Type-Options header (NFR-003): ${health_headers}" >&2
  exit 1
}
echo "${health_headers}" | grep -qi '^x-frame-options: DENY' || {
  echo "FAIL: API response missing X-Frame-Options header (NFR-003): ${health_headers}" >&2
  exit 1
}
echo "${health_headers}" | grep -qi '^content-security-policy:' || {
  echo "FAIL: API response missing Content-Security-Policy header (T121): ${health_headers}" >&2
  exit 1
}
echo "${health_headers}" | grep -qi '^permissions-policy:' || {
  echo "FAIL: API response missing Permissions-Policy header (T121): ${health_headers}" >&2
  exit 1
}
echo "${health_headers}" | grep -qi '^x-dns-prefetch-control: off' || {
  echo "FAIL: API response missing X-DNS-Prefetch-Control header (T121): ${health_headers}" >&2
  exit 1
}
echo "${health_headers}" | grep -qi '^cross-origin-resource-policy: same-origin' || {
  echo "FAIL: API response missing Cross-Origin-Resource-Policy header (T121): ${health_headers}" >&2
  exit 1
}

not_found_resp="$(curl -sS --max-time 10 -w $'\n%{http_code}' "${API_URL%/}/api/v1/smoke-missing-route")"
not_found_code="$(echo "${not_found_resp}" | tail -n 1)"
not_found_body="$(echo "${not_found_resp}" | sed '$d')"
if [[ "${not_found_code}" != "404" ]]; then
  echo "FAIL: expected 404 from missing route, got ${not_found_code}: ${not_found_body}" >&2
  exit 1
fi
echo "${not_found_body}" | grep -q '"statusCode":404' || {
  echo "FAIL: 404 response missing structured statusCode: ${not_found_body}" >&2
  exit 1
}
echo "${not_found_body}" | grep -q '"requestId":"' || {
  echo "FAIL: 404 response missing requestId: ${not_found_body}" >&2
  exit 1
}

echo "Checking API cache health at ${API_URL}/api/v1/health/cache..."
cache_body="$(curl -fsS --max-time 10 "${API_URL%/}/api/v1/health/cache")"
echo "${cache_body}" | grep -q '"status":"ok"' || {
  echo "FAIL: API cache health payload unexpected: ${cache_body}" >&2
  exit 1
}
echo "${cache_body}" | grep -q '"response":"PONG"' || {
  echo "FAIL: API cache health missing PONG: ${cache_body}" >&2
  exit 1
}

echo "Checking API storage health at ${API_URL}/api/v1/health/storage..."
storage_body="$(curl -fsS --max-time 10 "${API_URL%/}/api/v1/health/storage")"
echo "${storage_body}" | grep -q '"status":"ok"' || {
  echo "FAIL: API storage health payload unexpected: ${storage_body}" >&2
  exit 1
}
echo "${storage_body}" | grep -q '"writable":true' || {
  echo "FAIL: API storage health not writable: ${storage_body}" >&2
  exit 1
}

echo "Checking API deployment health at ${API_URL}/api/v1/health/deployment..."
deploy_body="$(curl -fsS --max-time 10 "${API_URL%/}/api/v1/health/deployment")"
echo "${deploy_body}" | grep -q '"status":"ok"' || {
  echo "FAIL: API deployment health payload unexpected: ${deploy_body}" >&2
  exit 1
}
echo "${deploy_body}" | grep -q '"pipelineConfigured":true' || {
  echo "FAIL: API deployment pipeline not configured: ${deploy_body}" >&2
  exit 1
}
for env_name in dev staging production; do
  echo "${deploy_body}" | grep -q "\"${env_name}\"" || {
    echo "FAIL: API deployment environments missing '${env_name}': ${deploy_body}" >&2
    exit 1
  }
done

echo "Checking API backup health at ${API_URL}/api/v1/health/backup..."
backup_body="$(curl -fsS --max-time 10 "${API_URL%/}/api/v1/health/backup")"
echo "${backup_body}" | grep -q '"status":"ok"' || {
  echo "FAIL: API backup health payload unexpected: ${backup_body}" >&2
  exit 1
}
echo "${backup_body}" | grep -q '"scriptAvailable":true' || {
  echo "FAIL: API backup script not available: ${backup_body}" >&2
  exit 1
}
echo "${backup_body}" | grep -q '"backupDirWritable":true' || {
  echo "FAIL: API backup directory not writable: ${backup_body}" >&2
  exit 1
}
echo "${backup_body}" | grep -q '"recoveryRunbookAvailable":true' || {
  echo "FAIL: API backup recovery runbook unavailable: ${backup_body}" >&2
  exit 1
}

echo "Checking API metrics at ${API_URL}/api/v1/metrics..."
metrics_body="$(curl -fsS --max-time 10 "${API_URL%/}/api/v1/metrics")"
echo "${metrics_body}" | grep -q '"status":"ok"' || {
  echo "FAIL: API metrics payload unexpected: ${metrics_body}" >&2
  exit 1
}
echo "${metrics_body}" | grep -q '"totalRequests":' || {
  echo "FAIL: API metrics missing totalRequests: ${metrics_body}" >&2
  exit 1
}
echo "${metrics_body}" | grep -q '"alerts":' || {
  echo "FAIL: API metrics missing alerts section: ${metrics_body}" >&2
  exit 1
}

prom_body="$(curl -fsS --max-time 10 "${API_URL%/}/api/v1/metrics/prometheus")"
echo "${prom_body}" | grep -q 'teatpilot_http_requests_total' || {
  echo "FAIL: Prometheus metrics missing teatpilot_http_requests_total: ${prom_body}" >&2
  exit 1
}
echo "${prom_body}" | grep -q 'teatpilot_alerts_emitted_total' || {
  echo "FAIL: Prometheus metrics missing teatpilot_alerts_emitted_total: ${prom_body}" >&2
  exit 1
}
echo "${prom_body}" | grep -q 'teatpilot_dependency_up' || {
  echo "FAIL: Prometheus metrics missing teatpilot_dependency_up: ${prom_body}" >&2
  exit 1
}
echo "${prom_body}" | grep -q 'teatpilot_webhook_ack_sla_target_ms 5000' || {
  echo "FAIL: Prometheus metrics missing NFR-005 webhook ack SLA target: ${prom_body}" >&2
  exit 1
}
echo "${prom_body}" | grep -q 'teatpilot_dashboard_load_sla_target_ms 3000' || {
  echo "FAIL: Prometheus metrics missing NFR-006 dashboard load SLA target: ${prom_body}" >&2
  exit 1
}
echo "${prom_body}" | grep -q 'teatpilot_availability_target_percent 99.5' || {
  echo "FAIL: Prometheus metrics missing NFR-007 availability target: ${prom_body}" >&2
  exit 1
}
echo "${prom_body}" | grep -q 'teatpilot_execution_events_total' || {
  echo "FAIL: Prometheus metrics missing NFR-010 execution telemetry counter: ${prom_body}" >&2
  exit 1
}
echo "${prom_body}" | grep -q 'teatpilot_ai_action_events_total' || {
  echo "FAIL: Prometheus metrics missing NFR-010 AI action telemetry counter: ${prom_body}" >&2
  exit 1
}
echo "${prom_body}" | grep -q 'teatpilot_telemetry_retention_days' || {
  echo "FAIL: Prometheus metrics missing NFR-010 telemetry retention gauge: ${prom_body}" >&2
  exit 1
}

echo "Checking NFR compliance endpoint at ${API_URL}/api/v1/health/nfr..."
nfr_body="$(curl -fsS --max-time 10 "${API_URL%/}/api/v1/health/nfr")"
echo "${nfr_body}" | grep -q '"requirement":"NFR-003"' || {
  echo "FAIL: NFR endpoint missing NFR-003 security check: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"algorithm":"aes-256-gcm"' || {
  echo "FAIL: NFR-003 missing AES-256-GCM encryption at rest: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"roundTripVerified":true' || {
  echo "FAIL: NFR-003 encryption round-trip verification failed: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"requirement":"NFR-005"' || {
  echo "FAIL: NFR endpoint missing NFR-005 webhook SLA check: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"requirement":"NFR-006"' || {
  echo "FAIL: NFR endpoint missing NFR-006 dashboard p95 SLA check: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"requirement":"NFR-007"' || {
  echo "FAIL: NFR endpoint missing NFR-007 availability SLA check: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"targetPercent":99.5' || {
  echo "FAIL: NFR-007 missing 99.5% monthly availability target: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"requirement":"NFR-008"' || {
  echo "FAIL: NFR endpoint missing NFR-008 worker scaling check: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"minConcurrentTarget":50' || {
  echo "FAIL: NFR-008 missing 50 concurrent worker target: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"requirement":"NFR-009"' || {
  echo "FAIL: NFR endpoint missing NFR-009 accessibility check: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"standard":"WCAG 2.1 AA"' || {
  echo "FAIL: NFR-009 missing WCAG 2.1 AA standard: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"requirement":"NFR-010"' || {
  echo "FAIL: NFR endpoint missing NFR-010 observability check: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"minRetentionDays":90' || {
  echo "FAIL: NFR-010 missing 90-day retention requirement: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"requirement":"NFR-011"' || {
  echo "FAIL: NFR endpoint missing NFR-011 backup/DR check: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"recoveryRunbookAvailable":true' || {
  echo "FAIL: NFR-011 backup recovery runbook unavailable: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"requirement":"NFR-012"' || {
  echo "FAIL: NFR endpoint missing NFR-012 AI findings check: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"confidenceRequired":true' || {
  echo "FAIL: NFR-012 missing confidenceRequired:true: ${nfr_body}" >&2
  exit 1
}
echo "${nfr_body}" | grep -q '"visualDistinctionEnforced":true' || {
  echo "FAIL: NFR-012 missing visualDistinctionEnforced:true: ${nfr_body}" >&2
  exit 1
}

echo "Checking telemetry endpoint (NFR-010)..."
telemetry_body="$(curl -fsS --max-time 10 "${API_URL%/}/api/v1/metrics/telemetry")"
echo "${telemetry_body}" | grep -q '"requirement":"NFR-010"' || {
  echo "FAIL: telemetry endpoint missing NFR-010 requirement: ${telemetry_body}" >&2
  exit 1
}

echo "Checking dashboard timing endpoint (NFR-006)..."
timing_resp="$(curl -sS --max-time 10 -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"loadTimeMs":145,"route":"/dashboard"}' \
  "${WEB_URL%/}/api/v1/metrics/dashboard-timing")"
timing_code="$(echo "${timing_resp}" | tail -n 1)"
timing_body="$(echo "${timing_resp}" | sed '$d')"
if [[ "${timing_code}" != "202" ]]; then
  echo "FAIL: expected 202 from /api/v1/metrics/dashboard-timing, got ${timing_code}: ${timing_body}" >&2
  exit 1
fi
echo "${timing_body}" | grep -q '"withinSla":true' || {
  echo "FAIL: dashboard timing response unexpected: ${timing_body}" >&2
  exit 1
}

echo "Checking RBAC policy endpoint and rate-limit headers at ${API_URL}/api/v1/rbac/roles..."
rbac_roles_headers="$(curl -fsSI --max-time 10 "${API_URL%/}/api/v1/rbac/roles")"
echo "${rbac_roles_headers}" | grep -qi '^x-ratelimit-limit:' || {
  echo "FAIL: API response missing X-RateLimit-Limit header (T121): ${rbac_roles_headers}" >&2
  exit 1
}
echo "${rbac_roles_headers}" | grep -qi '^x-ratelimit-remaining:' || {
  echo "FAIL: API response missing X-RateLimit-Remaining header (T121): ${rbac_roles_headers}" >&2
  exit 1
}
rbac_roles_body="$(curl -fsS --max-time 10 "${API_URL%/}/api/v1/rbac/roles")"
for role in admin developer qa_engineer viewer; do
  echo "${rbac_roles_body}" | grep -q "\"${role}\"" || {
    echo "FAIL: RBAC roles response missing role '${role}': ${rbac_roles_body}" >&2
    exit 1
  }
done
echo "${rbac_roles_body}" | grep -q '"tenantIsolationEnforced":true' || {
  echo "FAIL: RBAC roles response missing tenantIsolationEnforced:true: ${rbac_roles_body}" >&2
  exit 1
}

rbac_unauth_memberships="$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' \
  "${API_URL%/}/api/v1/rbac/memberships")"
if [[ "${rbac_unauth_memberships}" != "401" ]]; then
  echo "FAIL: expected 401 from unauthenticated /api/v1/rbac/memberships, got ${rbac_unauth_memberships}" >&2
  exit 1
fi

rbac_unauth_context="$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' \
  "${API_URL%/}/api/v1/rbac/context")"
if [[ "${rbac_unauth_context}" != "401" ]]; then
  echo "FAIL: expected 401 from unauthenticated /api/v1/rbac/context, got ${rbac_unauth_context}" >&2
  exit 1
fi

echo "Checking API database health at ${API_URL}/api/v1/health/database..."
db_body="$(curl -fsS --max-time 10 "${API_URL%/}/api/v1/health/database")"
echo "${db_body}" | grep -q '"status":"ok"' || {
  echo "FAIL: API database health payload unexpected: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '"table":"schema_migrations"' || {
  echo "FAIL: API database migrations table missing: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '"tableExists":true' || {
  echo "FAIL: API database schema_migrations table not created: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '"pendingCount":0' || {
  echo "FAIL: API database has pending migrations: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '0001_initial_auth_and_orgs.sql' || {
  echo "FAIL: initial auth migration not applied: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '0002_subscriptions_and_execution.sql' || {
  echo "FAIL: subscriptions and execution migration not applied: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '0003_github_installations_repos_events.sql' || {
  echo "FAIL: github installations, repositories, and events migration not applied: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '0004_repo_sync_analysis_generation.sql' || {
  echo "FAIL: repo sync, analysis, knowledge graph, and generation migration not applied: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '0005_pr_checks_and_impact_analysis.sql' || {
  echo "FAIL: pr checks and impact analysis migration not applied: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '0006_generation_review_and_executions.sql' || {
  echo "FAIL: generation review and executions migration not applied: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '0007_execution_results_and_artifacts.sql' || {
  echo "FAIL: execution results and artifacts migration not applied: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '0008_api_tests_and_repair_approvals.sql' || {
  echo "FAIL: api tests and repair approvals migration not applied: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '0010_regression_selections.sql' || {
  echo "FAIL: regression selections migration not applied: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '0012_performance_and_security.sql' || {
  echo "FAIL: performance and security migration not applied: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '0013_reports_and_notifications.sql' || {
  echo "FAIL: reports and notifications migration not applied: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '0014_pipeline_runs.sql' || {
  echo "FAIL: pipeline runs migration not applied: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '0015_nfr_compliance.sql' || {
  echo "FAIL: nfr compliance migration not applied: ${db_body}" >&2
  exit 1
}
echo "${db_body}" | grep -q '0016_telemetry_and_backups.sql' || {
  echo "FAIL: telemetry and backups migration not applied: ${db_body}" >&2
  exit 1
}

echo "Checking web health at ${WEB_URL}/health..."
web_health="$(curl -fsS --max-time 10 "${WEB_URL%/}/health")"
echo "${web_health}" | grep -q '"status":"ok"' || {
  echo "FAIL: web health payload unexpected: ${web_health}" >&2
  exit 1
}

echo "Checking web-to-API proxy health at ${WEB_URL}/api/v1/health..."
proxy_api_body="$(curl -fsS --max-time 10 "${WEB_URL%/}/api/v1/health")"
echo "${proxy_api_body}" | grep -q '"status":"ok"' || {
  echo "FAIL: proxied API health payload unexpected: ${proxy_api_body}" >&2
  exit 1
}
echo "${proxy_api_body}" | grep -q '"service":"api"' || {
  echo "FAIL: proxied API health service field unexpected: ${proxy_api_body}" >&2
  exit 1
}

echo "Checking web-to-API proxy database health at ${WEB_URL}/api/v1/health/database..."
proxy_db_body="$(curl -fsS --max-time 10 "${WEB_URL%/}/api/v1/health/database")"
echo "${proxy_db_body}" | grep -q '"status":"ok"' || {
  echo "FAIL: proxied database health payload unexpected: ${proxy_db_body}" >&2
  exit 1
}
echo "${proxy_db_body}" | grep -q '"table":"schema_migrations"' || {
  echo "FAIL: proxied database migrations table missing: ${proxy_db_body}" >&2
  exit 1
}

echo "Checking web-to-API proxy deployment and backup health..."
proxy_deploy_body="$(curl -fsS --max-time 10 "${WEB_URL%/}/api/v1/health/deployment")"
echo "${proxy_deploy_body}" | grep -q '"pipelineConfigured":true' || {
  echo "FAIL: proxied deployment health payload unexpected: ${proxy_deploy_body}" >&2
  exit 1
}
proxy_backup_body="$(curl -fsS --max-time 10 "${WEB_URL%/}/api/v1/health/backup")"
echo "${proxy_backup_body}" | grep -q '"scriptAvailable":true' || {
  echo "FAIL: proxied backup health payload unexpected: ${proxy_backup_body}" >&2
  exit 1
}

echo "Checking auth flow through web proxy at ${WEB_URL}/api/v1/auth/*..."
smoke_nonce="$(date +%s)-$$-$(head -c 4 /dev/urandom | od -An -tx1 | tr -d ' \n')"
smoke_email="smoke-${smoke_nonce}@example.com"
smoke_pass="SmokePass123"
smoke_name="Smoke Tester"

register_payload="{\"email\":\"${smoke_email}\",\"password\":\"${smoke_pass}\",\"name\":\"${smoke_name}\"}"
register_resp="$(curl -sS --max-time 10 -c "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -H 'Content-Type: application/json' \
  -d "${register_payload}" \
  "${WEB_URL%/}/api/v1/auth/register")"
register_code="$(echo "${register_resp}" | tail -n 1)"
register_body="$(echo "${register_resp}" | sed '$d')"
if [[ "${register_code}" != "201" ]]; then
  echo "FAIL: expected 201 from register, got ${register_code}: ${register_body}" >&2
  exit 1
fi
echo "${register_body}" | grep -q "\"email\":\"${smoke_email}\"" || {
  echo "FAIL: register response missing email: ${register_body}" >&2
  exit 1
}
echo "${register_body}" | grep -q '"sessionToken":"' || {
  echo "FAIL: register response missing sessionToken: ${register_body}" >&2
  exit 1
}

dup_code="$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' \
  -H 'Content-Type: application/json' \
  -d "${register_payload}" \
  "${WEB_URL%/}/api/v1/auth/register")"
if [[ "${dup_code}" != "409" ]]; then
  echo "FAIL: expected 409 for duplicate email registration, got ${dup_code}" >&2
  exit 1
fi

session_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  "${WEB_URL%/}/api/v1/auth/session")"
session_code="$(echo "${session_resp}" | tail -n 1)"
session_body="$(echo "${session_resp}" | sed '$d')"
if [[ "${session_code}" != "200" ]]; then
  echo "FAIL: expected 200 from session check, got ${session_code}: ${session_body}" >&2
  exit 1
fi
echo "${session_body}" | grep -q "\"email\":\"${smoke_email}\"" || {
  echo "FAIL: session response missing email: ${session_body}" >&2
  exit 1
}

echo "Checking authenticated RBAC endpoints and tenant isolation through web proxy..."
rbac_memberships_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  "${WEB_URL%/}/api/v1/rbac/memberships")"
rbac_memberships_code="$(echo "${rbac_memberships_resp}" | tail -n 1)"
rbac_memberships_body="$(echo "${rbac_memberships_resp}" | sed '$d')"
if [[ "${rbac_memberships_code}" != "200" ]]; then
  echo "FAIL: expected 200 from /api/v1/rbac/memberships, got ${rbac_memberships_code}: ${rbac_memberships_body}" >&2
  exit 1
fi
echo "${rbac_memberships_body}" | grep -q '"memberships":\[' || {
  echo "FAIL: memberships response malformed: ${rbac_memberships_body}" >&2
  exit 1
}

rbac_missing_org_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/rbac/context")"
if [[ "${rbac_missing_org_code}" != "400" ]]; then
  echo "FAIL: expected 400 from /api/v1/rbac/context without X-Organization-Id, got ${rbac_missing_org_code}" >&2
  exit 1
fi

rbac_invalid_org_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  -H 'X-Organization-Id: not-a-uuid' \
  "${WEB_URL%/}/api/v1/rbac/context")"
if [[ "${rbac_invalid_org_code}" != "400" ]]; then
  echo "FAIL: expected 400 from /api/v1/rbac/context with malformed org ID, got ${rbac_invalid_org_code}" >&2
  exit 1
fi

rbac_cross_tenant_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  -H 'X-Organization-Id: 00000000-0000-4000-8000-000000000000' \
  "${WEB_URL%/}/api/v1/rbac/context")"
if [[ "${rbac_cross_tenant_code}" != "403" ]]; then
  echo "FAIL: expected 403 from /api/v1/rbac/context for non-member organization, got ${rbac_cross_tenant_code}" >&2
  exit 1
fi

echo "Checking GitHub OAuth status endpoint..."
gh_status_body="$(curl -fsS --max-time 10 "${WEB_URL%/}/api/v1/auth/github/status")"
echo "${gh_status_body}" | grep -q '"authorizePath":"/api/v1/auth/github"' || {
  echo "FAIL: GitHub status payload unexpected: ${gh_status_body}" >&2
  exit 1
}

echo "Checking organizations, invitations, RBAC role updates, subscription, worker jobs, and cross-org isolation..."
org_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -H 'Content-Type: application/json' \
  -d "{\"name\":\"Smoke Org ${smoke_nonce}\"}" \
  "${WEB_URL%/}/api/v1/orgs")"
org_code="$(echo "${org_resp}" | tail -n 1)"
org_body="$(echo "${org_resp}" | sed '$d')"
if [[ "${org_code}" != "201" ]]; then
  echo "FAIL: expected 201 creating organization, got ${org_code}: ${org_body}" >&2
  exit 1
fi
org_id="$(echo "${org_body}" | sed -n 's/.*"orgId":"\([^"]*\)".*/\1/p' | head -n 1)"
if [[ -z "${org_id}" ]]; then
  echo "FAIL: create org response missing orgId: ${org_body}" >&2
  exit 1
fi
echo "${org_body}" | grep -q '"role":"admin"' || {
  echo "FAIL: org creator should be admin: ${org_body}" >&2
  exit 1
}

list_orgs_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" "${WEB_URL%/}/api/v1/orgs")"
echo "${list_orgs_body}" | grep -q "${org_id}" || {
  echo "FAIL: GET /api/v1/orgs missing newly created org ${org_id}: ${list_orgs_body}" >&2
  exit 1
}

# Create second user to verify invitation acceptance, exact role assignment, and cross-org 404 isolation
COOKIE_JAR_2="$(mktemp)"
smoke_email_2="smoke-invitee-${smoke_nonce}@example.com"
register_2_code="$(curl -sS --max-time 10 -c "${COOKIE_JAR_2}" -o /dev/null -w '%{http_code}' \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"${smoke_email_2}\",\"password\":\"${smoke_pass}\",\"name\":\"Smoke Invitee\"}" \
  "${WEB_URL%/}/api/v1/auth/register")"
if [[ "${register_2_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: expected 201 registering second smoke user, got ${register_2_code}" >&2
  exit 1
fi

# Cross-org isolation: second user must get 404 on foreign org
foreign_org_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_2}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}")"
if [[ "${foreign_org_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: expected 404 for foreign org access, got ${foreign_org_code}" >&2
  exit 1
fi
foreign_members_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_2}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/members")"
if [[ "${foreign_members_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: expected 404 for foreign org members access, got ${foreign_members_code}" >&2
  exit 1
fi
foreign_sub_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_2}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/subscription")"
if [[ "${foreign_sub_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: expected 404 for foreign org subscription access, got ${foreign_sub_code}" >&2
  exit 1
fi

# Admin invites second user as qa_engineer
invite_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"${smoke_email_2}\",\"role\":\"qa_engineer\"}" \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/invitations")"
invite_code="$(echo "${invite_resp}" | tail -n 1)"
invite_body="$(echo "${invite_resp}" | sed '$d')"
if [[ "${invite_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: expected 201 creating invitation, got ${invite_code}: ${invite_body}" >&2
  exit 1
fi
invite_token="$(echo "${invite_body}" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p' | head -n 1)"
if [[ -z "${invite_token}" ]]; then
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: invite response missing token: ${invite_body}" >&2
  exit 1
fi

# Invitee accepts invitation and gets qa_engineer role
accept_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR_2}" -w $'\n%{http_code}' \
  -H 'Content-Type: application/json' \
  -d "{\"token\":\"${invite_token}\"}" \
  "${WEB_URL%/}/api/v1/invitations/accept")"
accept_code="$(echo "${accept_resp}" | tail -n 1)"
accept_body="$(echo "${accept_resp}" | sed '$d')"
if [[ "${accept_code}" != "200" ]]; then
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: expected 200 accepting invitation, got ${accept_code}: ${accept_body}" >&2
  exit 1
fi
echo "${accept_body}" | grep -q '"role":"qa_engineer"' || {
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: accepted invitation missing qa_engineer role: ${accept_body}" >&2
  exit 1
}

# Non-admin must get 403 when updating subscription
non_admin_sub_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_2}" -o /dev/null -w '%{http_code}' \
  -H 'Content-Type: application/json' \
  -d '{"plan":"startup"}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/subscription")"
if [[ "${non_admin_sub_code}" != "403" ]]; then
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: expected 403 for non-admin subscription update, got ${non_admin_sub_code}" >&2
  exit 1
fi

# Admin updates subscription plan and status (including canceled alias normalization)
sub_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -H 'Content-Type: application/json' \
  -d '{"plan":"startup","status":"past_due"}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/subscription")"
sub_code="$(echo "${sub_resp}" | tail -n 1)"
sub_body="$(echo "${sub_resp}" | sed '$d')"
if [[ "${sub_code}" != "200" ]]; then
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: expected 200 updating subscription, got ${sub_code}: ${sub_body}" >&2
  exit 1
fi
echo "${sub_body}" | grep -q '"plan":"startup"' || {
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: subscription update response missing startup plan: ${sub_body}" >&2
  exit 1
}
echo "${sub_body}" | grep -q '"status":"past_due"' || {
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: subscription update response missing past_due status: ${sub_body}" >&2
  exit 1
}

# GitHub App installation flow, repository selection, signed webhooks, idempotency & cross-org isolation
unauth_install_code="$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/installations/github")"
if [[ "${unauth_install_code}" != "401" ]]; then
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: expected 401 from unauthenticated /api/v1/installations/github, got ${unauth_install_code}" >&2
  exit 1
fi

install_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  "${WEB_URL%/}/api/v1/installations/github?orgId=${org_id}")"
install_code="$(echo "${install_resp}" | tail -n 1)"
install_body="$(echo "${install_resp}" | sed '$d')"
if [[ "${install_code}" != "200" ]]; then
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: expected 200 from /api/v1/installations/github, got ${install_code}: ${install_body}" >&2
  exit 1
fi
echo "${install_body}" | grep -q '"mode":"' || {
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: installations response missing mode field: ${install_body}" >&2
  exit 1
}

# Second user (before accepting invite? no, already accepted as qa_engineer above - create a third user for strict foreign isolation on repos/events!)
COOKIE_JAR_3="$(mktemp)"
smoke_email_3="smoke-outsider-${smoke_nonce}@example.com"
register_3_code="$(curl -sS --max-time 10 -c "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"${smoke_email_3}\",\"password\":\"${smoke_pass}\",\"name\":\"Smoke Outsider\"}" \
  "${WEB_URL%/}/api/v1/auth/register")"
if [[ "${register_3_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 registering outsider smoke user, got ${register_3_code}" >&2
  exit 1
fi

repo_full_name="smoke-org-${smoke_nonce}/sample-app"
repo_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -H 'Content-Type: application/json' \
  -d "{\"fullName\":\"${repo_full_name}\",\"defaultBranch\":\"main\",\"selectedBranches\":[\"main\",\"develop\"]}" \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/repositories")"
repo_code="$(echo "${repo_resp}" | tail -n 1)"
repo_body="$(echo "${repo_resp}" | sed '$d')"
if [[ "${repo_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 connecting repository, got ${repo_code}: ${repo_body}" >&2
  exit 1
fi
repo_id="$(echo "${repo_body}" | sed -n 's/.*"repositoryId":"\([^"]*\)".*/\1/p' | head -n 1)"
if [[ -z "${repo_id}" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: connect repository response missing repositoryId: ${repo_body}" >&2
  exit 1
fi

# Outsider gets 404 on foreign org's repositories
foreign_repo_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/repositories")"
if [[ "${foreign_repo_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider org repositories access, got ${foreign_repo_code}" >&2
  exit 1
fi

# Signed webhook check (401 on invalid signature, 200 processed, 200 duplicate on replay)
webhook_secret="${GITHUB_WEBHOOK_SECRET:-local-dev-github-webhook-secret-change-in-production}"
webhook_delivery_id="smoke-delivery-${smoke_nonce}"
webhook_payload="{\"ref\":\"refs/heads/main\",\"after\":\"abc1234def5678\",\"repository\":{\"full_name\":\"${repo_full_name}\"},\"pusher\":{\"name\":\"smoke\"},\"head_commit\":{\"id\":\"abc1234def5678\",\"message\":\"smoke push commit\",\"author\":{\"name\":\"Smoke\"},\"added\":[\"src/smoke.ts\"],\"modified\":[],\"removed\":[]},\"commits\":[{\"id\":\"abc1234def5678\",\"message\":\"smoke push commit\",\"author\":{\"name\":\"Smoke\"},\"added\":[\"src/smoke.ts\"],\"modified\":[],\"removed\":[]}]}"
webhook_sig="sha256=$(printf '%s' "${webhook_payload}" | openssl dgst -sha256 -hmac "${webhook_secret}" | awk '{print $NF}')"

bad_wh_code="$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' \
  -X POST \
  -H 'Content-Type: application/json' \
  -H 'X-GitHub-Event: push' \
  -H "X-GitHub-Delivery: ${webhook_delivery_id}-bad" \
  -H 'X-Hub-Signature-256: sha256=0000000000000000000000000000000000000000000000000000000000000000' \
  --data-raw "${webhook_payload}" \
  "${WEB_URL%/}/api/v1/webhooks/github")"
if [[ "${bad_wh_code}" != "401" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 401 for invalid GitHub webhook signature, got ${bad_wh_code}" >&2
  exit 1
fi

wh_resp="$(curl -sS --max-time 10 -w $'\n%{http_code}' \
  -X POST \
  -H 'Content-Type: application/json' \
  -H 'X-GitHub-Event: push' \
  -H "X-GitHub-Delivery: ${webhook_delivery_id}" \
  -H "X-Hub-Signature-256: ${webhook_sig}" \
  --data-raw "${webhook_payload}" \
  "${WEB_URL%/}/api/v1/webhooks/github")"
wh_code="$(echo "${wh_resp}" | tail -n 1)"
wh_body="$(echo "${wh_resp}" | sed '$d')"
if [[ "${wh_code}" != "200" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 200 from signed webhook delivery, got ${wh_code}: ${wh_body}" >&2
  exit 1
fi
echo "${wh_body}" | grep -q '"status":"processed"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: signed webhook response missing processed status: ${wh_body}" >&2
  exit 1
}

wh_dup_body="$(curl -fsS --max-time 10 \
  -X POST \
  -H 'Content-Type: application/json' \
  -H 'X-GitHub-Event: push' \
  -H "X-GitHub-Delivery: ${webhook_delivery_id}" \
  -H "X-Hub-Signature-256: ${webhook_sig}" \
  --data-raw "${webhook_payload}" \
  "${WEB_URL%/}/api/v1/webhooks/github")"
echo "${wh_dup_body}" | grep -q '"duplicate":true' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: duplicate webhook delivery was not marked idempotent: ${wh_dup_body}" >&2
  exit 1
}

# NFR-005: Explicit async webhook acknowledgment returns 202 within 5s SLA
async_wh_delivery_id="smoke-delivery-async-${smoke_nonce}"
async_wh_resp="$(curl -sS --max-time 10 -w $'\n%{http_code}' \
  -X POST \
  -H 'Content-Type: application/json' \
  -H 'X-GitHub-Event: push' \
  -H 'X-Webhook-Async: true' \
  -H "X-GitHub-Delivery: ${async_wh_delivery_id}" \
  -H "X-Hub-Signature-256: ${webhook_sig}" \
  --data-raw "${webhook_payload}" \
  "${WEB_URL%/}/api/v1/webhooks/github")"
async_wh_code="$(echo "${async_wh_resp}" | tail -n 1)"
async_wh_body="$(echo "${async_wh_resp}" | sed '$d')"
if [[ "${async_wh_code}" != "202" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 202 for async webhook delivery (NFR-005), got ${async_wh_code}: ${async_wh_body}" >&2
  exit 1
fi
echo "${async_wh_body}" | grep -q '"processingMode":"async"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: async webhook response missing processingMode async: ${async_wh_body}" >&2
  exit 1
}
echo "${async_wh_body}" | grep -q '"withinSla":true' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: async webhook response missed 5s SLA: ${async_wh_body}" >&2
  exit 1
}
echo "${async_wh_body}" | grep -q '"encryptedAtRest":true' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: webhook payload was not encrypted at rest (NFR-003): ${async_wh_body}" >&2
  exit 1
}

events_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/events")"
echo "${events_body}" | grep -q 'src/smoke.ts' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: repository events missing changed file src/smoke.ts: ${events_body}" >&2
  exit 1
}

foreign_events_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/events")"
if [[ "${foreign_events_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider repository events access, got ${foreign_events_code}" >&2
  exit 1
fi

# TEA-11: Minimum-necessary GitHub permissions manifest
perms_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/installations/github/permissions")"
echo "${perms_body}" | grep -q '"principle":"least_privilege"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: GitHub permissions endpoint missing least_privilege principle: ${perms_body}" >&2
  exit 1
}

# TEA-11: Manual sync + branch/commit comparison + cross-org isolation
sync_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  -X POST -H 'Content-Type: application/json' \
  -d '{"triggerType":"manual","branches":[{"name":"main","headSha":"aaa1111"},{"name":"develop","headSha":"bbb2222"}],"commits":[{"sha":"aaa1111","branch":"main","message":"base commit","addedFiles":["src/smoke.ts"]},{"sha":"bbb2222","branch":"develop","message":"feature commit","addedFiles":["src/feature.ts"],"modifiedFiles":["src/smoke.ts"]}]}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/sync")"
echo "${sync_body}" | grep -q '"status":"synced"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: repository sync did not return synced status: ${sync_body}" >&2
  exit 1
}

compare_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/compare?base=main&head=develop")"
echo "${compare_body}" | grep -q 'src/feature.ts' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: repository compare missing src/feature.ts: ${compare_body}" >&2
  exit 1
}

foreign_compare_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/compare?base=main&head=develop")"
if [[ "${foreign_compare_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider repository compare access, got ${foreign_compare_code}" >&2
  exit 1
fi

# TEA-11 / TEA-13: Code analysis + file structure + call graph + knowledge graph search + cross-org isolation
analysis_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"branch":"main","files":[{"path":"src/smoke.controller.ts","content":"import { Controller, Get } from \"@nestjs/common\";\nfunction helper() { return true; }\n@Controller(\"smoke\")\nexport class SmokeController { @Get() ping() { return helper(); } }"},{"path":"src/smoke.controller.spec.ts","content":"import { expect, it } from \"vitest\";\nit(\"pings\", () => { expect(true).toBe(true); });"},{"path":"db/smoke.sql","content":"CREATE TABLE smoke_items (id UUID PRIMARY KEY, name TEXT);"}]}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/analysis")"
analysis_code="$(echo "${analysis_resp}" | tail -n 1)"
analysis_body="$(echo "${analysis_resp}" | sed '$d')"
if [[ "${analysis_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 from code analysis, got ${analysis_code}: ${analysis_body}" >&2
  exit 1
fi
echo "${analysis_body}" | grep -q 'NestJS' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: code analysis missing detected framework NestJS: ${analysis_body}" >&2
  exit 1
}
echo "${analysis_body}" | grep -q '"fileStructure":' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: code analysis missing fileStructure: ${analysis_body}" >&2
  exit 1
}

graph_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/graph/search?q=smoke&nodeType=endpoint")"
echo "${graph_body}" | grep -q 'GET /smoke' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: graph search missing GET /smoke endpoint node: ${graph_body}" >&2
  exit 1
}

graph_test_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/graph/search?q=smoke&nodeType=test")"
echo "${graph_test_body}" | grep -q 'smoke.controller.spec.ts' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: graph search missing test node: ${graph_test_body}" >&2
  exit 1
}

foreign_graph_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/graph/search?q=smoke")"
if [[ "${foreign_graph_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider graph search access, got ${foreign_graph_code}" >&2
  exit 1
fi

# TEA-11 / TEA-13 / TEA-16: Test generation across all 9 categories + oracle assertion basis + review/save-approved
gen_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"categories":["unit","integration","api","e2e","regression","boundary","negative","error-handling","db-validation"],"requirements":["FR-019: GET /smoke returns expected response contract"]}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/test-generations")"
gen_code="$(echo "${gen_resp}" | tail -n 1)"
gen_body="$(echo "${gen_resp}" | sed '$d')"
if [[ "${gen_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 from test generation, got ${gen_code}: ${gen_body}" >&2
  exit 1
fi
echo "${gen_body}" | grep -q '"validationStatus":"valid"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: test generation missing valid validationStatus: ${gen_body}" >&2
  exit 1
}
echo "${gen_body}" | grep -q 'assertionBasisRecords' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: test generation missing assertionBasisRecords: ${gen_body}" >&2
  exit 1
}
echo "${gen_body}" | grep -q 'independent_oracle' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: test generation missing independent_oracle assertion check: ${gen_body}" >&2
  exit 1
}
gen_id="$(echo "${gen_body}" | sed -n 's/.*"generationId":"\([^"]*\)".*/\1/p' | head -n 1)"
if [[ -n "${gen_id}" ]]; then
  # TEA-16: Verify reviewer queue surfaces assertionBasisRecords
  review_queue_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
    "${WEB_URL%/}/api/v1/repositories/${repo_id}/test-generations/${gen_id}/review")"
  echo "${review_queue_body}" | grep -q 'assertionBasisRecords' || {
    rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
    echo "FAIL: review queue missing assertionBasisRecords: ${review_queue_body}" >&2
    exit 1
  }
  # Cannot save unapproved tests
  unapproved_save_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
    -X POST -H 'Content-Type: application/json' -d '{}' \
    "${WEB_URL%/}/api/v1/repositories/${repo_id}/test-generations/${gen_id}/save-approved")"
  if [[ "${unapproved_save_code}" != "400" ]]; then
    rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
    echo "FAIL: expected 400 saving unapproved tests, got ${unapproved_save_code}" >&2
    exit 1
  fi
  approve_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
    -X POST -H 'Content-Type: application/json' -d '{}' \
    "${WEB_URL%/}/api/v1/repositories/${repo_id}/test-generations/${gen_id}/approve")"
  echo "${approve_body}" | grep -q '"status":"approved"' || {
    rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
    echo "FAIL: approve endpoint did not return approved status: ${approve_body}" >&2
    exit 1
  }
  saved_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
    -X POST -H 'Content-Type: application/json' -d '{}' \
    "${WEB_URL%/}/api/v1/repositories/${repo_id}/test-generations/${gen_id}/save-approved")"
  echo "${saved_body}" | grep -q '"savedCount":9' || {
    rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
    echo "FAIL: save-approved did not persist 9 approved tests: ${saved_body}" >&2
    exit 1
  }
fi

# TEA-13: Execution API (T057) + cross-org isolation
exec_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"branch":"main","language":"Python","framework":"pytest","testTargets":["tests/test_smoke.py"]}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/executions")"
exec_code="$(echo "${exec_resp}" | tail -n 1)"
exec_body="$(echo "${exec_resp}" | sed '$d')"
if [[ "${exec_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 creating test execution, got ${exec_code}: ${exec_body}" >&2
  exit 1
fi
echo "${exec_body}" | grep -q '"environment":"python-3.12"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: execution response missing python-3.12 environment: ${exec_body}" >&2
  exit 1
}
exec_id="$(echo "${exec_body}" | sed -n 's/.*"executionId":"\([^"]*\)".*/\1/p' | head -n 1)"
exec_get_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/executions/${exec_id}")"
echo "${exec_get_body}" | grep -q "${exec_id}" || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: GET execution did not return ${exec_id}: ${exec_get_body}" >&2
  exit 1
}
foreign_exec_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/executions/${exec_id}")"
if [[ "${foreign_exec_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider execution access, got ${foreign_exec_code}" >&2
  exit 1
fi

# TEA-17: API testing endpoints (T089-T092) + TEA-23 capabilities, discovery, GraphQL roadmap + cross-org isolation
api_caps_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/api-tests/capabilities")"
echo "${api_caps_body}" | grep -q '"status":"implemented"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: API testing capabilities missing implemented REST status: ${api_caps_body}" >&2
  exit 1
}
echo "${api_caps_body}" | grep -q '"status":"future_enhancement"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: API testing capabilities missing GraphQL future_enhancement status: ${api_caps_body}" >&2
  exit 1
}
api_discover_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"openApiSpec":{"openapi":"3.0.3","info":{"title":"Smoke API","version":"1.0.0"},"paths":{"/api/v1/smoke":{"get":{"summary":"Smoke check","responses":{"200":{"description":"ok"}}}}}}}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/api-tests/discover")"
api_discover_code="$(echo "${api_discover_resp}" | tail -n 1)"
api_discover_body="$(echo "${api_discover_resp}" | sed '$d')"
if [[ "${api_discover_code}" != "200" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 200 from API endpoint discovery, got ${api_discover_code}: ${api_discover_body}" >&2
  exit 1
fi
echo "${api_discover_body}" | grep -q '"/api/v1/smoke"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: API endpoint discovery missing /api/v1/smoke: ${api_discover_body}" >&2
  exit 1
}
graphql_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"protocol":"graphql"}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/api-tests")"
graphql_code="$(echo "${graphql_resp}" | tail -n 1)"
graphql_body="$(echo "${graphql_resp}" | sed '$d')"
if [[ "${graphql_code}" != "501" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 501 for GraphQL future enhancement, got ${graphql_code}: ${graphql_body}" >&2
  exit 1
fi
echo "${graphql_body}" | grep -q '"status":"future_enhancement"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: GraphQL 501 response missing future_enhancement status: ${graphql_body}" >&2
  exit 1
}
api_test_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"slaThresholdMs":250,"openApiSpec":{"openapi":"3.0.3","info":{"title":"Smoke API","version":"1.0.0"},"paths":{"/api/v1/smoke":{"get":{"summary":"Smoke check","responses":{"200":{"description":"ok"}}}}}},"observations":[{"method":"GET","path":"/api/v1/smoke","statusCode":200,"responseHeaders":{"content-type":"application/json"},"responseBody":{"status":"ok"},"durationMs":28}]}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/api-tests")"
api_test_code="$(echo "${api_test_resp}" | tail -n 1)"
api_test_body="$(echo "${api_test_resp}" | sed '$d')"
if [[ "${api_test_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 from API test run, got ${api_test_code}: ${api_test_body}" >&2
  exit 1
fi
echo "${api_test_body}" | grep -q '"passRatePercent":100' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: API test run missing passRatePercent 100: ${api_test_body}" >&2
  exit 1
}
api_run_id="$(echo "${api_test_body}" | sed -n 's/.*"runId":"\([^"]*\)".*/\1/p' | head -n 1)"
api_run_get_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/api-test-runs/${api_run_id}")"
echo "${api_run_get_body}" | grep -q "${api_run_id}" || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: GET api-test-run did not return ${api_run_id}: ${api_run_get_body}" >&2
  exit 1
}
foreign_api_run_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/api-test-runs/${api_run_id}")"
if [[ "${foreign_api_run_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider api-test-run access, got ${foreign_api_run_code}" >&2
  exit 1
fi

# TEA-17: Test repair approval flow (T107) — generates review patch, re-runs tests, never auto-merges
bad_automerge_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"title":"Bad repair","filePath":"tests/test_smoke.py","originalContent":"a","proposedContent":"b","autoMerge":true}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/repair-proposals")"
if [[ "${bad_automerge_code}" != "400" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 400 rejecting autoMerge:true repair proposal, got ${bad_automerge_code}" >&2
  exit 1
fi
repair_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"title":"Smoke repair patch","filePath":"tests/test_smoke.py","branch":"main","originalContent":"assert False","proposedContent":"assert True","relevantTests":["tests/test_smoke.py"]}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/repair-proposals")"
repair_code="$(echo "${repair_resp}" | tail -n 1)"
repair_body="$(echo "${repair_resp}" | sed '$d')"
if [[ "${repair_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 creating repair proposal, got ${repair_code}: ${repair_body}" >&2
  exit 1
fi
repair_id="$(echo "${repair_body}" | sed -n 's/.*"proposalId":"\([^"]*\)".*/\1/p' | head -n 1)"
repair_approve_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  -X POST -H 'Content-Type: application/json' -d '{"note":"smoke approve"}' \
  "${WEB_URL%/}/api/v1/repair-proposals/${repair_id}/approve")"
echo "${repair_approve_body}" | grep -q '"mergeStatus":"never_auto_merged"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: approved repair missing never_auto_merged: ${repair_approve_body}" >&2
  exit 1
}
echo "${repair_approve_body}" | grep -q '"autoMerge":false' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: approved repair autoMerge must be false: ${repair_approve_body}" >&2
  exit 1
}
echo "${repair_approve_body}" | grep -q '"rerunExecutionId":"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: approved repair missing rerunExecutionId: ${repair_approve_body}" >&2
  exit 1
}
foreign_repair_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/repair-proposals/${repair_id}")"
if [[ "${foreign_repair_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider repair proposal access, got ${foreign_repair_code}" >&2
  exit 1
fi

# TEA-14: Internal worker results API (T061) + artifacts & history store (T062)
worker_token="${INTERNAL_WORKER_TOKEN:-local-dev-internal-worker-token-change-in-production}"
bad_worker_code="$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -H 'x-internal-worker-token: wrong-token' \
  -d '{"status":"completed"}' \
  "${WEB_URL%/}/api/v1/internal/executions/${exec_id}/results")"
if [[ "${bad_worker_code}" != "401" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 401 for invalid internal worker token, got ${bad_worker_code}" >&2
  exit 1
fi

worker_res_resp="$(curl -sS --max-time 10 -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -H "x-internal-worker-token: ${worker_token}" \
  -d '{"workerId":"smoke-worker-1","status":"failed","exitCode":1,"logs":["pytest started","1 failed"],"testResults":[{"name":"test_smoke","file":"tests/test_smoke.py","status":"failed","durationMs":42,"errorMessage":"assert False","stackTrace":"AssertionError: assert False\n  at tests/test_smoke.py:3"}],"artifacts":[{"name":"junit.xml","artifactType":"junit","content":"<testsuite tests=\"1\" failures=\"1\"/>"}]}' \
  "${WEB_URL%/}/api/v1/internal/executions/${exec_id}/results")"
worker_res_code="$(echo "${worker_res_resp}" | tail -n 1)"
worker_res_body="$(echo "${worker_res_resp}" | sed '$d')"
if [[ "${worker_res_code}" != "200" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 200 from internal worker results API, got ${worker_res_code}: ${worker_res_body}" >&2
  exit 1
fi
echo "${worker_res_body}" | grep -q '"status":"failed"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: worker results response missing failed status: ${worker_res_body}" >&2
  exit 1
}

exec_artifacts_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/artifacts")"
echo "${exec_artifacts_body}" | grep -q 'junit.xml' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: execution artifacts missing junit.xml: ${exec_artifacts_body}" >&2
  exit 1
}

exec_history_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/history")"
echo "${exec_history_body}" | grep -q 'smoke-worker-1' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: execution history missing smoke-worker-1: ${exec_history_body}" >&2
  exit 1
}

foreign_artifacts_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/artifacts")"
if [[ "${foreign_artifacts_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider execution artifacts access, got ${foreign_artifacts_code}" >&2
  exit 1
fi

# TEA-15: Failure analysis API (T064-T069) + issues list/detail/filters + cross-org isolation
fa_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"replaceExisting":true,"sourceFiles":[{"path":"src/smoke.ts","content":"const v = user!.name;"}],"dependencies":[{"name":"lodash","version":"4.17.15","filePath":"package.json"}]}' \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/failure-analysis")"
fa_code="$(echo "${fa_resp}" | tail -n 1)"
fa_body="$(echo "${fa_resp}" | sed '$d')"
if [[ "${fa_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 from failure-analysis, got ${fa_code}: ${fa_body}" >&2
  exit 1
fi
echo "${fa_body}" | grep -q '"kind":"confirmed_failure"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: failure-analysis missing confirmed_failure issue: ${fa_body}" >&2
  exit 1
}
echo "${fa_body}" | grep -q '"kind":"ai_potential"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: failure-analysis missing ai_potential issue: ${fa_body}" >&2
  exit 1
}
echo "${fa_body}" | grep -q '"confidence":' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: failure-analysis missing confidence level (NFR-012): ${fa_body}" >&2
  exit 1
}
issue_id="$(echo "${fa_body}" | sed -n 's/.*"id":"\([^"]*\)".*/\1/p' | head -n 1)"
issues_filter_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/issues?executionId=${exec_id}&kind=confirmed_failure")"
echo "${issues_filter_body}" | grep -q "${issue_id}" || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: filtered issues list missing ${issue_id}: ${issues_filter_body}" >&2
  exit 1
}
foreign_fa_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{}' \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/failure-analysis")"
if [[ "${foreign_fa_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider failure-analysis access, got ${foreign_fa_code}" >&2
  exit 1
fi
foreign_issue_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/issues/${issue_id}")"
if [[ "${foreign_issue_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider issue detail access, got ${foreign_issue_code}" >&2
  exit 1
fi

foreign_gen_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/test-generations")"
if [[ "${foreign_gen_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider test generations access, got ${foreign_gen_code}" >&2
  exit 1
fi

# TEA-18 / TEA-24: Browser E2E runs (Stories 12.1-12.2), Coverage (T099-T102), and Repair Assistant (T104-T106)
e2e_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"routes":["/","/login","/settings","/buttons","/dashboard"],"userStories":["As a QA engineer I can click action button on /dashboard"],"acceptanceCriteria":["Submitting the settings form displays saved confirmation"],"behaviors":[{"name":"Logout redirect","route":"/logout","outcome":"Redirects to /login"}],"browsers":["chromium","firefox"],"viewports":["desktop","mobile"]}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/e2e-tests")"
e2e_code="$(echo "${e2e_resp}" | tail -n 1)"
e2e_body="$(echo "${e2e_resp}" | sed '$d')"
if [[ "${e2e_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 from e2e-tests, got ${e2e_code}: ${e2e_body}" >&2
  exit 1
fi
for field in '"playwrightCode":' '"coveredCategories":' '"browserMatrix":' '"responsiveMatrix":' '"layoutValidated":true' '"screenshots":' '"traces":'; do
  case "${e2e_body}" in
    *"${field}"*) ;;
    *)
      rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
      echo "FAIL: e2e-tests response missing ${field}: ${e2e_body}" >&2
      exit 1
      ;;
  esac
done
e2e_run_id="$(printf '%s\n' "${e2e_body}" | sed -n 's/.*"runId":"\([^"]*\)".*/\1/p')"
if [[ -z "${e2e_run_id}" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: e2e-tests response missing runId" >&2
  exit 1
fi
e2e_get_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/e2e-runs/${e2e_run_id}")"
if [[ "${e2e_get_code}" != "200" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 200 getting e2e run ${e2e_run_id}, got ${e2e_get_code}" >&2
  exit 1
fi
e2e_artifacts_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/e2e-runs/${e2e_run_id}/artifacts")"
case "${e2e_artifacts_body}" in
  *'"responsiveMatrix":'*) ;;
  *)
    rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
    echo "FAIL: e2e run artifacts missing responsiveMatrix: ${e2e_artifacts_body}" >&2
    exit 1
    ;;
esac
e2e_fail_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"routes":["/login"],"browsers":["firefox"],"viewports":["mobile"],"simulatedFailures":[{"category":"auth","browser":"firefox","viewport":"mobile","message":"Login request failed on mobile viewport","consoleError":"TypeError: Auth failed","failedRequest":{"method":"POST","url":"/api/v1/auth/login","statusCode":500,"failureText":"Internal Server Error"}}]}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/e2e-tests")"
e2e_fail_code="$(echo "${e2e_fail_resp}" | tail -n 1)"
e2e_fail_body="$(echo "${e2e_fail_resp}" | sed '$d')"
if [[ "${e2e_fail_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 from failing e2e-tests run, got ${e2e_fail_code}: ${e2e_fail_body}" >&2
  exit 1
fi
for field in '"status":"failed"' '"failureScreenshotCount":1' '"failureTraceCount":1' '"consoleErrorCount":1' '"failedRequestCount":1' 'TypeError: Auth failed' '/api/v1/auth/login'; do
  case "${e2e_fail_body}" in
    *"${field}"*) ;;
    *)
      rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
      echo "FAIL: failing e2e-tests run missing ${field}: ${e2e_fail_body}" >&2
      exit 1
      ;;
  esac
done
foreign_e2e_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/e2e-runs/${e2e_run_id}")"
if [[ "${foreign_e2e_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider e2e run access, got ${foreign_e2e_code}" >&2
  exit 1
fi
foreign_e2e_artifacts_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/e2e-runs/${e2e_run_id}/artifacts")"
if [[ "${foreign_e2e_artifacts_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider e2e artifacts access, got ${foreign_e2e_artifacts_code}" >&2
  exit 1
fi

cov_bad_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"format":"coverage-py","payload":"{invalid-json"}' \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/coverage")"
if [[ "${cov_bad_code}" != "400" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 400 for malformed coverage payload, got ${cov_bad_code}" >&2
  exit 1
fi
cov_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"format":"coverage-py","commitSha":"smoke-sha-1","payload":"{\"files\":{\"src/app.py\":{\"executed_lines\":[1,2,3],\"missing_lines\":[4,5],\"executed_branches\":[[2,3]],\"missing_branches\":[[2,4]],\"functions\":{\"run\":{\"executed_lines\":[1,2],\"missing_lines\":[]},\"cleanup\":{\"executed_lines\":[],\"missing_lines\":[4,5]}}}}}"}' \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/coverage")"
cov_code="$(echo "${cov_resp}" | tail -n 1)"
cov_body="$(echo "${cov_resp}" | sed '$d')"
if [[ "${cov_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 from coverage ingest, got ${cov_code}: ${cov_body}" >&2
  exit 1
fi
for field in '"coverageIsSoleMeasure":false' '"uncoveredCode":' '"modules":' '"line":' '"branch":' '"function":' '"module":'; do
  echo "${cov_body}" | grep -q "${field}" || {
    rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
    echo "FAIL: coverage ingest response missing ${field}: ${cov_body}" >&2
    exit 1
  }
done
cov_resp_2="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"format":"coverage-py","commitSha":"smoke-sha-2","payload":"{\"files\":{\"src/app.py\":{\"executed_lines\":[1,2,3,4],\"missing_lines\":[5],\"executed_branches\":[[2,3],[2,4]],\"missing_branches\":[],\"functions\":{\"run\":{\"executed_lines\":[1,2],\"missing_lines\":[]},\"cleanup\":{\"executed_lines\":[4],\"missing_lines\":[5]}}}}}"}' \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/coverage")"
cov_code_2="$(echo "${cov_resp_2}" | tail -n 1)"
cov_body_2="$(echo "${cov_resp_2}" | sed '$d')"
if [[ "${cov_code_2}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 from second coverage ingest, got ${cov_code_2}: ${cov_body_2}" >&2
  exit 1
fi
for field in '"direction":"improved"' '"previousCommitSha":"smoke-sha-1"' '"currentCommitSha":"smoke-sha-2"' '"coverageIsSoleMeasure":false'; do
  echo "${cov_body_2}" | grep -q "${field}" || {
    rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
    echo "FAIL: second coverage ingest missing ${field}: ${cov_body_2}" >&2
    exit 1
  }
done
cov_get_resp="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/coverage")"
for field in '"trends"' '"comparison"' '"scorecard"' '"reports"' 'smoke-sha-1' 'smoke-sha-2'; do
  echo "${cov_get_resp}" | grep -q "${field}" || {
    rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
    echo "FAIL: repository coverage missing ${field}: ${cov_get_resp}" >&2
    exit 1
  }
done
foreign_cov_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/coverage")"
if [[ "${foreign_cov_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider coverage access, got ${foreign_cov_code}" >&2
  exit 1
fi

# TEA-26: AI Test Repair Assistant (Stories 14.1-14.2) — diagnose, classify, review patch, approve with re-run, reject, never auto-merge
bad_repair_automerge_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"autoMerge":true}' \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/failed-tests/0/repair")"
if [[ "${bad_repair_automerge_code}" != "400" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 400 rejecting autoMerge:true repair diagnosis, got ${bad_repair_automerge_code}" >&2
  exit 1
fi
repair_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{}' \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/failed-tests/0/repair")"
repair_code="$(echo "${repair_resp}" | tail -n 1)"
repair_body="$(echo "${repair_resp}" | sed '$d')"
if [[ "${repair_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 from repair creation, got ${repair_code}: ${repair_body}" >&2
  exit 1
fi
repair_id="$(echo "${repair_body}" | sed -n 's/.*"repairId":"\([^"]*\)".*/\1/p' | head -n 1)"
for field in '"autoMerge":false' '"classification":' '"incorrectAssumptions":' '"evidence":' '"patchDiff":'; do
  echo "${repair_body}" | grep -q "${field}" || {
    rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
    echo "FAIL: repair proposal missing ${field}: ${repair_body}" >&2
    exit 1
  }
done
repair_get_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/repairs/${repair_id}")"
if [[ "${repair_get_code}" != "200" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 200 getting repair ${repair_id}, got ${repair_get_code}" >&2
  exit 1
fi
repair_approve_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"note":"smoke approve"}' \
  "${WEB_URL%/}/api/v1/repairs/${repair_id}/approve")"
repair_approve_code="$(echo "${repair_approve_resp}" | tail -n 1)"
repair_approve_body="$(echo "${repair_approve_resp}" | sed '$d')"
if [[ "${repair_approve_code}" != "200" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 200 approving repair ${repair_id}, got ${repair_approve_code}: ${repair_approve_body}" >&2
  exit 1
fi
for field in '"status":"approved_pending_rerun"' '"autoMerge":false' '"approvalProposalId":"' '"rerunExecutionId":"'; do
  echo "${repair_approve_body}" | grep -q "${field}" || {
    rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
    echo "FAIL: approved repair missing ${field}: ${repair_approve_body}" >&2
    exit 1
  }
done
repair_2_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"testName":"smoke_selector_check","filePath":"tests/smoke.spec.ts","errorMessage":"locator strict mode violation: selector not found","testContent":"await page.locator(\".old-btn\").click();"}' \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/failed-tests/smoke_selector_check/repair")"
repair_2_code="$(echo "${repair_2_resp}" | tail -n 1)"
repair_2_body="$(echo "${repair_2_resp}" | sed '$d')"
if [[ "${repair_2_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 creating second repair, got ${repair_2_code}: ${repair_2_body}" >&2
  exit 1
fi
repair_2_id="$(echo "${repair_2_body}" | sed -n 's/.*"repairId":"\([^"]*\)".*/\1/p' | head -n 1)"
echo "${repair_2_body}" | grep -q '"classification":"broken_test"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: second repair did not classify as broken_test: ${repair_2_body}" >&2
  exit 1
}
repair_reject_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"note":"smoke reject"}' \
  "${WEB_URL%/}/api/v1/repairs/${repair_2_id}/reject")"
repair_reject_code="$(echo "${repair_reject_resp}" | tail -n 1)"
repair_reject_body="$(echo "${repair_reject_resp}" | sed '$d')"
if [[ "${repair_reject_code}" != "200" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 200 rejecting repair ${repair_2_id}, got ${repair_reject_code}: ${repair_reject_body}" >&2
  exit 1
fi
for field in '"status":"rejected"' '"autoMerge":false' '"mergeStatus":"never_auto_merged"'; do
  echo "${repair_reject_body}" | grep -q "${field}" || {
    rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
    echo "FAIL: rejected repair missing ${field}: ${repair_reject_body}" >&2
    exit 1
  }
done
foreign_repair_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/repairs/${repair_id}")"
if [[ "${foreign_repair_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider repair access, got ${foreign_repair_code}" >&2
  exit 1
fi
foreign_reject_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  -X POST -H 'Content-Type: application/json' -d '{}' \
  "${WEB_URL%/}/api/v1/repairs/${repair_2_id}/reject")"
if [[ "${foreign_reject_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider repair reject, got ${foreign_reject_code}" >&2
  exit 1
fi

# TEA-12: Impact analysis API (T046) against real analyzed repository data + cross-org isolation
impact_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"changedFiles":["src/smoke.controller.ts"],"baseRef":"main","headRef":"develop","prNumber":42}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/impact-analysis")"
impact_code="$(echo "${impact_resp}" | tail -n 1)"
impact_body="$(echo "${impact_resp}" | sed '$d')"
if [[ "${impact_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 from impact analysis, got ${impact_code}: ${impact_body}" >&2
  exit 1
fi
echo "${impact_body}" | grep -q '/smoke' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: impact analysis missing impacted endpoint /smoke: ${impact_body}" >&2
  exit 1
}
echo "${impact_body}" | grep -q '"recommendedScope":"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: impact analysis missing recommendedScope: ${impact_body}" >&2
  exit 1
}

impact_list_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/impact-analysis")"
echo "${impact_list_body}" | grep -q 'src/smoke.controller.ts' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: impact analysis list missing src/smoke.controller.ts: ${impact_list_body}" >&2
  exit 1
}

foreign_impact_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/impact-analysis")"
if [[ "${foreign_impact_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider impact analysis access, got ${foreign_impact_code}" >&2
  exit 1
fi

# TEA-16: Regression selection API (T071-T073) with smart & full modes + cross-org isolation
reg_smart_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"mode":"smart","baseRef":"main","headRef":"develop","changedFiles":["src/smoke.controller.ts"]}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/regression-selection")"
reg_smart_code="$(echo "${reg_smart_resp}" | tail -n 1)"
reg_smart_body="$(echo "${reg_smart_resp}" | sed '$d')"
if [[ "${reg_smart_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 from smart regression selection, got ${reg_smart_code}: ${reg_smart_body}" >&2
  exit 1
fi
echo "${reg_smart_body}" | grep -q '"mode":"smart"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: regression selection missing smart mode: ${reg_smart_body}" >&2
  exit 1
}
echo "${reg_smart_body}" | grep -q '"selectedTests":\[' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: regression selection missing selectedTests array: ${reg_smart_body}" >&2
  exit 1
}
echo "${reg_smart_body}" | grep -q '"rationale":"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: regression selection missing rationale: ${reg_smart_body}" >&2
  exit 1
}

reg_full_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  -X POST -H 'Content-Type: application/json' \
  -d '{"mode":"full","baseRef":"main","headRef":"develop","changedFiles":["src/smoke.controller.ts"]}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/regression-selection")"
echo "${reg_full_body}" | grep -q '"mode":"full"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: full-suite regression selection missing full mode: ${reg_full_body}" >&2
  exit 1
}

reg_list_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/regression-selection")"
echo "${reg_list_body}" | grep -q '"selections":\[' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: regression selection list missing selections array: ${reg_list_body}" >&2
  exit 1
}

foreign_reg_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/regression-selection")"
if [[ "${foreign_reg_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider regression selection access, got ${foreign_reg_code}" >&2
  exit 1
fi

# TEA-19: Performance testing endpoints (T109-T112) + regression comparison + cross-org isolation
perf_base_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"tool":"k6","scenarioName":"smoke-baseline","targetUrl":"https://staging.example.com/api","limits":{"virtualUsers":10,"durationSeconds":10},"metrics":{"responseTimesMs":[30,40,50,60],"totalRequests":100,"failedRequests":0,"durationSeconds":10,"cpuPercent":25,"memoryMb":128}}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/performance-tests")"
perf_base_code="$(echo "${perf_base_resp}" | tail -n 1)"
perf_base_body="$(echo "${perf_base_resp}" | sed '$d')"
if [[ "${perf_base_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 from performance test run, got ${perf_base_code}: ${perf_base_body}" >&2
  exit 1
fi
perf_run_id="$(echo "${perf_base_body}" | sed -n 's/.*"runId":"\([^"]*\)".*/\1/p' | head -n 1)"
perf_get_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/performance-runs/${perf_run_id}")"
echo "${perf_get_body}" | grep -q '"throughputRps":10' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: GET performance run missing throughputRps 10: ${perf_get_body}" >&2
  exit 1
}
foreign_perf_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/performance-runs/${perf_run_id}")"
if [[ "${foreign_perf_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider performance run access, got ${foreign_perf_code}" >&2
  exit 1
fi

# TEA-27: Second Locust run against baseline, multi-run comparison, reports, validation & isolation
bad_perf_url_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"tool":"k6","scenarioName":"bad-url","targetUrl":"ftp://invalid.example.com"}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/performance-tests")"
if [[ "${bad_perf_url_code}" != "400" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 400 for invalid performance targetUrl, got ${bad_perf_url_code}" >&2
  exit 1
fi

perf_reg_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d "{\"tool\":\"locust\",\"scenarioName\":\"smoke-locust-regressed\",\"targetUrl\":\"https://staging.example.com/api\",\"baselineRunId\":\"${perf_run_id}\",\"limits\":{\"virtualUsers\":20,\"spawnRate\":5,\"durationSeconds\":10,\"maxMemoryMb\":512,\"maxCpus\":2,\"maxRequestsPerSecond\":200},\"metrics\":{\"responseTimesMs\":[120,160,220,300],\"totalRequests\":60,\"failedRequests\":6,\"durationSeconds\":10,\"concurrency\":20,\"peakConcurrency\":20,\"cpuPercent\":72,\"memoryMb\":280,\"peakMemoryMb\":310,\"networkInKb\":512,\"networkOutKb\":256}}" \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/performance-tests")"
perf_reg_code="$(echo "${perf_reg_resp}" | tail -n 1)"
perf_reg_body="$(echo "${perf_reg_resp}" | sed '$d')"
if [[ "${perf_reg_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 from Locust performance run, got ${perf_reg_code}: ${perf_reg_body}" >&2
  exit 1
fi
echo "${perf_reg_body}" | grep -q '"tool":"locust"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: Locust performance run missing tool locust: ${perf_reg_body}" >&2
  exit 1
}
echo "${perf_reg_body}" | grep -q '"verdict":"regressed"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: Locust performance run missing regressed verdict: ${perf_reg_body}" >&2
  exit 1
}
echo "${perf_reg_body}" | grep -q '"status":"failed"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: Locust performance run report missing failed status: ${perf_reg_body}" >&2
  exit 1
}
perf_reg_id="$(echo "${perf_reg_body}" | sed -n 's/.*"runId":"\([^"]*\)".*/\1/p' | head -n 1)"

perf_list_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/performance-tests")"
echo "${perf_list_body}" | grep -q "${perf_run_id}" || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: performance run list missing baseline run ${perf_run_id}" >&2
  exit 1
}
echo "${perf_list_body}" | grep -q "${perf_reg_id}" || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: performance run list missing regressed run ${perf_reg_id}" >&2
  exit 1
}

perf_cmp_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d "{\"baselineRunId\":\"${perf_run_id}\",\"candidateRunId\":\"${perf_reg_id}\",\"thresholds\":{\"p95LatencyMs\":250,\"errorRatePercent\":2,\"regressionPercent\":15}}" \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/performance-tests/compare")"
perf_cmp_code="$(echo "${perf_cmp_resp}" | tail -n 1)"
perf_cmp_body="$(echo "${perf_cmp_resp}" | sed '$d')"
if [[ "${perf_cmp_code}" != "200" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 200 from performance compare POST, got ${perf_cmp_code}: ${perf_cmp_body}" >&2
  exit 1
fi
echo "${perf_cmp_body}" | grep -q '"hasRegression":true' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: performance compare POST missing hasRegression:true: ${perf_cmp_body}" >&2
  exit 1
}
echo "${perf_cmp_body}" | grep -q '"cpuPercent":' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: performance compare POST missing cpuPercent delta: ${perf_cmp_body}" >&2
  exit 1
}

perf_cmp_get_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  "${WEB_URL%/}/api/v1/performance-runs/${perf_reg_id}/compare?baselineRunId=${perf_run_id}&regressionPercent=15")"
perf_cmp_get_code="$(echo "${perf_cmp_get_resp}" | tail -n 1)"
perf_cmp_get_body="$(echo "${perf_cmp_get_resp}" | sed '$d')"
if [[ "${perf_cmp_get_code}" != "200" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 200 from performance compare GET, got ${perf_cmp_get_code}: ${perf_cmp_get_body}" >&2
  exit 1
fi
echo "${perf_cmp_get_body}" | grep -q '"verdict":"regressed"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: performance compare GET missing regressed verdict: ${perf_cmp_get_body}" >&2
  exit 1
}

missing_base_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d "{\"baselineRunId\":\"00000000-0000-4000-8000-000000000099\",\"candidateRunId\":\"${perf_reg_id}\"}" \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/performance-tests/compare")"
if [[ "${missing_base_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for missing baseline run in compare, got ${missing_base_code}" >&2
  exit 1
fi

foreign_cmp_get_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/performance-runs/${perf_reg_id}/compare?baselineRunId=${perf_run_id}")"
if [[ "${foreign_cmp_get_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider performance compare GET, got ${foreign_cmp_get_code}" >&2
  exit 1
fi

foreign_cmp_post_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d "{\"baselineRunId\":\"${perf_run_id}\",\"candidateRunId\":\"${perf_reg_id}\"}" \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/performance-tests/compare")"
if [[ "${foreign_cmp_post_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider performance compare POST, got ${foreign_cmp_post_code}" >&2
  exit 1
fi

# TEA-19 / TEA-28: Security scan endpoints (T114-T117, Story 16.1) + safe production policy + report + filtered findings + cross-org isolation
bad_sec_url_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"environment":"staging","targetUrl":"ftp://invalid.example.com","authorized":true}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/security-scans")"
if [[ "${bad_sec_url_code}" != "400" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 400 for invalid security targetUrl protocol, got ${bad_sec_url_code}" >&2
  exit 1
fi

smoke_aws_prefix="AK""IA"
smoke_fake_aws="${smoke_aws_prefix}0000000000000000"
sec_payload="$(cat <<'EOF'
{"environment":"staging","scanners":["semgrep","gitleaks","osv-scanner","trivy"],"sourceFiles":[{"path":"src/smoke.ts","content":"const q = `SELECT * FROM items WHERE id = ${id}`;\nel.innerHTML = raw;\nconst c = jwt.decode(tok);\napp.use(cors({ origin: \"*\" }));\nconst k = \"__SMOKE_FAKE_AWS__\";"},{"path":"Dockerfile","content":"FROM node:latest\nCMD [\"node\",\"index.js\"]"}],"dependencies":[{"name":"lodash","version":"4.17.15","filePath":"package.json"}],"containers":[{"image":"myorg/api:latest"}]}
EOF
)"
sec_payload="${sec_payload/__SMOKE_FAKE_AWS__/${smoke_fake_aws}}"
sec_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d "${sec_payload}" \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/security-scans")"
sec_code="$(echo "${sec_resp}" | tail -n 1)"
sec_body="$(echo "${sec_resp}" | sed '$d')"
if [[ "${sec_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 from security scan, got ${sec_code}: ${sec_body}" >&2
  exit 1
fi
sec_scan_id="$(echo "${sec_body}" | sed -n 's/.*"scanId":"\([^"]*\)".*/\1/p' | head -n 1)"
for expected in 'CVE-2021-23337' '"scannerResults":' '"checkCoverage":' '"nonDestructiveGuaranteed":true' 'gitleaks' 'trivy' 'semgrep' '"kind":"ai_potential"' '"confidence":'; do
  echo "${sec_body}" | grep -q "${expected}" || {
    rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
    echo "FAIL: security scan missing expected token ${expected}: ${sec_body}" >&2
    exit 1
  }
done
nfr_after_findings="$(curl -fsS --max-time 10 "${API_URL%/}/api/v1/health/nfr")"
echo "${nfr_after_findings}" | grep -q '"aiIssuesMissingConfidence":0' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: NFR-012 detected AI issues missing confidence on real data: ${nfr_after_findings}" >&2
  exit 1
}
echo "${nfr_after_findings}" | grep -q '"aiSecurityMissingConfidence":0' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: NFR-012 detected AI security findings missing confidence on real data: ${nfr_after_findings}" >&2
  exit 1
}
sec_report_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/security-scans/${sec_scan_id}/report")"
echo "${sec_report_body}" | grep -q '"status":"completed"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: security report missing completed status: ${sec_report_body}" >&2
  exit 1
}
echo "${sec_report_body}" | grep -q '"checkCoverage":' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: security report missing checkCoverage: ${sec_report_body}" >&2
  exit 1
}

sec_findings_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/security-scans/${sec_scan_id}/findings?scanner=osv-scanner&severity=high")"
echo "${sec_findings_body}" | grep -q '"filteredCount":1' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: filtered security findings expected filteredCount:1: ${sec_findings_body}" >&2
  exit 1
}
bad_sec_filter_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/security-scans/${sec_scan_id}/findings?severity=bogus")"
if [[ "${bad_sec_filter_code}" != "400" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 400 for invalid security findings filter, got ${bad_sec_filter_code}" >&2
  exit 1
fi

sec_downgraded_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  -X POST -H 'Content-Type: application/json' \
  -d '{"environment":"staging","targetUrl":"https://staging.example.com","authorized":true,"destructiveTestingRequested":true}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/security-scans")"
echo "${sec_downgraded_body}" | grep -q '"status":"completed"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: staging destructive security scan should downgrade to safe non-destructive completion: ${sec_downgraded_body}" >&2
  exit 1
}
echo "${sec_downgraded_body}" | grep -q '"destructiveTestingBlocked":true' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: staging destructive security scan missing destructiveTestingBlocked:true: ${sec_downgraded_body}" >&2
  exit 1
}

sec_unauth_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  -X POST -H 'Content-Type: application/json' \
  -d '{"environment":"staging","targetUrl":"https://staging.example.com","authorized":false}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/security-scans")"
echo "${sec_unauth_body}" | grep -q '"status":"blocked"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: unauthorized active security scan was not blocked: ${sec_unauth_body}" >&2
  exit 1
}

sec_blocked_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  -X POST -H 'Content-Type: application/json' \
  -d '{"environment":"production","targetUrl":"https://prod.example.com","authorized":true,"destructiveTestingRequested":true}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/security-scans")"
echo "${sec_blocked_body}" | grep -q '"status":"blocked"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: destructive production security scan was not blocked: ${sec_blocked_body}" >&2
  exit 1
}
foreign_sec_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/security-scans/${sec_scan_id}")"
if [[ "${foreign_sec_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider security scan access, got ${foreign_sec_code}" >&2
  exit 1
fi
foreign_sec_findings_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/security-scans/${sec_scan_id}/findings")"
if [[ "${foreign_sec_findings_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider security findings access, got ${foreign_sec_findings_code}" >&2
  exit 1
fi

# TEA-19 / TEA-20: Dashboard aggregate API (Stories 8.1-8.3) with all 12 sections, filters & cross-org isolation
dash_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/dashboard?repositoryId=${repo_id}")"
echo "${dash_body}" | grep -q '"hasData":true' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: dashboard aggregate missing hasData:true: ${dash_body}" >&2
  exit 1
}
for field in \
  '"repositoryItems":' \
  '"testsTotal":' \
  '"testsPassed":' \
  '"testsFailed":' \
  '"testsSkipped":' \
  '"avgDurationMs":' \
  '"totalDurationMs":' \
  '"latestLinePercent":' \
  '"newIssuesCount":' \
  '"resolvedCount":' \
  '"trends":' \
  '"repositoryTrends":' \
  '"generatedTests":' \
  '"failedTests":' \
  '"regression":' \
  '"testHistory":' \
  '"teamActivity":' \
  '"sections":' \
  '"filterOptions":' \
  '"latestPrStatus":'; do
  echo "${dash_body}" | grep -q "${field}" || {
    rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
    echo "FAIL: dashboard aggregate missing ${field}: ${dash_body}" >&2
    exit 1
  }
done
dash_empty_date_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/dashboard?repositoryId=${repo_id}&fromDate=2099-01-01&toDate=2099-12-31")"
echo "${dash_empty_date_body}" | grep -q '"executionsCount":0' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: dashboard future date filter should return 0 executions: ${dash_empty_date_body}" >&2
  exit 1
}
# FR-049: Verify repository, branch, commit, category, execution status, and date filtering
today_utc="$(date -u +%Y-%m-%d)"
dash_filtered_ok_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/dashboard?repositoryId=${repo_id}&branch=main&status=failed&fromDate=${today_utc}&toDate=${today_utc}")"
echo "${dash_filtered_ok_body}" | grep -q '"hasData":true' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: dashboard branch+status+date filter should match smoke execution: ${dash_filtered_ok_body}" >&2
  exit 1
}
dash_no_branch_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/dashboard?repositoryId=${repo_id}&branch=nonexistent-smoke-branch")"
echo "${dash_no_branch_body}" | grep -q '"executionsCount":0' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: dashboard non-matching branch filter should return 0 executions: ${dash_no_branch_body}" >&2
  exit 1
}
dash_no_commit_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/dashboard?repositoryId=${repo_id}&commit=deadbeef00000000")"
echo "${dash_no_commit_body}" | grep -q '"executionsCount":0' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: dashboard non-matching commit filter should return 0 executions: ${dash_no_commit_body}" >&2
  exit 1
}
dash_cat_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/dashboard?repositoryId=${repo_id}&category=unit")"
echo "${dash_cat_body}" | grep -q '"generatedTests":' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: dashboard category filter response malformed: ${dash_cat_body}" >&2
  exit 1
}
dash_bad_date_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/dashboard?fromDate=not-a-date")"
if [[ "${dash_bad_date_code}" != "400" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 400 for invalid dashboard fromDate, got ${dash_bad_date_code}" >&2
  exit 1
fi
dash_inverted_date_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/dashboard?fromDate=2099-12-31&toDate=2099-01-01")"
if [[ "${dash_inverted_date_code}" != "400" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 400 for inverted dashboard date range, got ${dash_inverted_date_code}" >&2
  exit 1
fi
foreign_dash_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/dashboard")"
if [[ "${foreign_dash_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider dashboard access, got ${foreign_dash_code}" >&2
  exit 1
fi

# TEA-21: Reports and Notifications (Stories 9.1-9.3) + cross-org isolation
report_pdf_file="$(mktemp)"
report_pdf_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o "${report_pdf_file}" -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/report?format=pdf")"
if [[ "${report_pdf_code}" != "200" ]]; then
  rm -f "${report_pdf_file}" "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 200 from PDF report export, got ${report_pdf_code}" >&2
  exit 1
fi
head -c 8 "${report_pdf_file}" | grep -q '^%PDF-1.4' || {
  rm -f "${report_pdf_file}" "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: PDF report export missing %PDF-1.4 header" >&2
  exit 1
}
rm -f "${report_pdf_file}"

report_json_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/report?format=json")"
echo "${report_json_body}" | grep -q "${exec_id}" || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: JSON report export missing execution id ${exec_id}: ${report_json_body}" >&2
  exit 1
}
echo "${report_json_body}" | grep -q '"testResults":' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: JSON report export missing testResults: ${report_json_body}" >&2
  exit 1
}

report_csv_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/report?format=csv")"
echo "${report_csv_body}" | grep -q 'record_type,execution_id' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: CSV report export missing header row: ${report_csv_body}" >&2
  exit 1
}
echo "${report_csv_body}" | grep -q 'test_smoke' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: CSV report export missing test_smoke row: ${report_csv_body}" >&2
  exit 1
}

foreign_report_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/report?format=pdf")"
if [[ "${foreign_report_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider report export access, got ${foreign_report_code}" >&2
  exit 1
fi

invalid_report_format_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/report?format=xml")"
if [[ "${invalid_report_format_code}" != "400" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 400 for invalid report format, got ${invalid_report_format_code}" >&2
  exit 1
fi

smoke_utc_date="$(date -u +%Y-%m-%d)"
history_search_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/execution-history?q=smoke&status=failed&fromDate=${smoke_utc_date}&toDate=${smoke_utc_date}")"
echo "${history_search_body}" | grep -q "${exec_id}" || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: execution history search missing ${exec_id}: ${history_search_body}" >&2
  exit 1
}
foreign_history_search_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/execution-history")"
if [[ "${foreign_history_search_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider execution history search, got ${foreign_history_search_code}" >&2
  exit 1
fi

notif_list_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/notifications?eventType=execution_failed")"
echo "${notif_list_body}" | grep -q '"execution_failed"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: notifications log missing execution_failed notification: ${notif_list_body}" >&2
  exit 1
}

non_admin_notif_settings_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_2}" -o /dev/null -w '%{http_code}' \
  -X PUT -H 'Content-Type: application/json' \
  -d '{"emailOnFailedTests":false}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/notification-settings")"
if [[ "${non_admin_notif_settings_code}" != "403" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 403 for non-admin notification settings update, got ${non_admin_notif_settings_code}" >&2
  exit 1
fi

notif_settings_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  -X PUT -H 'Content-Type: application/json' \
  -d '{"emailOnFailedTests":true,"emailOnCriticalIssues":true,"prSummaries":true,"weeklyReport":true,"weeklyReportDay":5}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/notification-settings")"
echo "${notif_settings_body}" | grep -q '"weeklyReport":true' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: notification settings update missing weeklyReport:true: ${notif_settings_body}" >&2
  exit 1
}
echo "${notif_settings_body}" | grep -q '"weeklyReportDay":5' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: notification settings update missing weeklyReportDay:5: ${notif_settings_body}" >&2
  exit 1
}

personal_sub_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR_2}" \
  -X PUT -H 'Content-Type: application/json' \
  -d '{"emailOnFailedTests":true,"emailOnCriticalIssues":true,"weeklyReport":true}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/notification-settings/me")"
echo "${personal_sub_body}" | grep -q '"isCustom":true' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: personal notification subscription missing isCustom:true: ${personal_sub_body}" >&2
  exit 1
}

pr_summary_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"prNumber":77}' \
  "${WEB_URL%/}/api/v1/executions/${exec_id}/pr-summary")"
pr_summary_code="$(echo "${pr_summary_resp}" | tail -n 1)"
pr_summary_body="$(echo "${pr_summary_resp}" | sed '$d')"
if [[ "${pr_summary_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 from PR summary endpoint, got ${pr_summary_code}: ${pr_summary_body}" >&2
  exit 1
fi
echo "${pr_summary_body}" | grep -q 'PR #77' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: PR summary response missing PR #77: ${pr_summary_body}" >&2
  exit 1
}

notif_pr_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/notifications?eventType=pr_summary")"
echo "${notif_pr_body}" | grep -q '"pr_summary"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: notifications log missing pr_summary notification: ${notif_pr_body}" >&2
  exit 1
}

weekly_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"notify":true}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/quality-report/weekly")"
weekly_code="$(echo "${weekly_resp}" | tail -n 1)"
weekly_body="$(echo "${weekly_resp}" | sed '$d')"
if [[ "${weekly_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 generating weekly quality report, got ${weekly_code}: ${weekly_body}" >&2
  exit 1
fi
echo "${weekly_body}" | grep -q '"totalExecutions":' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: weekly quality report missing totalExecutions: ${weekly_body}" >&2
  exit 1
}

weekly_list_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/quality-reports/weekly")"
echo "${weekly_list_body}" | grep -q '"reports":\[' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: weekly quality reports list malformed: ${weekly_list_body}" >&2
  exit 1
}

notif_weekly_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/notifications?eventType=weekly_report")"
echo "${notif_weekly_body}" | grep -q '"weekly_report"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: notifications log missing weekly_report notification: ${notif_weekly_body}" >&2
  exit 1
}

foreign_weekly_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/quality-report/weekly")"
if [[ "${foreign_weekly_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider weekly quality report access, got ${foreign_weekly_code}" >&2
  exit 1
fi

# TEA-12: Org GitHub settings & PR status/check updates with optional PR comments (Story 2.4)
gh_settings_default="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/github/settings")"
echo "${gh_settings_default}" | grep -q '"prCommentsEnabled":false' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: default org GitHub settings should have prCommentsEnabled:false: ${gh_settings_default}" >&2
  exit 1
}

pr_check_off_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d '{"prNumber":42,"headSha":"abc1234def5678","branch":"develop","executionStatus":"completed","testsPassed":14,"testsFailed":0,"testsSkipped":1,"durationMs":1500}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/pr-checks")"
pr_check_off_code="$(echo "${pr_check_off_resp}" | tail -n 1)"
pr_check_off_body="$(echo "${pr_check_off_resp}" | sed '$d')"
if [[ "${pr_check_off_code}" != "201" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 201 from PR check publish, got ${pr_check_off_code}: ${pr_check_off_body}" >&2
  exit 1
fi
echo "${pr_check_off_body}" | grep -q '"conclusion":"success"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: PR check missing success conclusion: ${pr_check_off_body}" >&2
  exit 1
}
echo "${pr_check_off_body}" | grep -q '"commentDeliveryState":"disabled"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: PR check should disable comment when org setting is false: ${pr_check_off_body}" >&2
  exit 1
}

# Non-admin (qa_engineer) cannot update org GitHub settings
non_admin_gh_settings_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_2}" -o /dev/null -w '%{http_code}' \
  -X PATCH -H 'Content-Type: application/json' \
  -d '{"prCommentsEnabled":true}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/github/settings")"
if [[ "${non_admin_gh_settings_code}" != "403" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 403 for non-admin org GitHub settings update, got ${non_admin_gh_settings_code}" >&2
  exit 1
fi

# Admin enables PR comments
gh_settings_on="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  -X PATCH -H 'Content-Type: application/json' \
  -d '{"prCommentsEnabled":true,"checkName":"TesyPilot Smoke Gate"}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/github/settings")"
echo "${gh_settings_on}" | grep -q '"prCommentsEnabled":true' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: failed enabling PR comments: ${gh_settings_on}" >&2
  exit 1
}

pr_check_on_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  -X POST -H 'Content-Type: application/json' \
  -d '{"prNumber":43,"headSha":"def5678abc1234","branch":"develop","executionStatus":"failed","testsPassed":10,"testsFailed":2,"testsSkipped":0,"durationMs":2100,"coveragePercent":81.5}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/pr-checks")"
echo "${pr_check_on_body}" | grep -q '"conclusion":"failure"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: failing PR check missing failure conclusion: ${pr_check_on_body}" >&2
  exit 1
}
echo "${pr_check_on_body}" | grep -q '"commentEnabled":true' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: PR check missing commentEnabled:true: ${pr_check_on_body}" >&2
  exit 1
}
echo "${pr_check_on_body}" | grep -q 'TesyPilot Smoke Gate' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: PR check missing custom check name: ${pr_check_on_body}" >&2
  exit 1
}

# FR-048 / TEA-31: Verify dashboard reflects published PR status and repository quality trends
dash_with_pr_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/dashboard?repositoryId=${repo_id}")"
echo "${dash_with_pr_body}" | grep -q '"prNumber":43' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: dashboard latestPrStatus missing PR #43: ${dash_with_pr_body}" >&2
  exit 1
}
echo "${dash_with_pr_body}" | grep -q '"latestPrNumber":43' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: dashboard repositoryTrends missing latestPrNumber 43: ${dash_with_pr_body}" >&2
  exit 1
}
echo "${dash_with_pr_body}" | grep -q '"trendDirection":"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: dashboard repositoryTrends missing trendDirection: ${dash_with_pr_body}" >&2
  exit 1
}

foreign_pr_checks_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/pr-checks")"
if [[ "${foreign_pr_checks_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider PR checks access, got ${foreign_pr_checks_code}" >&2
  exit 1
fi

# TEA-22: Pipeline-triggered quality flow (Story 10.1, FR-046)
pipeline_pr_delivery_id="smoke-pr-pipeline-${smoke_nonce}"
pipeline_pr_payload="{\"action\":\"opened\",\"number\":88,\"repository\":{\"full_name\":\"${repo_full_name}\"},\"pull_request\":{\"number\":88,\"title\":\"Smoke PR quality pipeline\",\"head\":{\"ref\":\"develop\",\"sha\":\"face1234feed5678\"},\"user\":{\"login\":\"smoke\"},\"changed_files_list\":[\"src/smoke.controller.ts\"]}}"
pipeline_pr_sig="sha256=$(printf '%s' "${pipeline_pr_payload}" | openssl dgst -sha256 -hmac "${webhook_secret}" | awk '{print $NF}')"

pipeline_wh_resp="$(curl -sS --max-time 10 -w $'\n%{http_code}' \
  -X POST \
  -H 'Content-Type: application/json' \
  -H 'X-GitHub-Event: pull_request' \
  -H "X-GitHub-Delivery: ${pipeline_pr_delivery_id}" \
  -H "X-Hub-Signature-256: ${pipeline_pr_sig}" \
  --data-raw "${pipeline_pr_payload}" \
  "${WEB_URL%/}/api/v1/webhooks/github")"
pipeline_wh_code="$(echo "${pipeline_wh_resp}" | tail -n 1)"
pipeline_wh_body="$(echo "${pipeline_wh_resp}" | sed '$d')"
if [[ "${pipeline_wh_code}" != "200" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 200 from signed PR webhook pipeline trigger, got ${pipeline_wh_code}: ${pipeline_wh_body}" >&2
  exit 1
fi
echo "${pipeline_wh_body}" | grep -q '"pipelineRunId":"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: PR webhook response missing pipelineRunId: ${pipeline_wh_body}" >&2
  exit 1
}

pipeline_runs_body="$(curl -fsS --max-time 10 -b "${COOKIE_JAR}" \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/pipeline-runs")"
echo "${pipeline_runs_body}" | grep -q '"autoSavedTests":0' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: pipeline runs missing human review gate autoSavedTests:0: ${pipeline_runs_body}" >&2
  exit 1
}
echo "${pipeline_runs_body}" | grep -q '"autoAppliedRepairs":0' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: pipeline runs missing human review gate autoAppliedRepairs:0: ${pipeline_runs_body}" >&2
  exit 1
}

ci_trigger_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d "{\"repositoryId\":\"${repo_id}\",\"branch\":\"develop\",\"commitSha\":\"face1234feed5678\",\"prNumber\":89,\"changedFiles\":[\"src/smoke.controller.ts\"]}" \
  "${WEB_URL%/}/api/v1/ci/trigger")"
ci_trigger_code="$(echo "${ci_trigger_resp}" | tail -n 1)"
ci_trigger_body="$(echo "${ci_trigger_resp}" | sed '$d')"
if [[ "${ci_trigger_code}" != "202" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 202 from /api/v1/ci/trigger, got ${ci_trigger_code}: ${ci_trigger_body}" >&2
  exit 1
fi
for field in '"analysisId":"' '"regressionSelectionId":"' '"executionId":"' '"prCheckRunId":"'; do
  echo "${ci_trigger_body}" | grep -q "${field}" || {
    rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
    echo "FAIL: ci/trigger response missing ${field}: ${ci_trigger_body}" >&2
    exit 1
  }
done

# FR-046: Destructive security testing against production must be blocked
ci_blocked_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d "{\"repositoryId\":\"${repo_id}\",\"branch\":\"production\",\"environment\":\"production\",\"destructiveTestingRequested\":true}" \
  "${WEB_URL%/}/api/v1/ci/trigger")"
ci_blocked_code="$(echo "${ci_blocked_resp}" | tail -n 1)"
ci_blocked_body="$(echo "${ci_blocked_resp}" | sed '$d')"
if [[ "${ci_blocked_code}" != "202" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 202 from blocked production destructive ci/trigger, got ${ci_blocked_code}: ${ci_blocked_body}" >&2
  exit 1
fi
echo "${ci_blocked_body}" | grep -q '"status":"blocked"' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: destructive production ci/trigger was not blocked: ${ci_blocked_body}" >&2
  exit 1
}
echo "${ci_blocked_body}" | grep -q '"destructiveTestingBlocked":true' || {
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: blocked pipeline missing destructiveTestingBlocked:true: ${ci_blocked_body}" >&2
  exit 1
}

# Cross-org isolation on pipeline runs and ci/trigger
foreign_pipeline_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/repositories/${repo_id}/pipeline-runs")"
if [[ "${foreign_pipeline_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider pipeline runs access, got ${foreign_pipeline_code}" >&2
  exit 1
fi
foreign_ci_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -w '%{http_code}' \
  -X POST -H 'Content-Type: application/json' \
  -d "{\"repositoryId\":\"${repo_id}\",\"branch\":\"main\"}" \
  "${WEB_URL%/}/api/v1/ci/trigger")"
if [[ "${foreign_ci_code}" != "404" ]]; then
  rm -f "${COOKIE_JAR_2}" "${COOKIE_JAR_3}"
  echo "FAIL: expected 404 for outsider ci/trigger access, got ${foreign_ci_code}" >&2
  exit 1
fi

curl -sS --max-time 10 -b "${COOKIE_JAR_3}" -o /dev/null -X POST "${WEB_URL%/}/api/v1/auth/logout" || true
rm -f "${COOKIE_JAR_3}"

# Revoked invitation cannot be accepted
rev_inv_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"revoked-${smoke_nonce}@example.com\",\"role\":\"viewer\"}" \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/invitations")"
rev_inv_body="$(echo "${rev_inv_resp}" | sed '$d')"
rev_inv_id="$(echo "${rev_inv_body}" | sed -n 's/.*"invitationId":"\([^"]*\)".*/\1/p' | head -n 1)"
rev_inv_token="$(echo "${rev_inv_body}" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p' | head -n 1)"
revoke_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  -X DELETE "${WEB_URL%/}/api/v1/orgs/${org_id}/invitations/${rev_inv_id}")"
if [[ "${revoke_code}" != "200" ]]; then
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: expected 200 revoking invitation, got ${revoke_code}" >&2
  exit 1
fi
revoked_accept_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR_2}" -o /dev/null -w '%{http_code}' \
  -H 'Content-Type: application/json' \
  -d "{\"token\":\"${rev_inv_token}\"}" \
  "${WEB_URL%/}/api/v1/invitations/accept")"
if [[ "${revoked_accept_code}" != "403" && "${revoked_accept_code}" != "410" ]]; then
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: expected 403 or 410 accepting revoked invitation, got ${revoked_accept_code}" >&2
  exit 1
fi

# Enqueue and cancel a worker job
job_resp="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -H 'Content-Type: application/json' \
  -d '{"kind":"smoke-check","payload":{"suite":"smoke"}}' \
  "${WEB_URL%/}/api/v1/orgs/${org_id}/worker-jobs")"
job_code="$(echo "${job_resp}" | tail -n 1)"
job_body="$(echo "${job_resp}" | sed '$d')"
if [[ "${job_code}" != "202" ]]; then
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: expected 202 enqueueing worker job, got ${job_code}: ${job_body}" >&2
  exit 1
fi
job_id="$(echo "${job_body}" | sed -n 's/.*"jobId":"\([^"]*\)".*/\1/p' | head -n 1)"
cancel_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  -X POST "${WEB_URL%/}/api/v1/orgs/${org_id}/worker-jobs/${job_id}/cancel")"
if [[ "${cancel_code}" != "200" ]]; then
  rm -f "${COOKIE_JAR_2}"
  echo "FAIL: expected 200 cancelling worker job, got ${cancel_code}" >&2
  exit 1
fi

curl -sS --max-time 10 -b "${COOKIE_JAR_2}" -o /dev/null -X POST "${WEB_URL%/}/api/v1/auth/logout" || true
rm -f "${COOKIE_JAR_2}"

logout_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  -X POST "${WEB_URL%/}/api/v1/auth/logout")"
if [[ "${logout_code}" != "204" ]]; then
  echo "FAIL: expected 204 from logout, got ${logout_code}" >&2
  exit 1
fi

after_logout_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  "${WEB_URL%/}/api/v1/auth/session")"
if [[ "${after_logout_code}" != "401" ]]; then
  echo "FAIL: expected 401 from session after logout, got ${after_logout_code}" >&2
  exit 1
fi

bad_login_code="$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"${smoke_email}\",\"password\":\"WrongPassword1\"}" \
  "${WEB_URL%/}/api/v1/auth/login")"
if [[ "${bad_login_code}" != "401" ]]; then
  echo "FAIL: expected 401 for wrong password login, got ${bad_login_code}" >&2
  exit 1
fi

rm -f "${COOKIE_JAR}"
COOKIE_JAR="$(mktemp)"
login_resp="$(curl -sS --max-time 10 -c "${COOKIE_JAR}" -w $'\n%{http_code}' \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"${smoke_email}\",\"password\":\"${smoke_pass}\"}" \
  "${WEB_URL%/}/api/v1/auth/login")"
login_code="$(echo "${login_resp}" | tail -n 1)"
login_body="$(echo "${login_resp}" | sed '$d')"
if [[ "${login_code}" != "200" ]]; then
  echo "FAIL: expected 200 from login, got ${login_code}: ${login_body}" >&2
  exit 1
fi
echo "${login_body}" | grep -q '"sessionToken":"' || {
  echo "FAIL: login response missing sessionToken: ${login_body}" >&2
  exit 1
}

final_logout_code="$(curl -sS --max-time 10 -b "${COOKIE_JAR}" -o /dev/null -w '%{http_code}' \
  -X POST "${WEB_URL%/}/api/v1/auth/logout")"
if [[ "${final_logout_code}" != "204" ]]; then
  echo "FAIL: expected 204 from final logout, got ${final_logout_code}" >&2
  exit 1
fi

echo "Checking SPA routes at ${WEB_URL}..."
for route in \
  /login \
  /register \
  /design-system \
  /dashboard \
  /organizations \
  /repositories \
  /analysis \
  /analysis/graph \
  /test-generation \
  /test-execution \
  /bug-detection \
  /issues \
  /regression \
  /api-testing \
  /e2e-testing \
  /coverage \
  /test-repair \
  /performance \
  /security \
  /reports; do
  route_resp="$(curl -sS --max-time 10 -w $'\n%{http_code}' "${WEB_URL%/}${route}")"
  route_code="$(echo "${route_resp}" | tail -n 1)"
  route_body="$(echo "${route_resp}" | sed '$d')"
  if [[ "${route_code}" != "200" ]]; then
    echo "FAIL: expected 200 from ${route}, got ${route_code}" >&2
    exit 1
  fi
  echo "${route_body}" | grep -q 'TesyPilot AI' || {
    echo "FAIL: route ${route} HTML missing 'TesyPilot AI'" >&2
    exit 1
  }
done

echo "Checking web root at ${WEB_URL}/..."
web_html="$(curl -fsS --max-time 10 "${WEB_URL%/}/")"
echo "${web_html}" | grep -q 'TesyPilot AI' || {
  echo "FAIL: web root HTML missing 'TesyPilot AI'" >&2
  exit 1
}

script_src="$(echo "${web_html}" | sed -n 's/.*<script[^>]*src="\([^"]*\)".*/\1/p' | head -n 1)"
if [[ -z "${script_src}" ]]; then
  echo "FAIL: web root HTML missing script bundle tag" >&2
  exit 1
fi
if [[ "${script_src}" == /* ]]; then
  asset_url="${WEB_URL%/}${script_src}"
else
  asset_url="${WEB_URL%/}/${script_src}"
fi
echo "Checking web JS bundle at ${asset_url}..."
curl -fsS --max-time 10 -o /dev/null "${asset_url}" || {
  echo "FAIL: web JS bundle not reachable at ${asset_url}" >&2
  exit 1
}

echo "PASS: TesyPilot AI smoke checks succeeded."
