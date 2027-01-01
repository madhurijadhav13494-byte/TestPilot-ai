export interface RepairEvidenceItem {
  type: string;
  summary: string;
  detail?: string;
}

export interface IncorrectAssumption {
  kind: string;
  summary: string;
  detail: string;
  confidence: number;
}

export interface RepairDiagnosis {
  summary: string;
  errorType: string;
  rootCause: string;
  expectedValue: string | null;
  actualValue: string | null;
  filePath: string;
  lineNumber: number | null;
  sourceExcerpt: string | null;
  classification: 'bug' | 'broken_test' | 'environment';
  rationale: string;
  confidence: number;
  recommendedAction: string;
  sourceContextOrigin?: 'provided' | 'artifact' | 'knowledge_graph' | 'none';
}

export interface TestRepairResponse {
  id: string;
  repairId: string;
  repositoryId: string;
  executionId: string;
  approvalProposalId: string | null;
  rerunExecutionId: string | null;
  relevantTests: string[];
  testId: string;
  testName: string;
  filePath: string;
  lineNumber: number | null;
  classification: 'bug' | 'broken_test' | 'environment';
  confidence: number;
  status: 'proposed' | 'approved_pending_rerun' | 'rejected';
  mergeStatus: 'never_auto_merged' | 'review_required';
  autoMerge: false;
  diagnosis: RepairDiagnosis;
  evidence: RepairEvidenceItem[];
  incorrectAssumptions: IncorrectAssumption[];
  patchDiff: string;
  decisionNote: string | null;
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

export async function listRepositoryRepairs(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<TestRepairResponse[]> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/repairs`,
    { credentials: 'include', signal },
  );
  if (!res.ok) throw await parseError(res, 'Unable to load repair proposals.');
  const data = (await res.json()) as { repairs: TestRepairResponse[] };
  return Array.isArray(data.repairs) ? data.repairs : [];
}

export async function createTestRepair(
  executionId: string,
  testId: string,
  input?: {
    testName?: string;
    filePath?: string;
    errorMessage?: string;
    stackTrace?: string;
    logs?: string[];
    testContent?: string;
    sourceContent?: string;
  },
): Promise<TestRepairResponse> {
  const res = await fetch(
    `/api/v1/executions/${encodeURIComponent(executionId)}/failed-tests/${encodeURIComponent(testId)}/repair`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input ?? {}),
    },
  );
  if (!res.ok) throw await parseError(res, 'Unable to diagnose failed test.');
  return (await res.json()) as TestRepairResponse;
}

export async function approveRepair(
  repairId: string,
  note?: string,
  relevantTests?: string[],
): Promise<TestRepairResponse> {
  const payload: Record<string, unknown> = {};
  if (note) payload.note = note;
  if (relevantTests && relevantTests.length > 0) payload.relevantTests = relevantTests;
  const res = await fetch(
    `/api/v1/repairs/${encodeURIComponent(repairId)}/approve`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(payload),
    },
  );
  if (!res.ok) throw await parseError(res, 'Unable to approve repair.');
  return (await res.json()) as TestRepairResponse;
}

export async function rejectRepair(
  repairId: string,
  note?: string,
): Promise<TestRepairResponse> {
  const res = await fetch(
    `/api/v1/repairs/${encodeURIComponent(repairId)}/reject`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(note ? { note } : {}),
    },
  );
  if (!res.ok) throw await parseError(res, 'Unable to reject repair.');
  return (await res.json()) as TestRepairResponse;
}
