import { z } from 'zod';
import { DEFECT_CATEGORIES } from '@/services/calc/defect-categories';

export const CalcConfigSchema = z.object({
  version: z.literal(1),
  /** Denominator of the Workloss Rate. */
  rateBase: z.enum(['fgc_minus_prelam', 'fgc']),
  /** Row-level Pre-Lam correction found in the source workbook. */
  preLamAdjustment: z.enum(['subtract_net_workloss', 'none']),
  /** Rates are blank when |base| (rounded to cents) is below this value. */
  minRateBase: z.number().min(0),
  eligibility: z.object({ minRuns: z.number().int().min(1) }),
  recurrence: z.object({
    minOrders: z.number().int().min(1),
    recurrentRate: z.number().min(0).max(1),
    isolatedConcentration: z.number().min(0).max(1),
  }),
  criticalProgram: z.object({
    minNetWorkloss: z.number().min(0),
    requireAboveTarget: z.boolean(),
  }),
  /**
   * Defect categories counted by defect rankings, trends and defect charts (Process-related by default). Defect views
   * can show others with their category filter. Never changes the official Workloss.
   */
  rankingCategories: z.array(z.enum(DEFECT_CATEGORIES)).min(1),
  attributeConsecutiveToUpstream: z.boolean(),
  /** Project schedule health: "at risk" when progress is more than this fraction behind the linear plan. */
  schedule: z.object({ tolerance: z.number().min(0).max(1) }),
  /** Needs Attention thresholds. */
  attention: z.object({
    dueSoonDays: z.number().int().min(1).max(60),
    highGapPp: z.number().min(0).max(100),
  }),
  /**
   * Days before today whose data is still arriving (the Cognos export of day D is complete about two days later).
   * Production after today − dataLagDays is not counted and periods end on the latest complete day.
   */
  dataLagDays: z.number().int().min(0).max(14),
  /** Executive Summary rules, taken from the Top3 Executive macro of the Workloss workbook. */
  executive: z.object({
    /** Recurrent program-defect combination: positive cost on at least this many production days in 28 days. */
    recurrentMinDays: z.number().int().min(2).max(28),
    /** Isolated event: same program and defect on fewer production days than recurrent, with at least this cost. */
    isolatedMinCost: z.number().min(0),
    /** Period comparisons: a change smaller than this (percentage points) is "no material change". */
    materialChangePp: z.number().min(0).max(10),
    /** Focus trend: latest 2 vs previous 2 production days; a relative change within this is "no material change". */
    trendChange: z.number().min(0).max(1),
    /** Production days shown in each focus card. */
    focusDays: z.number().int().min(4).max(10),
    /** Programs shown for each top defect: cost at least minCost, or at least minShareCost with minShare of the defect. */
    programMinCost: z.number().min(0),
    programMinShareCost: z.number().min(0),
    programMinShare: z.number().min(0).max(1),
    monthsInChart: z.number().int().min(2).max(24),
    closedWeeksInChart: z.number().int().min(2).max(26),
    appendixMonths: z.number().int().min(0).max(12),
  }),
});

export type CalcConfig = z.infer<typeof CalcConfigSchema>;

export const DEFAULT_CALC_CONFIG: CalcConfig = {
  version: 1,
  rateBase: 'fgc_minus_prelam',
  preLamAdjustment: 'subtract_net_workloss',
  minRateBase: 0.01,
  eligibility: { minRuns: 10 },
  recurrence: { minOrders: 3, recurrentRate: 0.5, isolatedConcentration: 0.5 },
  criticalProgram: { minNetWorkloss: 1000, requireAboveTarget: true },
  rankingCategories: ['process'],
  attributeConsecutiveToUpstream: false,
  schedule: { tolerance: 0.15 },
  attention: { dueSoonDays: 7, highGapPp: 1 },
  dataLagDays: 2,
  executive: {
    recurrentMinDays: 3,
    isolatedMinCost: 500,
    materialChangePp: 0.05,
    trendChange: 0.1,
    focusDays: 5,
    programMinCost: 100,
    programMinShareCost: 50,
    programMinShare: 0.15,
    monthsInChart: 12,
    closedWeeksInChart: 6,
    appendixMonths: 3,
  },
};

/** Merges a stored (possibly partial or outdated) config over the defaults and validates it. */
export function parseCalcConfig(raw: unknown): CalcConfig {
  const stored = (raw && typeof raw === 'object' ? raw : {}) as Partial<CalcConfig>;
  const merged = {
    ...DEFAULT_CALC_CONFIG,
    ...stored,
    eligibility: { ...DEFAULT_CALC_CONFIG.eligibility, ...stored.eligibility },
    recurrence: { ...DEFAULT_CALC_CONFIG.recurrence, ...stored.recurrence },
    criticalProgram: { ...DEFAULT_CALC_CONFIG.criticalProgram, ...stored.criticalProgram },
    schedule: { ...DEFAULT_CALC_CONFIG.schedule, ...stored.schedule },
    attention: { ...DEFAULT_CALC_CONFIG.attention, ...stored.attention },
    executive: { ...DEFAULT_CALC_CONFIG.executive, ...stored.executive },
  };
  const parsed = CalcConfigSchema.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_CALC_CONFIG;
}
