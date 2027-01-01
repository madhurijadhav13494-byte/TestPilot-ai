export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  exemptPathPrefixes?: readonly string[];
  now?: () => number;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

interface RateLimitRequest {
  path?: string;
  originalUrl?: string;
  ip?: string;
  headers?: Record<string, string | string[] | undefined>;
}

interface RateLimitResponse {
  setHeader: (name: string, value: string | number) => void;
  status: (code: number) => RateLimitResponse;
  json: (body: unknown) => unknown;
}

export const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
export const DEFAULT_RATE_LIMIT_MAX_REQUESTS = 1_000;
export const DEFAULT_EXEMPT_PATH_PREFIXES = ['/api/v1/health', '/api/v1/metrics'] as const;

function resolveClientKey(req: RateLimitRequest): string {
  const forwarded = req.headers?.['x-forwarded-for'];
  const rawForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof rawForwarded === 'string' && rawForwarded.trim().length > 0) {
    return rawForwarded.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

function resolvePath(req: RateLimitRequest): string {
  const raw = req.path || req.originalUrl || '';
  return raw.split('?')[0] || '/';
}

export function createRateLimitMiddleware(options: Partial<RateLimitOptions> = {}) {
  const windowMs = options.windowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS;
  const maxRequests = options.maxRequests ?? DEFAULT_RATE_LIMIT_MAX_REQUESTS;
  const exemptPathPrefixes = options.exemptPathPrefixes ?? DEFAULT_EXEMPT_PATH_PREFIXES;
  const now = options.now ?? (() => Date.now());
  const buckets = new Map<string, RateLimitBucket>();

  return (req: RateLimitRequest, res: RateLimitResponse, next: () => void): void => {
    const pathname = resolvePath(req);
    if (exemptPathPrefixes.some((prefix) => pathname.startsWith(prefix))) {
      next();
      return;
    }

    const currentTime = now();
    const clientKey = resolveClientKey(req);

    // Periodically prune expired buckets to bound memory usage
    if (buckets.size > 10_000) {
      for (const [key, entry] of buckets) {
        if (entry.resetAt <= currentTime) {
          buckets.delete(key);
        }
      }
    }

    let bucket = buckets.get(clientKey);
    if (!bucket || bucket.resetAt <= currentTime) {
      bucket = { count: 0, resetAt: currentTime + windowMs };
      buckets.set(clientKey, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, maxRequests - bucket.count);
    const resetSeconds = Math.ceil((bucket.resetAt - currentTime) / 1000);

    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > maxRequests) {
      res.setHeader('Retry-After', String(Math.max(1, resetSeconds)));
      res.status(429).json({
        statusCode: 429,
        error: 'Too Many Requests',
        message: 'Rate limit exceeded. Please retry after the reset window.',
        retryAfterSeconds: Math.max(1, resetSeconds),
      });
      return;
    }

    next();
  };
}
