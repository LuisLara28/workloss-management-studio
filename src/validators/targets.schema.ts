import { z } from 'zod';

export const TARGET_SCOPES = ['plant', 'machine', 'class', 'program'] as const;
export type TargetScope = (typeof TARGET_SCOPES)[number];
export const TARGET_SCOPE_LABEL: Record<TargetScope, string> = { plant: 'Plant', machine: 'Machine', class: 'Class', program: 'Program' };

/** Derived from the effective dates; never stored, so history can not drift from the dates. */
export const TARGET_STATUSES = ['active', 'scheduled', 'archived'] as const;
export type TargetStatus = (typeof TARGET_STATUSES)[number];
export const TARGET_STATUS_LABEL: Record<TargetStatus, string> = { active: 'Active', scheduled: 'Scheduled', archived: 'Archived' };

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-01-31');

export const PerformanceTargetSchema = z
  .object({
    name: z.string().trim().min(2, 'Write a target name'),
    /** Fraction, 0.027 = 2.70 %. Kept unrounded; rounding is display only. */
    targetRate: z.number({ message: 'Enter the target percentage' }).min(0, 'The target can not be negative').max(1, 'The target must be 100 % or less'),
    scopeType: z.enum(TARGET_SCOPES),
    scopeId: z.number().int().positive().nullable(),
    effectiveFrom: isoDate,
    effectiveTo: isoDate.nullable(),
    fiscalYear: z.number().int().min(2000).max(2100).nullable(),
    comments: z.string().trim().nullable(),
  })
  .refine((t) => (t.scopeType === 'plant') === (t.scopeId === null), {
    message: 'Choose the machine, class or program for this target',
    path: ['scopeId'],
  })
  .refine((t) => t.effectiveTo === null || t.effectiveTo >= t.effectiveFrom, {
    message: 'Effective to must be on or after effective from',
    path: ['effectiveTo'],
  });
export type PerformanceTargetInput = z.infer<typeof PerformanceTargetSchema>;
