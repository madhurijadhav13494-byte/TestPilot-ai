import { useCallback, useEffect, useState } from 'react';
import { AuthPage, getCurrentSession, logoutUser, type AuthUser } from './pages/auth';

export type Theme = 'light' | 'dark';

type RoutePath = '/' | '/login' | '/register';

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

interface ApiHealthPayload {
  status?: 'ok' | 'error';
  service?: string;
  env?: string;
  timestamp?: string;
  database?: DatabaseHealthPayload;
}

const THEME_STORAGE_KEY = 'tesypilot-theme';

function normalizeRoute(pathname: string): RoutePath {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/login') return '/login';
  if (clean === '/register') return '/register';
  return '/';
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

export function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [route, setRoute] = useState<RoutePath>(getInitialRoute);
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
    if (typeof window !== 'undefined' && window.location.pathname !== nextRoute) {
      window.history.pushState({}, '', nextRoute);
    }
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setRoute(normalizeRoute(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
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
    apiStatus === 'loading'
      ? 'loading'
      : db?.status === 'ok'
        ? 'connected'
        : 'unavailable';
  const migrationSummary = getMigrationSummary(dbState, db);

  return (
    <div className="app-shell" data-testid="app-shell" data-theme={theme}>
      <header className="app-header">
        <div className="app-header-inner">
          <div className="brand-group">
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

      <main className="app-main">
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
          </>
        )}
      </main>
    </div>
  );
}
