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

  it('renders the TesyPilot AI shell heading and description', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'ok', service: 'api' }), { status: 200 }),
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
    });
  });

  it('handles API unavailable state gracefully', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Network error'));

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('api-status')).toHaveTextContent('API Unavailable');
    });
  });

  it('toggles between light and dark themes and persists preference', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ status: 'ok', service: 'api' }), { status: 200 }),
    );

    render(<App />);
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

  it('restores saved dark theme from localStorage on initial render', () => {
    window.localStorage.setItem('tesypilot-theme', 'dark');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ status: 'ok', service: 'api' }), { status: 200 }),
    );

    render(<App />);
    expect(screen.getByTestId('app-shell')).toHaveAttribute('data-theme', 'dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(screen.getByTestId('theme-toggle')).toHaveAttribute('aria-pressed', 'true');
  });
});
