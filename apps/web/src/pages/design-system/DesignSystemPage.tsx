import { useState } from 'react';
import { ScreenState } from '../../components';
import {
  SCREEN_STATES,
  layout,
  radius,
  spacing,
  themeToCssVariables,
  typography,
  type ScreenStateMode,
  type ThemeMode,
} from '../../theme/tokens';

export interface DesignSystemPageProps {
  theme: ThemeMode;
  onNavigateHome: () => void;
  onNavigateDashboard: () => void;
}

const COLOR_TOKENS = [
  '--bg-primary',
  '--bg-secondary',
  '--bg-tertiary',
  '--bg-sidebar',
  '--text-primary',
  '--text-secondary',
  '--text-muted',
  '--border-color',
  '--accent-primary',
  '--accent-hover',
  '--status-ok-text',
  '--status-warn-text',
  '--status-err-text',
] as const;

const FR047_SECTIONS = [
  { id: 'overview', label: 'Overview' },
  { id: 'repositories', label: 'Connected Repositories' },
  { id: 'executions', label: 'Test Executions' },
  { id: 'generated-tests', label: 'Generated Test Cases' },
  { id: 'failed-tests', label: 'Failed Tests' },
  { id: 'bug-reports', label: 'Bug Reports' },
  { id: 'regression', label: 'Regression Analysis' },
  { id: 'coverage', label: 'Code Coverage' },
  { id: 'performance', label: 'Performance Reports' },
  { id: 'security', label: 'Security Findings' },
  { id: 'test-history', label: 'Test History' },
  { id: 'team-activity', label: 'Team Activity' },
] as const;

export function DesignSystemPage({
  theme,
  onNavigateHome,
  onNavigateDashboard,
}: DesignSystemPageProps) {
  const [previewState, setPreviewState] = useState<ScreenStateMode>('filled');
  const activeVars = themeToCssVariables(theme);

  return (
    <section
      className="module-page"
      data-testid="design-system-page"
      data-screen-state={previewState}
      aria-labelledby="design-system-heading"
    >
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Design System</span>
          <span className="status-pill status-pill--ok" data-testid="design-system-theme-badge">
            Theme: {theme}
          </span>
        </div>
        <h2 id="design-system-heading" className="module-page-title">
          Theme Tokens &amp; Screen States
        </h2>
        <p className="module-page-description">
          Every screen in TesyPilot AI is driven by the single design-token theme file
          (<code>apps/web/src/theme/tokens.ts</code>) and renders explicit empty, loading, error,
          and filled states.
        </p>
        <div className="hero-actions">
          <button
            type="button"
            className="btn btn-primary"
            data-testid="design-system-open-dashboard"
            onClick={onNavigateDashboard}
          >
            Open Quality Dashboard
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            data-testid="module-back-overview"
            onClick={onNavigateHome}
          >
            Back to overview
          </button>
        </div>
      </div>

      <section className="panel-card" data-testid="screen-state-preview-card">
        <div className="panel-card-header">
          <div>
            <h3 className="feature-card-title">Per-State Screen Preview</h3>
            <p className="feature-card-body">
              Switch states to inspect the shared empty, loading, error, and filled views.
            </p>
          </div>
          <div className="button-group" role="tablist" aria-label="Screen state preview">
            {SCREEN_STATES.map((mode) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={previewState === mode}
                className={previewState === mode ? 'btn btn-primary' : 'btn btn-secondary'}
                data-testid={`state-preview-tab-${mode}`}
                onClick={() => setPreviewState(mode)}
              >
                {mode.charAt(0).toUpperCase() + mode.slice(1)}
              </button>
            ))}
          </div>
        </div>

        <ScreenState
          state={previewState}
          testId="design-system-state-preview"
          title={
            previewState === 'loading'
              ? 'Loading workspace metrics...'
              : previewState === 'error'
                ? 'Unable to load workspace metrics'
                : 'No test executions yet'
          }
          description={
            previewState === 'loading'
              ? 'Fetching latest quality results using shared design tokens.'
              : 'Connect a repository and trigger a test run to populate this screen.'
          }
          errorMessage="API request failed (503 Service Unavailable). Retry to reconnect."
          onRetry={() => setPreviewState('filled')}
          actionLabel="Load sample state"
          onAction={() => setPreviewState('filled')}
        >
          <div className="kpi-grid" data-testid="state-preview-filled-content">
            <div className="kpi-card">
              <span className="kpi-label">Theme Source</span>
              <span className="kpi-value">tokens.ts</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Active Mode</span>
              <span className="kpi-value">{theme}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Base Radius</span>
              <span className="kpi-value">{radius.base}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Sidebar Width</span>
              <span className="kpi-value">{layout.sidebarWidth}</span>
            </div>
          </div>
        </ScreenState>
      </section>

      <section className="panel-card" data-testid="design-tokens-colors-card">
        <div className="panel-card-header">
          <h3 className="feature-card-title">Color Tokens ({theme})</h3>
          <span className="status-pill status-pill--ok">{COLOR_TOKENS.length} core tokens</span>
        </div>
        <div className="token-swatch-grid">
          {COLOR_TOKENS.map((varName) => (
            <div key={varName} className="token-swatch" data-testid={`token-color-${varName}`}>
              <span
                className="token-swatch-chip"
                style={{ backgroundColor: `var(${varName})` }}
                aria-hidden="true"
              />
              <div className="token-swatch-meta">
                <span className="token-swatch-name">{varName}</span>
                <span className="token-swatch-value">{activeVars[varName]}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="panel-card" data-testid="design-tokens-typography-card">
        <h3 className="feature-card-title">Typography Tokens</h3>
        <div className="token-scale-list">
          <div className="token-scale-row">
            <span className="token-scale-label">--font-sans</span>
            <span style={{ fontFamily: 'var(--font-sans)' }}>{typography.fontFamily.sans}</span>
          </div>
          <div className="token-scale-row">
            <span className="token-scale-label">--font-mono</span>
            <span style={{ fontFamily: 'var(--font-mono)' }}>{typography.fontFamily.mono}</span>
          </div>
        </div>
      </section>

      <section className="panel-card" data-testid="design-tokens-spacing-card">
        <h3 className="feature-card-title">Spacing &amp; Radius Tokens</h3>
        <div className="token-scale-list">
          {(['1', '2', '3', '4', '6', '8'] as const).map((step) => (
            <div key={step} className="token-scale-row">
              <span className="token-scale-label">
                --space-{step} ({spacing[step]})
              </span>
              <span
                className="token-space-bar"
                style={{ width: `var(--space-${step})` }}
                aria-hidden="true"
              />
            </div>
          ))}
        </div>
        <div className="token-radius-grid">
          {(['sm', 'inner', 'base', 'lg', 'xl', 'full'] as const).map((key) => (
            <div key={key} className="token-radius-item">
              <span
                className="token-radius-box"
                style={{ borderRadius: `var(--radius-${key})` }}
                aria-hidden="true"
              />
              <span className="token-swatch-name">--radius-{key}</span>
              <span className="token-swatch-value">{radius[key]}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="panel-card" data-testid="design-system-fr047-card">
        <div className="panel-card-header">
          <h3 className="feature-card-title">FR-047 Dashboard Sections</h3>
          <span className="status-pill status-pill--ok">{FR047_SECTIONS.length} sections</span>
        </div>
        <div className="dashboard-kpi-grid">
          {FR047_SECTIONS.map((sec) => (
            <div
              key={sec.id}
              className="dashboard-kpi-card"
              data-testid={`design-system-fr047-${sec.id}`}
            >
              <span className="dashboard-kpi-label">{sec.id}</span>
              <span className="dashboard-kpi-meta">{sec.label}</span>
            </div>
          ))}
        </div>
      </section>
    </section>
  );
}
