const http = require('node:http');
const net = require('node:net');

function parseRedisUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('REDIS_URL is required');
  }
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
    throw new Error(`Unsupported REDIS_URL protocol: ${parsed.protocol}`);
  }
  return {
    host: parsed.hostname || '127.0.0.1',
    port: parsed.port ? Number(parsed.port) : 6379,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
  };
}

function encodeRespCommand(parts) {
  const lines = [`*${parts.length}`];
  for (const part of parts) {
    const str = String(part);
    lines.push(`$${Buffer.byteLength(str, 'utf8')}`);
    lines.push(str);
  }
  return `${lines.join('\r\n')}\r\n`;
}

function pingRedis(redisConfig, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({
      host: redisConfig.host,
      port: redisConfig.port,
    });

    let settled = false;
    let buffer = '';
    let waitingForAuth = Boolean(redisConfig.password);

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) {
        reject(err);
      } else {
        resolve(value);
      }
    };

    socket.setTimeout(timeoutMs, () => {
      finish(new Error(`Redis PING timed out after ${timeoutMs}ms`));
    });

    socket.on('error', (err) => {
      finish(err);
    });

    socket.on('connect', () => {
      if (waitingForAuth) {
        const authArgs = redisConfig.username
          ? ['AUTH', redisConfig.username, redisConfig.password]
          : ['AUTH', redisConfig.password];
        socket.write(encodeRespCommand(authArgs));
      } else {
        socket.write(encodeRespCommand(['PING']));
      }
    });

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lineEnd = buffer.indexOf('\r\n');
      if (lineEnd === -1) return;

      const line = buffer.slice(0, lineEnd);
      buffer = buffer.slice(lineEnd + 2);

      if (line.startsWith('-')) {
        finish(new Error(`Redis error: ${line.slice(1)}`));
        return;
      }

      if (waitingForAuth) {
        waitingForAuth = false;
        socket.write(encodeRespCommand(['PING']));
        return;
      }

      if (line === '+PONG') {
        finish(null, 'pong');
      } else {
        finish(new Error(`Unexpected Redis PING response: ${line}`));
      }
    });
  });
}

function createHealthServer(checkRedisFn) {
  return http.createServer(async (req, res) => {
    if (req.url === '/health' && req.method === 'GET') {
      try {
        const redis = await checkRedisFn();
        const body = JSON.stringify({
          status: 'ok',
          service: 'worker',
          redis,
          uptimeSeconds: Math.floor(process.uptime()),
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(body);
      } catch (err) {
        const body = JSON.stringify({
          status: 'error',
          service: 'worker',
          error: err instanceof Error ? err.message : 'Redis check failed',
        });
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(body);
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'not_found' }));
  });
}

async function startWorker() {
  const redisConfig = parseRedisUrl(process.env.REDIS_URL);
  const healthPort = Number(process.env.WORKER_HEALTH_PORT || 3001);

  const server = createHealthServer(() => pingRedis(redisConfig));

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(healthPort, '0.0.0.0', resolve);
  });

  console.log(
    JSON.stringify({
      level: 'info',
      service: 'worker',
      message: 'TeatPilot worker base started',
      healthPort,
      redisHost: redisConfig.host,
      redisPort: redisConfig.port,
    }),
  );

  const shutdown = (signal) => {
    console.log(
      JSON.stringify({ level: 'info', service: 'worker', message: `Received ${signal}` }),
    );
    server.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

if (require.main === module) {
  startWorker().catch((err) => {
    console.error(
      JSON.stringify({
        level: 'error',
        service: 'worker',
        message: err instanceof Error ? err.message : String(err),
      }),
    );
    process.exit(1);
  });
}

module.exports = {
  parseRedisUrl,
  pingRedis,
  createHealthServer,
};
