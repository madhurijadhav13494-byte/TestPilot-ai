import { BadRequestException } from '@nestjs/common';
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

  it('tracks NFR-005 webhook ack SLA, NFR-006 dashboard p95 SLA, and NFR-007 99.5% availability', () => {
    const metrics = new MetricsService();
    const controller = new MonitoringController(metrics);
    const alertHook = vi.fn();
    metrics.registerAlertHook(alertHook);

    // NFR-005: webhook ack SLA (<= 5000ms)
    metrics.recordWebhookAck(45);
    metrics.recordWebhookAck(120);
    expect(metrics.getWebhookSla()).toMatchObject({
      requirement: 'NFR-005',
      slaTargetMs: 5000,
      asyncProcessing: true,
      totalDeliveries: 2,
      withinSlaCount: 2,
      violations: 0,
      status: 'ok',
    });

    metrics.recordWebhookAck(5400);
    expect(metrics.getWebhookSla()).toMatchObject({
      totalDeliveries: 3,
      withinSlaCount: 2,
      violations: 1,
      status: 'degraded',
    });
    expect(alertHook).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'webhook_ack_sla_breach' }),
    );

    // NFR-006: dashboard load p95 SLA (<= 3000ms)
    metrics.recordHttpRequest({
      method: 'GET',
      route: '/api/v1/orgs/:id/dashboard',
      statusCode: 200,
      durationMs: 180,
    });
    const timingRes = controller.recordDashboardTiming({ loadTimeMs: 420, route: '/dashboard' });
    expect(timingRes).toMatchObject({
      requirement: 'NFR-006',
      targetP95Ms: 3000,
      samples: 2,
      withinSla: true,
      status: 'ok',
    });
    expect(() => controller.recordDashboardTiming({ loadTimeMs: -1 })).toThrow(
      BadRequestException,
    );

    // NFR-007: 99.5% monthly availability target with 216m error budget
    for (let i = 0; i < 199; i += 1) {
      metrics.recordAvailabilityCheck(true);
    }
    metrics.recordAvailabilityCheck(false);
    expect(metrics.getAvailabilitySla()).toMatchObject({
      requirement: 'NFR-007',
      targetPercent: 99.5,
      monthlyErrorBudgetMinutes: 216,
      totalChecks: 200,
      successfulChecks: 199,
      failedChecks: 1,
      availabilityPercent: 99.5,
      meetsTarget: true,
      status: 'ok',
    });

    // Existing DB totals supersede lower in-memory counts
    const dbBacked = metrics.getAvailabilitySla({ total: 1000, successful: 990 });
    expect(dbBacked.availabilityPercent).toBe(99);
    expect(dbBacked.meetsTarget).toBe(false);
    expect(dbBacked.status).toBe('degraded');

    const prom = controller.getPrometheusMetrics();
    expect(prom).toContain('teatpilot_webhook_ack_sla_target_ms 5000');
    expect(prom).toContain('teatpilot_dashboard_load_sla_target_ms 3000');
    expect(prom).toContain('teatpilot_availability_target_percent 99.5');
  });

  it('records structured execution and AI action telemetry with 90-day retention (NFR-010)', () => {
    const metrics = new MetricsService();
    const controller = new MonitoringController(metrics);

    const execEvent = metrics.recordTelemetryEvent({
      eventType: 'execution',
      action: 'execution.queued',
      organizationId: '11111111-1111-4111-8111-111111111111',
      resourceId: 'exec-1',
      status: 'queued',
      durationMs: 12,
      metadata: { apiKey: 'secret-value', framework: 'pytest' },
    });
    const aiEvent = metrics.recordTelemetryEvent({
      eventType: 'ai_action',
      action: 'generation.generate_tests',
      organizationId: '11111111-1111-4111-8111-111111111111',
      resourceId: 'gen-1',
      status: 'completed',
      durationMs: 240,
      metadata: { generatedCount: 6 },
    });

    expect(execEvent.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(execEvent.spanId).toMatch(/^[0-9a-f]{16}$/);
    expect(execEvent.retentionDays).toBeGreaterThanOrEqual(90);
    expect(execEvent.metadata).toEqual({ apiKey: REDACTED_VALUE, framework: 'pytest' });
    expect(aiEvent.retentionDays).toBeGreaterThanOrEqual(90);

    const allTelemetry = controller.getTelemetry();
    expect(allTelemetry).toMatchObject({
      status: 'ok',
      requirement: 'NFR-010',
      retentionDays: 90,
      minRetentionDays: 90,
      executionEventsCount: 1,
      aiActionEventsCount: 1,
    });
    expect(allTelemetry.events).toHaveLength(2);

    const aiOnly = controller.getTelemetry('ai_action', '10');
    expect(aiOnly.events).toHaveLength(1);
    expect(aiOnly.events[0].eventType).toBe('ai_action');

    expect(() => controller.getTelemetry('invalid')).toThrow(BadRequestException);
    expect(() => controller.getTelemetry(undefined, '0')).toThrow(BadRequestException);

    const prom = controller.getPrometheusMetrics();
    expect(prom).toContain('teatpilot_execution_events_total 1');
    expect(prom).toContain('teatpilot_ai_action_events_total 1');
    expect(prom).toContain('teatpilot_telemetry_retention_days 90');
  });
});
