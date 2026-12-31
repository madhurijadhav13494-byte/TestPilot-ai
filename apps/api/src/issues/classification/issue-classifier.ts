import type { IssueKind, IssueSeverity, RawIssueFinding } from '../issues.types';

export interface ClassificationResult {
  kind: IssueKind;
  severity: IssueSeverity;
  confidence: number;
  rationale: string;
}

export function classifyIssueFinding(finding: RawIssueFinding): ClassificationResult {
  const isConfirmed =
    finding.source === 'runtime' && Boolean(finding.hasRuntimeFailure) ||
    finding.source === 'dependency' && Boolean(finding.hasKnownVulnerability);

  const kind: IssueKind = isConfirmed ? 'confirmed_failure' : 'ai_potential';

  let confidence = finding.baseConfidence;
  if (isConfirmed) {
    confidence = Math.max(confidence, 0.85);
  } else {
    confidence = Math.min(confidence, 0.84);
  }
  confidence = Math.max(0, Math.min(1, Math.round(confidence * 1000) / 1000));

  const rationale = isConfirmed
    ? finding.source === 'dependency'
      ? 'Classified as confirmed_failure because a known vulnerability advisory matches the installed dependency version.'
      : 'Classified as confirmed_failure because it is backed by direct runtime execution failure evidence (exception, failed assertion, stack trace, or crash signal).'
    : `Classified as ai_potential because it was identified through ${finding.source} heuristic analysis without a directly observed runtime failure.`;

  return {
    kind,
    severity: finding.suggestedSeverity,
    confidence,
    rationale,
  };
}
