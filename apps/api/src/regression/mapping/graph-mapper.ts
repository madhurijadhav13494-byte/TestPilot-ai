import type {
  CandidateTestRecord,
  DependencyMappingInput,
  DependencyMappingResult,
  ImpactedFileMapping,
  MappedTestEntry,
} from './mapping.types';

function normalizePath(raw: string): string {
  return raw.trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

function stripExt(filePath: string): string {
  return filePath
    .toLowerCase()
    .replace(/\.(spec|test)\.[a-z0-9]+$/i, '')
    .replace(/_test\.[a-z0-9]+$/i, '')
    .replace(/\/test_([^/]+)\.[a-z0-9]+$/i, '/$1')
    .replace(/\.[a-z0-9]+$/i, '');
}

function basenameStem(filePath: string): string {
  const base = filePath.split('/').pop() ?? filePath;
  return stripExt(base);
}

function isTestFilePath(filePath: string): boolean {
  return /(\.(spec|test)\.[a-z0-9]+$|_test\.go$|\/test_[^/]+\.py$|^test_[^/]+\.py$)/i.test(
    filePath,
  );
}

export function mapChangedCodeToTests(input: DependencyMappingInput): DependencyMappingResult {
  const maxDepth = Math.max(1, Math.min(input.maxDepth ?? 4, 8));
  const changedFiles = Array.from(
    new Set(input.changedFiles.map(normalizePath).filter((p) => p.length > 0)),
  ).sort();

  // Map nodeId -> node
  const nodeById = new Map(input.nodes.map((n) => [n.id, n]));

  // Build reverse dependency graph: file -> files that import/call/depend on it
  const reverseDeps = new Map<string, Set<string>>();
  const addReverseEdge = (sourceFile: string, targetFile: string) => {
    const src = normalizePath(sourceFile);
    const tgt = normalizePath(targetFile);
    if (!src || !tgt || src === tgt) return;
    let set = reverseDeps.get(tgt);
    if (!set) {
      set = new Set<string>();
      reverseDeps.set(tgt, set);
    }
    set.add(src);
  };

  for (const edge of input.edges) {
    const sourceNode = nodeById.get(edge.sourceNodeId);
    const targetNode = nodeById.get(edge.targetNodeId);
    if (!sourceNode || !targetNode) continue;
    addReverseEdge(sourceNode.filePath, targetNode.filePath);
    if (edge.edgeType === 'tests' || edge.edgeType === 'covers') {
      addReverseEdge(sourceNode.filePath, targetNode.filePath);
    }
  }

  for (const dep of input.dependencies ?? []) {
    const target = dep.resolvedPath ?? (dep.isInternal ? dep.toModule : null);
    if (dep.fromFile && target) {
      addReverseEdge(dep.fromFile, target);
    }
  }

  // BFS from changedFiles across reverse dependency graph
  const visited = new Map<string, ImpactedFileMapping>();
  const queue: Array<{ filePath: string; depth: number; via: string[] }> = [];

  for (const file of changedFiles) {
    visited.set(file, {
      filePath: file,
      depth: 0,
      via: [file],
      impactType: 'direct',
    });
    queue.push({ filePath: file, depth: 0, via: [file] });
  }

  let maxDepthUsed = 0;
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxDepth) continue;

    // Match direct target path or extensionless stem for relative imports
    const candidates = new Set<string>([current.filePath]);
    const currentNoExt = stripExt(current.filePath);
    for (const key of reverseDeps.keys()) {
      if (stripExt(key) === currentNoExt || key.endsWith(`/${current.filePath}`)) {
        candidates.add(key);
      }
    }

    for (const key of candidates) {
      const dependents = reverseDeps.get(key);
      if (!dependents) continue;
      for (const dependent of dependents) {
        if (visited.has(dependent)) continue;
        const nextDepth = current.depth + 1;
        if (nextDepth > maxDepthUsed) maxDepthUsed = nextDepth;
        const nextVia = [...current.via, dependent];
        visited.set(dependent, {
          filePath: dependent,
          depth: nextDepth,
          via: nextVia,
          impactType: 'transitive',
        });
        queue.push({ filePath: dependent, depth: nextDepth, via: nextVia });
      }
    }
  }

  const impactedFiles = Array.from(visited.values()).sort((a, b) => {
    if (a.depth !== b.depth) return a.depth - b.depth;
    return a.filePath.localeCompare(b.filePath);
  });

  // Collect impacted endpoints and symbols from knowledge graph nodes
  const impactedEndpoints = new Set<string>();
  const impactedSymbols = new Set<string>();
  const graphTests: CandidateTestRecord[] = [];

  for (const node of input.nodes) {
    const filePath = normalizePath(node.filePath);
    if (node.nodeType === 'test') {
      graphTests.push({
        id: `graph-${node.id}`,
        target: filePath,
        name: node.name || filePath,
        category: 'unit',
        sourceType: 'graph_test_node',
      });
    }
    if (!visited.has(filePath)) continue;
    if (node.nodeType === 'endpoint') {
      impactedEndpoints.add(node.name);
    } else if (node.nodeType === 'function' || node.nodeType === 'class' || node.nodeType === 'model') {
      impactedSymbols.add(node.name);
    }
  }

  // Merge all known tests uniquely by target path (prefer saved_test / generated_test metadata)
  const testMap = new Map<string, CandidateTestRecord>();
  const mergeTest = (candidate: CandidateTestRecord) => {
    const target = normalizePath(candidate.target);
    if (!target) return;
    const prev = testMap.get(target);
    if (!prev || (prev.sourceType === 'graph_test_node' && candidate.sourceType !== 'graph_test_node')) {
      testMap.set(target, { ...candidate, target });
    } else if (candidate.previouslyFailed) {
      testMap.set(target, { ...prev, previouslyFailed: true });
    }
  };

  for (const t of graphTests) mergeTest(t);
  for (const t of input.candidateTests ?? []) mergeTest(t);

  const allKnownTests = Array.from(testMap.values()).sort((a, b) =>
    a.target.localeCompare(b.target),
  );

  // Map impacted files to tests
  const mappedTests: MappedTestEntry[] = [];
  for (const test of allKnownTests) {
    const directImpact = visited.get(test.target);
    if (directImpact) {
      mappedTests.push({
        id: test.id,
        target: test.target,
        name: test.name,
        category: test.category,
        sourceType: test.sourceType,
        sourceFile: test.sourceFile,
        depth: directImpact.depth,
        dependencyPath: directImpact.via,
        rationale:
          directImpact.depth === 0
            ? `Test file ${test.target} was directly modified.`
            : `Linked in knowledge graph ${directImpact.depth} hop(s) from ${directImpact.via[0]} via ${directImpact.via.join(' -> ')}.`,
        previouslyFailed: test.previouslyFailed,
      });
      continue;
    }

    if (test.sourceFile) {
      const normalizedSource = normalizePath(test.sourceFile);
      const sourceImpact = visited.get(normalizedSource);
      if (sourceImpact) {
        mappedTests.push({
          id: test.id,
          target: test.target,
          name: test.name,
          category: test.category,
          sourceType: test.sourceType,
          sourceFile: normalizedSource,
          depth: sourceImpact.depth,
          dependencyPath: [...sourceImpact.via, test.target],
          rationale:
            sourceImpact.depth === 0
              ? `Directly tests changed source file ${normalizedSource}.`
              : `Tests impacted file ${normalizedSource} (${sourceImpact.depth} hop(s) from ${sourceImpact.via[0]}).`,
          previouslyFailed: test.previouslyFailed,
        });
        continue;
      }
    }

    // Stem match against impacted files (e.g. smoke.controller.ts -> smoke.controller.spec.ts)
    const testStem = basenameStem(test.target);
    const stemMatch = impactedFiles.find((impact) => {
      if (isTestFilePath(impact.filePath)) return false;
      const impactStem = basenameStem(impact.filePath);
      return testStem.length >= 2 && (testStem === impactStem || testStem.startsWith(`${impactStem}.`));
    });
    if (stemMatch) {
      mappedTests.push({
        id: test.id,
        target: test.target,
        name: test.name,
        category: test.category,
        sourceType: test.sourceType,
        sourceFile: stemMatch.filePath,
        depth: stemMatch.depth,
        dependencyPath: [...stemMatch.via, test.target],
        rationale:
          stemMatch.depth === 0
            ? `Matches changed module ${stemMatch.filePath}.`
            : `Covers transitively impacted module ${stemMatch.filePath} (${stemMatch.depth} hop(s) from ${stemMatch.via[0]}).`,
        previouslyFailed: test.previouslyFailed,
      });
    }
  }

  mappedTests.sort((a, b) => {
    if (a.depth !== b.depth) return a.depth - b.depth;
    return a.target.localeCompare(b.target);
  });

  const directMatches = mappedTests.filter((m) => m.depth === 0).length;
  const transitiveMatches = mappedTests.filter((m) => m.depth > 0).length;

  return {
    changedFiles,
    impactedFiles,
    impactedEndpoints: Array.from(impactedEndpoints).sort(),
    impactedSymbols: Array.from(impactedSymbols).sort(),
    mappedTests,
    allKnownTests,
    graphStats: {
      nodesCount: input.nodes.length,
      edgesCount: input.edges.length,
      maxDepthUsed,
      directMatches,
      transitiveMatches,
    },
  };
}
