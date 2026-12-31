import {
  normalizeCoverageHint,
  parseIstanbulJsonObject,
  parseLcovContent,
  type CoverageAdapter,
  type ParsedFileCoverage,
} from './coverage-adapter.types';

export const istanbulAdapter: CoverageAdapter = {
  id: 'istanbul',
  displayName: 'Istanbul / NYC',
  ecosystem: 'node',
  aliases: ['istanbul', 'nyc', 'jest', 'jest-coverage', 'lcov'],
  matches(hint: string): boolean {
    const token = normalizeCoverageHint(hint);
    return this.aliases.includes(token);
  },
  canParse(raw: string): boolean {
    const trimmed = raw.trim();
    if (trimmed.startsWith('TN:') || trimmed.startsWith('SF:')) {
      return true;
    }
    if (trimmed.startsWith('{') && (trimmed.includes('"statementMap"') || trimmed.includes('"fnMap"'))) {
      return true;
    }
    return false;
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
