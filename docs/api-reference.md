# TeatPilot AI API Reference

All platform endpoints are served under the global prefix `/api/v1` (configurable via `API_PREFIX`).

## Common Conventions

- **Authentication:** Session cookie (issued by `/auth/register`, `/auth/login`, or GitHub OAuth callback). Unauthenticated requests to protected endpoints return `401`.
- **Tenant Context:** Organization-scoped endpoints resolve the active organization via the `X-Organization-Id` header or `:orgId` route parameter. Malformed UUIDs return `400`; non-member organizations return `403` or `404`.
- **Tracing Headers:** Every response includes `X-Request-Id` and `X-Trace-Id`.
- **Rate Limiting:** Non-probe endpoints include `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset`. Exceeding the window returns `429` with `Retry-After`.
- **Error Envelope:** Errors return structured JSON containing `statusCode`, `message`, `path`, `requestId`, and `timestamp`.

## Health & Observability

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1/health` | Aggregate service health (DB, migrations, cache, storage, deployment, backup, RBAC, monitoring, secrets). |
| `GET` | `/api/v1/health/database` | PostgreSQL connectivity, latency, and `schema_migrations` status. |
| `GET` | `/api/v1/health/cache` | Redis connectivity (`PONG`) and latency. |
| `GET` | `/api/v1/health/storage` | Artifact filesystem storage writability check. |
| `GET` | `/api/v1/health/deployment` | CI/CD workflow verification (`dev`, `staging`, `production`). |
| `GET` | `/api/v1/health/backup` | Backup script availability and archive directory status. |
| `GET` | `/api/v1/health/nfr` | NFR compliance checks (NFR-003, NFR-005 through NFR-012). |
| `GET` | `/api/v1/metrics` | JSON operational metrics snapshot. |
| `GET` | `/api/v1/metrics/prometheus` | Prometheus text exposition format metrics. |
| `GET` | `/api/v1/metrics/telemetry` | Execution and AI action telemetry summary (NFR-010). |
| `POST` | `/api/v1/metrics/dashboard-timing` | Record client dashboard load timing (`202`, NFR-006). |

## Authentication & GitHub OAuth

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/v1/auth/register` | Register a new user account (`201`, `409` on duplicate email). |
| `POST` | `/api/v1/auth/login` | Authenticate with email/password (`200`, `401` on invalid credentials). |
| `POST` | `/api/v1/auth/logout` | Revoke current session (`204`). |
| `GET` | `/api/v1/auth/session` | Inspect active session (`200`, `401` if unauthenticated). |
| `GET` | `/api/v1/auth/me` | Return current user profile. |
| `GET` | `/api/v1/auth/github/status` | GitHub OAuth configuration and connection status. |
| `GET` | `/api/v1/auth/github` | Redirect to GitHub OAuth authorize URL. |
| `GET` | `/api/v1/auth/github/callback` | Handle GitHub OAuth callback and establish session. |
| `DELETE` | `/api/v1/auth/github` | Disconnect GitHub account from current user. |

## RBAC & Organizations

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1/rbac/roles` | Role catalog, hierarchy, and tenant isolation metadata. |
| `GET` | `/api/v1/rbac/memberships` | List organization memberships for the current user. |
| `GET` | `/api/v1/rbac/context` | Resolve active org role context (requires `X-Organization-Id`). |
| `POST` | `/api/v1/orgs` | Create an organization (assigns caller as `admin`). |
| `GET` | `/api/v1/orgs` | List organizations accessible to the caller. |
| `GET` | `/api/v1/orgs/:orgId` | Get organization details. |
| `GET` | `/api/v1/orgs/:orgId/members` | List organization members. |
| `PATCH` | `/api/v1/orgs/:orgId/members/:userId` | Update a member's role (`admin` only). |
| `DELETE` | `/api/v1/orgs/:orgId/members/:userId` | Remove a member (`admin` only). |
| `POST` | `/api/v1/orgs/:orgId/invitations` | Create an email invitation with target role. |
| `GET` | `/api/v1/orgs/:orgId/invitations` | List invitations for an organization. |
| `GET` | `/api/v1/orgs/:orgId/invitations/mine` | List pending invitations for the current user. |
| `POST` | `/api/v1/orgs/:orgId/invitations/accept` | Accept an invitation by token. |
| `POST` | `/api/v1/orgs/:orgId/invitations/:invitationId/accept` | Accept an invitation by ID. |
| `POST` | `/api/v1/orgs/:orgId/invitations/:invitationId/revoke` | Revoke an invitation. |
| `DELETE` | `/api/v1/orgs/:orgId/invitations/:invitationId` | Delete an invitation. |
| `GET` | `/api/v1/orgs/:orgId/subscription` | Get organization subscription plan and status. |
| `POST` | `/api/v1/orgs/:orgId/subscription` | Update subscription plan/status (`admin` only). |

## GitHub Integration, Repositories & Webhooks

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1/installations/github/permissions` | Required GitHub App permissions manifest. |
| `GET` | `/api/v1/installations/github` | GitHub App installation flow metadata. |
| `GET` | `/api/v1/orgs/:orgId/installations` | List installations for an organization. |
| `POST` | `/api/v1/orgs/:orgId/installations` | Register a GitHub App installation. |
| `GET` | `/api/v1/orgs/:orgId/repositories` | List connected repositories. |
| `POST` | `/api/v1/orgs/:orgId/repositories` | Connect a repository. |
| `PATCH` | `/api/v1/orgs/:orgId/repositories/:repositoryId` | Update tracked branches or repository settings. |
| `DELETE` | `/api/v1/orgs/:orgId/repositories/:repositoryId` | Disconnect a repository. |
| `GET` | `/api/v1/repositories/:repositoryId/events` | List webhook/sync events for a repository. |
| `GET` | `/api/v1/orgs/:orgId/repositories/:repositoryId/events` | Org-scoped repository events listing. |
| `POST` | `/api/v1/repositories/:repositoryId/sync` | Trigger repository sync. |
| `POST` | `/api/v1/orgs/:orgId/repositories/:repositoryId/sync` | Org-scoped repository sync. |
| `GET` | `/api/v1/repositories/:repositoryId/branches` | List repository branches. |
| `GET` | `/api/v1/repositories/:repositoryId/commits` | List repository commits. |
| `GET` | `/api/v1/repositories/:repositoryId/sync-runs` | List sync run history. |
| `GET` | `/api/v1/repositories/:repositoryId/compare` | Compare branches or commits. |
| `POST` | `/api/v1/webhooks/github` | Receive signed GitHub webhooks (`X-Hub-Signature-256`; supports `X-Webhook-Async: true` returning `202`). |
| `GET` | `/api/v1/orgs/:orgId/github/settings` | Read org GitHub PR comment/check settings. |
| `PATCH` | `/api/v1/orgs/:orgId/github/settings` | Update org GitHub PR comment/check settings. |
| `GET` | `/api/v1/repositories/:repositoryId/pr-checks` | List published PR checks. |
| `POST` | `/api/v1/repositories/:repositoryId/pr-checks` | Publish a PR check run. |
| `GET` | `/api/v1/repositories/:repositoryId/pr-checks/:checkId` | Get single PR check details. |

## Analysis, Knowledge Graph & Impact Analysis

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/v1/repositories/:repositoryId/analysis` | Trigger repository code analysis. |
| `GET` | `/api/v1/repositories/:repositoryId/analysis` | List repository analyses. |
| `GET` | `/api/v1/repositories/:repositoryId/analysis/:analysisId` | Get a specific analysis run. |
| `GET` | `/api/v1/repositories/:repositoryId/graph/search` | Search knowledge graph nodes by query, type, or language. |
| `POST` | `/api/v1/repositories/:repositoryId/impact-analysis` | Run change impact analysis for modified files. |
| `GET` | `/api/v1/repositories/:repositoryId/impact-analysis` | List impact analysis runs. |

## Test Generation & Review

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/v1/repositories/:repositoryId/test-generations` | Generate candidate tests for a repository. |
| `GET` | `/api/v1/repositories/:repositoryId/test-generations` | List test generation runs. |
| `PATCH` | `/api/v1/repositories/:repositoryId/test-generations/:generationId/review` | Update review status of generated tests. |
| `GET` | `/api/v1/repositories/:repositoryId/test-generations/:generationId/review` | Inspect review details for a generation run. |
| `POST` | `/api/v1/repositories/:repositoryId/test-generations/:generationId/approve` | Approve generated test(s). |
| `POST` | `/api/v1/repositories/:repositoryId/test-generations/:generationId/reject` | Reject generated test(s). |
| `POST` | `/api/v1/repositories/:repositoryId/test-generations/:generationId/save-approved` | Persist approved tests. |
| `GET` | `/api/v1/repositories/:repositoryId/test-generations/:generationId/saved` | List saved approved tests. |

## Execution, Artifacts & Worker Orchestration

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/v1/repositories/:repositoryId/executions` | Start a test execution run. |
| `GET` | `/api/v1/repositories/:repositoryId/executions` | List test executions for a repository. |
| `GET` | `/api/v1/executions/:executionId` | Get execution details and status. |
| `GET` | `/api/v1/executions/:executionId/artifacts` | List captured execution artifacts. |
| `GET` | `/api/v1/executions/:executionId/artifacts/:artifactId` | Retrieve a specific artifact. |
| `GET` | `/api/v1/executions/:executionId/history` | Retrieve execution history entries. |
| `POST` | `/api/v1/orgs/:orgId/worker-jobs` | Enqueue a worker execution job. |
| `GET` | `/api/v1/orgs/:orgId/worker-jobs` | List worker jobs for an organization. |
| `GET` | `/api/v1/orgs/:orgId/worker-jobs/:jobId` | Get worker job status. |
| `POST` | `/api/v1/orgs/:orgId/worker-jobs/:jobId/cancel` | Cancel a queued/running worker job. |
| `POST` | `/api/v1/internal/executions/:executionId/results` | Internal worker callback to record execution results. |

## Regression, Issues, API Tests & E2E Tests

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/v1/repositories/:repositoryId/regression-selection` | Run smart regression test selection. |
| `GET` | `/api/v1/repositories/:repositoryId/regression-selection` | List regression selections. |
| `GET` | `/api/v1/repositories/:repositoryId/regression-selection/:selectionId` | Get regression selection details. |
| `POST` | `/api/v1/executions/:executionId/failure-analysis` | Analyze execution failures and detect issues. |
| `GET` | `/api/v1/issues` | List detected issues across accessible repositories. |
| `GET` | `/api/v1/repositories/:repositoryId/issues` | List detected issues for a repository. |
| `GET` | `/api/v1/issues/:issueId` | Get issue details. |
| `PATCH` | `/api/v1/issues/:issueId/status` | Update issue triage status. |
| `GET` | `/api/v1/api-tests/capabilities` | Supported API testing protocols and roadmap. |
| `POST` | `/api/v1/repositories/:repositoryId/api-tests/discover` | Discover REST API endpoints. |
| `POST` | `/api/v1/repositories/:repositoryId/api-tests` | Run API contract test suite. |
| `GET` | `/api/v1/repositories/:repositoryId/api-tests` | List API test runs. |
| `GET` | `/api/v1/api-test-runs/:id` | Get API test run details. |
| `POST` | `/api/v1/repositories/:repositoryId/e2e-tests` | Run Playwright E2E browser suite. |
| `GET` | `/api/v1/repositories/:repositoryId/e2e-tests` | List E2E test runs. |
| `GET` | `/api/v1/e2e-runs/:id` | Get E2E test run details. |
| `GET` | `/api/v1/e2e-runs/:id/artifacts` | List E2E screenshots, traces, and logs. |

## Coverage, Repair, Performance & Security

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/v1/executions/:executionId/coverage` | Ingest coverage data for an execution. |
| `GET` | `/api/v1/repositories/:repositoryId/coverage` | Get coverage metrics, trends, and comparisons. |
| `POST` | `/api/v1/executions/:executionId/failed-tests/:testId/repair` | Diagnose failed test and generate repair proposal. |
| `GET` | `/api/v1/repairs/:repairId` | Get repair details. |
| `GET` | `/api/v1/repositories/:repositoryId/repairs` | List repairs for a repository. |
| `POST` | `/api/v1/repairs/:repairId/approve` | Approve repair proposal and queue re-run. |
| `POST` | `/api/v1/repairs/:repairId/reject` | Reject repair proposal. |
| `POST` | `/api/v1/repositories/:repositoryId/repair-proposals` | Create repair proposal record. |
| `GET` | `/api/v1/repositories/:repositoryId/repair-proposals` | List repair proposals. |
| `GET` | `/api/v1/repair-proposals/:proposalId` | Get repair proposal details. |
| `POST` | `/api/v1/repair-proposals/:proposalId/approve` | Approve a repair proposal. |
| `POST` | `/api/v1/repair-proposals/:proposalId/reject` | Reject a repair proposal. |
| `POST` | `/api/v1/repositories/:repositoryId/performance-tests` | Trigger `k6` or `Locust` performance test run. |
| `POST` | `/api/v1/repositories/:repositoryId/performance-tests/compare` | Compare two performance runs. |
| `GET` | `/api/v1/repositories/:repositoryId/performance-tests` | List performance runs. |
| `GET` | `/api/v1/performance-runs/:id` | Get performance run details. |
| `GET` | `/api/v1/performance-runs/:id/compare` | Compare a run against baseline. |
| `POST` | `/api/v1/repositories/:repositoryId/security-scans` | Run security scan. |
| `GET` | `/api/v1/repositories/:repositoryId/security-scans` | List security scans. |
| `GET` | `/api/v1/security-scans/:id` | Get security scan summary. |
| `GET` | `/api/v1/security-scans/:id/report` | Get structured security report. |
| `GET` | `/api/v1/security-scans/:id/findings` | List filterable security findings. |

## Pipeline, Dashboard & Reports

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/v1/ci/trigger` | Trigger CI/CD quality pipeline. |
| `POST` | `/api/v1/repositories/:repositoryId/pipeline-runs` | Start a repository pipeline run. |
| `GET` | `/api/v1/repositories/:repositoryId/pipeline-runs` | List pipeline runs. |
| `GET` | `/api/v1/repositories/:repositoryId/pipeline-runs/:runId` | Get pipeline run details. |
| `GET` | `/api/v1/orgs/:orgId/dashboard` | Twelve-section quality dashboard aggregation with filters. |
| `GET` | `/api/v1/executions/:executionId/report` | Export execution report. |
| `POST` | `/api/v1/executions/:executionId/pr-summary` | Generate PR summary from execution results. |
| `GET` | `/api/v1/orgs/:orgId/execution-history` | Searchable organization execution history. |
| `GET` | `/api/v1/orgs/:orgId/notification-settings` | Read org notification settings. |
| `PUT` | `/api/v1/orgs/:orgId/notification-settings` | Update org notification settings. |
| `PUT` | `/api/v1/orgs/:orgId/notification-settings/me` | Update caller's personal notification settings. |
| `GET` | `/api/v1/orgs/:orgId/notifications` | List notification delivery logs. |
| `GET` | `/api/v1/orgs/:orgId/quality-report/weekly` | Fetch latest weekly quality report. |
| `POST` | `/api/v1/orgs/:orgId/quality-report/weekly` | Generate a weekly quality report. |
| `GET` | `/api/v1/orgs/:orgId/quality-reports/weekly` | List weekly quality reports history. |
