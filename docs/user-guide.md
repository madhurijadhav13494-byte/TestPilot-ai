# TeatPilot AI User Guide

## Overview

TeatPilot AI unifies repository analysis, AI test generation, isolated test execution, smart regression selection, API and E2E testing, failure triage, coverage tracking, test repair proposals, performance testing, security scanning, and reporting in a multi-tenant web application.

## Getting Started

1. **Create an account (`/register`)**
   - Enter your full name, work email, and a password meeting the displayed complexity rules.
   - Alternatively click **Continue with GitHub** when GitHub OAuth is configured.
2. **Sign in (`/login`)**
   - Authenticate with your email/password or GitHub account. Sessions persist across reloads via secure session cookies.
3. **Verify platform status (`/`)**
   - The Overview screen reports live health for the API, PostgreSQL database, schema migrations, RBAC policy, Redis cache, artifact storage, deployment pipeline, backups, monitoring, secrets, and NFR compliance (NFR-003 through NFR-012).

## Core End-to-End Workflow

### 1. Organizations & Access Control (`/organizations`)
- Create a tenant-isolated organization. The creator is assigned the **Admin** role automatically.
- Open **Members & Roles** (`/organizations/:orgId/members`) to invite teammates by email with one of four roles:
  - **Admin** — Full organization administration, membership, billing, and GitHub settings.
  - **Developer** — Manage repositories, trigger analysis/tests, approve generated tests, and triage defects.
  - **QA Engineer** — Create and run test suites, inspect failures, manage regression and coverage workflows.
  - **Viewer** — Read-only access to dashboards, executions, and reports.
- Manage subscription plans and organization-level GitHub PR comment preferences.

### 2. Repositories & GitHub Integration (`/repositories`)
- Register a GitHub App installation for your organization.
- Connect repositories specifying the default branch and tracked branches.
- Open **View Events** (`/repositories/:repositoryId/events`) to inspect webhook deliveries, compare branches/commits, trigger manual syncs, publish PR checks, and run the end-to-end CI/CD quality pipeline.

### 3. Code Analysis & Knowledge Graph (`/analysis`, `/analysis/graph`)
- Trigger repository analysis to parse code structure and dependencies.
- Run **Impact Analysis** by providing changed file paths to identify impacted modules and tests.
- Open **Search Knowledge Graph** (`/analysis/graph`) to filter nodes by repository, query text, node type, and language.

### 4. Test Generation & Human Review (`/test-generation`)
- Select test categories, target framework, and optional requirements.
- Review generated tests and validation status before approving.
- Use **Approve All** / **Save Approved** to persist reviewed tests. Generated tests are never auto-saved without human review.

### 5. Test Execution (`/test-execution`)
- Trigger executions against a connected repository and branch.
- Inspect status badges and switch between detail tabs: **Logs**, **Stack Traces**, **Artifacts**, and **History**.

## Specialized Testing & Quality Modules

| Module | Route | Purpose |
| --- | --- | --- |
| Quality Dashboard | `/dashboard` | Twelve-section quality overview with filters (org, repo, branch, commit, category, status, date range) and active filter chips. |
| Smart Regression | `/regression` | Diff-based regression test selection with full-suite fallback override. |
| API Testing | `/api-testing` | Automated endpoint discovery, contract/schema testing, category breakdowns, and GraphQL roadmap info. |
| E2E Testing | `/e2e-testing` | Playwright browser scenario generation across browsers and responsive viewports with screenshot/trace artifacts. |
| Bug Detection | `/bug-detection` (alias `/issues`) | Failure analysis, stack trace triage, severity/kind/file filtering, and status management. |
| Coverage | `/coverage` | Ingestion of coverage payloads (e.g., `coverage-py`), line/branch/function metrics, uncovered hotspots, commit comparisons, and trends. |
| Test Repair | `/test-repair` | Diagnose failing tests, inspect assumptions/evidence/patch diffs, and explicitly approve (queues re-run) or reject. Patches are never auto-merged. |
| Performance | `/performance` | Run controlled `k6` or `Locust` performance scenarios and compare runs side-by-side. |
| Security | `/security` | Run security scans, review policy & scanner coverage (e.g., `osv-scanner`), and filter findings by scanner/severity. |
| Reports | `/reports` | Searchable execution history, exports, weekly quality report generation, and notification preferences. |
| Design System | `/design-system` | Preview theme tokens and the four canonical screen states (`loading`, `empty`, `error`, `filled`). |

## Visual Distinction of AI Findings (NFR-012)

- **Confirmed Failure** (`✓`) uses a solid error-tinted badge and border, backed by direct execution evidence.
- **AI Potential** (`✦`) uses a dashed accent badge and border with italic styling and a required confidence badge (`high`, `medium`, or `low`) indicating human review is required.

## Themes & Accessibility (WCAG 2.1 AA)

- Toggle **Light mode** and **Dark mode** from the header; preference persists in `localStorage`.
- Use the **Skip to main content** link (first focusable control via `Tab`) to jump directly to `#main-content`.
- On narrow viewports, press **Escape** to close the navigation drawer and restore focus to the menu toggle button.
- Respects `prefers-reduced-motion: reduce` and maintains `>= 4.5:1` contrast across text, status badges, and primary actions.
