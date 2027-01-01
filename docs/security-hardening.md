# Security Hardening Review (T121)

**Platform:** TeatPilot AI (TesyPilot AI)  
**Scope:** `apps/api`, `apps/web`, `docker-compose.yml`, and runtime secret/header configuration  
**Date:** 2027-01-01  

## 1. Summary of Actions Applied

1. **HTTP Security Headers hardened (`apps/api/src/main.ts`, `apps/web/nginx.conf`)**
   - Added `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` on API responses.
   - Added `Permissions-Policy: camera=(), microphone=(), geolocation=()` on both API and web proxy responses.
   - Added `X-DNS-Prefetch-Control: off` on both API and web proxy responses.
   - Added `Cross-Origin-Resource-Policy: same-origin` on API responses.
   - Retained `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: strict-origin-when-cross-origin`.

2. **API Rate Limiting middleware implemented (`apps/api/src/common/config/rate-limit.middleware.ts`)**
   - Registered globally in `apps/api/src/main.ts` with configurable window (`DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000`) and cap (`DEFAULT_RATE_LIMIT_MAX_REQUESTS = 1_000`).
   - Keys clients by the first IP in `X-Forwarded-For` (falling back to `req.ip`).
   - Emits standard `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset` headers.
   - Returns HTTP `429 Too Many Requests` with `Retry-After` and structured JSON envelope when exceeded.
   - Exempts `/api/v1/health` and `/api/v1/metrics` probes so orchestrator healthchecks and Prometheus scrapers are never throttled.
   - Prunes expired buckets when map size exceeds 10,000 entries to prevent unbounded memory growth.
   - Covered by unit tests in `apps/api/src/common/config/rate-limit.middleware.spec.ts`.

3. **Smoke Verification Extended (`scripts/smoke.sh`)**
   - Verifies `Content-Security-Policy`, `Permissions-Policy`, `X-DNS-Prefetch-Control`, and `Cross-Origin-Resource-Policy` headers on `/api/v1/health`.
   - Verifies `X-RateLimit-Limit` and `X-RateLimit-Remaining` headers on `/api/v1/rbac/roles`.

## 2. OWASP Top 10 (2021) Assessment

| Category | Status | Evidence / Control in Repository |
| --- | --- | --- |
| A01: Broken Access Control | Mitigated | `RbacGuard` (`apps/api/src/common/rbac/rbac.guard.ts`) enforces session authentication, `X-Organization-Id` validation, tenant membership checks (`403` on non-member), and role hierarchy (`admin`, `developer`, `qa_engineer`, `viewer`). Cross-org endpoints return `404`/`403`. Verified by `apps/api/test/tenant-isolation.spec.ts` and `scripts/smoke.sh`. |
| A02: Cryptographic Failures | Mitigated | AES-256-GCM encryption at rest (`enc:v1:...`) in `apps/api/src/common/config/encryption.util.ts` with round-trip verification exposed via `GET /api/v1/health/nfr`. Session tokens are generated with cryptographic randomness and hashed with HMAC/SHA before storage (`apps/api/src/auth/password.util.ts`). HSTS enforced on API and web nginx proxy. |
| A03: Injection | Mitigated | Parameterized PostgreSQL queries via `DatabaseService`; strict Zod environment validation (`env.schema.ts`); global `AppValidationPipe` (`apps/api/src/app.module.ts`); no raw HTML rendering with untrusted data in React components. |
| A04: Insecure Design | Mitigated | Human-in-the-loop safety gates for AI-generated tests (never auto-saved without approval) and test repair patches (never auto-merged). Explicit finding distinction between `confirmed_failure` and `ai_potential` with required confidence scores (NFR-012). |
| A05: Security Misconfiguration | Mitigated | Hardened HTTP security headers on API & nginx proxy; explicit `CORS_ORIGIN` configuration; `GlobalExceptionFilter` emits structured envelopes with `requestId` without leaking stack traces; `rawBody: true` enabled strictly for webhook HMAC verification. |
| A06: Vulnerable & Outdated Components | Monitored | Automated security scan module (`apps/api/src/security`) integrates `osv-scanner` findings and severity policies. Keep npm dependencies updated via lockfile review. |
| A07: Identification & Authentication Failures | Mitigated | Strong password validation rules in `authValidation.ts`, session expiration checks, revocation on logout (`204`), duplicate account protection (`409`), and invalid credential rejection (`401`). Rate limiting middleware protects endpoints against brute-force bursts. |
| A08: Software & Data Integrity Failures | Mitigated | GitHub webhooks require valid HMAC-SHA256 signatures (`X-Hub-Signature-256`); invalid signatures return `401`. Duplicate deliveries are deduplicated idempotently by `X-GitHub-Delivery`. Backup/restore scripts verify SHA-256 checksums (`db/backup/restore.sh --verify-only`). |
| A09: Security Logging & Monitoring Failures | Mitigated | Structured JSON logger (`StructuredLoggerService`) with automatic redaction (`redactValue` / `redactString` in `secrets.ts`) masking passwords, tokens, API keys, cookies, and DB/Redis credentials in URLs. Every response returns `X-Request-Id` and `X-Trace-Id`. Prometheus metrics & telemetry retain 90-day policy metadata. |
| A10: Server-Side Request Forgery (SSRF) | Partial / Review | `GITHUB_API_URL`, `LLM_BASE_URL`, and `ALERT_WEBHOOK_URL` are validated for protocol (`http:`/`https:`) in `env.schema.ts`. Production deployments should restrict outbound egress to approved domains/CIDRs and deny cloud metadata endpoints (`169.254.169.254`). |

## 3. Secret Management & Rotation Runbook

All secrets are loaded via environment variables and validated at startup by `validateEnv` (`apps/api/src/common/config/env.schema.ts`). `SecretsService` exposes masked metadata previews only (`****<last4>`).

| Secret | Required | Rotation Cadence | Rotation Procedure |
| --- | --- | --- | --- |
| `SESSION_SECRET` | Yes (>= 32 chars) | 90 days | Generate `openssl rand -base64 48`, deploy updated env var to API service, restart API. Note: rotating invalidates active session tokens (users re-authenticate). |
| `DATA_ENCRYPTION_KEY` | Optional (>= 32 chars; falls back to `SESSION_SECRET` when unset) | 180 days | Generate new key, decrypt existing `enc:v1:` envelopes with old key, re-encrypt with new key, update env var, verify `GET /api/v1/health/nfr` reports `roundTripVerified: true`. |
| `GITHUB_WEBHOOK_SECRET` | Recommended | 90 days | Rotate secret in GitHub App settings, update `GITHUB_WEBHOOK_SECRET` in API environment, restart API, verify signed webhook delivery returns `200` and stale signature returns `401`. |
| `GITHUB_CLIENT_SECRET` | Optional (OAuth) | 180 days | Generate new OAuth secret in GitHub, update env var, restart API, verify `/api/v1/auth/github/status`, revoke old secret in GitHub. |
| `LLM_API_KEY` | Optional (AI features) | 90 days | Issue new provider key, update env var, restart API, confirm generation endpoint succeeds, revoke old key. |
| `INTERNAL_WORKER_TOKEN` | Recommended in prod | 90 days | Rotate shared secret across API and all execution workers during maintenance window; verify `POST /api/v1/internal/executions/:executionId/results`. |
| `DATABASE_URL` | Yes | 90–180 days | Provision new DB password on PostgreSQL role, update `DATABASE_URL` secret, rolling-restart API and workers, revoke old DB password, confirm `/api/v1/health/database`. |
| `REDIS_URL` | Yes | 90–180 days | Rotate Redis ACL password, update `REDIS_URL`, restart API and workers, confirm `/api/v1/health/cache` returns `PONG`. |

## 4. Residual Risks & Follow-Up Recommendations

- **Distributed Rate Limiting:** The current rate limiter uses process-local memory. For multi-replica horizontal scaling behind a load balancer, swap the store to Redis (`REDIS_URL`) so limits are enforced globally across API replicas.
- **Per-Route Auth Rate Limits:** Consider applying a stricter dedicated bucket (e.g., 20 req / 15 min per IP + email) specifically on `/api/v1/auth/login` and `/api/v1/auth/register` in production ingress.
- **CSP for Web Frontend:** Add a tailored `Content-Security-Policy` header in `apps/web/nginx.conf` once static asset origins and font CDNs are finalized for production.
- **SSRF Egress Policy:** Restrict outbound container egress in Kubernetes/Docker production networks to disallow link-local and RFC1918 destinations for webhook/custom LLM URLs.
- **Secret Store Integration:** Replace plain environment variables in staging/production with a managed secret manager (AWS Secrets Manager, GCP Secret Manager, or Vault) synced at deploy time.
