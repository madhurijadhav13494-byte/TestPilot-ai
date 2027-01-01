import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateEnv } from './env.schema';

const baseValidEnv = {
  DATABASE_URL: 'postgresql://teatpilot:teatpilot@localhost:5432/teatpilot',
  REDIS_URL: 'redis://localhost:6379',
  SESSION_SECRET: 'a-very-secure-session-secret-with-at-least-32-chars',
};

describe('validateEnv', () => {
  it('parses valid config and applies defaults', () => {
    const config = validateEnv(baseValidEnv);

    expect(config.NODE_ENV).toBe('development');
    expect(config.PORT).toBe(3000);
    expect(config.API_PREFIX).toBe('api/v1');
    expect(config.LOG_LEVEL).toBe('info');
    expect(config.CORS_ORIGIN).toBe('http://localhost:5173');
    expect(config.WORKER_TIMEOUT_MS).toBe(300000);
    expect(config.WORKER_MEMORY_MB).toBe(512);
    expect(config.ARTIFACTS_DIR).toBe('./artifacts');
    expect(config.BACKUP_DIR).toBe('./backups');
    expect(config.BACKUP_RETENTION_DAYS).toBe(14);
    expect(config.BACKUP_SCRIPT_PATH).toBeUndefined();
    expect(config.DEPLOY_WORKFLOW_PATH).toBeUndefined();
    expect(config.DATABASE_POOL_MAX).toBe(10);
    expect(config.DATABASE_CONNECTION_TIMEOUT_MS).toBe(5000);
    expect(config.DATABASE_RUN_MIGRATIONS).toBe(true);
    expect(config.DATABASE_MIGRATIONS_DIR).toBeUndefined();
    expect(config.LLM_MODEL).toBeUndefined();
    expect(config.LLM_BASE_URL).toBeUndefined();
    expect(config.LLM_TIMEOUT_MS).toBe(30000);
    expect(config.LLM_MAX_RETRIES).toBe(2);
  });

  it('parses database pool and migration settings accurately', () => {
    const config = validateEnv({
      ...baseValidEnv,
      DATABASE_POOL_MAX: '25',
      DATABASE_CONNECTION_TIMEOUT_MS: '8000',
      DATABASE_RUN_MIGRATIONS: 'false',
      DATABASE_MIGRATIONS_DIR: '/app/db/migrations',
    });

    expect(config.DATABASE_POOL_MAX).toBe(25);
    expect(config.DATABASE_CONNECTION_TIMEOUT_MS).toBe(8000);
    expect(config.DATABASE_RUN_MIGRATIONS).toBe(false);
    expect(config.DATABASE_MIGRATIONS_DIR).toBe('/app/db/migrations');
  });

  it('rejects invalid DATABASE_RUN_MIGRATIONS value', () => {
    expect(() =>
      validateEnv({
        ...baseValidEnv,
        DATABASE_RUN_MIGRATIONS: 'maybe',
      }),
    ).toThrow(/DATABASE_RUN_MIGRATIONS/);
  });

  it('normalizes slashes around API_PREFIX and coerces numeric env vars', () => {
    const config = validateEnv({
      ...baseValidEnv,
      NODE_ENV: 'production',
      PORT: '8080',
      API_PREFIX: '/api/v2/',
      WORKER_TIMEOUT_MS: '60000',
      WORKER_MEMORY_MB: '1024',
      LLM_PROVIDER: 'openai',
      LLM_API_KEY: 'sk-test-key',
      LLM_MODEL: 'gpt-4o',
      LLM_BASE_URL: 'https://llm.example.com/v1',
      LLM_TIMEOUT_MS: '45000',
      LLM_MAX_RETRIES: '3',
    });

    expect(config.NODE_ENV).toBe('production');
    expect(config.PORT).toBe(8080);
    expect(config.API_PREFIX).toBe('api/v2');
    expect(config.WORKER_TIMEOUT_MS).toBe(60000);
    expect(config.WORKER_MEMORY_MB).toBe(1024);
    expect(config.LLM_PROVIDER).toBe('openai');
    expect(config.LLM_API_KEY).toBe('sk-test-key');
    expect(config.LLM_MODEL).toBe('gpt-4o');
    expect(config.LLM_BASE_URL).toBe('https://llm.example.com/v1');
    expect(config.LLM_TIMEOUT_MS).toBe(45000);
    expect(config.LLM_MAX_RETRIES).toBe(3);
  });

  it('rejects missing required variables', () => {
    expect(() => validateEnv({})).toThrow(/Invalid environment configuration/);
  });

  it('rejects invalid DATABASE_URL protocol', () => {
    expect(() =>
      validateEnv({
        ...baseValidEnv,
        DATABASE_URL: 'mysql://localhost:3306/db',
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it('rejects invalid REDIS_URL protocol', () => {
    expect(() =>
      validateEnv({
        ...baseValidEnv,
        REDIS_URL: 'http://localhost:6379',
      }),
    ).toThrow(/REDIS_URL/);
  });

  it('rejects short SESSION_SECRET', () => {
    expect(() =>
      validateEnv({
        ...baseValidEnv,
        SESSION_SECRET: 'too-short',
      }),
    ).toThrow(/SESSION_SECRET/);
  });

  it('validates empty optional values as undefined', () => {
    const config = validateEnv({
      ...baseValidEnv,
      GITHUB_CLIENT_ID: '',
      LLM_PROVIDER: '',
      LLM_API_KEY: '   ',
    });

    expect(config.GITHUB_CLIENT_ID).toBeUndefined();
    expect(config.LLM_PROVIDER).toBeUndefined();
    expect(config.LLM_API_KEY).toBeUndefined();
  });

  it('validates the co-located .env.example template', () => {
    const examplePath = join(__dirname, '.env.example');
    const content = readFileSync(examplePath, 'utf8');
    const parsed: Record<string, string> = {};

    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIndex = trimmed.indexOf('=');
      if (eqIndex === -1) continue;
      const key = trimmed.slice(0, eqIndex).trim();
      const value = trimmed.slice(eqIndex + 1).trim();
      parsed[key] = value;
    }

    const config = validateEnv(parsed);
    expect(config.PORT).toBe(3000);
    expect(config.API_PREFIX).toBe('api/v1');
  });
});
