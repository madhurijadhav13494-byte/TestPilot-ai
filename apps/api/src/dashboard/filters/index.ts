import { z } from 'zod';

export const dashboardFilterSchema = z.object({
  repositoryId: z.string().uuid().optional(),
  branch: z.string().trim().min(1).max(255).optional(),
  commit: z.string().trim().min(1).max(128).optional(),
  category: z.string().trim().min(1).max(64).optional(),
  status: z.string().trim().min(1).max(32).optional(),
  fromDate: z.string().trim().min(1).max(64).optional(),
  toDate: z.string().trim().min(1).max(64).optional(),
});

export type DashboardFilters = z.infer<typeof dashboardFilterSchema>;

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeDateBound(value: string, isEndOfDay: boolean): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const candidate = DATE_ONLY_PATTERN.test(trimmed)
    ? `${trimmed}${isEndOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z'}`
    : trimmed;
  const parsed = new Date(candidate);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export const EXECUTION_STATUSES = [
  'queued',
  'running',
  'completed',
  'failed',
  'timeout',
  'cancelled',
] as const;

export const ISSUE_STATUSES = ['open', 'acknowledged', 'resolved', 'dismissed'] as const;

const EXECUTION_STATUS_SET = new Set<string>(EXECUTION_STATUSES);

export function isExecutionStatusFilter(status: string): boolean {
  return EXECUTION_STATUS_SET.has(status.trim().toLowerCase());
}

export function parseDashboardFilters(raw: Record<string, unknown>): DashboardFilters {
  const cleaned: Record<string, string | undefined> = {};
  for (const key of [
    'repositoryId',
    'branch',
    'commit',
    'category',
    'status',
    'fromDate',
    'toDate',
  ]) {
    const val = raw[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      cleaned[key] = val.trim();
    }
  }
  const parsed = dashboardFilterSchema.safeParse(cleaned);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? 'Invalid dashboard filter parameters');
  }
  const fromIso = parsed.data.fromDate ? normalizeDateBound(parsed.data.fromDate, false) : null;
  if (parsed.data.fromDate && !fromIso) {
    throw new Error('Invalid fromDate filter value');
  }
  const toIso = parsed.data.toDate ? normalizeDateBound(parsed.data.toDate, true) : null;
  if (parsed.data.toDate && !toIso) {
    throw new Error('Invalid toDate filter value');
  }
  if (fromIso && toIso && new Date(fromIso).getTime() > new Date(toIso).getTime()) {
    throw new Error('Invalid date range: fromDate must be on or before toDate');
  }
  return parsed.data;
}

export function appendDateRangeConditions(
  conditions: string[],
  params: unknown[],
  column: string,
  filters: DashboardFilters,
): void {
  if (filters.fromDate) {
    const iso = normalizeDateBound(filters.fromDate, false);
    if (iso) {
      params.push(iso);
      conditions.push(`${column} >= $${params.length}::timestamptz`);
    }
  }
  if (filters.toDate) {
    const iso = normalizeDateBound(filters.toDate, true);
    if (iso) {
      params.push(iso);
      conditions.push(`${column} <= $${params.length}::timestamptz`);
    }
  }
}

export function buildExecutionFilterClause(
  organizationId: string,
  filters: DashboardFilters,
): { whereSql: string; params: unknown[] } {
  const conditions: string[] = ['organization_id = $1'];
  const params: unknown[] = [organizationId];

  if (filters.repositoryId) {
    params.push(filters.repositoryId);
    conditions.push(`repository_id = $${params.length}`);
  }
  if (filters.branch) {
    params.push(filters.branch);
    conditions.push(`branch = $${params.length}`);
  }
  if (filters.commit) {
    params.push(filters.commit);
    conditions.push(`commit_sha = $${params.length}`);
  }
  if (filters.status) {
    params.push(filters.status);
    conditions.push(`status = $${params.length}`);
  }
  appendDateRangeConditions(conditions, params, 'created_at', filters);

  return { whereSql: conditions.join(' AND '), params };
}
