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
    await expect(page.getByTestId('rbac-roles')).toHaveText('Admin, Developer, QA Engineer, Viewer');
    await expect(page.getByTestId('rbac-org-header')).toHaveText('x-organization-id');
    await expect(page.getByTestId('rbac-isolation')).toHaveText('Enabled');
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
      rbac: {
        status: 'ok',
        roles: ['admin', 'developer', 'qa_engineer', 'viewer'],
        organizationHeader: 'x-organization-id',
        tenantIsolationEnforced: true,
      },
    });
    expect(typeof apiHealth.env).toBe('string');
    expect(typeof apiHealth.timestamp).toBe('string');

    const rbacRolesUrl = apiBaseUrl
      ? `${apiBaseUrl}/api/v1/rbac/roles`
      : '/api/v1/rbac/roles';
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
