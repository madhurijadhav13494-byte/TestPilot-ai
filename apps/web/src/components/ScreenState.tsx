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
  testId = 'screen-state',
  children,
}: ScreenStateProps) {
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
        aria-busy="true"
        data-testid={testId}
        data-screen-state="loading"
      >
        <div className="screen-state-header">
          <span className="auth-spinner" aria-hidden="true" />
          <h3 className="screen-state-title">{title ?? 'Loading data...'}</h3>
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
        data-testid={testId}
        data-screen-state="error"
      >
        <h3 className="screen-state-title">{title ?? 'Something went wrong'}</h3>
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
      data-testid={testId}
      data-screen-state="empty"
    >
      <h3 className="screen-state-title">{title ?? 'No data yet'}</h3>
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
