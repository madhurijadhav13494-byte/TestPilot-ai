const assert = require('node:assert/strict');
const net = require('node:net');
const test = require('node:test');
const { parseRedisUrl, pingRedis, createHealthServer } = require('../src/worker');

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

test('createHealthServer returns 200 when check passes and 503 when it fails', async () => {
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
