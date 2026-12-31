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
  return parsed.data;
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
  if (filters.fromDate) {
    const d = new Date(filters.fromDate);
    if (!Number.isNaN(d.getTime())) {
      params.push(d.toISOString());
      conditions.push(`created_at >= $${params.length}::timestamptz`);
    }
  }
  if (filters.toDate) {
    const d = new Date(filters.toDate);
    if (!Number.isNaN(d.getTime())) {
      params.push(d.toISOString());
      conditions.push(`created_at <= $${params.length}::timestamptz`);
    }
  }

  return { whereSql: conditions.join(' AND '), params };
}
