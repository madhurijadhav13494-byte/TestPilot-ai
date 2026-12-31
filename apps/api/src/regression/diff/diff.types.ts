import type { IdentifiedEndpoint, ParsedClass, ParsedFunction } from '../../analysis';

export type DiffChangeStatus = 'added' | 'modified' | 'removed';

export interface CommitDiffRecord {
  sha: string;
  branch?: string | null;
  message?: string;
  addedFiles?: string[];
  modifiedFiles?: string[];
  removedFiles?: string[];
  changedFiles?: string[];
  committedAt?: string | null;
}

export interface DiffFileChange {
  path: string;
  status: DiffChangeStatus;
  commits: string[];
  changedLineRanges?: Array<{ start: number; end: number }>;
}

export interface ChangedFunctionInfo {
  name: string;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  kind: 'function' | 'method' | 'class' | 'endpoint';
  reason: string;
  cyclomaticComplexity?: number;
}

export interface CommitDiffInput {
  baseRef: string;
  headRef: string;
  baseSha?: string | null;
  headSha?: string | null;
  commits: CommitDiffRecord[];
  explicitChangedFiles?: string[];
  functions?: ParsedFunction[];
  classes?: ParsedClass[];
  endpoints?: IdentifiedEndpoint[];
  changedLineRangesByFile?: Record<string, Array<{ start: number; end: number }>>;
}

export interface CommitDiffResult {
  baseRef: string;
  headRef: string;
  baseSha: string | null;
  headSha: string | null;
  comparedCommits: string[];
  changedFiles: DiffFileChange[];
  changedFilePaths: string[];
  changedFunctions: ChangedFunctionInfo[];
  summary: {
    addedCount: number;
    modifiedCount: number;
    removedCount: number;
    totalChangedFiles: number;
    totalChangedFunctions: number;
  };
}
