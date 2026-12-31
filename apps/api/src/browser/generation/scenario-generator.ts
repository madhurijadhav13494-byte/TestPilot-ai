import {
  SCENARIO_CATEGORIES,
  type E2EBehaviorObservation,
  type E2EScenario,
  type E2EScenarioStep,
  type ScenarioCategory,
} from '../browser.types';

export interface ScenarioGenerationInput {
  routes?: string[];
  userStories?: string[];
  acceptanceCriteria?: string[];
  behaviors?: E2EBehaviorObservation[];
  baseUrl?: string | null;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function escapeSingleQuotes(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function normalizeRoute(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '/';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      return new URL(trimmed).pathname || '/';
    } catch {
      return '/';
    }
  }
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

function inferRouteCategory(route: string): ScenarioCategory {
  const lower = route.toLowerCase();
  if (/\/(login|signin|sign-in|logout|register|signup|auth)/.test(lower)) {
    return 'auth';
  }
  if (/\/(contact|settings|profile|create|new|edit|checkout|form|invite)/.test(lower)) {
    return 'form';
  }
  if (/\/(buttons|actions|controls|interactive|modal|toggle)/.test(lower)) {
    return 'button';
  }
  if (/\/(dashboard|reports|overview|repos|issues|executions|analysis)/.test(lower)) {
    return 'user_journey';
  }
  return 'navigation';
}

function inferTextCategory(text: string): ScenarioCategory {
  const lower = text.toLowerCase();
  if (/\b(login|log in|sign in|logout|log out|sign out|password|auth|session)\b/.test(lower)) {
    return 'auth';
  }
  if (/\b(form|input|submit|field|save|create|register|invite|email|checkout)\b/.test(lower)) {
    return 'form';
  }
  if (/\b(button|click|toggle|modal|trigger|dismiss|approve|delete)\b/.test(lower)) {
    return 'button';
  }
  if (/\b(journey|workflow|end-to-end|e2e|then|after|complete|navigate.*to)\b/.test(lower)) {
    return 'user_journey';
  }
  return 'navigation';
}

function extractRouteFromText(text: string): string {
  const match = text.match(/(\/[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._:-]+)*)/);
  if (match && match[1]) {
    return match[1];
  }
  const lower = text.toLowerCase();
  if (lower.includes('login') || lower.includes('sign in')) return '/login';
  if (lower.includes('logout') || lower.includes('sign out')) return '/dashboard';
  if (lower.includes('register') || lower.includes('sign up')) return '/register';
  if (lower.includes('checkout')) return '/checkout';
  if (lower.includes('settings')) return '/settings';
  return '/';
}

function buildStepsForRoute(route: string, category: ScenarioCategory): E2EScenarioStep[] {
  if (category === 'auth') {
    const isLogout = route.toLowerCase().includes('logout');
    if (isLogout) {
      return [
        { order: 1, action: 'goto', description: `Navigate to ${route}`, target: route },
        {
          order: 2,
          action: 'logout',
          description: 'Trigger logout control',
          target: 'button:has-text("Sign out")',
        },
        {
          order: 3,
          action: 'assert_url',
          description: 'Verify redirect to login page',
          target: 'page',
          expected: '/login',
        },
      ];
    }
    const isSignup = /\/(register|signup)/.test(route.toLowerCase());
    const steps: E2EScenarioStep[] = [
      { order: 1, action: 'goto', description: `Open auth page ${route}`, target: route },
      {
        order: 2,
        action: 'fill',
        description: 'Fill email field',
        target: 'input[type="email"]',
        value: 'qa-user@example.com',
      },
      {
        order: 3,
        action: 'fill',
        description: 'Fill password field',
        target: 'input[type="password"]',
        value: 'StrongPass123!',
      },
      {
        order: 4,
        action: 'login',
        description: 'Submit authentication form',
        target: 'button[type="submit"]',
      },
      {
        order: 5,
        action: 'assert_visible',
        description: 'Verify authenticated state',
        target: 'main',
      },
    ];
    if (!isSignup) {
      steps.push(
        {
          order: 6,
          action: 'logout',
          description: 'Trigger logout control to verify sign-out',
          target: 'button:has-text("Sign out"), [data-testid="logout-button"]',
        },
        {
          order: 7,
          action: 'assert_url',
          description: 'Verify redirect to login page after logout',
          target: 'page',
          expected: '/login',
        },
      );
    }
    return steps;
  }

  if (category === 'form') {
    return [
      { order: 1, action: 'goto', description: `Navigate to ${route}`, target: route },
      {
        order: 2,
        action: 'fill',
        description: 'Populate primary form input',
        target: 'form input:not([type="hidden"])',
        value: 'Smoke Test Value',
      },
      {
        order: 3,
        action: 'submit',
        description: 'Submit form',
        target: 'form button[type="submit"]',
      },
      {
        order: 4,
        action: 'wait_for_network',
        description: 'Wait for submission request to settle',
        target: 'network',
      },
      {
        order: 5,
        action: 'assert_visible',
        description: 'Confirm feedback or updated state is visible',
        target: '[role="status"], main',
      },
    ];
  }

  if (category === 'button') {
    return [
      { order: 1, action: 'goto', description: `Navigate to ${route}`, target: route },
      {
        order: 2,
        action: 'click',
        description: 'Click primary action button',
        target: 'main button',
      },
      {
        order: 3,
        action: 'assert_visible',
        description: 'Verify interactive result',
        target: 'main',
      },
    ];
  }

  if (category === 'user_journey') {
    return [
      { order: 1, action: 'goto', description: `Start journey at ${route}`, target: route },
      {
        order: 2,
        action: 'assert_visible',
        description: 'Verify main workspace rendered',
        target: 'main',
      },
      {
        order: 3,
        action: 'click',
        description: 'Trigger primary journey interaction',
        target: 'main a, main button',
      },
      {
        order: 4,
        action: 'wait_for_network',
        description: 'Wait for route data',
        target: 'network',
      },
      {
        order: 5,
        action: 'assert_visible',
        description: 'Verify destination view is visible',
        target: 'main',
      },
    ];
  }

  return [
    { order: 1, action: 'goto', description: `Navigate to ${route}`, target: route },
    {
      order: 2,
      action: 'assert_url',
      description: `Confirm URL matches ${route}`,
      target: 'page',
      expected: route,
    },
    {
      order: 3,
      action: 'assert_visible',
      description: 'Verify page content is visible',
      target: 'main, body',
    },
  ];
}

function renderPlaywrightCode(
  title: string,
  steps: E2EScenarioStep[],
  baseUrl?: string | null,
): string {
  const safeTitle = escapeSingleQuotes(title);
  const lines: string[] = [`test('${safeTitle}', async ({ page }) => {`];

  for (const step of steps) {
    const safeTarget = escapeSingleQuotes(step.target);
    const safeValue = escapeSingleQuotes(step.value ?? '');
    const safeExpected = escapeSingleQuotes(step.expected ?? '');
    if (step.action === 'goto') {
      const targetUrl =
        baseUrl && step.target.startsWith('/')
          ? `${baseUrl.replace(/\/$/, '')}${step.target}`
          : step.target;
      lines.push(`  await page.goto('${escapeSingleQuotes(targetUrl)}');`);
    } else if (step.action === 'fill') {
      lines.push(`  await page.locator('${safeTarget}').first().fill('${safeValue}');`);
    } else if (step.action === 'select') {
      lines.push(`  await page.locator('${safeTarget}').first().selectOption('${safeValue}');`);
    } else if (
      step.action === 'click' ||
      step.action === 'submit' ||
      step.action === 'login' ||
      step.action === 'logout'
    ) {
      lines.push(`  await page.locator('${safeTarget}').first().click();`);
    } else if (step.action === 'wait_for_network') {
      lines.push(`  await page.waitForLoadState('networkidle');`);
    } else if (step.action === 'assert_url') {
      lines.push(`  await expect(page).toHaveURL(new RegExp('${safeExpected}'));`);
    } else if (step.action === 'assert_text') {
      lines.push(`  await expect(page.locator('${safeTarget}')).toContainText('${safeExpected}');`);
    } else {
      lines.push(`  await expect(page.locator('${safeTarget}').first()).toBeVisible();`);
    }
  }

  lines.push('});');
  return lines.join('\n');
}

export function generateBrowserScenarios(input: ScenarioGenerationInput): E2EScenario[] {
  const scenarios: E2EScenario[] = [];
  const seenKeys = new Set<string>();

  const routes = (input.routes ?? []).map(normalizeRoute).filter(Boolean);
  const stories = (input.userStories ?? []).map((s) => s.trim()).filter(Boolean);
  const criteria = (input.acceptanceCriteria ?? []).map((c) => c.trim()).filter(Boolean);
  const behaviors = (input.behaviors ?? []).filter((b) => b.name?.trim());

  const pushScenario = (scenario: Omit<E2EScenario, 'id' | 'playwrightCode'>) => {
    const key = `${scenario.source}:${scenario.category}:${scenario.route}:${slugify(scenario.title)}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    const id = `scn-${scenarios.length + 1}-${slugify(scenario.title) || scenario.category}`;
    scenarios.push({
      ...scenario,
      id,
      playwrightCode: renderPlaywrightCode(scenario.title, scenario.steps, input.baseUrl),
    });
  };

  for (const route of routes) {
    const category = inferRouteCategory(route);
    const title =
      category === 'auth'
        ? `Authentication flow on ${route}`
        : category === 'form'
          ? `Form submission flow on ${route}`
          : category === 'user_journey'
            ? `User journey starting at ${route}`
            : `Navigation and render check on ${route}`;
    const steps = buildStepsForRoute(route, category);
    pushScenario({
      title,
      category,
      route,
      source: 'route',
      description: `Auto-generated ${category} scenario derived from discovered route ${route}.`,
      priority: category === 'auth' || category === 'user_journey' ? 'critical' : 'high',
      steps,
      assertions: steps
        .filter((s) => s.action.startsWith('assert_'))
        .map((s) => s.description),
    });
  }

  for (const story of stories) {
    const category = inferTextCategory(story);
    const route = extractRouteFromText(story);
    const steps = buildStepsForRoute(route, category);
    pushScenario({
      title: `User story: ${story.slice(0, 80)}`,
      category,
      route,
      source: 'user_story',
      description: story,
      priority: category === 'auth' ? 'critical' : 'high',
      steps,
      assertions: [
        `Outcome satisfies user story: ${story.slice(0, 120)}`,
        ...steps.filter((s) => s.action.startsWith('assert_')).map((s) => s.description),
      ],
    });
  }

  for (const ac of criteria) {
    const category = inferTextCategory(ac);
    const route = extractRouteFromText(ac);
    const steps = buildStepsForRoute(route, category);
    steps.push({
      order: steps.length + 1,
      action: 'assert_text',
      description: `Verify acceptance criterion: ${ac.slice(0, 90)}`,
      target: 'main',
      expected: ac.slice(0, 40),
    });
    pushScenario({
      title: `Acceptance criteria: ${ac.slice(0, 80)}`,
      category,
      route,
      source: 'acceptance_criteria',
      description: ac,
      priority: 'critical',
      steps,
      assertions: [ac],
    });
  }

  for (const behavior of behaviors) {
    const route = normalizeRoute(behavior.route || '/');
    const category = inferTextCategory(`${behavior.name} ${behavior.action ?? ''} ${behavior.outcome}`);
    const steps = buildStepsForRoute(route, category);
    if (behavior.action?.trim()) {
      steps.splice(1, 0, {
        order: 2,
        action: category === 'form' ? 'submit' : 'click',
        description: behavior.action.trim(),
        target: 'main button, main a',
      });
    }
    const normalizedSteps = steps.map((step, index) => ({ ...step, order: index + 1 }));
    pushScenario({
      title: `Observed behavior: ${behavior.name.slice(0, 80)}`,
      category,
      route,
      source: 'behavior',
      description: `Expected outcome: ${behavior.outcome}`,
      priority: 'medium',
      steps: normalizedSteps,
      assertions: [behavior.outcome],
    });
  }

  // Ensure at least one core navigation scenario is always generated.
  if (scenarios.length === 0) {
    const steps = buildStepsForRoute('/', 'navigation');
    pushScenario({
      title: 'Default application shell navigation on /',
      category: 'navigation',
      route: '/',
      source: 'route',
      description: 'Fallback navigation smoke scenario when no custom routes were supplied.',
      priority: 'high',
      steps,
      assertions: steps.filter((s) => s.action.startsWith('assert_')).map((s) => s.description),
    });
  }

  return scenarios;
}

export function computeCategoryCoverage(scenarios: E2EScenario[]): {
  coveredCategories: ScenarioCategory[];
  missingCategories: ScenarioCategory[];
} {
  const present = new Set<ScenarioCategory>(scenarios.map((scenario) => scenario.category));
  return {
    coveredCategories: SCENARIO_CATEGORIES.filter((category) => present.has(category)),
    missingCategories: SCENARIO_CATEGORIES.filter((category) => !present.has(category)),
  };
}
