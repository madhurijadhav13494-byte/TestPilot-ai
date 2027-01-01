import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  accessSync,
  constants,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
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
    assert.match(output, /full-journey\.spec\.ts/);
    assert.match(output, /register -> org -> repo -> analysis -> generation -> execution/);
  });

  it('provides load testing scripts and documentation (T120)', () => {
    const loadDir = resolve(e2eRoot, 'load');
    const nodeRunner = resolve(loadDir, 'load-test.mjs');
    const k6Script = resolve(loadDir, 'platform-api.k6.js');
    const loadReadme = resolve(loadDir, 'README.md');

    assert.equal(existsSync(nodeRunner), true, `Missing ${nodeRunner}`);
    assert.equal(existsSync(k6Script), true, `Missing ${k6Script}`);
    assert.equal(existsSync(loadReadme), true, `Missing ${loadReadme}`);

    const dryRunRaw = execFileSync(process.execPath, [nodeRunner, '--dry-run', '--json'], {
      encoding: 'utf8',
    });
    const dryRun = JSON.parse(dryRunRaw);
    assert.equal(dryRun.mode, 'dry-run');
    assert.equal(Array.isArray(dryRun.endpoints), true);
    assert.ok(dryRun.endpoints.length >= 5);

    const k6Source = readFileSync(k6Script, 'utf8');
    assert.match(k6Source, /\/api\/v1\/health/);
    assert.match(k6Source, /thresholds/);
  });

  it('includes security hardening, user guide, and API reference docs (T121, T123)', () => {
    for (const docFile of ['README.md', 'user-guide.md', 'api-reference.md', 'security-hardening.md']) {
      const docPath = resolve(repoRoot, 'docs', docFile);
      assert.equal(existsSync(docPath), true, `Missing ${docPath}`);
      const content = readFileSync(docPath, 'utf8');
      assert.ok(content.length > 200, `${docFile} should contain substantive documentation`);
    }
  });

  it('includes production release checklist covering backups, alerts, health checks, and rollback (T124)', () => {
    const checklistPath = resolve(repoRoot, 'docs', 'release-checklist.md');
    const docsReadmePath = resolve(repoRoot, 'docs', 'README.md');
    assert.equal(existsSync(checklistPath), true, `Missing ${checklistPath}`);
    assert.equal(existsSync(docsReadmePath), true, `Missing ${docsReadmePath}`);

    const checklist = readFileSync(checklistPath, 'utf8');
    const docsReadme = readFileSync(docsReadmePath, 'utf8');

    assert.match(docsReadme, /release-checklist\.md/, 'docs/README.md must link to release-checklist.md');

    for (const pattern of [
      /Backups Verified/i,
      /Monitoring Alerts/i,
      /Health Checks/i,
      /Rollback Plan/i,
      /db\/backup\/backup\.sh/,
      /db\/backup\/restore\.sh/,
      /db\/backup\/RECOVERY\.md/,
      /\/api\/v1\/health\/backup/,
      /\/api\/v1\/health\/database/,
      /\/api\/v1\/health\/nfr/,
      /\/api\/v1\/metrics\/prometheus/,
      /dependency_unhealthy_/,
      /webhook_ack_sla_breach/,
      /dashboard_p95_sla_breach/,
      /teatpilot_dependency_up/,
      /teatpilot_alerts_emitted_total/,
      /scripts\/smoke\.sh/,
      /deployment_review/,
      /prod_approval/,
      /0016_telemetry_and_backups\.sql/,
    ]) {
      assert.match(checklist, pattern, `docs/release-checklist.md must match ${pattern}`);
    }
  });

  it('defines deployment workflow with dev, staging, and production environments', () => {
    const workflowPath = resolve(repoRoot, '.github/workflows/deploy.yml');
    assert.equal(existsSync(workflowPath), true, `Missing ${workflowPath}`);

    const yaml = readFileSync(workflowPath, 'utf8');
    for (const envName of ['dev', 'staging', 'production']) {
      assert.match(
        yaml,
        new RegExp(`name:\\s*${envName}\\b`),
        `deploy.yml must define GitHub environment '${envName}'`,
      );
    }
    assert.match(yaml, /db\/backup\/backup\.sh/, 'deploy.yml must invoke database backup job');
    assert.match(yaml, /scripts\/smoke\.sh/, 'deploy.yml must run smoke checks after deploy');
  });

  it('provides executable backup and restore scripts with dry-run and checksum verification', () => {
    const backupScript = resolve(repoRoot, 'db/backup/backup.sh');
    const restoreScript = resolve(repoRoot, 'db/backup/restore.sh');
    assert.equal(existsSync(backupScript), true, `Missing ${backupScript}`);
    assert.equal(existsSync(restoreScript), true, `Missing ${restoreScript}`);

    accessSync(backupScript, constants.R_OK | constants.X_OK);
    accessSync(restoreScript, constants.R_OK | constants.X_OK);

    execFileSync('bash', ['-n', backupScript]);
    execFileSync('bash', ['-n', restoreScript]);

    const tempDir = mkdtempSync(join(tmpdir(), 'teatpilot-backup-test-'));
    try {
      const oldBackup = join(tempDir, 'teatpilot-20260101T000000Z.dump');
      writeFileSync(oldBackup, 'historical-backup-fixture', 'utf8');
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      utimesSync(oldBackup, thirtyDaysAgo, thirtyDaysAgo);

      const dryRun = execFileSync('bash', [backupScript, '--dry-run'], {
        env: {
          ...process.env,
          DATABASE_URL: 'postgresql://teatpilot:teatpilot@localhost:5432/teatpilot',
          BACKUP_DIR: tempDir,
          BACKUP_RETENTION_DAYS: '14',
          BACKUP_PREFIX: 'teatpilot',
        },
        encoding: 'utf8',
      });
      assert.match(dryRun, /DRY_RUN:.*eligibleForPrune=1/);

      const missingUrl = spawnSync('bash', [backupScript, '--dry-run'], {
        env: { ...process.env, DATABASE_URL: '' },
        encoding: 'utf8',
      });
      assert.notEqual(missingUrl.status, 0);
      assert.match(missingUrl.stderr, /DATABASE_URL is required/);

      const sampleArchive = join(tempDir, 'sample.dump');
      writeFileSync(sampleArchive, 'actual-payload', 'utf8');
      writeFileSync(`${sampleArchive}.sha256`, '0000deadbeef  sample.dump\n', 'utf8');
      const badChecksum = spawnSync('bash', [restoreScript, '--verify-only', sampleArchive], {
        encoding: 'utf8',
      });
      assert.notEqual(badChecksum.status, 0);
      assert.match(badChecksum.stderr, /checksum mismatch/);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
