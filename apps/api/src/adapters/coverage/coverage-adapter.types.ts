export const COVERAGE_ADAPTER_IDS = [
  'coverage-py',
  'istanbul',
  'vitest-coverage',
  'jacoco',
  'go-coverage',
] as const;

export type CoverageAdapterId = (typeof COVERAGE_ADAPTER_IDS)[number];

export interface ParsedFileCoverage {
  filePath: string;
  linesTotal: number;
  linesCovered: number;
  uncoveredLines: number[];
  branchesTotal: number;
  branchesCovered: number;
  uncoveredBranches: number[];
  functionsTotal: number;
  functionsCovered: number;
  uncoveredFunctions: string[];
}

export interface CoverageAdapter {
  readonly id: CoverageAdapterId;
  readonly displayName: string;
  readonly ecosystem: string;
  readonly aliases: readonly string[];
  matches(hint: string): boolean;
  canParse(raw: string): boolean;
  parse(raw: string): ParsedFileCoverage[];
}

export function normalizeCoverageHint(value: string): string {
  return value.trim().toLowerCase().replace(/[_\s.]+/g, '-');
}

export function parseLcovContent(raw: string): ParsedFileCoverage[] {
  const files: ParsedFileCoverage[] = [];
  const records = raw.split(/\bend_of_record\b/);

  for (const record of records) {
    const lines = record.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let filePath = '';
    let linesTotal = 0;
    let linesCovered = 0;
    const uncoveredLines: number[] = [];
    let branchesTotal = 0;
    let branchesCovered = 0;
    const uncoveredBranches: number[] = [];
    const fnNames = new Map<string, boolean>();
    let fnFound = 0;
    let fnHit = 0;

    for (const line of lines) {
      if (line.startsWith('SF:')) {
        filePath = line.slice(3).trim();
      } else if (line.startsWith('DA:')) {
        const [lnStr, hitsStr] = line.slice(3).split(',');
        const ln = Number(lnStr);
        const hits = Number(hitsStr);
        if (Number.isFinite(ln)) {
          linesTotal += 1;
          if (hits > 0) linesCovered += 1;
          else uncoveredLines.push(ln);
        }
      } else if (line.startsWith('BRDA:')) {
        const [lnStr, , , hitsStr] = line.slice(5).split(',');
        const ln = Number(lnStr);
        const hits = hitsStr === '-' ? 0 : Number(hitsStr);
        branchesTotal += 1;
        if (hits > 0) branchesCovered += 1;
        else if (Number.isFinite(ln) && !uncoveredBranches.includes(ln)) uncoveredBranches.push(ln);
      } else if (line.startsWith('FN:')) {
        const idx = line.indexOf(',');
        if (idx > 0) {
          const name = line.slice(idx + 1).trim();
          if (name && !fnNames.has(name)) fnNames.set(name, false);
        }
      } else if (line.startsWith('FNDA:')) {
        const idx = line.indexOf(',');
        if (idx > 0) {
          const hits = Number(line.slice(5, idx));
          const name = line.slice(idx + 1).trim();
          if (name) fnNames.set(name, hits > 0);
        }
      } else if (line.startsWith('FNF:')) {
        fnFound = Number(line.slice(4)) || fnFound;
      } else if (line.startsWith('FNH:')) {
        fnHit = Number(line.slice(4)) || fnHit;
      }
    }

    if (!filePath) continue;
    const functionsTotal = fnNames.size > 0 ? fnNames.size : fnFound;
    const functionsCovered =
      fnNames.size > 0 ? Array.from(fnNames.values()).filter(Boolean).length : fnHit;
    const uncoveredFunctions = Array.from(fnNames.entries())
      .filter(([, hit]) => !hit)
      .map(([name]) => name);

    files.push({
      filePath,
      linesTotal,
      linesCovered,
      uncoveredLines: Array.from(new Set(uncoveredLines)).sort((a, b) => a - b),
      branchesTotal,
      branchesCovered,
      uncoveredBranches: Array.from(new Set(uncoveredBranches)).sort((a, b) => a - b),
      functionsTotal,
      functionsCovered,
      uncoveredFunctions,
    });
  }

  return files;
}

export function parseIstanbulJsonObject(
  data: Record<string, unknown>,
): ParsedFileCoverage[] {
  const results: ParsedFileCoverage[] = [];

  // Handle Vitest/Istanbul coverage-summary.json format
  if (
    typeof data.total === 'object' &&
    data.total !== null &&
    Object.values(data).some(
      (v) => typeof v === 'object' && v !== null && 'lines' in (v as Record<string, unknown>),
    )
  ) {
    for (const [filePath, entryRaw] of Object.entries(data)) {
      if (filePath === 'total' || typeof entryRaw !== 'object' || entryRaw === null) continue;
      const entry = entryRaw as Record<string, { total?: number; covered?: number }>;
      results.push({
        filePath,
        linesTotal: Number(entry.lines?.total ?? 0),
        linesCovered: Number(entry.lines?.covered ?? 0),
        uncoveredLines: [],
        branchesTotal: Number(entry.branches?.total ?? 0),
        branchesCovered: Number(entry.branches?.covered ?? 0),
        uncoveredBranches: [],
        functionsTotal: Number(entry.functions?.total ?? 0),
        functionsCovered: Number(entry.functions?.covered ?? 0),
        uncoveredFunctions: [],
      });
    }
    return results;
  }

  // Handle Istanbul coverage-final.json format
  for (const [filePath, entryRaw] of Object.entries(data)) {
    if (typeof entryRaw !== 'object' || entryRaw === null) continue;
    const entry = entryRaw as Record<string, unknown>;
    const stmtMap = (entry.statementMap ?? {}) as Record<
      string,
      { start?: { line?: number } }
    >;
    const stmtHits = (entry.s ?? {}) as Record<string, number>;
    const branchMap = (entry.branchMap ?? {}) as Record<string, { line?: number }>;
    const branchHits = (entry.b ?? {}) as Record<string, number[]>;
    const fnMap = (entry.fnMap ?? {}) as Record<string, { name?: string }>;
    const fnHits = (entry.f ?? {}) as Record<string, number>;

    const lineState = new Map<number, boolean>();
    for (const [id, loc] of Object.entries(stmtMap)) {
      const ln = Number(loc?.start?.line ?? 0);
      if (!ln) continue;
      const hit = Number(stmtHits[id] ?? 0) > 0;
      lineState.set(ln, Boolean(lineState.get(ln) || hit));
    }
    const uncoveredLines = Array.from(lineState.entries())
      .filter(([, hit]) => !hit)
      .map(([ln]) => ln)
      .sort((a, b) => a - b);

    let branchesTotal = 0;
    let branchesCovered = 0;
    const uncoveredBranches: number[] = [];
    for (const [id, hitsArr] of Object.entries(branchHits)) {
      if (!Array.isArray(hitsArr)) continue;
      const brLine = Number(branchMap[id]?.line ?? 0);
      for (const h of hitsArr) {
        branchesTotal += 1;
        if (Number(h) > 0) branchesCovered += 1;
        else if (brLine && !uncoveredBranches.includes(brLine)) uncoveredBranches.push(brLine);
      }
    }

    let functionsTotal = 0;
    let functionsCovered = 0;
    const uncoveredFunctions: string[] = [];
    for (const [id, hits] of Object.entries(fnHits)) {
      functionsTotal += 1;
      if (Number(hits) > 0) functionsCovered += 1;
      else uncoveredFunctions.push(fnMap[id]?.name ?? `fn_${id}`);
    }

    results.push({
      filePath,
      linesTotal: lineState.size,
      linesCovered: Array.from(lineState.values()).filter(Boolean).length,
      uncoveredLines,
      branchesTotal,
      branchesCovered,
      uncoveredBranches: uncoveredBranches.sort((a, b) => a - b),
      functionsTotal,
      functionsCovered,
      uncoveredFunctions,
    });
  }

  return results;
}
