import { z } from 'zod';

export const GITHUB_ACCOUNT_TYPES = ['Organization', 'User'] as const;
export const GITHUB_INSTALLATION_STATUSES = ['active', 'pending', 'suspended', 'removed'] as const;
export const REPOSITORY_SYNC_STATUSES = ['idle', 'pending', 'syncing', 'synced', 'error'] as const;
export const REPOSITORY_EVENT_TYPES = [
  'push',
  'pull_request',
  'ping',
  'installation',
  'repository',
  'other',
] as const;

const branchNameSchema = z
  .string()
  .trim()
  .min(1, 'Branch name cannot be empty')
  .max(255, 'Branch name is too long')
  .regex(/^[a-zA-Z0-9._/-]+$/, 'Branch name contains invalid characters');

export const registerInstallationSchema = z.object({
  githubInstallationId: z
    .string()
    .trim()
    .min(1, 'GitHub installation ID is required')
    .max(64),
  accountLogin: z
    .string()
    .trim()
    .min(1, 'GitHub account login is required')
    .max(255),
  accountType: z.enum(GITHUB_ACCOUNT_TYPES).default('Organization'),
  status: z.enum(GITHUB_INSTALLATION_STATUSES).default('active'),
  permissions: z.record(z.string(), z.unknown()).optional(),
});

export const connectRepositorySchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/, 'fullName must be in "owner/repo" format')
      .optional(),
    owner: z.string().trim().min(1).max(255).optional(),
    name: z.string().trim().min(1).max(255).optional(),
    githubRepoId: z.string().trim().min(1).max(64).optional(),
    installationId: z.string().uuid('installationId must be a valid UUID').optional(),
    defaultBranch: branchNameSchema.default('main'),
    selectedBranches: z.array(branchNameSchema).min(1).max(50).optional(),
    isSelected: z.boolean().default(true),
    isPrivate: z.boolean().default(true),
  })
  .refine(
    (data) => Boolean(data.fullName || (data.owner && data.name)),
    'Either fullName ("owner/repo") or both owner and name are required',
  );

export const updateRepositorySchema = z
  .object({
    defaultBranch: branchNameSchema.optional(),
    selectedBranches: z.array(branchNameSchema).min(1).max(50).optional(),
    isSelected: z.boolean().optional(),
    syncStatus: z.enum(REPOSITORY_SYNC_STATUSES).optional(),
    syncError: z.string().max(1000).nullable().optional(),
  })
  .refine(
    (data) =>
      data.defaultBranch !== undefined ||
      data.selectedBranches !== undefined ||
      data.isSelected !== undefined ||
      data.syncStatus !== undefined ||
      data.syncError !== undefined,
    'At least one field must be provided to update the repository',
  );

export const listEventsQuerySchema = z.object({
  eventType: z.enum(REPOSITORY_EVENT_TYPES).optional(),
  branch: z.string().trim().min(1).max(255).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const syncRepositorySchema = z.object({
  triggerType: z.enum(['manual', 'scheduled']).default('manual'),
  branches: z
    .array(
      z.object({
        name: branchNameSchema,
        headSha: z.string().trim().min(1).max(64).nullable().optional(),
      }),
    )
    .max(100)
    .optional(),
  commits: z
    .array(
      z.object({
        sha: z.string().trim().min(1).max(64),
        branch: branchNameSchema.optional(),
        message: z.string().max(2000).default(''),
        authorName: z.string().max(255).nullable().optional(),
        committedAt: z.string().datetime().nullable().optional(),
        addedFiles: z.array(z.string().min(1).max(512)).max(500).default([]),
        modifiedFiles: z.array(z.string().min(1).max(512)).max(500).default([]),
        removedFiles: z.array(z.string().min(1).max(512)).max(500).default([]),
      }),
    )
    .max(200)
    .optional(),
});

export const listCommitsQuerySchema = z.object({
  branch: z.string().trim().min(1).max(255).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const compareRefsQuerySchema = z.object({
  base: z.string().trim().min(1, 'base ref or commit SHA is required').max(255),
  head: z.string().trim().min(1, 'head ref or commit SHA is required').max(255),
});
