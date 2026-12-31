import { describe, expect, it } from 'vitest';
import { detectUnexpectedBehaviorChanges } from './behavior-recommendations';

describe('detectUnexpectedBehaviorChanges (T075)', () => {
  it('detects status code shift, removed field, latency spike, test regression, and new errors', () => {
    const report = detectUnexpectedBehaviorChanges(
      {
        endpoints: [
          {
            method: 'GET',
            path: '/api/v1/users',
            statusCode: 200,
            responseFields: ['id', 'email', 'role'],
            avgLatencyMs: 80,
          },
          {
            method: 'DELETE',
            path: '/api/v1/legacy',
            statusCode: 204,
          },
        ],
        testOutcomes: [{ name: 'creates session', status: 'passed' }],
        errorSignatures: ['ValidationError'],
      },
      {
        endpoints: [
          {
            method: 'GET',
            path: '/api/v1/users',
            statusCode: 500,
            responseFields: ['id'],
            avgLatencyMs: 360,
          },
        ],
        testOutcomes: [{ name: 'creates session', status: 'failed' }],
        errorSignatures: ['ValidationError', 'TypeError: Cannot read properties of undefined'],
      },
      { changedFiles: ['src/auth/auth.service.ts'] },
    );

    expect(report.hasUnexpectedChanges).toBe(true);
    expect(report.findings.map((f) => f.type)).toEqual(
      expect.arrayContaining([
        'endpoint_removed',
        'status_code_changed',
        'response_field_removed',
        'latency_regression',
        'test_regression',
        'new_error_signature',
      ]),
    );
    expect(report.summary.critical).toBeGreaterThanOrEqual(2);
    expect(report.recommendations.some((r) => r.target === 'auth')).toBe(true);
  });

  it('reports no unexpected changes when snapshots match', () => {
    const snapshot = {
      endpoints: [
        { method: 'GET', path: '/health', statusCode: 200, responseFields: ['status'], avgLatencyMs: 25 },
      ],
      testOutcomes: [{ name: 'health ok', status: 'passed' as const }],
      errorSignatures: [],
    };
    const report = detectUnexpectedBehaviorChanges(snapshot, snapshot);
    expect(report.hasUnexpectedChanges).toBe(false);
    expect(report.findingsCount).toBe(0);
    expect(report.recommendationsCount).toBe(0);
  });
});
