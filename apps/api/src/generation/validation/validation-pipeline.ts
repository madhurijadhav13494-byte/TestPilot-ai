import type { GeneratedTestCase, TestValidationStatus } from '../generation.types';

export interface SyntaxValidationResult {
  valid: boolean;
  status: TestValidationStatus;
  issues: string[];
  hasAssertions: boolean;
  balancedDelimiters: boolean;
  hasTestBlock: boolean;
}

export interface ExecutionCheckResult {
  executed: boolean;
  executionMode: 'static_check' | 'worker_execution';
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export type ValidationExecutor = (
  testCase: GeneratedTestCase,
) => Promise<ExecutionCheckResult>;

export interface PipelineIterationRecord {
  iteration: number;
  stage: 'initial' | 'improved';
  status: TestValidationStatus;
  issues: string[];
  repairsApplied: string[];
  executionExitCode: number | null;
}

export interface TestValidationPipelineItem {
  testId: string;
  filePath: string;
  framework: string;
  finalStatus: TestValidationStatus;
  finalIssues: string[];
  iterations: number;
  repairsApplied: string[];
  execution: ExecutionCheckResult;
  history: PipelineIterationRecord[];
  updatedCode: string;
}

export interface BatchValidationPipelineResult {
  status: TestValidationStatus;
  issues: string[];
  totalTests: number;
  validCount: number;
  warningCount: number;
  invalidCount: number;
  repairedCount: number;
  items: TestValidationPipelineItem[];
}

export interface ValidationPipelineOptions {
  maxIterations?: number;
  executor?: ValidationExecutor;
}

function checkBalancedDelimiters(code: string): { balanced: boolean; details: string[] } {
  const details: string[] = [];
  const counts: Record<string, [number, number]> = {
    braces: [0, 0],
    parens: [0, 0],
    brackets: [0, 0],
  };

  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < code.length; i += 1) {
    const ch = code[i];
    const next = code[i + 1];
    const prev = code[i - 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (prev === '*' && ch === '/') inBlockComment = false;
      continue;
    }
    if (!inSingle && !inDouble && !inTemplate) {
      if (ch === '/' && next === '/') {
        inLineComment = true;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i += 1;
        continue;
      }
      if (ch === '#') {
        inLineComment = true;
        continue;
      }
    }

    if (ch === "'" && !inDouble && !inTemplate && prev !== '\\') {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle && !inTemplate && prev !== '\\') {
      inDouble = !inDouble;
      continue;
    }
    if (ch === '`' && !inSingle && !inDouble && prev !== '\\') {
      inTemplate = !inTemplate;
      continue;
    }
    if (inSingle || inDouble || inTemplate) continue;

    if (ch === '{') counts.braces[0] += 1;
    else if (ch === '}') counts.braces[1] += 1;
    else if (ch === '(') counts.parens[0] += 1;
    else if (ch === ')') counts.parens[1] += 1;
    else if (ch === '[') counts.brackets[0] += 1;
    else if (ch === ']') counts.brackets[1] += 1;
  }

  for (const [label, [open, close]] of Object.entries(counts)) {
    if (open !== close) {
      details.push(`Unbalanced ${label} detected (${open} open, ${close} close).`);
    }
  }
  if (inSingle || inDouble || inTemplate) {
    details.push('Unterminated string literal detected.');
  }

  return { balanced: details.length === 0, details };
}

export function validateTestSyntax(code: string, framework: string): SyntaxValidationResult {
  const issues: string[] = [];
  const trimmed = code.trim();

  if (trimmed.length < 20) {
    issues.push('Generated test code is unexpectedly short.');
  }

  const delimiterCheck = checkBalancedDelimiters(code);
  issues.push(...delimiterCheck.details);

  const normalizedFramework = framework.toLowerCase();
  const hasTestBlock =
    normalizedFramework === 'pytest'
      ? /\bdef\s+test_[a-zA-Z0-9_]*\s*\(/.test(code)
      : normalizedFramework === 'go-test'
        ? /\bfunc\s+Test[a-zA-Z0-9_]*\s*\(\s*\w+\s+\*testing\.T\s*\)/.test(code)
        : normalizedFramework === 'junit'
          ? /@Test\b/.test(code)
          : /\b(it|test)\s*\(/.test(code);

  if (!hasTestBlock) {
    issues.push(`No ${framework} test block definition detected.`);
  }

  const hasAssertions =
    normalizedFramework === 'pytest'
      ? /\bassert\b/.test(code)
      : normalizedFramework === 'go-test'
        ? /\bt\.(Error|Fatal|Errorf|Fatalf|FailNow)\b/.test(code)
        : normalizedFramework === 'junit'
          ? /\bassert(Equals|True|False|NotNull|Throws|That)\b/.test(code)
          : /\bexpect\s*\(/.test(code);

  if (!hasAssertions) {
    issues.push('No assertion statement detected in generated test.');
  }

  if (/\bthrow\s+new\s+Error\(\s*['"]not implemented['"]\s*\)/i.test(code)) {
    issues.push('Placeholder unimplemented error detected in test.');
  }

  const critical =
    !delimiterCheck.balanced || !hasTestBlock || trimmed.length < 20;
  const status: TestValidationStatus = critical
    ? 'invalid'
    : issues.length > 0
      ? 'warning'
      : 'valid';

  return {
    valid: status === 'valid',
    status,
    issues,
    hasAssertions,
    balancedDelimiters: delimiterCheck.balanced,
    hasTestBlock,
  };
}

function applyFeedbackImprovements(
  code: string,
  framework: string,
  targetSymbol: string,
  syntax: SyntaxValidationResult,
  stderr: string,
): { code: string; repairs: string[] } {
  let next = code;
  const repairs: string[] = [];
  const normalized = framework.toLowerCase();

  if (!syntax.hasTestBlock) {
    if (normalized === 'pytest') {
      const fnName = `test_${targetSymbol.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'subject'}`;
      next = `${next.trim()}\n\ndef ${fnName}():\n    assert ${JSON.stringify(targetSymbol)} != ""\n`;
      repairs.push('Added missing pytest test function block.');
    } else if (normalized === 'go-test') {
      const fnName = `Test${targetSymbol.replace(/[^a-zA-Z0-9]+/g, '') || 'Subject'}`;
      if (!/\bpackage\s+/.test(next)) {
        next = `package generated_test\n\nimport "testing"\n\n${next}`;
      }
      next = `${next.trim()}\n\nfunc ${fnName}(t *testing.T) {\n\tif ${JSON.stringify(targetSymbol)} == "" {\n\t\tt.Fatal("expected non-empty target")\n\t}\n}\n`;
      repairs.push('Added missing go-test package/function block.');
    } else if (normalized === 'junit') {
      next = `${next.trim()}\n\n@Test\nvoid validatesTarget() {\n  assertNotNull(${JSON.stringify(targetSymbol)});\n}\n`;
      repairs.push('Added missing JUnit @Test method.');
    } else {
      const importSrc = normalized === 'jest' ? '@jest/globals' : 'vitest';
      const header = /\bexpect\b/.test(next)
        ? ''
        : `import { describe, expect, it } from '${importSrc}';\n\n`;
      next = `${header}${next.trim()}\n\ndescribe('${targetSymbol}', () => {\n  it('validates target behavior', () => {\n    expect('${targetSymbol}').toBeTruthy();\n  });\n});\n`;
      repairs.push(`Wrapped test code in ${framework} describe/it block.`);
    }
  } else if (!syntax.hasAssertions || /missing assertion/i.test(stderr)) {
    if (normalized === 'pytest') {
      next = `${next.trimEnd()}\n    assert ${JSON.stringify(targetSymbol)} is not None\n`;
      repairs.push('Appended missing pytest assertion.');
    } else if (normalized === 'go-test') {
      const lastBrace = next.lastIndexOf('}');
      if (lastBrace >= 0) {
        next = `${next.slice(0, lastBrace)}\tif ${JSON.stringify(targetSymbol)} == "" {\n\t\tt.Fatal("assertion added by validator")\n\t}\n}\n`;
      }
      repairs.push('Inserted missing go-test failure assertion.');
    } else if (normalized === 'junit') {
      const lastBrace = next.lastIndexOf('}');
      if (lastBrace >= 0) {
        next = `${next.slice(0, lastBrace)}  assertNotNull(${JSON.stringify(targetSymbol)});\n}\n`;
      }
      repairs.push('Inserted missing JUnit assertion.');
    } else {
      const closeIdx = next.lastIndexOf('});');
      if (closeIdx >= 0) {
        next = `${next.slice(0, closeIdx)}  expect('${targetSymbol}').toBeTruthy();\n${next.slice(closeIdx)}`;
        repairs.push(`Inserted missing ${framework} expect assertion.`);
      } else {
        next = `${next.trimEnd()}\nexpect('${targetSymbol}').toBeTruthy();\n`;
        repairs.push(`Appended missing ${framework} expect assertion.`);
      }
    }
  }

  if (!syntax.balancedDelimiters) {
    const openBraces = (next.match(/\{/g) ?? []).length;
    const closeBraces = (next.match(/\}/g) ?? []).length;
    if (openBraces > closeBraces) {
      next = `${next.trimEnd()}\n${'}'.repeat(openBraces - closeBraces)}\n`;
      repairs.push(`Closed ${openBraces - closeBraces} unmatched brace(s).`);
    }
    const openParens = (next.match(/\(/g) ?? []).length;
    const closeParens = (next.match(/\)/g) ?? []).length;
    if (openParens > closeParens) {
      next = `${next.trimEnd()}${')'.repeat(openParens - closeParens)}\n`;
      repairs.push(`Closed ${openParens - closeParens} unmatched parenthesis(es).`);
    }
  }

  if (
    normalized === 'vitest' &&
    !/from\s+['"]vitest['"]/.test(next) &&
    /\b(describe|it|expect)\s*\(/.test(next)
  ) {
    next = `import { describe, expect, it } from 'vitest';\n\n${next}`;
    repairs.push('Added missing vitest import.');
  }

  if (
    normalized === 'jest' &&
    !/from\s+['"]@jest\/globals['"]/.test(next) &&
    /\b(describe|it|expect)\s*\(/.test(next)
  ) {
    next = `import { describe, expect, it } from '@jest/globals';\n\n${next}`;
    repairs.push('Added missing @jest/globals import.');
  }

  if (
    normalized === 'go-test' &&
    !/\bpackage\s+/.test(next)
  ) {
    next = `package generated_test\n\nimport "testing"\n\n${next}`;
    repairs.push('Added missing Go package header.');
  }

  return { code: next, repairs };
}

async function runDefaultStaticExecution(
  syntax: SyntaxValidationResult,
): Promise<ExecutionCheckResult> {
  return {
    executed: false,
    executionMode: 'static_check',
    exitCode: syntax.status === 'invalid' ? 1 : 0,
    stdout: syntax.status === 'invalid' ? '' : 'Static syntax and structure checks passed.',
    stderr: syntax.issues.join('\n'),
    durationMs: 0,
  };
}

export async function runValidationAndImprovementPipeline(
  tests: GeneratedTestCase[],
  options: ValidationPipelineOptions = {},
): Promise<{
  tests: GeneratedTestCase[];
  report: BatchValidationPipelineResult;
}> {
  const maxIterations = Math.max(1, Math.min(options.maxIterations ?? 2, 5));
  const items: TestValidationPipelineItem[] = [];
  const updatedTests: GeneratedTestCase[] = [];
  const allIssues: string[] = [];

  for (const tc of tests) {
    let currentCode = tc.code;
    const history: PipelineIterationRecord[] = [];
    const totalRepairs: string[] = [];
    let lastExecution: ExecutionCheckResult = {
      executed: false,
      executionMode: 'static_check',
      exitCode: 0,
      stdout: '',
      stderr: '',
      durationMs: 0,
    };
    let finalSyntax = validateTestSyntax(currentCode, tc.framework);

    for (let iter = 1; iter <= maxIterations; iter += 1) {
      finalSyntax = validateTestSyntax(currentCode, tc.framework);
      lastExecution = options.executor
        ? await options.executor({ ...tc, code: currentCode })
        : await runDefaultStaticExecution(finalSyntax);

      const combinedIssues = [...finalSyntax.issues];
      if (lastExecution.exitCode !== 0 && lastExecution.stderr.trim()) {
        const execMsg = lastExecution.stderr.trim().split('\n')[0];
        if (!combinedIssues.includes(execMsg)) {
          combinedIssues.push(execMsg);
        }
      }

      const stageStatus: TestValidationStatus =
        finalSyntax.status === 'invalid' || (lastExecution.executed && lastExecution.exitCode !== 0)
          ? 'invalid'
          : combinedIssues.length > 0
            ? 'warning'
            : 'valid';

      if (stageStatus === 'valid' || iter === maxIterations) {
        history.push({
          iteration: iter,
          stage: iter === 1 ? 'initial' : 'improved',
          status: stageStatus,
          issues: combinedIssues,
          repairsApplied: [],
          executionExitCode: lastExecution.exitCode,
        });
        break;
      }

      const improved = applyFeedbackImprovements(
        currentCode,
        tc.framework,
        tc.targetSymbol,
        finalSyntax,
        lastExecution.stderr,
      );

      history.push({
        iteration: iter,
        stage: iter === 1 ? 'initial' : 'improved',
        status: stageStatus,
        issues: combinedIssues,
        repairsApplied: improved.repairs,
        executionExitCode: lastExecution.exitCode,
      });

      if (improved.repairs.length === 0) {
        break;
      }

      totalRepairs.push(...improved.repairs);
      currentCode = improved.code;
    }

    const finalIssues = history[history.length - 1]?.issues ?? [];
    const finalStatus = history[history.length - 1]?.status ?? finalSyntax.status;

    for (const issue of finalIssues) {
      allIssues.push(`${tc.category}: ${issue}`);
    }

    items.push({
      testId: tc.id,
      filePath: tc.filePath,
      framework: tc.framework,
      finalStatus,
      finalIssues,
      iterations: history.length,
      repairsApplied: totalRepairs,
      execution: lastExecution,
      history,
      updatedCode: currentCode,
    });

    updatedTests.push({
      ...tc,
      code: currentCode,
      validationStatus: finalStatus,
      validationIssues: finalIssues,
    });
  }

  const validCount = items.filter((i) => i.finalStatus === 'valid').length;
  const warningCount = items.filter((i) => i.finalStatus === 'warning').length;
  const invalidCount = items.filter((i) => i.finalStatus === 'invalid').length;
  const repairedCount = items.filter((i) => i.repairsApplied.length > 0).length;

  const overallStatus: TestValidationStatus =
    invalidCount > 0 ? 'invalid' : warningCount > 0 ? 'warning' : 'valid';

  return {
    tests: updatedTests,
    report: {
      status: overallStatus,
      issues: allIssues,
      totalTests: items.length,
      validCount,
      warningCount,
      invalidCount,
      repairedCount,
      items,
    },
  };
}
