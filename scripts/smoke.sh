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
