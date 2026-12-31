export { RbacModule } from './rbac.module';
export { RbacService } from './rbac.service';
export { RbacGuard } from './rbac.guard';
export { RbacController } from './rbac.controller';
export {
  CurrentOrganization,
  OrganizationId,
  RequireOrganization,
  Roles,
} from './rbac.decorators';
export {
  assertSameOrganization,
  assertValidOrganizationId,
  extractOrganizationId,
  requireOrganizationContext,
} from './organization-context';
export {
  ORGANIZATION_ID_HEADER,
  ORGANIZATION_ROLES,
  ORG_REQUIRED_METADATA_KEY,
  ROLES_METADATA_KEY,
  ROLE_DESCRIPTIONS,
  ROLE_HIERARCHY,
  ROLE_LABELS,
  hasAnyRole,
  hasMinimumRole,
  isOrganizationRole,
  isValidUuid,
} from './rbac.constants';
export type { OrganizationRole } from './rbac.constants';
export type {
  ExtractedOrganizationId,
  OrganizationContext,
  OrganizationIdSource,
  OrganizationMembership,
  OrganizationScopedRequest,
  RbacContextResponse,
  RbacMembershipsResponse,
  RbacRolesResponse,
  RbacStatusPayload,
} from './rbac.types';
