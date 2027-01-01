export type FindingKind = 'confirmed_failure' | 'ai_potential';
export type ConfidenceLevel = 'high' | 'medium' | 'low';

export function clampConfidence(confidence: number): number {
  if (!Number.isFinite(confidence)) return 0;
  return Math.max(0, Math.min(1, Math.round(confidence * 1000) / 1000));
}

export function getConfidenceLevel(confidence: number): ConfidenceLevel {
  const clamped = clampConfidence(confidence);
  if (clamped >= 0.85) return 'high';
  if (clamped >= 0.65) return 'medium';
  return 'low';
}

export function formatConfidencePercent(confidence: number): number {
  return Math.round(clampConfidence(confidence) * 100);
}

export function findingKindLabel(kind: FindingKind, variant: 'full' | 'short' = 'full'): string {
  if (kind === 'confirmed_failure') {
    return variant === 'short' ? 'Confirmed' : 'Confirmed Failure';
  }
  return 'AI Potential';
}

export function findingItemClassName(kind: FindingKind, baseClass = 'finding-item'): string {
  const modifier = kind === 'confirmed_failure' ? 'finding-item--confirmed' : 'finding-item--ai';
  return baseClass ? `${baseClass} ${modifier}` : modifier;
}
