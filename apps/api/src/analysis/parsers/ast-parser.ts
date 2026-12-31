import type {
  AnalysisFileInput,
  ModuleDependencyEdge,
  ParsedClass,
  ParsedFunction,
  ParsedImport,
} from '../analysis.types';
import { detectLanguageForFile } from '../detect';

export interface ParsedFileAst {
  filePath: string;
  language: string;
  functions: ParsedFunction[];
  classes: ParsedClass[];
  imports: ParsedImport[];
  dependencies: ModuleDependencyEdge[];
}

export interface ParserAdapter {
  readonly name: string;
  supports(language: string): boolean;
  parse(file: AnalysisFileInput, language: string): ParsedFileAst;
}

function estimateBlockEnd(lines: string[], startIndex: number, isPython: boolean): number {
  if (isPython) {
    const headerLine = lines[startIndex] ?? '';
    const baseIndent = headerLine.search(/\S/);
    let endIdx = startIndex;
    for (let i = startIndex + 1; i < lines.length; i += 1) {
      const trimmed = lines[i].trim();
      if (!trimmed) continue;
      const indent = lines[i].search(/\S/);
      if (indent <= baseIndent) break;
      endIdx = i;
    }
    return endIdx + 1;
  }

  let depth = 0;
  let seenBrace = false;
  for (let i = startIndex; i < lines.length; i += 1) {
    const line = lines[i];
    for (const ch of line) {
      if (ch === '{') {
        depth += 1;
        seenBrace = true;
      } else if (ch === '}') {
        depth -= 1;
        if (seenBrace && depth <= 0) {
          return i + 1;
        }
      }
    }
    if (!seenBrace && i > startIndex + 1 && /;\s*$/.test(line)) {
      return i + 1;
    }
  }
  return Math.min(lines.length, startIndex + 1);
}

export function computeCyclomaticForSnippet(code: string): number {
  const decisionMatches =
    code.match(/\b(if|else\s+if|for|while|case|catch|elif|except)\b|&&|\|\||\?/g) ?? [];
  return 1 + decisionMatches.length;
}

function splitParams(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  return trimmed
    .split(',')
    .map((p) => p.trim().split(':')[0].split('=')[0].trim())
    .filter((p) => p.length > 0 && p !== 'self' && p !== 'this');
}

function normalizeRelativeResolution(fromFile: string, specifier: string): string {
  const dirParts = fromFile.split('/').slice(0, -1);
  const specParts = specifier.split('/');
  for (const part of specParts) {
    if (part === '.' || part === '') continue;
    if (part === '..') {
      dirParts.pop();
    } else {
      dirParts.push(part);
    }
  }
  return dirParts.join('/');
}

function parseTsOrJs(file: AnalysisFileInput, language: string): ParsedFileAst {
  const lines = file.content.split(/\r?\n/);
  const functions: ParsedFunction[] = [];
  const classes: ParsedClass[] = [];
  const imports: ParsedImport[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNo = i + 1;

    // Imports
    const importMatch = line.match(
      /^\s*import\s+(?:type\s+)?(?:(\{[^}]*\}|\*\s+as\s+\w+|\w+)(?:\s*,\s*(\{[^}]*\}))?\s+from\s+)?['"]([^'"]+)['"]/,
    );
    if (importMatch) {
      const source = importMatch[3];
      const specRaw = [importMatch[1], importMatch[2]].filter(Boolean).join(',');
      const specifiers = specRaw
        .replace(/[{}]/g, '')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      imports.push({
        filePath: file.path,
        source,
        specifiers,
        isRelative: source.startsWith('.'),
        line: lineNo,
        language,
      });
      continue;
    }

    const requireMatch = line.match(/require\(['"]([^'"]+)['"]\)/);
    if (requireMatch) {
      const source = requireMatch[1];
      imports.push({
        filePath: file.path,
        source,
        specifiers: [],
        isRelative: source.startsWith('.'),
        line: lineNo,
        language,
      });
    }

    // Classes
    const classMatch = line.match(
      /^\s*(export\s+)?(?:abstract\s+)?class\s+(\w+)(?:\s+extends\s+(\w+))?/,
    );
    if (classMatch) {
      const lineEnd = estimateBlockEnd(lines, i, false);
      const body = lines.slice(i, lineEnd).join('\n');
      const methods: string[] = [];
      const methodRegex =
        /^\s*(?:public|private|protected|static|async|\s)*(\w+)\s*\([^)]*\)\s*(?::\s*[^{]+)?\{/gm;
      const reserved = new Set(['if', 'for', 'while', 'switch', 'catch', 'constructor']);
      for (const m of body.matchAll(methodRegex)) {
        if (!reserved.has(m[1]) && !methods.includes(m[1])) {
          methods.push(m[1]);
        }
      }
      classes.push({
        name: classMatch[2],
        filePath: file.path,
        lineStart: lineNo,
        lineEnd,
        extendsName: classMatch[3] ?? null,
        methods,
        isExported: Boolean(classMatch[1]),
        language,
      });
      continue;
    }

    // Named function declarations
    const fnMatch = line.match(
      /^\s*(export\s+)?(?:default\s+)?(async\s+)?function\s+(\w+)\s*\(([^)]*)\)/,
    );
    if (fnMatch) {
      const lineEnd = estimateBlockEnd(lines, i, false);
      const snippet = lines.slice(i, lineEnd).join('\n');
      functions.push({
        name: fnMatch[3],
        filePath: file.path,
        lineStart: lineNo,
        lineEnd,
        params: splitParams(fnMatch[4]),
        isAsync: Boolean(fnMatch[2]),
        isExported: Boolean(fnMatch[1]),
        language,
        cyclomaticComplexity: computeCyclomaticForSnippet(snippet),
      });
      continue;
    }

    // Exported/top-level arrow functions
    const arrowMatch = line.match(
      /^\s*(export\s+)?const\s+(\w+)\s*=\s*(async\s+)?\(([^)]*)\)\s*(?::[^=]+)?=>/,
    );
    if (arrowMatch) {
      const lineEnd = estimateBlockEnd(lines, i, false);
      const snippet = lines.slice(i, lineEnd).join('\n');
      functions.push({
        name: arrowMatch[2],
        filePath: file.path,
        lineStart: lineNo,
        lineEnd,
        params: splitParams(arrowMatch[4]),
        isAsync: Boolean(arrowMatch[3]),
        isExported: Boolean(arrowMatch[1]),
        language,
        cyclomaticComplexity: computeCyclomaticForSnippet(snippet),
      });
    }
  }

  const dependencies: ModuleDependencyEdge[] = imports.map((imp) => ({
    fromFile: file.path,
    toModule: imp.source,
    isInternal: imp.isRelative,
    resolvedPath: imp.isRelative ? normalizeRelativeResolution(file.path, imp.source) : null,
  }));

  return { filePath: file.path, language, functions, classes, imports, dependencies };
}

function parsePython(file: AnalysisFileInput, language: string): ParsedFileAst {
  const lines = file.content.split(/\r?\n/);
  const functions: ParsedFunction[] = [];
  const classes: ParsedClass[] = [];
  const imports: ParsedImport[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNo = i + 1;

    const fromMatch = line.match(/^\s*from\s+([\w.]+)\s+import\s+(.+)$/);
    if (fromMatch) {
      const source = fromMatch[1];
      imports.push({
        filePath: file.path,
        source,
        specifiers: fromMatch[2]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        isRelative: source.startsWith('.'),
        line: lineNo,
        language,
      });
      continue;
    }

    const impMatch = line.match(/^\s*import\s+([\w.,\s]+)$/);
    if (impMatch) {
      const modules = impMatch[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0].trim());
      for (const source of modules) {
        if (!source) continue;
        imports.push({
          filePath: file.path,
          source,
          specifiers: [],
          isRelative: false,
          line: lineNo,
          language,
        });
      }
      continue;
    }

    const classMatch = line.match(/^class\s+(\w+)(?:\((\w+)\))?\s*:/);
    if (classMatch) {
      const lineEnd = estimateBlockEnd(lines, i, true);
      const body = lines.slice(i + 1, lineEnd).join('\n');
      const methods = Array.from(body.matchAll(/^\s+def\s+(\w+)\s*\(/gm)).map((m) => m[1]);
      classes.push({
        name: classMatch[1],
        filePath: file.path,
        lineStart: lineNo,
        lineEnd,
        extendsName: classMatch[2] ?? null,
        methods,
        isExported: !classMatch[1].startsWith('_'),
        language,
      });
      continue;
    }

    const fnMatch = line.match(/^\s*(async\s+)?def\s+(\w+)\s*\(([^)]*)\)/);
    if (fnMatch) {
      const lineEnd = estimateBlockEnd(lines, i, true);
      const snippet = lines.slice(i, lineEnd).join('\n');
      functions.push({
        name: fnMatch[2],
        filePath: file.path,
        lineStart: lineNo,
        lineEnd,
        params: splitParams(fnMatch[3]),
        isAsync: Boolean(fnMatch[1]),
        isExported: !fnMatch[2].startsWith('_'),
        language,
        cyclomaticComplexity: computeCyclomaticForSnippet(snippet),
      });
    }
  }

  const dependencies: ModuleDependencyEdge[] = imports.map((imp) => ({
    fromFile: file.path,
    toModule: imp.source,
    isInternal: imp.isRelative,
    resolvedPath: imp.isRelative ? imp.source.replace(/\./g, '/') : null,
  }));

  return { filePath: file.path, language, functions, classes, imports, dependencies };
}

function parseGeneric(file: AnalysisFileInput, language: string): ParsedFileAst {
  const lines = file.content.split(/\r?\n/);
  const functions: ParsedFunction[] = [];
  const imports: ParsedImport[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNo = i + 1;

    if (language === 'Go') {
      const goFn = line.match(/^func\s+(?:\([^)]*\)\s*)?(\w+)\s*\(([^)]*)\)/);
      if (goFn) {
        const lineEnd = estimateBlockEnd(lines, i, false);
        const snippet = lines.slice(i, lineEnd).join('\n');
        functions.push({
          name: goFn[1],
          filePath: file.path,
          lineStart: lineNo,
          lineEnd,
          params: splitParams(goFn[2]),
          isAsync: false,
          isExported: /^[A-Z]/.test(goFn[1]),
          language,
          cyclomaticComplexity: computeCyclomaticForSnippet(snippet),
        });
      }
      const goImp = line.match(/^\s*"([^"]+)"\s*$/);
      if (goImp) {
        imports.push({
          filePath: file.path,
          source: goImp[1],
          specifiers: [],
          isRelative: false,
          line: lineNo,
          language,
        });
      }
    }
  }

  const dependencies: ModuleDependencyEdge[] = imports.map((imp) => ({
    fromFile: file.path,
    toModule: imp.source,
    isInternal: imp.isRelative,
    resolvedPath: null,
  }));

  return { filePath: file.path, language, functions, classes: [], imports, dependencies };
}

const STRUCTURAL_ADAPTER: ParserAdapter = {
  name: 'tree-sitter-compatible-structural-ast',
  supports: () => true,
  parse(file, language) {
    if (language === 'TypeScript' || language === 'JavaScript') {
      return parseTsOrJs(file, language);
    }
    if (language === 'Python') {
      return parsePython(file, language);
    }
    return parseGeneric(file, language);
  },
};

export function parseRepositoryFiles(
  files: AnalysisFileInput[],
  adapter: ParserAdapter = STRUCTURAL_ADAPTER,
): {
  parsedFiles: ParsedFileAst[];
  functions: ParsedFunction[];
  classes: ParsedClass[];
  imports: ParsedImport[];
  dependencies: ModuleDependencyEdge[];
} {
  const parsedFiles: ParsedFileAst[] = [];
  const functions: ParsedFunction[] = [];
  const classes: ParsedClass[] = [];
  const imports: ParsedImport[] = [];
  const dependencies: ModuleDependencyEdge[] = [];

  for (const file of files) {
    const language = detectLanguageForFile(file.path);
    const ast = adapter.parse(file, language);
    parsedFiles.push(ast);
    functions.push(...ast.functions);
    classes.push(...ast.classes);
    imports.push(...ast.imports);
    dependencies.push(...ast.dependencies);
  }

  return { parsedFiles, functions, classes, imports, dependencies };
}
