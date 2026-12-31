import type { GeneratedTestCase } from '../generation.types';
import { runValidationAndImprovementPipeline, validateTestSyntax } from './validation-pipeline';

function makeTest(overrides: Partial<GeneratedTestCase> = {}): GeneratedTestCase {
  return {
    id: 'test-1',
    category: 'unit',
    title: 'validates calculateTotal',
    filePath: 'src/billing.unit.spec.ts',
    framework: 'vitest',
    language: 'TypeScript',
    targetSymbol: 'calculateTotal',
    assertionBasis: 'Function calculateTotal(items, taxRate) at src/billing.ts:10',
    validationStatus: 'valid',
    validationIssues: [],
    reviewStatus: 'pending',
    code: `import { describe, expect, it } from 'vitest';

describe('calculateTotal', () => {
  it('validates calculateTotal', () => {
    expect('calculateTotal').toBe('calculateTotal');
  });
});
`,
    ...overrides,
  };
}

describe('Validation & improvement pipeline (T050)', () => {
  it('accepts balanced framework-compliant test syntax', () => {
    const result = validateTestSyntax(makeTest().code, 'vitest');
    expect(result.valid).toBe(true);
    expect(result.status).toBe('valid');
    expect(result.hasAssertions).toBe(true);
    expect(result.balancedDelimiters).toBe(true);
    expect(result.hasTestBlock).toBe(true);
  });

  it('repairs missing assertions, unbalanced braces, and missing imports via feedback loop', async () => {
    const broken = makeTest({
      code: `describe('calculateTotal', () => {\n  it('computes total', () => {\n    const x = 1;\n`,
    });

    const { tests, report } = await runValidationAndImprovementPipeline([broken], {
      maxIterations: 3,
    });

    expect(report.totalTests).toBe(1);
    expect(report.repairedCount).toBe(1);
    expect(report.items[0].iterations).toBeGreaterThanOrEqual(2);
    expect(report.items[0].repairsApplied.length).toBeGreaterThan(0);
    expect(tests[0].code).toContain("from 'vitest'");
    expect(tests[0].code).toContain('expect(');
    expect(tests[0].validationStatus).toBe('valid');
  });

  it('reports real failures from an injected execution runner', async () => {
    const tc = makeTest();
    const { report } = await runValidationAndImprovementPipeline([tc], {
      maxIterations: 1,
      executor: async () => ({
        executed: true,
        executionMode: 'worker_execution',
        exitCode: 1,
        stdout: '',
        stderr: 'ReferenceError: calculateTotal is not defined',
        durationMs: 42,
      }),
    });

    expect(report.status).toBe('invalid');
    expect(report.invalidCount).toBe(1);
    expect(report.items[0].execution.executionMode).toBe('worker_execution');
    expect(report.items[0].finalIssues.join(' ')).toContain('ReferenceError');
  });
});
