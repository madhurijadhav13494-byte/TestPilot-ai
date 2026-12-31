import { z } from 'zod';
import { BROWSER_ENGINES, SCENARIO_CATEGORIES, VIEWPORT_PRESETS } from './browser.types';

const behaviorSchema = z.object({
  name: z.string().trim().min(1).max(160),
  route: z.string().trim().min(1).max(255).default('/'),
  action: z.string().trim().max(255).optional(),
  outcome: z.string().trim().min(1).max(300),
});

const simulatedFailureSchema = z.object({
  scenarioTitle: z.string().trim().max(200).optional(),
  category: z.enum(SCENARIO_CATEGORIES).optional(),
  browser: z.enum(BROWSER_ENGINES).optional(),
  viewport: z.enum(VIEWPORT_PRESETS).optional(),
  message: z.string().trim().min(1).max(500),
  consoleError: z.string().trim().max(500).optional(),
  failedRequest: z
    .object({
      method: z.string().trim().max(12).optional(),
      url: z.string().trim().min(1).max(512),
      statusCode: z.number().int().min(400).max(599),
      failureText: z.string().trim().max(255).optional(),
    })
    .optional(),
});

export const createE2ERunSchema = z.object({
  baseUrl: z.string().trim().max(512).optional(),
  routes: z.array(z.string().trim().min(1).max(255)).max(50).optional().default([]),
  userStories: z.array(z.string().trim().min(1).max(500)).max(30).optional().default([]),
  acceptanceCriteria: z.array(z.string().trim().min(1).max(500)).max(30).optional().default([]),
  behaviors: z.array(behaviorSchema).max(30).optional().default([]),
  browsers: z
    .array(z.enum(BROWSER_ENGINES))
    .min(1)
    .max(3)
    .optional()
    .default(['chromium', 'firefox', 'webkit']),
  viewports: z
    .array(z.enum(VIEWPORT_PRESETS))
    .min(1)
    .max(3)
    .optional()
    .default(['desktop', 'tablet', 'mobile']),
  simulatedFailures: z.array(simulatedFailureSchema).max(20).optional().default([]),
});

export type CreateE2ERunInput = z.infer<typeof createE2ERunSchema>;
