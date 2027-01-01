export type ReportFormat = 'pdf' | 'json' | 'csv';

export interface ExecutionHistoryFilters {
  q?: string;
  branch?: string;
  status?: string;
  framework?: string;
  language?: string;
  prNumber?: number;
  fromDate?: string;
  toDate?: string;
  limit?: number;
  offset?: number;
}

export interface ExecutionHistorySummary {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  coveragePercent: number | null;
}

export interface ExecutionHistoryItem {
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
  status: string;
  summary: ExecutionHistorySummary;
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

export interface ExecutionHistoryResponse {
  organizationId: string;
  total: number;
  limit: number;
  offset: number;
  executions: ExecutionHistoryItem[];
}

export interface NotificationSettingsResponse {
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
  eventType: 'execution_failed' | 'critical_issue' | 'pr_summary' | 'weekly_report';
  channel: 'email' | 'github_pr';
  recipientUserId: string | null;
  recipientEmail: string | null;
  subject: string;
  body: string;
  deliveryMode: string;
  deliveryState: string;
  error: string | null;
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

export interface WeeklyQualityReport {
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

export interface WeeklyQualityReportResponse {
  report: WeeklyQualityReport;
  notificationsSent: number;
}

export interface WeeklyQualityReportListResponse {
  organizationId: string;
  reports: WeeklyQualityReport[];
}

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const data = (await response.json()) as { message?: string | string[] };
    if (Array.isArray(data.message) && data.message.length > 0) {
      return String(data.message[0]);
    }
    if (typeof data.message === 'string' && data.message.trim().length > 0) {
      return data.message;
    }
  } catch {
    // ignore parse error
  }
  return fallback;
}

export async function searchExecutionHistory(
  orgId: string,
  filters: ExecutionHistoryFilters = {},
  signal?: AbortSignal,
): Promise<ExecutionHistoryResponse> {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.branch) params.set('branch', filters.branch);
  if (filters.status) params.set('status', filters.status);
  if (filters.framework) params.set('framework', filters.framework);
  if (filters.language) params.set('language', filters.language);
  if (filters.prNumber !== undefined) params.set('prNumber', String(filters.prNumber));
  if (filters.fromDate) params.set('fromDate', filters.fromDate);
  if (filters.toDate) params.set('toDate', filters.toDate);
  if (filters.limit !== undefined) params.set('limit', String(filters.limit));
  if (filters.offset !== undefined) params.set('offset', String(filters.offset));

  const query = params.toString();
  const url = `/api/v1/orgs/${encodeURIComponent(orgId)}/execution-history${query ? `?${query}` : ''}`;
  const response = await fetch(url, { credentials: 'include', signal });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, 'Failed to load execution history'));
  }
  return (await response.json()) as ExecutionHistoryResponse;
}

export async function downloadExecutionReport(
  executionId: string,
  format: ReportFormat,
): Promise<{ filename: string; blob: Blob }> {
  const response = await fetch(
    `/api/v1/executions/${encodeURIComponent(executionId)}/report?format=${encodeURIComponent(format)}`,
    { credentials: 'include' },
  );
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, `Failed to export ${format.toUpperCase()} report`));
  }
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] ?? `tesypilot-execution-${executionId.slice(0, 8)}.${format}`;
  return { filename, blob };
}

export async function triggerExecutionPrSummary(
  executionId: string,
  prNumber: number,
): Promise<{ prNumber: number; conclusion: string }> {
  const response = await fetch(
    `/api/v1/executions/${encodeURIComponent(executionId)}/pr-summary`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prNumber }),
    },
  );
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, 'Failed to post PR test summary'));
  }
  return (await response.json()) as { prNumber: number; conclusion: string };
}

export async function fetchNotificationSettings(
  orgId: string,
  signal?: AbortSignal,
): Promise<NotificationSettingsResponse> {
  const response = await fetch(
    `/api/v1/orgs/${encodeURIComponent(orgId)}/notification-settings`,
    { credentials: 'include', signal },
  );
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, 'Failed to load notification settings'));
  }
  return (await response.json()) as NotificationSettingsResponse;
}

export async function updateNotificationSettings(
  orgId: string,
  payload: {
    emailOnFailedTests?: boolean;
    emailOnCriticalIssues?: boolean;
    prSummaries?: boolean;
    weeklyReport?: boolean;
    weeklyReportDay?: number;
  },
): Promise<NotificationSettingsResponse> {
  const response = await fetch(
    `/api/v1/orgs/${encodeURIComponent(orgId)}/notification-settings`,
    {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, 'Failed to update notification settings'));
  }
  return (await response.json()) as NotificationSettingsResponse;
}

export async function updateMyNotificationSubscription(
  orgId: string,
  payload: {
    emailOnFailedTests?: boolean;
    emailOnCriticalIssues?: boolean;
    weeklyReport?: boolean;
  },
): Promise<NotificationSettingsResponse> {
  const response = await fetch(
    `/api/v1/orgs/${encodeURIComponent(orgId)}/notification-settings/me`,
    {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, 'Failed to update personal subscription'));
  }
  return (await response.json()) as NotificationSettingsResponse;
}

export async function fetchNotifications(
  orgId: string,
  signal?: AbortSignal,
  eventType?: NotificationLogEntry['eventType'],
): Promise<NotificationListResponse> {
  const params = new URLSearchParams();
  if (eventType) params.set('eventType', eventType);
  const query = params.toString();
  const response = await fetch(
    `/api/v1/orgs/${encodeURIComponent(orgId)}/notifications${query ? `?${query}` : ''}`,
    { credentials: 'include', signal },
  );
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, 'Failed to load notifications'));
  }
  return (await response.json()) as NotificationListResponse;
}

export async function fetchWeeklyReports(
  orgId: string,
  signal?: AbortSignal,
): Promise<WeeklyQualityReportListResponse> {
  const response = await fetch(
    `/api/v1/orgs/${encodeURIComponent(orgId)}/quality-reports/weekly`,
    { credentials: 'include', signal },
  );
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, 'Failed to load weekly report history'));
  }
  return (await response.json()) as WeeklyQualityReportListResponse;
}

export async function fetchLatestWeeklyReport(
  orgId: string,
  signal?: AbortSignal,
): Promise<WeeklyQualityReportResponse> {
  const response = await fetch(
    `/api/v1/orgs/${encodeURIComponent(orgId)}/quality-report/weekly`,
    { credentials: 'include', signal },
  );
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, 'Failed to load weekly quality report'));
  }
  return (await response.json()) as WeeklyQualityReportResponse;
}

export async function generateWeeklyReport(
  orgId: string,
  notify = true,
): Promise<WeeklyQualityReportResponse> {
  const response = await fetch(
    `/api/v1/orgs/${encodeURIComponent(orgId)}/quality-report/weekly`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notify }),
    },
  );
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, 'Failed to generate weekly quality report'));
  }
  return (await response.json()) as WeeklyQualityReportResponse;
}
