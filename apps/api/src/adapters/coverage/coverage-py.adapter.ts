import {
  normalizeCoverageHint,
  type CoverageAdapter,
  type ParsedFileCoverage,
} from './coverage-adapter.types';

function parseCoveragePyJson(raw: string): ParsedFileCoverage[] {
  const data = JSON.parse(raw) as {
    files?: Record<
      string,
      {
        executed_lines?: number[];
        missing_lines?: number[];
        executed_branches?: number[][];
        missing_branches?: number[][];
        functions?: Record<string, { executed_lines?: number[]; missing_lines?: number[] }>;
      }
    >;
  };

  if (!data.files || typeof data.files !== 'object') return [];
  const results: ParsedFileCoverage[] = [];

  for (const [filePath, entry] of Object.entries(data.files)) {
    const executed = Array.isArray(entry.executed_lines) ? entry.executed_lines : [];
    const missing = Array.isArray(entry.missing_lines) ? entry.missing_lines : [];
    const execBranches = Array.isArray(entry.executed_branches) ? entry.executed_branches : [];
    const missBranches = Array.isArray(entry.missing_branches) ? entry.missing_branches : [];
    const funcs = entry.functions && typeof entry.functions === 'object' ? entry.functions : {};
    const fnEntries = Object.entries(funcs);
    const uncoveredFunctions = fnEntries
      .filter(([, f]) => (f.executed_lines?.length ?? 0) === 0)
      .map(([name]) => name);

    const uncoveredBranches = Array.from(
      new Set(missBranches.map((b) => Number(b[0])).filter((n) => Number.isFinite(n) && n > 0)),
    ).sort((a, b) => a - b);

    results.push({
      filePath,
      linesTotal: executed.length + missing.length,
      linesCovered: executed.length,
      uncoveredLines: Array.from(new Set(missing)).sort((a, b) => a - b),
      branchesTotal: execBranches.length + missBranches.length,
      branchesCovered: execBranches.length,
      uncoveredBranches,
      functionsTotal: fnEntries.length,
      functionsCovered: fnEntries.length - uncoveredFunctions.length,
      uncoveredFunctions,
    });
  }

  return results;
}

function parseCoberturaXml(raw: string): ParsedFileCoverage[] {
  const results: ParsedFileCoverage[] = [];
  const classMatches = raw.matchAll(/<class\b([^>]*)>([\s\S]*?)<\/class>/g);

  for (const match of classMatches) {
    const attrs = match[1] ?? '';
    const body = match[2] ?? '';
    const fileMatch = attrs.match(/filename="([^"]+)"/);
    if (!fileMatch) continue;
    const filePath = fileMatch[1];

    let linesTotal = 0;
    let linesCovered = 0;
    const uncoveredLines: number[] = [];
    let branchesTotal = 0;
    let branchesCovered = 0;
    const uncoveredBranches: number[] = [];

    for (const lineMatch of body.matchAll(/<line\b([^>]*?)\/?>/g)) {
      const lineAttrs = lineMatch[1] ?? '';
      const numMatch = lineAttrs.match(/number="(\d+)"/);
      const hitsMatch = lineAttrs.match(/hits="(\d+)"/);
      const condMatch = lineAttrs.match(/condition-coverage="[^"]*\((\d+)\/(\d+)\)"/);
      const ln = numMatch ? Number(numMatch[1]) : 0;
      const hits = hitsMatch ? Number(hitsMatch[1]) : 0;
      if (ln > 0) {
        linesTotal += 1;
        if (hits > 0) linesCovered += 1;
        else uncoveredLines.push(ln);
      }
      if (condMatch) {
        const covered = Number(condMatch[1]);
        const total = Number(condMatch[2]);
        branchesCovered += covered;
        branchesTotal += total;
        if (covered < total && ln > 0 && !uncoveredBranches.includes(ln)) {
          uncoveredBranches.push(ln);
        }
      }
    }

    results.push({
      filePath,
      linesTotal,
      linesCovered,
      uncoveredLines: uncoveredLines.sort((a, b) => a - b),
      branchesTotal,
      branchesCovered,
      uncoveredBranches: uncoveredBranches.sort((a, b) => a - b),
      functionsTotal: 0,
      functionsCovered: 0,
      uncoveredFunctions: [],
    });
  }

  return results;
}

export const coveragePyAdapter: CoverageAdapter = {
  id: 'coverage-py',
  displayName: 'Coverage.py',
  ecosystem: 'python',
  aliases: ['coverage-py', 'coveragepy', 'pytest-cov', 'python', 'cobertura'],
  matches(hint: string): boolean {
    const token = normalizeCoverageHint(hint);
    return this.aliases.includes(token);
  },
  canParse(raw: string): boolean {
    const trimmed = raw.trim();
    if (trimmed.startsWith('<') && /<coverage\b/.test(trimmed) && /<class\b/.test(trimmed)) {
      return true;
    }
    if (trimmed.startsWith('{') && trimmed.includes('"executed_lines"')) {
      return true;
    }
    return false;
  },
  parse(raw: string): ParsedFileCoverage[] {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('<')) return parseCoberturaXml(trimmed);
    return parseCoveragePyJson(trimmed);
  },
};
