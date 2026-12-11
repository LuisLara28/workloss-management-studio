import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date');
const optText = z.string().trim().max(10000).nullable();

export const INVESTIGATION_STATUSES = ['new', 'under_investigation', 'root_cause_identified', 'action_required', 'in_validation', 'closed', 'reopened'] as const;
export const ACTION_STATUSES = ['backlog', 'pending', 'in_progress', 'blocked', 'in_validation', 'completed', 'cancelled'] as const;
export type InvestigationStatus = (typeof INVESTIGATION_STATUSES)[number];
export type ActionStatus = (typeof ACTION_STATUSES)[number];

export const STATUS_LABEL: Record<InvestigationStatus | ActionStatus, string> = {
  new: 'New',
  under_investigation: 'Under Investigation',
  root_cause_identified: 'Root Cause Identified',
  action_required: 'Action Required',
  in_validation: 'In Validation',
  closed: 'Closed',
  reopened: 'Reopened',
  backlog: 'Backlog',
  pending: 'Pending',
  in_progress: 'In Progress',
  blocked: 'Blocked',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const ISHIKAWA_CATEGORIES = ['Man', 'Machine', 'Method', 'Material', 'Measurement', 'Environment'] as const;
export const EIGHT_D = [
  ['D0', 'Prepare and plan'],
  ['D1', 'Form the team'],
  ['D2', 'Describe the problem'],
  ['D3', 'Contain the problem'],
  ['D4', 'Find the root cause'],
  ['D5', 'Choose permanent corrective actions'],
  ['D6', 'Implement and validate'],
  ['D7', 'Prevent recurrence'],
  ['D8', 'Recognize the team'],
] as const;

export const AnalysisSchema = z
  .object({
    fiveWhys: z.array(z.string().max(2000)).max(10).optional(),
    fiveWhysConclusion: z.string().max(4000).optional(),
    ishikawa: z.record(z.string(), z.array(z.string().max(500)).max(30)).optional(),
    eightD: z.record(z.string(), z.object({ text: z.string().max(8000), done: z.boolean() })).optional(),
    pdca: z.object({ plan: z.string().max(8000), do: z.string().max(8000), check: z.string().max(8000), act: z.string().max(8000) }).partial().optional(),
  })
  .passthrough();
export type InvestigationAnalysis = z.infer<typeof AnalysisSchema>;

export const InvestigationEditSchema = z.object({
  title: z.string().trim().min(3, 'Write a short title (3 characters or more)').max(200),
  programId: z.number().int().positive().nullable(),
  subprogramId: z.number().int().positive().nullable(),
  machineId: z.number().int().positive().nullable(),
  defectId: z.number().int().positive().nullable(),
  problemDescription: optText,
  financialImpact: z.number().finite(),
  recurrence: z.enum(['unknown', 'isolated', 'recurrent', 'chronic']),
  detectionDate: isoDate,
  ownerName: z.string().trim().max(120).nullable(),
  priority: z.string().min(1),
  status: z.enum(INVESTIGATION_STATUSES),
  rootCause: optText,
  containmentAction: optText,
  correctiveAction: optText,
  preventiveAction: optText,
  validationCriteria: optText,
  validationResults: optText,
  dueDate: isoDate.nullable(),
  closureDate: isoDate.nullable(),
  analysis: AnalysisSchema,
});
export type InvestigationEdit = z.infer<typeof InvestigationEditSchema>;

export const ActionEditSchema = z
  .object({
    title: z.string().trim().min(3, 'Write a short title (3 characters or more)').max(200),
    description: optText,
    investigationId: z.number().int().positive().nullable(),
    projectId: z.number().int().positive().nullable(),
    programId: z.number().int().positive().nullable(),
    machineId: z.number().int().positive().nullable(),
    departmentName: z.string().trim().max(120).nullable(),
    ownerName: z.string().trim().max(120).nullable(),
    priority: z.string().min(1),
    status: z.enum(ACTION_STATUSES),
    startDate: isoDate.nullable(),
    dueDate: isoDate.nullable(),
    completionDate: isoDate.nullable(),
    progress: z.number().int().min(0).max(100),
    expectedResult: optText,
    verificationMethod: optText,
    actualResult: optText,
    evidence: optText,
    requiresValidation: z.boolean(),
    effectiveness: z.enum(['pending', 'effective', 'not_effective']),
    /** Day the effectiveness verdict was given; blank while it is pending. */
    effectivenessDate: isoDate.nullable(),
  })
  .superRefine((a, ctx) => {
    if (a.startDate && a.dueDate && a.dueDate < a.startDate) ctx.addIssue({ code: 'custom', path: ['dueDate'], message: 'Due date is before the start date' });
    if (a.completionDate && a.effectivenessDate && a.effectivenessDate < a.completionDate)
      ctx.addIssue({ code: 'custom', path: ['effectivenessDate'], message: 'The effectiveness check date is before the completion date' });
    if (a.status === 'completed' && a.requiresValidation) {
      if (!a.actualResult || !a.actualResult.trim()) ctx.addIssue({ code: 'custom', path: ['actualResult'], message: 'Record the actual result before completing an action that requires validation' });
      if (a.effectiveness === 'pending') ctx.addIssue({ code: 'custom', path: ['effectiveness'], message: 'Choose whether the action was effective' });
    }
  });
export type ActionEdit = z.infer<typeof ActionEditSchema>;

/** What an entry in the single activity system is (Action Tracker, investigations, Gantt). */
export const ACTION_KINDS = ['action', 'containment', 'countermeasure', 'activity', 'milestone'] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];
export const ACTION_KIND_LABEL: Record<ActionKind, string> = { action: 'Action', containment: 'Containment', countermeasure: 'Countermeasure', activity: 'Activity', milestone: 'Milestone' };

export const QuickActionSchema = z.object({
  title: z.string().trim().min(3, 'Write a short title (3 characters or more)').max(200),
  investigationId: z.number().int().positive().nullable().default(null),
  projectId: z.number().int().positive().nullable().default(null),
  ownerName: z.string().trim().max(120).nullable().default(null),
  dueDate: isoDate.nullable().default(null),
  priority: z.string().default('medium'),
  status: z.enum(ACTION_STATUSES).default('backlog'),
  /** References kept when an action starts from a record (a day, machine, program or order). */
  programId: z.number().int().positive().nullable().default(null),
  machineId: z.number().int().positive().nullable().default(null),
  description: z.string().trim().max(4000).nullable().default(null),
  kind: z.enum(ACTION_KINDS).default('action'),
  tbpStep: z.number().int().min(1).max(8).nullable().default(null),
  causeId: z.number().int().positive().nullable().default(null),
  startDate: isoDate.nullable().default(null),
});
export type QuickAction = z.input<typeof QuickActionSchema>;

// Projects ----------------------------------------------------------------------------------------

export const PROJECT_STATUSES = ['idea', 'planned', 'in_progress', 'on_hold', 'completed', 'cancelled'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  idea: 'Idea',
  planned: 'Planned',
  in_progress: 'In Progress',
  on_hold: 'On Hold',
  completed: 'Completed',
  cancelled: 'Cancelled',
};
export const METHOD_PHASES = {
  pdca: ['Plan', 'Do', 'Check', 'Act'],
  dmaic: ['Define', 'Measure', 'Analyze', 'Improve', 'Control'],
  other: ['Start', 'Execute', 'Close'],
} as const;

export const ProjectEditSchema = z
  .object({
    name: z.string().trim().min(3, 'Write a project name (3 characters or more)').max(200),
    description: optText,
    objective: optText,
    sponsor: z.string().trim().max(120).nullable(),
    ownerName: z.string().trim().max(120).nullable(),
    team: z.array(z.string().trim().min(1).max(120)).max(50),
    departmentName: z.string().trim().max(120).nullable(),
    priority: z.string().min(1),
    status: z.enum(PROJECT_STATUSES),
    methodology: z.enum(['pdca', 'dmaic', 'other']),
    phase: z.string().max(40).nullable(),
    startDate: isoDate.nullable(),
    targetDate: isoDate.nullable(),
    progress: z.number().int().min(0).max(100),
    baselineValue: z.number().finite().nullable(),
    targetValue: z.number().finite().nullable(),
    actualValue: z.number().finite().nullable(),
    metricUnit: z.string().trim().max(40).nullable(),
    risks: optText,
    lessonsLearned: optText,
  })
  .superRefine((p, ctx) => {
    if (p.startDate && p.targetDate && p.targetDate < p.startDate) ctx.addIssue({ code: 'custom', path: ['targetDate'], message: 'Target date is before the start date' });
  });
export type ProjectEdit = z.infer<typeof ProjectEditSchema>;

export const MilestoneSchema = z.object({
  title: z.string().trim().min(2, 'Write the milestone').max(200),
  dueDate: isoDate.nullable(),
  status: z.enum(['pending', 'in_progress', 'done', 'missed']),
  completedDate: isoDate.nullable(),
});
export type MilestoneInput = z.infer<typeof MilestoneSchema>;

export const SavingsEntrySchema = z
  .object({
    period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month (YYYY-MM)'),
    kind: z.enum(['estimated', 'verified']),
    amount: z.number().finite().min(0, 'Savings are recorded as positive amounts'),
    basis: z.string().trim().max(1000).nullable(),
    verifiedBy: z.string().trim().max(120).nullable(),
    verifiedDate: isoDate.nullable(),
  })
  .superRefine((s, ctx) => {
    if (s.kind === 'verified' && !s.verifiedDate) ctx.addIssue({ code: 'custom', path: ['verifiedDate'], message: 'Verified savings need the verification date' });
    if (s.kind === 'verified' && !s.verifiedBy) ctx.addIssue({ code: 'custom', path: ['verifiedBy'], message: 'Record who verified the savings' });
  });
export type SavingsEntryInput = z.infer<typeof SavingsEntrySchema>;
