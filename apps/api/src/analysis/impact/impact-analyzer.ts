import type {
  IdentifiedEndpoint,
  IdentifiedModel,
  ModuleDependencyEdge,
  ParsedClass,
  ParsedFunction,
} from '../analysis.types';
import type {
  ImpactAnalysisSummaryStats,
  ImpactedEndpointItem,
  ImpactedFileItem,
  ImpactedModelItem,
  ImpactedSymbolItem,
  ImpactedTestItem,
  ImpactRecommendedScope,
  ImpactRiskLevel,
} from './impact-analysis.types';

export interface ImpactAnalyzerNode {
  nodeType: string;
  name: string;
  filePath: string;
}

export interface ImpactAnalyzerEdge {
  sourceFilePath: string;
  targetFilePath: string;
  edgeType: string;
}

export interface ImpactAnalyzerGeneratedTest {
  category: string;
  title: string;
  targetFile?: string | null;
}

export interface ImpactAnalyzerInput {
  changedFiles: string[];
  functions: ParsedFunction[];
  classes: ParsedClass[];
  endpoints: IdentifiedEndpoint[];
  models: IdentifiedModel[];
  dependencies: ModuleDependencyEdge[];
  graphEdges?: ImpactAnalyzerEdge[];
  generatedTests?: ImpactAnalyzerGeneratedTest[];
  maxDepth?: number;
}

export interface ImpactAnalyzerOutput {
  changedFiles: string[];
  impactedFiles: ImpactedFileItem[];
  impactedSymbols: ImpactedSymbolItem[];
  impactedEndpoints: ImpactedEndpointItem[];
  impactedModels: ImpactedModelItem[];
  impactedTests: ImpactedTestItem[];
  riskScore: number;
  riskLevel: ImpactRiskLevel;
  recommendedScope: ImpactRecommendedScope;
  summary: ImpactAnalysisSummaryStats;
}

function normalizePath(raw: string): string {
  return raw.trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

function deriveCandidatePaths(target: string): string[] {
  const clean = normalizePath(target);
  const candidates = [clean];
  const extMatch = clean.match(/^(.*)\.(ts|tsx|js|jsx|mjs|cjs)$/);
  if (extMatch) {
    candidates.push(extMatch[1]);
    if (extMatch[1].endsWith('/index')) {
      candidates.push(extMatch[1].slice(0, -'/index'.length));
    }
  }
  return candidates;
}

function suggestTestFileFor(filePath: string): string {
  const normalized = normalizePath(filePath);
  if (/\.(spec|test)\.[a-z0-9]+$/i.test(normalized)) {
    return normalized;
  }
  const match = normalized.match(/^(.*)\.(ts|tsx|js|jsx|py|go)$/);
  if (match) {
    if (match[2] === 'py') {
      const parts = match[1].split('/');
      const name = parts.pop() ?? 'module';
      return [...parts, `test_${name}.py`].join('/');
    }
    if (match[2] === 'go') {
      return `${match[1]}_test.go`;
    }
    return `${match[1]}.spec.${match[2]}`;
  }
  return `${normalized}.spec.ts`;
}

function isSensitivePath(filePath: string): boolean {
  return /(auth|rbac|security|migration|schema|payment|billing|webhook|secret|permission|database|db\/)/i.test(
    filePath,
  );
}

export function analyzeImpact(input: ImpactAnalyzerInput): ImpactAnalyzerOutput {
  const maxDepth = input.maxDepth ?? 4;
  const changedSet = new Set<string>();
  for (const file of input.changedFiles) {
    const clean = normalizePath(file);
    if (clean.length > 0) {
      changedSet.add(clean);
    }
  }
  const changedFiles = Array.from(changedSet).sort();

  // Build reverse dependency map: target -> set of source files that import/depend on it
  const reverseDeps = new Map<string, Set<string>>();
  const addReverseEdge = (source: string, target: string) => {
    const src = normalizePath(source);
    const tgt = normalizePath(target);
    if (!src || !tgt || src === tgt) return;
    for (const candidate of deriveCandidatePaths(tgt)) {
      if (!reverseDeps.has(candidate)) {
        reverseDeps.set(candidate, new Set());
      }
      reverseDeps.get(candidate)!.add(src);
    }
  };

  for (const dep of input.dependencies) {
    if (dep.isInternal && dep.resolvedPath) {
      addReverseEdge(dep.fromFile, dep.resolvedPath);
    } else if (dep.isInternal) {
      addReverseEdge(dep.fromFile, dep.toModule);
    }
  }

  for (const edge of input.graphEdges ?? []) {
    if (
      edge.edgeType === 'depends_on' ||
      edge.edgeType === 'calls' ||
      edge.edgeType === 'uses_model'
    ) {
      addReverseEdge(edge.sourceFilePath, edge.targetFilePath);
    }
  }

  const impactedMap = new Map<string, ImpactedFileItem>();
  const queue: Array<{ path: string; depth: number }> = [];

  for (const file of changedFiles) {
    impactedMap.set(file, {
      path: file,
      reason: 'direct_change',
      depth: 0,
      triggeredBy: [file],
    });
    queue.push({ path: file, depth: 0 });
  }

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxDepth) continue;

    const dependents = new Set<string>();
    for (const key of deriveCandidatePaths(current.path)) {
      for (const depFile of reverseDeps.get(key) ?? []) {
        dependents.add(depFile);
      }
    }

    for (const depFile of dependents) {
      const existing = impactedMap.get(depFile);
      if (existing) {
        if (!existing.triggeredBy.includes(current.path) && existing.reason !== 'direct_change') {
          existing.triggeredBy.push(current.path);
        }
        continue;
      }
      impactedMap.set(depFile, {
        path: depFile,
        reason: 'dependent_module',
        depth: current.depth + 1,
        triggeredBy: [current.path],
      });
      queue.push({ path: depFile, depth: current.depth + 1 });
    }
  }

  const impactedFiles = Array.from(impactedMap.values()).sort(
    (a, b) => a.depth - b.depth || a.path.localeCompare(b.path),
  );

  const reasonFor = (filePath: string): 'direct_change' | 'dependent_module' | null => {
    const item = impactedMap.get(normalizePath(filePath));
    return item ? item.reason : null;
  };

  const impactedSymbols: ImpactedSymbolItem[] = [];
  for (const fn of input.functions) {
    const reason = reasonFor(fn.filePath);
    if (reason) {
      impactedSymbols.push({
        name: fn.name,
        nodeType: 'function',
        filePath: normalizePath(fn.filePath),
        reason,
      });
    }
  }
  for (const cls of input.classes) {
    const reason = reasonFor(cls.filePath);
    if (reason) {
      impactedSymbols.push({
        name: cls.name,
        nodeType: 'class',
        filePath: normalizePath(cls.filePath),
        reason,
      });
    }
  }

  const impactedEndpoints: ImpactedEndpointItem[] = [];
  for (const ep of input.endpoints) {
    const reason = reasonFor(ep.filePath);
    if (reason) {
      impactedEndpoints.push({
        method: ep.method,
        path: ep.path,
        handler: ep.handler,
        framework: ep.framework,
        filePath: normalizePath(ep.filePath),
        reason,
      });
    }
  }

  const impactedModels: ImpactedModelItem[] = [];
  for (const model of input.models) {
    const reason = reasonFor(model.filePath);
    if (reason) {
      impactedModels.push({
        name: model.name,
        kind: model.kind,
        filePath: normalizePath(model.filePath),
        reason,
      });
    }
  }

  const testSet = new Set<string>();
  const impactedTests: ImpactedTestItem[] = [];

  for (const fileItem of impactedFiles) {
    const testTarget = suggestTestFileFor(fileItem.path);
    if (!testSet.has(testTarget)) {
      testSet.add(testTarget);
      impactedTests.push({
        target: testTarget,
        category: /\.sql$/i.test(fileItem.path)
          ? 'db-validation'
          : /controller|route|handler/i.test(fileItem.path)
            ? 'api'
            : /page|component|\.tsx$/i.test(fileItem.path)
              ? 'e2e'
              : 'unit',
        sourceFile: fileItem.path,
        reason:
          fileItem.reason === 'direct_change'
            ? 'Directly changed file'
            : `Transitively depends on ${fileItem.triggeredBy.join(', ')}`,
      });
    }
  }

  for (const genTest of input.generatedTests ?? []) {
    const targetFile = genTest.targetFile ? normalizePath(genTest.targetFile) : '';
    const matchesImpacted = targetFile && impactedMap.has(targetFile);
    if (matchesImpacted && !testSet.has(genTest.title)) {
      testSet.add(genTest.title);
      impactedTests.push({
        target: genTest.title,
        category: genTest.category,
        sourceFile: targetFile,
        reason: 'Generated test targeting impacted file',
      });
    }
  }

  const transitiveDependentsCount = impactedFiles.filter(
    (item) => item.reason === 'dependent_module',
  ).length;
  const sensitiveCount = impactedFiles.filter((item) => isSensitivePath(item.path)).length;

  let rawRisk =
    changedFiles.length * 8 +
    transitiveDependentsCount * 10 +
    impactedEndpoints.length * 10 +
    impactedModels.length * 12 +
    sensitiveCount * 15;
  if (changedFiles.length === 0) {
    rawRisk = 0;
  }
  const riskScore = Math.min(100, rawRisk);

  const riskLevel: ImpactRiskLevel =
    riskScore >= 75
      ? 'critical'
      : riskScore >= 50
        ? 'high'
        : riskScore >= 25
          ? 'medium'
          : 'low';

  const recommendedScope: ImpactRecommendedScope =
    riskLevel === 'critical' || impactedModels.length >= 2 || impactedFiles.length >= 10
      ? 'full_suite'
      : riskLevel === 'high' || transitiveDependentsCount > 0 || impactedEndpoints.length > 0
        ? 'expanded'
        : 'targeted';

  return {
    changedFiles,
    impactedFiles,
    impactedSymbols,
    impactedEndpoints,
    impactedModels,
    impactedTests,
    riskScore,
    riskLevel,
    recommendedScope,
    summary: {
      changedFilesCount: changedFiles.length,
      impactedFilesCount: impactedFiles.length,
      directChangesCount: changedFiles.length,
      transitiveDependentsCount,
      impactedSymbolsCount: impactedSymbols.length,
      impactedEndpointsCount: impactedEndpoints.length,
      impactedModelsCount: impactedModels.length,
      impactedTestsCount: impactedTests.length,
    },
  };
}
