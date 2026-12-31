import {
  normalizeCoverageHint,
  type CoverageAdapter,
  type ParsedFileCoverage,
} from './coverage-adapter.types';

function readCounter(
  xml: string,
  type: 'LINE' | 'BRANCH' | 'METHOD',
): { covered: number; missed: number } {
  const regex = new RegExp(
    `<counter\\b[^>]*type="${type}"[^>]*missed="(\\d+)"[^>]*covered="(\\d+)"`,
  );
  const altRegex = new RegExp(
    `<counter\\b[^>]*type="${type}"[^>]*covered="(\\d+)"[^>]*missed="(\\d+)"`,
  );
  const match = xml.match(regex);
  if (match) {
    return { missed: Number(match[1]), covered: Number(match[2]) };
  }
  const altMatch = xml.match(altRegex);
  if (altMatch) {
    return { covered: Number(altMatch[1]), missed: Number(altMatch[2]) };
  }
  return { covered: 0, missed: 0 };
}

export const jacocoAdapter: CoverageAdapter = {
  id: 'jacoco',
  displayName: 'JaCoCo',
  ecosystem: 'java',
  aliases: ['jacoco', 'java', 'junit', 'testng', 'maven', 'gradle'],
  matches(hint: string): boolean {
    const token = normalizeCoverageHint(hint);
    return this.aliases.includes(token);
  },
  canParse(raw: string): boolean {
    const trimmed = raw.trim();
    return trimmed.startsWith('<') && (trimmed.includes('<report') || trimmed.includes('<sourcefile'));
  },
  parse(raw: string): ParsedFileCoverage[] {
    const results: ParsedFileCoverage[] = [];
    const pkgMatches = raw.matchAll(/<package\b[^>]*name="([^"]*)"[^>]*>([\s\S]*?)<\/package>/g);

    for (const pkgMatch of pkgMatches) {
      const pkgName = pkgMatch[1] ?? '';
      const pkgBody = pkgMatch[2] ?? '';

      for (const sfMatch of pkgBody.matchAll(
        /<sourcefile\b[^>]*name="([^"]+)"[^>]*>([\s\S]*?)<\/sourcefile>/g,
      )) {
        const fileName = sfMatch[1];
        const sfBody = sfMatch[2] ?? '';
        const filePath = pkgName ? `${pkgName}/${fileName}` : fileName;

        const uncoveredLines: number[] = [];
        const uncoveredBranches: number[] = [];
        let linesTotal = 0;
        let linesCovered = 0;
        let branchesTotal = 0;
        let branchesCovered = 0;

        for (const lineMatch of sfBody.matchAll(/<line\b([^>]*?)\/?>/g)) {
          const attrs = lineMatch[1] ?? '';
          const nr = Number(attrs.match(/nr="(\d+)"/)?.[1] ?? 0);
          const mi = Number(attrs.match(/mi="(\d+)"/)?.[1] ?? 0);
          const ci = Number(attrs.match(/ci="(\d+)"/)?.[1] ?? 0);
          const mb = Number(attrs.match(/mb="(\d+)"/)?.[1] ?? 0);
          const cb = Number(attrs.match(/cb="(\d+)"/)?.[1] ?? 0);
          if (nr > 0) {
            linesTotal += 1;
            if (ci > 0 && mi === 0) linesCovered += 1;
            else if (ci > 0) linesCovered += 1;
            else uncoveredLines.push(nr);
          }
          if (mb + cb > 0) {
            branchesTotal += mb + cb;
            branchesCovered += cb;
            if (mb > 0 && nr > 0 && !uncoveredBranches.includes(nr)) {
              uncoveredBranches.push(nr);
            }
          }
        }

        const lineCounter = readCounter(sfBody, 'LINE');
        const branchCounter = readCounter(sfBody, 'BRANCH');
        const methodCounter = readCounter(sfBody, 'METHOD');

        if (linesTotal === 0 && lineCounter.covered + lineCounter.missed > 0) {
          linesCovered = lineCounter.covered;
          linesTotal = lineCounter.covered + lineCounter.missed;
        }
        if (branchesTotal === 0 && branchCounter.covered + branchCounter.missed > 0) {
          branchesCovered = branchCounter.covered;
          branchesTotal = branchCounter.covered + branchCounter.missed;
        }

        results.push({
          filePath,
          linesTotal,
          linesCovered,
          uncoveredLines: uncoveredLines.sort((a, b) => a - b),
          branchesTotal,
          branchesCovered,
          uncoveredBranches: uncoveredBranches.sort((a, b) => a - b),
          functionsTotal: methodCounter.covered + methodCounter.missed,
          functionsCovered: methodCounter.covered,
          uncoveredFunctions: [],
        });
      }
    }

    return results;
  },
};
