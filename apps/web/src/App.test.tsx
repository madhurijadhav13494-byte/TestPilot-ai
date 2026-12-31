import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from './App';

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
    vi.restoreAllMocks();
  });

  it('renders shell and live API, PostgreSQL database, and migration status', async () => {
    mockFetchByUrl({});

    render(<App />);
    const shell = screen.getByTestId('app-shell');
    expect(shell).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'TesyPilot AI' })).toBeInTheDocument();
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
    });
  });

  it('displays degraded PostgreSQL error details from 503 response', async () => {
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
});
