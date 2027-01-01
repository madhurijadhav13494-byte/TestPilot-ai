import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { APP_MODULES, App } from './App';
import { themeToCssVariables, tokens } from './theme/tokens';

function createStorageMock(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

const healthyPayload = {
  status: 'ok',
  service: 'api',
  env: 'development',
  timestamp: '2026-12-31T10:00:00.000Z',
  uptimeSeconds: 42,
  database: {
    status: 'ok',
    latencyMs: 4,
    database: 'teatpilot',
    serverVersion: '16.6',
    migrations: {
      table: 'schema_migrations',
      tableExists: true,
      directory: '/app/db/migrations',
      appliedCount: 1,
      pendingCount: 0,
      applied: ['0001_initial_auth_and_orgs.sql'],
      pending: [],
      latest: '0001_initial_auth_and_orgs.sql',
    },
  },
  cache: {
    status: 'ok',
    type: 'redis',
    latencyMs: 2,
    response: 'PONG',
  },
  storage: {
    status: 'ok',
    type: 'filesystem',
    path: '/tmp/teatpilot-artifacts',
    writable: true,
    latencyMs: 1,
  },
  deployment: {
    status: 'ok',
    activeEnvironment: 'development',
    pipelineConfigured: true,
    pipelinePath: '.github/workflows/deploy.yml',
    environments: ['dev', 'staging', 'production'],
  },
  backup: {
    status: 'ok',
    scriptAvailable: true,
    scriptPath: 'db/backup/backup.sh',
    backupDir: '/tmp/teatpilot-backups',
    backupDirWritable: true,
    retentionDays: 14,
    backupCount: 2,
    latestBackup: {
      file: 'teatpilot-20261231T090000Z.dump',
      sizeBytes: 4096,
      createdAt: '2026-12-31T09:00:00.000Z',
    },
    latencyMs: 1,
  },
  rbac: {
    status: 'ok',
    roles: ['admin', 'developer', 'qa_engineer', 'viewer'],
    roleLabels: {
      admin: 'Admin',
      developer: 'Developer',
      qa_engineer: 'QA Engineer',
      viewer: 'Viewer',
    },
    organizationHeader: 'x-organization-id',
    tenantIsolationEnforced: true,
  },
  monitoring: {
    status: 'ok',
    totalRequests: 14,
    totalErrors: 0,
    errorRatePercent: 0,
    activeAlerts: 0,
    registeredHooks: 1,
    uptimeSeconds: 42,
  },
  secrets: {
    status: 'ok',
    source: 'environment',
    loadedCount: 3,
    requiredCount: 3,
    missingRequired: [],
  },
  nfr: {
    status: 'ok',
    security: {
      requirement: 'NFR-003',
      status: 'ok',
      encryptionAtRest: {
        enabled: true,
        algorithm: 'aes-256-gcm',
        keySource: 'DATA_ENCRYPTION_KEY',
        roundTripVerified: true,
      },
      encryptionInTransit: {
        hstsEnabled: true,
        securityHeadersEnabled: true,
        tlsTermination: 'reverse_proxy_or_ingress',
      },
      unauthorizedAccessBlocked: true,
    },
    webhooks: {
      requirement: 'NFR-005',
      slaTargetMs: 5000,
      asyncProcessing: true,
      totalDeliveries: 3,
      withinSlaCount: 3,
      violations: 0,
      avgAckMs: 28,
      p95AckMs: 42,
      maxAckMs: 45,
      status: 'ok',
    },
    dashboard: {
      requirement: 'NFR-006',
      targetP95Ms: 3000,
      samples: 5,
      avgLoadMs: 140,
      p95LoadMs: 220,
      maxLoadMs: 250,
      withinSla: true,
      status: 'ok',
    },
    availability: {
      requirement: 'NFR-007',
      targetPercent: 99.5,
      windowDays: 30,
      monthlyErrorBudgetMinutes: 216,
      totalChecks: 100,
      successfulChecks: 100,
      failedChecks: 0,
      availabilityPercent: 100,
      httpAvailabilityPercent: 100,
      errorBudgetUsedPercent: 0,
      errorBudgetRemainingPercent: 100,
      meetsTarget: true,
      status: 'ok',
    },
    workerScaling: {
      requirement: 'NFR-008',
      minConcurrentTarget: 50,
      configuredMaxContainers: 50,
      activeWorkers: 1,
      runningJobs: 0,
      queuedJobs: 0,
      claimStrategy: 'postgres_skip_locked',
      statelessWorker: true,
      meetsTarget: true,
      status: 'ok',
    },
    accessibility: {
      requirement: 'NFR-009',
      standard: 'WCAG 2.1 AA',
      skipNavigation: true,
      keyboardFocusVisible: true,
      semanticLandmarks: true,
      ariaCurrentNavigation: true,
      minTextContrastRatio: 4.5,
      status: 'ok',
    },
    observability: {
      requirement: 'NFR-010',
      structuredLogging: true,
      metricsEnabled: true,
      tracingEnabled: true,
      coversExecutions: true,
      coversAiActions: true,
      retentionDays: 90,
      minRetentionDays: 90,
      executionEventsCount: 12,
      aiActionEventsCount: 4,
      meetsTarget: true,
      status: 'ok',
    },
    backupRecovery: {
      requirement: 'NFR-011',
      scheduleIntervalHours: 24,
      maxScheduleIntervalHours: 24,
      rtoHours: 4,
      maxRtoHours: 4,
      rpoHours: 24,
      maxRpoHours: 24,
      retentionDays: 14,
      backupCount: 2,
      recoveryRunbookAvailable: true,
      recoveryRunbookPath: 'db/backup/RECOVERY.md',
      meetsTarget: true,
      status: 'ok',
    },
    aiFindings: {
      requirement: 'NFR-012',
      confidenceRequired: true,
      visualDistinctionEnforced: true,
      findingKinds: ['confirmed_failure', 'ai_potential'],
      confidenceRange: { min: 0, max: 1 },
      detectedIssuesCount: 4,
      aiIssuesMissingConfidence: 0,
      securityFindingsCount: 6,
      aiSecurityMissingConfidence: 0,
      meetsTarget: true,
      status: 'ok',
    },
  },
};

const sessionPayload = {
  user: {
    id: 'user-1',
    email: 'alice@example.com',
    name: 'Alice Tester',
    avatarUrl: null,
    githubConnected: false,
    createdAt: '2026-12-31T10:00:00.000Z',
  },
  session: {
    id: 'session-1',
    expiresAt: '2027-01-07T10:00:00.000Z',
    createdAt: '2026-12-31T10:00:00.000Z',
  },
};

function mockFetchByUrl(options: {
  healthResponse?: () => Promise<Response> | Response;
  sessionResponse?: () => Promise<Response> | Response;
  loginResponse?: () => Promise<Response> | Response;
  logoutResponse?: () => Promise<Response> | Response;
}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (url.includes('/api/v1/health')) {
      return options.healthResponse
        ? options.healthResponse()
        : new Response(JSON.stringify(healthyPayload), { status: 200 });
    }
    if (url.includes('/api/v1/auth/session')) {
      return options.sessionResponse
        ? options.sessionResponse()
        : new Response(JSON.stringify({ message: 'Authentication required' }), { status: 401 });
    }
    if (url.includes('/api/v1/auth/login')) {
      return options.loginResponse
        ? options.loginResponse()
        : new Response(
            JSON.stringify({
              sessionToken: 'tok-123',
              expiresAt: '2027-01-07T10:00:00.000Z',
              user: sessionPayload.user,
            }),
            { status: 200 },
          );
    }
    if (url.includes('/api/v1/auth/logout')) {
      return options.logoutResponse
        ? options.logoutResponse()
        : new Response(null, { status: 204 });
    }
    if (url.includes('/api/v1/auth/github/status')) {
      return new Response(
        JSON.stringify({
          configured: false,
          connected: false,
          githubId: null,
          avatarUrl: null,
          authorizePath: '/api/v1/auth/github',
        }),
        { status: 200 },
      );
    }
    if (url.includes('/api/v1/invitations/mine')) {
      return new Response(JSON.stringify({ invitations: [] }), { status: 200 });
    }
    if (url.endsWith('/api/v1/orgs')) {
      return new Response(JSON.stringify({ organizations: [] }), { status: 200 });
    }

    return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
  });
}

describe('App', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      value: createStorageMock(),
      writable: true,
      configurable: true,
    });
    window.history.replaceState({}, '', '/');
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('style');
    vi.restoreAllMocks();
  });

  it('renders shell and live API, PostgreSQL database, and migration status', async () => {
    mockFetchByUrl({});

    render(<App />);
    const shell = screen.getByTestId('app-shell');
    expect(shell).toBeInTheDocument();
    expect(screen.getByTestId('app-sidebar')).toBeInTheDocument();
    expect(screen.getByTestId('app-content')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'TestPilot AI' })).toBeInTheDocument();
    expect(
      screen.getByText('Autonomous AI-powered software testing and quality engineering platform.'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('nav-login')).toBeInTheDocument();
    expect(screen.getByTestId('nav-register')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('hero-login-link')).toBeInTheDocument();
      expect(screen.getByTestId('hero-register-link')).toBeInTheDocument();
      expect(screen.getByTestId('api-status')).toHaveTextContent('API Connected');
      expect(screen.getByTestId('database-status')).toHaveTextContent('Connected');
      expect(screen.getByTestId('database-name')).toHaveTextContent('teatpilot');
      expect(screen.getByTestId('database-version')).toHaveTextContent('16.6');
      expect(screen.getByTestId('database-latency')).toHaveTextContent('4 ms');
      expect(screen.getByTestId('migrations-status')).toHaveTextContent('Up to date');
      expect(screen.getByTestId('migrations-table')).toHaveTextContent('schema_migrations');
      expect(screen.getByTestId('migrations-applied-count')).toHaveTextContent('1');
      expect(screen.getByTestId('migrations-pending-count')).toHaveTextContent('0');
      expect(screen.getByTestId('migrations-latest')).toHaveTextContent(
        '0001_initial_auth_and_orgs.sql',
      );
      expect(screen.getByTestId('rbac-status')).toHaveTextContent('Enforced');
      expect(screen.getByTestId('rbac-roles')).toHaveTextContent(
        'Admin, Developer, QA Engineer, Viewer',
      );
      expect(screen.getByTestId('rbac-org-header')).toHaveTextContent('x-organization-id');
      expect(screen.getByTestId('rbac-isolation')).toHaveTextContent('Enabled');
      expect(screen.getByTestId('cache-status')).toHaveTextContent('Connected');
      expect(screen.getByTestId('cache-response')).toHaveTextContent('PONG');
      expect(screen.getByTestId('cache-latency')).toHaveTextContent('2 ms');
      expect(screen.getByTestId('storage-status')).toHaveTextContent('Writable');
      expect(screen.getByTestId('storage-writable')).toHaveTextContent('Yes');
      expect(screen.getByTestId('storage-path')).toHaveTextContent('/tmp/teatpilot-artifacts');
      expect(screen.getByTestId('deployment-status')).toHaveTextContent('Configured');
      expect(screen.getByTestId('deployment-active-env')).toHaveTextContent('development');
      expect(screen.getByTestId('deployment-environments')).toHaveTextContent(
        'dev, staging, production',
      );
      expect(screen.getByTestId('nfr-status-card')).toBeInTheDocument();
      expect(screen.getByTestId('nfr-status')).toHaveTextContent('Meeting SLAs');
      expect(screen.getByTestId('nfr-003-status')).toHaveTextContent('AES-256-GCM + HSTS + RBAC');
      expect(screen.getByTestId('nfr-005-status')).toHaveTextContent('42 ms p95 / ≤ 5000 ms (ok)');
      expect(screen.getByTestId('nfr-006-status')).toHaveTextContent('220 ms p95 / ≤ 3000 ms (ok)');
      expect(screen.getByTestId('nfr-007-status')).toHaveTextContent('100% / ≥ 99.5% (216m budget)');
      expect(screen.getByTestId('deployment-pipeline-file')).toHaveTextContent(
        '.github/workflows/deploy.yml',
      );
      expect(screen.getByTestId('backup-status')).toHaveTextContent('Ready');
      expect(screen.getByTestId('backup-script-status')).toHaveTextContent('Available');
      expect(screen.getByTestId('backup-dir-status')).toHaveTextContent('Writable');
      expect(screen.getByTestId('backup-retention')).toHaveTextContent('14 days');
      expect(screen.getByTestId('backup-count')).toHaveTextContent('2');
      expect(screen.getByTestId('backup-latest')).toHaveTextContent(
        'teatpilot-20261231T090000Z.dump',
      );
      expect(screen.getByTestId('monitoring-status')).toHaveTextContent('Healthy');
      expect(screen.getByTestId('monitoring-requests')).toHaveTextContent('14');
      expect(screen.getByTestId('monitoring-errors')).toHaveTextContent('0');
      expect(screen.getByTestId('secrets-status')).toHaveTextContent('3 loaded (ok)');
    });
  });

  it('displays degraded PostgreSQL, cache, and storage error details from 503 response', async () => {
    mockFetchByUrl({
      healthResponse: () =>
        new Response(
          JSON.stringify({
            status: 'error',
            service: 'api',
            env: 'development',
            timestamp: '2026-12-31T10:00:00.000Z',
            database: {
              status: 'error',
              latencyMs: 15,
              error: 'connect ECONNREFUSED postgres:5432',
            },
            cache: {
              status: 'error',
              type: 'redis',
              latencyMs: 10,
              error: 'connect ECONNREFUSED redis:6379',
            },
            storage: {
              status: 'error',
              type: 'filesystem',
              path: '/tmp/teatpilot-artifacts',
              writable: false,
              latencyMs: 1,
              error: 'EACCES: permission denied',
            },
            deployment: {
              status: 'error',
              activeEnvironment: 'production',
              pipelineConfigured: false,
              pipelinePath: '.github/workflows/deploy.yml',
              environments: ['dev'],
              error: 'Deployment workflow missing environments: staging, production',
            },
            backup: {
              status: 'error',
              scriptAvailable: false,
              scriptPath: 'db/backup/backup.sh',
              backupDir: '/tmp/teatpilot-backups',
              backupDirWritable: false,
              retentionDays: 14,
              backupCount: 0,
              latestBackup: null,
              error: 'Backup script unavailable',
            },
          }),
          { status: 503 },
        ),
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('api-status')).toHaveTextContent('API Unavailable');
      expect(screen.getByTestId('database-status')).toHaveTextContent('Unavailable');
      expect(screen.getByTestId('migrations-status')).toHaveTextContent('Unavailable');
      expect(screen.getByTestId('database-error')).toHaveTextContent('ECONNREFUSED');
      expect(screen.getByTestId('cache-status')).toHaveTextContent('Unavailable');
      expect(screen.getByTestId('cache-error')).toHaveTextContent('redis:6379');
      expect(screen.getByTestId('storage-status')).toHaveTextContent('Unavailable');
      expect(screen.getByTestId('storage-error')).toHaveTextContent('EACCES');
      expect(screen.getByTestId('deployment-status')).toHaveTextContent('Incomplete');
      expect(screen.getByTestId('deployment-error')).toHaveTextContent('staging, production');
      expect(screen.getByTestId('backup-status')).toHaveTextContent('Unavailable');
      expect(screen.getByTestId('backup-script-status')).toHaveTextContent('Missing');
      expect(screen.getByTestId('backup-error')).toHaveTextContent('Backup script unavailable');
    });
  });

  it('handles API unavailable state gracefully on network error', async () => {
    mockFetchByUrl({
      healthResponse: () => Promise.reject(new Error('Network error')),
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('api-status')).toHaveTextContent('API Unavailable');
      expect(screen.getByTestId('database-status')).toHaveTextContent('Unavailable');
    });
  });

  it('refreshes status when clicking Refresh Status', async () => {
    let callCount = 0;
    const fetchSpy = mockFetchByUrl({
      healthResponse: () => {
        callCount += 1;
        return new Response(
          JSON.stringify({
            ...healthyPayload,
            database: {
              ...healthyPayload.database,
              latencyMs: callCount === 1 ? 4 : 9,
            },
          }),
          { status: 200 },
        );
      },
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('database-latency')).toHaveTextContent('4 ms');
    });

    fireEvent.click(screen.getByTestId('refresh-status'));
    await waitFor(() => {
      expect(callCount).toBe(2);
      expect(fetchSpy).toHaveBeenCalled();
      expect(screen.getByTestId('database-latency')).toHaveTextContent('9 ms');
    });
  });

  it('navigates from home to login/register, signs in, and signs out', async () => {
    mockFetchByUrl({});

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('api-status')).toHaveTextContent('API Connected');
    });

    fireEvent.click(screen.getByTestId('hero-login-link'));
    expect(screen.getByTestId('login-page')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/login');

    fireEvent.change(screen.getByTestId('login-email-input'), {
      target: { value: 'alice@example.com' },
    });
    fireEvent.change(screen.getByTestId('login-password-input'), {
      target: { value: 'ExistingPass123' },
    });
    fireEvent.click(screen.getByTestId('login-submit'));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/');
      expect(screen.getByTestId('header-user-email')).toHaveTextContent('alice@example.com');
      expect(screen.getByTestId('auth-notice')).toHaveTextContent('Signed in as Alice Tester');
    });

    fireEvent.click(screen.getByTestId('logout-button'));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/login');
      expect(screen.getByTestId('login-page')).toBeInTheDocument();
      expect(screen.queryByTestId('header-user-menu')).not.toBeInTheDocument();
    });
  });

  it('renders sidebar links and routes to an empty page for every module', async () => {
    mockFetchByUrl({});

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('api-status')).toHaveTextContent('API Connected');
    });

    expect(screen.getByTestId('module-directory')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar-link-overview')).toHaveAttribute('aria-current', 'page');

    for (const mod of APP_MODULES) {
      const sidebarLink = screen.getByTestId(`sidebar-link-${mod.id}`);
      expect(sidebarLink).toHaveAttribute('href', mod.path);
      fireEvent.click(sidebarLink);

      expect(window.location.pathname).toBe(mod.path);
      expect(sidebarLink).toHaveAttribute('aria-current', 'page');
      const modulePage = screen.getByTestId(`module-page-${mod.id}`);
      expect(modulePage).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: mod.name })).toBeInTheDocument();
      expect(screen.getByTestId('module-empty-state')).toBeInTheDocument();
    }

    fireEvent.click(screen.getByTestId('module-back-overview'));
    expect(window.location.pathname).toBe('/');
    expect(screen.getByTestId('system-status')).toBeInTheDocument();
  });

  it('supports direct module route load, module directory cards, and popstate navigation', async () => {
    window.history.replaceState({}, '', '/repositories');
    mockFetchByUrl({});

    render(<App />);
    expect(screen.getByTestId('module-page-repositories')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar-link-repositories')).toHaveAttribute('aria-current', 'page');

    act(() => {
      window.history.pushState({}, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('api-status')).toHaveTextContent('API Connected');
    });

    expect(screen.getByTestId('module-directory')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('module-card-test-generation'));
    expect(window.location.pathname).toBe('/test-generation');
    expect(screen.getByTestId('module-page-test-generation')).toBeInTheDocument();
  });

  it('toggles mobile sidebar drawer open and closed', async () => {
    mockFetchByUrl({});

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('api-status')).toHaveTextContent('API Connected');
    });

    const toggle = screen.getByTestId('sidebar-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('sidebar-backdrop')).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('sidebar-backdrop')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('sidebar-backdrop'));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('applies deep slate + teal design tokens, fonts, 8px radius, and spacing scale', async () => {
    expect(tokens.palette.slate[900]).toBe('#0f172a');
    expect(tokens.palette.teal[600]).toBe('#0d9488');
    expect(tokens.typography.fontFamily.sans).toContain('Inter');
    expect(tokens.typography.fontFamily.mono).toContain('JetBrains Mono');
    expect(tokens.radius.base).toBe('8px');
    expect(tokens.radius.md).toBe('8px');
    expect(tokens.spacing[2]).toBe('8px');
    expect(tokens.spacing[4]).toBe('16px');
    expect(themeToCssVariables('light')['--accent-primary']).toBe('#0d9488');
    expect(themeToCssVariables('dark')['--accent-primary']).toBe('#14b8a6');

    mockFetchByUrl({});
    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('api-status')).toHaveTextContent('API Connected');
    });

    expect(document.documentElement.style.getPropertyValue('--accent-primary')).toBe('#0d9488');
    expect(document.documentElement.style.getPropertyValue('--radius-base')).toBe('8px');
    expect(document.documentElement.style.getPropertyValue('--font-sans')).toContain('Inter');
    expect(document.documentElement.style.getPropertyValue('--font-mono')).toContain(
      'JetBrains Mono',
    );

    fireEvent.click(screen.getByTestId('theme-toggle'));
    expect(document.documentElement.style.getPropertyValue('--accent-primary')).toBe('#14b8a6');
    expect(document.documentElement.style.getPropertyValue('--bg-primary')).toBe('#020617');
  });

  it('toggles between light and dark themes and persists preference', async () => {
    mockFetchByUrl({});

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('api-status')).toHaveTextContent('API Connected');
    });
    const toggle = screen.getByTestId('theme-toggle');
    const shell = screen.getByTestId('app-shell');

    expect(shell).toHaveAttribute('data-theme', 'light');
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(toggle);

    expect(shell).toHaveAttribute('data-theme', 'dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(window.localStorage.getItem('tesypilot-theme')).toBe('dark');

    fireEvent.click(toggle);

    expect(shell).toHaveAttribute('data-theme', 'light');
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(window.localStorage.getItem('tesypilot-theme')).toBe('light');
  });

  it('restores saved dark theme from localStorage on initial render', async () => {
    window.localStorage.setItem('tesypilot-theme', 'dark');
    mockFetchByUrl({});

    render(<App />);
    expect(screen.getByTestId('app-shell')).toHaveAttribute('data-theme', 'dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(screen.getByTestId('theme-toggle')).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => {
      expect(screen.getByTestId('api-status')).toHaveTextContent('API Connected');
    });
  });

  it('displays NFR-008 to NFR-012 status and meets WCAG 2.1 AA contrast & landmarks (NFR-009)', async () => {
    const relativeLuminance = (hex: string): number => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
        return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrastRatio = (fg: string, bg: string): number => {
      const l1 = relativeLuminance(fg);
      const l2 = relativeLuminance(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    for (const mode of ['light', 'dark'] as const) {
      const colors = tokens.colors[mode];
      expect(contrastRatio(colors.textPrimary, colors.bgPrimary)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.textSecondary, colors.bgPrimary)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.textMuted, colors.bgPrimary)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.textMuted, colors.bgSecondary)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.textMuted, colors.bgTertiary)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.textSidebar, colors.bgSidebar)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.textSidebarMuted, colors.bgSidebar)).toBeGreaterThanOrEqual(4.5);
    }

    mockFetchByUrl({});
    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('nfr-status')).toHaveTextContent('Meeting SLAs');
    });

    expect(screen.getByTestId('nfr-008-status')).toHaveTextContent('50 max containers');
    expect(screen.getByTestId('nfr-009-status')).toHaveTextContent('WCAG 2.1 AA');
    expect(screen.getByTestId('nfr-010-status')).toHaveTextContent('90d retention');
    expect(screen.getByTestId('nfr-011-status')).toHaveTextContent('RTO 4h');
    expect(screen.getByTestId('nfr-011-status')).toHaveTextContent('RPO 24h');
    expect(screen.getByTestId('nfr-012-status')).toHaveTextContent('Confidence + visual distinction (ok)');

    const skipLink = screen.getByTestId('skip-to-main-link');
    expect(skipLink).toHaveAttribute('href', '#main-content');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content');
    expect(screen.getByTestId('nav-overview')).toHaveAttribute('aria-current', 'page');
  });
});
