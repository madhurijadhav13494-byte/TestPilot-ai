export interface GithubPermissionSpec {
  name: string;
  level: 'read' | 'write';
  reason: string;
}

export const GITHUB_APP_MINIMUM_PERMISSIONS: readonly GithubPermissionSpec[] = [
  {
    name: 'metadata',
    level: 'read',
    reason: 'Identify connected repositories, default branches, and repository IDs.',
  },
  {
    name: 'contents',
    level: 'read',
    reason:
      'Read source files, branches, and commits for analysis, synchronization, and branch comparison.',
  },
  {
    name: 'pull_requests',
    level: 'write',
    reason:
      'Read PR changed files and post optional PR comments with test result summaries (FR-010).',
  },
  {
    name: 'checks',
    level: 'write',
    reason: 'Post pull request test status updates via GitHub Checks API (FR-010).',
  },
] as const;

export const GITHUB_APP_EXCLUDED_PERMISSIONS: readonly string[] = [
  'administration',
  'contents:write',
  'secrets',
  'workflows',
  'deployments',
  'environments',
  'packages',
  'organization_administration',
] as const;

export const GITHUB_APP_WEBHOOK_EVENTS: readonly string[] = [
  'push',
  'pull_request',
  'ping',
  'installation',
  'repository',
] as const;

export const GITHUB_OAUTH_MIN_SCOPES: readonly string[] = ['read:org'] as const;

export interface GithubPermissionsManifest {
  principle: 'least_privilege';
  documentPath: string;
  repositoryPermissions: readonly GithubPermissionSpec[];
  permissionsMap: Record<string, 'read' | 'write'>;
  excludedPermissions: readonly string[];
  oauthFallbackScopes: readonly string[];
  webhookEvents: readonly string[];
  accessControls: {
    tenantIsolation: boolean;
    hmacWebhookVerification: boolean;
    failClosedWithoutSecret: boolean;
    readOnlySourceAccess: boolean;
  };
}

export function getGithubPermissionsManifest(): GithubPermissionsManifest {
  const permissionsMap: Record<string, 'read' | 'write'> = {};
  for (const perm of GITHUB_APP_MINIMUM_PERMISSIONS) {
    permissionsMap[perm.name] = perm.level;
  }

  return {
    principle: 'least_privilege',
    documentPath: 'apps/api/src/github/permissions.md',
    repositoryPermissions: GITHUB_APP_MINIMUM_PERMISSIONS,
    permissionsMap,
    excludedPermissions: GITHUB_APP_EXCLUDED_PERMISSIONS,
    oauthFallbackScopes: GITHUB_OAUTH_MIN_SCOPES,
    webhookEvents: GITHUB_APP_WEBHOOK_EVENTS,
    accessControls: {
      tenantIsolation: true,
      hmacWebhookVerification: true,
      failClosedWithoutSecret: true,
      readOnlySourceAccess: true,
    },
  };
}
