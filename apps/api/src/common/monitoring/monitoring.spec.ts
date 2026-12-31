import { REDACTED_VALUE } from '../config/secrets';
import { MetricsService } from './metrics.service';
import { MonitoringController } from './monitoring.controller';

describe('MetricsService & MonitoringController', () => {
  it('records HTTP requests, status classes, route percentiles, and Prometheus output', () => {
    const metrics = new MetricsService();
    const controller = new MonitoringController(metrics);

    metrics.recordHttpRequest({ method: 'GET', route: '/api/v1/health', statusCode: 200, durationMs: 12 });
    metrics.recordHttpRequest({ method: 'GET', route: '/api/v1/health', statusCode: 200, durationMs: 24 });
    metrics.recordHttpRequest({ method: 'POST', route: '/api/v1/auth/login', statusCode: 401, durationMs: 35 });
    metrics.recordHttpRequest({ method: 'GET', route: '/api/v1/boom', statusCode: 500, durationMs: 90 });

    const snapshot = controller.getMetrics();
    expect(snapshot.http.totalRequests).toBe(4);
    expect(snapshot.http.totalErrors).toBe(1);
    expect(snapshot.http.errorRatePercent).toBe(25);
    expect(snapshot.http.byMethod).toEqual({ GET: 3, POST: 1 });
    expect(snapshot.http.byStatusClass).toEqual({
      '2xx': 2,
      '3xx': 0,
      '4xx': 1,
      '5xx': 1,
    });
    expect(snapshot.http.routes[0]).toMatchObject({
      route: 'GET /api/v1/health',
      count: 2,
      errors: 0,
      avgDurationMs: 18,
    });

    const prom = controller.getPrometheusMetrics();
    expect(prom).toContain('teatpilot_http_requests_total 4');
    expect(prom).toContain('teatpilot_http_errors_total 1');
    expect(prom).toContain('teatpilot_process_memory_bytes{type="rss"}');
  });

  it('triggers registered alerting hooks on consecutive dependency failures and redacts alert metadata', () => {
    const metrics = new MetricsService();
    const hook = vi.fn();
    const unsubscribe = metrics.registerAlertHook(hook);

    metrics.recordDependencyCheck('cache', 'error', 200, 'ECONNREFUSED');
    metrics.recordDependencyCheck('cache', 'error', 210, 'ECONNREFUSED');
    expect(hook).not.toHaveBeenCalled();

    metrics.recordDependencyCheck('cache', 'error', 220, 'ECONNREFUSED');
    expect(hook).toHaveBeenCalledTimes(1);
    expect(hook).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'dependency_unhealthy_cache',
        severity: 'critical',
        source: 'health',
      }),
    );

    metrics.recordDependencyCheck('cache', 'ok', 4);
    expect(metrics.getSnapshot().dependencies.cache.consecutiveFailures).toBe(0);

    const emitted = metrics.emitAlert({
      name: 'secret_check',
      severity: 'warning',
      source: 'test',
      message: 'Testing redaction',
      metadata: { token: 'secret-token-value', component: 'api' },
    });
    expect(emitted.metadata).toEqual({ token: REDACTED_VALUE, component: 'api' });

    unsubscribe();
    metrics.emitAlert({
      name: 'after_unsubscribe',
      severity: 'warning',
      source: 'test',
      message: 'Should not reach unsubscribed hook',
    });
    expect(hook).toHaveBeenCalledTimes(2);
  });
});
