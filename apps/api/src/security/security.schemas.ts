import { z } from 'zod';

const optionalHttpUrlSchema = z
  .string()
  .trim()
  .max(1024)
  .transform((value) => (value.length === 0 ? undefined : value))
  .refine(
    (value) => {
      if (!value) return true;
      try {
        const parsed = new URL(value);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    'targetUrl must be a valid http:// or https:// URL',
  )
  .optional();

export const createSecurityScanSchema = z.object({
  environment: z
    .enum(['local', 'dev', 'staging', 'ci', 'production'])
    .default('staging'),
  targetUrl: optionalHttpUrlSchema,
  branch: z.string().trim().min(1).max(255).default('main'),
  commitSha: z.string().trim().max(128).optional(),
  scanners: z
    .array(z.enum(['semgrep', 'gitleaks', 'osv-scanner', 'trivy']))
    .min(1)
    .transform((items) => Array.from(new Set(items)))
    .default(['semgrep', 'gitleaks', 'osv-scanner', 'trivy']),
  authorized: z.boolean().default(false),
  destructiveTestingRequested: z.boolean().default(false),
  allowedHosts: z.array(z.string().trim().min(1)).max(50).default([]),
  sourceFiles: z
    .array(
      z.object({
        path: z.string().trim().min(1).max(512),
        content: z.string().max(200000),
      }),
    )
    .max(200)
    .default([]),
  dependencies: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(255),
        version: z.string().trim().min(1).max(128),
        filePath: z.string().trim().max(512).optional(),
      }),
    )
    .max(500)
    .default([]),
  containers: z
    .array(
      z.object({
        image: z.string().trim().min(1).max(512),
        filePath: z.string().trim().max(512).optional(),
      }),
    )
    .max(100)
    .default([]),
});

export const securityFindingsFilterSchema = z.object({
  severity: z.enum(['critical', 'high', 'medium', 'low', 'info']).optional(),
  category: z
    .enum([
      'secret',
      'insecure_config',
      'sql_injection',
      'xss',
      'auth',
      'dependency_vulnerability',
      'container_vulnerability',
      'other',
    ])
    .optional(),
  scanner: z
    .enum(['semgrep', 'gitleaks', 'osv-scanner', 'trivy', 'policy-engine'])
    .optional(),
  kind: z.enum(['confirmed_failure', 'ai_potential']).optional(),
});
