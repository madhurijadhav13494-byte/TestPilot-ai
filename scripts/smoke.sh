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

echo "Checking web health at ${WEB_URL}/health..."
web_health="$(curl -fsS --max-time 10 "${WEB_URL%/}/health")"
echo "${web_health}" | grep -q '"status":"ok"' || {
  echo "FAIL: web health payload unexpected: ${web_health}" >&2
  exit 1
}

echo "Checking web root at ${WEB_URL}/..."
web_html="$(curl -fsS --max-time 10 "${WEB_URL%/}/")"
echo "${web_html}" | grep -q 'TeatPilot AI' || {
  echo "FAIL: web root HTML missing 'TeatPilot AI'" >&2
  exit 1
}

echo "PASS: TeatPilot AI smoke checks succeeded."
