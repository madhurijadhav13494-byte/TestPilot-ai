import { expect, test } from '@playwright/test';

const apiBaseUrl = process.env.PLAYWRIGHT_API_URL?.replace(/\/$/, '');

test.describe('TesyPilot AI platform smoke', () => {
  test('renders the application shell on /', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveTitle('TesyPilot AI');

    const shell = page.getByTestId('app-shell');
    await expect(shell).toBeVisible();
    await expect(shell.getByRole('heading', { name: 'TesyPilot AI' })).toBeVisible();
    await expect(
      shell.getByText('Autonomous AI-powered software testing and quality engineering platform.'),
    ).toBeVisible();

    await expect(page.getByTestId('nav-login')).toBeVisible();
    await expect(page.getByTestId('nav-register')).toBeVisible();

    const statusSection = page.getByTestId('system-status');
    await expect(statusSection).toBeVisible();
    await expect(page.getByTestId('api-status')).toHaveText('API Connected');
    await expect(page.getByTestId('database-status')).toHaveText('Connected');
    await expect(page.getByTestId('migrations-table')).toHaveText('schema_migrations');
    await expect(page.getByTestId('migrations-status')).toHaveText('Up to date');
    await expect(page.getByTestId('rbac-status')).toHaveText('Enforced');
    await expect(page.getByTestId('rbac-roles')).toHaveText(
      'Admin, Developer, QA Engineer, Viewer',
    );
    await expect(page.getByTestId('rbac-org-header')).toHaveText('x-organization-id');
    await expect(page.getByTestId('rbac-isolation')).toHaveText('Enabled');
    await expect(page.getByTestId('cache-status')).toHaveText('Connected');
    await expect(page.getByTestId('cache-response')).toHaveText('PONG');
    await expect(page.getByTestId('storage-status')).toHaveText('Writable');
    await expect(page.getByTestId('storage-writable')).toHaveText('Yes');
    await expect(page.getByTestId('deployment-status')).toHaveText('Configured');
    await expect(page.getByTestId('deployment-environments')).toHaveText(
      'dev, staging, production',
    );
    await expect(page.getByTestId('deployment-pipeline-file')).toHaveText(
      '.github/workflows/deploy.yml',
    );
    await expect(page.getByTestId('backup-status')).toHaveText('Ready');
    await expect(page.getByTestId('backup-script-status')).toHaveText('Available');
    await expect(page.getByTestId('backup-dir-status')).toHaveText('Writable');
    await expect(page.getByTestId('monitoring-status')).toHaveText('Healthy');
    await expect(page.getByTestId('nfr-status-card')).toBeVisible();
    await expect(page.getByTestId('nfr-status')).toHaveText('Meeting SLAs');
    await expect(page.getByTestId('nfr-003-status')).toContainText('AES-256-GCM');
    await expect(page.getByTestId('nfr-005-status')).toContainText('5000 ms');
    await expect(page.getByTestId('nfr-006-status')).toContainText('3000 ms');
    await expect(page.getByTestId('nfr-007-status')).toContainText('99.5%');
    await expect(page.getByTestId('nfr-008-status')).toContainText('50 max containers');
    await expect(page.getByTestId('nfr-009-status')).toContainText('WCAG 2.1 AA');
    await expect(page.getByTestId('nfr-010-status')).toContainText('90d retention');
    await expect(page.getByTestId('nfr-011-status')).toContainText('RTO 4h');

    // NFR-009: Keyboard skip navigation and semantic landmarks
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByTestId('skip-to-main-link')).toHaveAttribute('href', '#main-content');
    await expect(page.getByRole('main')).toHaveAttribute('id', 'main-content');
    await expect(page.getByTestId('nav-overview')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('h1')).toHaveCount(1);
  });

  test('navigates between module empty pages through the sidebar layout shell', async ({
    page,
  }) => {
    await page.goto('/');

    const sidebar = page.getByTestId('app-sidebar');
    await expect(sidebar).toBeVisible();
    await expect(page.getByTestId('app-content')).toBeVisible();
    await expect(page.getByTestId('module-directory')).toBeVisible();

    const appliedTokens = await page.evaluate(() => ({
      radiusBase: document.documentElement.style.getPropertyValue('--radius-base'),
      fontSans: document.documentElement.style.getPropertyValue('--font-sans'),
      fontMono: document.documentElement.style.getPropertyValue('--font-mono'),
      accentPrimary: document.documentElement.style.getPropertyValue('--accent-primary'),
    }));
    expect(appliedTokens.radiusBase).toBe('8px');
    expect(appliedTokens.fontSans).toContain('Inter');
    expect(appliedTokens.fontMono).toContain('JetBrains Mono');
    expect(appliedTokens.accentPrimary.length).toBeGreaterThan(0);

    await page.getByTestId('sidebar-link-repositories').click();
    await expect(page).toHaveURL(/\/repositories$/);
    await expect(page.getByTestId('module-page-repositories')).toBeVisible();
    await expect(
      page.getByTestId('module-page-repositories').getByRole('heading', { name: 'Repositories' }),
    ).toBeVisible();
    await expect(page.getByTestId('module-empty-state')).toBeVisible();

    await page.getByTestId('sidebar-link-test-generation').click();
    await expect(page).toHaveURL(/\/test-generation$/);
    await expect(page.getByTestId('module-page-test-generation')).toBeVisible();
    await expect(
      page
        .getByTestId('module-page-test-generation')
        .getByRole('heading', { name: 'Test Generation' }),
    ).toBeVisible();

    await page.getByTestId('module-back-overview').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('system-status')).toBeVisible();
  });

  test('supports user registration, session persistence, logout, and login from home links', async ({
    page,
  }) => {
    const uniqueEmail = `e2e-${Date.now()}-${Math.floor(Math.random() * 10000)}@example.com`;
    const password = 'PlaywrightPass123';

    await page.goto('/');
    await page.getByTestId('hero-register-link').click();
    await expect(page.getByTestId('register-page')).toBeVisible();
    await expect(page.getByTestId('register-page')).toHaveAttribute('data-form-state', 'empty');

    // Verify client-side validation error state on empty submit
    await page.getByTestId('register-submit').click();
    await expect(page.getByTestId('register-page')).toHaveAttribute('data-form-state', 'error');
    await expect(page.getByTestId('register-name-error')).toBeVisible();

    // Register a new user
    await page.getByTestId('register-name-input').fill('E2E Tester');
    await page.getByTestId('register-email-input').fill(uniqueEmail);
    await page.getByTestId('register-password-input').fill(password);
    await expect(page.getByTestId('register-page')).toHaveAttribute('data-form-state', 'filled');
    await page.getByTestId('register-submit').click();

    await expect(page.getByTestId('header-user-email')).toHaveText(uniqueEmail);

    // Confirm session survives page reload
    await page.reload();
    await expect(page.getByTestId('header-user-email')).toHaveText(uniqueEmail);

    // Verify authenticated RBAC endpoints and tenant isolation with session cookie
    const membershipsResp = await page.request.get('/api/v1/rbac/memberships');
    expect(membershipsResp.status()).toBe(200);
    const membershipsData = await membershipsResp.json();
    expect(Array.isArray(membershipsData.memberships)).toBe(true);

    const missingOrgResp = await page.request.get('/api/v1/rbac/context');
    expect(missingOrgResp.status()).toBe(400);

    const crossTenantResp = await page.request.get('/api/v1/rbac/context', {
      headers: { 'X-Organization-Id': '00000000-0000-4000-8000-000000000000' },
    });
    expect(crossTenantResp.status()).toBe(403);

    // Log out
    await page.getByTestId('logout-button').click();
    await expect(page.getByTestId('login-page')).toBeVisible();
    await expect(page.getByTestId('header-user-menu')).toHaveCount(0);

    // Verify invalid password error state
    await page.getByTestId('login-email-input').fill(uniqueEmail);
    await page.getByTestId('login-password-input').fill('WrongPass1');
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('auth-error')).toContainText('Invalid email or password');

    // Log back in with valid credentials
    await page.getByTestId('login-password-input').fill(password);
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('header-user-email')).toHaveText(uniqueEmail);

    // Navigate to Organizations from sidebar, create an org, manage members/invites/subscription
    await page.getByTestId('sidebar-link-organizations').click();
    await expect(page).toHaveURL(/\/organizations$/);
    await expect(page.getByTestId('module-page-organizations')).toBeVisible();
    await expect(page.getByTestId('github-connection-card')).toBeVisible();

    const orgName = `E2E Org ${Date.now()}`;
    await page.getByTestId('org-name-input').fill(orgName);
    await page.getByTestId('create-org-submit').click();
    await expect(page.getByTestId('orgs-list')).toBeVisible();
    await expect(page.getByTestId('orgs-list')).toContainText(orgName);

    await page.getByTestId('orgs-list').getByRole('button', { name: 'Members & Roles' }).first().click();
    await expect(page.getByTestId('org-members-page')).toBeVisible();
    await expect(page.getByTestId('members-table')).toContainText(uniqueEmail);

    await page.getByTestId('invite-email-input').fill(`teammate-${Date.now()}@example.com`);
    await page.getByTestId('invite-role-select').selectOption('qa_engineer');
    await page.getByTestId('invite-submit').click();
    await expect(page.getByTestId('created-invite-token')).toBeVisible();

    await page.getByTestId('subscription-plan-select').selectOption('startup');
    await page.getByTestId('subscription-status-select').selectOption('past_due');
    await page.getByTestId('subscription-save').click();
    await expect(page.getByTestId('subscription-plan')).toContainText('startup');
    await expect(page.getByTestId('subscription-plan')).toContainText('past_due');

    await expect(page.getByTestId('org-github-settings-card')).toBeVisible();
    await page.getByTestId('github-pr-comments-toggle').check();
    await page.getByTestId('github-settings-save').click();
    await expect(page.getByTestId('org-pr-comments-status')).toContainText('Enabled');

    // Navigate to Repositories from sidebar, link GitHub installation, connect repo, and inspect events
    await page.getByTestId('sidebar-link-repositories').click();
    await expect(page).toHaveURL(/\/repositories$/);
    await expect(page.getByTestId('github-install-card')).toBeVisible();

    await page.getByTestId('install-id-input').fill(`inst-${Date.now()}`);
    await page.getByTestId('install-login-input').fill('e2e-org');
    await page.getByTestId('register-install-submit').click();
    await expect(page.getByTestId('installations-list')).toContainText('e2e-org');

    const repoSlug = `e2e-org/repo-${Date.now()}`;
    await page.getByTestId('repo-full-name-input').fill(repoSlug);
    await page.getByTestId('repo-branches-input').fill('main, develop');
    await page.getByTestId('connect-repo-submit').click();
    await expect(page.getByTestId('repositories-list')).toContainText(repoSlug);

    await page.getByTestId('repositories-list').getByRole('button', { name: 'View Events' }).first().click();
    await expect(page).toHaveURL(/\/repositories\/[^/]+\/events$/);
    await expect(page.getByTestId('repo-events-page')).toBeVisible();
    await expect(page.getByTestId('events-type-filter')).toBeVisible();
    await expect(page.getByTestId('repo-compare-card')).toBeVisible();
    await page.getByTestId('events-sync-button').click();
    await expect(page.getByTestId('events-sync-notice')).toBeVisible();
    await expect(page.getByTestId('repo-events-empty')).toBeVisible();

    await expect(page.getByTestId('pr-checks-card')).toBeVisible();
    await expect(page.getByTestId('pr-comments-mode-badge')).toContainText('enabled');
    await page.getByTestId('publish-pr-check-button').click();
    await expect(page.getByTestId('pr-check-notice')).toBeVisible();
    await expect(page.getByTestId('pr-checks-list')).toContainText('PR #42');

    await expect(page.getByTestId('pipeline-runs-card')).toBeVisible();
    await expect(page.getByTestId('pipeline-human-review-badge')).toContainText(
      'Human review required',
    );
    await page.getByTestId('pipeline-pr-input').fill('42');
    await page.getByTestId('run-pipeline-button').click();
    await expect(page.getByTestId('pipeline-notice')).toBeVisible();
    await expect(page.getByTestId('pipeline-runs-list')).toContainText('PR #42');
    await expect(page.getByTestId('pipeline-runs-list')).toContainText('auto-saved tests: 0');

    // Navigate to Code Analysis and Knowledge Graph Search from sidebar
    await page.getByTestId('sidebar-link-analysis').click();
    await expect(page).toHaveURL(/\/analysis$/);
    await expect(page.getByTestId('module-page-analysis')).toBeVisible();
    await expect(page.getByTestId('run-analysis-button')).toBeVisible();
    await page.getByTestId('run-analysis-button').click();
    await expect(page.getByTestId('analysis-results-grid')).toBeVisible();

    await expect(page.getByTestId('impact-analysis-card')).toBeVisible();
    await page.getByTestId('impact-files-input').fill('src/app.controller.ts');
    await page.getByTestId('run-impact-analysis-button').click();
    await expect(page.getByTestId('impact-analysis-results')).toBeVisible();
    await expect(page.getByTestId('impact-changed-files')).toContainText('src/app.controller.ts');
    await expect(page.getByTestId('impact-modules-list')).toContainText('src/app.controller.ts');

    await page.getByTestId('open-knowledge-graph-button').click();
    await expect(page).toHaveURL(/\/analysis\/graph$/);
    await expect(page.getByTestId('graph-search-page')).toBeVisible();

    // Navigate to Test Generation and generate tests
    await page.getByTestId('sidebar-link-test-generation').click();
    await expect(page).toHaveURL(/\/test-generation$/);
    await expect(page.getByTestId('module-page-test-generation')).toBeVisible();
    await page.getByTestId('generate-tests-button').click();
    await expect(page.getByTestId('generation-review-card')).toBeVisible();
    await expect(page.getByTestId('generation-validation-status')).toBeVisible();

    // Navigate to Test Execution from sidebar, start a run, and verify detail tabs
    await page.getByTestId('sidebar-link-test-execution').click();
    await expect(page).toHaveURL(/\/test-execution$/);
    await expect(page.getByTestId('module-page-test-execution')).toBeVisible();
    await page.getByTestId('start-execution-button').click();
    await expect(page.getByTestId('execution-detail-card')).toBeVisible();
    await expect(page.getByTestId('execution-tab-logs')).toBeVisible();
    await expect(page.getByTestId('execution-tab-artifacts')).toBeVisible();
    await expect(page.getByTestId('execution-tab-history')).toBeVisible();

    // Navigate to API Testing from sidebar, run API contract tests, and verify report + GraphQL roadmap
    await page.getByTestId('sidebar-link-api-testing').click();
    await expect(page).toHaveURL(/\/api-testing$/);
    await expect(page.getByTestId('module-page-api-testing')).toBeVisible();
    await expect(page.getByTestId('api-tests-roadmap-card')).toBeVisible();
    await expect(page.getByTestId('graphql-roadmap-badge')).toContainText('Future enhancement');
    await page.getByTestId('discover-endpoints-button').click();
    await expect(page.getByTestId('api-tests-discovered-card')).toBeVisible();
    await page.getByTestId('run-api-tests-button').click();
    await expect(page.getByTestId('api-tests-report-card')).toBeVisible();
    await expect(page.getByTestId('api-tests-metrics')).toBeVisible();
    await expect(page.getByTestId('api-tests-category-breakdown')).toBeVisible();

    // Navigate to Bug Detection & Issues from sidebar and verify filters/controls
    await page.getByTestId('sidebar-link-bug-detection').click();
    await expect(page).toHaveURL(/\/bug-detection$/);
    await expect(page.getByTestId('module-page-bug-detection')).toBeVisible();
    await expect(page.getByTestId('issues-severity-filter')).toBeVisible();
    await expect(page.getByTestId('issues-kind-filter')).toBeVisible();
    await expect(page.getByTestId('issues-file-filter')).toBeVisible();
    await expect(page.getByTestId('run-failure-analysis-button')).toBeVisible();

    // Navigate to E2E Testing from sidebar, run browser scenarios, and verify artifacts
    await page.getByTestId('sidebar-link-e2e-testing').click();
    await expect(page).toHaveURL(/\/e2e-testing$/);
    await expect(page.getByTestId('module-page-e2e-testing')).toBeVisible();
    await page.getByTestId('e2e-acceptance-criteria-input').fill('Submitting form shows confirmation');
    await page.getByTestId('e2e-behaviors-input').fill('Logout redirect | /logout | Redirects to /login');
    await page.getByTestId('run-e2e-tests-button').click();
    await expect(page.getByTestId('e2e-report-card')).toBeVisible();
    await expect(page.getByTestId('e2e-category-coverage')).toBeVisible();
    await expect(page.getByTestId('e2e-browser-matrix')).toBeVisible();
    await expect(page.getByTestId('e2e-responsive-matrix')).toContainText('layout validated');
    await expect(page.getByTestId('e2e-scenarios-list')).toBeVisible();
    await expect(page.getByTestId('e2e-artifacts-panel')).toBeVisible();

    // Navigate to Coverage from sidebar and verify collection, trends, comparison, uncovered code, reports, and scorecard
    await page.getByTestId('sidebar-link-coverage').click();
    await expect(page).toHaveURL(/\/coverage$/);
    await expect(page.getByTestId('module-page-coverage')).toBeVisible();
    await expect(page.getByTestId('coverage-controls-card')).toBeVisible();
    await expect(page.getByTestId('submit-coverage-button')).toBeEnabled();

    await page.getByTestId('coverage-format-select').selectOption('coverage-py');
    await page.getByTestId('coverage-commit-sha-input').fill('e2e-sha-1');
    await page.getByTestId('coverage-payload-input').fill(
      JSON.stringify({
        files: {
          'src/billing/calc.py': {
            executed_lines: [1, 2, 3],
            missing_lines: [4, 5],
            executed_branches: [[2, 3]],
            missing_branches: [[2, 4]],
            functions: {
              charge: { executed_lines: [1, 2], missing_lines: [] },
              refund: { executed_lines: [], missing_lines: [4, 5] },
            },
          },
        },
      }),
    );
    await page.getByTestId('submit-coverage-button').click();
    await expect(page.getByTestId('coverage-scorecard-card')).toBeVisible();
    await expect(page.getByTestId('coverage-disclaimer')).toContainText(
      'never used as the sole measure',
    );
    await expect(page.getByTestId('coverage-recommendations-list')).toBeVisible();
    await expect(page.getByTestId('coverage-metrics-card')).toBeVisible();
    await expect(page.getByTestId('coverage-uncovered-list')).toContainText('src/billing/calc.py');
    await expect(page.getByTestId('coverage-modules-card')).toContainText('src/billing');

    await page.getByTestId('coverage-format-select').selectOption('coverage-py');
    await page.getByTestId('coverage-commit-sha-input').fill('e2e-sha-2');
    await page.getByTestId('coverage-payload-input').fill(
      JSON.stringify({
        files: {
          'src/billing/calc.py': {
            executed_lines: [1, 2, 3, 4],
            missing_lines: [5],
            executed_branches: [
              [2, 3],
              [2, 4],
            ],
            missing_branches: [],
            functions: {
              charge: { executed_lines: [1, 2], missing_lines: [] },
              refund: { executed_lines: [4], missing_lines: [5] },
            },
          },
        },
      }),
    );
    await page.getByTestId('submit-coverage-button').click();
    await expect(page.getByTestId('coverage-comparison-card')).toBeVisible();
    await expect(page.getByTestId('coverage-comparison-direction')).toContainText('improved');
    await expect(page.getByTestId('coverage-trends-card')).toContainText('e2e-sha-1');
    await expect(page.getByTestId('coverage-trends-card')).toContainText('e2e-sha-2');
    await expect(page.getByTestId('coverage-reports-card')).toContainText('e2e-sha-2');

    // Navigate to Test Repair from sidebar and verify full diagnose, review, approve/re-run, and reject flow
    await page.getByTestId('sidebar-link-test-repair').click();
    await expect(page).toHaveURL(/\/test-repair$/);
    await expect(page.getByTestId('module-page-test-repair')).toBeVisible();
    await expect(page.getByTestId('repair-controls-card')).toBeVisible();
    await expect(page.getByTestId('diagnose-failure-button')).toBeVisible();

    await page.getByTestId('repair-test-id-input').fill('test_login_selector');
    await page.getByTestId('repair-file-path-input').fill('tests/login.spec.ts');
    await page
      .getByTestId('repair-error-message-input')
      .fill('locator strict mode violation: selector not found in DOM');
    await page
      .getByTestId('repair-test-content-input')
      .fill("await page.locator('.submit-btn').click();");
    await page.getByTestId('diagnose-failure-button').click();

    await expect(page.getByTestId('repair-detail-card')).toBeVisible();
    await expect(page.getByTestId('repair-classification-badge')).toHaveText('broken_test');
    await expect(page.getByTestId('repair-safety-badge')).toHaveText('Never auto-merged');
    await expect(page.getByTestId('repair-source-excerpt')).toContainText('.submit-btn');
    await expect(page.getByTestId('repair-assumptions-list')).toBeVisible();
    await expect(page.getByTestId('repair-evidence-list')).toBeVisible();
    await expect(page.getByTestId('repair-patch-diff')).toContainText('--- a/tests/login.spec.ts');

    await page.getByTestId('repair-decision-note-input').fill('Approved in Playwright smoke');
    await page.getByTestId('approve-repair-button').click();
    await expect(page.getByTestId('repair-status-badge')).toHaveText('approved_pending_rerun');
    await expect(page.getByTestId('repair-rerun-info')).toContainText('Re-run execution ID');

    await page.getByTestId('repair-test-id-input').fill('test_env_timeout');
    await page.getByTestId('repair-file-path-input').fill('');
    await page.getByTestId('repair-test-content-input').fill('');
    await page.getByTestId('repair-error-message-input').fill('connect ECONNREFUSED 127.0.0.1:5432');
    await page.getByTestId('diagnose-failure-button').click();
    await expect(page.getByTestId('repair-classification-badge')).toHaveText('environment');
    await page.getByTestId('reject-repair-button').click();
    await expect(page.getByTestId('repair-status-badge')).toHaveText('rejected');
    await expect(page.getByTestId('repair-merge-status')).toContainText('never_auto_merged');

    // Navigate to Performance from sidebar, run k6 baseline + Locust run, and compare results
    await page.getByTestId('sidebar-link-performance').click();
    await expect(page).toHaveURL(/\/performance$/);
    await expect(page.getByTestId('module-page-performance')).toBeVisible();
    await page.getByTestId('run-performance-button').click();
    await expect(page.getByTestId('performance-report-card')).toBeVisible();
    await expect(page.getByTestId('performance-metrics-grid')).toBeVisible();
    await expect(page.getByTestId('performance-execution-plan')).toBeVisible();

    await page.getByTestId('performance-tool-select').selectOption('locust');
    await page.getByTestId('performance-scenario-input').fill('Locust Smoke Run');
    await page.getByTestId('performance-spawn-rate-input').fill('5');
    await page.getByTestId('run-performance-button').click();
    await expect(page.getByTestId('performance-compare-card')).toBeVisible();
    await page.getByTestId('compare-performance-button').click();
    await expect(page.getByTestId('performance-explicit-comparison')).toBeVisible();
    await expect(page.getByTestId('performance-explicit-comparison-table')).toBeVisible();

    // Navigate to Security from sidebar, run a scan, verify policy/scanners/coverage, and filter findings
    await page.getByTestId('sidebar-link-security').click();
    await expect(page).toHaveURL(/\/security$/);
    await expect(page.getByTestId('module-page-security')).toBeVisible();
    await page.getByTestId('run-security-scan-button').click();
    await expect(page.getByTestId('security-policy-card')).toBeVisible();
    await expect(page.getByTestId('security-scanners-card')).toBeVisible();
    await expect(page.getByTestId('security-check-coverage-card')).toBeVisible();
    await expect(page.getByTestId('security-report-card')).toBeVisible();
    await expect(page.getByTestId('security-findings-list')).toBeVisible();
    await page.getByTestId('security-filter-scanner').selectOption('osv-scanner');
    await expect(page.getByTestId('security-findings-list')).toContainText('CVE-2021-23337');

    // Navigate to Quality Dashboard from sidebar and verify all twelve sections and filters render
    await page.getByTestId('sidebar-link-dashboard').click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByTestId('module-page-dashboard')).toBeVisible();
    await expect(page.getByTestId('dashboard-load-time')).toBeVisible();
    await expect(page.getByTestId('dashboard-load-time')).toContainText('SLA ≤ 3000 ms p95');
    await expect(page.getByTestId('dashboard-filters-card')).toBeVisible();
    await expect(page.getByTestId('dashboard-from-date-filter')).toBeVisible();
    await expect(page.getByTestId('dashboard-to-date-filter')).toBeVisible();
    await expect(page.getByTestId('dashboard-sections-grid')).toBeVisible();
    for (const sectionId of [
      'dashboard-section-overview',
      'dashboard-section-repositories',
      'dashboard-section-executions',
      'dashboard-section-generated-tests',
      'dashboard-section-failed-tests',
      'dashboard-section-bug-reports',
      'dashboard-section-regression',
      'dashboard-section-coverage',
      'dashboard-section-performance',
      'dashboard-section-security',
      'dashboard-section-test-history',
      'dashboard-section-team-activity',
    ]) {
      await expect(page.getByTestId(sectionId)).toBeVisible();
    }
    await expect(page.getByTestId('dashboard-section-totals')).toBeVisible();
    await expect(page.getByTestId('dashboard-section-totals')).toContainText('tests');
    await expect(page.getByTestId('dashboard-section-pass-rate')).toContainText('passed');
    await expect(page.getByTestId('dashboard-section-pass-rate')).toContainText('failed');
    await expect(page.getByTestId('dashboard-section-pass-rate')).toContainText('skipped');
    await expect(page.getByTestId('dashboard-section-duration')).toContainText('ms');
    await expect(page.getByTestId('dashboard-overview-coverage')).toContainText('%');
    await expect(page.getByTestId('dashboard-overview-issues')).toContainText('Newly detected:');
    await expect(page.getByTestId('dashboard-overview-issues')).toContainText('Resolved:');
    await expect(page.getByTestId('dashboard-section-trends')).toBeVisible();
    await expect(page.getByTestId('dashboard-section-repository-trends')).toBeVisible();
    await expect(page.getByTestId('dashboard-section-latest-pr')).toContainText('PR #42');
    await expect(page.getByTestId('dashboard-section-overview')).toHaveAttribute(
      'data-section-state',
      'filled',
    );

    // FR-049: Exercise all dashboard filter controls, active chips, chip removal, and reset
    await page.getByTestId('dashboard-branch-filter').fill('main');
    await page.getByTestId('dashboard-commit-filter').fill('abc1234');
    await page.getByTestId('dashboard-category-filter').fill('runtime');
    await page.getByTestId('dashboard-status-filter').selectOption('failed');
    await page.getByTestId('dashboard-from-date-filter').fill('2026-01-01');
    await page.getByTestId('dashboard-to-date-filter').fill('2027-12-31');
    await expect(page.getByTestId('dashboard-active-filters')).toContainText('6 filters active');
    await expect(page.getByTestId('dashboard-active-filter-chips')).toBeVisible();
    await page.getByTestId('dashboard-clear-filter-commit').click();
    await expect(page.getByTestId('dashboard-active-filters')).toContainText('5 filters active');
    await page.getByTestId('dashboard-clear-filters').click();
    await expect(page.getByTestId('dashboard-active-filters')).toHaveCount(0);

    // Navigate to Reports & Notifications from sidebar and verify history, exports, weekly report, and settings (FR-050)
    await page.getByTestId('sidebar-link-reports').click();
    await expect(page).toHaveURL(/\/reports$/);
    await expect(page.getByTestId('module-page-reports')).toBeVisible();
    await expect(page.getByTestId('reports-history-section')).toBeVisible();
    await expect(page.getByTestId('reports-search-input')).toBeVisible();
    await expect(page.getByTestId('reports-framework-filter')).toBeVisible();
    await expect(page.getByTestId('reports-pr-filter')).toBeVisible();
    await expect(page.getByTestId('reports-from-date-filter')).toBeVisible();
    await expect(page.getByTestId('reports-to-date-filter')).toBeVisible();
    await expect(page.getByTestId('reports-history-table')).toBeVisible();
    await expect(page.getByTestId('reports-weekly-section')).toBeVisible();
    await expect(page.getByTestId('generate-weekly-report-button')).toBeVisible();
    await page.getByTestId('generate-weekly-report-button').click();
    await expect(page.getByTestId('reports-notice')).toContainText('Weekly quality report generated');
    await expect(page.getByTestId('weekly-reports-history')).toBeVisible();
    await expect(page.getByTestId('reports-notifications-section')).toBeVisible();
    await expect(page.getByTestId('notifications-event-filter')).toBeVisible();
    await expect(page.getByTestId('notification-settings-form')).toBeVisible();
    await expect(page.getByTestId('setting-weekly-report-day')).toBeVisible();
    await page.getByTestId('setting-weekly-report-day').selectOption('5');
    await page.getByTestId('save-notification-settings-button').click();
    await expect(page.getByTestId('reports-notice')).toContainText(
      'Organization notification settings saved.',
    );
    await page.getByTestId('notifications-event-filter').selectOption('weekly_report');
    await expect(page.getByTestId('notifications-log-table')).toContainText('weekly_report');
    await page.getByTestId('notifications-event-filter').selectOption('');
  });

  test('toggles light and dark theme and persists across reloads', async ({ page }) => {
    await page.goto('/');

    const toggle = page.getByTestId('theme-toggle');
    await expect(toggle).toBeVisible();

    const initialTheme = await page.evaluate(() =>
      document.documentElement.getAttribute('data-theme'),
    );
    expect(initialTheme === 'light' || initialTheme === 'dark').toBe(true);

    const expectedNext = initialTheme === 'light' ? 'dark' : 'light';
    await toggle.click();

    await expect(page.locator('html')).toHaveAttribute('data-theme', expectedNext);
    await expect(page.getByTestId('app-shell')).toHaveAttribute('data-theme', expectedNext);

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', expectedNext);
  });

  test('opens design system from home link and toggles all four screen states', async ({ page }) => {
    await page.goto('/');

    await page.getByTestId('home-design-system-link').click();
    await expect(page).toHaveURL(/\/design-system$/);
    await expect(page.getByTestId('design-system-page')).toBeVisible();
    await expect(
      page
        .getByTestId('design-system-page')
        .getByRole('heading', { name: 'Theme Tokens & Screen States' }),
    ).toBeVisible();
    await expect(page.getByTestId('token-color---accent-primary')).toBeVisible();
    await expect(page.getByTestId('design-system-fr047-card')).toBeVisible();

    await expect(page.getByTestId('design-system-state-preview')).toHaveAttribute(
      'data-screen-state',
      'filled',
    );
    await page.getByTestId('state-preview-tab-loading').click();
    await expect(page.getByTestId('design-system-state-preview')).toHaveAttribute(
      'data-screen-state',
      'loading',
    );
    await page.getByTestId('state-preview-tab-empty').click();
    await expect(page.getByTestId('design-system-state-preview')).toHaveAttribute(
      'data-screen-state',
      'empty',
    );
    await page.getByTestId('state-preview-tab-error').click();
    await expect(page.getByTestId('design-system-state-preview')).toHaveAttribute(
      'data-screen-state',
      'error',
    );
    await page.getByTestId('design-system-state-preview-retry').click();
    await expect(page.getByTestId('design-system-state-preview')).toHaveAttribute(
      'data-screen-state',
      'filled',
    );
  });

  test('exposes healthy web and API endpoints', async ({ request }) => {
    const webHealthResponse = await request.get('/health');
    expect(webHealthResponse.ok()).toBe(true);
    const webHealth = await webHealthResponse.json();
    expect(webHealth).toMatchObject({
      status: 'ok',
      service: 'web',
    });

    const apiHealthUrl = apiBaseUrl ? `${apiBaseUrl}/api/v1/health` : '/api/v1/health';
    const apiHealthResponse = await request.get(apiHealthUrl);
    expect(apiHealthResponse.ok()).toBe(true);
    expect(apiHealthResponse.headers()['x-request-id']).toBeTruthy();
    expect(apiHealthResponse.headers()['x-trace-id']).toBeTruthy();
    expect(apiHealthResponse.headers()['strict-transport-security']).toBeTruthy();
    expect(apiHealthResponse.headers()['x-content-type-options']).toBe('nosniff');
    const apiHealth = await apiHealthResponse.json();
    expect(apiHealth).toMatchObject({
      status: 'ok',
      service: 'api',
      database: {
        status: 'ok',
        migrations: {
          table: 'schema_migrations',
          tableExists: true,
          pendingCount: 0,
        },
      },
      cache: {
        status: 'ok',
        type: 'redis',
        response: 'PONG',
      },
      storage: {
        status: 'ok',
        type: 'filesystem',
        writable: true,
      },
      deployment: {
        status: 'ok',
        pipelineConfigured: true,
        pipelinePath: '.github/workflows/deploy.yml',
        environments: ['dev', 'staging', 'production'],
      },
      backup: {
        status: 'ok',
        scriptAvailable: true,
        scriptPath: 'db/backup/backup.sh',
        backupDirWritable: true,
      },
      rbac: {
        status: 'ok',
        roles: ['admin', 'developer', 'qa_engineer', 'viewer'],
        organizationHeader: 'x-organization-id',
        tenantIsolationEnforced: true,
      },
      monitoring: {
        status: 'ok',
      },
      secrets: {
        status: 'ok',
        source: 'environment',
        missingRequired: [],
      },
    });
    expect(typeof apiHealth.env).toBe('string');
    expect(typeof apiHealth.timestamp).toBe('string');

    const cacheHealthUrl = apiBaseUrl
      ? `${apiBaseUrl}/api/v1/health/cache`
      : '/api/v1/health/cache';
    const cacheHealthResponse = await request.get(cacheHealthUrl);
    expect(cacheHealthResponse.ok()).toBe(true);
    expect(await cacheHealthResponse.json()).toMatchObject({
      status: 'ok',
      type: 'redis',
      response: 'PONG',
    });

    const storageHealthUrl = apiBaseUrl
      ? `${apiBaseUrl}/api/v1/health/storage`
      : '/api/v1/health/storage';
    const storageHealthResponse = await request.get(storageHealthUrl);
    expect(storageHealthResponse.ok()).toBe(true);
    expect(await storageHealthResponse.json()).toMatchObject({
      status: 'ok',
      type: 'filesystem',
      writable: true,
    });

    const deploymentHealthUrl = apiBaseUrl
      ? `${apiBaseUrl}/api/v1/health/deployment`
      : '/api/v1/health/deployment';
    const deploymentHealthResponse = await request.get(deploymentHealthUrl);
    expect(deploymentHealthResponse.ok()).toBe(true);
    expect(await deploymentHealthResponse.json()).toMatchObject({
      status: 'ok',
      pipelineConfigured: true,
      environments: ['dev', 'staging', 'production'],
    });

    const backupHealthUrl = apiBaseUrl
      ? `${apiBaseUrl}/api/v1/health/backup`
      : '/api/v1/health/backup';
    const backupHealthResponse = await request.get(backupHealthUrl);
    expect(backupHealthResponse.ok()).toBe(true);
    expect(await backupHealthResponse.json()).toMatchObject({
      status: 'ok',
      scriptAvailable: true,
      backupDirWritable: true,
    });

    const nfrUrl = apiBaseUrl ? `${apiBaseUrl}/api/v1/health/nfr` : '/api/v1/health/nfr';
    const nfrResponse = await request.get(nfrUrl);
    expect(nfrResponse.ok()).toBe(true);
    expect(await nfrResponse.json()).toMatchObject({
      status: 'ok',
      security: {
        requirement: 'NFR-003',
        status: 'ok',
        unauthorizedAccessBlocked: true,
        encryptionAtRest: { enabled: true, algorithm: 'aes-256-gcm', roundTripVerified: true },
        encryptionInTransit: { hstsEnabled: true, securityHeadersEnabled: true },
      },
      webhooks: { requirement: 'NFR-005', slaTargetMs: 5000, asyncProcessing: true },
      dashboard: { requirement: 'NFR-006', targetP95Ms: 3000, withinSla: true },
      availability: { requirement: 'NFR-007', targetPercent: 99.5, monthlyErrorBudgetMinutes: 216 },
      workerScaling: {
        requirement: 'NFR-008',
        minConcurrentTarget: 50,
        claimStrategy: 'postgres_skip_locked',
        statelessWorker: true,
        meetsTarget: true,
        status: 'ok',
      },
      accessibility: {
        requirement: 'NFR-009',
        standard: 'WCAG 2.1 AA',
        skipNavigation: true,
        keyboardFocusVisible: true,
        semanticLandmarks: true,
        status: 'ok',
      },
      observability: {
        requirement: 'NFR-010',
        structuredLogging: true,
        metricsEnabled: true,
        tracingEnabled: true,
        coversExecutions: true,
        coversAiActions: true,
        minRetentionDays: 90,
        meetsTarget: true,
        status: 'ok',
      },
      backupRecovery: {
        requirement: 'NFR-011',
        maxScheduleIntervalHours: 24,
        maxRtoHours: 4,
        maxRpoHours: 24,
        recoveryRunbookAvailable: true,
        meetsTarget: true,
        status: 'ok',
      },
      aiFindings: {
        requirement: 'NFR-012',
        confidenceRequired: true,
        visualDistinctionEnforced: true,
        findingKinds: ['confirmed_failure', 'ai_potential'],
        confidenceRange: { min: 0, max: 1 },
        aiIssuesMissingConfidence: 0,
        aiSecurityMissingConfidence: 0,
        meetsTarget: true,
        status: 'ok',
      },
    });

    const telemetryUrl = apiBaseUrl
      ? `${apiBaseUrl}/api/v1/metrics/telemetry`
      : '/api/v1/metrics/telemetry';
    const telemetryResponse = await request.get(telemetryUrl);
    expect(telemetryResponse.ok()).toBe(true);
    expect(await telemetryResponse.json()).toMatchObject({
      status: 'ok',
      requirement: 'NFR-010',
      minRetentionDays: 90,
    });

    const timingUrl = apiBaseUrl
      ? `${apiBaseUrl}/api/v1/metrics/dashboard-timing`
      : '/api/v1/metrics/dashboard-timing';
    const timingResponse = await request.post(timingUrl, {
      data: { loadTimeMs: 120, route: '/dashboard' },
    });
    expect(timingResponse.status()).toBe(202);
    expect(await timingResponse.json()).toMatchObject({
      requirement: 'NFR-006',
      targetP95Ms: 3000,
      withinSla: true,
    });

    const metricsUrl = apiBaseUrl ? `${apiBaseUrl}/api/v1/metrics` : '/api/v1/metrics';
    const metricsResponse = await request.get(metricsUrl);
    expect(metricsResponse.ok()).toBe(true);
    const metricsBody = await metricsResponse.json();
    expect(metricsBody).toMatchObject({ status: 'ok' });
    expect(metricsBody.http.totalRequests).toBeGreaterThan(0);

    const notFoundUrl = apiBaseUrl
      ? `${apiBaseUrl}/api/v1/does-not-exist-check`
      : '/api/v1/does-not-exist-check';
    const notFoundResponse = await request.get(notFoundUrl);
    expect(notFoundResponse.status()).toBe(404);
    const notFoundBody = await notFoundResponse.json();
    expect(notFoundBody).toMatchObject({
      statusCode: 404,
      path: '/api/v1/does-not-exist-check',
    });
    expect(typeof notFoundBody.requestId).toBe('string');
    expect(typeof notFoundBody.timestamp).toBe('string');

    const rbacRolesUrl = apiBaseUrl ? `${apiBaseUrl}/api/v1/rbac/roles` : '/api/v1/rbac/roles';
    const rbacRolesResponse = await request.get(rbacRolesUrl);
    expect(rbacRolesResponse.ok()).toBe(true);
    expect(await rbacRolesResponse.json()).toMatchObject({
      status: 'ok',
      roles: ['admin', 'developer', 'qa_engineer', 'viewer'],
      tenantIsolationEnforced: true,
    });

    const rbacMembershipsUrl = apiBaseUrl
      ? `${apiBaseUrl}/api/v1/rbac/memberships`
      : '/api/v1/rbac/memberships';
    const rbacMembershipsResponse = await request.get(rbacMembershipsUrl);
    expect(rbacMembershipsResponse.status()).toBe(401);

    const dbHealthUrl = apiBaseUrl
      ? `${apiBaseUrl}/api/v1/health/database`
      : '/api/v1/health/database';
    const dbHealthResponse = await request.get(dbHealthUrl);
    expect(dbHealthResponse.ok()).toBe(true);
    const dbHealth = await dbHealthResponse.json();
    expect(dbHealth).toMatchObject({
      status: 'ok',
      migrations: {
        table: 'schema_migrations',
        tableExists: true,
        pendingCount: 0,
      },
    });
    expect(typeof dbHealth.latencyMs).toBe('number');
  });
});
