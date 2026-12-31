import { describe, expect, it } from 'vitest';
import { compareCommitToBase } from './commit-diff';

describe('compareCommitToBase (T071)', () => {
  it('identifies added/modified/removed files between head and base and maps changed functions', () => {
    const result = compareCommitToBase({
      baseRef: 'main',
      headRef: 'feature/auth',
      baseSha: 'base111',
      headSha: 'head222',
      commits: [
        {
          sha: 'base111',
          branch: 'main',
          addedFiles: ['src/unchanged.ts'],
        },
        {
          sha: 'head222',
          branch: 'feature/auth',
          addedFiles: ['src/new-helper.ts'],
          modifiedFiles: ['src/auth.service.ts'],
          removedFiles: ['src/legacy.ts'],
        },
      ],
      functions: [
        {
          name: 'verifyJwt',
          filePath: 'src/auth.service.ts',
          lineStart: 10,
          lineEnd: 30,
          params: ['token'],
          isAsync: false,
          isExported: true,
          cyclomaticComplexity: 4,
          language: 'TypeScript',
        },
        {
          name: 'unrelated',
          filePath: 'src/unchanged.ts',
          lineStart: 1,
          lineEnd: 5,
          params: [],
          isAsync: false,
          isExported: true,
          cyclomaticComplexity: 1,
          language: 'TypeScript',
        },
      ],
      endpoints: [
        {
          method: 'POST',
          path: '/auth/login',
          handler: 'login',
          framework: 'NestJS',
          filePath: 'src/auth.service.ts',
          line: 40,
        },
      ],
    });

    expect(result.changedFilePaths).toEqual([
      'src/auth.service.ts',
      'src/legacy.ts',
      'src/new-helper.ts',
    ]);
    expect(result.summary).toEqual({
      addedCount: 1,
      modifiedCount: 1,
      removedCount: 1,
      totalChangedFiles: 3,
      totalChangedFunctions: 2,
    });
    expect(result.changedFunctions.map((f) => f.name)).toEqual(['verifyJwt', 'POST /auth/login']);
  });

  it('filters changed functions by line range overlap when supplied', () => {
    const result = compareCommitToBase({
      baseRef: 'main',
      headRef: 'HEAD',
      commits: [],
      explicitChangedFiles: ['src/math.ts'],
      changedLineRangesByFile: {
        'src/math.ts': [{ start: 12, end: 18 }],
      },
      functions: [
        {
          name: 'add',
          filePath: 'src/math.ts',
          lineStart: 1,
          lineEnd: 5,
          params: ['a', 'b'],
          isAsync: false,
          isExported: true,
          cyclomaticComplexity: 1,
          language: 'TypeScript',
        },
        {
          name: 'divide',
          filePath: 'src/math.ts',
          lineStart: 10,
          lineEnd: 20,
          params: ['a', 'b'],
          isAsync: false,
          isExported: true,
          cyclomaticComplexity: 2,
          language: 'TypeScript',
        },
      ],
    });

    expect(result.changedFunctions.map((f) => f.name)).toEqual(['divide']);
  });
});
