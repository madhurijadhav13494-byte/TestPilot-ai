export const ALL_TEST_CATEGORIES = [
  'unit',
  'integration',
  'api',
  'e2e',
  'regression',
  'boundary',
  'negative',
  'error-handling',
  'db-validation',
] as const;

export type TestCategory = (typeof ALL_TEST_CATEGORIES)[number];

export interface GeneratedTestCase {
  id: string;
  category: TestCategory;
  title: string;
  filePath: string;
  framework: string;
  language: string;
  targetSymbol: string;
  assertionBasis: string;
  validationStatus: 'valid' | 'warning' | 'invalid';
  validationIssues: string[];
  reviewStatus: 'pending' | 'approved' | 'rejected';
  code: string;
}

export interface TestGenerationConventions {
  primaryLanguage: string;
  framework: string;
  quoteStyle: 'single' | 'double';
  importStyle: string;
  testFileSuffix: string;
  assertionLibrary: string;
  reusedFromAnalysis: boolean;
}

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

export interface TestGenerationResponse {
  id: string;
  generationId: string;
  organizationId: string;
  repositoryId: string;
  analysisId: string | null;
  categories: TestCategory[];
  framework: string;
  language: string;
  status: 'generated' | 'validated' | 'approved' | 'rejected';
  validationStatus: 'valid' | 'warning' | 'invalid';
  validationIssues: string[];
  assertionBasisRecords?: AssertionBasisRecord[];
  conventionsUsed: TestGenerationConventions;
  generatedTests: GeneratedTestCase[];
  createdAt: string;
}

async function parseError(res: Response, fallback: string): Promise<Error> {
  try {
    const body = (await res.json()) as { message?: string | string[] };
    const message = Array.isArray(body.message)
      ? (body.message[0] ?? fallback)
      : typeof body.message === 'string' && body.message.trim().length > 0
        ? body.message
        : fallback;
    return new Error(message);
  } catch {
    return new Error(fallback);
  }
}

export async function createTestGeneration(
  repositoryId: string,
  input: {
    categories: TestCategory[];
    framework?: string;
    analysisId?: string;
    requirements?: string[];
  },
): Promise<TestGenerationResponse> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/test-generations`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to generate tests.');
  }
  return (await res.json()) as TestGenerationResponse;
}

export async function listTestGenerations(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<TestGenerationResponse[]> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/test-generations`,
    {
      credentials: 'include',
      signal,
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to load generated tests.');
  }
  const data = (await res.json()) as { generations: TestGenerationResponse[] };
  return Array.isArray(data.generations) ? data.generations : [];
}

export async function reviewTestGeneration(
  repositoryId: string,
  generationId: string,
  input: { status: 'approved' | 'rejected'; testId?: string },
): Promise<TestGenerationResponse> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/test-generations/${encodeURIComponent(generationId)}/review`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to submit review decision.');
  }
  return (await res.json()) as TestGenerationResponse;
}

export async function saveApprovedTests(
  repositoryId: string,
  generationId: string,
): Promise<{
  generationId: string;
  repositoryId: string;
  savedCount: number;
  skippedUnapprovedCount: number;
}> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/test-generations/${encodeURIComponent(generationId)}/save-approved`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({}),
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to save approved tests.');
  }
  return (await res.json()) as {
    generationId: string;
    repositoryId: string;
    savedCount: number;
    skippedUnapprovedCount: number;
  };
}
