import type {
  PrioritizationInput,
  PrioritizationResult,
  PrioritizedTest,
  TestPriorityTier,
} from './prioritize.types';

const DOMAIN_AFFINITY_MAP: ReadonlyArray<{
  domain: string;
  triggers: readonly string[];
  relatedKeywords: readonly string[];
}> = [
  {
    domain: 'auth',
    triggers: ['auth', 'login', 'logout', 'password', 'jwt', 'token', 'session', 'oauth', 'rbac'],
    relatedKeywords: [
      'auth',
      'login',
      'password',
      'jwt',
      'token',
      'permissions',
      'permission',
      'rbac',
      'session',
      'api',
    ],
  },
  {
    domain: 'billing',
    triggers: ['billing', 'subscription', 'payment', 'invoice', 'stripe', 'plan'],
    relatedKeywords: ['billing', 'subscription', 'payment', 'invoice', 'quota', 'webhook', 'api'],
  },
  {
    domain: 'database',
    triggers: ['migration', 'schema', 'repository', 'db', 'sql', 'model', 'entity'],
    relatedKeywords: ['db', 'database', 'migration', 'schema', 'validation', 'integration', 'api'],
  },
  {
    domain: 'api',
    triggers: ['controller', 'route', 'router', 'endpoint', 'handler', 'openapi', 'swagger'],
    relatedKeywords: ['api', 'endpoint', 'schema', 'status', 'auth', 'error', 'integration'],
  },
  {
    domain: 'execution',
    triggers: ['worker', 'docker', 'execution', 'orchestrator', 'adapter', 'artifact'],
    relatedKeywords: ['execution', 'worker', 'docker', 'adapter', 'artifact', 'timeout', 'log'],
  },
  {
    domain: 'github',
    triggers: ['github', 'webhook', 'pr', 'check', 'installation', 'sync', 'diff'],
    relatedKeywords: ['github', 'webhook', 'signature', 'pr', 'check', 'sync', 'compare', 'api'],
  },
];

const STOP_WORDS = new Set([
  'src',
  'app',
  'apps',
  'api',
  'lib',
  'index',
  'main',
  'test',
  'tests',
  'spec',
  'ts',
  'tsx',
  'js',
  'jsx',
  'py',
  'go',
  'java',
  'service',
  'module',
  'controller',
  'types',
  'schemas',
  'util',
  'utils',
  'common',
]);

function tokenize(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2);
}

function scoreToTier(score: number): TestPriorityTier {
  if (score >= 80) return 'critical';
  if (score >= 50) return 'high';
  if (score >= 25) return 'medium';
  return 'low';
}

function stripTestSuffix(filePath: string): string {
  return filePath
    .toLowerCase()
    .replace(/\.(spec|test)\.[a-z0-9]+$/i, '')
    .replace(/_test\.[a-z0-9]+$/i, '')
    .replace(/\/test_([^/]+)\.[a-z0-9]+$/i, '/$1')
    .replace(/\.[a-z0-9]+$/i, '');
}

export function prioritizeImpactedTests(input: PrioritizationInput): PrioritizationResult {
  const changedFiles = input.changedFiles.map((f) => f.trim()).filter((f) => f.length > 0);
  const impactedFiles = (input.impactedFiles ?? []).map((f) => f.trim()).filter((f) => f.length > 0);
  const impactedSymbols = (input.impactedSymbols ?? []).map((s) => s.trim()).filter((s) => s.length > 0);
  const impactedEndpoints = (input.impactedEndpoints ?? [])
    .map((e) => e.trim())
    .filter((e) => e.length > 0);

  const allChangedPaths = Array.from(new Set([...changedFiles, ...impactedFiles]));
  const rawTokens = new Set<string>();
  for (const path of allChangedPaths) {
    for (const token of tokenize(path)) {
      if (!STOP_WORDS.has(token)) rawTokens.add(token);
    }
  }
  for (const sym of impactedSymbols) {
    for (const token of tokenize(sym)) {
      if (!STOP_WORDS.has(token)) rawTokens.add(token);
    }
  }
  for (const ep of impactedEndpoints) {
    for (const token of tokenize(ep)) {
      if (!STOP_WORDS.has(token)) rawTokens.add(token);
    }
  }

  const detectedDomains = new Set<string>();
  const expandedKeywords = new Set<string>(rawTokens);

  const combinedChangedText = allChangedPaths.concat(impactedSymbols, impactedEndpoints).join(' ').toLowerCase();
  for (const rule of DOMAIN_AFFINITY_MAP) {
    if (rule.triggers.some((trigger) => combinedChangedText.includes(trigger))) {
      detectedDomains.add(rule.domain);
      for (const kw of rule.relatedKeywords) {
        expandedKeywords.add(kw);
      }
    }
  }

  const changedBases = changedFiles.map((file) => {
    const base = file.split('/').pop() ?? file;
    return stripTestSuffix(base);
  });

  const prioritized: PrioritizedTest[] = input.candidates.map((candidate, idx) => {
    const id = candidate.id ?? `test-${idx + 1}`;
    const name = candidate.name ?? candidate.target;
    const category = (candidate.category ?? 'unit').toLowerCase();
    const searchText = [
      candidate.target,
      name,
      category,
      candidate.sourceFile ?? '',
      ...(candidate.tags ?? []),
    ]
      .join(' ')
      .toLowerCase();
    const candidateTokens = new Set(tokenize(searchText));
    const reasons: string[] = [];
    const matchedKeywords = new Set<string>();
    let score = 0;

    // 1. Direct file/source match
    const normalizedTargetBase = stripTestSuffix(candidate.target.split('/').pop() ?? candidate.target);
    const normalizedSource = candidate.sourceFile ? stripTestSuffix(candidate.sourceFile) : '';
    const isDirectMatch =
      changedFiles.some((file) => candidate.sourceFile === file || candidate.target === file) ||
      changedBases.some((base) => base.length > 0 && normalizedTargetBase.includes(base)) ||
      changedFiles.some((file) => normalizedSource.length > 0 && file.toLowerCase().includes(normalizedSource));

    if (isDirectMatch) {
      score += 55;
      reasons.push('Direct match to changed source file');
    }

    // 2. Symbol & endpoint overlap
    const matchedSymbols = impactedSymbols.filter((sym) =>
      searchText.includes(sym.toLowerCase()),
    );
    if (matchedSymbols.length > 0) {
      score += Math.min(30, matchedSymbols.length * 15);
      reasons.push(`Covers impacted symbol(s): ${matchedSymbols.slice(0, 3).join(', ')}`);
    }

    const matchedEndpoints = impactedEndpoints.filter((ep) => {
      const epPath = ep.replace(/^[A-Z]+\s+/, '').toLowerCase();
      return epPath.length > 1 && searchText.includes(epPath);
    });
    if (matchedEndpoints.length > 0) {
      score += Math.min(30, matchedEndpoints.length * 15);
      reasons.push(`Covers impacted endpoint(s): ${matchedEndpoints.slice(0, 3).join(', ')}`);
    }

    // 3. Domain affinity & expanded keyword matches (e.g. auth-service -> login, password, jwt, token, permissions, api)
    let affinityHits = 0;
    for (const kw of expandedKeywords) {
      if (candidateTokens.has(kw) || (kw.length >= 4 && searchText.includes(kw))) {
        matchedKeywords.add(kw);
        if (rawTokens.has(kw)) {
          score += 12;
        } else {
          affinityHits += 1;
        }
      }
    }
    if (affinityHits > 0) {
      score += Math.min(36, affinityHits * 10);
      reasons.push(
        `Domain affinity match (${Array.from(detectedDomains).join(', ') || 'related'}): ${Array.from(matchedKeywords).slice(0, 5).join(', ')}`,
      );
    }

    // 4. Category priority boost for API / regression / security tests when domains match
    if (detectedDomains.size > 0 && (category === 'api' || category === 'security')) {
      score += 14;
      reasons.push(`High-value ${category} verification for impacted domain`);
    } else if (detectedDomains.size > 0 && (category === 'integration' || category === 'regression')) {
      score += 8;
      reasons.push(`${category} suite covers cross-module change`);
    }

    // 5. Historical risk signals
    if (candidate.previouslyFailed) {
      score += 20;
      reasons.push('Previously failed on recent run');
    }
    if (typeof candidate.flakyRate === 'number' && candidate.flakyRate > 0.1) {
      score += Math.min(10, Math.round(candidate.flakyRate * 15));
      reasons.push(`Elevated historical instability (${Math.round(candidate.flakyRate * 100)}%)`);
    }

    if (reasons.length === 0) {
      reasons.push('Baseline regression coverage');
    }

    const boundedScore = Math.min(100, Math.round(score));
    return {
      id,
      target: candidate.target,
      name,
      category,
      priorityScore: boundedScore,
      tier: scoreToTier(boundedScore),
      rank: 0,
      reasons,
      matchedKeywords: Array.from(matchedKeywords),
    };
  });

  prioritized.sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    return a.target.localeCompare(b.target);
  });

  const ranked = prioritized.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));

  const limited =
    typeof input.maxResults === 'number' && input.maxResults > 0
      ? ranked.slice(0, input.maxResults)
      : ranked;

  return {
    changedFiles,
    detectedDomains: Array.from(detectedDomains),
    expandedKeywords: Array.from(expandedKeywords),
    totalCandidates: input.candidates.length,
    prioritizedTests: limited,
  };
}
