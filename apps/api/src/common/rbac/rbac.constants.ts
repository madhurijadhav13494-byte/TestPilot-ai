export const ORGANIZATION_ROLES = ['admin', 'developer', 'qa_engineer', 'viewer'] as const;

export type OrganizationRole = (typeof ORGANIZATION_ROLES)[number];

export const ROLES_METADATA_KEY = 'rbac:roles';
export const ORG_REQUIRED_METADATA_KEY = 'rbac:org_required';

export const ORGANIZATION_ID_HEADER = 'x-organization-id';

export const ROLE_LABELS: Record<OrganizationRole, string> = {
  admin: 'Admin',
  developer: 'Developer',
  qa_engineer: 'QA Engineer',
  viewer: 'Viewer',
};

export const ROLE_HIERARCHY: Record<OrganizationRole, number> = {
  viewer: 1,
  qa_engineer: 2,
  developer: 3,
  admin: 4,
};

export const ROLE_DESCRIPTIONS: Record<OrganizationRole, string> = {
  admin: 'Full organization administration, membership management, billing, and all project actions.',
  developer: 'Manage repositories, trigger analysis and tests, approve generated tests, and triage defects.',
  qa_engineer: 'Create and run test suites, review failures, manage regression and coverage workflows.',
  viewer: 'Read-only access to dashboards, test runs, reports, and organization resources.',
};

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isOrganizationRole(value: unknown): value is OrganizationRole {
  return (
    typeof value === 'string' &&
    (ORGANIZATION_ROLES as readonly string[]).includes(value)
  );
}

export function isValidUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function hasAnyRole(
  role: OrganizationRole,
  allowedRoles: readonly OrganizationRole[],
): boolean {
  return allowedRoles.includes(role);
}

export function hasMinimumRole(role: OrganizationRole, minimumRole: OrganizationRole): boolean {
  return ROLE_HIERARCHY[role] >= ROLE_HIERARCHY[minimumRole];
}
