export type SecurityEnvironment = 'local' | 'dev' | 'staging' | 'ci' | 'production';

export interface SecurityExecutionPolicyInput {
  environment: SecurityEnvironment;
  targetUrl?: string | null;
  destructiveTestingRequested?: boolean;
  authorized?: boolean;
  authorizedBy?: string | null;
  allowedHosts?: string[];
}

export interface SecurityExecutionPolicyDecision {
  allowed: boolean;
  environment: SecurityEnvironment;
  authorized: boolean;
  authorizedBy: string | null;
  destructiveTestingBlocked: boolean;
  nonDestructiveGuaranteed?: boolean;
  safeMode: 'passive_static_only' | 'non_destructive_active';
  reasons: string[];
  targetHost: string | null;
  evaluatedAt: string;
}

function parseHttpUrl(targetUrl?: string | null): { valid: boolean; host: string | null; reason?: string } {
  const trimmed = targetUrl?.trim() ?? '';
  if (!trimmed) {
    return { valid: true, host: null };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        host: null,
        reason: 'Target URL must use http:// or https:// protocol.',
      };
    }
    return { valid: true, host: parsed.hostname.toLowerCase() };
  } catch {
    return {
      valid: false,
      host: null,
      reason: 'Target URL is malformed and cannot be authorized for security scanning.',
    };
  }
}

export function evaluateSecurityExecutionPolicy(
  input: SecurityExecutionPolicyInput,
): SecurityExecutionPolicyDecision {
  const reasons: string[] = [];
  const parsedUrl = parseHttpUrl(input.targetUrl);
  const targetHost = parsedUrl.host;
  const hasTargetUrl = Boolean(input.targetUrl && input.targetUrl.trim().length > 0);
  const authorized = Boolean(input.authorized);
  const destructiveRequested = Boolean(input.destructiveTestingRequested);
  let allowed = true;
  let destructiveTestingBlocked = false;

  if (!parsedUrl.valid) {
    allowed = false;
    reasons.push(parsedUrl.reason ?? 'Target URL is invalid.');
  }

  if (destructiveRequested) {
    destructiveTestingBlocked = true;
    if (input.environment === 'production') {
      allowed = false;
      reasons.push(
        'Destructive security testing against production environments is strictly prohibited.',
      );
    } else {
      reasons.push(
        'Destructive probes are disabled by policy; execution downgraded to safe non-destructive checks.',
      );
    }
  }

  if (hasTargetUrl && !authorized) {
    allowed = false;
    reasons.push(
      'Active target scanning requires explicit authorization confirming ownership of the target.',
    );
  }

  if (input.environment === 'production' && hasTargetUrl && !authorized) {
    allowed = false;
    reasons.push('Unapproved production target scans are blocked.');
  }

  if (
    targetHost &&
    Array.isArray(input.allowedHosts) &&
    input.allowedHosts.length > 0 &&
    !input.allowedHosts.some((host) => {
      const normalized = host.trim().toLowerCase();
      return normalized === targetHost || targetHost.endsWith(`.${normalized}`);
    })
  ) {
    allowed = false;
    reasons.push(`Target host "${targetHost}" is not in the authorized host allowlist.`);
  }

  const safeMode: SecurityExecutionPolicyDecision['safeMode'] =
    input.environment === 'production' || !hasTargetUrl
      ? 'passive_static_only'
      : 'non_destructive_active';

  if (allowed && reasons.length === 0) {
    reasons.push(
      safeMode === 'passive_static_only'
        ? 'Execution approved in passive static-only mode (no active or destructive probes).'
        : 'Execution approved for authorized non-destructive scanning.',
    );
  }

  return {
    allowed,
    environment: input.environment,
    authorized,
    authorizedBy: input.authorizedBy ?? null,
    destructiveTestingBlocked,
    nonDestructiveGuaranteed: true,
    safeMode,
    reasons,
    targetHost,
    evaluatedAt: new Date().toISOString(),
  };
}
