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

export type TelemetryEventType = 'execution' | 'ai_action';

export interface TelemetryEventInput {
  eventType: TelemetryEventType;
  action: string;
  organizationId?: string | null;
  actorUserId?: string | null;
  resourceId?: string | null;
  status?: 'ok' | 'queued' | 'running' | 'completed' | 'failed' | 'timeout' | 'cancelled' | 'error';
  durationMs?: number;
  traceId?: string;
  parentSpanId?: string;
  metadata?: Record<string, unknown>;
}

export interface TelemetryEventRecord {
  id: string;
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  eventType: TelemetryEventType;
  action: string;
  service: 'api';
  organizationId: string | null;
  actorUserId: string | null;
  resourceId: string | null;
  status: string;
  durationMs: number;
  metadata: Record<string, unknown>;
  retentionDays: number;
  retentionUntil: string;
  createdAt: string;
}

export interface ObservabilityStatus {
  requirement: 'NFR-010';
  structuredLogging: true;
  metricsEnabled: true;
  tracingEnabled: true;
  coversExecutions: true;
  coversAiActions: true;
  retentionDays: number;
  minRetentionDays: number;
  executionEventsCount: number;
  aiActionEventsCount: number;
  meetsTarget: boolean;
  status: 'ok' | 'degraded';
}

export interface TelemetryResponse {
  status: 'ok' | 'degraded';
  requirement: 'NFR-010';
  retentionDays: number;
  minRetentionDays: number;
  executionEventsCount: number;
  aiActionEventsCount: number;
  events: TelemetryEventRecord[];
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
  telemetry: {
    retentionDays: number;
    minRetentionDays: number;
    executionEventsTotal: number;
    executionErrorsTotal: number;
    aiActionEventsTotal: number;
    aiActionErrorsTotal: number;
    recentCount: number;
  };
  sla: SlaSnapshot;
}
