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
      appliedCount: 2,
      pendingCount: 0,
      applied: ['0001_users.sql', '0002_organizations.sql'],
      pending: [],
      latest: '0002_organizations.sql',
    },
  },
};

describe('App', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      value: createStorageMock(),
      writable: true,
      configurable: true,
    });
    document.documentElement.removeAttribute('data-theme');
    vi.restoreAllMocks();
  });

  it('renders shell and live API, PostgreSQL database, and migration status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(healthyPayload), { status: 200 }),
    );

    render(<App />);
    const shell = screen.getByTestId('app-shell');
    expect(shell).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'TesyPilot AI' })).toBeInTheDocument();
    expect(
      screen.getByText('Autonomous AI-powered software testing and quality engineering platform.'),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('api-status')).toHaveTextContent('API Connected');
      expect(screen.getByTestId('database-status')).toHaveTextContent('Connected');
      expect(screen.getByTestId('database-name')).toHaveTextContent('teatpilot');
      expect(screen.getByTestId('database-version')).toHaveTextContent('16.6');
      expect(screen.getByTestId('database-latency')).toHaveTextContent('4 ms');
      expect(screen.getByTestId('migrations-status')).toHaveTextContent('Up to date');
      expect(screen.getByTestId('migrations-table')).toHaveTextContent('schema_migrations');
      expect(screen.getByTestId('migrations-applied-count')).toHaveTextContent('2');
      expect(screen.getByTestId('migrations-pending-count')).toHaveTextContent('0');
      expect(screen.getByTestId('migrations-latest')).toHaveTextContent('0002_organizations.sql');
    });
  });

  it('displays degraded PostgreSQL error details from 503 response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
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
    );

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('api-status')).toHaveTextContent('API Unavailable');
      expect(screen.getByTestId('database-status')).toHaveTextContent('Unavailable');
      expect(screen.getByTestId('migrations-status')).toHaveTextContent('Unavailable');
      expect(screen.getByTestId('database-error')).toHaveTextContent('ECONNREFUSED');
    });
  });

  it('handles API unavailable state gracefully on network error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Network error'));

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('api-status')).toHaveTextContent('API Unavailable');
      expect(screen.getByTestId('database-status')).toHaveTextContent('Unavailable');
    });
  });

  it('refreshes status when clicking Refresh Status', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify(healthyPayload), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ...healthyPayload,
            database: {
              ...healthyPayload.database,
              latencyMs: 9,
            },
          }),
          { status: 200 },
        ),
      );

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('database-latency')).toHaveTextContent('4 ms');
    });

    fireEvent.click(screen.getByTestId('refresh-status'));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('database-latency')).toHaveTextContent('9 ms');
    });
  });

  it('toggles between light and dark themes and persists preference', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(healthyPayload), { status: 200 }),
    );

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
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(healthyPayload), { status: 200 }),
    );

    render(<App />);
    expect(screen.getByTestId('app-shell')).toHaveAttribute('data-theme', 'dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(screen.getByTestId('theme-toggle')).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => {
      expect(screen.getByTestId('api-status')).toHaveTextContent('API Connected');
    });
  });
});
