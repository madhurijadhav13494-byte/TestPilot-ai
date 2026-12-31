import type {
  ExecutionStackTrace,
  ExecutionStatus,
  ExecutionSummary,
  ExecutionTestCaseResult,
} from '../execution/execution.types';

export const REPORT_FORMATS = ['pdf', 'json', 'csv'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

export const NOTIFICATION_EVENT_TYPES = [
  'execution_failed',
  'critical_issue',
  'pr_summary',
  'weekly_report',
] as const;
export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number];

export const NOTIFICATION_CHANNELS = ['email', 'github_pr'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_DELIVERY_MODES = [
  'webhook',
  'smtp',
  'github_api',
  'recorded',
] as const;
export type NotificationDeliveryMode = (typeof NOTIFICATION_DELIVERY_MODES)[number];

export const NOTIFICATION_DELIVERY_STATES = [
  'delivered',
  'recorded_local',
  'skipped',
  'failed',
] as const;
export type NotificationDeliveryState = (typeof NOTIFICATION_DELIVERY_STATES)[number];

export interface ReportArtifactItem {
  id: string;
  name: string;
  artifactType: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface ReportIssueItem {
  id: string;
  title: string;
  category: string;
  kind: string;
  severity: string;
  status: string;
  filePath: string;
  lineStart: number | null;
  remediation: string;
  confidence: number;
  createdAt: string;
}

export interface ReportHistoryItem {
  id: string;
  eventType: string;
  status: string;
  actorType: string;
  actorId: string | null;
  message: string;
  createdAt: string;
}

export interface ExecutionReportData {
  generatedAt: string;
  execution: {
    id: string;
    organizationId: string;
    organizationName: string;
    repositoryId: string;
    repositoryFullName: string;
    branch: string;
    commitSha: string | null;
    prNumber: number | null;
    language: string;
    framework: string;
    environment: string;
    status: ExecutionStatus;
    workerId: string | null;
    exitCode: number | null;
    error: string | null;
    startedAt: string | null;
    finishedAt: string | null;
    createdAt: string;
    summary: ExecutionSummary;
    testTargets: string[];
    command: string[];
  };
  testResults: ExecutionTestCaseResult[];
  stackTraces: ExecutionStackTrace[];
  logs: string[];
  artifacts: ReportArtifactItem[];
  issues: ReportIssueItem[];
  history: ReportHistoryItem[];
}

export interface ExecutionReportDownload {
  format: ReportFormat;
  filename: string;
  contentType: string;
  buffer: Buffer;
}

export interface ExecutionHistorySearchItem {
  id: string;
  executionId: string;
  organizationId: string;
  repositoryId: string;
  repositoryFullName: string;
  branch: string;
  commitSha: string | null;
  prNumber: number | null;
  language: string;
  framework: string;
  environment: string;
  status: ExecutionStatus;
  summary: ExecutionSummary;
  error: string | null;
  workerId: string | null;
  exitCode: number | null;
  issuesCount: number;
  criticalIssuesCount: number;
  artifactsCount: number;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface ExecutionHistorySearchResponse {
  organizationId: string;
  total: number;
  limit: number;
  offset: number;
  filters: {
    q: string | null;
    repositoryId: string | null;
    branch: string | null;
    status: string | null;
    framework: string | null;
    language: string | null;
    prNumber: number | null;
    fromDate: string | null;
    toDate: string | null;
  };
  executions: ExecutionHistorySearchItem[];
}

export interface OrganizationNotificationSettingsResponse {
  organizationId: string;
  emailOnFailedTests: boolean;
  emailOnCriticalIssues: boolean;
  prSummaries: boolean;
  weeklyReport: boolean;
  weeklyReportDay: number;
  updatedBy: string | null;
  updatedAt: string | null;
  personalSubscription: {
    emailOnFailedTests: boolean;
    emailOnCriticalIssues: boolean;
    weeklyReport: boolean;
    isCustom: boolean;
  };
}

export interface NotificationLogEntry {
  id: string;
  organizationId: string;
  repositoryId: string | null;
  executionId: string | null;
  issueId: string | null;
  eventType: NotificationEventType;
  channel: NotificationChannel;
  recipientUserId: string | null;
  recipientEmail: string | null;
  subject: string;
  body: string;
  deliveryMode: NotificationDeliveryMode;
  deliveryState: NotificationDeliveryState;
  error: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface NotificationListResponse {
  organizationId: string;
  total: number;
  notifications: NotificationLogEntry[];
}

export interface WeeklyTopFailingRepository {
  repositoryId: string;
  repositoryFullName: string;
  failedExecutions: number;
  totalExecutions: number;
  failureRatePercent: number;
}

export interface WeeklyQualityMetrics {
  activeRepositories: number;
  totalExecutions: number;
  completedExecutions: number;
  failedExecutions: number;
  timeoutExecutions: number;
  cancelledExecutions: number;
  passRatePercent: number;
  previousPassRatePercent: number | null;
  passRateDeltaPercent: number | null;
  totalTestCases: number;
  passedTestCases: number;
  failedTestCases: number;
  skippedTestCases: number;
  averageDurationMs: number;
  openIssuesCount: number;
  newIssuesCount: number;
  criticalIssuesCount: number;
  latestCoveragePercent: number | null;
  prSummariesCount: number;
  topFailingRepositories: WeeklyTopFailingRepository[];
}

export interface WeeklyQualityReportResponse {
  id: string;
  reportId: string;
  organizationId: string;
  periodStart: string;
  periodEnd: string;
  status: 'generated' | 'failed';
  metrics: WeeklyQualityMetrics;
  summaryText: string;
  generatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WeeklyQualityReportSingleResponse {
  report: WeeklyQualityReportResponse;
  notificationsSent: number;
}

export interface WeeklyQualityReportListResponse {
  organizationId: string;
  reports: WeeklyQualityReportResponse[];
}

export interface TriggerPrSummaryResponse {
  executionId: string;
  prNumber: number;
  checkRunId: string | null;
  conclusion: string;
  markdownSummary: string;
  notification: NotificationLogEntry;
}
