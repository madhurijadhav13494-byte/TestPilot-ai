import { randomBytes, randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../config/env.schema';
import { redactValue } from '../config/secrets';
import { StructuredLoggerService } from '../logging';
import type {
  AlertEvent,
  AlertHook,
  AlertInput,
  AvailabilitySlaSnapshot,
  DashboardSlaSnapshot,
  DependencyMetricSnapshot,
  HttpMetricInput,
  MetricsSnapshot,
  MonitoringSummaryPayload,
  ObservabilityStatus,
  RouteMetricSnapshot,
  SlaSnapshot,
  TelemetryEventInput,
  TelemetryEventRecord,
  TelemetryEventType,
  TelemetryResponse,
  WebhookSlaSnapshot,
} from './monitoring.types';

const MAX_RECENT_ALERTS = 50;
const MAX_RECENT_TELEMETRY = 100;
const MAX_DURATION_SAMPLES = 200;
const DEPENDENCY_ALERT_THRESHOLD = 3;

export const MIN_TELEMETRY_RETENTION_DAYS = 90;
export const WEBHOOK_ACK_SLA_MS = 5000;
export const DASHBOARD_LOAD_SLA_P95_MS = 3000;
export const MONTHLY_AVAILABILITY_TARGET_PERCENT = 99.5;
export const AVAILABILITY_WINDOW_DAYS = 30;
export const MONTHLY_ERROR_BUDGET_MINUTES =
  AVAILABILITY_WINDOW_DAYS * 24 * 60 * ((100 - MONTHLY_AVAILABILITY_TARGET_PERCENT) / 100);

interface RouteAccumulator {
  count: number;
  errors: number;
  sumDurationMs: number;
  minDurationMs: number;
  maxDurationMs: number;
  samples: number[];
}

function calculatePercentile(values: number[], percentile: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((percentile / 100) * sorted.length) - 1);
  return Math.round(sorted[index] * 100) / 100;
}

@Injectable()
export class MetricsService {
  private readonly startedAtMs = Date.now();
  private readonly startedAtIso = new Date(this.startedAtMs).toISOString();

  private totalRequests = 0;
  private totalErrors = 0;
  private readonly byMethod = new Map<string, number>();
  private readonly byStatusClass: MetricsSnapshot['http']['byStatusClass'] = {
    '2xx': 0,
    '3xx': 0,
    '4xx': 0,
    '5xx': 0,
  };
  private readonly routes = new Map<string, RouteAccumulator>();
  private readonly dependencies = new Map<string, DependencyMetricSnapshot>();

  private webhookTotalDeliveries = 0;
  private webhookWithinSla = 0;
  private webhookViolations = 0;
  private webhookSumMs = 0;
  private webhookMaxMs = 0;
  private readonly webhookSamples: number[] = [];

  private dashboardTotalSamples = 0;
  private dashboardSumMs = 0;
  private dashboardMaxMs = 0;
  private readonly dashboardSamples: number[] = [];

  private availabilityChecks = 0;
  private availabilitySuccesses = 0;
  private availabilityFailures = 0;

  private executionEventsTotal = 0;
  private executionErrorsTotal = 0;
  private aiActionEventsTotal = 0;
  private aiActionErrorsTotal = 0;
  private readonly recentTelemetry: TelemetryEventRecord[] = [];

  private readonly alertHooks = new Set<AlertHook>();
  private readonly recentAlerts: AlertEvent[] = [];
  private totalAlertsEmitted = 0;

  constructor(
    @Optional() private readonly logger?: StructuredLoggerService,
    @Optional() private readonly config?: ConfigService<EnvConfig, true>,
  ) {
    this.registerAlertHook((event) => {
      const level = event.severity === 'critical' ? 'error' : 'warn';
      this.logger?.emit(level, `[ALERT:${event.name}] ${event.message}`, {
        context: 'Alerting',
        meta: {
          alertId: event.id,
          severity: event.severity,
          source: event.source,
          ...(event.metadata ?? {}),
        },
      });
    });

    const webhookUrl = this.config?.get('ALERT_WEBHOOK_URL', { infer: true });
    if (webhookUrl) {
      this.registerAlertHook(async (event) => {
        try {
          await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(event),
            signal: AbortSignal.timeout(3000),
          });
        } catch (err) {
          this.logger?.emit('warn', 'Failed to deliver alert webhook notification', {
            context: 'Alerting',
            meta: {
              alertId: event.id,
              error: err instanceof Error ? err.message : String(err),
            },
          });
        }
      });
    }
  }

  registerAlertHook(hook: AlertHook): () => void {
    this.alertHooks.add(hook);
    return () => {
      this.alertHooks.delete(hook);
    };
  }

  emitAlert(input: AlertInput): AlertEvent {
    const event: AlertEvent = {
      id: randomUUID(),
      name: input.name,
      severity: input.severity,
      message: input.message,
      source: input.source,
      timestamp: new Date().toISOString(),
      metadata: input.metadata
        ? (redactValue(input.metadata) as Record<string, unknown>)
        : undefined,
    };

    this.totalAlertsEmitted += 1;
    this.recentAlerts.unshift(event);
    if (this.recentAlerts.length > MAX_RECENT_ALERTS) {
      this.recentAlerts.length = MAX_RECENT_ALERTS;
    }

    for (const hook of this.alertHooks) {
      try {
        const maybePromise = hook(event);
        if (maybePromise && typeof (maybePromise as Promise<void>).catch === 'function') {
          void (maybePromise as Promise<void>).catch((err: unknown) => {
            this.logger?.emit('warn', 'Alert hook rejected', {
              context: 'Alerting',
              meta: { error: err instanceof Error ? err.message : String(err) },
            });
          });
        }
      } catch (err) {
        this.logger?.emit('warn', 'Alert hook threw synchronously', {
          context: 'Alerting',
          meta: { error: err instanceof Error ? err.message : String(err) },
        });
      }
    }

    return event;
  }

  recordHttpRequest(input: HttpMetricInput): void {
    const method = input.method.toUpperCase();
    const durationMs = Number.isFinite(input.durationMs) && input.durationMs >= 0 ? input.durationMs : 0;

    this.totalRequests += 1;
    this.byMethod.set(method, (this.byMethod.get(method) ?? 0) + 1);

    if (input.statusCode >= 500) {
      this.byStatusClass['5xx'] += 1;
      this.totalErrors += 1;
    } else if (input.statusCode >= 400) {
      this.byStatusClass['4xx'] += 1;
    } else if (input.statusCode >= 300) {
      this.byStatusClass['3xx'] += 1;
    } else if (input.statusCode >= 200) {
      this.byStatusClass['2xx'] += 1;
    }

    const key = `${method} ${input.route}`;
    let acc = this.routes.get(key);
    if (!acc) {
      acc = {
        count: 0,
        errors: 0,
        sumDurationMs: 0,
        minDurationMs: durationMs,
        maxDurationMs: durationMs,
        samples: [],
      };
      this.routes.set(key, acc);
    }

    acc.count += 1;
    if (input.statusCode >= 500) {
      acc.errors += 1;
    }
    acc.sumDurationMs += durationMs;
    acc.minDurationMs = Math.min(acc.minDurationMs, durationMs);
    acc.maxDurationMs = Math.max(acc.maxDurationMs, durationMs);
    acc.samples.push(durationMs);
    if (acc.samples.length > MAX_DURATION_SAMPLES) {
      acc.samples.shift();
    }

    if (method === 'GET' && /\/dashboard(?:\/|$)/.test(input.route)) {
      this.recordDashboardLoad(durationMs);
    }
  }

  recordWebhookAck(latencyMs: number): void {
    const safeMs = Number.isFinite(latencyMs) && latencyMs >= 0 ? Math.round(latencyMs * 100) / 100 : 0;
    this.webhookTotalDeliveries += 1;
    this.webhookSumMs += safeMs;
    this.webhookMaxMs = Math.max(this.webhookMaxMs, safeMs);
    this.webhookSamples.push(safeMs);
    if (this.webhookSamples.length > MAX_DURATION_SAMPLES) {
      this.webhookSamples.shift();
    }

    if (safeMs <= WEBHOOK_ACK_SLA_MS) {
      this.webhookWithinSla += 1;
    } else {
      this.webhookViolations += 1;
      this.emitAlert({
        name: 'webhook_ack_sla_breach',
        severity: 'warning',
        source: 'webhook',
        message: `Webhook acknowledgment (${safeMs}ms) exceeded ${WEBHOOK_ACK_SLA_MS}ms SLA (NFR-005)`,
        metadata: { latencyMs: safeMs, slaTargetMs: WEBHOOK_ACK_SLA_MS },
      });
    }
  }

  recordDashboardLoad(loadMs: number): void {
    const safeMs = Number.isFinite(loadMs) && loadMs >= 0 ? Math.round(loadMs * 100) / 100 : 0;
    this.dashboardTotalSamples += 1;
    this.dashboardSumMs += safeMs;
    this.dashboardMaxMs = Math.max(this.dashboardMaxMs, safeMs);
    this.dashboardSamples.push(safeMs);
    if (this.dashboardSamples.length > MAX_DURATION_SAMPLES) {
      this.dashboardSamples.shift();
    }

    const p95 = calculatePercentile(this.dashboardSamples, 95);
    if (this.dashboardSamples.length >= 5 && p95 > DASHBOARD_LOAD_SLA_P95_MS) {
      this.emitAlert({
        name: 'dashboard_p95_sla_breach',
        severity: 'warning',
        source: 'dashboard',
        message: `Dashboard p95 load time (${p95}ms) exceeded ${DASHBOARD_LOAD_SLA_P95_MS}ms SLA (NFR-006)`,
        metadata: { p95LoadMs: p95, targetP95Ms: DASHBOARD_LOAD_SLA_P95_MS },
      });
    }
  }

  recordAvailabilityCheck(healthy: boolean): void {
    this.availabilityChecks += 1;
    if (healthy) {
      this.availabilitySuccesses += 1;
    } else {
      this.availabilityFailures += 1;
    }
  }

  getWebhookSla(): WebhookSlaSnapshot {
    const p95AckMs = calculatePercentile(this.webhookSamples, 95);
    const avgAckMs =
      this.webhookTotalDeliveries === 0
        ? 0
        : Math.round((this.webhookSumMs / this.webhookTotalDeliveries) * 100) / 100;
    return {
      requirement: 'NFR-005',
      slaTargetMs: WEBHOOK_ACK_SLA_MS,
      asyncProcessing: true,
      totalDeliveries: this.webhookTotalDeliveries,
      withinSlaCount: this.webhookWithinSla,
      violations: this.webhookViolations,
      avgAckMs,
      p95AckMs,
      maxAckMs: Math.round(this.webhookMaxMs * 100) / 100,
      status: this.webhookViolations === 0 && p95AckMs <= WEBHOOK_ACK_SLA_MS ? 'ok' : 'degraded',
    };
  }

  getDashboardSla(): DashboardSlaSnapshot {
    const p95LoadMs = calculatePercentile(this.dashboardSamples, 95);
    const avgLoadMs =
      this.dashboardTotalSamples === 0
        ? 0
        : Math.round((this.dashboardSumMs / this.dashboardTotalSamples) * 100) / 100;
    const withinSla = this.dashboardTotalSamples === 0 || p95LoadMs <= DASHBOARD_LOAD_SLA_P95_MS;
    return {
      requirement: 'NFR-006',
      targetP95Ms: DASHBOARD_LOAD_SLA_P95_MS,
      samples: this.dashboardTotalSamples,
      avgLoadMs,
      p95LoadMs,
      maxLoadMs: Math.round(this.dashboardMaxMs * 100) / 100,
      withinSla,
      status: withinSla ? 'ok' : 'degraded',
    };
  }

  getAvailabilitySla(dbTotals?: { total: number; successful: number }): AvailabilitySlaSnapshot {
    const totalChecks = (dbTotals?.total ?? 0) > this.availabilityChecks
      ? dbTotals!.total
      : this.availabilityChecks;
    const successfulChecks = (dbTotals?.total ?? 0) > this.availabilityChecks
      ? dbTotals!.successful
      : this.availabilitySuccesses;
    const failedChecks = Math.max(0, totalChecks - successfulChecks);

    const availabilityPercent =
      totalChecks === 0
        ? 100
        : Math.round((successfulChecks / totalChecks) * 10_000) / 100;
    const httpAvailabilityPercent =
      this.totalRequests === 0
        ? 100
        : Math.round(((this.totalRequests - this.totalErrors) / this.totalRequests) * 10_000) / 100;

    const allowedFailureFraction = (100 - MONTHLY_AVAILABILITY_TARGET_PERCENT) / 100;
    const actualFailureFraction = Math.max(0, (100 - availabilityPercent) / 100);
    const errorBudgetUsedPercent = Math.min(
      100,
      Math.round((actualFailureFraction / allowedFailureFraction) * 10_000) / 100,
    );
    const errorBudgetRemainingPercent = Math.max(
      0,
      Math.round((100 - errorBudgetUsedPercent) * 100) / 100,
    );
    const meetsTarget = availabilityPercent >= MONTHLY_AVAILABILITY_TARGET_PERCENT;

    return {
      requirement: 'NFR-007',
      targetPercent: MONTHLY_AVAILABILITY_TARGET_PERCENT,
      windowDays: AVAILABILITY_WINDOW_DAYS,
      monthlyErrorBudgetMinutes: MONTHLY_ERROR_BUDGET_MINUTES,
      totalChecks,
      successfulChecks,
      failedChecks,
      availabilityPercent,
      httpAvailabilityPercent,
      errorBudgetUsedPercent,
      errorBudgetRemainingPercent,
      meetsTarget,
      status: meetsTarget ? 'ok' : 'degraded',
    };
  }

  getTelemetryRetentionDays(): number {
    return this.config?.get('TELEMETRY_RETENTION_DAYS', { infer: true }) ?? MIN_TELEMETRY_RETENTION_DAYS;
  }

  recordTelemetryEvent(input: TelemetryEventInput): TelemetryEventRecord {
    const retentionDays = this.getTelemetryRetentionDays();
    const now = new Date();
    const retentionUntil = new Date(now.getTime() + retentionDays * 86_400_000).toISOString();
    const traceId =
      input.traceId && input.traceId.trim().length > 0
        ? input.traceId.trim()
        : randomBytes(16).toString('hex');
    const spanId = randomBytes(8).toString('hex');
    const status = input.status ?? 'ok';
    const durationMs =
      typeof input.durationMs === 'number' && Number.isFinite(input.durationMs) && input.durationMs >= 0
        ? Math.round(input.durationMs * 100) / 100
        : 0;
    const isError = status === 'error' || status === 'failed' || status === 'timeout';

    if (input.eventType === 'execution') {
      this.executionEventsTotal += 1;
      if (isError) this.executionErrorsTotal += 1;
    } else {
      this.aiActionEventsTotal += 1;
      if (isError) this.aiActionErrorsTotal += 1;
    }

    const sanitizedMeta = input.metadata
      ? (redactValue(input.metadata) as Record<string, unknown>)
      : {};

    const record: TelemetryEventRecord = {
      id: randomUUID(),
      traceId,
      spanId,
      ...(input.parentSpanId ? { parentSpanId: input.parentSpanId } : {}),
      eventType: input.eventType,
      action: input.action,
      service: 'api',
      organizationId: input.organizationId ?? null,
      actorUserId: input.actorUserId ?? null,
      resourceId: input.resourceId ?? null,
      status,
      durationMs,
      metadata: sanitizedMeta,
      retentionDays,
      retentionUntil,
      createdAt: now.toISOString(),
    };

    this.recentTelemetry.unshift(record);
    if (this.recentTelemetry.length > MAX_RECENT_TELEMETRY) {
      this.recentTelemetry.length = MAX_RECENT_TELEMETRY;
    }

    this.logger?.emit(isError ? 'warn' : 'info', `[${input.eventType}] ${input.action} (${status})`, {
      context: input.eventType === 'execution' ? 'ExecutionTelemetry' : 'AiActionTelemetry',
      traceId,
      spanId,
      meta: {
        eventType: input.eventType,
        action: input.action,
        organizationId: record.organizationId,
        resourceId: record.resourceId,
        status,
        durationMs,
        retentionDays,
        ...sanitizedMeta,
      },
    });

    return record;
  }

  getObservabilityStatus(dbTotals?: {
    executionCount: number;
    aiActionCount: number;
  }): ObservabilityStatus {
    const retentionDays = this.getTelemetryRetentionDays();
    const executionEventsCount = Math.max(this.executionEventsTotal, dbTotals?.executionCount ?? 0);
    const aiActionEventsCount = Math.max(this.aiActionEventsTotal, dbTotals?.aiActionCount ?? 0);
    const meetsTarget = retentionDays >= MIN_TELEMETRY_RETENTION_DAYS;

    return {
      requirement: 'NFR-010',
      structuredLogging: true,
      metricsEnabled: true,
      tracingEnabled: true,
      coversExecutions: true,
      coversAiActions: true,
      retentionDays,
      minRetentionDays: MIN_TELEMETRY_RETENTION_DAYS,
      executionEventsCount,
      aiActionEventsCount,
      meetsTarget,
      status: meetsTarget ? 'ok' : 'degraded',
    };
  }

  getTelemetryResponse(options?: {
    eventType?: TelemetryEventType;
    limit?: number;
  }): TelemetryResponse {
    const obs = this.getObservabilityStatus();
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), MAX_RECENT_TELEMETRY);
    const filtered = options?.eventType
      ? this.recentTelemetry.filter((event) => event.eventType === options.eventType)
      : this.recentTelemetry;

    return {
      status: obs.status,
      requirement: 'NFR-010',
      retentionDays: obs.retentionDays,
      minRetentionDays: obs.minRetentionDays,
      executionEventsCount: obs.executionEventsCount,
      aiActionEventsCount: obs.aiActionEventsCount,
      events: filtered.slice(0, limit),
    };
  }

  getSlaSnapshot(dbTotals?: { total: number; successful: number }): SlaSnapshot {
    return {
      webhooks: this.getWebhookSla(),
      dashboard: this.getDashboardSla(),
      availability: this.getAvailabilitySla(dbTotals),
    };
  }

  recordDependencyCheck(name: string, status: 'ok' | 'error', latencyMs: number, error?: string): void {
    const prev = this.dependencies.get(name);
    const consecutiveFailures = status === 'error' ? (prev?.consecutiveFailures ?? 0) + 1 : 0;

    this.dependencies.set(name, {
      name,
      checks: (prev?.checks ?? 0) + 1,
      failures: (prev?.failures ?? 0) + (status === 'error' ? 1 : 0),
      consecutiveFailures,
      lastStatus: status,
      lastLatencyMs: latencyMs,
      lastCheckedAt: new Date().toISOString(),
    });

    if (status === 'error' && consecutiveFailures >= DEPENDENCY_ALERT_THRESHOLD) {
      this.emitAlert({
        name: `dependency_unhealthy_${name}`,
        severity: 'critical',
        source: 'health',
        message: `Dependency "${name}" failed ${consecutiveFailures} consecutive health checks`,
        metadata: {
          dependency: name,
          consecutiveFailures,
          latencyMs,
          error,
        },
      });
    }
  }

  getSummary(): MonitoringSummaryPayload {
    const errorRatePercent =
      this.totalRequests === 0
        ? 0
        : Math.round((this.totalErrors / this.totalRequests) * 10000) / 100;

    return {
      status: 'ok',
      totalRequests: this.totalRequests,
      totalErrors: this.totalErrors,
      errorRatePercent,
      activeAlerts: this.recentAlerts.length,
      registeredHooks: this.alertHooks.size,
      uptimeSeconds: Math.max(0, Math.round((Date.now() - this.startedAtMs) / 1000)),
    };
  }

  getSnapshot(): MetricsSnapshot {
    const memory = process.memoryUsage();
    const routes: RouteMetricSnapshot[] = [];

    for (const [route, acc] of this.routes.entries()) {
      routes.push({
        route,
        count: acc.count,
        errors: acc.errors,
        avgDurationMs: Math.round((acc.sumDurationMs / acc.count) * 100) / 100,
        minDurationMs: Math.round(acc.minDurationMs * 100) / 100,
        maxDurationMs: Math.round(acc.maxDurationMs * 100) / 100,
        p95DurationMs: calculatePercentile(acc.samples, 95),
      });
    }

    const byMethod: Record<string, number> = {};
    for (const [method, count] of this.byMethod.entries()) {
      byMethod[method] = count;
    }

    const dependencies: Record<string, DependencyMetricSnapshot> = {};
    for (const [name, dep] of this.dependencies.entries()) {
      dependencies[name] = { ...dep };
    }

    const summary = this.getSummary();

    return {
      status: 'ok',
      startedAt: this.startedAtIso,
      uptimeSeconds: summary.uptimeSeconds,
      http: {
        totalRequests: this.totalRequests,
        totalErrors: this.totalErrors,
        errorRatePercent: summary.errorRatePercent,
        byMethod,
        byStatusClass: { ...this.byStatusClass },
        routes: routes.sort((a, b) => b.count - a.count),
      },
      dependencies,
      memory: {
        rssBytes: memory.rss,
        heapUsedBytes: memory.heapUsed,
        heapTotalBytes: memory.heapTotal,
      },
      alerts: {
        hookCount: this.alertHooks.size,
        totalEmitted: this.totalAlertsEmitted,
        recent: this.recentAlerts.slice(0, MAX_RECENT_ALERTS),
      },
      telemetry: {
        retentionDays: this.getTelemetryRetentionDays(),
        minRetentionDays: MIN_TELEMETRY_RETENTION_DAYS,
        executionEventsTotal: this.executionEventsTotal,
        executionErrorsTotal: this.executionErrorsTotal,
        aiActionEventsTotal: this.aiActionEventsTotal,
        aiActionErrorsTotal: this.aiActionErrorsTotal,
        recentCount: this.recentTelemetry.length,
      },
      sla: this.getSlaSnapshot(),
    };
  }

  toPrometheusText(): string {
    const snapshot = this.getSnapshot();
    const lines: string[] = [
      '# HELP teatpilot_api_uptime_seconds API process uptime in seconds',
      '# TYPE teatpilot_api_uptime_seconds gauge',
      `teatpilot_api_uptime_seconds ${snapshot.uptimeSeconds}`,
      '# HELP teatpilot_http_requests_total Total HTTP requests handled by the API',
      '# TYPE teatpilot_http_requests_total counter',
      `teatpilot_http_requests_total ${snapshot.http.totalRequests}`,
      '# HELP teatpilot_http_errors_total Total HTTP 5xx error responses',
      '# TYPE teatpilot_http_errors_total counter',
      `teatpilot_http_errors_total ${snapshot.http.totalErrors}`,
      '# HELP teatpilot_http_status_class_total HTTP responses grouped by status class',
      '# TYPE teatpilot_http_status_class_total counter',
      `teatpilot_http_status_class_total{class="2xx"} ${snapshot.http.byStatusClass['2xx']}`,
      `teatpilot_http_status_class_total{class="3xx"} ${snapshot.http.byStatusClass['3xx']}`,
      `teatpilot_http_status_class_total{class="4xx"} ${snapshot.http.byStatusClass['4xx']}`,
      `teatpilot_http_status_class_total{class="5xx"} ${snapshot.http.byStatusClass['5xx']}`,
      '# HELP teatpilot_process_memory_bytes Node.js process memory usage in bytes',
      '# TYPE teatpilot_process_memory_bytes gauge',
      `teatpilot_process_memory_bytes{type="rss"} ${snapshot.memory.rssBytes}`,
      `teatpilot_process_memory_bytes{type="heap_used"} ${snapshot.memory.heapUsedBytes}`,
      `teatpilot_process_memory_bytes{type="heap_total"} ${snapshot.memory.heapTotalBytes}`,
      '# HELP teatpilot_alerts_emitted_total Total alerts emitted by monitoring hooks',
      '# TYPE teatpilot_alerts_emitted_total counter',
      `teatpilot_alerts_emitted_total ${snapshot.alerts.totalEmitted}`,
      '# HELP teatpilot_webhook_ack_p95_ms Webhook acknowledgment p95 latency in milliseconds (NFR-005)',
      '# TYPE teatpilot_webhook_ack_p95_ms gauge',
      `teatpilot_webhook_ack_p95_ms ${snapshot.sla.webhooks.p95AckMs}`,
      '# HELP teatpilot_webhook_ack_sla_target_ms Webhook acknowledgment SLA target in milliseconds (NFR-005)',
      '# TYPE teatpilot_webhook_ack_sla_target_ms gauge',
      `teatpilot_webhook_ack_sla_target_ms ${snapshot.sla.webhooks.slaTargetMs}`,
      '# HELP teatpilot_webhook_ack_sla_violations_total Webhook acknowledgments exceeding 5s SLA (NFR-005)',
      '# TYPE teatpilot_webhook_ack_sla_violations_total counter',
      `teatpilot_webhook_ack_sla_violations_total ${snapshot.sla.webhooks.violations}`,
      '# HELP teatpilot_dashboard_load_p95_ms Dashboard load p95 latency in milliseconds (NFR-006)',
      '# TYPE teatpilot_dashboard_load_p95_ms gauge',
      `teatpilot_dashboard_load_p95_ms ${snapshot.sla.dashboard.p95LoadMs}`,
      '# HELP teatpilot_dashboard_load_sla_target_ms Dashboard load p95 SLA target in milliseconds (NFR-006)',
      '# TYPE teatpilot_dashboard_load_sla_target_ms gauge',
      `teatpilot_dashboard_load_sla_target_ms ${snapshot.sla.dashboard.targetP95Ms}`,
      '# HELP teatpilot_availability_percent Observed monthly availability percentage (NFR-007)',
      '# TYPE teatpilot_availability_percent gauge',
      `teatpilot_availability_percent ${snapshot.sla.availability.availabilityPercent}`,
      '# HELP teatpilot_availability_target_percent Target monthly availability percentage (NFR-007)',
      '# TYPE teatpilot_availability_target_percent gauge',
      `teatpilot_availability_target_percent ${snapshot.sla.availability.targetPercent}`,
      '# HELP teatpilot_execution_events_total Structured telemetry events recorded for test executions (NFR-010)',
      '# TYPE teatpilot_execution_events_total counter',
      `teatpilot_execution_events_total ${snapshot.telemetry.executionEventsTotal}`,
      '# HELP teatpilot_ai_action_events_total Structured telemetry events recorded for AI actions (NFR-010)',
      '# TYPE teatpilot_ai_action_events_total counter',
      `teatpilot_ai_action_events_total ${snapshot.telemetry.aiActionEventsTotal}`,
      '# HELP teatpilot_telemetry_retention_days Configured telemetry retention window in days (NFR-010)',
      '# TYPE teatpilot_telemetry_retention_days gauge',
      `teatpilot_telemetry_retention_days ${snapshot.telemetry.retentionDays}`,
    ];

    if (Object.keys(snapshot.dependencies).length > 0) {
      lines.push('# HELP teatpilot_dependency_up Dependency health status (1=ok, 0=error)');
      lines.push('# TYPE teatpilot_dependency_up gauge');
      for (const dep of Object.values(snapshot.dependencies)) {
        const up = dep.lastStatus === 'ok' ? 1 : 0;
        lines.push(`teatpilot_dependency_up{dependency="${dep.name}"} ${up}`);
      }
    }

    return `${lines.join('\n')}\n`;
  }
}
