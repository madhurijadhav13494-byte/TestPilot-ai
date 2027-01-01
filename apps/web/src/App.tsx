import { useCallback, useEffect, useState } from 'react';
import { AnalysisPage, KnowledgeGraphPage } from './pages/analysis';
import { ApiTestsPage } from './pages/api-tests';
import { AuthPage, getCurrentSession, logoutUser, type AuthUser } from './pages/auth';
import { CoveragePage } from './pages/coverage';
import { DashboardPage } from './pages/dashboard';
import { DesignSystemPage } from './pages/design-system';
import { E2ETestingPage } from './pages/e2e';
import { ExecutionsPage } from './pages/executions';
import { GenerationPage } from './pages/generation';
import { IssuesPage } from './pages/issues';
import { OrganizationsPage, OrgMembersPage } from './pages/orgs';
import { PerformancePage } from './pages/performance';
import { RegressionPage } from './pages/regression';
import { RepairPage } from './pages/repair';
import { ReportsPage } from './pages/reports';
import { RepositoriesPage, RepositoryEventsPage } from './pages/repos';
import { SecurityPage } from './pages/security';
import { applyThemeTokens, type ThemeMode } from './theme/tokens';

export type Theme = ThemeMode;

export type ModuleRoutePath =
  | '/dashboard'
  | '/organizations'
  | '/repositories'
  | '/analysis'
  | '/test-generation'
  | '/test-execution'
  | '/bug-detection'
  | '/regression'
  | '/api-testing'
  | '/e2e-testing'
  | '/coverage'
  | '/test-repair'
  | '/performance'
  | '/security'
  | '/reports';

export type RoutePath =
  | '/'
  | '/login'
  | '/register'
  | '/design-system'
  | '/analysis/graph'
  | '/issues'
  | ModuleRoutePath
  | `/organizations/${string}/members`
  | `/repositories/${string}/events`;

type SidebarSection = 'Platform' | 'Workspace' | 'Testing & AI' | 'Quality & Insights';

export interface AppModuleDefinition {
  id: string;
  code: string;
  name: string;
  path: ModuleRoutePath;
  section: SidebarSection;
  description: string;
  plannedItems: string[];
}

export const APP_MODULES: readonly AppModuleDefinition[] = [
  {
    id: 'dashboard',
    code: 'Module N',
    name: 'Quality Dashboard',
    path: '/dashboard',
    section: 'Platform',
    description:
      'Centralized software testing and quality metrics across connected repositories, runs, and pull requests.',
    plannedItems: ['Pass/fail trends', 'Coverage metrics', 'PR status feed'],
  },
  {
    id: 'organizations',
    code: 'Module A',
    name: 'Organizations',
    path: '/organizations',
    section: 'Workspace',
    description:
      'Multi-tenant organization management with team invitations, role-based access control, and billing plans.',
    plannedItems: ['Teams & roles', 'Member invites', 'Organization isolation'],
  },
  {
    id: 'repositories',
    code: 'Module B',
    name: 'Repositories',
    path: '/repositories',
    section: 'Workspace',
    description:
      'GitHub repository integration for branch tracking, pull request monitoring, webhooks, and status checks.',
    plannedItems: ['GitHub App sync', 'PR monitoring', 'Branch comparison'],
  },
  {
    id: 'analysis',
    code: 'Module C',
    name: 'Code Analysis',
    path: '/analysis',
    section: 'Workspace',
    description:
      'Intelligent codebase parsing, dependency mapping, API discovery, and impact analysis across your repository.',
    plannedItems: ['AST parsing', 'Knowledge graph', 'Impact analysis'],
  },
  {
    id: 'test-generation',
    code: 'Module D',
    name: 'Test Generation',
    path: '/test-generation',
    section: 'Testing & AI',
    description:
      'AI-powered unit, integration, API, E2E, and regression test generation with review and approval workflows.',
    plannedItems: ['Unit & API suites', 'Edge-case discovery', 'Human review queue'],
  },
  {
    id: 'test-execution',
    code: 'Module E',
    name: 'Test Execution',
    path: '/test-execution',
    section: 'Testing & AI',
    description:
      'Isolated Docker-based execution workers with logs, resource limits, artifact capture, and run history.',
    plannedItems: ['Isolated workers', 'Framework adapters', 'Execution logs'],
  },
  {
    id: 'regression',
    code: 'Module G',
    name: 'Smart Regression',
    path: '/regression',
    section: 'Testing & AI',
    description:
      'Select and run impacted tests automatically when files or functions change relative to the base branch.',
    plannedItems: ['Diff-to-test mapping', 'Targeted runs', 'Full-suite override'],
  },
  {
    id: 'api-testing',
    code: 'Module H',
    name: 'API Testing',
    path: '/api-testing',
    section: 'Testing & AI',
    description:
      'Automated REST API endpoint discovery, OpenAPI schema validation, auth verification, and latency checks.',
    plannedItems: ['OpenAPI import', 'Schema validation', 'Response timing'],
  },
  {
    id: 'e2e-testing',
    code: 'Module I',
    name: 'E2E Testing',
    path: '/e2e-testing',
    section: 'Testing & AI',
    description:
      'Playwright-driven browser testing for critical user flows, screenshots, traces, and console error detection.',
    plannedItems: ['User journeys', 'Screenshots & traces', 'Cross-browser runs'],
  },
  {
    id: 'bug-detection',
    code: 'Module F',
    name: 'Bug Detection',
    path: '/bug-detection',
    section: 'Quality & Insights',
    description:
      'AI failure analysis, stack trace interpretation, severity classification, and root-cause remediation hints.',
    plannedItems: ['Stack trace triage', 'Severity scoring', 'Root-cause hints'],
  },
  {
    id: 'coverage',
    code: 'Module J',
    name: 'Coverage',
    path: '/coverage',
    section: 'Quality & Insights',
    description:
      'Line, branch, function, and module-level coverage tracking with commit-to-commit trend comparisons.',
    plannedItems: ['Line & branch data', 'Uncovered hotspots', 'Commit diffs'],
  },
  {
    id: 'test-repair',
    code: 'Module K',
    name: 'Test Repair',
    path: '/test-repair',
    section: 'Quality & Insights',
    description:
      'Investigate failing tests, separate app defects from flaky assumptions, and propose reviewable patches.',
    plannedItems: ['Patch proposals', 'Flaky test triage', 'Approved re-runs'],
  },
  {
    id: 'performance',
    code: 'Module L',
    name: 'Performance',
    path: '/performance',
    section: 'Quality & Insights',
    description:
      'Controlled load testing, throughput and latency profiling, and performance regression comparisons.',
    plannedItems: ['Load profiles', 'Latency budgets', 'Bottleneck reports'],
  },
  {
    id: 'security',
    code: 'Module M',
    name: 'Security',
    path: '/security',
    section: 'Quality & Insights',
    description:
      'Static security analysis, dependency vulnerability scanning, secret detection, and configuration checks.',
    plannedItems: ['SAST & secrets', 'Dependency scans', 'Risk remediation'],
  },
  {
    id: 'reports',
    code: 'Module O',
    name: 'Reports',
    path: '/reports',
    section: 'Quality & Insights',
    description:
      'Exportable PDF, JSON, and CSV test reports with PR summaries and configurable quality notifications.',
    plannedItems: ['PDF/JSON/CSV exports', 'PR summaries', 'Alert routing'],
  },
] as const;

const MODULE_BY_PATH = new Map<string, AppModuleDefinition>(
  APP_MODULES.map((mod) => [mod.path, mod]),
);

const SIDEBAR_SECTIONS: readonly SidebarSection[] = [
  'Platform',
  'Workspace',
  'Testing & AI',
  'Quality & Insights',
];

type ConnectionState = 'loading' | 'connected' | 'unavailable';

interface MigrationStatusPayload {
  table: string;
  tableExists: boolean;
  directory: string;
  appliedCount: number;
  pendingCount: number;
  applied: string[];
  pending: string[];
  latest: string | null;
}

interface DatabaseHealthPayload {
  status: 'ok' | 'error';
  latencyMs?: number;
  database?: string;
  serverVersion?: string;
  migrations?: MigrationStatusPayload;
  error?: string;
}

interface RbacStatusPayload {
  status: 'ok';
  roles: string[];
  roleLabels: Record<string, string>;
  organizationHeader: string;
  tenantIsolationEnforced: boolean;
}

interface CacheHealthPayload {
  status: 'ok' | 'error';
  type: 'redis';
  latencyMs?: number;
  response?: string;
  error?: string;
}

interface StorageHealthPayload {
  status: 'ok' | 'error';
  type: 'filesystem';
  path?: string;
  writable?: boolean;
  latencyMs?: number;
  error?: string;
}

interface DeploymentHealthPayload {
  status: 'ok' | 'error';
  activeEnvironment?: string;
  pipelineConfigured?: boolean;
  pipelinePath?: string;
  environments?: string[];
  error?: string;
}

interface BackupArchivePayload {
  file: string;
  sizeBytes: number;
  createdAt: string;
}

interface BackupHealthPayload {
  status: 'ok' | 'error';
  scriptAvailable?: boolean;
  scriptPath?: string;
  backupDir?: string;
  backupDirWritable?: boolean;
  retentionDays?: number;
  backupCount?: number;
  latestBackup?: BackupArchivePayload | null;
  latencyMs?: number;
  error?: string;
}

interface MonitoringSummaryPayload {
  status: 'ok';
  totalRequests: number;
  totalErrors: number;
  errorRatePercent: number;
  activeAlerts: number;
  registeredHooks: number;
  uptimeSeconds: number;
}

interface SecretsStatusSummaryPayload {
  status: 'ok' | 'error';
  source: 'environment';
  loadedCount: number;
  requiredCount: number;
  missingRequired: string[];
}

interface NfrCompliancePayload {
  status: 'ok' | 'degraded';
  security: {
    requirement: 'NFR-003';
    status: 'ok' | 'error';
    encryptionAtRest: {
      enabled: boolean;
      algorithm: string;
      keySource: string;
      roundTripVerified: boolean;
    };
    encryptionInTransit: {
      hstsEnabled: boolean;
      securityHeadersEnabled: boolean;
      tlsTermination: string;
    };
    unauthorizedAccessBlocked: boolean;
  };
  webhooks: {
    requirement: 'NFR-005';
    slaTargetMs: number;
    asyncProcessing: boolean;
    totalDeliveries: number;
    withinSlaCount: number;
    violations: number;
    avgAckMs: number;
    p95AckMs: number;
    maxAckMs: number;
    status: 'ok' | 'degraded';
  };
  dashboard: {
    requirement: 'NFR-006';
    targetP95Ms: number;
    samples: number;
    avgLoadMs: number;
    p95LoadMs: number;
    maxLoadMs: number;
    withinSla: boolean;
    status: 'ok' | 'degraded';
  };
  availability: {
    requirement: 'NFR-007';
    targetPercent: number;
    windowDays: number;
    monthlyErrorBudgetMinutes: number;
    totalChecks: number;
    successfulChecks: number;
    failedChecks: number;
    availabilityPercent: number;
    httpAvailabilityPercent: number;
    errorBudgetUsedPercent: number;
    errorBudgetRemainingPercent: number;
    meetsTarget: boolean;
    status: 'ok' | 'degraded';
  };
  workerScaling?: {
    requirement: 'NFR-008';
    minConcurrentTarget: number;
    configuredMaxContainers: number;
    activeWorkers: number;
    runningJobs: number;
    queuedJobs: number;
    claimStrategy: string;
    statelessWorker: boolean;
    meetsTarget: boolean;
    status: 'ok' | 'degraded';
  };
  accessibility?: {
    requirement: 'NFR-009';
    standard: string;
    skipNavigation: boolean;
    keyboardFocusVisible: boolean;
    semanticLandmarks: boolean;
    ariaCurrentNavigation: boolean;
    minTextContrastRatio: number;
    status: 'ok';
  };
  observability?: {
    requirement: 'NFR-010';
    structuredLogging: boolean;
    metricsEnabled: boolean;
    tracingEnabled: boolean;
    coversExecutions: boolean;
    coversAiActions: boolean;
    retentionDays: number;
    minRetentionDays: number;
    executionEventsCount: number;
    aiActionEventsCount: number;
    meetsTarget: boolean;
    status: 'ok' | 'degraded';
  };
  backupRecovery?: {
    requirement: 'NFR-011';
    scheduleIntervalHours: number;
    maxScheduleIntervalHours: number;
    rtoHours: number;
    maxRtoHours: number;
    rpoHours: number;
    maxRpoHours: number;
    retentionDays: number;
    backupCount: number;
    recoveryRunbookAvailable: boolean;
    recoveryRunbookPath: string;
    meetsTarget: boolean;
    status: 'ok' | 'degraded';
  };
  aiFindings?: {
    requirement: 'NFR-012';
    confidenceRequired: boolean;
    visualDistinctionEnforced: boolean;
    findingKinds: ['confirmed_failure', 'ai_potential'];
    confidenceRange: { min: number; max: number };
    detectedIssuesCount: number;
    aiIssuesMissingConfidence: number;
    securityFindingsCount: number;
    aiSecurityMissingConfidence: number;
    meetsTarget: boolean;
    status: 'ok' | 'degraded';
  };
}

interface ApiHealthPayload {
  status?: 'ok' | 'error';
  service?: string;
  env?: string;
  timestamp?: string;
  uptimeSeconds?: number;
  database?: DatabaseHealthPayload;
  cache?: CacheHealthPayload;
  storage?: StorageHealthPayload;
  deployment?: DeploymentHealthPayload;
  backup?: BackupHealthPayload;
  rbac?: RbacStatusPayload;
  monitoring?: MonitoringSummaryPayload;
  secrets?: SecretsStatusSummaryPayload;
  nfr?: NfrCompliancePayload;
}

const THEME_STORAGE_KEY = 'tesypilot-theme';

function normalizeRoute(pathname: string): RoutePath {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/login') return '/login';
  if (clean === '/register') return '/register';
  if (clean === '/design-system') return '/design-system';
  if (clean === '/analysis/graph') return '/analysis/graph';
  if (clean === '/issues') return '/issues';
  if (/^\/organizations\/[^/]+\/members$/.test(clean)) {
    return clean as `/organizations/${string}/members`;
  }
  if (/^\/repositories\/[^/]+\/events$/.test(clean)) {
    return clean as `/repositories/${string}/events`;
  }
  if (MODULE_BY_PATH.has(clean)) {
    return clean as ModuleRoutePath;
  }
  return '/';
}

function extractOrgMembersId(route: RoutePath): string | null {
  const match = route.match(/^\/organizations\/([^/]+)\/members$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function extractRepoEventsId(route: RoutePath): string | null {
  const match = route.match(/^\/repositories\/([^/]+)\/events$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function getInitialRoute(): RoutePath {
  if (typeof window === 'undefined') {
    return '/';
  }
  return normalizeRoute(window.location.pathname);
}

function getInitialTheme(): Theme {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') {
      return stored;
    }
  } catch {
    // Ignore storage access errors in restricted environments.
  }

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  return 'light';
}

function SunIcon() {
  return (
    <svg
      className="theme-toggle-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="m4.93 4.93 1.41 1.41" />
      <path d="m17.66 17.66 1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="m6.34 17.66-1.41 1.41" />
      <path d="m19.07 4.93-1.41 1.41" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg
      className="theme-toggle-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg
      className="theme-toggle-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="4" x2="20" y1="6" y2="6" />
      <line x1="4" x2="20" y1="12" y2="12" />
      <line x1="4" x2="20" y1="18" y2="18" />
    </svg>
  );
}

function ModuleIcon({ id }: { id: string }) {
  switch (id) {
    case 'overview':
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <polyline points="9 22 9 12 15 12 15 22" />
        </svg>
      );
    case 'dashboard':
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
        </svg>
      );
    case 'design-system':
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="13.5" cy="6.5" r="0.5" fill="currentColor" />
          <circle cx="17.5" cy="10.5" r="0.5" fill="currentColor" />
          <circle cx="8.5" cy="7.5" r="0.5" fill="currentColor" />
          <circle cx="6.5" cy="12.5" r="0.5" fill="currentColor" />
          <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
        </svg>
      );
    case 'organizations':
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case 'repositories':
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <line x1="6" y1="3" x2="6" y2="15" />
          <circle cx="18" cy="6" r="3" />
          <circle cx="6" cy="18" r="3" />
          <path d="M18 9a9 9 0 0 1-9 9" />
        </svg>
      );
    case 'analysis':
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
      );
    case 'test-generation':
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3v4" />
          <path d="m16.2 7.8 2.8-2.8" />
          <path d="M18 12h4" />
          <path d="m7.8 7.8-2.8-2.8" />
          <path d="M2 12h4" />
          <path d="M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z" />
          <path d="M12 17v4" />
        </svg>
      );
    case 'test-execution':
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polygon points="6 3 20 12 6 21 6 3" />
        </svg>
      );
    case 'regression':
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <path d="M3 3v5h5" />
        </svg>
      );
    case 'api-testing':
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="16 18 22 12 16 6" />
          <polyline points="8 6 2 12 8 18" />
        </svg>
      );
    case 'e2e-testing':
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="M2 10h20" />
          <path d="M6 7h.01" />
          <path d="M10 7h.01" />
        </svg>
      );
    case 'bug-detection':
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m8 2 1.88 1.88" />
          <path d="M14.12 3.88 16 2" />
          <rect x="6" y="7" width="12" height="13" rx="6" />
          <path d="M2 13h4" />
          <path d="M18 13h4" />
        </svg>
      );
    case 'coverage':
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 12c.552 0 1.005-.449.95-.998a10 10 0 0 0-8.953-8.951c-.55-.055-.998.398-.998.95v8a1 1 0 0 0 1 1z" />
          <path d="M21.21 15.89A10 10 0 1 1 8 2.83" />
        </svg>
      );
    case 'test-repair':
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
        </svg>
      );
    case 'performance':
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
        </svg>
      );
    case 'security':
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      );
    case 'reports':
    default:
      return (
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="8" y1="13" x2="16" y2="13" />
          <line x1="8" y1="17" x2="13" y2="17" />
        </svg>
      );
  }
}

const CAPABILITIES = [
  {
    title: 'Intelligent Test Generation',
    description:
      'Analyze source code and architecture to generate unit, integration, API, and end-to-end test suites.',
  },
  {
    title: 'Isolated Execution & Triage',
    description:
      'Run suites in isolated worker environments with automated failure analysis and defect recommendations.',
  },
  {
    title: 'CI/CD Quality Gates',
    description:
      'Integrate seamlessly into pull requests with smart regression selection and centralized quality analytics.',
  },
];

function getMigrationSummary(
  state: ConnectionState,
  database?: DatabaseHealthPayload,
): { label: string; variant: 'ok' | 'warn' | 'error' | 'loading' } {
  if (state === 'loading') {
    return { label: 'Checking...', variant: 'loading' };
  }
  if (!database || database.status !== 'ok' || !database.migrations) {
    return { label: 'Unavailable', variant: 'error' };
  }
  if (!database.migrations.tableExists) {
    return { label: 'Not initialized', variant: 'warn' };
  }
  if (database.migrations.pendingCount > 0) {
    return { label: `${database.migrations.pendingCount} pending`, variant: 'warn' };
  }
  return { label: 'Up to date', variant: 'ok' };
}

function pillClass(variant: 'ok' | 'warn' | 'error' | 'loading'): string {
  if (variant === 'ok') return 'status-pill status-pill--ok';
  if (variant === 'warn') return 'status-pill status-pill--loading';
  if (variant === 'error') return 'status-pill status-pill--error';
  return 'status-pill status-pill--loading';
}

function ModulePlaceholderPage({
  module,
  onNavigateHome,
}: {
  module: AppModuleDefinition;
  onNavigateHome: () => void;
}) {
  return (
    <section
      className="module-page"
      data-testid={`module-page-${module.id}`}
      data-module-id={module.id}
      aria-labelledby={`module-heading-${module.id}`}
    >
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">{module.code}</span>
          <span className="status-pill status-pill--loading">Planned</span>
        </div>
        <h2 id={`module-heading-${module.id}`} className="module-page-title">
          {module.name}
        </h2>
        <p className="module-page-description">{module.description}</p>
      </div>

      <div className="module-empty-state" data-testid="module-empty-state">
        <div className="module-empty-icon" aria-hidden="true">
          <ModuleIcon id={module.id} />
        </div>
        <h3 className="feature-card-title">{module.name} workspace is ready</h3>
        <p className="feature-card-body">
          This module route is configured in the TesyPilot AI application shell. Upcoming features
          for {module.name.toLowerCase()} will appear here as they are implemented.
        </p>
        <ul className="module-planned-list" aria-label="Planned capabilities">
          {module.plannedItems.map((item) => (
            <li key={item} className="module-planned-item">
              {item}
            </li>
          ))}
        </ul>
        <a
          href="/"
          className="cta-button cta-button--secondary"
          data-testid="module-back-overview"
          onClick={(event) => {
            event.preventDefault();
            onNavigateHome();
          }}
        >
          Back to Overview
        </a>
      </div>
    </section>
  );
}

export function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [route, setRoute] = useState<RoutePath>(getInitialRoute);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [apiStatus, setApiStatus] = useState<ConnectionState>('loading');
  const [health, setHealth] = useState<ApiHealthPayload | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const navigate = useCallback((nextRoute: RoutePath) => {
    setRoute(nextRoute);
    setSidebarOpen(false);
    if (typeof window !== 'undefined' && window.location.pathname !== nextRoute) {
      window.history.pushState({}, '', nextRoute);
    }
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setRoute(normalizeRoute(window.location.pathname));
      setSidebarOpen(false);
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  useEffect(() => {
    if (!sidebarOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSidebarOpen(false);
        const toggle = document.querySelector<HTMLButtonElement>('[data-testid="sidebar-toggle"]');
        toggle?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [sidebarOpen]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    applyThemeTokens(document.documentElement, theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage write errors in restricted environments.
    }
  }, [theme]);

  const fetchHealth = useCallback(async (signal?: AbortSignal) => {
    if (typeof fetch !== 'function') {
      setApiStatus('unavailable');
      setHealth(null);
      setRequestError('Fetch API unavailable in this environment');
      return;
    }

    setIsRefreshing(true);
    setRequestError(null);

    try {
      const res = await fetch('/api/v1/health', { signal });
      let data: ApiHealthPayload | null = null;
      try {
        data = (await res.json()) as ApiHealthPayload;
      } catch {
        data = null;
      }

      if (data && typeof data === 'object') {
        setHealth(data);
        setApiStatus(res.ok && data.status === 'ok' ? 'connected' : 'unavailable');
        if (!res.ok) {
          setRequestError(data.database?.error ?? `Unexpected status: ${res.status}`);
        }
      } else {
        setHealth(null);
        setApiStatus('unavailable');
        setRequestError(`Unexpected status: ${res.status}`);
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setHealth(null);
      setApiStatus('unavailable');
      setRequestError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  const fetchSession = useCallback(async (signal?: AbortSignal) => {
    if (typeof fetch !== 'function') {
      setCurrentUser(null);
      setSessionLoading(false);
      return;
    }

    setSessionLoading(true);
    try {
      const session = await getCurrentSession(signal);
      setCurrentUser(session?.user ?? null);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setCurrentUser(null);
    } finally {
      setSessionLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchHealth(controller.signal);
    void fetchSession(controller.signal);

    return () => {
      controller.abort();
    };
  }, [fetchHealth, fetchSession]);

  const handleAuthSuccess = useCallback(
    (user: AuthUser) => {
      setCurrentUser(user);
      setAuthNotice(`Signed in as ${user.name}`);
      navigate('/');
    },
    [navigate],
  );

  const handleLogout = useCallback(async () => {
    setIsLoggingOut(true);
    try {
      await logoutUser();
      setCurrentUser(null);
      setAuthNotice('You have been signed out.');
      navigate('/login');
    } catch (err: unknown) {
      setAuthNotice(err instanceof Error ? err.message : 'Unable to sign out right now.');
    } finally {
      setIsLoggingOut(false);
    }
  }, [navigate]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const isDark = theme === 'dark';
  const db = health?.database;
  const dbState: ConnectionState =
    apiStatus === 'loading' ? 'loading' : db?.status === 'ok' ? 'connected' : 'unavailable';
  const cache = health?.cache;
  const cacheState: ConnectionState =
    apiStatus === 'loading' ? 'loading' : cache?.status === 'ok' ? 'connected' : 'unavailable';
  const storage = health?.storage;
  const storageState: ConnectionState =
    apiStatus === 'loading' ? 'loading' : storage?.status === 'ok' ? 'connected' : 'unavailable';
  const deployment = health?.deployment;
  const deploymentState: ConnectionState =
    apiStatus === 'loading' ? 'loading' : deployment?.status === 'ok' ? 'connected' : 'unavailable';
  const backup = health?.backup;
  const backupState: ConnectionState =
    apiStatus === 'loading' ? 'loading' : backup?.status === 'ok' ? 'connected' : 'unavailable';
  const migrationSummary = getMigrationSummary(dbState, db);
  const activeModule = MODULE_BY_PATH.get(route) ?? null;
  const activeOrgMembersId = extractOrgMembersId(route);
  const activeRepoEventsId = extractRepoEventsId(route);

  return (
    <div className="app-shell" data-testid="app-shell" data-theme={theme}>
      <a
        href="#main-content"
        className="skip-link"
        data-testid="skip-to-main-link"
        onClick={() => {
          document.getElementById('main-content')?.focus();
        }}
      >
        Skip to main content
      </a>
      <header className="app-header">
        <div className="app-header-inner">
          <div className="brand-group">
            <button
              type="button"
              className="sidebar-toggle"
              data-testid="sidebar-toggle"
              onClick={() => setSidebarOpen((prev) => !prev)}
              aria-expanded={sidebarOpen}
              aria-controls="app-sidebar-nav"
              aria-label={sidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
            >
              <MenuIcon />
            </button>

            <a
              href="/"
              className="brand brand-link"
              onClick={(event) => {
                event.preventDefault();
                navigate('/');
              }}
            >
              <span className="brand-mark" aria-hidden="true">
                TP
              </span>
              <h1 className="brand-title">TesyPilot AI</h1>
            </a>

            <nav className="header-nav" aria-label="Main navigation">
              <a
                href="/"
                className={route === '/' ? 'nav-link nav-link--active' : 'nav-link'}
                data-testid="nav-overview"
                aria-current={route === '/' ? 'page' : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  navigate('/');
                }}
              >
                Overview
              </a>
              {!currentUser && (
                <>
                  <a
                    href="/login"
                    className={route === '/login' ? 'nav-link nav-link--active' : 'nav-link'}
                    data-testid="nav-login"
                    aria-current={route === '/login' ? 'page' : undefined}
                    onClick={(event) => {
                      event.preventDefault();
                      setAuthNotice(null);
                      navigate('/login');
                    }}
                  >
                    Sign in
                  </a>
                  <a
                    href="/register"
                    className={route === '/register' ? 'nav-link nav-link--active' : 'nav-link'}
                    data-testid="nav-register"
                    aria-current={route === '/register' ? 'page' : undefined}
                    onClick={(event) => {
                      event.preventDefault();
                      setAuthNotice(null);
                      navigate('/register');
                    }}
                  >
                    Create account
                  </a>
                </>
              )}
            </nav>
          </div>

          <div className="header-actions">
            {currentUser && (
              <div className="header-user" data-testid="header-user-menu">
                <span className="header-user-email" data-testid="header-user-email">
                  {currentUser.email}
                </span>
                <button
                  type="button"
                  className="refresh-button"
                  data-testid="logout-button"
                  onClick={() => void handleLogout()}
                  disabled={isLoggingOut}
                >
                  {isLoggingOut ? 'Signing out...' : 'Sign out'}
                </button>
              </div>
            )}
            <button
              type="button"
              className="theme-toggle"
              data-testid="theme-toggle"
              onClick={toggleTheme}
              aria-pressed={isDark}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {isDark ? <SunIcon /> : <MoonIcon />}
              <span className="theme-toggle-label">{isDark ? 'Light mode' : 'Dark mode'}</span>
            </button>
          </div>
        </div>
      </header>

      <div className="app-body">
        {sidebarOpen && (
          <button
            type="button"
            className="sidebar-backdrop"
            data-testid="sidebar-backdrop"
            aria-label="Close navigation menu"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        <aside
          id="app-sidebar-nav"
          className={sidebarOpen ? 'app-sidebar app-sidebar--open' : 'app-sidebar'}
          data-testid="app-sidebar"
          aria-label="Module navigation"
        >
          <div className="sidebar-scroll">
            <div className="sidebar-section">
              <p className="sidebar-section-label">Platform</p>
              <a
                href="/"
                className={route === '/' ? 'sidebar-link sidebar-link--active' : 'sidebar-link'}
                data-testid="sidebar-link-overview"
                aria-current={route === '/' ? 'page' : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  navigate('/');
                }}
              >
                <ModuleIcon id="overview" />
                <span>Overview</span>
              </a>
              {APP_MODULES.filter((mod) => mod.section === 'Platform').map((mod) => {
                const isActive = route === mod.path;
                return (
                  <a
                    key={mod.id}
                    href={mod.path}
                    className={isActive ? 'sidebar-link sidebar-link--active' : 'sidebar-link'}
                    data-testid={`sidebar-link-${mod.id}`}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={(event) => {
                      event.preventDefault();
                      navigate(mod.path);
                    }}
                  >
                    <ModuleIcon id={mod.id} />
                    <span>{mod.name}</span>
                  </a>
                );
              })}
              <a
                href="/design-system"
                className={
                  route === '/design-system' ? 'sidebar-link sidebar-link--active' : 'sidebar-link'
                }
                data-testid="sidebar-link-design-system"
                aria-current={route === '/design-system' ? 'page' : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  navigate('/design-system');
                }}
              >
                <ModuleIcon id="design-system" />
                <span>Design System</span>
              </a>
            </div>

            {SIDEBAR_SECTIONS.filter((section) => section !== 'Platform').map((section) => (
              <div key={section} className="sidebar-section">
                <p className="sidebar-section-label">{section}</p>
                {APP_MODULES.filter((mod) => mod.section === section).map((mod) => {
                  const isActive = route === mod.path;
                  return (
                    <a
                      key={mod.id}
                      href={mod.path}
                      className={isActive ? 'sidebar-link sidebar-link--active' : 'sidebar-link'}
                      data-testid={`sidebar-link-${mod.id}`}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={(event) => {
                        event.preventDefault();
                        navigate(mod.path);
                      }}
                    >
                      <ModuleIcon id={mod.id} />
                      <span>{mod.name}</span>
                    </a>
                  );
                })}
              </div>
            ))}
          </div>
        </aside>

        <main id="main-content" tabIndex={-1} className="app-main" data-testid="app-content">
          {authNotice && (
            <div className="auth-alert auth-alert--success" role="status" data-testid="auth-notice">
              <span>{authNotice}</span>
              <button
                type="button"
                className="auth-inline-toggle"
                onClick={() => setAuthNotice(null)}
                aria-label="Dismiss message"
              >
                Dismiss
              </button>
            </div>
          )}

          {route === '/login' || route === '/register' ? (
            <AuthPage
              mode={route === '/login' ? 'login' : 'register'}
              onModeChange={(nextMode) => {
                setAuthNotice(null);
                navigate(nextMode === 'login' ? '/login' : '/register');
              }}
              onSuccess={handleAuthSuccess}
              onNavigateHome={() => navigate('/')}
            />
          ) : activeOrgMembersId ? (
            <OrgMembersPage
              orgId={activeOrgMembersId}
              currentUser={currentUser}
              onBack={() => navigate('/organizations')}
              onNavigateLogin={() => navigate('/login')}
            />
          ) : route === '/organizations' ? (
            <OrganizationsPage
              currentUser={currentUser}
              sessionLoading={sessionLoading}
              onNavigateLogin={() => {
                setAuthNotice(null);
                navigate('/login');
              }}
              onNavigateRegister={() => {
                setAuthNotice(null);
                navigate('/register');
              }}
              onNavigateHome={() => navigate('/')}
              onOpenOrgMembers={(orgId) =>
                navigate(`/organizations/${encodeURIComponent(orgId)}/members`)
              }
              onUserUpdated={() => void fetchSession()}
            />
          ) : activeRepoEventsId ? (
            <RepositoryEventsPage
              repositoryId={activeRepoEventsId}
              currentUser={currentUser}
              onBack={() => navigate('/repositories')}
              onNavigateLogin={() => navigate('/login')}
            />
          ) : route === '/repositories' ? (
            <RepositoriesPage
              currentUser={currentUser}
              sessionLoading={sessionLoading}
              onNavigateLogin={() => {
                setAuthNotice(null);
                navigate('/login');
              }}
              onNavigateRegister={() => {
                setAuthNotice(null);
                navigate('/register');
              }}
              onNavigateHome={() => navigate('/')}
              onNavigateOrganizations={() => navigate('/organizations')}
              onOpenRepoEvents={(repositoryId) =>
                navigate(`/repositories/${encodeURIComponent(repositoryId)}/events`)
              }
              onOpenAnalysis={() => navigate('/analysis')}
              onOpenGeneration={() => navigate('/test-generation')}
            />
          ) : route === '/analysis/graph' ? (
            <KnowledgeGraphPage
              currentUser={currentUser}
              sessionLoading={sessionLoading}
              onBack={() => navigate('/analysis')}
              onNavigateLogin={() => {
                setAuthNotice(null);
                navigate('/login');
              }}
            />
          ) : route === '/analysis' ? (
            <AnalysisPage
              currentUser={currentUser}
              sessionLoading={sessionLoading}
              onNavigateLogin={() => {
                setAuthNotice(null);
                navigate('/login');
              }}
              onNavigateRegister={() => {
                setAuthNotice(null);
                navigate('/register');
              }}
              onNavigateHome={() => navigate('/')}
              onOpenGraph={() => navigate('/analysis/graph')}
            />
          ) : route === '/test-generation' ? (
            <GenerationPage
              currentUser={currentUser}
              sessionLoading={sessionLoading}
              onNavigateLogin={() => {
                setAuthNotice(null);
                navigate('/login');
              }}
              onNavigateRegister={() => {
                setAuthNotice(null);
                navigate('/register');
              }}
              onNavigateHome={() => navigate('/')}
            />
          ) : route === '/test-execution' ? (
            <ExecutionsPage
              currentUser={currentUser}
              sessionLoading={sessionLoading}
              onNavigateLogin={() => {
                setAuthNotice(null);
                navigate('/login');
              }}
              onNavigateRegister={() => {
                setAuthNotice(null);
                navigate('/register');
              }}
              onNavigateHome={() => navigate('/')}
            />
          ) : route === '/api-testing' ? (
            <ApiTestsPage
              currentUser={currentUser}
              sessionLoading={sessionLoading}
              onNavigateLogin={() => {
                setAuthNotice(null);
                navigate('/login');
              }}
              onNavigateRegister={() => {
                setAuthNotice(null);
                navigate('/register');
              }}
              onNavigateHome={() => navigate('/')}
            />
          ) : route === '/e2e-testing' ? (
            <E2ETestingPage
              currentUser={currentUser}
              sessionLoading={sessionLoading}
              onNavigateLogin={() => {
                setAuthNotice(null);
                navigate('/login');
              }}
              onNavigateRegister={() => {
                setAuthNotice(null);
                navigate('/register');
              }}
              onNavigateHome={() => navigate('/')}
            />
          ) : route === '/coverage' ? (
            <CoveragePage
              currentUser={currentUser}
              sessionLoading={sessionLoading}
              onNavigateLogin={() => {
                setAuthNotice(null);
                navigate('/login');
              }}
              onNavigateRegister={() => {
                setAuthNotice(null);
                navigate('/register');
              }}
              onNavigateHome={() => navigate('/')}
            />
          ) : route === '/test-repair' ? (
            <RepairPage
              currentUser={currentUser}
              sessionLoading={sessionLoading}
              onNavigateLogin={() => {
                setAuthNotice(null);
                navigate('/login');
              }}
              onNavigateRegister={() => {
                setAuthNotice(null);
                navigate('/register');
              }}
              onNavigateHome={() => navigate('/')}
            />
          ) : route === '/bug-detection' || route === '/issues' ? (
            <IssuesPage
              currentUser={currentUser}
              sessionLoading={sessionLoading}
              onNavigateLogin={() => {
                setAuthNotice(null);
                navigate('/login');
              }}
              onNavigateRegister={() => {
                setAuthNotice(null);
                navigate('/register');
              }}
              onNavigateHome={() => navigate('/')}
            />
          ) : route === '/regression' ? (
            <RegressionPage
              currentUser={currentUser}
              sessionLoading={sessionLoading}
              onNavigateLogin={() => {
                setAuthNotice(null);
                navigate('/login');
              }}
              onNavigateRegister={() => {
                setAuthNotice(null);
                navigate('/register');
              }}
              onNavigateHome={() => navigate('/')}
            />
          ) : route === '/performance' ? (
            <PerformancePage
              currentUser={currentUser}
              sessionLoading={sessionLoading}
              onNavigateLogin={() => {
                setAuthNotice(null);
                navigate('/login');
              }}
              onNavigateRegister={() => {
                setAuthNotice(null);
                navigate('/register');
              }}
              onNavigateHome={() => navigate('/')}
            />
          ) : route === '/security' ? (
            <SecurityPage
              currentUser={currentUser}
              sessionLoading={sessionLoading}
              onNavigateLogin={() => {
                setAuthNotice(null);
                navigate('/login');
              }}
              onNavigateRegister={() => {
                setAuthNotice(null);
                navigate('/register');
              }}
              onNavigateHome={() => navigate('/')}
            />
          ) : route === '/design-system' ? (
            <DesignSystemPage
              theme={theme}
              onNavigateHome={() => navigate('/')}
              onNavigateDashboard={() => navigate('/dashboard')}
            />
          ) : route === '/dashboard' ? (
            <DashboardPage
              currentUser={currentUser}
              sessionLoading={sessionLoading}
              onNavigateLogin={() => {
                setAuthNotice(null);
                navigate('/login');
              }}
              onNavigateRegister={() => {
                setAuthNotice(null);
                navigate('/register');
              }}
              onNavigateHome={() => navigate('/')}
            />
          ) : route === '/reports' ? (
            <ReportsPage
              currentUser={currentUser}
              sessionLoading={sessionLoading}
              onNavigateLogin={() => {
                setAuthNotice(null);
                navigate('/login');
              }}
              onNavigateRegister={() => {
                setAuthNotice(null);
                navigate('/register');
              }}
              onNavigateHome={() => navigate('/')}
            />
          ) : activeModule ? (
            <ModulePlaceholderPage module={activeModule} onNavigateHome={() => navigate('/')} />
          ) : (
            <>
              <section className="hero-card" aria-labelledby="platform-overview">
                <div className="hero-badge-row">
                  <span className="badge">Quality Engineering Platform</span>
                  <span
                    className={pillClass(
                      apiStatus === 'connected'
                        ? 'ok'
                        : apiStatus === 'unavailable'
                          ? 'error'
                          : 'loading',
                    )}
                    data-testid="api-status"
                  >
                    {apiStatus === 'connected'
                      ? 'API Connected'
                      : apiStatus === 'unavailable'
                        ? 'API Unavailable'
                        : 'Checking API...'}
                  </span>
                </div>
                <h2 id="platform-overview" className="feature-card-title">
                  Autonomous Quality Engineering
                </h2>
                <p className="hero-description">
                  Autonomous AI-powered software testing and quality engineering platform.
                </p>

                <div className="hero-actions" data-testid="account-cta">
                  {sessionLoading ? (
                    <span className="status-pill status-pill--loading" data-testid="session-status">
                      Checking session...
                    </span>
                  ) : currentUser ? (
                    <div className="signed-in-bar" data-testid="session-status">
                      <span className="status-pill status-pill--ok">
                        Signed in as {currentUser.name}
                      </span>
                      <button
                        type="button"
                        className="refresh-button"
                        onClick={() => void handleLogout()}
                        disabled={isLoggingOut}
                      >
                        {isLoggingOut ? 'Signing out...' : 'Sign out'}
                      </button>
                    </div>
                  ) : (
                    <>
                      <a
                        href="/register"
                        className="cta-button cta-button--primary"
                        data-testid="hero-register-link"
                        onClick={(event) => {
                          event.preventDefault();
                          setAuthNotice(null);
                          navigate('/register');
                        }}
                      >
                        Create account
                      </a>
                      <a
                        href="/login"
                        className="cta-button cta-button--secondary"
                        data-testid="hero-login-link"
                        onClick={(event) => {
                          event.preventDefault();
                          setAuthNotice(null);
                          navigate('/login');
                        }}
                      >
                        Sign in
                      </a>
                    </>
                  )}
                  <a
                    href="/design-system"
                    className="cta-button cta-button--secondary"
                    data-testid="home-design-system-link"
                    onClick={(event) => {
                      event.preventDefault();
                      navigate('/design-system');
                    }}
                  >
                    Theme &amp; Screen States
                  </a>
                </div>
              </section>

              <section
                className="status-section"
                aria-labelledby="system-status-heading"
                data-testid="system-status"
              >
                <div className="status-section-header">
                  <div>
                    <h2 id="system-status-heading" className="feature-card-title">
                      System Status
                    </h2>
                    <p className="feature-card-body">
                      Live connectivity and schema migration state reported by the backend API.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="refresh-button"
                    data-testid="refresh-status"
                    onClick={() => void fetchHealth()}
                    disabled={isRefreshing}
                  >
                    {isRefreshing ? 'Refreshing...' : 'Refresh Status'}
                  </button>
                </div>

                <div className="status-grid">
                  <article className="status-card" data-testid="database-status-card">
                    <div className="status-card-header">
                      <h3 className="feature-card-title">PostgreSQL Database</h3>
                      <span
                        className={pillClass(
                          dbState === 'connected'
                            ? 'ok'
                            : dbState === 'unavailable'
                              ? 'error'
                              : 'loading',
                        )}
                        data-testid="database-status"
                      >
                        {dbState === 'connected'
                          ? 'Connected'
                          : dbState === 'unavailable'
                            ? 'Unavailable'
                            : 'Checking...'}
                      </span>
                    </div>
                    <dl className="status-meta">
                      <div className="status-meta-row">
                        <dt>Database</dt>
                        <dd data-testid="database-name">{db?.database ?? '—'}</dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Server Version</dt>
                        <dd data-testid="database-version">{db?.serverVersion ?? '—'}</dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Latency</dt>
                        <dd data-testid="database-latency">
                          {typeof db?.latencyMs === 'number' ? `${db.latencyMs} ms` : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Environment</dt>
                        <dd data-testid="api-env">{health?.env ?? '—'}</dd>
                      </div>
                    </dl>
                    {(db?.error || requestError) && (
                      <p className="status-error-text" data-testid="database-error">
                        {db?.error ?? requestError}
                      </p>
                    )}
                  </article>

                  <article className="status-card" data-testid="migrations-status-card">
                    <div className="status-card-header">
                      <h3 className="feature-card-title">Schema Migrations</h3>
                      <span
                        className={pillClass(migrationSummary.variant)}
                        data-testid="migrations-status"
                      >
                        {migrationSummary.label}
                      </span>
                    </div>
                    <dl className="status-meta">
                      <div className="status-meta-row">
                        <dt>Tracking Table</dt>
                        <dd data-testid="migrations-table">{db?.migrations?.table ?? '—'}</dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Applied</dt>
                        <dd data-testid="migrations-applied-count">
                          {typeof db?.migrations?.appliedCount === 'number'
                            ? db.migrations.appliedCount
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Pending</dt>
                        <dd data-testid="migrations-pending-count">
                          {typeof db?.migrations?.pendingCount === 'number'
                            ? db.migrations.pendingCount
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Latest Migration</dt>
                        <dd data-testid="migrations-latest">
                          {db?.migrations ? (db.migrations.latest ?? 'None applied yet') : '—'}
                        </dd>
                      </div>
                    </dl>
                  </article>

                  <article className="status-card" data-testid="rbac-status-card">
                    <div className="status-card-header">
                      <h3 className="feature-card-title">Access Control (RBAC)</h3>
                      <span
                        className={pillClass(
                          apiStatus === 'loading'
                            ? 'loading'
                            : health?.rbac?.status === 'ok'
                              ? 'ok'
                              : 'error',
                        )}
                        data-testid="rbac-status"
                      >
                        {apiStatus === 'loading'
                          ? 'Checking...'
                          : health?.rbac?.status === 'ok'
                            ? 'Enforced'
                            : 'Unavailable'}
                      </span>
                    </div>
                    <dl className="status-meta">
                      <div className="status-meta-row">
                        <dt>Roles</dt>
                        <dd data-testid="rbac-roles">
                          {health?.rbac?.roles
                            ? health.rbac.roles
                                .map((role) => health.rbac?.roleLabels[role] ?? role)
                                .join(', ')
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Org Scope Header</dt>
                        <dd data-testid="rbac-org-header">
                          {health?.rbac?.organizationHeader ?? '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Tenant Isolation</dt>
                        <dd data-testid="rbac-isolation">
                          {health?.rbac
                            ? health.rbac.tenantIsolationEnforced
                              ? 'Enabled'
                              : 'Disabled'
                            : '—'}
                        </dd>
                      </div>
                    </dl>
                  </article>

                  <article className="status-card" data-testid="cache-status-card">
                    <div className="status-card-header">
                      <h3 className="feature-card-title">Redis Cache</h3>
                      <span
                        className={pillClass(
                          cacheState === 'connected'
                            ? 'ok'
                            : cacheState === 'unavailable'
                              ? 'error'
                              : 'loading',
                        )}
                        data-testid="cache-status"
                      >
                        {cacheState === 'connected'
                          ? 'Connected'
                          : cacheState === 'unavailable'
                            ? 'Unavailable'
                            : 'Checking...'}
                      </span>
                    </div>
                    <dl className="status-meta">
                      <div className="status-meta-row">
                        <dt>Engine</dt>
                        <dd data-testid="cache-type">{cache?.type ?? 'redis'}</dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Response</dt>
                        <dd data-testid="cache-response">{cache?.response ?? '—'}</dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Latency</dt>
                        <dd data-testid="cache-latency">
                          {typeof cache?.latencyMs === 'number' ? `${cache.latencyMs} ms` : '—'}
                        </dd>
                      </div>
                    </dl>
                    {cache?.error && (
                      <p className="status-error-text" data-testid="cache-error">
                        {cache.error}
                      </p>
                    )}
                  </article>

                  <article className="status-card" data-testid="storage-status-card">
                    <div className="status-card-header">
                      <h3 className="feature-card-title">Artifact Storage</h3>
                      <span
                        className={pillClass(
                          storageState === 'connected'
                            ? 'ok'
                            : storageState === 'unavailable'
                              ? 'error'
                              : 'loading',
                        )}
                        data-testid="storage-status"
                      >
                        {storageState === 'connected'
                          ? 'Writable'
                          : storageState === 'unavailable'
                            ? 'Unavailable'
                            : 'Checking...'}
                      </span>
                    </div>
                    <dl className="status-meta">
                      <div className="status-meta-row">
                        <dt>Backend</dt>
                        <dd data-testid="storage-type">{storage?.type ?? 'filesystem'}</dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Path</dt>
                        <dd data-testid="storage-path">{storage?.path ?? '—'}</dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Writable</dt>
                        <dd data-testid="storage-writable">
                          {typeof storage?.writable === 'boolean'
                            ? storage.writable
                              ? 'Yes'
                              : 'No'
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Latency</dt>
                        <dd data-testid="storage-latency">
                          {typeof storage?.latencyMs === 'number' ? `${storage.latencyMs} ms` : '—'}
                        </dd>
                      </div>
                    </dl>
                    {storage?.error && (
                      <p className="status-error-text" data-testid="storage-error">
                        {storage.error}
                      </p>
                    )}
                  </article>

                  <article className="status-card" data-testid="deployment-status-card">
                    <div className="status-card-header">
                      <h3 className="feature-card-title">Deployment Pipeline</h3>
                      <span
                        className={pillClass(
                          deploymentState === 'connected'
                            ? 'ok'
                            : deploymentState === 'unavailable'
                              ? 'error'
                              : 'loading',
                        )}
                        data-testid="deployment-status"
                      >
                        {deploymentState === 'connected'
                          ? 'Configured'
                          : deploymentState === 'unavailable'
                            ? 'Incomplete'
                            : 'Checking...'}
                      </span>
                    </div>
                    <dl className="status-meta">
                      <div className="status-meta-row">
                        <dt>Active Environment</dt>
                        <dd data-testid="deployment-active-env">
                          {deployment?.activeEnvironment ?? '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Environments</dt>
                        <dd data-testid="deployment-environments">
                          {deployment?.environments && deployment.environments.length > 0
                            ? deployment.environments.join(', ')
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Pipeline File</dt>
                        <dd data-testid="deployment-pipeline-file">
                          {deployment?.pipelinePath ?? '—'}
                        </dd>
                      </div>
                    </dl>
                    {deployment?.error && (
                      <p className="status-error-text" data-testid="deployment-error">
                        {deployment.error}
                      </p>
                    )}
                  </article>

                  <article className="status-card" data-testid="backup-status-card">
                    <div className="status-card-header">
                      <h3 className="feature-card-title">Database Backups</h3>
                      <span
                        className={pillClass(
                          backupState === 'connected'
                            ? 'ok'
                            : backupState === 'unavailable'
                              ? 'error'
                              : 'loading',
                        )}
                        data-testid="backup-status"
                      >
                        {backupState === 'connected'
                          ? 'Ready'
                          : backupState === 'unavailable'
                            ? 'Unavailable'
                            : 'Checking...'}
                      </span>
                    </div>
                    <dl className="status-meta">
                      <div className="status-meta-row">
                        <dt>Job Script</dt>
                        <dd data-testid="backup-script-status">
                          {backup ? (backup.scriptAvailable ? 'Available' : 'Missing') : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Backup Directory</dt>
                        <dd data-testid="backup-dir-status">
                          {typeof backup?.backupDirWritable === 'boolean'
                            ? backup.backupDirWritable
                              ? 'Writable'
                              : 'Unavailable'
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Retention</dt>
                        <dd data-testid="backup-retention">
                          {typeof backup?.retentionDays === 'number'
                            ? `${backup.retentionDays} days`
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Archives</dt>
                        <dd data-testid="backup-count">
                          {typeof backup?.backupCount === 'number' ? backup.backupCount : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Latest Backup</dt>
                        <dd data-testid="backup-latest">
                          {backup ? (backup.latestBackup?.file ?? 'None recorded yet') : '—'}
                        </dd>
                      </div>
                    </dl>
                    {backup?.error && (
                      <p className="status-error-text" data-testid="backup-error">
                        {backup.error}
                      </p>
                    )}
                  </article>

                  <article className="status-card" data-testid="monitoring-status-card">
                    <div className="status-card-header">
                      <h3 className="feature-card-title">Observability &amp; Secrets</h3>
                      <span
                        className={pillClass(
                          apiStatus === 'loading'
                            ? 'loading'
                            : health?.monitoring?.status === 'ok' &&
                                health?.secrets?.status === 'ok'
                              ? 'ok'
                              : 'error',
                        )}
                        data-testid="monitoring-status"
                      >
                        {apiStatus === 'loading'
                          ? 'Checking...'
                          : health?.monitoring?.status === 'ok' && health?.secrets?.status === 'ok'
                            ? 'Healthy'
                            : 'Degraded'}
                      </span>
                    </div>
                    <dl className="status-meta">
                      <div className="status-meta-row">
                        <dt>HTTP Requests</dt>
                        <dd data-testid="monitoring-requests">
                          {typeof health?.monitoring?.totalRequests === 'number'
                            ? health.monitoring.totalRequests
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>5xx Errors</dt>
                        <dd data-testid="monitoring-errors">
                          {typeof health?.monitoring?.totalErrors === 'number'
                            ? health.monitoring.totalErrors
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Active Alerts</dt>
                        <dd data-testid="monitoring-alerts">
                          {typeof health?.monitoring?.activeAlerts === 'number'
                            ? health.monitoring.activeAlerts
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Secrets ({health?.secrets?.source ?? 'environment'})</dt>
                        <dd data-testid="secrets-status">
                          {health?.secrets
                            ? `${health.secrets.loadedCount} loaded (${health.secrets.status})`
                            : '—'}
                        </dd>
                      </div>
                    </dl>
                  </article>

                  <article className="status-card" data-testid="nfr-status-card">
                    <div className="status-card-header">
                      <h3 className="feature-card-title">NFR &amp; SLA Compliance</h3>
                      <span
                        role="status"
                        aria-live="polite"
                        className={pillClass(
                          apiStatus === 'loading'
                            ? 'loading'
                            : health?.nfr?.status === 'ok'
                              ? 'ok'
                              : health?.nfr
                                ? 'warn'
                                : 'loading',
                        )}
                        data-testid="nfr-status"
                      >
                        {apiStatus === 'loading'
                          ? 'Checking...'
                          : health?.nfr?.status === 'ok'
                            ? 'Meeting SLAs'
                            : health?.nfr
                              ? 'Degraded'
                              : 'Unavailable'}
                      </span>
                    </div>
                    <dl className="status-meta">
                      <div className="status-meta-row">
                        <dt>Source Code Security (NFR-003)</dt>
                        <dd data-testid="nfr-003-status">
                          {health?.nfr
                            ? health.nfr.security.encryptionAtRest.enabled &&
                              health.nfr.security.encryptionInTransit.hstsEnabled &&
                              health.nfr.security.unauthorizedAccessBlocked
                              ? `${health.nfr.security.encryptionAtRest.algorithm.toUpperCase()} + HSTS + RBAC`
                              : 'Check failed'
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Webhook Async Ack (NFR-005)</dt>
                        <dd data-testid="nfr-005-status">
                          {health?.nfr
                            ? `${health.nfr.webhooks.p95AckMs} ms p95 / ≤ ${health.nfr.webhooks.slaTargetMs} ms (${health.nfr.webhooks.status})`
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Dashboard Load (NFR-006)</dt>
                        <dd data-testid="nfr-006-status">
                          {health?.nfr
                            ? `${health.nfr.dashboard.p95LoadMs} ms p95 / ≤ ${health.nfr.dashboard.targetP95Ms} ms (${health.nfr.dashboard.withinSla ? 'ok' : 'degraded'})`
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Monthly Availability (NFR-007)</dt>
                        <dd data-testid="nfr-007-status">
                          {health?.nfr
                            ? `${health.nfr.availability.availabilityPercent}% / ≥ ${health.nfr.availability.targetPercent}% (${health.nfr.availability.monthlyErrorBudgetMinutes}m budget)`
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Worker Scaling (NFR-008)</dt>
                        <dd data-testid="nfr-008-status">
                          {health?.nfr?.workerScaling
                            ? `${health.nfr.workerScaling.configuredMaxContainers} max containers / ≥ ${health.nfr.workerScaling.minConcurrentTarget} (${health.nfr.workerScaling.status})`
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Accessibility (NFR-009)</dt>
                        <dd data-testid="nfr-009-status">
                          {health?.nfr?.accessibility
                            ? `${health.nfr.accessibility.standard} · Contrast ≥ ${health.nfr.accessibility.minTextContrastRatio}:1`
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Observability (NFR-010)</dt>
                        <dd data-testid="nfr-010-status">
                          {health?.nfr?.observability
                            ? `Logs + Metrics + Traces · ${health.nfr.observability.retentionDays}d retention (${health.nfr.observability.status})`
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>Backup &amp; DR (NFR-011)</dt>
                        <dd data-testid="nfr-011-status">
                          {health?.nfr?.backupRecovery
                            ? `Every ${health.nfr.backupRecovery.scheduleIntervalHours}h · RTO ${health.nfr.backupRecovery.rtoHours}h · RPO ${health.nfr.backupRecovery.rpoHours}h (${health.nfr.backupRecovery.status})`
                            : '—'}
                        </dd>
                      </div>
                      <div className="status-meta-row">
                        <dt>AI Findings Labeling (NFR-012)</dt>
                        <dd data-testid="nfr-012-status">
                          {health?.nfr?.aiFindings
                            ? `Confidence + visual distinction (${health.nfr.aiFindings.status})`
                            : '—'}
                        </dd>
                      </div>
                    </dl>
                  </article>
                </div>

                {health?.timestamp && (
                  <p className="status-timestamp" data-testid="status-timestamp">
                    Last checked: {health.timestamp}
                  </p>
                )}
              </section>

              <section className="feature-grid" aria-label="Platform capabilities">
                {CAPABILITIES.map((cap) => (
                  <article key={cap.title} className="feature-card">
                    <h3 className="feature-card-title">{cap.title}</h3>
                    <p className="feature-card-body">{cap.description}</p>
                  </article>
                ))}
              </section>

              <section
                className="status-section"
                aria-labelledby="platform-modules-heading"
                data-testid="module-directory"
              >
                <div className="status-section-header">
                  <div>
                    <h2 id="platform-modules-heading" className="feature-card-title">
                      Platform Modules
                    </h2>
                    <p className="feature-card-body">
                      Jump directly into any workspace module from the sidebar or directory below.
                    </p>
                  </div>
                </div>

                <div className="module-grid">
                  {APP_MODULES.map((mod) => (
                    <a
                      key={mod.id}
                      href={mod.path}
                      className="module-card"
                      data-testid={`module-card-${mod.id}`}
                      onClick={(event) => {
                        event.preventDefault();
                        navigate(mod.path);
                      }}
                    >
                      <div className="module-card-top">
                        <span className="badge">{mod.code}</span>
                        <span className="module-card-icon" aria-hidden="true">
                          <ModuleIcon id={mod.id} />
                        </span>
                      </div>
                      <h3 className="feature-card-title">{mod.name}</h3>
                      <p className="feature-card-body">{mod.description}</p>
                    </a>
                  ))}
                </div>
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
