import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../../auth';
import {
  compareRepositoryRefs,
  listPipelineRuns,
  listPrChecks,
  listRepositoryBranches,
  listRepositoryCommits,
  listRepositoryEvents,
  publishPrCheck,
  syncRepository,
  triggerPipelineRun,
  type PipelineEnvironment,
  type PipelineRunResponse,
  type PrCheckRunResponse,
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
  const [prChecks, setPrChecks] = useState<PrCheckRunResponse[]>([]);
  const [prCommentsEnabled, setPrCommentsEnabled] = useState(false);
  const [prNumberInput, setPrNumberInput] = useState('42');
  const [prShaInput, setPrShaInput] = useState('abc1234def5678');
  const [prPassedInput, setPrPassedInput] = useState('12');
  const [prFailedInput, setPrFailedInput] = useState('0');
  const [isPublishingCheck, setIsPublishingCheck] = useState(false);
  const [prCheckNotice, setPrCheckNotice] = useState<string | null>(null);
  const [prCheckError, setPrCheckError] = useState<string | null>(null);
  const [pipelineRuns, setPipelineRuns] = useState<PipelineRunResponse[]>([]);
  const [pipelineBranchInput, setPipelineBranchInput] = useState('main');
  const [pipelinePrInput, setPipelinePrInput] = useState('');
  const [pipelineEnvInput, setPipelineEnvInput] = useState<PipelineEnvironment>('ci');
  const [isRunningPipeline, setIsRunningPipeline] = useState(false);
  const [pipelineNotice, setPipelineNotice] = useState<string | null>(null);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadEvents = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const [result, branchList, commitList, checksData, pipelineData] = await Promise.all([
          listRepositoryEvents(repositoryId, { eventType, branch: branchFilter }, signal),
          listRepositoryBranches(repositoryId, signal).catch(() => []),
          listRepositoryCommits(repositoryId, branchFilter || undefined, signal).catch(() => []),
          listPrChecks(repositoryId, signal).catch(() => null),
          listPipelineRuns(repositoryId, signal).catch(() => null),
        ]);
        setData(result);
        setBranches(branchList);
        setCommits(commitList);
        if (checksData && Array.isArray(checksData.checkRuns)) {
          setPrChecks(checksData.checkRuns);
          setPrCommentsEnabled(Boolean(checksData.prCommentsEnabled));
        }
        if (pipelineData && Array.isArray(pipelineData.pipelineRuns)) {
          setPipelineRuns(pipelineData.pipelineRuns);
        }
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

  const handlePublishPrCheck = async () => {
    const prNumber = Number.parseInt(prNumberInput, 10);
    const testsPassed = Math.max(0, Number.parseInt(prPassedInput, 10) || 0);
    const testsFailed = Math.max(0, Number.parseInt(prFailedInput, 10) || 0);
    if (!Number.isInteger(prNumber) || prNumber < 1 || prShaInput.trim().length < 7) {
      setPrCheckError('Enter a valid PR number and commit SHA (at least 7 hex chars).');
      return;
    }
    setIsPublishingCheck(true);
    setPrCheckError(null);
    setPrCheckNotice(null);
    try {
      const check = await publishPrCheck(repositoryId, {
        prNumber,
        headSha: prShaInput.trim(),
        branch: data?.repository.defaultBranch,
        executionStatus: testsFailed > 0 ? 'failed' : 'completed',
        testsPassed,
        testsFailed,
        testsSkipped: 0,
      });
      setPrChecks((prev) => [check, ...prev.filter((item) => item.id !== check.id)]);
      setPrCheckNotice(
        `PR #${check.prNumber} check recorded (${check.conclusion}). ${check.deliveryNote}`,
      );
    } catch (err: unknown) {
      setPrCheckError(err instanceof Error ? err.message : 'Unable to publish PR check update.');
    } finally {
      setIsPublishingCheck(false);
    }
  };

  const handleRunPipeline = async () => {
    setIsRunningPipeline(true);
    setPipelineError(null);
    setPipelineNotice(null);
    try {
      const parsedPr = pipelinePrInput.trim()
        ? Number.parseInt(pipelinePrInput.trim(), 10)
        : undefined;
      const run = await triggerPipelineRun(repositoryId, {
        branch: pipelineBranchInput.trim() || data?.repository.defaultBranch || 'main',
        prNumber: parsedPr && Number.isInteger(parsedPr) && parsedPr > 0 ? parsedPr : undefined,
        eventType: parsedPr ? 'pull_request' : 'push',
        environment: pipelineEnvInput,
      });
      setPipelineRuns((prev) => [run, ...prev.filter((item) => item.id !== run.id)]);
      setPipelineNotice(
        `Pipeline ${run.status}: analysis, regression selection (${run.summary.selectedTestsCount} selected), execution (${run.summary.executionStatus ?? 'n/a'}), and PR check updated. ${run.humanReviewGates.note}`,
      );
      if (run.prCheckRunId) {
        const checksData = await listPrChecks(repositoryId).catch(() => null);
        if (checksData && Array.isArray(checksData.checkRuns)) {
          setPrChecks(checksData.checkRuns);
        }
      }
    } catch (err: unknown) {
      setPipelineError(
        err instanceof Error ? err.message : 'Unable to trigger CI/CD quality pipeline.',
      );
    } finally {
      setIsRunningPipeline(false);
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

      <article className="status-card" data-testid="pipeline-runs-card">
        <div className="status-card-header">
          <h3 className="feature-card-title">CI/CD Quality Pipeline</h3>
          <span className="status-pill status-pill--ok" data-testid="pipeline-human-review-badge">
            Human review required for saving &amp; repairs
          </span>
        </div>
        <p className="feature-card-body">
          Signed push and pull request webhooks automatically run safe policy checks, code
          analysis, smart regression selection, worker execution, and PR status/Checks updates.
          Generated test saving and repairs always remain gated by human review.
        </p>
        <div className="invite-form-grid">
          <input
            type="text"
            className="auth-input"
            placeholder="Branch (e.g. main)"
            aria-label="Pipeline branch"
            value={pipelineBranchInput}
            data-testid="pipeline-branch-input"
            onChange={(event) => setPipelineBranchInput(event.target.value)}
          />
          <input
            type="number"
            min="1"
            className="auth-input"
            placeholder="PR # (optional)"
            aria-label="Pipeline pull request number"
            value={pipelinePrInput}
            data-testid="pipeline-pr-input"
            onChange={(event) => setPipelinePrInput(event.target.value)}
          />
          <select
            className="auth-input role-select"
            aria-label="Pipeline environment"
            value={pipelineEnvInput}
            data-testid="pipeline-env-select"
            onChange={(event) => setPipelineEnvInput(event.target.value as PipelineEnvironment)}
          >
            <option value="ci">ci</option>
            <option value="staging">staging</option>
            <option value="production">production (safe passive only)</option>
          </select>
          <button
            type="button"
            className="cta-button cta-button--primary"
            disabled={isRunningPipeline}
            data-testid="run-pipeline-button"
            onClick={() => void handleRunPipeline()}
          >
            {isRunningPipeline ? 'Running Pipeline...' : 'Run Quality Pipeline'}
          </button>
        </div>
        {pipelineNotice && (
          <div className="auth-alert auth-alert--success" role="status" data-testid="pipeline-notice">
            <span>{pipelineNotice}</span>
          </div>
        )}
        {pipelineError && (
          <p className="status-error-text" data-testid="pipeline-error">
            {pipelineError}
          </p>
        )}
        {pipelineRuns.length === 0 ? (
          <p className="feature-card-body" data-testid="pipeline-runs-empty">
            No pipeline runs recorded yet. Trigger a run above or send a signed push/PR webhook.
          </p>
        ) : (
          <ul className="org-list" data-testid="pipeline-runs-list">
            {pipelineRuns.map((run) => (
              <li key={run.id} className="org-list-row" data-testid={`pipeline-run-row-${run.id}`}>
                <div>
                  <div className="hero-badge-row">
                    <span
                      className={
                        run.status === 'completed'
                          ? 'status-pill status-pill--ok'
                          : run.status === 'failed' || run.status === 'blocked'
                            ? 'status-pill status-pill--error'
                            : 'status-pill status-pill--loading'
                      }
                    >
                      {run.status}
                    </span>
                    <span className="badge">{run.triggerType}</span>
                    <span className="badge">{run.eventType}</span>
                    <code>{run.branch}</code>
                    {run.prNumber && <span className="badge">PR #{run.prNumber}</span>}
                    <span className="badge">env: {run.environment}</span>
                    <span className="badge">mode: {run.safetyPolicy.safeMode}</span>
                  </div>
                  <div className="hero-badge-row">
                    {run.stages.map((stage) => (
                      <span key={`${run.id}-${stage.name}`} className="badge">
                        {stage.name}: {stage.status}
                      </span>
                    ))}
                  </div>
                  <p className="feature-card-body">
                    Selected {run.summary.selectedTestsCount}/{run.summary.fullSuiteCount} test(s)
                    · auto-saved tests: {run.humanReviewGates.autoSavedTests} · auto-applied
                    repairs: {run.humanReviewGates.autoAppliedRepairs}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </article>

      <article className="status-card" data-testid="pr-checks-card">
        <div className="status-card-header">
          <h3 className="feature-card-title">Pull Request Checks &amp; GitHub Status</h3>
          <span
            className={prCommentsEnabled ? 'status-pill status-pill--ok' : 'status-pill'}
            data-testid="pr-comments-mode-badge"
          >
            {prCommentsEnabled ? 'PR comments enabled' : 'PR comments disabled'}
          </span>
        </div>
        <div className="invite-form-grid">
          <input
            type="number"
            min="1"
            className="auth-input"
            placeholder="PR #"
            aria-label="Pull request number"
            value={prNumberInput}
            data-testid="pr-check-number-input"
            onChange={(event) => setPrNumberInput(event.target.value)}
          />
          <input
            type="text"
            className="auth-input"
            placeholder="Commit SHA"
            aria-label="Pull request head SHA"
            value={prShaInput}
            data-testid="pr-check-sha-input"
            onChange={(event) => setPrShaInput(event.target.value)}
          />
          <input
            type="number"
            min="0"
            className="auth-input"
            placeholder="Passed"
            aria-label="Tests passed"
            value={prPassedInput}
            data-testid="pr-check-passed-input"
            onChange={(event) => setPrPassedInput(event.target.value)}
          />
          <input
            type="number"
            min="0"
            className="auth-input"
            placeholder="Failed"
            aria-label="Tests failed"
            value={prFailedInput}
            data-testid="pr-check-failed-input"
            onChange={(event) => setPrFailedInput(event.target.value)}
          />
          <button
            type="button"
            className="cta-button cta-button--primary"
            disabled={isPublishingCheck}
            data-testid="publish-pr-check-button"
            onClick={() => void handlePublishPrCheck()}
          >
            {isPublishingCheck ? 'Updating...' : 'Update PR Check'}
          </button>
        </div>
        {prCheckNotice && (
          <div className="auth-alert auth-alert--success" role="status" data-testid="pr-check-notice">
            <span>{prCheckNotice}</span>
          </div>
        )}
        {prCheckError && (
          <p className="status-error-text" data-testid="pr-check-error">
            {prCheckError}
          </p>
        )}
        {prChecks.length === 0 ? (
          <p className="feature-card-body" data-testid="pr-checks-empty">
            No PR check updates recorded yet. Trigger an update above or complete a PR execution job.
          </p>
        ) : (
          <ul className="org-list" data-testid="pr-checks-list">
            {prChecks.map((check) => (
              <li key={check.id} className="org-list-row" data-testid={`pr-check-row-${check.id}`}>
                <div>
                  <div className="hero-badge-row">
                    <span
                      className={
                        check.conclusion === 'success'
                          ? 'status-pill status-pill--ok'
                          : check.conclusion === 'failure'
                            ? 'status-pill status-pill--error'
                            : 'status-pill status-pill--loading'
                      }
                    >
                      {check.conclusion}
                    </span>
                    <span className="badge">PR #{check.prNumber}</span>
                    <code>{check.headSha.slice(0, 7)}</code>
                    <span className="badge">status: {check.commitStatusState}</span>
                    <span className="badge">
                      comment: {check.commentDeliveryState}
                    </span>
                  </div>
                  <p className="feature-card-body">{check.summary}</p>
                  <p className="feature-card-body">{check.deliveryNote}</p>
                </div>
              </li>
            ))}
          </ul>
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
