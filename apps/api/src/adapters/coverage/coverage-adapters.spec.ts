import {
  ALL_COVERAGE_ADAPTERS,
  coveragePyAdapter,
  goCoverageAdapter,
  istanbulAdapter,
  jacocoAdapter,
  parseCoveragePayload,
  vitestCoverageAdapter,
} from './index';

describe('Coverage adapters (T099)', () => {
  it('registers all five required coverage adapters', () => {
    expect(ALL_COVERAGE_ADAPTERS.map((a) => a.id)).toEqual([
      'coverage-py',
      'istanbul',
      'vitest-coverage',
      'jacoco',
      'go-coverage',
    ]);
  });

  it('parses Coverage.py JSON reports', () => {
    const payload = JSON.stringify({
      files: {
        'app/service.py': {
          executed_lines: [1, 2, 3, 5],
          missing_lines: [4, 6],
          executed_branches: [[3, 5]],
          missing_branches: [[3, 4]],
          functions: {
            run: { executed_lines: [1, 2], missing_lines: [] },
            fallback: { executed_lines: [], missing_lines: [6] },
          },
        },
      },
    });
    const files = coveragePyAdapter.parse(payload);
    expect(files).toHaveLength(1);
    expect(files[0].linesTotal).toBe(6);
    expect(files[0].linesCovered).toBe(4);
    expect(files[0].uncoveredLines).toEqual([4, 6]);
    expect(files[0].uncoveredFunctions).toEqual(['fallback']);
  });

  it('parses Istanbul coverage-final.json reports', () => {
    const payload = JSON.stringify({
      'src/cart.ts': {
        statementMap: {
          '0': { start: { line: 10 } },
          '1': { start: { line: 11 } },
        },
        s: { '0': 2, '1': 0 },
        branchMap: { '0': { line: 11 } },
        b: { '0': [1, 0] },
        fnMap: { '0': { name: 'total' }, '1': { name: 'discount' } },
        f: { '0': 2, '1': 0 },
      },
    });
    const files = istanbulAdapter.parse(payload);
    expect(files).toHaveLength(1);
    expect(files[0].linesCovered).toBe(1);
    expect(files[0].uncoveredLines).toEqual([11]);
    expect(files[0].branchesCovered).toBe(1);
    expect(files[0].branchesTotal).toBe(2);
    expect(files[0].uncoveredFunctions).toEqual(['discount']);
  });

  it('parses Vitest coverage-summary.json reports', () => {
    const payload = JSON.stringify({
      total: { lines: { total: 10, covered: 8, pct: 80 } },
      'src/auth/login.ts': {
        lines: { total: 10, covered: 8, pct: 80 },
        branches: { total: 4, covered: 3, pct: 75 },
        functions: { total: 2, covered: 2, pct: 100 },
      },
    });
    const parsed = parseCoveragePayload(payload);
    expect(parsed.adapterId).toBe('vitest-coverage');
    expect(vitestCoverageAdapter.canParse(payload)).toBe(true);
    expect(parsed.files[0].filePath).toBe('src/auth/login.ts');
  });

  it('parses JaCoCo XML reports', () => {
    const xml = `<report name="demo">
      <package name="com/acme">
        <sourcefile name="Billing.java">
          <line nr="12" mi="0" ci="3" mb="1" cb="1"/>
          <line nr="15" mi="4" ci="0" mb="0" cb="0"/>
          <counter type="METHOD" missed="1" covered="2"/>
        </sourcefile>
      </package>
    </report>`;
    const files = jacocoAdapter.parse(xml);
    expect(files).toHaveLength(1);
    expect(files[0].filePath).toBe('com/acme/Billing.java');
    expect(files[0].uncoveredLines).toEqual([15]);
    expect(files[0].uncoveredBranches).toEqual([12]);
    expect(files[0].functionsTotal).toBe(3);
  });

  it('parses Go coverprofile output', () => {
    const profile = `mode: set
github.com/acme/app/calc.go:10.2,12.16 2 1
github.com/acme/app/calc.go:13.2,14.16 1 0
`;
    const files = goCoverageAdapter.parse(profile);
    expect(files).toHaveLength(1);
    expect(files[0].linesCovered).toBe(3);
    expect(files[0].uncoveredLines).toEqual([13, 14]);
  });
});
