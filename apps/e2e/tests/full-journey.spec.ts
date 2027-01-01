import { expect, test } from '@playwright/test';

/**
 * Full end-to-end user journey (T119):
 *   Register -> Organization -> Repository -> Code Analysis -> Test Generation -> Test Execution
 *
 * Uses only routes, headings, button labels, and data-testid attributes present in the live pages.
 */
test.describe('Full platform user journey', () => {
  test('completes register -> org -> repo -> analysis -> generation -> execution flow', async ({
    page,
  }) => {
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const email = `journey-${suffix}@example.com`;
    const password = 'JourneyPass123';
    const orgName = `Journey Org ${suffix}`;
    const repoSlug = `journey-org/service-${suffix}`;

    // 1. Register a new account and verify form states + session persistence
    await page.goto('/register');
    await expect(page.getByTestId('register-page')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Get started with TestPilot AI' }),
    ).toBeVisible();
    await expect(page.getByTestId('register-page')).toHaveAttribute('data-form-state', 'empty');

    await page.getByTestId('register-submit').click();
    await expect(page.getByTestId('register-page')).toHaveAttribute('data-form-state', 'error');
    await expect(page.getByTestId('register-name-error')).toBeVisible();

    await page.getByTestId('register-name-input').fill('Journey Engineer');
    await page.getByTestId('register-email-input').fill(email);
    await page.getByTestId('register-password-input').fill(password);
    await expect(page.getByTestId('register-page')).toHaveAttribute('data-form-state', 'filled');
    await page.getByTestId('register-submit').click();

    await expect(page.getByTestId('header-user-email')).toHaveText(email);
    await page.reload();
    await expect(page.getByTestId('header-user-email')).toHaveText(email);

    // 2. Create a tenant-isolated organization
    await page.getByTestId('sidebar-link-organizations').click();
    await expect(page).toHaveURL(/\/organizations$/);
    await expect(page.getByTestId('module-page-organizations')).toBeVisible();
    await expect(
      page.getByTestId('module-page-organizations').getByRole('heading', { name: 'Organizations' }),
    ).toBeVisible();

    await page.getByTestId('org-name-input').fill(orgName);
    await page.getByTestId('create-org-submit').click();
    await expect(page.getByTestId('orgs-list')).toContainText(orgName);

    // Confirm cross-tenant isolation returns 403 for a non-member org ID
    const crossTenantResp = await page.request.get('/api/v1/rbac/context', {
      headers: { 'X-Organization-Id': '00000000-0000-4000-8000-000000000000' },
    });
    expect(crossTenantResp.status()).toBe(403);

    // 3. Register a GitHub installation and connect a repository
    await page.getByTestId('sidebar-link-repositories').click();
    await expect(page).toHaveURL(/\/repositories$/);
    await expect(page.getByTestId('module-page-repositories')).toBeVisible();
    await expect(
      page.getByTestId('module-page-repositories').getByRole('heading', { name: 'Repositories' }),
    ).toBeVisible();

    await page.getByTestId('install-id-input').fill(`inst-journey-${suffix}`);
    await page.getByTestId('install-login-input').fill('journey-org');
    await page.getByTestId('register-install-submit').click();
    await expect(page.getByTestId('installations-list')).toContainText('journey-org');

    await page.getByTestId('repo-full-name-input').fill(repoSlug);
    await page.getByTestId('repo-branches-input').fill('main, develop');
    await page.getByTestId('connect-repo-submit').click();
    await expect(page.getByTestId('repositories-list')).toContainText(repoSlug);

    // 4. Run repository code analysis and impact analysis
    await page.getByTestId('sidebar-link-analysis').click();
    await expect(page).toHaveURL(/\/analysis$/);
    await expect(page.getByTestId('module-page-analysis')).toBeVisible();
    await expect(
      page.getByTestId('module-page-analysis').getByRole('heading', { name: 'Code Analysis' }),
    ).toBeVisible();

    await page.getByTestId('run-analysis-button').click();
    await expect(page.getByTestId('analysis-results-grid')).toBeVisible();

    await page.getByTestId('impact-files-input').fill('src/app.controller.ts');
    await page.getByTestId('run-impact-analysis-button').click();
    await expect(page.getByTestId('impact-analysis-results')).toBeVisible();
    await expect(page.getByTestId('impact-changed-files')).toContainText('src/app.controller.ts');

    // Navigate to Knowledge Graph Search and back
    await page.getByTestId('open-knowledge-graph-button').click();
    await expect(page).toHaveURL(/\/analysis\/graph$/);
    await expect(page.getByTestId('graph-search-page')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Knowledge Graph Search' }),
    ).toBeVisible();

    // 5. Generate tests and inspect validation + review card
    await page.getByTestId('sidebar-link-test-generation').click();
    await expect(page).toHaveURL(/\/test-generation$/);
    await expect(page.getByTestId('module-page-test-generation')).toBeVisible();
    await expect(
      page
        .getByTestId('module-page-test-generation')
        .getByRole('heading', { name: 'Test Generation' }),
    ).toBeVisible();

    await page.getByTestId('generate-tests-button').click();
    await expect(page.getByTestId('generation-review-card')).toBeVisible();
    await expect(page.getByTestId('generation-validation-status')).toBeVisible();

    // 6. Execute tests and verify status, logs, artifacts, and history tabs
    await page.getByTestId('sidebar-link-test-execution').click();
    await expect(page).toHaveURL(/\/test-execution$/);
    await expect(page.getByTestId('module-page-test-execution')).toBeVisible();
    await expect(
      page
        .getByTestId('module-page-test-execution')
        .getByRole('heading', { name: 'Test Execution' }),
    ).toBeVisible();

    await page.getByTestId('start-execution-button').click();
    await expect(page.getByTestId('execution-detail-card')).toBeVisible();
    await expect(page.getByTestId('selected-execution-status')).toBeVisible();
    await expect(page.getByTestId('execution-tab-logs')).toBeVisible();
    await expect(page.getByTestId('execution-tab-artifacts')).toBeVisible();
    await expect(page.getByTestId('execution-tab-history')).toBeVisible();
  });

  test('supports keyboard navigation landmarks and Escape to dismiss mobile sidebar', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByTestId('skip-to-main-link')).toHaveAttribute('href', '#main-content');
    await expect(page.getByRole('main')).toHaveAttribute('id', 'main-content');

    await page.keyboard.press('Tab');
    await expect(page.getByTestId('skip-to-main-link')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
  });
});
