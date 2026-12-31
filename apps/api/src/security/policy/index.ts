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
  safeMode: 'passive_static_only' | 'non_destructive_active';
  reasons: string[];
  targetHost: string | null;
  evaluatedAt: string;
}

function extractHost(targetUrl?: string | null): string | null {
  if (!targetUrl) return null;
  try {
    return new URL(targetUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function evaluateSecurityExecutionPolicy(
  input: SecurityExecutionPolicyInput,
): SecurityExecutionPolicyDecision {
  const reasons: string[] = [];
  const targetHost = extractHost(input.targetUrl);
  const authorized = Boolean(input.authorized);
  const destructiveRequested = Boolean(input.destructiveTestingRequested);
  let allowed = true;
  let destructiveTestingBlocked = false;

  if (input.targetUrl && !targetHost) {
    allowed = false;
    reasons.push('Target URL is malformed and cannot be authorized for security scanning.');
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

  if (input.targetUrl && !authorized) {
    allowed = false;
    reasons.push(
      'Active target scanning requires explicit authorization confirming ownership of the target.',
    );
  }

  if (input.environment === 'production' && input.targetUrl && !authorized) {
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
    input.environment === 'production' || !input.targetUrl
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
    safeMode,
    reasons,
    targetHost,
    evaluatedAt: new Date().toISOString(),
  };
}
