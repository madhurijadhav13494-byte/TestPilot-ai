import type {
  ChangedFunctionInfo,
  CommitDiffInput,
  CommitDiffRecord,
  CommitDiffResult,
  DiffChangeStatus,
  DiffFileChange,
} from './diff.types';

function normalizePath(raw: string): string {
  return raw.trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

function overlapsRange(
  lineStart: number,
  lineEnd: number,
  ranges?: Array<{ start: number; end: number }>,
): boolean {
  if (!ranges || ranges.length === 0) return true;
  return ranges.some((r) => lineStart <= r.end && lineEnd >= r.start);
}

function selectHeadCommits(input: CommitDiffInput): CommitDiffRecord[] {
  const { commits, baseRef, headRef, baseSha, headSha } = input;
  if (commits.length === 0) return [];

  const matched = commits.filter((c) => {
    if (headSha && c.sha === headSha) return true;
    if (baseSha && c.sha === baseSha) return false;
    if (headRef && c.branch && c.branch === headRef && headRef !== baseRef) {
      return true;
    }
    return false;
  });

  if (matched.length > 0) return matched;

  // Fallback: if refs are identical or branch metadata is absent, exclude explicit baseSha
  if (baseSha) {
    const nonBase = commits.filter((c) => c.sha !== baseSha);
    if (nonBase.length > 0) return nonBase;
  }

  return commits.slice(0, 1);
}

function mergeStatus(existing: DiffChangeStatus | undefined, next: DiffChangeStatus): DiffChangeStatus {
  if (!existing) return next;
  if (existing === 'added' && next === 'removed') return 'modified';
  if (existing === 'removed' && next === 'added') return 'modified';
  if (existing === next) return existing;
  return 'modified';
}

export function compareCommitToBase(input: CommitDiffInput): CommitDiffResult {
  const fileMap = new Map<string, { status: DiffChangeStatus; commits: Set<string> }>();
  const recordFile = (rawPath: string, status: DiffChangeStatus, sha: string) => {
    const path = normalizePath(rawPath);
    if (!path) return;
    const prev = fileMap.get(path);
    if (prev) {
      prev.status = mergeStatus(prev.status, status);
      if (sha) prev.commits.add(sha);
    } else {
      fileMap.set(path, {
        status,
        commits: new Set(sha ? [sha] : []),
      });
    }
  };

  const headCommits = selectHeadCommits(input);
  const comparedCommits = headCommits.map((c) => c.sha);

  for (const commit of headCommits) {
    for (const f of commit.addedFiles ?? []) recordFile(f, 'added', commit.sha);
    for (const f of commit.modifiedFiles ?? []) recordFile(f, 'modified', commit.sha);
    for (const f of commit.removedFiles ?? []) recordFile(f, 'removed', commit.sha);
    for (const f of commit.changedFiles ?? []) {
      const normalized = normalizePath(f);
      if (normalized && !fileMap.has(normalized)) {
        recordFile(normalized, 'modified', commit.sha);
      }
    }
  }

  for (const explicit of input.explicitChangedFiles ?? []) {
    const normalized = normalizePath(explicit);
    if (normalized && !fileMap.has(normalized)) {
      recordFile(normalized, 'modified', input.headSha ?? 'explicit');
    }
  }

  const changedFiles: DiffFileChange[] = Array.from(fileMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, entry]) => ({
      path,
      status: entry.status,
      commits: Array.from(entry.commits),
      ...(input.changedLineRangesByFile?.[path]
        ? { changedLineRanges: input.changedLineRangesByFile[path] }
        : {}),
    }));

  const changedSet = new Set(changedFiles.map((f) => f.path));
  const changedFunctions: ChangedFunctionInfo[] = [];
  const seenKey = new Set<string>();

  const pushSymbol = (item: ChangedFunctionInfo) => {
    const key = `${item.kind}:${item.filePath}:${item.name}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    changedFunctions.push(item);
  };

  for (const fn of input.functions ?? []) {
    const filePath = normalizePath(fn.filePath);
    if (!changedSet.has(filePath)) continue;
    const ranges = input.changedLineRangesByFile?.[filePath];
    if (!overlapsRange(fn.lineStart, fn.lineEnd, ranges)) continue;
    pushSymbol({
      name: fn.name,
      filePath,
      lineStart: fn.lineStart,
      lineEnd: fn.lineEnd,
      kind: 'function',
      reason:
        ranges && ranges.length > 0
          ? `Overlaps changed line range in ${filePath}`
          : `Defined in changed file ${filePath}`,
      cyclomaticComplexity: fn.cyclomaticComplexity,
    });
  }

  for (const cls of input.classes ?? []) {
    const filePath = normalizePath(cls.filePath);
    if (!changedSet.has(filePath)) continue;
    const ranges = input.changedLineRangesByFile?.[filePath];
    if (!overlapsRange(cls.lineStart, cls.lineEnd, ranges)) continue;
    pushSymbol({
      name: cls.name,
      filePath,
      lineStart: cls.lineStart,
      lineEnd: cls.lineEnd,
      kind: 'class',
      reason: `Class defined in changed file ${filePath}`,
    });
    for (const method of cls.methods ?? []) {
      pushSymbol({
        name: `${cls.name}.${method}`,
        filePath,
        lineStart: cls.lineStart,
        lineEnd: cls.lineEnd,
        kind: 'method',
        reason: `Method on class ${cls.name} in changed file ${filePath}`,
      });
    }
  }

  for (const ep of input.endpoints ?? []) {
    const filePath = normalizePath(ep.filePath);
    if (!changedSet.has(filePath)) continue;
    const ranges = input.changedLineRangesByFile?.[filePath];
    if (!overlapsRange(ep.line, ep.line, ranges)) continue;
    pushSymbol({
      name: `${ep.method} ${ep.path}`,
      filePath,
      lineStart: ep.line,
      lineEnd: ep.line,
      kind: 'endpoint',
      reason: `${ep.framework} endpoint exposed by changed file ${filePath}`,
    });
  }

  const addedCount = changedFiles.filter((f) => f.status === 'added').length;
  const modifiedCount = changedFiles.filter((f) => f.status === 'modified').length;
  const removedCount = changedFiles.filter((f) => f.status === 'removed').length;

  return {
    baseRef: input.baseRef,
    headRef: input.headRef,
    baseSha: input.baseSha ?? null,
    headSha: input.headSha ?? headCommits[0]?.sha ?? null,
    comparedCommits,
    changedFiles,
    changedFilePaths: changedFiles.map((f) => f.path),
    changedFunctions,
    summary: {
      addedCount,
      modifiedCount,
      removedCount,
      totalChangedFiles: changedFiles.length,
      totalChangedFunctions: changedFunctions.length,
    },
  };
}
