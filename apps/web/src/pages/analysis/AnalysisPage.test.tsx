import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AnalysisPage } from './AnalysisPage';
import { KnowledgeGraphPage } from './graph/KnowledgeGraphPage';

const mockUser = {
  id: 'user-1',
  email: 'alice@example.com',
  name: 'Alice Tester',
  avatarUrl: null,
  githubConnected: false,
  createdAt: '2026-12-31T10:00:00.000Z',
};

describe('AnalysisPage & KnowledgeGraphPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders unauthenticated state with required test ids and heading', () => {
    render(
      <AnalysisPage
        currentUser={null}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
        onOpenGraph={vi.fn()}
      />,
    );

    expect(screen.getByTestId('module-page-analysis')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Code Analysis' })).toBeInTheDocument();
    expect(screen.getByTestId('module-empty-state')).toBeInTheDocument();
  });

  it('runs code analysis and renders languages, frameworks, symbols, endpoints, and models', async () => {
    const onOpenGraph = vi.fn();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/api/v1/orgs')) {
        return new Response(
          JSON.stringify({
            organizations: [{ orgId: 'org-1', id: 'org-1', name: 'Alpha', role: 'admin' }],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/orgs/org-1/repositories')) {
        return new Response(
          JSON.stringify({
            repositories: [{ id: 'repo-1', fullName: 'alpha/api' }],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/repositories/repo-1/analysis') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ repositoryId: 'repo-1', analyses: [] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/repositories/repo-1/analysis') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'an-1',
            analysisId: 'an-1',
            organizationId: 'org-1',
            repositoryId: 'repo-1',
            workerJobId: 'job-1',
            branch: 'main',
            commitSha: null,
            status: 'completed',
            languages: [{ name: 'TypeScript', fileCount: 2, percentage: 100, extensions: ['.ts'] }],
            frameworks: [{ name: 'NestJS', category: 'backend', confidence: 'high', evidence: ['src/app.ts'] }],
            functions: [{ name: 'listUsers', filePath: 'src/users.ts', lineStart: 1, lineEnd: 5, params: [], isAsync: true, isExported: true, language: 'TypeScript', cyclomaticComplexity: 2 }],
            classes: [{ name: 'UsersService', filePath: 'src/users.ts', lineStart: 6, lineEnd: 12, extendsName: null, methods: ['findAll'], isExported: true, language: 'TypeScript' }],
            dependencies: [{ fromFile: 'src/app.ts', toModule: './users', isInternal: true, resolvedPath: 'src/users' }],
            endpoints: [{ method: 'GET', path: '/users', handler: 'listUsers', framework: 'NestJS', filePath: 'src/users.ts', line: 1 }],
            models: [{ name: 'users', kind: 'sql_table', fields: ['id', 'email'], filePath: 'db/0001.sql', line: 1 }],
            complexity: { totalFiles: 2, totalLines: 50, totalCodeLines: 40, averageCyclomaticComplexity: 2, maxCyclomaticComplexity: 2, averageMaintainabilityIndex: 82, highRiskFiles: [] },
            summary: { filesAnalyzed: 2, functionsCount: 1, classesCount: 1, dependenciesCount: 1, endpointsCount: 1, modelsCount: 1, nodesCount: 6, edgesCount: 5 },
            createdAt: '2026-12-31T10:00:00.000Z',
          }),
          { status: 201 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    render(
      <AnalysisPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
        onOpenGraph={onOpenGraph}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('run-analysis-button')).not.toBeDisabled();
    });
    fireEvent.click(screen.getByTestId('run-analysis-button'));

    await waitFor(() => {
      expect(screen.getByTestId('analysis-results-grid')).toBeInTheDocument();
      expect(screen.getByTestId('analysis-languages-card')).toHaveTextContent('NestJS');
      expect(screen.getByTestId('analysis-endpoints-card')).toHaveTextContent('GET /users');
    });

    fireEvent.click(screen.getByTestId('open-knowledge-graph-button'));
    expect(onOpenGraph).toHaveBeenCalled();
  });

  it('searches persisted knowledge graph nodes', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/api/v1/orgs')) {
        return new Response(
          JSON.stringify({ organizations: [{ orgId: 'org-1', name: 'Alpha', role: 'admin' }] }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/orgs/org-1/repositories')) {
        return new Response(
          JSON.stringify({ repositories: [{ id: 'repo-1', fullName: 'alpha/api' }] }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/repositories/repo-1/graph/search')) {
        return new Response(
          JSON.stringify({
            repositoryId: 'repo-1',
            query: 'users',
            nodeType: null,
            language: null,
            totalNodes: 1,
            nodes: [
              {
                id: 'node-1',
                nodeType: 'endpoint',
                name: 'GET /users',
                qualifiedName: 'src/users.ts#GET /users',
                filePath: 'src/users.ts',
                lineStart: 4,
                lineEnd: 4,
                language: 'TypeScript',
                metadata: {},
              },
            ],
            edges: [],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    render(
      <KnowledgeGraphPage
        currentUser={mockUser}
        sessionLoading={false}
        onBack={vi.fn()}
        onNavigateLogin={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('graph-nodes-list')).toHaveTextContent('GET /users');
    });
  });
});
