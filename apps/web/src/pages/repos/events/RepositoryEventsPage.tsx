import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../../auth';
import {
  listRepositoryEvents,
  type RepositoryEventsListResponse,
  type RepositorySyncStatus,
} from '../reposApi';

export interface RepositoryEventsPageProps {
  repositoryId: string;
  currentUser: AuthUser | null;
  onBack: () => void;
  onNavigateLogin: () => void;
}

function syncPillClass(status: RepositorySyncStatus): string {
  if (status === 'synced') return 'status-pill status-pill--ok';
  if (status === 'error') return 'status-pill status-pill--error';
  if (status === 'syncing' || status === 'pending') return 'status-pill status-pill--loading';
  return 'status-pill';
}

export function RepositoryEventsPage({
  repositoryId,
  currentUser,
  onBack,
  onNavigateLogin,
}: RepositoryEventsPageProps) {
  const [data, setData] = useState<RepositoryEventsListResponse | null>(null);
  const [eventType, setEventType] = useState('all');
  const [branchFilter, setBranchFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadEvents = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const result = await listRepositoryEvents(
          repositoryId,
          { eventType, branch: branchFilter },
          signal,
        );
        setData(result);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load repository events.');
      } finally {
        setLoading(false);
      }
    },
    [repositoryId, eventType, branchFilter],
  );

  useEffect(() => {
    if (!currentUser) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void loadEvents(controller.signal);
    return () => {
      controller.abort();
    };
  }, [currentUser, loadEvents]);

  if (!currentUser) {
    return (
      <section className="module-page" data-testid="repo-events-page">
        <div className="module-empty-state">
          <h2 className="feature-card-title">Sign in required</h2>
          <p className="feature-card-body">Sign in to inspect repository webhook events.</p>
          <button type="button" className="cta-button cta-button--primary" onClick={onNavigateLogin}>
            Sign in
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      className="module-page"
      data-testid="repo-events-page"
      aria-labelledby="repo-events-heading"
    >
      <div className="module-page-header">
        <div className="hero-actions">
          <button
            type="button"
            className="refresh-button"
            data-testid="back-to-repos"
            onClick={onBack}
          >
            ← Back to Repositories
          </button>
        </div>
        <div className="hero-badge-row">
          <span className="badge">Webhook Events</span>
          {data && (
            <span
              className={syncPillClass(data.repository.syncStatus)}
              data-testid="events-repo-sync-status"
            >
              {data.repository.syncStatus}
            </span>
          )}
        </div>
        <h2 id="repo-events-heading" className="module-page-title">
          {data ? `${data.repository.fullName} — Events` : 'Repository Events'}
        </h2>
        <p className="module-page-description">
          Signature-verified GitHub push and pull request events recorded with commits, branches,
          and changed files.
        </p>
      </div>

      <article className="status-card" data-testid="events-filters-card">
        <div className="invite-form-grid">
          <select
            className="auth-input role-select"
            aria-label="Filter by event type"
            value={eventType}
            data-testid="events-type-filter"
            onChange={(event) => setEventType(event.target.value)}
          >
            <option value="all">All event types</option>
            <option value="push">Push</option>
            <option value="pull_request">Pull request</option>
            <option value="ping">Ping</option>
          </select>
          <input
            type="text"
            className="auth-input"
            placeholder="Filter by branch (e.g. main)"
            aria-label="Filter by branch"
            value={branchFilter}
            data-testid="events-branch-filter"
            onChange={(event) => setBranchFilter(event.target.value)}
          />
          <button
            type="button"
            className="refresh-button"
            data-testid="events-refresh-button"
            onClick={() => void loadEvents()}
          >
            Refresh
          </button>
        </div>
      </article>

      {error && (
        <div className="auth-alert auth-alert--error" role="alert" data-testid="repo-events-error">
          <span>{error}</span>
          <button type="button" className="auth-inline-toggle" onClick={() => void loadEvents()}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="module-empty-state" data-testid="repo-events-loading">
          <div className="auth-alert auth-alert--loading" role="status">
            <span className="auth-spinner" aria-hidden="true" />
            Loading repository events...
          </div>
        </div>
      ) : !data || data.events.length === 0 ? (
        <div className="module-empty-state" data-testid="repo-events-empty">
          <h3 className="feature-card-title">No events recorded yet</h3>
          <p className="feature-card-body">
            Events will appear here after GitHub delivers signed push or pull request webhooks to{' '}
            <code>/api/v1/webhooks/github</code>.
          </p>
        </div>
      ) : (
        <article className="status-card" data-testid="repo-events-list-card">
          <div className="status-card-header">
            <h3 className="feature-card-title">Event history</h3>
            <span className="badge">{data.events.length}</span>
          </div>
          <ul className="org-list" data-testid="repo-events-list">
            {data.events.map((ev) => (
              <li key={ev.id} className="org-list-row" data-testid={`event-row-${ev.id}`}>
                <div>
                  <div className="hero-badge-row">
                    <span className="badge">{ev.eventType}</span>
                    {ev.action && <span className="badge">{ev.action}</span>}
                    {ev.branch && <code>{ev.branch}</code>}
                    {ev.commitSha && <code>{ev.commitSha.slice(0, 7)}</code>}
                  </div>
                  <p className="feature-card-body">
                    <strong>
                      {ev.prNumber ? `PR #${ev.prNumber}: ` : ''}
                      {ev.prTitle || ev.commitMessage || 'GitHub event received'}
                    </strong>
                    {ev.authorName ? ` · ${ev.authorName}` : ''} ·{' '}
                    {new Date(ev.receivedAt).toLocaleString()}
                  </p>
                  {ev.changedFiles.length > 0 && (
                    <p
                      className="feature-card-body"
                      data-testid={`event-changed-files-${ev.id}`}
                    >
                      Changed files ({ev.changedFiles.length}):{' '}
                      <code>{ev.changedFiles.join(', ')}</code>
                    </p>
                  )}
                  <p className="feature-card-body">
                    Delivery: <code>{ev.deliveryId}</code>
                    {ev.commits.length > 0 ? ` · ${ev.commits.length} commit(s)` : ''}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </article>
      )}
    </section>
  );
}
