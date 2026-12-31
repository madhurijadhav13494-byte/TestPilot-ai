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
  /dashboard \
  /organizations \
  /repositories \
  /analysis \
  /test-generation \
  /test-execution \
  /bug-detection \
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
