export type AlertSeverity = 'warning' | 'critical';

export interface AlertEvent {
  id: string;
  name: string;
  severity: AlertSeverity;
  message: string;
  timestamp: string;
  source: string;
  metadata?: Record<string, unknown>;
}

export type AlertInput = Omit<AlertEvent, 'id' | 'timestamp'>;

export type AlertHook = (event: AlertEvent) => void | Promise<void>;

export interface HttpMetricInput {
  method: string;
  route: string;
  statusCode: number;
  durationMs: number;
}

export interface RouteMetricSnapshot {
  route: string;
  count: number;
  errors: number;
  avgDurationMs: number;
  minDurationMs: number;
  maxDurationMs: number;
  p95DurationMs: number;
}

export interface DependencyMetricSnapshot {
  name: string;
  checks: number;
  failures: number;
  consecutiveFailures: number;
  lastStatus: 'ok' | 'error';
  lastLatencyMs: number;
  lastCheckedAt: string;
}

export interface MetricsSnapshot {
  status: 'ok';
  startedAt: string;
  uptimeSeconds: number;
  http: {
    totalRequests: number;
    totalErrors: number;
    errorRatePercent: number;
    byMethod: Record<string, number>;
    byStatusClass: {
      '2xx': number;
      '3xx': number;
      '4xx': number;
      '5xx': number;
    };
    routes: RouteMetricSnapshot[];
  };
  dependencies: Record<string, DependencyMetricSnapshot>;
  memory: {
    rssBytes: number;
    heapUsedBytes: number;
    heapTotalBytes: number;
  };
  alerts: {
    hookCount: number;
    totalEmitted: number;
    recent: AlertEvent[];
  };
}

export interface MonitoringSummaryPayload {
  status: 'ok';
  totalRequests: number;
  totalErrors: number;
  errorRatePercent: number;
  activeAlerts: number;
  registeredHooks: number;
  uptimeSeconds: number;
}
