import type { GeneratedTestCase } from '../generation.types';
import { validateAssertionAgainstOracles, validateBatchAssertions } from './assertion-oracle';

function makeCase(overrides: Partial<GeneratedTestCase> = {}): GeneratedTestCase {
  return {
    id: 'tc-1',
    category: 'api',
    title: 'returns expected contract for POST /invoices',
    filePath: 'src/billing.controller.api.spec.ts',
    framework: 'vitest',
    language: 'TypeScript',
    targetSymbol: 'POST /invoices',
    assertionBasis: 'NestJS endpoint POST /invoices defined at src/billing.controller.ts:12',
    validationStatus: 'valid',
    validationIssues: [],
    reviewStatus: 'pending',
    code: `import { describe, expect, it } from 'vitest';
describe('POST /invoices', () => {
  it('returns expected contract', () => {
    expect('POST').toBe('POST');
  });
});`,
    ...overrides,
  };
}

describe('Assertion oracle validation (T051)', () => {
  it('validates assertions against requirements, existing behavior, and independent oracles', () => {
    const records = validateBatchAssertions([makeCase()], {
      requirements: ['FR-020: POST /invoices creates an invoice and returns expected contract'],
      endpoints: [
        {
          method: 'POST',
          path: '/invoices',
          handler: 'createInvoice',
          framework: 'NestJS',
          filePath: 'src/billing.controller.ts',
          line: 12,
        },
      ],
    });

    expect(records).toHaveLength(1);
    expect(records[0].valid).toBe(true);
    expect(records[0].isIndependent).toBe(true);
    expect(records[0].isTautological).toBe(false);
    expect(records[0].confidence).toBe('high');
    expect(records[0].oracleSources).toContain('requirement');
    expect(records[0].oracleSources).toContain('existing_behavior');
    expect(records[0].oracleSources).toContain('independent_oracle');
  });

  it('flags tautological assertions as invalid independent oracles', () => {
    const record = validateAssertionAgainstOracles(
      makeCase({
        code: `import { expect, it } from 'vitest';\nit('bad', () => { expect(true).toBe(true); });`,
      }),
    );

    expect(record.isTautological).toBe(true);
    expect(record.isIndependent).toBe(false);
    expect(record.valid).toBe(false);
    expect(record.confidence).toBe('low');
    expect(record.warnings.join(' ')).toMatch(/tautological/i);
  });
});
