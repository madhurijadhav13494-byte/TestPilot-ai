const http = require('node:http');
const net = require('node:net');

const DEFAULT_TIMEOUT_MS = 300000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 3600000;
const DEFAULT_MEMORY_MB = 512;
const MIN_MEMORY_MB = 64;
const MAX_MEMORY_MB = 4096;
const DEFAULT_CPU_LIMIT = 1.0;
const MIN_CPU_LIMIT = 0.25;
const MAX_CPU_LIMIT = 4.0;
const DEFAULT_MAX_PIDS = 128;

const NETWORK_POLICIES = new Set(['none', 'restricted', 'allowlist']);

const SENSITIVE_ENV_KEY_PATTERN =
  /(secret|password|passwd|pwd|token|api[_-]?key|private[_-]?key|credential|database_url|postgres_password|session_secret|github_client_secret|github_webhook_secret|llm_api_key|aws_secret|aws_access_key)/i;

const SECRET_VALUE_PATTERNS = [
  /((?:postgres(?:ql)?|rediss?|mysql|mongodb(?:\+srv)?):\/\/[^:\s/]+:)([^@\s]+)(@)/gi,
  /(gh[pousr]_[A-Za-z0-9_]{16,})/g,
  /(sk-[A-Za-z0-9_-]{16,})/g,
  /(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi,
];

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

function clampNumber(value, fallback, min, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(Math.max(num, min), max);
}

function buildResourceLimits(env = process.env) {
  return {
    timeoutMs: Math.round(
      clampNumber(env.WORKER_TIMEOUT_MS, DEFAULT_TIMEOUT_MS, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS),
    ),
    memoryMb: Math.round(
      clampNumber(env.WORKER_MEMORY_MB, DEFAULT_MEMORY_MB, MIN_MEMORY_MB, MAX_MEMORY_MB),
    ),
    cpus: Number(
      clampNumber(env.WORKER_CPU_LIMIT, DEFAULT_CPU_LIMIT, MIN_CPU_LIMIT, MAX_CPU_LIMIT).toFixed(2),
    ),
    pidsLimit: Math.round(clampNumber(env.WORKER_MAX_PIDS, DEFAULT_MAX_PIDS, 16, 1024)),
  };
}

function buildNetworkPolicy(env = process.env) {
  const rawPolicy = String(env.WORKER_NETWORK_POLICY || 'none').trim().toLowerCase();
  const policy = NETWORK_POLICIES.has(rawPolicy) ? rawPolicy : 'none';
  const rawHosts = String(env.WORKER_ALLOWED_HOSTS || '').trim();
  const allowedHosts = rawHosts
    ? rawHosts
        .split(',')
        .map((host) => host.trim().toLowerCase())
        .filter(Boolean)
    : [];

  return {
    mode: policy,
    allowedHosts,
    blockMetadataEndpoints: true,
    blockPrivateRanges: policy !== 'restricted',
  };
}

function isPrivateOrMetadataHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host) return true;
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host === 'metadata' ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0'
  ) {
    return true;
  }
  if (/^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) {
    return true;
  }
  const match172 = host.match(/^172\.(\d{1,3})\./);
  if (match172) {
    const octet = Number(match172[1]);
    if (octet >= 16 && octet <= 31) return true;
  }
  return false;
}

function isHostAllowed(hostname, networkPolicy) {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host) return false;
  if (!networkPolicy || networkPolicy.mode === 'none') {
    return false;
  }
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return false;
  }
  if (networkPolicy.mode === 'allowlist') {
    if (isPrivateOrMetadataHost(host)) return false;
    return networkPolicy.allowedHosts.some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`),
    );
  }
  if (networkPolicy.mode === 'restricted') {
    return !isPrivateOrMetadataHost(host);
  }
  return false;
}

function sanitizeWorkerEnv(sourceEnv = process.env, extraAllowedEnv = {}) {
  const clean = {};
  const safePassthrough = ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TERM', 'TMPDIR', 'NODE_ENV', 'TZ'];
  for (const key of safePassthrough) {
    if (typeof sourceEnv[key] === 'string' && sourceEnv[key].length > 0) {
      clean[key] = sourceEnv[key];
    }
  }

  for (const [key, value] of Object.entries(extraAllowedEnv || {})) {
    if (SENSITIVE_ENV_KEY_PATTERN.test(key)) {
      continue;
    }
    if (value !== undefined && value !== null) {
      clean[key] = String(value);
    }
  }

  return clean;
}

function redactSecrets(text, knownSecrets = []) {
  let output = String(text ?? '');
  for (const secret of knownSecrets) {
    if (typeof secret === 'string' && secret.length >= 4) {
      output = output.split(secret).join('[REDACTED]');
    }
  }
  output = output.replace(SECRET_VALUE_PATTERNS[0], '$1[REDACTED]$3');
  output = output.replace(SECRET_VALUE_PATTERNS[1], '[REDACTED]');
  output = output.replace(SECRET_VALUE_PATTERNS[2], '[REDACTED]');
  output = output.replace(SECRET_VALUE_PATTERNS[3], '$1[REDACTED]');
  return output;
}

async function runWithTimeout(taskFn, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const effectiveTimeoutMs = Math.round(
    clampNumber(timeoutMs, DEFAULT_TIMEOUT_MS, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS),
  );
  const controller = new AbortController();
  const startedAt = Date.now();
  let timer = null;

  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort(new Error(`Execution timed out after ${effectiveTimeoutMs}ms`));
      const err = new Error(`Execution timed out after ${effectiveTimeoutMs}ms`);
      err.code = 'ETIMEDOUT';
      reject(err);
    }, effectiveTimeoutMs);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  });

  try {
    const value = await Promise.race([Promise.resolve().then(() => taskFn(controller.signal)), timeoutPromise]);
    return {
      status: 'completed',
      timedOut: false,
      durationMs: Date.now() - startedAt,
      value,
    };
  } catch (err) {
    const timedOut = err && err.code === 'ETIMEDOUT';
    return {
      status: timedOut ? 'timeout' : 'failed',
      timedOut: Boolean(timedOut),
      durationMs: Date.now() - startedAt,
      error: redactSecrets(err instanceof Error ? err.message : String(err)),
    };
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

async function executeJob(job, runnerFn, options = {}) {
  const baseLimits = options.resourceLimits || buildResourceLimits(process.env);
  const networkPolicy = options.networkPolicy || buildNetworkPolicy(process.env);
  const timeoutMs = Math.min(
    clampNumber(job?.timeoutMs, baseLimits.timeoutMs, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS),
    baseLimits.timeoutMs,
  );
  const sanitizedEnv = sanitizeWorkerEnv(process.env, job?.env);

  if (job?.targetHost && !isHostAllowed(job.targetHost, networkPolicy)) {
    return {
      status: 'failed',
      timedOut: false,
      durationMs: 0,
      error: `Network policy '${networkPolicy.mode}' blocked host '${job.targetHost}'`,
      policy: {
        networkMode: networkPolicy.mode,
        timeoutMs,
        memoryMb: baseLimits.memoryMb,
        cpus: baseLimits.cpus,
        pidsLimit: baseLimits.pidsLimit,
        secretsStripped: true,
      },
    };
  }

  const outcome = await runWithTimeout(
    (signal) => runnerFn({ job, env: sanitizedEnv, signal, limits: baseLimits, networkPolicy }),
    timeoutMs,
  );

  return {
    ...outcome,
    policy: {
      networkMode: networkPolicy.mode,
      timeoutMs,
      memoryMb: baseLimits.memoryMb,
      cpus: baseLimits.cpus,
      pidsLimit: baseLimits.pidsLimit,
      secretsStripped: true,
    },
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

function createHealthServer(checkRedisFn, options = {}) {
  const resourceLimits = options.resourceLimits || buildResourceLimits(process.env);
  const networkPolicy = options.networkPolicy || buildNetworkPolicy(process.env);

  return http.createServer(async (req, res) => {
    if (req.url === '/health' && req.method === 'GET') {
      try {
        const redis = await checkRedisFn();
        const body = JSON.stringify({
          status: 'ok',
          service: 'worker',
          redis,
          uptimeSeconds: Math.floor(process.uptime()),
          controls: {
            networkPolicy: networkPolicy.mode,
            allowedHostsCount: networkPolicy.allowedHosts.length,
            blockMetadataEndpoints: networkPolicy.blockMetadataEndpoints,
            resourceLimits,
            secretsProtection: {
              envSanitization: true,
              outputRedaction: true,
              nonRootUser: process.getuid ? process.getuid() !== 0 : null,
            },
          },
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(body);
      } catch (err) {
        const body = JSON.stringify({
          status: 'error',
          service: 'worker',
          error: redactSecrets(err instanceof Error ? err.message : 'Redis check failed'),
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
  const resourceLimits = buildResourceLimits(process.env);
  const networkPolicy = buildNetworkPolicy(process.env);

  const server = createHealthServer(() => pingRedis(redisConfig), {
    resourceLimits,
    networkPolicy,
  });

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
      networkPolicy: networkPolicy.mode,
      resourceLimits,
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
        message: redactSecrets(err instanceof Error ? err.message : String(err)),
      }),
    );
    process.exit(1);
  });
}

module.exports = {
  parseRedisUrl,
  pingRedis,
  createHealthServer,
  buildResourceLimits,
  buildNetworkPolicy,
  isPrivateOrMetadataHost,
  isHostAllowed,
  sanitizeWorkerEnv,
  redactSecrets,
  runWithTimeout,
  executeJob,
};
