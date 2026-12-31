import type {
  IdentifiedEndpoint,
  IdentifiedModel,
  ParsedClass,
  ParsedFunction,
} from '../../analysis';
import type { GeneratedTestCase } from '../generation.types';

export type OracleSourceType =
  | 'requirement'
  | 'existing_behavior'
  | 'independent_oracle'
  | 'contract_schema'
  | 'analysis_context';

export interface OracleCheckDetail {
  source: OracleSourceType;
  passed: boolean;
  evidence: string;
  note?: string;
}

export interface AssertionBasisRecord {
  testId: string;
  category: string;
  targetSymbol: string;
  assertionBasis: string;
  oracleSources: OracleSourceType[];
  checks: OracleCheckDetail[];
  confidence: 'high' | 'medium' | 'low';
  isIndependent: boolean;
  isTautological: boolean;
  valid: boolean;
  warnings: string[];
}

export interface OracleValidationContext {
  requirements?: string[];
  functions?: ParsedFunction[];
  classes?: ParsedClass[];
  endpoints?: IdentifiedEndpoint[];
  models?: IdentifiedModel[];
}

const TAUTOLOGY_PATTERNS: readonly RegExp[] = [
  /\bexpect\s*\(\s*true\s*\)\s*\.toBe\s*\(\s*true\s*\)/i,
  /\bexpect\s*\(\s*false\s*\)\s*\.toBe\s*\(\s*false\s*\)/i,
  /\bexpect\s*\(\s*1\s*\)\s*\.toBe\s*\(\s*1\s*\)/i,
  /\bassert\s+True\b/,
  /\bassert\s+1\s*==\s*1\b/,
  /\bassertTrue\s*\(\s*true\s*\)/i,
];

function detectTautology(code: string): boolean {
  return TAUTOLOGY_PATTERNS.some((pattern) => pattern.test(code));
}

function hasDomainAssertion(code: string, targetSymbol: string, framework: string): boolean {
  const escapedSymbol = targetSymbol
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .split(/\s+/)
    .filter((token) => token.length >= 2);
  const referencesSymbol = escapedSymbol.some((token) => code.includes(token));

  const normalized = framework.toLowerCase();
  const hasRealMatcher =
    normalized === 'pytest'
      ? /\bassert\s+(?!True\b).+/.test(code)
      : normalized === 'go-test'
        ? /\bt\.(Error|Fatal|Errorf|Fatalf|FailNow)\b/.test(code)
        : normalized === 'junit'
          ? /\bassert(Equals|True|False|NotNull|Throws|That)\b/.test(code)
          : /\bexpect\s*\([^)]+\)\s*\.(toBe|toEqual|toContain|toBeLessThan|toBeGreaterThan|toHave|toMatch|toBeTruthy|toBeDefined|toBeVisible)/.test(
              code,
            );

  return hasRealMatcher && (referencesSymbol || code.includes('status') || code.includes('requiredColumns'));
}

export function validateAssertionAgainstOracles(
  testCase: GeneratedTestCase,
  context: OracleValidationContext = {},
): AssertionBasisRecord {
  const checks: OracleCheckDetail[] = [];
  const warnings: string[] = [];
  const oracleSources = new Set<OracleSourceType>();

  const isTautological = detectTautology(testCase.code);
  const hasIndependentAssertion = !isTautological && hasDomainAssertion(
    testCase.code,
    testCase.targetSymbol,
    testCase.framework,
  );

  // 1. Existing behavior oracle (matched against analyzed AST symbols/endpoints/models)
  const matchedFn = context.functions?.find((f) => testCase.targetSymbol.includes(f.name));
  const matchedClass = context.classes?.find((c) => testCase.targetSymbol.includes(c.name));
  const matchedEndpoint = context.endpoints?.find(
    (e) =>
      testCase.targetSymbol.includes(`${e.method} ${e.path}`) ||
      testCase.targetSymbol.includes(e.path),
  );
  const matchedModel = context.models?.find((m) => testCase.targetSymbol.includes(m.name));

  if (matchedEndpoint) {
    oracleSources.add('existing_behavior');
    oracleSources.add('contract_schema');
    checks.push({
      source: 'existing_behavior',
      passed: true,
      evidence: `${matchedEndpoint.framework} endpoint ${matchedEndpoint.method} ${matchedEndpoint.path} at ${matchedEndpoint.filePath}:${matchedEndpoint.line}`,
    });
    checks.push({
      source: 'contract_schema',
      passed: testCase.code.includes(matchedEndpoint.method) || testCase.code.includes(matchedEndpoint.path),
      evidence: `Contract check for ${matchedEndpoint.method} ${matchedEndpoint.path}`,
    });
  } else if (matchedModel) {
    oracleSources.add('existing_behavior');
    oracleSources.add('contract_schema');
    const checksColumn = matchedModel.fields.some((f) => testCase.code.includes(f));
    checks.push({
      source: 'existing_behavior',
      passed: true,
      evidence: `Data model ${matchedModel.name} (${matchedModel.kind}) at ${matchedModel.filePath}:${matchedModel.line}`,
    });
    checks.push({
      source: 'contract_schema',
      passed: matchedModel.fields.length === 0 || checksColumn,
      evidence: `Schema fields [${matchedModel.fields.join(', ')}]`,
      ...(checksColumn ? {} : { note: 'Test does not reference any concrete model column.' }),
    });
  } else if (matchedFn) {
    oracleSources.add('existing_behavior');
    checks.push({
      source: 'existing_behavior',
      passed: true,
      evidence: `Function ${matchedFn.name}(${matchedFn.params.join(', ')}) at ${matchedFn.filePath}:${matchedFn.lineStart} (complexity ${matchedFn.cyclomaticComplexity})`,
    });
  } else if (matchedClass) {
    oracleSources.add('existing_behavior');
    checks.push({
      source: 'existing_behavior',
      passed: true,
      evidence: `Class ${matchedClass.name} with methods [${matchedClass.methods.join(', ')}] at ${matchedClass.filePath}:${matchedClass.lineStart}`,
    });
  } else {
    oracleSources.add('analysis_context');
    checks.push({
      source: 'analysis_context',
      passed: testCase.assertionBasis.trim().length > 10,
      evidence: testCase.assertionBasis || 'General repository analysis context',
      note: 'No exact symbol match found; assertion derived from general context.',
    });
  }

  // 2. Requirements oracle (FR / acceptance criteria alignment)
  const requirements = context.requirements ?? [];
  if (requirements.length > 0) {
    const matchedReq = requirements.find((req) => {
      const tokens = req
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 4);
      const haystack = `${testCase.title} ${testCase.targetSymbol} ${testCase.assertionBasis}`.toLowerCase();
      return tokens.some((token) => haystack.includes(token));
    });
    if (matchedReq) {
      oracleSources.add('requirement');
      checks.push({
        source: 'requirement',
        passed: true,
        evidence: matchedReq.slice(0, 180),
      });
    } else {
      checks.push({
        source: 'requirement',
        passed: false,
        evidence: 'No explicit requirement matched test title or assertion basis.',
        note: 'Verify generated test covers an explicit requirement or acceptance criterion.',
      });
      warnings.push('Assertion is not explicitly mapped to a provided requirement.');
    }
  }

  // 3. Independent oracle check (rejects tautologies and weak assertions)
  oracleSources.add('independent_oracle');
  if (isTautological) {
    checks.push({
      source: 'independent_oracle',
      passed: false,
      evidence: 'Tautological assertion detected (e.g., expect(true).toBe(true) / assert True).',
      note: 'Replace with an independent behavioral or contract oracle.',
    });
    warnings.push('Tautological assertion detected; test lacks an independent oracle.');
  } else if (hasIndependentAssertion) {
    checks.push({
      source: 'independent_oracle',
      passed: true,
      evidence: `Non-tautological ${testCase.framework} assertion references ${testCase.targetSymbol}.`,
    });
  } else {
    checks.push({
      source: 'independent_oracle',
      passed: false,
      evidence: 'Assertion does not reference target symbol or concrete contract expectation.',
    });
    warnings.push('Assertion appears weak or disconnected from the target symbol.');
  }

  const allPassed = checks.every((c) => c.passed);
  const confidence: 'high' | 'medium' | 'low' = isTautological
    ? 'low'
    : allPassed && (oracleSources.has('existing_behavior') || oracleSources.has('requirement'))
      ? 'high'
      : hasIndependentAssertion
        ? 'medium'
        : 'low';

  return {
    testId: testCase.id,
    category: testCase.category,
    targetSymbol: testCase.targetSymbol,
    assertionBasis: testCase.assertionBasis,
    oracleSources: Array.from(oracleSources),
    checks,
    confidence,
    isIndependent: hasIndependentAssertion,
    isTautological,
    valid: !isTautological && hasIndependentAssertion,
    warnings,
  };
}

export function validateBatchAssertions(
  tests: GeneratedTestCase[],
  context: OracleValidationContext = {},
): AssertionBasisRecord[] {
  return tests.map((tc) => validateAssertionAgainstOracles(tc, context));
}
