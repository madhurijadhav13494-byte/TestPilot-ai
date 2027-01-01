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

export interface MonitoringSummaryPayload {
  status: 'ok';
  totalRequests: number;
  totalErrors: number;
  errorRatePercent: number;
  activeAlerts: number;
  registeredHooks: number;
  uptimeSeconds: number;
}

export interface WebhookSlaSnapshot {
  requirement: 'NFR-005';
  slaTargetMs: number;
  asyncProcessing: true;
  totalDeliveries: number;
  withinSlaCount: number;
  violations: number;
  avgAckMs: number;
  p95AckMs: number;
  maxAckMs: number;
  status: 'ok' | 'degraded';
}

export interface DashboardSlaSnapshot {
  requirement: 'NFR-006';
  targetP95Ms: number;
  samples: number;
  avgLoadMs: number;
  p95LoadMs: number;
  maxLoadMs: number;
  withinSla: boolean;
  status: 'ok' | 'degraded';
}

export interface AvailabilitySlaSnapshot {
  requirement: 'NFR-007';
  targetPercent: number;
  windowDays: number;
  monthlyErrorBudgetMinutes: number;
  totalChecks: number;
  successfulChecks: number;
  failedChecks: number;
  availabilityPercent: number;
  httpAvailabilityPercent: number;
  errorBudgetUsedPercent: number;
  errorBudgetRemainingPercent: number;
  meetsTarget: boolean;
  status: 'ok' | 'degraded';
}

export interface SlaSnapshot {
  webhooks: WebhookSlaSnapshot;
  dashboard: DashboardSlaSnapshot;
  availability: AvailabilitySlaSnapshot;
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
  sla: SlaSnapshot;
}
