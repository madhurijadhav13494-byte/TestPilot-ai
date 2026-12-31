import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from './env.schema';
import {
  REDACTED_VALUE,
  SecretsService,
  isSensitiveKey,
  maskSecret,
  redactString,
  redactValue,
} from './secrets';

describe('secrets management (environment-based)', () => {
  const validConfig = {
    NODE_ENV: 'test',
    SESSION_SECRET: 'super-secret-session-token-that-is-32-chars-long',
    DATABASE_URL: 'postgresql://teatpilot:dbpass123@postgres:5432/teatpilot',
    REDIS_URL: 'redis://:redispass@redis:6379',
    GITHUB_CLIENT_SECRET: 'gh-secret-value-9876',
    GITHUB_WEBHOOK_SECRET: '',
    LLM_API_KEY: undefined,
    ALERT_WEBHOOK_URL: undefined,
  } as unknown as EnvConfig;

  it('reads required and optional secrets without exposing raw values in status output', () => {
    const secrets = new SecretsService(new ConfigService<EnvConfig, true>(validConfig));

    expect(secrets.hasSecret('SESSION_SECRET')).toBe(true);
    expect(secrets.getSecret('SESSION_SECRET')).toBe(validConfig.SESSION_SECRET);
    expect(secrets.hasSecret('GITHUB_CLIENT_SECRET')).toBe(true);
    expect(secrets.hasSecret('GITHUB_WEBHOOK_SECRET')).toBe(false);
    expect(secrets.getOptionalSecret('LLM_API_KEY')).toBeUndefined();
    expect(secrets.getMaskedSecret('GITHUB_CLIENT_SECRET')).toBe('****9876');

    const status = secrets.getStatus();
    expect(status.status).toBe('ok');
    expect(status.source).toBe('environment');
    expect(status.requiredCount).toBe(3);
    expect(status.optionalConfiguredCount).toBe(1);
    expect(status.loadedCount).toBe(4);
    expect(status.missingRequired).toEqual([]);

    const serialized = JSON.stringify(status);
    expect(serialized).not.toContain('super-secret-session-token-that-is-32-chars-long');
    expect(serialized).not.toContain('dbpass123');
    expect(serialized).not.toContain('redispass');
    expect(serialized).not.toContain('gh-secret-value-9876');
  });

  it('reports error status and throws when required secrets are missing or too short', () => {
    const secrets = new SecretsService(
      new ConfigService<EnvConfig, true>({
        SESSION_SECRET: 'too-short',
        DATABASE_URL: '',
      } as unknown as EnvConfig),
    );

    expect(() => secrets.getSecret('SESSION_SECRET')).toThrow(/at least 32 characters/);
    expect(() => secrets.getSecret('DATABASE_URL')).toThrow(/Missing required secret: DATABASE_URL/);

    const status = secrets.getStatus();
    expect(status.status).toBe('error');
    expect(status.missingRequired).toEqual(['SESSION_SECRET', 'DATABASE_URL', 'REDIS_URL']);
  });

  it('masks secrets and redacts sensitive keys and connection-string passwords', () => {
    expect(maskSecret('short')).toBe('****');
    expect(maskSecret('1234567890abcd')).toBe('****abcd');
    expect(isSensitiveKey('passwordHash')).toBe(true);
    expect(isSensitiveKey('authorization')).toBe(true);
    expect(isSensitiveKey('sessionToken')).toBe(true);
    expect(isSensitiveKey('requestId')).toBe(false);

    expect(redactString('postgresql://user:supersecret@db:5432/app')).toBe(
      `postgresql://user:${REDACTED_VALUE}@db:5432/app`,
    );

    const circular: Record<string, unknown> = { ok: true, secret: 'top-secret' };
    circular.self = circular;

    const redacted = redactValue({
      user: 'alice',
      password: 'Password123!',
      nested: {
        api_key: 'sk-123456',
        url: 'redis://default:rpass@cache:6379',
      },
      circular,
    }) as Record<string, unknown>;

    expect(redacted.user).toBe('alice');
    expect(redacted.password).toBe(REDACTED_VALUE);
    expect((redacted.nested as Record<string, unknown>).api_key).toBe(REDACTED_VALUE);
    expect((redacted.nested as Record<string, unknown>).url).toBe(
      `redis://default:${REDACTED_VALUE}@cache:6379`,
    );
    expect((redacted.circular as Record<string, unknown>).secret).toBe(REDACTED_VALUE);
    expect((redacted.circular as Record<string, unknown>).self).toBe('[Circular]');
  });
});
