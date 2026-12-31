const assert = require('node:assert/strict');
const net = require('node:net');
const test = require('node:test');
const {
  parseRedisUrl,
  pingRedis,
  createHealthServer,
  buildResourceLimits,
  buildNetworkPolicy,
  isHostAllowed,
  sanitizeWorkerEnv,
  redactSecrets,
  runWithTimeout,
  executeJob,
} = require('../src/worker');

test('parseRedisUrl parses valid redis URL with credentials and default port', () => {
  const parsed = parseRedisUrl('redis://user:pass@redis.internal');
  assert.deepEqual(parsed, {
    host: 'redis.internal',
    port: 6379,
    username: 'user',
    password: 'pass',
  });
});

test('parseRedisUrl rejects missing or non-redis URL', () => {
  assert.throws(() => parseRedisUrl(''), /REDIS_URL is required/);
  assert.throws(() => parseRedisUrl('http://localhost:6379'), /Unsupported REDIS_URL protocol/);
});

test('pingRedis returns pong when Redis responds with +PONG', async () => {
  const server = net.createServer((socket) => {
    socket.on('data', (chunk) => {
      if (chunk.toString('utf8').includes('PING')) {
        socket.write('+PONG\r\n');
      }
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const result = await pingRedis({ host: '127.0.0.1', port });
    assert.equal(result, 'pong');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('pingRedis rejects when Redis responds with error', async () => {
  const server = net.createServer((socket) => {
    socket.on('data', () => {
      socket.write('-ERR auth required\r\n');
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    await assert.rejects(() => pingRedis({ host: '127.0.0.1', port }), /ERR auth required/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('resource limits and network controls clamp bounds and block disallowed hosts', () => {
  const limits = buildResourceLimits({
    WORKER_TIMEOUT_MS: '99999999',
    WORKER_MEMORY_MB: '32',
    WORKER_CPU_LIMIT: '10',
    WORKER_MAX_PIDS: '5000',
  });
  assert.deepEqual(limits, {
    timeoutMs: 3600000,
    memoryMb: 64,
    cpus: 4,
    pidsLimit: 1024,
  });

  const nonePolicy = buildNetworkPolicy({ WORKER_NETWORK_POLICY: 'none' });
  assert.equal(isHostAllowed('github.com', nonePolicy), false);

  const allowlistPolicy = buildNetworkPolicy({
    WORKER_NETWORK_POLICY: 'allowlist',
    WORKER_ALLOWED_HOSTS: 'github.com, api.github.com',
  });
  assert.equal(isHostAllowed('github.com', allowlistPolicy), true);
  assert.equal(isHostAllowed('sub.github.com', allowlistPolicy), true);
  assert.equal(isHostAllowed('evil.example.com', allowlistPolicy), false);
  assert.equal(isHostAllowed('169.254.169.254', allowlistPolicy), false);
  assert.equal(isHostAllowed('127.0.0.1', allowlistPolicy), false);
});

test('sanitizeWorkerEnv strips sensitive keys and redactSecrets masks credentials', () => {
  const env = sanitizeWorkerEnv(
    {
      PATH: '/usr/bin',
      DATABASE_URL: 'postgresql://user:pass@db:5432/app',
      SESSION_SECRET: 'super-secret-value',
      NODE_ENV: 'production',
    },
    {
      SAFE_FLAG: '1',
      GITHUB_TOKEN: 'ghp_1234567890abcdef1234',
      API_KEY: 'sk-1234567890abcdef1234',
      CUSTOM_PASSWORD: 'hidden',
    },
  );
  assert.equal(env.PATH, '/usr/bin');
  assert.equal(env.SAFE_FLAG, '1');
  assert.equal(env.DATABASE_URL, undefined);
  assert.equal(env.SESSION_SECRET, undefined);
  assert.equal(env.GITHUB_TOKEN, undefined);
  assert.equal(env.API_KEY, undefined);
  assert.equal(env.CUSTOM_PASSWORD, undefined);

  const masked = redactSecrets(
    'Connected to postgresql://admin:myPass@db:5432/app with Bearer abcdefghijklmnop and sk-1234567890abcdef1234',
    ['mySecretToken'],
  );
  assert.equal(masked.includes('myPass'), false);
  assert.equal(masked.includes('sk-1234567890abcdef1234'), false);
  assert.equal(masked.includes('abcdefghijklmnop'), false);
  assert.equal(masked.includes('[REDACTED]'), true);
});

test('runWithTimeout and executeJob enforce timeout and network policy', async () => {
  const timedOut = await runWithTimeout(
    (signal) =>
      new Promise((resolve) => {
        const timer = setTimeout(() => resolve('late'), 5000);
        signal.addEventListener('abort', () => clearTimeout(timer));
      }),
    1000,
  );
  assert.equal(timedOut.status, 'timeout');
  assert.equal(timedOut.timedOut, true);

  const blocked = await executeJob(
    { targetHost: '169.254.169.254', env: { SESSION_SECRET: 'leak' } },
    async () => 'should-not-run',
    {
      networkPolicy: buildNetworkPolicy({
        WORKER_NETWORK_POLICY: 'allowlist',
        WORKER_ALLOWED_HOSTS: 'github.com',
      }),
      resourceLimits: buildResourceLimits({ WORKER_MEMORY_MB: '256' }),
    },
  );
  assert.equal(blocked.status, 'failed');
  assert.match(blocked.error, /blocked host/);
  assert.equal(blocked.policy.secretsStripped, true);
  assert.equal(blocked.policy.memoryMb, 256);

  const ok = await executeJob(
    { env: { SAFE_VAR: 'yes', DATABASE_URL: 'secret' } },
    async ({ env }) => ({ hasSafe: env.SAFE_VAR === 'yes', hasDb: Boolean(env.DATABASE_URL) }),
    {
      networkPolicy: buildNetworkPolicy({ WORKER_NETWORK_POLICY: 'none' }),
      resourceLimits: buildResourceLimits({}),
    },
  );
  assert.equal(ok.status, 'completed');
  assert.deepEqual(ok.value, { hasSafe: true, hasDb: false });
});

test('createHealthServer returns 200 with controls metadata when check passes and 503 when it fails', async () => {
  let healthy = true;
  const server = createHealthServer(async () => {
    if (!healthy) {
      throw new Error('redis down');
    }
    return 'pong';
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const okRes = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.status, 'ok');
    assert.equal(okJson.redis, 'pong');
    assert.equal(okJson.controls.networkPolicy, 'none');
    assert.equal(okJson.controls.secretsProtection.envSanitization, true);
    assert.equal(okJson.controls.secretsProtection.outputRedaction, true);

    healthy = false;
    const failRes = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(failRes.status, 503);
    const failJson = await failRes.json();
    assert.equal(failJson.status, 'error');
    assert.equal(failJson.error, 'redis down');

    const notFoundRes = await fetch(`http://127.0.0.1:${port}/unknown`);
    assert.equal(notFoundRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
