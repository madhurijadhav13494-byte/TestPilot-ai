import * as net from 'node:net';
import * as tls from 'node:tls';
import type { CacheHealthStatus } from './health.types';

function encodeRespCommand(args: string[]): string {
  const parts = [`*${args.length}\r\n`];
  for (const arg of args) {
    parts.push(`$${Buffer.byteLength(arg, 'utf8')}\r\n${arg}\r\n`);
  }
  return parts.join('');
}

export async function checkRedisHealth(
  redisUrl: string,
  timeoutMs = 2000,
): Promise<CacheHealthStatus> {
  const startedAt = Date.now();
  let parsed: URL;

  try {
    parsed = new URL(redisUrl);
    if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
      throw new Error(`Unsupported Redis protocol: ${parsed.protocol}`);
    }
  } catch (err) {
    return {
      status: 'error',
      type: 'redis',
      latencyMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  const host = parsed.hostname;
  const port = parsed.port ? Number(parsed.port) : 6379;
  const useTls = parsed.protocol === 'rediss:';
  const password = parsed.password ? decodeURIComponent(parsed.password) : undefined;
  const username = parsed.username ? decodeURIComponent(parsed.username) : undefined;

  return new Promise<CacheHealthStatus>((resolve) => {
    let settled = false;
    let buffer = '';
    let step: 'auth' | 'ping' = password ? 'auth' : 'ping';

    const finish = (result: CacheHealthStatus) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.destroy();
      resolve(result);
    };

    const socket = useTls
      ? tls.connect({ host, port, servername: host })
      : net.createConnection({ host, port });

    const timer = setTimeout(() => {
      finish({
        status: 'error',
        type: 'redis',
        latencyMs: Date.now() - startedAt,
        error: `Redis health check timed out after ${timeoutMs}ms`,
      });
    }, timeoutMs);

    const sendCurrentStep = () => {
      if (step === 'auth' && password) {
        const authArgs = username ? ['AUTH', username, password] : ['AUTH', password];
        socket.write(encodeRespCommand(authArgs));
      } else {
        socket.write(encodeRespCommand(['PING']));
      }
    };

    socket.on('connect', sendCurrentStep);
    socket.on('error', (err) => {
      finish({
        status: 'error',
        type: 'redis',
        latencyMs: Date.now() - startedAt,
        error: err.message,
      });
    });

    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const newlineIndex = buffer.indexOf('\r\n');
      if (newlineIndex === -1) {
        return;
      }

      const line = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 2);

      if (line.startsWith('-')) {
        finish({
          status: 'error',
          type: 'redis',
          latencyMs: Date.now() - startedAt,
          error: line.slice(1).trim() || 'Redis returned an error',
        });
        return;
      }

      if (step === 'auth') {
        if (line.startsWith('+OK')) {
          step = 'ping';
          sendCurrentStep();
        } else {
          finish({
            status: 'error',
            type: 'redis',
            latencyMs: Date.now() - startedAt,
            error: `Unexpected Redis AUTH response: ${line}`,
          });
        }
        return;
      }

      if (line.startsWith('+PONG')) {
        finish({
          status: 'ok',
          type: 'redis',
          latencyMs: Date.now() - startedAt,
          response: 'PONG',
        });
      } else {
        finish({
          status: 'error',
          type: 'redis',
          latencyMs: Date.now() - startedAt,
          error: `Unexpected Redis PING response: ${line}`,
        });
      }
    });
  });
}
