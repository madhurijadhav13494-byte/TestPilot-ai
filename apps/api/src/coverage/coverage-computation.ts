import type { ParsedFileCoverage } from '../adapters/coverage';
import type {
  CoverageMetrics,
  CoverageRatio,
  ModuleCoverageItem,
  UncoveredCodeItem,
} from './coverage.types';

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function makeRatio(covered: number, total: number): CoverageRatio {
  if (total <= 0) {
    return { total: 0, covered: 0, percent: 100 };
  }
  const safeCovered = Math.max(0, Math.min(covered, total));
  return {
    total,
    covered: safeCovered,
    percent: round1((safeCovered / total) * 100),
  };
}

export function deriveModuleName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/').replace(/^\.\//, '');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? 'root';
  if (parts.length === 2) return parts[0];
  return `${parts[0]}/${parts[1]}`;
}

export function compressLineRanges(lines: number[]): string[] {
  if (lines.length === 0) return [];
  const sorted = Array.from(new Set(lines)).sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let end = sorted[0];

  for (let i = 1; i < sorted.length; i += 1) {
    const current = sorted[i];
    if (current === end + 1) {
      end = current;
    } else {
      ranges.push(start === end ? `${start}` : `${start}-${end}`);
      start = current;
      end = current;
    }
  }
  ranges.push(start === end ? `${start}` : `${start}-${end}`);
  return ranges;
}

export interface ComputedCoverage {
  metrics: CoverageMetrics;
  modules: ModuleCoverageItem[];
  uncoveredCode: UncoveredCodeItem[];
}

export function computeCoverageMetrics(files: ParsedFileCoverage[]): ComputedCoverage {
  let linesTotal = 0;
  let linesCovered = 0;
  let branchesTotal = 0;
  let branchesCovered = 0;
  let functionsTotal = 0;
  let functionsCovered = 0;

  const moduleAgg = new Map<
    string,
    {
      filesCount: number;
      linesTotal: number;
      linesCovered: number;
      branchesTotal: number;
      branchesCovered: number;
      functionsTotal: number;
      functionsCovered: number;
      uncoveredLinesCount: number;
    }
  >();

  const uncoveredCode: UncoveredCodeItem[] = [];

  for (const file of files) {
    linesTotal += file.linesTotal;
    linesCovered += Math.min(file.linesCovered, file.linesTotal);
    branchesTotal += file.branchesTotal;
    branchesCovered += Math.min(file.branchesCovered, file.branchesTotal);
    functionsTotal += file.functionsTotal;
    functionsCovered += Math.min(file.functionsCovered, file.functionsTotal);

    const modName = deriveModuleName(file.filePath);
    const existing = moduleAgg.get(modName) ?? {
      filesCount: 0,
      linesTotal: 0,
      linesCovered: 0,
      branchesTotal: 0,
      branchesCovered: 0,
      functionsTotal: 0,
      functionsCovered: 0,
      uncoveredLinesCount: 0,
    };
    existing.filesCount += 1;
    existing.linesTotal += file.linesTotal;
    existing.linesCovered += Math.min(file.linesCovered, file.linesTotal);
    existing.branchesTotal += file.branchesTotal;
    existing.branchesCovered += Math.min(file.branchesCovered, file.branchesTotal);
    existing.functionsTotal += file.functionsTotal;
    existing.functionsCovered += Math.min(file.functionsCovered, file.functionsTotal);
    const missedLines = Math.max(
      file.uncoveredLines.length,
      Math.max(0, file.linesTotal - file.linesCovered),
    );
    existing.uncoveredLinesCount += missedLines;
    moduleAgg.set(modName, existing);

    const missingCount =
      file.uncoveredLines.length + file.uncoveredBranches.length + file.uncoveredFunctions.length;
    const effectiveMissing = Math.max(missingCount, Math.max(0, file.linesTotal - file.linesCovered));

    if (effectiveMissing > 0) {
      const pct = file.linesTotal > 0 ? (file.linesCovered / file.linesTotal) * 100 : 100;
      const risk: 'high' | 'medium' | 'low' =
        pct < 60 || effectiveMissing >= 15 ? 'high' : pct < 80 || effectiveMissing >= 5 ? 'medium' : 'low';
      uncoveredCode.push({
        filePath: file.filePath,
        module: modName,
        uncoveredLines: [...file.uncoveredLines].sort((a, b) => a - b),
        uncoveredLineRanges: compressLineRanges(file.uncoveredLines),
        uncoveredBranches: [...file.uncoveredBranches].sort((a, b) => a - b),
        uncoveredFunctions: [...file.uncoveredFunctions],
        missingCount: effectiveMissing,
        risk,
      });
    }
  }

  const modules: ModuleCoverageItem[] = Array.from(moduleAgg.entries())
    .map(([modName, agg]) => ({
      module: modName,
      filesCount: agg.filesCount,
      line: makeRatio(agg.linesCovered, agg.linesTotal),
      branch: makeRatio(agg.branchesCovered, agg.branchesTotal),
      function: makeRatio(agg.functionsCovered, agg.functionsTotal),
      uncoveredLinesCount: agg.uncoveredLinesCount,
    }))
    .sort((a, b) => a.line.percent - b.line.percent);

  const modulesTotal = modules.length;
  const modulesCovered = modules.filter((m) => m.line.percent >= 70).length;

  const line = makeRatio(linesCovered, linesTotal);
  const branch = makeRatio(branchesCovered, branchesTotal);
  const fn = makeRatio(functionsCovered, functionsTotal);
  const modRatio = makeRatio(modulesCovered, modulesTotal);

  const overallPercent = round1(
    line.percent * 0.4 + branch.percent * 0.3 + fn.percent * 0.2 + modRatio.percent * 0.1,
  );

  uncoveredCode.sort((a, b) => b.missingCount - a.missingCount);

  return {
    metrics: {
      line,
      branch,
      function: fn,
      module: modRatio,
      overallPercent,
    },
    modules,
    uncoveredCode,
  };
}
