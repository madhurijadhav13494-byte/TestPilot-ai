import { useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';

type ApiStatus = 'loading' | 'connected' | 'unavailable';

const THEME_STORAGE_KEY = 'tesypilot-theme';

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

export function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [apiStatus, setApiStatus] = useState<ApiStatus>('loading');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage write errors in restricted environments.
    }
  }, [theme]);

  useEffect(() => {
    if (typeof fetch !== 'function') {
      setApiStatus('unavailable');
      return;
    }

    const controller = new AbortController();

    fetch('/api/v1/health', { signal: controller.signal })
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Unexpected status: ${res.status}`);
        }
        return res.json();
      })
      .then((data: { status?: string }) => {
        setApiStatus(data?.status === 'ok' ? 'connected' : 'unavailable');
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setApiStatus('unavailable');
      });

    return () => {
      controller.abort();
    };
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const isDark = theme === 'dark';

  return (
    <div className="app-shell" data-testid="app-shell" data-theme={theme}>
      <header className="app-header">
        <div className="app-header-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              TP
            </span>
            <h1 className="brand-title">TesyPilot AI</h1>
          </div>
          <div className="header-actions">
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
        <section className="hero-card" aria-labelledby="platform-overview">
          <div className="hero-badge-row">
            <span className="badge">Quality Engineering Platform</span>
            <span
              className={`status-pill ${
                apiStatus === 'connected'
                  ? 'status-pill--ok'
                  : apiStatus === 'unavailable'
                    ? 'status-pill--error'
                    : 'status-pill--loading'
              }`}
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
        </section>

        <section className="feature-grid" aria-label="Platform capabilities">
          {CAPABILITIES.map((cap) => (
            <article key={cap.title} className="feature-card">
              <h3 className="feature-card-title">{cap.title}</h3>
              <p className="feature-card-body">{cap.description}</p>
            </article>
          ))}
        </section>
      </main>
    </div>
  );
}
