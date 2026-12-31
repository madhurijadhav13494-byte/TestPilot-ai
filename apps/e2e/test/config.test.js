import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const testDir = dirname(fileURLToPath(import.meta.url));
const e2eRoot = resolve(testDir, '..');
const repoRoot = resolve(e2eRoot, '../..');
const require = createRequire(import.meta.url);

describe('Test harness setup', () => {
  it('configures Vitest for both web and api apps', () => {
    for (const app of ['web', 'api']) {
      const configPath = resolve(repoRoot, 'apps', app, 'vitest.config.ts');
      const pkgPath = resolve(repoRoot, 'apps', app, 'package.json');

      assert.equal(existsSync(configPath), true, `Missing ${configPath}`);
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
      assert.match(
        pkg.scripts.test,
        /vitest run --config vitest\.config\.ts/,
        `apps/${app} test script should invoke vitest.config.ts`,
      );
    }
  });

  it('configures Playwright with PLAYWRIGHT_BASE_URL and discovers smoke specs', () => {
    const configPath = resolve(e2eRoot, 'playwright.config.ts');
    assert.equal(existsSync(configPath), true, `Missing ${configPath}`);

    const configSource = readFileSync(configPath, 'utf8');
    assert.match(
      configSource,
      /PLAYWRIGHT_BASE_URL/,
      'playwright.config.ts must read PLAYWRIGHT_BASE_URL',
    );

    const playwrightCli = require.resolve('@playwright/test/cli');
    const output = execFileSync(
      process.execPath,
      [playwrightCli, 'test', '--config', configPath, '--list'],
      {
        cwd: e2eRoot,
        env: {
          ...process.env,
          PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:4173',
        },
        encoding: 'utf8',
      },
    );

    assert.match(output, /smoke\.spec\.ts/);
    assert.match(output, /renders the application shell on \//);
    assert.match(output, /exposes healthy web and API endpoints/);
  });
});
