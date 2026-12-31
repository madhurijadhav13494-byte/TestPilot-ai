import { z } from 'zod';
import { EXECUTION_STATUSES } from '../execution/execution.types';
import { NOTIFICATION_EVENT_TYPES, REPORT_FORMATS } from './reports.types';

export const executionReportQuerySchema = z.object({
  format: z.enum(REPORT_FORMATS).default('pdf'),
});

export const searchExecutionHistoryQuerySchema = z.object({
  q: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().max(200).optional(),
  ),
  repositoryId: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().uuid('repositoryId must be a valid UUID').optional(),
  ),
  branch: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().max(255).optional(),
  ),
  status: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.enum(EXECUTION_STATUSES).optional(),
  ),
  framework: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().max(64).optional(),
  ),
  language: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().max(64).optional(),
  ),
  prNumber: z.preprocess(
    (val) => (val === '' || val === undefined || val === null ? undefined : val),
    z.coerce.number().int().min(1).optional(),
  ),
  fromDate: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().max(64).optional(),
  ),
  toDate: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().max(64).optional(),
  ),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
});

export const updateNotificationSettingsSchema = z
  .object({
    emailOnFailedTests: z.boolean().optional(),
    emailOnCriticalIssues: z.boolean().optional(),
    prSummaries: z.boolean().optional(),
    weeklyReport: z.boolean().optional(),
    weeklyReportDay: z.coerce.number().int().min(0).max(6).optional(),
  })
  .refine(
    (val) =>
      val.emailOnFailedTests !== undefined ||
      val.emailOnCriticalIssues !== undefined ||
      val.prSummaries !== undefined ||
      val.weeklyReport !== undefined ||
      val.weeklyReportDay !== undefined,
    { message: 'Provide at least one notification setting to update' },
  );

export const updatePersonalSubscriptionSchema = z
  .object({
    emailOnFailedTests: z.boolean().optional(),
    emailOnCriticalIssues: z.boolean().optional(),
    weeklyReport: z.boolean().optional(),
  })
  .refine(
    (val) =>
      val.emailOnFailedTests !== undefined ||
      val.emailOnCriticalIssues !== undefined ||
      val.weeklyReport !== undefined,
    { message: 'Provide at least one subscription preference to update' },
  );

export const listNotificationsQuerySchema = z.object({
  eventType: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.enum(NOTIFICATION_EVENT_TYPES).optional(),
  ),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const generateWeeklyReportSchema = z.object({
  periodStart: z.string().datetime().optional(),
  periodEnd: z.string().datetime().optional(),
  notify: z.boolean().default(true),
});

export const triggerPrSummarySchema = z.object({
  prNumber: z.coerce.number().int().min(1).optional(),
  headSha: z.string().trim().min(1).max(64).optional(),
});
