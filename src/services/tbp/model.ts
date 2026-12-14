import { z } from 'zod';

/**
 * Toyota Business Practices investigation model (specification section 18). The narrative of steps 1, 2, 3, 7 and 8
 * is one validated JSON document per investigation (investigation_tbp.data); causes (step 4) and countermeasures and
 * activities (steps 5 and 6) are rows, because they are tracked, linked and scheduled individually.
 */

export const TBP_STEPS = [
  { n: 1, key: 'clarify', title: 'Clarify the problem', short: 'Clarify', question: 'What is happening, against what standard, and why does it matter?' },
  { n: 2, key: 'breakdown', title: 'Break down the problem', short: 'Break down', question: 'Where exactly does it happen? Narrow it to a specific, actionable point of cause.' },
  { n: 3, key: 'target', title: 'Set a target', short: 'Target', question: 'How much, by when, measured how?' },
  { n: 4, key: 'rootCause', title: 'Analyze the root cause', short: 'Root cause', question: 'Why does it happen at that point? Which causes are verified?' },
  { n: 5, key: 'countermeasures', title: 'Develop countermeasures', short: 'Countermeasures', question: 'What removes each verified root cause, and what contains the problem meanwhile?' },
  { n: 6, key: 'implement', title: 'Implement countermeasures', short: 'Implement', question: 'Who does what by when; what is late or blocked?' },
  { n: 7, key: 'evaluate', title: 'Evaluate results and processes', short: 'Evaluate', question: 'Did the result change, by how much, and is it the countermeasure that changed it?' },
  { n: 8, key: 'standardize', title: 'Standardize successful processes', short: 'Standardize', question: 'How do we make the new way the standard way and share it?' },
] as const;
export type TbpStep = (typeof TBP_STEPS)[number]['n'];

export const KPI_OPTIONS = [
  { value: 'workloss_pct', label: 'Workloss %' },
  { value: 'net_workloss', label: 'Net Workloss ($)' },
  { value: 'defect_qty', label: 'Defect quantity' },
  { value: 'defect_cost', label: 'Defect cost ($)' },
  { value: 'oee', label: 'OEE' },
  { value: 'availability', label: 'Availability' },
  { value: 'performance', label: 'Performance' },
  { value: 'quality', label: 'Quality' },
  { value: 'downtime_hours', label: 'Downtime hours' },
  { value: 'other', label: 'Other' },
] as const;
export type Kpi = (typeof KPI_OPTIONS)[number]['value'];
export const TARGET_KINDS = ['financial', 'quality', 'productivity', 'oee', 'downtime'] as const;

const text = z.string().max(8000).optional();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();
const num = z.number().finite().nullable().optional();
const MARK = z.enum(['good', 'fair', 'poor']).optional();
export type Mark = 'good' | 'fair' | 'poor';
export const MARK_SYMBOL: Record<Mark, string> = { good: '○', fair: '△', poor: '✕' };
export const EVAL_CRITERIA = ['safety', 'quality', 'productivity', 'cost'] as const;

export const BREAKDOWN_DIMENSIONS = ['machine', 'program', 'class', 'stock_item', 'flame_setup', 'shift', 'supervisor', 'leader', 'defect', 'week', 'order'] as const;
export type BreakdownDimension = (typeof BREAKDOWN_DIMENSIONS)[number];
export const DIMENSION_LABEL: Record<BreakdownDimension, string> = {
  machine: 'Machine', program: 'Program', class: 'Class', stock_item: 'Stock item', flame_setup: 'Flame setup', shift: 'Shift',
  supervisor: 'Supervisor', leader: 'Leader', defect: 'Defect', week: 'Week', order: 'Production order',
};

export const BreakdownLevelSchema = z.object({
  dimension: z.enum(BREAKDOWN_DIMENSIONS),
  key: z.string().max(200),
  label: z.string().max(200),
  /** Value and share of the selected bar when it was chosen (what the team saw). */
  value: z.number().finite().optional(),
  share: z.number().finite().optional(),
  rationale: z.string().max(4000).default(''),
});
export type BreakdownLevel = z.infer<typeof BreakdownLevelSchema>;

export const StandardItemSchema = z.object({
  kind: z.enum(['work_instruction', 'sop', 'training', 'control_plan', 'parameter', 'other']),
  text: z.string().max(2000),
  owner: z.string().max(200).default(''),
  due: day,
  done: z.boolean().default(false),
});
export type StandardItem = z.infer<typeof StandardItemSchema>;
export const STANDARD_KIND_LABEL: Record<StandardItem['kind'], string> = {
  work_instruction: 'Work instruction', sop: 'SOP change', training: 'Training', control_plan: 'Control plan', parameter: 'Parameter change', other: 'Other',
};

export const TbpDataSchema = z
  .object({
    clarify: z
      .object({
        background: text, current: text, desired: text, gap: text, impact: text, statement: text, whyItMatters: text,
        kpi: z.enum(KPI_OPTIONS.map((k) => k.value) as [Kpi, ...Kpi[]]).optional(),
        kpiNote: text, baselineFrom: day, baselineTo: day, team: text,
        /** Named on the A3 header with the owner. */
        manager: text, supervisor: text,
      })
      .partial()
      .default({}),
    breakdown: z
      .object({
        metric: z.enum(['net_workloss', 'defect_cost']).default('net_workloss'),
        levels: z.array(BreakdownLevelSchema).max(8).default([]),
        conclusion: text,
      })
      .default({ metric: 'net_workloss', levels: [] }),
    target: z
      .object({
        kind: z.enum(TARGET_KINDS).optional(),
        metric: text, unit: z.string().max(40).optional(),
        direction: z.enum(['decrease', 'increase']).default('decrease'),
        baseline: num, target: num, due: day, expected: text, scope: text, owner: text, justification: text,
      })
      .default({ direction: 'decrease' }),
    evaluate: z
      .object({
        beforeFrom: day, beforeTo: day, afterFrom: day, afterTo: day,
        beforeValue: num, afterValue: num,
        projectedSavings: num, observedSavings: num, verifiedSavings: num,
        verifiedBy: text, verifiedDate: day,
        causality: text, sideEffects: text, stability: text, recurrence: text, followUpUntil: day, conclusion: text,
      })
      .partial()
      .default({}),
    standardize: z
      .object({
        items: z.array(StandardItemSchema).max(40).default([]),
        lessons: text, replication: text, ownershipTransfer: text, followUp: text, approvedBy: text, approvedDate: day,
        /** What the team takes on next, closing the A3 (section 6). */
        nextChallenge: text,
      })
      .default({ items: [] }),
    /**
     * Step 5 evaluation of each countermeasure (keyed by action id): safety, quality, productivity and cost, and the
     * team's judgment, each good (○), fair (△) or not viable (✕), as in the TBP guide.
     */
    evaluation: z.record(z.string().max(20), z.object({ safety: MARK, quality: MARK, productivity: MARK, cost: MARK, judgment: MARK }).partial()).default({}),
    a3: z
      .object({
        order: z.array(z.string().max(40)).max(20).default([]),
        hidden: z.array(z.string().max(40)).max(20).default([]),
        /** Column of each section on the one-page A3; missing = the section's default. */
        columns: z.record(z.string().max(40), z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)])).default({}),
        /**
         * Columns on the sheet the choices above were made for. Choices saved on the earlier two-column sheet (no value)
         * are kept as they were but not applied to the four-column sheet, where "2" means something else.
         */
        grid: z.literal(4).optional(),
        /** Evidence snapshots shown in each section (ids); missing = the newest snapshot tagged with the section's step. */
        evidence: z.record(z.string().max(40), z.array(z.number().int().positive()).max(3)).default({}),
      })
      .default({ order: [], hidden: [], columns: {}, evidence: {} }),
  })
  .passthrough();
export type TbpData = z.infer<typeof TbpDataSchema>;
export const EMPTY_TBP: TbpData = TbpDataSchema.parse({});

/** Parses stored JSON; anything unreadable falls back to empty sections instead of failing the workspace. */
export function parseTbp(raw: unknown): TbpData {
  const r = TbpDataSchema.safeParse(raw ?? {});
  return r.success ? r.data : EMPTY_TBP;
}

// Root cause analysis ----------------------------------------------------------------------------

export const CAUSE_STATUSES = ['suspected', 'supported', 'verified', 'rejected'] as const;
export type CauseStatus = (typeof CAUSE_STATUSES)[number];
export const CAUSE_STATUS_LABEL: Record<CauseStatus, string> = { suspected: 'Suspected', supported: 'Supported by data', verified: 'Verified', rejected: 'Rejected' };
export const CAUSE_KINDS = ['cause', 'observation', 'question', 'measurement', 'experiment'] as const;
export type CauseKind = (typeof CAUSE_KINDS)[number];

export interface Cause {
  id: number;
  investigationId: number;
  parentId: number | null;
  category: string | null;
  kind: CauseKind;
  text: string;
  status: CauseStatus;
  hypothesis: string | null;
  testMethod: string | null;
  testResult: string | null;
  evidence: string | null;
  owner: string | null;
  verifiedDate: string | null;
  isRoot: boolean;
  sortOrder: number;
}

/** Why a cause cannot be marked verified yet (null when it can). The database enforces the same rule. */
export function verificationGap(c: Pick<Cause, 'testResult' | 'verifiedDate'>): string | null {
  if (!c.testResult?.trim()) return 'Record the test or check that confirmed it (result) first.';
  if (!c.verifiedDate) return 'Set the date the cause was verified.';
  return null;
}

export const CategorySchema = z.object({
  key: z.string().min(1).max(40),
  label: z.string().min(1).max(60),
  questions: z.array(z.string().max(300)).max(20).default([]),
});
export type CauseCategory = z.infer<typeof CategorySchema>;

/** Default categories (6M) with engineering prompts. The plant can rename, add (Management, Design…) or remove them. */
export const DEFAULT_CATEGORIES: CauseCategory[] = [
  { key: 'man', label: 'Man / People', questions: ['Is the problem tied to one shift, crew or operator?', 'Were the people involved trained on the current standard?', 'Did staffing or experience on the line change?'] },
  { key: 'machine', label: 'Machine', questions: ['Did process parameters change?', 'Is the equipment operating within its standard?', 'Is the problem specific to one machine?', 'Was there recent maintenance, a breakdown or a part change?'] },
  { key: 'material', label: 'Material', questions: ['Is the problem associated with a particular material lot?', 'Have incoming specifications changed?', 'Is the material behaving differently from historical production?'] },
  { key: 'method', label: 'Method', questions: ['Is standardized work followed?', 'Has the setup procedure changed?', 'Are process instructions sufficiently clear?'] },
  { key: 'measurement', label: 'Measurement', questions: ['Is the measurement system reliable?', 'Are defects classified consistently?', 'Is the data source accurate?'] },
  { key: 'environment', label: 'Environment', questions: ['Does it follow temperature, humidity or season?', 'Did the area, layout or surroundings change?'] },
];
export const CATEGORY_SETTING_KEY = 'tbp.categories';

// Step readiness -----------------------------------------------------------------------------------

export interface StepStatus { step: TbpStep; done: boolean; hint: string }

const has = (s?: string | null) => Boolean(s && s.trim());

/**
 * How far each step is, from its content. It only guides the team: moving to the next step is always their decision.
 * Countermeasures and activities are passed in as counts because they live in the action tracker.
 */
export function stepStatus(d: TbpData, causes: readonly Pick<Cause, 'status' | 'isRoot'>[], work: { countermeasures: number; containment: number; activities: number; open: number; standardized: number }): StepStatus[] {
  const verified = causes.filter((c) => c.status === 'verified').length;
  const roots = causes.filter((c) => c.isRoot && c.status === 'verified').length;
  const t = d.target;
  const e = d.evaluate;
  const st = d.standardize;
  return [
    { step: 1, done: has(d.clarify.statement) && has(d.clarify.current) && has(d.clarify.desired), hint: 'Write the current and desired condition and a problem statement.' },
    { step: 2, done: d.breakdown.levels.length > 0 && has(d.breakdown.conclusion), hint: 'Narrow the problem down at least one level and state the point of cause.' },
    { step: 3, done: t.baseline != null && t.target != null && has(t.due), hint: 'Set baseline, target and the date.' },
    { step: 4, done: roots > 0, hint: verified ? 'Mark which verified cause is a root cause.' : 'Verify at least one cause with a test or check.' },
    { step: 5, done: work.countermeasures > 0, hint: 'Add a countermeasure for each verified root cause.' },
    { step: 6, done: work.countermeasures + work.activities > 0 && work.open === 0, hint: work.open ? `${work.open} activit${work.open === 1 ? 'y is' : 'ies are'} still open.` : 'Plan the implementation activities.' },
    { step: 7, done: e.afterValue != null && has(e.conclusion), hint: 'Compare before and after and write the conclusion.' },
    { step: 8, done: st.items.length > 0 && st.items.every((i) => i.done) && has(st.approvedDate), hint: 'Standardize, and record the final approval.' },
  ];
}

/**
 * What is missing underneath a step, for a warning when the team works on countermeasures or implementation without
 * it: a countermeasure without a problem statement or a confirmed root cause often treats a symptom. It never blocks.
 */
export function missingFoundations(d: TbpData, causes: readonly Pick<Cause, 'status' | 'isRoot'>[], step: number): { step: TbpStep; text: string }[] {
  const out: { step: TbpStep; text: string }[] = [];
  if (step < 5) return out;
  if (!has(d.clarify.statement)) out.push({ step: 1, text: 'There is no problem statement yet (step 1).' });
  if (!causes.some((c) => c.isRoot && c.status === 'verified')) out.push({ step: 4, text: causes.some((c) => c.status === 'verified') ? 'No verified cause is marked as the root cause (step 4).' : 'No cause has been verified with a test or check (step 4).' });
  return out;
}

/** Gap to target in the direction that counts as improvement (positive = still to go). */
export function remainingGap(t: TbpData['target'], actual: number | null | undefined): number | null {
  if (t.target == null || actual == null) return null;
  return t.direction === 'decrease' ? actual - t.target : t.target - actual;
}
