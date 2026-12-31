import type { ExecutionReportData } from '../reports.types';

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildExecutionReportJson(data: ExecutionReportData): Buffer {
  return Buffer.from(JSON.stringify(data, null, 2), 'utf8');
}

/**
 * Generates an RFC 4180 CSV export covering every test case result along with
 * execution metadata. When no individual test cases exist, emits a summary row
 * so exports always contain complete execution status data.
 */
export function buildExecutionReportCsv(data: ExecutionReportData): Buffer {
  const { execution } = data;
  const headers = [
    'record_type',
    'execution_id',
    'organization',
    'repository',
    'branch',
    'commit_sha',
    'pr_number',
    'framework',
    'language',
    'execution_status',
    'name',
    'file',
    'result_status',
    'duration_ms',
    'error_message',
    'severity',
    'created_at',
  ];

  const rows: string[] = [headers.join(',')];

  // Always include summary row
  rows.push(
    [
      'summary',
      execution.id,
      execution.organizationName,
      execution.repositoryFullName,
      execution.branch,
      execution.commitSha ?? '',
      execution.prNumber ?? '',
      execution.framework,
      execution.language,
      execution.status,
      `Passed ${execution.summary.passed}/${execution.summary.total}, Failed ${execution.summary.failed}, Skipped ${execution.summary.skipped}`,
      '',
      execution.status,
      execution.summary.durationMs,
      execution.error ?? '',
      '',
      execution.createdAt,
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  for (const tr of data.testResults) {
    rows.push(
      [
        'test_case',
        execution.id,
        execution.organizationName,
        execution.repositoryFullName,
        execution.branch,
        execution.commitSha ?? '',
        execution.prNumber ?? '',
        execution.framework,
        execution.language,
        execution.status,
        tr.name,
        tr.file ?? '',
        tr.status,
        tr.durationMs,
        tr.errorMessage ?? '',
        '',
        execution.finishedAt ?? execution.createdAt,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  for (const issue of data.issues) {
    rows.push(
      [
        'issue',
        execution.id,
        execution.organizationName,
        execution.repositoryFullName,
        execution.branch,
        execution.commitSha ?? '',
        execution.prNumber ?? '',
        execution.framework,
        execution.language,
        execution.status,
        issue.title,
        issue.filePath,
        issue.status,
        '',
        issue.remediation,
        issue.severity,
        issue.createdAt,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  return Buffer.from(`${rows.join('\r\n')}\r\n`, 'utf8');
}
