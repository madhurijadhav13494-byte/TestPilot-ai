import { describe, expect, it } from 'vitest';
import {
  ALL_FRAMEWORK_ADAPTERS,
  goTestingAdapter,
  jestAdapter,
  junitAdapter,
  playwrightAdapter,
  pytestAdapter,
  testngAdapter,
  unittestAdapter,
  vitestAdapter,
} from './index';

describe('Framework adapters (T058, T059, T060)', () => {
  it('exposes all 8 adapters with unique ids and valid run/discovery commands', () => {
    const ids = ALL_FRAMEWORK_ADAPTERS.map((a) => a.id);
    expect(ids).toEqual([
      'pytest',
      'unittest',
      'jest',
      'vitest',
      'playwright',
      'junit',
      'testng',
      'go-test',
    ]);
    for (const adapter of ALL_FRAMEWORK_ADAPTERS) {
      expect(adapter.discoveryCommand.length).toBeGreaterThan(0);
      expect(adapter.buildRunCommand([]).length).toBeGreaterThan(0);
      expect(adapter.matches(adapter.id)).toBe(true);
    }
  });

  it('T058: Pytest and Unittest adapters match aliases, build commands, and parse output', () => {
    expect(pytestAdapter.matches('py.test')).toBe(true);
    expect(pytestAdapter.buildRunCommand(['tests/test_a.py'])).toEqual([
      'pytest',
      '-q',
      'tests/test_a.py',
    ]);
    const pytestParsed = pytestAdapter.parseOutput!(
      'PASSED tests/test_a.py::test_ok\nFAILED tests/test_a.py::test_fail - AssertionError: 1 != 2',
    );
    expect(pytestParsed).toMatchObject({ total: 2, passed: 1, failed: 1, skipped: 0 });
    expect(pytestParsed.testResults[1].file).toBe('tests/test_a.py');

    expect(unittestAdapter.matches('python-unittest')).toBe(true);
    expect(unittestAdapter.buildRunCommand(['-s', 'tests'])).toEqual([
      'python3',
      '-m',
      'unittest',
      'discover',
      '-s',
      'tests',
    ]);
    const unittestParsed = unittestAdapter.parseOutput!(
      'test_add (tests.math.TestMath) ... ok\ntest_div (tests.math.TestMath) ... FAIL',
    );
    expect(unittestParsed).toMatchObject({ total: 2, passed: 1, failed: 1, skipped: 0 });
  });

  it('T059: Jest and Vitest adapters build commands and parse JSON/text output', () => {
    expect(jestAdapter.buildRunCommand(['src/a.test.ts'])).toEqual([
      'npx',
      'jest',
      '--ci',
      'src/a.test.ts',
    ]);
    const jestJson = JSON.stringify({
      testResults: [
        {
          name: 'src/a.test.ts',
          assertionResults: [
            { fullName: 'adds numbers', status: 'passed', duration: 12 },
            {
              fullName: 'handles null',
              status: 'failed',
              duration: 5,
              failureMessages: ['TypeError: cannot read property'],
            },
          ],
        },
      ],
    });
    expect(jestAdapter.parseOutput!(jestJson)).toMatchObject({
      total: 2,
      passed: 1,
      failed: 1,
    });

    expect(vitestAdapter.matches('vite-test')).toBe(true);
    expect(vitestAdapter.buildRunCommand(['src/b.spec.ts'])).toEqual([
      'npx',
      'vitest',
      'run',
      'src/b.spec.ts',
    ]);
    expect(vitestAdapter.parseOutput!('✓ works (8ms)\n× breaks (3ms)')).toMatchObject({
      total: 2,
      passed: 1,
      failed: 1,
    });
  });

  it('T060: Playwright, JUnit, TestNG, and Go testing adapters work properly', () => {
    expect(playwrightAdapter.matches('pw')).toBe(true);
    expect(playwrightAdapter.buildRunCommand(['tests/smoke.spec.ts'])).toEqual([
      'npx',
      'playwright',
      'test',
      'tests/smoke.spec.ts',
    ]);
    const pwJson = JSON.stringify({
      suites: [
        {
          file: 'tests/smoke.spec.ts',
          specs: [
            {
              title: 'loads home',
              tests: [{ results: [{ status: 'passed', duration: 100 }] }],
            },
          ],
        },
      ],
    });
    expect(playwrightAdapter.parseOutput!(pwJson)).toMatchObject({ total: 1, passed: 1 });

    expect(junitAdapter.matches('junit5')).toBe(true);
    expect(junitAdapter.buildRunCommand(['AppTest'])).toEqual([
      'mvn',
      '-q',
      'test',
      '-Dtest=AppTest',
    ]);
    const junitXml =
      '<testsuite><testcase classname="com.app.AppTest" name="ok"/><testcase classname="com.app.AppTest" name="bad"><failure message="boom">stack</failure></testcase></testsuite>';
    expect(junitAdapter.parseOutput!(junitXml)).toMatchObject({ total: 2, passed: 1, failed: 1 });

    expect(testngAdapter.matches('test-ng')).toBe(true);
    expect(testngAdapter.buildRunCommand(['SuiteTest'])).toEqual([
      'mvn',
      '-q',
      'test',
      '-Dgroups=testng',
      '-Dtest=SuiteTest',
    ]);
    expect(testngAdapter.parseOutput!('PASSED: testA\nFAILED: testB\nSKIPPED: testC')).toMatchObject({
      total: 3,
      passed: 1,
      failed: 1,
      skipped: 1,
    });

    expect(goTestingAdapter.matches('golang-test')).toBe(true);
    expect(goTestingAdapter.buildRunCommand(['-run', 'TestAdd'])).toEqual([
      'go',
      'test',
      '-json',
      './...',
      '-run',
      'TestAdd',
    ]);
    const goJson = [
      JSON.stringify({ Action: 'pass', Package: 'pkg/math', Test: 'TestAdd', Elapsed: 0.01 }),
      JSON.stringify({ Action: 'fail', Package: 'pkg/math', Test: 'TestDiv', Elapsed: 0.02, Output: 'div zero' }),
    ].join('\n');
    expect(goTestingAdapter.parseOutput!(goJson)).toMatchObject({ total: 2, passed: 1, failed: 1 });
  });
});
