import { classifyIssueFinding } from '../classification';
import type {
  FailureAnalysisSummary,
  IssueReport,
  IssueSeverity,
  IssueSource,
  RawIssueFinding,
} from '../issues.types';

export interface BuiltIssueDraft {
  title: string;
  description: string;
  source: IssueSource;
  category: string;
  kind: IssueReport['kind'];
  severity: IssueSeverity;
  filePath: string;
  lineStart: number | null;
  lineEnd: number | null;
  reproduction: string;
  evidence: IssueReport['evidence'];
  remediation: string;
  confidence: number;
  status: IssueReport['status'];
  classificationRationale: string;
  metadata: Record<string, unknown>;
}

export function buildIssueDraft(finding: RawIssueFinding): BuiltIssueDraft {
  const classification = classifyIssueFinding(finding);
  return {
    title: finding.title.trim().slice(0, 512),
    description: finding.description.trim(),
    source: finding.source,
    category: finding.category.trim().slice(0, 64),
    kind: classification.kind,
    severity: classification.severity,
    filePath: finding.filePath.trim().slice(0, 512),
    lineStart: finding.lineStart,
    lineEnd: finding.lineEnd ?? finding.lineStart,
    reproduction: finding.reproduction.trim(),
    evidence: finding.evidence,
    remediation: finding.remediation.trim(),
    confidence: classification.confidence,
    status: 'open',
    classificationRationale: classification.rationale,
    metadata: finding.metadata ?? {},
  };
}

export function buildIssueDrafts(findings: readonly RawIssueFinding[]): BuiltIssueDraft[] {
  const drafts = findings.map(buildIssueDraft);
  const severityRank: Record<IssueSeverity, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
    info: 4,
  };
  return drafts.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === 'confirmed_failure' ? -1 : 1;
    }
    const sevDiff = severityRank[a.severity] - severityRank[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return b.confidence - a.confidence;
  });
}

export function summarizeIssueReports(issues: readonly IssueReport[]): FailureAnalysisSummary {
  const bySeverity: Record<IssueSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };
  const bySource: Record<IssueSource, number> = {
    static: 0,
    runtime: 0,
    dependency: 0,
    combined: 0,
  };
  let confirmedFailures = 0;
  let aiPotentialIssues = 0;

  for (const issue of issues) {
    bySeverity[issue.severity] = (bySeverity[issue.severity] ?? 0) + 1;
    bySource[issue.source] = (bySource[issue.source] ?? 0) + 1;
    if (issue.kind === 'confirmed_failure') confirmedFailures += 1;
    else aiPotentialIssues += 1;
  }

  return {
    total: issues.length,
    confirmedFailures,
    aiPotentialIssues,
    bySeverity,
    bySource,
  };
}
