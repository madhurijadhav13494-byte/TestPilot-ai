import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../../auth';
import {
  compareRepositoryRefs,
  listRepositoryBranches,
  listRepositoryCommits,
  listRepositoryEvents,
  syncRepository,
  type RepositoryBranchSummary,
  type RepositoryCommitSummary,
  type RepositoryComparisonResponse,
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
  const [branches, setBranches] = useState<RepositoryBranchSummary[]>([]);
  const [commits, setCommits] = useState<RepositoryCommitSummary[]>([]);
  const [baseRef, setBaseRef] = useState('main');
  const [headRef, setHeadRef] = useState('develop');
  const [comparison, setComparison] = useState<RepositoryComparisonResponse | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isComparing, setIsComparing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [eventType, setEventType] = useState('all');
  const [branchFilter, setBranchFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadEvents = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const [result, branchList, commitList] = await Promise.all([
          listRepositoryEvents(repositoryId, { eventType, branch: branchFilter }, signal),
          listRepositoryBranches(repositoryId, signal).catch(() => []),
          listRepositoryCommits(repositoryId, branchFilter || undefined, signal).catch(() => []),
        ]);
        setData(result);
        setBranches(branchList);
        setCommits(commitList);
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

  const handleSyncNow = async () => {
    setIsSyncing(true);
    setError(null);
    setSyncNotice(null);
    try {
      const result = await syncRepository(repositoryId, { triggerType: 'manual' });
      setBranches(result.branches);
      setSyncNotice(
        `Synced ${result.syncRun.branchesSynced} branch(es) and ${result.commitsSynced} commit(s).`,
      );
      await loadEvents();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to synchronize repository.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleCompare = async () => {
    if (!baseRef.trim() || !headRef.trim()) {
      setCompareError('Enter both base and head branch names or commit SHAs.');
      return;
    }
    setIsComparing(true);
    setCompareError(null);
    try {
      const result = await compareRepositoryRefs(repositoryId, baseRef.trim(), headRef.trim());
      setComparison(result);
    } catch (err: unknown) {
      setCompareError(err instanceof Error ? err.message : 'Unable to compare refs.');
    } finally {
      setIsComparing(false);
    }
  };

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
          <button
            type="button"
            className="cta-button cta-button--primary"
            disabled={isSyncing}
            data-testid="events-sync-button"
            onClick={() => void handleSyncNow()}
          >
            {isSyncing ? 'Syncing...' : 'Sync Now'}
          </button>
        </div>
      </article>

      {syncNotice && (
        <div className="auth-alert auth-alert--success" role="status" data-testid="events-sync-notice">
          <span>{syncNotice}</span>
        </div>
      )}

      <article className="status-card" data-testid="repo-compare-card">
        <div className="status-card-header">
          <h3 className="feature-card-title">Compare branches or commits</h3>
          <span className="badge">
            {branches.length} branches · {commits.length} commits
          </span>
        </div>
        <div className="invite-form-grid">
          <input
            type="text"
            className="auth-input"
            placeholder="Base branch or SHA (e.g. main)"
            aria-label="Base ref"
            value={baseRef}
            data-testid="compare-base-input"
            onChange={(event) => setBaseRef(event.target.value)}
          />
          <input
            type="text"
            className="auth-input"
            placeholder="Head branch or SHA (e.g. develop)"
            aria-label="Head ref"
            value={headRef}
            data-testid="compare-head-input"
            onChange={(event) => setHeadRef(event.target.value)}
          />
          <button
            type="button"
            className="cta-button cta-button--primary"
            disabled={isComparing}
            data-testid="compare-submit-button"
            onClick={() => void handleCompare()}
          >
            {isComparing ? 'Comparing...' : 'Compare'}
          </button>
        </div>
        {compareError && (
          <p className="status-error-text" data-testid="compare-error">
            {compareError}
          </p>
        )}
        {comparison && (
          <div data-testid="compare-results">
            <p className="feature-card-body">
              Comparing <code>{comparison.base}</code> → <code>{comparison.head}</code> · Ahead:{' '}
              <strong>{comparison.aheadCount}</strong> · Behind:{' '}
              <strong>{comparison.behindCount}</strong> · Changed files:{' '}
              <strong>{comparison.changedFiles.length}</strong>
            </p>
            {comparison.files.length > 0 && (
              <ul className="org-list" data-testid="compare-files-list">
                {comparison.files.map((file) => (
                  <li key={`${file.status}-${file.path}`} className="org-list-row">
                    <code>{file.path}</code>
                    <span className="badge">{file.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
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
