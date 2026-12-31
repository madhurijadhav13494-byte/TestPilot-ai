import { describe, expect, it } from 'vitest';
import { mapChangedCodeToTests } from './graph-mapper';

describe('mapChangedCodeToTests (T072)', () => {
  it('maps changed files transitively to test nodes via knowledge graph edges', () => {
    const result = mapChangedCodeToTests({
      changedFiles: ['src/auth/token.ts'],
      nodes: [
        { id: 'n1', nodeType: 'file', name: 'token.ts', filePath: 'src/auth/token.ts' },
        { id: 'n2', nodeType: 'file', name: 'auth.service.ts', filePath: 'src/auth/auth.service.ts' },
        { id: 'n3', nodeType: 'endpoint', name: 'POST /auth/login', filePath: 'src/auth/auth.controller.ts' },
        { id: 'n4', nodeType: 'test', name: 'auth.service.spec.ts', filePath: 'src/auth/auth.service.spec.ts' },
        { id: 'n5', nodeType: 'test', name: 'footer.spec.ts', filePath: 'src/ui/footer.spec.ts' },
      ],
      edges: [
        { sourceNodeId: 'n2', targetNodeId: 'n1', edgeType: 'imports' },
        { sourceNodeId: 'n3', targetNodeId: 'n2', edgeType: 'depends_on' },
        { sourceNodeId: 'n4', targetNodeId: 'n2', edgeType: 'imports' },
      ],
      candidateTests: [
        {
          id: 'saved-1',
          target: 'src/auth/auth.service.spec.ts',
          name: 'AuthService verifies JWT tokens',
          category: 'integration',
          sourceType: 'saved_test',
        },
        {
          id: 'saved-2',
          target: 'src/ui/footer.spec.ts',
          name: 'renders footer',
          category: 'unit',
          sourceType: 'saved_test',
        },
      ],
    });

    expect(result.impactedEndpoints).toEqual(['POST /auth/login']);
    expect(result.mappedTests).toHaveLength(1);
    expect(result.mappedTests[0].target).toBe('src/auth/auth.service.spec.ts');
    expect(result.mappedTests[0].depth).toBe(2);
    expect(result.mappedTests[0].dependencyPath).toEqual([
      'src/auth/token.ts',
      'src/auth/auth.service.ts',
      'src/auth/auth.service.spec.ts',
    ]);
    expect(result.allKnownTests).toHaveLength(2);
  });

  it('handles dependency cycles safely without infinite looping', () => {
    const result = mapChangedCodeToTests({
      changedFiles: ['src/a.ts'],
      nodes: [
        { id: 'a', nodeType: 'file', name: 'a.ts', filePath: 'src/a.ts' },
        { id: 'b', nodeType: 'file', name: 'b.ts', filePath: 'src/b.ts' },
        { id: 't', nodeType: 'test', name: 'b.spec.ts', filePath: 'src/b.spec.ts' },
      ],
      edges: [
        { sourceNodeId: 'b', targetNodeId: 'a', edgeType: 'imports' },
        { sourceNodeId: 'a', targetNodeId: 'b', edgeType: 'imports' },
        { sourceNodeId: 't', targetNodeId: 'b', edgeType: 'imports' },
      ],
    });

    expect(result.impactedFiles.map((f) => f.filePath)).toEqual(['src/a.ts', 'src/b.ts', 'src/b.spec.ts']);
    expect(result.mappedTests.map((m) => m.target)).toEqual(['src/b.spec.ts']);
  });
});
