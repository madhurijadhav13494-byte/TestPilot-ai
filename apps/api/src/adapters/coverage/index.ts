import type {
  CoverageAdapter,
  CoverageAdapterId,
  ParsedFileCoverage,
} from './coverage-adapter.types';
import { coveragePyAdapter } from './coverage-py.adapter';
import { goCoverageAdapter } from './go-coverage.adapter';
import { istanbulAdapter } from './istanbul.adapter';
import { jacocoAdapter } from './jacoco.adapter';
import { vitestCoverageAdapter } from './vitest-coverage.adapter';

export * from './coverage-adapter.types';
export { coveragePyAdapter } from './coverage-py.adapter';
export { istanbulAdapter } from './istanbul.adapter';
export { vitestCoverageAdapter } from './vitest-coverage.adapter';
export { jacocoAdapter } from './jacoco.adapter';
export { goCoverageAdapter } from './go-coverage.adapter';

export const ALL_COVERAGE_ADAPTERS: readonly CoverageAdapter[] = [
  coveragePyAdapter,
  istanbulAdapter,
  vitestCoverageAdapter,
  jacocoAdapter,
  goCoverageAdapter,
];

export function resolveCoverageAdapter(
  formatHint?: string,
  rawPayload?: string,
): CoverageAdapter {
  if (formatHint && formatHint.trim().length > 0) {
    const matched = ALL_COVERAGE_ADAPTERS.find((adapter) => adapter.matches(formatHint));
    if (matched) return matched;
  }
  if (rawPayload && rawPayload.trim().length > 0) {
    const detected = ALL_COVERAGE_ADAPTERS.find((adapter) => adapter.canParse(rawPayload));
    if (detected) return detected;
  }
  return vitestCoverageAdapter;
}

export function parseCoveragePayload(
  rawPayload: string,
  formatHint?: string,
): { adapterId: CoverageAdapterId; files: ParsedFileCoverage[] } {
  const adapter = resolveCoverageAdapter(formatHint, rawPayload);
  return {
    adapterId: adapter.id,
    files: adapter.parse(rawPayload),
  };
}
