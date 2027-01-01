import type { ReactNode } from 'react';
import type { ScreenStateMode } from '../theme/tokens';

export interface ScreenStateProps {
  state: ScreenStateMode;
  title?: string;
  description?: string;
  errorMessage?: string | null;
  retryLabel?: string;
  onRetry?: () => void;
  actionLabel?: string;
  onAction?: () => void;
  headingLevel?: 'h2' | 'h3';
  testId?: string;
  children?: ReactNode;
}

export function ScreenState({
  state,
  title,
  description,
  errorMessage,
  retryLabel = 'Retry',
  onRetry,
  actionLabel,
  onAction,
  headingLevel = 'h3',
  testId = 'screen-state',
  children,
}: ScreenStateProps) {
  const Heading = headingLevel;

  if (state === 'filled') {
    return (
      <div data-testid={testId} data-screen-state="filled">
        {children}
      </div>
    );
  }

  if (state === 'loading') {
    return (
      <div
        className="screen-state screen-state--loading"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        aria-busy="true"
        data-testid={testId}
        data-screen-state="loading"
      >
        <div className="screen-state-header">
          <span className="auth-spinner" aria-hidden="true" />
          <Heading className="screen-state-title">{title ?? 'Loading data...'}</Heading>
        </div>
        {description && <p className="screen-state-body">{description}</p>}
        <div className="screen-skeleton" aria-hidden="true">
          <div className="screen-skeleton-line" />
          <div className="screen-skeleton-line screen-skeleton-line--short" />
        </div>
      </div>
    );
  }

  if (state === 'error') {
    return (
      <div
        className="screen-state screen-state--error"
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        data-testid={testId}
        data-screen-state="error"
      >
        <Heading className="screen-state-title">{title ?? 'Something went wrong'}</Heading>
        <p className="screen-state-body">
          {errorMessage ?? description ?? 'Unable to load this screen right now. Please try again.'}
        </p>
        {onRetry && (
          <button
            type="button"
            className="btn btn-secondary"
            data-testid={`${testId}-retry`}
            onClick={onRetry}
          >
            {retryLabel}
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      className="screen-state screen-state--empty"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid={testId}
      data-screen-state="empty"
    >
      <Heading className="screen-state-title">{title ?? 'No data yet'}</Heading>
      <p className="screen-state-body">
        {description ?? 'There is nothing to display here yet. Add data or adjust your filters.'}
      </p>
      {actionLabel && onAction && (
        <button
          type="button"
          className="btn btn-primary"
          data-testid={`${testId}-action`}
          onClick={onAction}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
