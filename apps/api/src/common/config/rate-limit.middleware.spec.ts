import { createRateLimitMiddleware } from './rate-limit.middleware';

function createMockRes() {
  const headers = new Map<string, string>();
  let statusCode = 200;
  let body: unknown;

  const res = {
    setHeader(name: string, value: string | number) {
      headers.set(name.toLowerCase(), String(value));
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  };

  return {
    res,
    headers,
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

describe('createRateLimitMiddleware', () => {
  it('allows requests within the window and emits rate limit headers', () => {
    const middleware = createRateLimitMiddleware({
      windowMs: 60_000,
      maxRequests: 2,
      now: () => 1_700_000_000_000,
    });

    const first = createMockRes();
    let nextCalled = 0;
    middleware({ path: '/api/v1/rbac/roles', ip: '10.0.0.1' }, first.res, () => {
      nextCalled += 1;
    });

    expect(nextCalled).toBe(1);
    expect(first.headers.get('x-ratelimit-limit')).toBe('2');
    expect(first.headers.get('x-ratelimit-remaining')).toBe('1');
  });

  it('returns 429 with Retry-After once the limit is exceeded and resets after window', () => {
    let clock = 1_700_000_000_000;
    const middleware = createRateLimitMiddleware({
      windowMs: 10_000,
      maxRequests: 2,
      now: () => clock,
    });

    const next = vi.fn();
    middleware({ path: '/api/v1/auth/login', ip: '10.0.0.2' }, createMockRes().res, next);
    middleware({ path: '/api/v1/auth/login', ip: '10.0.0.2' }, createMockRes().res, next);

    const blocked = createMockRes();
    middleware({ path: '/api/v1/auth/login', ip: '10.0.0.2' }, blocked.res, next);

    expect(next).toHaveBeenCalledTimes(2);
    expect(blocked.getStatus()).toBe(429);
    expect(blocked.headers.get('retry-after')).toBe('10');
    expect(blocked.headers.get('x-ratelimit-remaining')).toBe('0');
    expect(blocked.getBody()).toMatchObject({
      statusCode: 429,
      error: 'Too Many Requests',
    });

    // Advance past the window and verify counter resets
    clock += 11_000;
    const afterReset = createMockRes();
    middleware({ path: '/api/v1/auth/login', ip: '10.0.0.2' }, afterReset.res, next);
    expect(next).toHaveBeenCalledTimes(3);
    expect(afterReset.headers.get('x-ratelimit-remaining')).toBe('1');
  });

  it('exempts health and metrics probe paths', () => {
    const middleware = createRateLimitMiddleware({
      windowMs: 60_000,
      maxRequests: 1,
    });

    const next = vi.fn();
    for (let i = 0; i < 5; i += 1) {
      middleware({ path: '/api/v1/health', ip: '10.0.0.3' }, createMockRes().res, next);
      middleware({ path: '/api/v1/metrics', ip: '10.0.0.3' }, createMockRes().res, next);
    }
    expect(next).toHaveBeenCalledTimes(10);
  });

  it('isolates counters per X-Forwarded-For client IP', () => {
    const middleware = createRateLimitMiddleware({
      windowMs: 60_000,
      maxRequests: 1,
    });

    const next = vi.fn();
    middleware(
      { path: '/api/v1/orgs', headers: { 'x-forwarded-for': '203.0.113.1, 10.0.0.1' } },
      createMockRes().res,
      next,
    );
    middleware(
      { path: '/api/v1/orgs', headers: { 'x-forwarded-for': '203.0.113.2' } },
      createMockRes().res,
      next,
    );
    expect(next).toHaveBeenCalledTimes(2);
  });
});
