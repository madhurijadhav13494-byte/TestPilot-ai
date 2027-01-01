# Platform API Load Testing (T120)

This directory contains load tests for the TeatPilot AI platform API.

## Included Runners

1. **`load-test.mjs`** — Zero-dependency Node.js concurrent HTTP load runner (works anywhere Node 20+ is installed).
2. **`platform-api.k6.js`** — [k6](https://k6.io/) ramping-VU load test script with endpoint-level latency trends and SLA thresholds.

## Endpoints Exercised

- `GET /api/v1/health` (expected `200`, security header presence check)
- `GET /api/v1/health/database` (expected `200`)
- `GET /api/v1/health/nfr` (expected `200`, `NFR-003` check)
- `GET /api/v1/rbac/roles` (expected `200`, tenant isolation check)
- `GET /api/v1/metrics` (expected `200`)
- `POST /api/v1/metrics/dashboard-timing` (expected `202`, NFR-006 SLA ingestion)

## Default Thresholds

| Metric | Threshold |
| --- | --- |
| Error rate | `<= 1%` (`0.01`) |
| Overall p95 latency | `<= 500 ms` |
| Overall p99 latency (k6) | `<= 1200 ms` |
| Health / RBAC p95 (k6) | `<= 300 ms` |

## Running with Node.js

```bash
# Dry-run configuration check (no server required)
node apps/e2e/load/load-test.mjs --dry-run --json

# Live load test against a running API instance
node apps/e2e/load/load-test.mjs \
  --url "${AIDLC_URL_API}" \
  --vus 15 \
  --requests 300 \
  --p95-threshold-ms 500 \
  --error-rate-threshold 0.01
```

## Running with k6

```bash
k6 run \
  -e BASE_URL="${AIDLC_URL_API}" \
  -e VUS=20 \
  -e DURATION=60s \
  apps/e2e/load/platform-api.k6.js
```
