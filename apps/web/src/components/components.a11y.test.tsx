import { fireEvent, render, screen } from '@testing-library/react';
import { FindingConfidenceBadge, FindingKindBadge } from './FindingClassification';
import { ScreenState } from './ScreenState';
import { tokens } from '../theme/tokens';

function relativeLuminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe('Shared components accessibility (T122 / WCAG 2.1 AA)', () => {
  it('ScreenState loading announces status politely with aria-busy and aria-atomic', () => {
    render(<ScreenState state="loading" title="Loading runs" testId="state-test" />);
    const el = screen.getByTestId('state-test');
    expect(el).toHaveAttribute('role', 'status');
    expect(el).toHaveAttribute('aria-live', 'polite');
    expect(el).toHaveAttribute('aria-atomic', 'true');
    expect(el).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('heading', { level: 3, name: 'Loading runs' })).toBeInTheDocument();
  });

  it('ScreenState error uses assertive alert region and supports keyboard retry', () => {
    const onRetry = vi.fn();
    render(
      <ScreenState
        state="error"
        title="Failed to load"
        errorMessage="Network error"
        headingLevel="h2"
        onRetry={onRetry}
        testId="state-err"
      />,
    );
    const el = screen.getByTestId('state-err');
    expect(el).toHaveAttribute('role', 'alert');
    expect(el).toHaveAttribute('aria-live', 'assertive');
    expect(el).toHaveAttribute('aria-atomic', 'true');
    expect(screen.getByRole('heading', { level: 2, name: 'Failed to load' })).toBeInTheDocument();

    const retryBtn = screen.getByTestId('state-err-retry');
    expect(retryBtn).toHaveAttribute('type', 'button');
    fireEvent.click(retryBtn);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('ScreenState empty uses polite status region and exposes primary action button', () => {
    const onAction = vi.fn();
    render(
      <ScreenState
        state="empty"
        title="No runs yet"
        actionLabel="Create run"
        onAction={onAction}
        testId="state-empty"
      />,
    );
    const el = screen.getByTestId('state-empty');
    expect(el).toHaveAttribute('role', 'status');
    expect(el).toHaveAttribute('aria-live', 'polite');
    expect(el).toHaveAttribute('aria-atomic', 'true');

    const actionBtn = screen.getByTestId('state-empty-action');
    expect(actionBtn).toHaveAttribute('type', 'button');
    fireEvent.click(actionBtn);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('FindingKindBadge exposes screen-reader description without invalid aria-label on span', () => {
    const { rerender } = render(<FindingKindBadge kind="confirmed_failure" testId="kind-badge" />);
    const confirmed = screen.getByTestId('kind-badge');
    expect(confirmed).not.toHaveAttribute('aria-label');
    expect(confirmed).toHaveTextContent('Confirmed Failure');
    expect(confirmed).toHaveTextContent('confirmed result backed by direct evidence');

    rerender(<FindingKindBadge kind="ai_potential" testId="kind-badge" />);
    const ai = screen.getByTestId('kind-badge');
    expect(ai).not.toHaveAttribute('aria-label');
    expect(ai).toHaveTextContent('AI Potential');
    expect(ai).toHaveTextContent('AI-generated potential finding requiring human verification');
  });

  it('FindingConfidenceBadge communicates level and percentage clearly', () => {
    render(<FindingConfidenceBadge confidence={0.92} testId="conf-badge" />);
    const badge = screen.getByTestId('conf-badge');
    expect(badge).toHaveAttribute('data-confidence-level', 'high');
    expect(badge).toHaveTextContent('Confidence: 92% (high)');
  });

  it('maintains WCAG 2.1 AA >= 4.5:1 contrast for primary buttons and semantic statuses', () => {
    // Light primary button uses --accent-hover (#0f766e) with white text
    expect(contrastRatio('#ffffff', tokens.colors.light.accentHover)).toBeGreaterThanOrEqual(4.5);
    // Dark primary button uses slate-950 (#020617) on --accent-primary (#14b8a6)
    expect(contrastRatio('#020617', tokens.colors.dark.accentPrimary)).toBeGreaterThanOrEqual(4.5);

    // Status pills on card surfaces
    expect(
      contrastRatio(tokens.colors.light.statusOkText, tokens.colors.light.bgSecondary),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.light.statusWarnText, tokens.colors.light.bgSecondary),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.light.statusErrText, tokens.colors.light.bgSecondary),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.statusOkText, tokens.colors.dark.bgSecondary),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.statusWarnText, tokens.colors.dark.bgSecondary),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(tokens.colors.dark.statusErrText, tokens.colors.dark.bgSecondary),
    ).toBeGreaterThanOrEqual(4.5);
  });
});
