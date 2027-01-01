import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../auth';
import { listExecutions, type TestExecutionResponse } from '../executions/executionsApi';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import { listRepositories, type RepositorySummary } from '../repos/reposApi';
import {
  approveRepair,
  createTestRepair,
  listRepositoryRepairs,
  rejectRepair,
  type TestRepairResponse,
} from './repairApi';

export interface RepairPageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
}

export function RepairPage({
  currentUser,
  sessionLoading,
  onNavigateLogin,
  onNavigateRegister,
  onNavigateHome,
}: RepairPageProps) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [executions, setExecutions] = useState<TestExecutionResponse[]>([]);
  const [selectedExecutionId, setSelectedExecutionId] = useState('');
  const [testIdInput, setTestIdInput] = useState('0');
  const [filePathInput, setFilePathInput] = useState('');
  const [errorMessageInput, setErrorMessageInput] = useState('');
  const [sourceContentInput, setSourceContentInput] = useState('');
  const [testContentInput, setTestContentInput] = useState('');
  const [decisionNoteInput, setDecisionNoteInput] = useState('');
  const [repairs, setRepairs] = useState<TestRepairResponse[]>([]);
  const [selectedRepairId, setSelectedRepairId] = useState('');
  const [loading, setLoading] = useState(true);
  const [diagnosing, setDiagnosing] = useState(false);
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOrgs = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const orgs = await listOrganizations(signal);
      setOrganizations(orgs);
      if (orgs.length > 0) {
        setSelectedOrgId((prev) =>
          prev && orgs.some((o) => o.orgId === prev) ? prev : orgs[0].orgId,
        );
      } else {
        setLoading(false);
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Unable to load organizations.');
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (sessionLoading) {
      setLoading(true);
      return;
    }
    if (!currentUser) {
      setRepairs([]);
      setSelectedRepairId('');
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void loadOrgs(controller.signal);
    return () => controller.abort();
  }, [currentUser, sessionLoading, loadOrgs]);

  useEffect(() => {
    if (!currentUser || !selectedOrgId) return;
    const controller = new AbortController();
    setLoading(true);
    void listRepositories(selectedOrgId, controller.signal)
      .then((repos) => {
        setRepositories(repos);
        setSelectedRepoId((prev) =>
          prev && repos.some((r) => r.id === prev) ? prev : (repos[0]?.id ?? ''),
        );
        if (repos.length === 0) setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load repositories.');
        setLoading(false);
      });
    return () => controller.abort();
  }, [currentUser, selectedOrgId]);

  const loadData = useCallback(async (repoId: string, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const [repairItems, execItems] = await Promise.all([
        listRepositoryRepairs(repoId, signal),
        listExecutions(repoId, signal).catch(() => [] as TestExecutionResponse[]),
      ]);
      setRepairs(repairItems);
      setSelectedRepairId((prev) =>
        prev && repairItems.some((r) => r.repairId === prev)
          ? prev
          : (repairItems[0]?.repairId ?? ''),
      );
      setExecutions(execItems);
      setSelectedExecutionId((prev) =>
        prev && execItems.some((e) => e.executionId === prev)
          ? prev
          : (execItems[0]?.executionId ?? ''),
      );
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Unable to load test repairs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!currentUser || !selectedRepoId) return;
    const controller = new AbortController();
    void loadData(selectedRepoId, controller.signal);
    return () => controller.abort();
  }, [currentUser, selectedRepoId, loadData]);

  const handleDiagnose = async () => {
    if (!selectedExecutionId || !testIdInput.trim()) {
      setError('Select an execution and enter a failed test index or name.');
      return;
    }
    setDiagnosing(true);
    setError(null);
    setNotice(null);
    try {
      const payload: Parameters<typeof createTestRepair>[2] = {};
      const trimmedTestId = testIdInput.trim();
      if (filePathInput.trim()) payload.filePath = filePathInput.trim();
      if (errorMessageInput.trim()) {
        payload.errorMessage = errorMessageInput.trim();
        if (!/^\d+$/.test(trimmedTestId)) {
          payload.testName = trimmedTestId;
        }
      }
      if (sourceContentInput.trim()) payload.sourceContent = sourceContentInput;
      if (testContentInput.trim()) payload.testContent = testContentInput;

      const created = await createTestRepair(selectedExecutionId, trimmedTestId, payload);
      setRepairs((prev) => [created, ...prev]);
      setSelectedRepairId(created.repairId);
      setNotice(
        `Diagnosis complete: classified as ${created.classification} (${Math.round(created.confidence * 100)}% confidence).`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to analyze failed test.');
    } finally {
      setDiagnosing(false);
    }
  };

  const handleApprove = async (repairId: string) => {
    setApproving(true);
    setError(null);
    setNotice(null);
    try {
      const note =
        decisionNoteInput.trim() || 'Approved via Repair Assistant for review and re-run.';
      const updated = await approveRepair(repairId, note);
      setRepairs((prev) => prev.map((item) => (item.repairId === updated.repairId ? updated : item)));
      setDecisionNoteInput('');
      setNotice(
        updated.rerunExecutionId
          ? `Repair approved for review and re-run queued (${updated.rerunExecutionId}). Patches are never auto-merged.`
          : 'Repair approved for review and re-run. Patches are never auto-merged.',
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to approve repair proposal.');
    } finally {
      setApproving(false);
    }
  };

  const handleReject = async (repairId: string) => {
    setRejecting(true);
    setError(null);
    setNotice(null);
    try {
      const note = decisionNoteInput.trim() || 'Rejected via Repair Assistant.';
      const updated = await rejectRepair(repairId, note);
      setRepairs((prev) => prev.map((item) => (item.repairId === updated.repairId ? updated : item)));
      setDecisionNoteInput('');
      setNotice('Repair proposal rejected. No code was modified and no re-run was triggered.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to reject repair proposal.');
    } finally {
      setRejecting(false);
    }
  };

  const selectedRepair = repairs.find((r) => r.repairId === selectedRepairId) ?? repairs[0] ?? null;

  if (!currentUser && !sessionLoading) {
    return (
      <section className="module-page" data-testid="module-page-test-repair">
        <div className="module-page-header">
          <div className="hero-badge-row">
            <span className="badge">Module K</span>
            <span className="status-pill status-pill--loading">Authentication Required</span>
          </div>
          <h2 className="module-page-title">Test Repair</h2>
          <p className="module-page-description">
            Diagnose failed tests, classify bugs vs broken tests vs environment issues, inspect
            unified patch diffs, and approve repairs with human review (never auto-merged).
          </p>
        </div>
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">Sign in to use Test Repair</h3>
          <p className="feature-card-body">
            Sign in to diagnose execution failures and review proposed repair patches.
          </p>
          <div className="org-action-row">
            <button
              type="button"
              className="auth-submit-button"
              data-testid="repair-signin-cta"
              onClick={onNavigateLogin}
            >
              Sign in
            </button>
            <button type="button" className="refresh-button" onClick={onNavigateRegister}>
              Create account
            </button>
            <button
              type="button"
              className="refresh-button"
              data-testid="module-back-overview"
              onClick={onNavigateHome}
            >
              Back to overview
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      className="module-page"
      data-testid="module-page-test-repair"
      aria-labelledby="repair-page-heading"
    >
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Module K</span>
          <span className="status-pill status-pill--ok">Human Review Required</span>
        </div>
        <h2 id="repair-page-heading" className="module-page-title">
          Test Repair
        </h2>
        <p className="module-page-description">
          Analyze failure logs and source context, classify app bugs vs broken tests vs environment
          issues, review patch diffs, and approve proposals for re-run. Patches are never
          auto-merged.
        </p>
      </div>

      {notice && (
        <div className="auth-alert auth-alert--success" role="status" data-testid="repair-notice">
          <span>{notice}</span>
          <button type="button" className="auth-inline-toggle" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}
      {error && (
        <div className="auth-alert auth-alert--error" role="alert" data-testid="repair-error">
          <span>{error}</span>
          <button type="button" className="auth-inline-toggle" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="status-card" data-testid="repair-controls-card">
        <h3 className="feature-card-title">Diagnose a failed test</h3>
        <div className="status-grid">
          <label className="auth-field">
            <span className="auth-label">Organization</span>
            <select
              className="auth-input"
              data-testid="repair-org-select"
              value={selectedOrgId}
              onChange={(e) => setSelectedOrgId(e.target.value)}
            >
              {organizations.map((org) => (
                <option key={org.orgId} value={org.orgId}>
                  {org.name}
                </option>
              ))}
            </select>
          </label>
          <label className="auth-field">
            <span className="auth-label">Repository</span>
            <select
              className="auth-input"
              data-testid="repair-repo-select"
              value={selectedRepoId}
              onChange={(e) => setSelectedRepoId(e.target.value)}
            >
              {repositories.map((repo) => (
                <option key={repo.id} value={repo.id}>
                  {repo.fullName}
                </option>
              ))}
            </select>
          </label>
          <label className="auth-field">
            <span className="auth-label">Execution</span>
            <select
              className="auth-input"
              data-testid="repair-execution-select"
              value={selectedExecutionId}
              onChange={(e) => setSelectedExecutionId(e.target.value)}
            >
              {executions.map((exec) => (
                <option key={exec.executionId} value={exec.executionId}>
                  {exec.framework} · {exec.branch} · {exec.status}
                </option>
              ))}
            </select>
          </label>
          <label className="auth-field">
            <span className="auth-label">Failed test index or name</span>
            <input
              type="text"
              className="auth-input"
              data-testid="repair-test-id-input"
              value={testIdInput}
              onChange={(e) => setTestIdInput(e.target.value)}
              placeholder="0 or test_checkout_total"
            />
          </label>
          <label className="auth-field">
            <span className="auth-label">Source or test file path (optional)</span>
            <input
              type="text"
              className="auth-input"
              data-testid="repair-file-path-input"
              value={filePathInput}
              onChange={(e) => setFilePathInput(e.target.value)}
              placeholder="tests/login.spec.ts"
            />
          </label>
          <label className="auth-field">
            <span className="auth-label">Failure error message (optional)</span>
            <input
              type="text"
              className="auth-input"
              data-testid="repair-error-message-input"
              value={errorMessageInput}
              onChange={(e) => setErrorMessageInput(e.target.value)}
              placeholder="locator strict mode violation: selector not found"
            />
          </label>
          <label className="auth-field">
            <span className="auth-label">Source code context (optional)</span>
            <textarea
              className="auth-input"
              data-testid="repair-source-content-input"
              rows={2}
              value={sourceContentInput}
              onChange={(e) => setSourceContentInput(e.target.value)}
              placeholder="Paste relevant source snippet for diagnosis..."
            />
          </label>
          <label className="auth-field">
            <span className="auth-label">Test code context (optional)</span>
            <textarea
              className="auth-input"
              data-testid="repair-test-content-input"
              rows={2}
              value={testContentInput}
              onChange={(e) => setTestContentInput(e.target.value)}
              placeholder="Paste failing test snippet for patch generation..."
            />
          </label>
        </div>
        <div className="org-action-row">
          <button
            type="button"
            className="auth-submit-button"
            data-testid="diagnose-failure-button"
            disabled={diagnosing || !selectedExecutionId}
            onClick={() => void handleDiagnose()}
          >
            {diagnosing ? 'Diagnosing...' : 'Diagnose & Propose Repair'}
          </button>
        </div>
      </div>

      {loading ? (
        <p className="feature-card-body">Loading repair proposals...</p>
      ) : !selectedRepair ? (
        <div className="module-empty-state" data-testid="repair-empty-state">
          <h3 className="feature-card-title">No repair proposals yet</h3>
          <p className="feature-card-body">
            Select a failed test execution above to analyze failure logs, classify the root cause,
            and generate a reviewable patch diff.
          </p>
        </div>
      ) : (
        <>
          {repairs.length > 1 && (
            <div className="status-card" data-testid="repair-proposals-list">
              <h3 className="feature-card-title">Repair proposals ({repairs.length})</h3>
              <div className="org-action-row">
                {repairs.map((item) => (
                  <button
                    key={item.repairId}
                    type="button"
                    className={
                      item.repairId === selectedRepair.repairId
                        ? 'auth-submit-button'
                        : 'refresh-button'
                    }
                    onClick={() => setSelectedRepairId(item.repairId)}
                  >
                    {item.testName} · {item.classification} · {item.status}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="status-card" data-testid="repair-detail-card">
            <div className="status-card-header">
              <h3 className="feature-card-title">{selectedRepair.testName}</h3>
              <div className="org-action-row">
                <span className="badge" data-testid="repair-classification-badge">
                  {selectedRepair.classification}
                </span>
                <span
                  className={
                    selectedRepair.status === 'approved_pending_rerun'
                      ? 'status-pill status-pill--ok'
                      : selectedRepair.status === 'rejected'
                        ? 'status-pill status-pill--error'
                        : 'status-pill status-pill--loading'
                  }
                  data-testid="repair-status-badge"
                >
                  {selectedRepair.status}
                </span>
                <span className="badge" data-testid="repair-safety-badge">
                  Never auto-merged
                </span>
              </div>
            </div>

            <p className="feature-card-body" data-testid="repair-diagnosis-summary">
              {selectedRepair.diagnosis.rationale} — Confidence:{' '}
              {Math.round(selectedRepair.confidence * 100)}%
            </p>
            <p className="feature-card-body">
              <strong>Root cause:</strong> {selectedRepair.diagnosis.rootCause}
            </p>
            <p className="feature-card-body">
              <strong>Recommended action:</strong> {selectedRepair.diagnosis.recommendedAction}
            </p>
            <p className="feature-card-body" data-testid="repair-merge-status">
              <strong>Merge policy:</strong> {selectedRepair.mergeStatus} (autoMerge:{' '}
              {String(selectedRepair.autoMerge)})
              {selectedRepair.diagnosis.sourceContextOrigin &&
              selectedRepair.diagnosis.sourceContextOrigin !== 'none'
                ? ` · Source context: ${selectedRepair.diagnosis.sourceContextOrigin}`
                : ''}
            </p>

            {(selectedRepair.approvalProposalId || selectedRepair.rerunExecutionId) && (
              <div className="status-card" data-testid="repair-rerun-info">
                <h4 className="feature-card-title">Approval & automatic re-run</h4>
                {selectedRepair.approvalProposalId && (
                  <p className="feature-card-body">
                    <strong>Approval proposal ID:</strong> {selectedRepair.approvalProposalId}
                  </p>
                )}
                {selectedRepair.rerunExecutionId && (
                  <p className="feature-card-body">
                    <strong>Re-run execution ID:</strong> {selectedRepair.rerunExecutionId}
                  </p>
                )}
                {selectedRepair.relevantTests && selectedRepair.relevantTests.length > 0 && (
                  <p className="feature-card-body">
                    <strong>Relevant tests:</strong> {selectedRepair.relevantTests.join(', ')}
                  </p>
                )}
              </div>
            )}

            {selectedRepair.diagnosis.sourceExcerpt && (
              <div>
                <h4 className="feature-card-title">Source context excerpt</h4>
                <pre
                  className="status-card"
                  data-testid="repair-source-excerpt"
                  style={{ overflowX: 'auto', whiteSpace: 'pre-wrap' }}
                >
                  {selectedRepair.diagnosis.sourceExcerpt}
                </pre>
              </div>
            )}

            {selectedRepair.incorrectAssumptions.length > 0 && (
              <div data-testid="repair-assumptions-list">
                <h4 className="feature-card-title">Incorrect assumptions identified</h4>
                <ul>
                  {selectedRepair.incorrectAssumptions.map((assumption, idx) => (
                    <li key={`${assumption.kind}-${idx}`}>
                      <strong>{assumption.summary}</strong> — {assumption.detail}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div data-testid="repair-evidence-list">
              <h4 className="feature-card-title">Evidence ({selectedRepair.evidence.length})</h4>
              <ul>
                {selectedRepair.evidence.map((ev, idx) => (
                  <li key={`${ev.type}-${idx}`}>
                    <strong>{ev.type}:</strong> {ev.summary}
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h4 className="feature-card-title">Proposed patch diff (never auto-merged)</h4>
              <pre
                className="status-card"
                data-testid="repair-patch-diff"
                style={{ overflowX: 'auto', whiteSpace: 'pre-wrap' }}
              >
                {selectedRepair.patchDiff}
              </pre>
            </div>

            {selectedRepair.decisionNote && (
              <p className="feature-card-body" data-testid="repair-decision-note">
                <strong>Decision note:</strong> {selectedRepair.decisionNote}
              </p>
            )}

            <label className="auth-field">
              <span className="auth-label">Reviewer decision note (optional)</span>
              <input
                type="text"
                className="auth-input"
                data-testid="repair-decision-note-input"
                value={decisionNoteInput}
                onChange={(e) => setDecisionNoteInput(e.target.value)}
                placeholder="Reason for approving or rejecting this repair patch"
              />
            </label>

            <div className="org-action-row">
              <button
                type="button"
                className="auth-submit-button"
                data-testid="approve-repair-button"
                disabled={
                  approving ||
                  rejecting ||
                  selectedRepair.status === 'approved_pending_rerun' ||
                  selectedRepair.status === 'rejected'
                }
                onClick={() => void handleApprove(selectedRepair.repairId)}
              >
                {selectedRepair.status === 'approved_pending_rerun'
                  ? 'Approved (Pending Re-run)'
                  : approving
                    ? 'Approving...'
                    : 'Approve Repair'}
              </button>
              <button
                type="button"
                className="refresh-button"
                data-testid="reject-repair-button"
                disabled={
                  approving ||
                  rejecting ||
                  selectedRepair.status === 'approved_pending_rerun' ||
                  selectedRepair.status === 'rejected'
                }
                onClick={() => void handleReject(selectedRepair.repairId)}
              >
                {selectedRepair.status === 'rejected'
                  ? 'Rejected'
                  : rejecting
                    ? 'Rejecting...'
                    : 'Reject Repair'}
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
