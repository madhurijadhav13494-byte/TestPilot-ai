# GitHub App Minimum-Necessary Permissions & Source-Code Access Control (T036)

Covers: **FR-007**, **FR-008**, **FR-010**

TeatPilot AI integrates with GitHub using the principle of least privilege. Only the permissions strictly required to read repository metadata/source code for analysis, record commit/pull request events, and post test status updates via GitHub Checks and optional PR comments are requested.

## GitHub App Repository Permissions

| Permission | Access Level | Why It Is Needed | Explicitly Excluded |
| --- | --- | --- | --- |
| `metadata` | `read` | Required by GitHub Apps to identify repositories, default branches, and repository IDs. | — |
| `contents` | `read` | Read repository trees, files, branches, and commits for code analysis, synchronization, and branch comparison. | `write` (TeatPilot AI never pushes commits directly without explicit user action) |
| `pull_requests` | `write` | Read changed files/metadata for PR events and post optional pull request comments summarizing test results (FR-010). | Merging PRs or modifying branch protection rules |
| `checks` | `write` | Publish pull request test result status updates via the GitHub Checks API (FR-010). | Modifying Actions workflows or repository secrets |

### Explicitly Denied / Never Requested Permissions

The GitHub App MUST NOT request:
- `administration` (repo settings, branch protection, deletion)
- `secrets` / `actions_variables`
- `workflows` (modifying CI/CD pipelines)
- `packages` / `deployments` / `environments`
- `contents: write`
- `organization_administration` / `members: write`

## GitHub OAuth Fallback Scopes

When GitHub App configuration is absent and OAuth authorization is used:

- **Sign-in / User Identity (`apps/api/src/auth/github`)**: `read:user user:email` (minimum needed to identify the developer and link their account).
- **Repository Integration Fallback (`apps/api/src/github`)**: `read:org` with least-privilege guidance; fine-grained GitHub App installation is strongly preferred over broad classic OAuth `repo` scope.

## Subscribed Webhook Events

Only the minimal event set needed for synchronization and change detection is subscribed:
- `push` — record commits, branches, and changed file paths.
- `pull_request` — record PR opened/synchronized/closed events and changed files.
- `ping` — verify webhook endpoint connectivity and signature validation.
- `installation` / `repository` — keep installation status and repository inventory accurate.

## Source-Code Access Control

1. **Multi-Tenant Isolation**: Every installation (`github_installations`), repository (`repositories`), branch (`repository_branches`), commit (`repository_commits`), event (`repository_events`), analysis (`repository_analyses`), knowledge graph node/edge (`code_nodes`, `code_edges`), and test generation (`test_generations`) row is scoped by `organization_id`. Cross-organization queries fail with `404 Not Found` via `OrganizationsService.requireMembershipOrNotFound`.
2. **RBAC Enforcement**:
   - `admin` / `developer`: may register installations, connect/disconnect repositories, update tracked branches, trigger manual synchronization, run code analysis, and generate/review tests.
   - `qa_engineer`: may view repositories, trigger analysis/sync, run comparisons, and review generated tests.
   - `viewer`: read-only access; mutating operations return `403 Forbidden`.
3. **Read-Only Repository Consumption**: Source code is fetched exclusively for static analysis, complexity scoring, knowledge graph indexing, and test generation. Secrets and credential keys are stripped from worker job payloads (`stripSensitiveKeys`).
4. **Webhook Integrity & Fail-Closed Security**:
   - Every webhook delivery to `POST /api/v1/webhooks/github` requires `X-Hub-Signature-256` validated using HMAC-SHA256 and `crypto.timingSafeEqual` against `GITHUB_WEBHOOK_SECRET`.
   - If `GITHUB_WEBHOOK_SECRET` is unset, the endpoint fails closed (`503 Service Unavailable`).
   - Invalid or missing signatures are rejected (`401 Unauthorized`).
   - Duplicate `X-GitHub-Delivery` IDs are ignored idempotently via `webhook_deliveries`.
5. **Secrets Management**:
   - `GITHUB_CLIENT_SECRET`, `GITHUB_WEBHOOK_SECRET`, and `SESSION_SECRET` are loaded solely from environment configuration and never persisted in plaintext database columns or logged.
   - OAuth/App installation `state` tokens are HMAC-SHA256 signed with a 10-minute TTL to prevent CSRF.
6. **Auditability**: Sync runs (`repository_sync_runs`), webhook deliveries (`webhook_deliveries`), analysis runs (`repository_analyses`), and generated test review outcomes (`test_generations`) persist timestamps, actor IDs, and outcomes.

## Machine-Readable Manifest

The exact permission manifest used by the API is exported from `apps/api/src/github/github-permissions.ts` and exposed at `GET /api/v1/installations/github/permissions`.
