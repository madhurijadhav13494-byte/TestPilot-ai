import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../config/env.schema';
import { redactValue } from '../config/secrets';
import { StructuredLoggerService } from '../logging';
import type {
  AlertEvent,
  AlertHook,
  AlertInput,
  DependencyMetricSnapshot,
  HttpMetricInput,
  MetricsSnapshot,
  MonitoringSummaryPayload,
  RouteMetricSnapshot,
} from './monitoring.types';

const MAX_RECENT_ALERTS = 50;
const MAX_DURATION_SAMPLES = 200;
const DEPENDENCY_ALERT_THRESHOLD = 3;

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
