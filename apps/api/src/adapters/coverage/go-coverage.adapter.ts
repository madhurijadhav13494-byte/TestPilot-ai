import {
  normalizeCoverageHint,
  type CoverageAdapter,
  type ParsedFileCoverage,
} from './coverage-adapter.types';

export const goCoverageAdapter: CoverageAdapter = {
  id: 'go-coverage',
  displayName: 'Go Coverage',
  ecosystem: 'go',
  aliases: ['go-coverage', 'go', 'go-test', 'coverprofile'],
  matches(hint: string): boolean {
    const token = normalizeCoverageHint(hint);
    return this.aliases.includes(token);
  },
  canParse(raw: string): boolean {
    return /^mode:\s*(set|count|atomic)\b/m.test(raw.trim());
  },
  parse(raw: string): ParsedFileCoverage[] {
    const files = new Map<
      string,
      {
        coveredLines: Set<number>;
        uncoveredLines: Set<number>;
        blocksTotal: number;
        blocksCovered: number;
      }
    >();

    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('mode:')) continue;
      // Format: file.go:startLine.startCol,endLine.endCol numStmt count
      const match = trimmed.match(/^(.+?):(\d+)\.\d+,(\d+)\.\d+\s+(\d+)\s+(\d+)$/);
      if (!match) continue;
      const filePath = match[1];
      const startLine = Number(match[2]);
      const endLine = Number(match[3]);
      const numStmt = Number(match[4]);
      const count = Number(match[5]);

      let entry = files.get(filePath);
      if (!entry) {
        entry = {
          coveredLines: new Set<number>(),
          uncoveredLines: new Set<number>(),
          blocksTotal: 0,
          blocksCovered: 0,
        };
        files.set(filePath, entry);
      }

      entry.blocksTotal += numStmt;
      if (count > 0) entry.blocksCovered += numStmt;

      const safeEnd = Math.max(startLine, Math.min(endLine, startLine + 200));
      for (let ln = startLine; ln <= safeEnd; ln += 1) {
        if (count > 0) {
          entry.coveredLines.add(ln);
          entry.uncoveredLines.delete(ln);
        } else if (!entry.coveredLines.has(ln)) {
          entry.uncoveredLines.add(ln);
        }
      }
    }

    const results: ParsedFileCoverage[] = [];
    for (const [filePath, entry] of files.entries()) {
      const uncoveredLines = Array.from(entry.uncoveredLines).sort((a, b) => a - b);
      const covered = entry.coveredLines.size;
      const total = covered + uncoveredLines.length;
      results.push({
        filePath,
        linesTotal: total,
        linesCovered: covered,
        uncoveredLines,
        branchesTotal: entry.blocksTotal,
        branchesCovered: entry.blocksCovered,
        uncoveredBranches: [],
        functionsTotal: 0,
        functionsCovered: 0,
        uncoveredFunctions: [],
      });
    }
    return results;
  },
};
