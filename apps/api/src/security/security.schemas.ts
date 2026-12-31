import { z } from 'zod';

export const createSecurityScanSchema = z.object({
  environment: z
    .enum(['local', 'dev', 'staging', 'ci', 'production'])
    .default('staging'),
  targetUrl: z
    .string()
    .trim()
    .max(1024)
    .optional(),
  branch: z.string().trim().min(1).max(255).default('main'),
  commitSha: z.string().trim().max(128).optional(),
  scanners: z
    .array(z.enum(['semgrep', 'gitleaks', 'osv-scanner', 'trivy']))
    .min(1)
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
