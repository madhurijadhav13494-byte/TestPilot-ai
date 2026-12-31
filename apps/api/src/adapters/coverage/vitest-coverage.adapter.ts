import {
  normalizeCoverageHint,
  parseIstanbulJsonObject,
  parseLcovContent,
  type CoverageAdapter,
  type ParsedFileCoverage,
} from './coverage-adapter.types';

export const vitestCoverageAdapter: CoverageAdapter = {
  id: 'vitest-coverage',
  displayName: 'Vitest Coverage',
  ecosystem: 'node',
  aliases: ['vitest-coverage', 'vitest', 'v8', 'vitest-v8'],
  matches(hint: string): boolean {
    const token = normalizeCoverageHint(hint);
    return this.aliases.includes(token);
  },
  canParse(raw: string): boolean {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('{')) return false;
    return (
      (trimmed.includes('"total"') && trimmed.includes('"lines"') && trimmed.includes('"pct"')) ||
      trimmed.includes('"statementMap"')
    );
  },
  parse(raw: string): ParsedFileCoverage[] {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('{')) {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      return parseIstanbulJsonObject(parsed);
    }
    return parseLcovContent(trimmed);
  },
};
