import {
  clampConfidence,
  findingKindLabel,
  formatConfidencePercent,
  getConfidenceLevel,
  type FindingKind,
} from './findingClassification.utils';

export interface FindingKindBadgeProps {
  kind: FindingKind;
  variant?: 'full' | 'short';
  testId?: string;
}

export function FindingKindBadge({ kind, variant = 'full', testId }: FindingKindBadgeProps) {
  const isConfirmed = kind === 'confirmed_failure';
  return (
    <span
      className={
        isConfirmed
          ? 'status-pill finding-badge finding-badge--confirmed'
          : 'status-pill finding-badge finding-badge--ai'
      }
      data-finding-kind={kind}
      data-testid={testId}
    >
      <span aria-hidden="true">{isConfirmed ? '✓' : '✦'}</span>
      {findingKindLabel(kind, variant)}
      <span className="sr-only">
        {isConfirmed
          ? ' (confirmed result backed by direct evidence)'
          : ' (AI-generated potential finding requiring human verification)'}
      </span>
    </span>
  );
}

export interface FindingConfidenceBadgeProps {
  confidence: number;
  prefix?: string;
  testId?: string;
}

export function FindingConfidenceBadge({
  confidence,
  prefix = 'Confidence: ',
  testId,
}: FindingConfidenceBadgeProps) {
  const clamped = clampConfidence(confidence);
  const percent = formatConfidencePercent(clamped);
  const level = getConfidenceLevel(clamped);
  return (
    <span
      className={`badge finding-confidence-badge finding-confidence-badge--${level}`}
      data-confidence={clamped}
      data-confidence-level={level}
      data-testid={testId}
    >
      {prefix}
      {percent}% ({level})
    </span>
  );
}
