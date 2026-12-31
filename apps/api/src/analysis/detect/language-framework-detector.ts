import type {
  AnalysisFileInput,
  DetectedConventions,
  DetectedFramework,
  DetectedLanguage,
  FileStructureSummary,
} from '../analysis.types';

export function isTestFilePath(filePath: string): boolean {
  return /(\.(spec|test)\.(ts|tsx|js|jsx|mjs|cjs)|_test\.(py|go)|test_[^/]+\.py|Test\.java|Tests\.java)$/i.test(
    filePath,
  );
}

export function detectFileStructure(files: AnalysisFileInput[]): FileStructureSummary {
  const dirSet = new Set<string>();
  const rootDirSet = new Set<string>();
  const testFiles: string[] = [];
  const sourceFiles: string[] = [];
  let maxDepth = 0;

  for (const file of files) {
    const normalized = file.path.replace(/^\/+/, '').replace(/\\/g, '/');
    const parts = normalized.split('/').filter(Boolean);
    if (parts.length > maxDepth) {
      maxDepth = parts.length;
    }
    if (parts.length > 1) {
      rootDirSet.add(parts[0]);
      for (let i = 1; i < parts.length; i += 1) {
        dirSet.add(parts.slice(0, i).join('/'));
      }
    }
    if (isTestFilePath(normalized)) {
      testFiles.push(normalized);
    } else {
      sourceFiles.push(normalized);
    }
  }

  return {
    totalFiles: files.length,
    totalDirectories: dirSet.size,
    maxDepth,
    rootDirectories: Array.from(rootDirSet).sort(),
    directories: Array.from(dirSet).sort().slice(0, 200),
    testFiles: testFiles.sort(),
    sourceFiles: sourceFiles.sort(),
  };
}

const EXTENSION_TO_LANGUAGE: Record<string, string> = {
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.mts': 'TypeScript',
  '.cts': 'TypeScript',
  '.js': 'JavaScript',
  '.jsx': 'JavaScript',
  '.mjs': 'JavaScript',
  '.cjs': 'JavaScript',
  '.py': 'Python',
  '.go': 'Go',
  '.java': 'Java',
  '.kt': 'Kotlin',
  '.rs': 'Rust',
  '.rb': 'Ruby',
  '.cs': 'C#',
  '.sql': 'SQL',
  '.html': 'HTML',
  '.css': 'CSS',
  '.scss': 'CSS',
  '.json': 'JSON',
  '.yml': 'YAML',
  '.yaml': 'YAML',
  '.sh': 'Shell',
  '.md': 'Markdown',
};

export function getExtension(filePath: string): string {
  const base = filePath.split('/').pop() ?? filePath;
  const idx = base.lastIndexOf('.');
  return idx >= 0 ? base.slice(idx).toLowerCase() : '';
}

export function detectLanguageForFile(filePath: string): string {
  const ext = getExtension(filePath);
  return EXTENSION_TO_LANGUAGE[ext] ?? 'Other';
}

interface FrameworkRule {
  name: string;
  category: DetectedFramework['category'];
  match: (filePath: string, content: string) => boolean;
}

const FRAMEWORK_RULES: readonly FrameworkRule[] = [
  {
    name: 'NestJS',
    category: 'backend',
    match: (_path, content) => /@nestjs\/(common|core|platform-express)/.test(content),
  },
  {
    name: 'Express',
    category: 'backend',
    match: (_path, content) => /from\s+['"]express['"]|require\(['"]express['"]\)/.test(content),
  },
  {
    name: 'React',
    category: 'frontend',
    match: (path, content) =>
      /\.(tsx|jsx)$/.test(path) || /from\s+['"]react['"]/.test(content),
  },
  {
    name: 'Next.js',
    category: 'frontend',
    match: (path, content) =>
      /next\.config\./.test(path) || /from\s+['"]next(\/|\b)/.test(content),
  },
  {
    name: 'Vite',
    category: 'tooling',
    match: (path, content) =>
      /vite\.config\./.test(path) || /"vite"/.test(content),
  },
  {
    name: 'FastAPI',
    category: 'backend',
    match: (_path, content) => /\bfrom\s+fastapi\b|\bimport\s+fastapi\b/.test(content),
  },
  {
    name: 'Flask',
    category: 'backend',
    match: (_path, content) => /\bfrom\s+flask\b|\bimport\s+flask\b/.test(content),
  },
  {
    name: 'Django',
    category: 'backend',
    match: (_path, content) => /\bfrom\s+django\b|\bimport\s+django\b/.test(content),
  },
  {
    name: 'Gin',
    category: 'backend',
    match: (_path, content) => /github\.com\/gin-gonic\/gin/.test(content),
  },
  {
    name: 'Spring Boot',
    category: 'backend',
    match: (_path, content) => /@SpringBootApplication|org\.springframework/.test(content),
  },
  {
    name: 'Vitest',
    category: 'testing',
    match: (path, content) =>
      /vitest\.config\./.test(path) ||
      /from\s+['"]vitest['"]/.test(content) ||
      /"vitest"/.test(content),
  },
  {
    name: 'Jest',
    category: 'testing',
    match: (path, content) =>
      /jest\.config\./.test(path) || /"jest"/.test(content) || /from\s+['"]@jest/.test(content),
  },
  {
    name: 'Playwright',
    category: 'testing',
    match: (path, content) =>
      /playwright\.config\./.test(path) || /@playwright\/test/.test(content),
  },
  {
    name: 'Pytest',
    category: 'testing',
    match: (path, content) =>
      /pytest\.ini|conftest\.py/.test(path) || /\bimport\s+pytest\b|\bfrom\s+pytest\b/.test(content),
  },
  {
    name: 'Prisma',
    category: 'orm',
    match: (path, content) =>
      /schema\.prisma$/.test(path) || /@prisma\/client/.test(content),
  },
  {
    name: 'TypeORM',
    category: 'orm',
    match: (_path, content) => /from\s+['"]typeorm['"]/.test(content),
  },
  {
    name: 'SQLAlchemy',
    category: 'orm',
    match: (_path, content) => /\bfrom\s+sqlalchemy\b|\bimport\s+sqlalchemy\b/.test(content),
  },
  {
    name: 'PostgreSQL',
    category: 'orm',
    match: (path, content) =>
      /\.sql$/.test(path) || /from\s+['"]pg['"]|CREATE\s+TABLE/i.test(content),
  },
];

export function detectLanguagesAndFrameworks(files: AnalysisFileInput[]): {
  languages: DetectedLanguage[];
  frameworks: DetectedFramework[];
  conventions: DetectedConventions;
  fileStructure: FileStructureSummary;
} {
  const langCounts = new Map<string, { count: number; extensions: Set<string> }>();
  const frameworkEvidence = new Map<
    string,
    { category: DetectedFramework['category']; evidence: Set<string> }
  >();

  let singleQuotes = 0;
  let doubleQuotes = 0;
  let esmCount = 0;
  let cjsCount = 0;
  let pyCount = 0;
  let goCount = 0;
  let specSuffixCount = 0;
  let testSuffixCount = 0;

  for (const file of files) {
    const ext = getExtension(file.path);
    const lang = detectLanguageForFile(file.path);
    const current = langCounts.get(lang) ?? { count: 0, extensions: new Set<string>() };
    current.count += 1;
    if (ext) current.extensions.add(ext);
    langCounts.set(lang, current);

    for (const rule of FRAMEWORK_RULES) {
      if (rule.match(file.path, file.content)) {
        const entry = frameworkEvidence.get(rule.name) ?? {
          category: rule.category,
          evidence: new Set<string>(),
        };
        entry.evidence.add(file.path);
        frameworkEvidence.set(rule.name, entry);
      }
    }

    if (/\.spec\.(ts|tsx|js|jsx)$/.test(file.path)) specSuffixCount += 1;
    if (/\.test\.(ts|tsx|js|jsx)$/.test(file.path)) testSuffixCount += 1;
    if (/\bimport\s+.+\s+from\s+['"]/.test(file.content)) esmCount += 1;
    if (/\brequire\(['"]/.test(file.content)) cjsCount += 1;
    if (lang === 'Python') pyCount += 1;
    if (lang === 'Go') goCount += 1;

    singleQuotes += (file.content.match(/'[^'\n]{1,60}'/g) ?? []).length;
    doubleQuotes += (file.content.match(/"[^"\n]{1,60}"/g) ?? []).length;
  }

  const totalFiles = files.length || 1;
  const languages: DetectedLanguage[] = Array.from(langCounts.entries())
    .map(([name, info]) => ({
      name,
      fileCount: info.count,
      percentage: Math.round((info.count / totalFiles) * 1000) / 10,
      extensions: Array.from(info.extensions).sort(),
    }))
    .sort((a, b) => b.fileCount - a.fileCount || a.name.localeCompare(b.name));

  const frameworks: DetectedFramework[] = Array.from(frameworkEvidence.entries())
    .map(([name, info]) => ({
      name,
      category: info.category,
      confidence: (info.evidence.size >= 1 ? 'high' : 'medium') as 'high' | 'medium',
      evidence: Array.from(info.evidence).sort().slice(0, 10),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const primaryLanguage =
    languages.find((l) => l.name !== 'JSON' && l.name !== 'YAML' && l.name !== 'Markdown')?.name ??
    languages[0]?.name ??
    'TypeScript';

  const frameworkNames = new Set(frameworks.map((f) => f.name));
  const primaryTestFramework = frameworkNames.has('Vitest')
    ? 'vitest'
    : frameworkNames.has('Jest')
      ? 'jest'
      : frameworkNames.has('Pytest') || primaryLanguage === 'Python'
        ? 'pytest'
        : primaryLanguage === 'Go'
          ? 'go-test'
          : 'vitest';

  const importStyle: DetectedConventions['importStyle'] =
    primaryLanguage === 'Python' || (pyCount > esmCount && pyCount > cjsCount)
      ? 'python'
      : primaryLanguage === 'Go' || (goCount > esmCount && goCount > cjsCount)
        ? 'go'
        : cjsCount > esmCount
          ? 'commonjs'
          : 'esm';

  const usesTypeScript = langCounts.has('TypeScript');
  const testFileSuffix =
    primaryLanguage === 'Python'
      ? '_test.py'
      : primaryLanguage === 'Go'
        ? '_test.go'
        : testSuffixCount > specSuffixCount
          ? `.test.${usesTypeScript ? 'ts' : 'js'}`
          : `.spec.${usesTypeScript ? 'ts' : 'js'}`;

  const assertionLibrary =
    primaryTestFramework === 'pytest'
      ? 'assert'
      : primaryTestFramework === 'go-test'
        ? 'testing.T'
        : 'expect';

  return {
    languages,
    frameworks,
    fileStructure: detectFileStructure(files),
    conventions: {
      primaryLanguage,
      primaryTestFramework,
      quoteStyle: doubleQuotes > singleQuotes ? 'double' : 'single',
      importStyle,
      testFileSuffix,
      usesTypeScript,
      assertionLibrary,
    },
  };
}
