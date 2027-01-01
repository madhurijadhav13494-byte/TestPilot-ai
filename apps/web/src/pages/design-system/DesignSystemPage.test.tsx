import { fireEvent, render, screen } from '@testing-library/react';
import { DesignSystemPage } from './DesignSystemPage';

describe('DesignSystemPage', () => {
  it('renders color tokens, typography, spacing/radius scales, and all 12 FR-047 sections', () => {
    const onNavigateHome = vi.fn();
    const onNavigateDashboard = vi.fn();

    render(
      <DesignSystemPage
        theme="light"
        onNavigateHome={onNavigateHome}
        onNavigateDashboard={onNavigateDashboard}
      />,
    );

    expect(screen.getByTestId('design-system-page')).toBeInTheDocument();
    expect(screen.getByTestId('design-system-theme-badge')).toHaveTextContent('Theme: light');
    expect(screen.getByTestId('token-color---accent-primary')).toHaveTextContent('#0d9488');
    expect(screen.getByTestId('design-tokens-typography-card')).toBeInTheDocument();
    expect(screen.getByTestId('design-tokens-spacing-card')).toBeInTheDocument();

    for (const sectionId of [
      'overview',
      'repositories',
      'executions',
      'generated-tests',
      'failed-tests',
      'bug-reports',
      'regression',
      'coverage',
      'performance',
      'security',
      'test-history',
      'team-activity',
    ]) {
      expect(screen.getByTestId(`design-system-fr047-${sectionId}`)).toBeInTheDocument();
    }

    fireEvent.click(screen.getByTestId('design-system-open-dashboard'));
    expect(onNavigateDashboard).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('module-back-overview'));
    expect(onNavigateHome).toHaveBeenCalledTimes(1);
  });

  it('toggles between filled, loading, empty, and error screen states with recovery actions', () => {
    render(
      <DesignSystemPage theme="dark" onNavigateHome={vi.fn()} onNavigateDashboard={vi.fn()} />,
    );

    expect(screen.getByTestId('design-system-state-preview')).toHaveAttribute(
      'data-screen-state',
      'filled',
    );
    expect(screen.getByTestId('state-preview-filled-content')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('state-preview-tab-loading'));
    const loadingEl = screen.getByTestId('design-system-state-preview');
    expect(loadingEl).toHaveAttribute('data-screen-state', 'loading');
    expect(loadingEl).toHaveAttribute('role', 'status');
    expect(loadingEl).toHaveAttribute('aria-busy', 'true');

    fireEvent.click(screen.getByTestId('state-preview-tab-empty'));
    const emptyEl = screen.getByTestId('design-system-state-preview');
    expect(emptyEl).toHaveAttribute('data-screen-state', 'empty');
    expect(screen.getByTestId('design-system-state-preview-action')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('state-preview-tab-error'));
    const errorEl = screen.getByTestId('design-system-state-preview');
    expect(errorEl).toHaveAttribute('data-screen-state', 'error');
    expect(errorEl).toHaveAttribute('role', 'alert');

    fireEvent.click(screen.getByTestId('design-system-state-preview-retry'));
    expect(screen.getByTestId('design-system-state-preview')).toHaveAttribute(
      'data-screen-state',
      'filled',
    );
  });
});
