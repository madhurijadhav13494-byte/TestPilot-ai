import type {
  AnalysisFileInput,
  ComplexityReport,
  FileComplexityMetric,
  ParsedFunction,
} from '../analysis.types';
import { detectLanguageForFile } from '../detect';
import { computeCyclomaticForSnippet } from '../parsers';

function classifyRisk(complexity: number): FileComplexityMetric['riskLevel'] {
  if (complexity >= 25) return 'critical';
  if (complexity >= 15) return 'high';
  if (complexity >= 8) return 'medium';
  return 'low';
}

function computeMaintainability(codeLines: number, complexity: number): number {
  const loc = Math.max(1, codeLines);
  const raw = 100 - Math.log2(loc) * 4.5 - complexity * 1.4;
  return Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
}

export function analyzeComplexity(
  files: AnalysisFileInput[],
  functions: ParsedFunction[],
): ComplexityReport {
  const fnCountByFile = new Map<string, number>();
  for (const fn of functions) {
    fnCountByFile.set(fn.filePath, (fnCountByFile.get(fn.filePath) ?? 0) + 1);
  }

  const metrics: FileComplexityMetric[] = files.map((file) => {
    const lines = file.content.split(/\r?\n/);
    let blankLines = 0;
    let commentLines = 0;
    let codeLines = 0;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        blankLines += 1;
      } else if (
        trimmed.startsWith('//') ||
        trimmed.startsWith('/*') ||
        trimmed.startsWith('*') ||
        trimmed.startsWith('#') ||
        trimmed.startsWith('--')
      ) {
        commentLines += 1;
      } else {
        codeLines += 1;
      }
    }

    const cyclomaticComplexity = computeCyclomaticForSnippet(file.content);
    const maintainabilityIndex = computeMaintainability(codeLines, cyclomaticComplexity);

    return {
      filePath: file.path,
      language: detectLanguageForFile(file.path),
      totalLines: lines.length,
      codeLines,
      commentLines,
      blankLines,
      cyclomaticComplexity,
      functionCount: fnCountByFile.get(file.path) ?? 0,
      maintainabilityIndex,
      riskLevel: classifyRisk(cyclomaticComplexity),
    };
  });

  const totalFiles = metrics.length;
  const totalLines = metrics.reduce((acc, m) => acc + m.totalLines, 0);
  const totalCodeLines = metrics.reduce((acc, m) => acc + m.codeLines, 0);
  const sumComplexity = metrics.reduce((acc, m) => acc + m.cyclomaticComplexity, 0);
  const maxCyclomaticComplexity = metrics.reduce(
    (max, m) => Math.max(max, m.cyclomaticComplexity),
    0,
  );
  const sumMi = metrics.reduce((acc, m) => acc + m.maintainabilityIndex, 0);

  return {
    totalFiles,
    totalLines,
    totalCodeLines,
    averageCyclomaticComplexity:
      totalFiles > 0 ? Math.round((sumComplexity / totalFiles) * 10) / 10 : 0,
    maxCyclomaticComplexity,
    averageMaintainabilityIndex:
      totalFiles > 0 ? Math.round((sumMi / totalFiles) * 10) / 10 : 100,
    highRiskFiles: metrics
      .filter((m) => m.riskLevel === 'high' || m.riskLevel === 'critical')
      .map((m) => m.filePath),
    files: metrics,
  };
}
