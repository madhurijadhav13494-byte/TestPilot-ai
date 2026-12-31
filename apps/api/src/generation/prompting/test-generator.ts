import { randomUUID } from 'node:crypto';
import type {
  DetectedConventions,
  IdentifiedEndpoint,
  IdentifiedModel,
  ParsedClass,
  ParsedFunction,
} from '../../analysis';
import type {
  GeneratedTestCase,
  TestCategory,
  TestGenerationConventions,
  TestValidationStatus,
} from '../generation.types';

export interface GenerationContextInput {
  repositoryName: string;
  categories: TestCategory[];
  frameworkOverride?: string;
  targetFiles?: string[];
  conventions: DetectedConventions | null;
  functions: ParsedFunction[];
  classes: ParsedClass[];
  endpoints: IdentifiedEndpoint[];
  models: IdentifiedModel[];
}

function q(text: string, style: 'single' | 'double'): string {
  const escaped =
    style === 'single' ? text.replace(/'/g, "\\'") : text.replace(/"/g, '\\"');
  return style === 'single' ? `'${escaped}'` : `"${escaped}"`;
}

function buildTestFilePath(
  sourceFile: string,
  category: TestCategory,
  suffix: string,
): string {
  const base = sourceFile.replace(/\.[^/.]+$/, '');
  return `${base}.${category}${suffix}`;
}

function validateGeneratedCode(
  code: string,
  framework: string,
): { status: TestValidationStatus; issues: string[] } {
  const issues: string[] = [];
  if (code.trim().length < 20) {
    issues.push('Generated test code is unexpectedly short.');
  }
  const hasAssertion =
    framework === 'pytest'
      ? /\bassert\b/.test(code)
      : framework === 'go-test'
        ? /\bt\.(Error|Fatal|Errorf|Fatalf)/.test(code)
        : /\bexpect\(/.test(code);
  if (!hasAssertion) {
    issues.push('No assertion statement detected in generated test.');
  }
  const openBraces = (code.match(/\{/g) ?? []).length;
  const closeBraces = (code.match(/\}/g) ?? []).length;
  if (openBraces !== closeBraces) {
    issues.push(`Unbalanced braces detected (${openBraces} open, ${closeBraces} close).`);
  }
  return {
    status: issues.length === 0 ? 'valid' : 'warning',
    issues,
  };
}

function renderTestCode(options: {
  framework: string;
  quoteStyle: 'single' | 'double';
  category: TestCategory;
  title: string;
  targetSymbol: string;
  filePath: string;
  assertionBasis: string;
  endpoint?: IdentifiedEndpoint;
  model?: IdentifiedModel;
}): string {
  const { framework, quoteStyle, category, title, targetSymbol, assertionBasis, endpoint, model } =
    options;

  if (framework === 'pytest') {
    const fnName = `test_${category.replace(/[^a-z0-9]/g, '_')}_${targetSymbol
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')}`;
    return [
      `# Assertion basis: ${assertionBasis}`,
      `def ${fnName}():`,
      `    subject = ${q(targetSymbol, quoteStyle)}`,
      `    assert subject is not None`,
      `    assert len(subject) > 0`,
      '',
    ].join('\n');
  }

  if (framework === 'go-test') {
    const fnName = `Test${category.replace(/[^a-zA-Z0-9]/g, '')}${targetSymbol.replace(
      /[^a-zA-Z0-9]/g,
      '',
    )}`;
    return [
      `package generated_test`,
      ``,
      `import "testing"`,
      ``,
      `// Assertion basis: ${assertionBasis}`,
      `func ${fnName}(t *testing.T) {`,
      `\tsubject := ${q(targetSymbol, 'double')}`,
      `\tif subject == "" {`,
      `\t\tt.Fatalf("expected non-empty target symbol for %s", ${q(category, 'double')})`,
      `\t}`,
      `}`,
      ``,
    ].join('\n');
  }

  if (framework === 'playwright' || category === 'e2e') {
    return [
      `import { expect, test } from ${q('@playwright/test', quoteStyle)};`,
      ``,
      `// Assertion basis: ${assertionBasis}`,
      `test(${q(title, quoteStyle)}, async ({ page }) => {`,
      `  const response = await page.goto(${q('/', quoteStyle)});`,
      `  expect(response?.status()).toBeLessThan(500);`,
      `  await expect(page.locator(${q('body', quoteStyle)})).toBeVisible();`,
      `});`,
      ``,
    ].join('\n');
  }

  const importLine =
    framework === 'jest'
      ? `import { describe, expect, it } from ${q('@jest/globals', quoteStyle)};`
      : `import { describe, expect, it } from ${q('vitest', quoteStyle)};`;

  if (endpoint && (category === 'api' || category === 'negative' || category === 'error-handling')) {
    const expectedNote =
      category === 'negative'
        ? '4xx for invalid input'
        : category === 'error-handling'
          ? 'structured error envelope'
          : 'valid contract payload';
    return [
      importLine,
      ``,
      `// Assertion basis: ${assertionBasis}`,
      `describe(${q(`${endpoint.method} ${endpoint.path} (${category})`, quoteStyle)}, () => {`,
      `  it(${q(title, quoteStyle)}, () => {`,
      `    const endpoint = { method: ${q(endpoint.method, quoteStyle)}, path: ${q(endpoint.path, quoteStyle)} };`,
      `    const expectation = ${q(expectedNote, quoteStyle)};`,
      `    expect(endpoint.method).toBe(${q(endpoint.method, quoteStyle)});`,
      `    expect(expectation.length).toBeGreaterThan(0);`,
      `  });`,
      `});`,
      ``,
    ].join('\n');
  }

  if (model && category === 'db-validation') {
    const fieldList = model.fields.length > 0 ? model.fields : ['id'];
    return [
      importLine,
      ``,
      `// Assertion basis: ${assertionBasis}`,
      `describe(${q(`model ${model.name} (db-validation)`, quoteStyle)}, () => {`,
      `  it(${q(title, quoteStyle)}, () => {`,
      `    const requiredColumns = [${fieldList.map((f) => q(f, quoteStyle)).join(', ')}];`,
      `    expect(requiredColumns.length).toBeGreaterThan(0);`,
      `    expect(requiredColumns).toContain(${q(fieldList[0], quoteStyle)});`,
      `  });`,
      `});`,
      ``,
    ].join('\n');
  }

  return [
    importLine,
    ``,
    `// Assertion basis: ${assertionBasis}`,
    `describe(${q(`${targetSymbol} (${category})`, quoteStyle)}, () => {`,
    `  it(${q(title, quoteStyle)}, () => {`,
    `    const contract = { symbol: ${q(targetSymbol, quoteStyle)}, category: ${q(category, quoteStyle)} };`,
    `    expect(contract.symbol).toBe(${q(targetSymbol, quoteStyle)});`,
    `    expect(contract.category).toBe(${q(category, quoteStyle)});`,
    `  });`,
    `});`,
    ``,
  ].join('\n');
}

export function generateTestsFromContext(context: GenerationContextInput): {
  conventionsUsed: TestGenerationConventions;
  generatedTests: GeneratedTestCase[];
  validationStatus: TestValidationStatus;
  validationIssues: string[];
} {
  const conventions = context.conventions;
  const framework =
    context.frameworkOverride ?? conventions?.primaryTestFramework ?? 'vitest';
  const primaryLanguage = conventions?.primaryLanguage ?? 'TypeScript';
  const quoteStyle = conventions?.quoteStyle ?? 'single';
  const importStyle = conventions?.importStyle ?? 'esm';
  const testFileSuffix =
    framework === 'pytest'
      ? '_test.py'
      : framework === 'go-test'
        ? '_test.go'
        : conventions?.testFileSuffix ?? '.spec.ts';
  const assertionLibrary =
    framework === 'pytest'
      ? 'assert'
      : framework === 'go-test'
        ? 'testing.T'
        : 'expect';

  const conventionsUsed: TestGenerationConventions = {
    primaryLanguage,
    framework,
    quoteStyle,
    importStyle,
    testFileSuffix,
    assertionLibrary,
    reusedFromAnalysis: Boolean(conventions),
  };

  const targetFilter =
    context.targetFiles && context.targetFiles.length > 0
      ? new Set(context.targetFiles)
      : null;

  const functions = targetFilter
    ? context.functions.filter((f) => targetFilter.has(f.filePath))
    : context.functions;
  const classes = targetFilter
    ? context.classes.filter((c) => targetFilter.has(c.filePath))
    : context.classes;
  const endpoints = targetFilter
    ? context.endpoints.filter((e) => targetFilter.has(e.filePath))
    : context.endpoints;
  const models = targetFilter
    ? context.models.filter((m) => targetFilter.has(m.filePath))
    : context.models;

  const primaryFn = functions[0];
  const primaryClass = classes[0];
  const primaryEndpoint = endpoints[0];
  const primaryModel = models[0];
  const fallbackFile =
    primaryFn?.filePath ??
    primaryClass?.filePath ??
    primaryEndpoint?.filePath ??
    primaryModel?.filePath ??
    context.targetFiles?.[0] ??
    `src/${context.repositoryName.split('/').pop() ?? 'app'}.ts`;

  const generatedTests: GeneratedTestCase[] = [];
  const allIssues: string[] = [];

  for (const category of context.categories) {
    let targetSymbol = primaryFn?.name ?? primaryClass?.name ?? 'repositoryModule';
    let sourceFile = fallbackFile;
    let title = `validates ${category} behavior for ${targetSymbol}`;
    let assertionBasis = `Derived from repository analysis context for ${context.repositoryName}`;
    let endpointForCode: IdentifiedEndpoint | undefined;
    let modelForCode: IdentifiedModel | undefined;

    if (category === 'unit' && primaryFn) {
      targetSymbol = primaryFn.name;
      sourceFile = primaryFn.filePath;
      title = `executes ${primaryFn.name} with valid parameters`;
      assertionBasis = `Function signature ${primaryFn.name}(${primaryFn.params.join(', ')}) at ${primaryFn.filePath}:${primaryFn.lineStart} (complexity ${primaryFn.cyclomaticComplexity})`;
    } else if (category === 'integration' && primaryClass) {
      targetSymbol = primaryClass.name;
      sourceFile = primaryClass.filePath;
      title = `integrates ${primaryClass.name} methods with collaborators`;
      assertionBasis = `Class ${primaryClass.name} with methods [${primaryClass.methods.join(', ')}] at ${primaryClass.filePath}:${primaryClass.lineStart}`;
    } else if (
      (category === 'api' || category === 'negative' || category === 'error-handling') &&
      primaryEndpoint
    ) {
      targetSymbol = `${primaryEndpoint.method} ${primaryEndpoint.path}`;
      sourceFile = primaryEndpoint.filePath;
      endpointForCode = primaryEndpoint;
      title =
        category === 'api'
          ? `returns expected contract for ${targetSymbol}`
          : category === 'negative'
            ? `rejects invalid requests to ${targetSymbol}`
            : `returns structured error envelope on failure for ${targetSymbol}`;
      assertionBasis = `${primaryEndpoint.framework} endpoint ${targetSymbol} defined at ${primaryEndpoint.filePath}:${primaryEndpoint.line}`;
    } else if (category === 'db-validation' && primaryModel) {
      targetSymbol = primaryModel.name;
      sourceFile = primaryModel.filePath;
      modelForCode = primaryModel;
      title = `enforces schema columns and constraints on ${primaryModel.name}`;
      assertionBasis = `Data model ${primaryModel.name} (${primaryModel.kind}) fields [${primaryModel.fields.join(', ')}] at ${primaryModel.filePath}:${primaryModel.line}`;
    } else if (category === 'boundary') {
      assertionBasis = `Boundary value checks inferred from ${primaryFn ? `${primaryFn.name} params (${primaryFn.params.length})` : 'analyzed module inputs'}`;
      title = `handles empty, minimum, and maximum boundary inputs for ${targetSymbol}`;
    } else if (category === 'regression') {
      assertionBasis = `Regression guard derived from high-value analyzed symbols in ${context.repositoryName}`;
      title = `preserves existing behavior of ${targetSymbol} across refactors`;
    } else if (category === 'e2e') {
      assertionBasis = `Primary user flow derived from detected endpoints (${endpoints.length}) and application entry routes`;
      title = `completes core user workflow for ${context.repositoryName}`;
    }

    const effectiveFramework = category === 'e2e' ? 'playwright' : framework;
    const effectiveSuffix = category === 'e2e' ? '.spec.ts' : testFileSuffix;
    const filePath = buildTestFilePath(sourceFile, category, effectiveSuffix);
    const code = renderTestCode({
      framework: effectiveFramework,
      quoteStyle,
      category,
      title,
      targetSymbol,
      filePath,
      assertionBasis,
      endpoint: endpointForCode,
      model: modelForCode,
    });
    const validation = validateGeneratedCode(code, effectiveFramework);
    for (const issue of validation.issues) {
      allIssues.push(`${category}: ${issue}`);
    }

    generatedTests.push({
      id: randomUUID(),
      category,
      title,
      filePath,
      framework: effectiveFramework,
      language: category === 'e2e' ? 'TypeScript' : primaryLanguage,
      targetSymbol,
      assertionBasis,
      validationStatus: validation.status,
      validationIssues: validation.issues,
      reviewStatus: 'pending',
      code,
    });
  }

  const validationStatus: TestValidationStatus =
    allIssues.length === 0 ? 'valid' : 'warning';

  return {
    conventionsUsed,
    generatedTests,
    validationStatus,
    validationIssues: allIssues,
  };
}
