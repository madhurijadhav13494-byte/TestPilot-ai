/* global __ENV */
import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

/**
 * k6 Load Test for the TeatPilot AI platform API (T120).
 *
 * Usage:
 *   k6 run -e BASE_URL=http://127.0.0.1:3000 apps/e2e/load/platform-api.k6.js
 *   k6 run -e BASE_URL=https://staging.example.com -e VUS=25 -e DURATION=60s apps/e2e/load/platform-api.k6.js
 */
const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const VUS = Number(__ENV.VUS || 10);
const DURATION = __ENV.DURATION || '30s';

const errorRate = new Rate('platform_api_errors');
const healthLatency = new Trend('health_endpoint_latency_ms', true);
const nfrLatency = new Trend('nfr_endpoint_latency_ms', true);
const rbacLatency = new Trend('rbac_roles_latency_ms', true);

export const options = {
  scenarios: {
    platform_smoke_load: {
      executor: 'ramping-vus',
      startVUs: 1,
      stages: [
        { duration: '10s', target: VUS },
        { duration: DURATION, target: VUS },
        { duration: '5s', target: 0 },
      ],
      gracefulRampDown: '5s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    platform_api_errors: ['rate<0.01'],
    http_req_duration: ['p(95)<500', 'p(99)<1200'],
    health_endpoint_latency_ms: ['p(95)<300'],
    nfr_endpoint_latency_ms: ['p(95)<500'],
    rbac_roles_latency_ms: ['p(95)<300'],
  },
};

export default function () {
  group('Health & Readiness Probes', () => {
    const res = http.get(`${BASE_URL}/api/v1/health`, {
      tags: { endpoint: 'health' },
    });
    healthLatency.add(res.timings.duration);
    const ok = check(res, {
      'health returns 200': (r) => r.status === 200,
      'health reports ok': (r) => {
        try {
          return JSON.parse(r.body).status === 'ok';
        } catch {
          return false;
        }
      },
      'health sets security headers': (r) =>
        Boolean(r.headers['X-Content-Type-Options'] && r.headers['Strict-Transport-Security']),
    });
    errorRate.add(!ok);
  });

  group('NFR Compliance & Metrics', () => {
    const nfrRes = http.get(`${BASE_URL}/api/v1/health/nfr`, {
      tags: { endpoint: 'nfr' },
    });
    nfrLatency.add(nfrRes.timings.duration);
    const nfrOk = check(nfrRes, {
      'nfr returns 200': (r) => r.status === 200,
      'nfr contains NFR-003': (r) => String(r.body).includes('NFR-003'),
    });
    errorRate.add(!nfrOk);

    const metricsRes = http.get(`${BASE_URL}/api/v1/metrics`, {
      tags: { endpoint: 'metrics' },
    });
    const metricsOk = check(metricsRes, {
      'metrics returns 200': (r) => r.status === 200,
    });
    errorRate.add(!metricsOk);
  });

  group('RBAC Metadata', () => {
    const res = http.get(`${BASE_URL}/api/v1/rbac/roles`, {
      tags: { endpoint: 'rbac_roles' },
    });
    rbacLatency.add(res.timings.duration);
    const ok = check(res, {
      'rbac roles returns 200': (r) => r.status === 200,
      'rbac enforces tenant isolation': (r) => String(r.body).includes('"tenantIsolationEnforced":true'),
    });
    errorRate.add(!ok);
  });

  group('Dashboard Timing Telemetry (NFR-006)', () => {
    const res = http.post(
      `${BASE_URL}/api/v1/metrics/dashboard-timing`,
      JSON.stringify({ loadTimeMs: 145, route: '/dashboard' }),
      {
        headers: { 'Content-Type': 'application/json' },
        tags: { endpoint: 'dashboard_timing' },
      },
    );
    const ok = check(res, {
      'dashboard timing accepted (202)': (r) => r.status === 202,
    });
    errorRate.add(!ok);
  });

  sleep(0.2);
}
