/**
 * Target selection and evaluation. Every view that compares Workloss % with a target goes through
 * these functions, so the rules live in one place:
 *
 * - A target applies to the dates between its effective from and effective to (inclusive).
 * - A machine, class or program uses its own target when one covers the date, otherwise the plant
 *   target in effect on that date. A date with no target is "No target", never "On target".
 * - Evaluation uses the unrounded rate and target: rate <= target is On Target, rate > target is Above Target.
 *   Rounding is display only, so 2.704 % is Above a 2.70 % target even though both print as 2.70 %.
 * - Days without production or without a valid rate are No Data and are not counted as on target.
 */
import { shiftISO } from '@/utils/dates';
import type { TargetScope, TargetStatus } from '@/validators/targets.schema';

export interface TargetRecord {
  id: number;
  name: string;
  /** Fraction (0.027 = 2.70 %). */
  targetRate: number;
  scopeType: TargetScope;
  scopeId: number | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  fiscalYear: number | null;
  comments: string | null;
}

export interface ScopeRef {
  type: Exclude<TargetScope, 'plant'>;
  id: number;
}

export type TargetEvaluationStatus = 'on_target' | 'above_target' | 'no_data';

export const EVALUATION_LABEL: Record<TargetEvaluationStatus, string> = {
  on_target: 'On Target',
  above_target: 'Above Target',
  no_data: 'No Data',
};

export function targetStatus(t: Pick<TargetRecord, 'effectiveFrom' | 'effectiveTo'>, today: string): TargetStatus {
  if (t.effectiveFrom > today) return 'scheduled';
  if (t.effectiveTo !== null && t.effectiveTo < today) return 'archived';
  return 'active';
}

export function covers(t: Pick<TargetRecord, 'effectiveFrom' | 'effectiveTo'>, date: string): boolean {
  return t.effectiveFrom <= date && (t.effectiveTo === null || date <= t.effectiveTo);
}

export interface ResolvedTarget {
  target: TargetRecord;
  /** True when a machine/class/program had no own target and the plant target was used. */
  inherited: boolean;
}

/** The target in effect on `date` for a scope (plant when `scope` is omitted). */
export function resolveTarget(targets: readonly TargetRecord[], date: string, scope?: ScopeRef | null): ResolvedTarget | null {
  if (scope) {
    const own = targets.find((t) => t.scopeType === scope.type && t.scopeId === scope.id && covers(t, date));
    if (own) return { target: own, inherited: false };
  }
  const plant = targets.find((t) => t.scopeType === 'plant' && covers(t, date));
  return plant ? { target: plant, inherited: Boolean(scope) } : null;
}

export interface RateEvaluation {
  status: TargetEvaluationStatus;
  rate: number | null;
  target: number | null;
  /** rate − target as a fraction; positive means above target. */
  gap: number | null;
  /** Same gap in percentage points (0.0012 → 0.12 pp). */
  gapPp: number | null;
  /** Why the status is No Data, when it is. */
  reason?: 'no_rate' | 'no_target' | 'negative_rate';
}

/** Status text, naming why a rate was not evaluated when it was not. */
export function evaluationLabel(ev: Pick<RateEvaluation, 'status' | 'reason'>): string {
  if (ev.status === 'no_data' && ev.reason === 'negative_rate') return 'Not evaluated (negative)';
  return EVALUATION_LABEL[ev.status];
}

/**
 * On Target when rate ≤ target (unrounded), Above Target when higher. A negative rate (credits larger than the loss,
 * e.g. Nov 27–28) is not evaluated: it is not counted as a day or period that met the target (decided 2026-12-02).
 */
export function evaluateRate(rate: number | null, target: number | null): RateEvaluation {
  if (rate === null || !Number.isFinite(rate)) return { status: 'no_data', rate: null, target, gap: null, gapPp: null, reason: 'no_rate' };
  if (rate < 0) return { status: 'no_data', rate, target, gap: null, gapPp: null, reason: 'negative_rate' };
  if (target === null) return { status: 'no_data', rate, target: null, gap: null, gapPp: null, reason: 'no_target' };
  const gap = rate - target;
  return { status: rate <= target ? 'on_target' : 'above_target', rate, target, gap, gapPp: gap * 100 };
}

export interface TargetSegment {
  from: string;
  to: string;
  targetRate: number;
  targetId: number;
  name: string;
  inherited: boolean;
}

/**
 * Contiguous stretches of [from, to] with the same target, for drawing a step target line and its
 * change points. Dates without any target are left out (a gap in the line).
 */
export function targetSegments(targets: readonly TargetRecord[], from: string, to: string, scope?: ScopeRef | null): TargetSegment[] {
  const out: TargetSegment[] = [];
  for (let d = from; d <= to; d = shiftISO(d, 1)) {
    const r = resolveTarget(targets, d, scope);
    const last = out.at(-1);
    if (!r) continue;
    if (last && last.targetId === r.target.id && last.to === shiftISO(d, -1)) last.to = d;
    else out.push({ from: d, to: d, targetRate: r.target.targetRate, targetId: r.target.id, name: r.target.name, inherited: r.inherited });
  }
  return out;
}

export interface DayRate {
  date: string;
  rate: number | null;
  /** False for days without production or with incomplete data: they are never counted as on target. */
  valid: boolean;
}

export interface DayEvaluation extends RateEvaluation {
  date: string;
}

export interface TargetDayStats {
  days: DayEvaluation[];
  /** Days with a valid rate and a target in effect. */
  evaluatedDays: number;
  daysOnTarget: number;
  daysAboveTarget: number;
  /** daysOnTarget ÷ evaluatedDays; null when no day could be evaluated. */
  achievementRate: number | null;
  /** Consecutive evaluated days above target ending on the latest evaluated day (days without data are skipped). */
  currentAboveStreak: number;
  longestAboveStreak: number;
}

export function dayTargetStats(days: readonly DayRate[], targets: readonly TargetRecord[], scope?: ScopeRef | null): TargetDayStats {
  const evaluated: DayEvaluation[] = days.map((d) => {
    const t = resolveTarget(targets, d.date, scope)?.target.targetRate ?? null;
    return { date: d.date, ...evaluateRate(d.valid ? d.rate : null, t) };
  });
  let on = 0;
  let above = 0;
  let run = 0;
  let longest = 0;
  for (const e of evaluated) {
    if (e.status === 'on_target') {
      on++;
      run = 0;
    } else if (e.status === 'above_target') {
      above++;
      run++;
      longest = Math.max(longest, run);
    }
  }
  const n = on + above;
  return {
    days: evaluated,
    evaluatedDays: n,
    daysOnTarget: on,
    daysAboveTarget: above,
    achievementRate: n ? on / n : null,
    currentAboveStreak: run,
    longestAboveStreak: longest,
  };
}

/**
 * Estimated excess cost over target. Not computed: the business has not validated a financial formula
 * (for example (rate − target) × base). Views show it as pending instead of a number.
 */
export const EXCESS_COST_FORMULA_VALIDATED = false;
