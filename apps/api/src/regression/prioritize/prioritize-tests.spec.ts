import { describe, expect, it } from 'vitest';
import { prioritizeImpactedTests } from './prioritize-tests';

describe('prioritizeImpactedTests (T074)', () => {
  it('boosts login, password, JWT, token, permissions, and API tests when auth-service changes', () => {
    const result = prioritizeImpactedTests({
      changedFiles: ['apps/api/src/auth/auth.service.ts'],
      impactedSymbols: ['AuthService', 'verifyJwt'],
      candidates: [
        { target: 'tests/theme.spec.ts', name: 'toggles dark mode', category: 'e2e' },
        { target: 'tests/login.spec.ts', name: 'validates login flow', category: 'integration' },
        { target: 'tests/password.spec.ts', name: 'hashes password securely', category: 'unit' },
        { target: 'tests/jwt-token.spec.ts', name: 'rejects expired JWT token', category: 'unit' },
        { target: 'tests/permissions.spec.ts', name: 'enforces RBAC permissions', category: 'api' },
        { target: 'tests/auth-api.spec.ts', name: 'POST /auth/login API contract', category: 'api' },
        { target: 'tests/footer.spec.ts', name: 'renders footer links', category: 'unit' },
      ],
    });

    expect(result.detectedDomains).toContain('auth');
    expect(result.expandedKeywords).toEqual(
      expect.arrayContaining(['login', 'password', 'jwt', 'token', 'permissions', 'api']),
    );

    const topFiveTargets = result.prioritizedTests.slice(0, 5).map((t) => t.target);
    expect(topFiveTargets).toEqual(
      expect.arrayContaining([
        'tests/login.spec.ts',
        'tests/password.spec.ts',
        'tests/jwt-token.spec.ts',
        'tests/permissions.spec.ts',
        'tests/auth-api.spec.ts',
      ]),
    );

    const themeTest = result.prioritizedTests.find((t) => t.target === 'tests/theme.spec.ts')!;
    const authApiTest = result.prioritizedTests.find((t) => t.target === 'tests/auth-api.spec.ts')!;
    expect(authApiTest.priorityScore).toBeGreaterThan(themeTest.priorityScore);
    expect(authApiTest.rank).toBeLessThan(themeTest.rank);
    expect(result.prioritizedTests[0].rank).toBe(1);
  });

  it('gives extra weight to previously failed tests and honors maxResults', () => {
    const result = prioritizeImpactedTests({
      changedFiles: ['src/billing/invoice.ts'],
      candidates: [
        { target: 'tests/invoice-a.spec.ts', previouslyFailed: false },
        { target: 'tests/invoice-b.spec.ts', previouslyFailed: true },
        { target: 'tests/unrelated.spec.ts', previouslyFailed: false },
      ],
      maxResults: 2,
    });

    expect(result.prioritizedTests).toHaveLength(2);
    expect(result.prioritizedTests[0].target).toBe('tests/invoice-b.spec.ts');
    expect(result.prioritizedTests[0].reasons).toContain('Previously failed on recent run');
  });
});
