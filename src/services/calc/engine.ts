/**
 * Workloss calculation engine. Every formula used by the UI, reports and tests lives here.
 * Inputs are plain sums produced by SQL; nothing in this file touches the database.
 * See docs/CALCULATIONS.md for the provenance of each rule.
 */
import type { CalcConfig } from '@/validators/calc-config.schema';

export interface WorklossSums {
  finishedGoodsCost: number;
  netWorkloss: number;
  /** Sum of row-level adjusted Pre-Lam (see adjustPreLam). */
  preLam: number;
  unexplainedCost: number;
}

export interface WorklossMeasures extends WorklossSums {
  base: number;
  rate: number | null;
  unexplainedRate: number | null;
}

export const EMPTY_SUMS: WorklossSums = { finishedGoodsCost: 0, netWorkloss: 0, preLam: 0, unexplainedCost: 0 };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Row-level Pre-Lam correction: the raw Pre-Lam allocation already contains the Net Workloss. */
export function adjustPreLam(preLamAlloc: number, netWorkloss: number, cfg: CalcConfig): number {
  if (cfg.preLamAdjustment === 'none' || preLamAlloc === 0) return preLamAlloc;
  return preLamAlloc - netWorkloss;
}

export function rateBase(sums: Pick<WorklossSums, 'finishedGoodsCost' | 'preLam'>, cfg: CalcConfig): number {
  return cfg.rateBase === 'fgc' ? sums.finishedGoodsCost : sums.finishedGoodsCost - sums.preLam;
}

export function safeRate(numerator: number, base: number, cfg: CalcConfig): number | null {
  if (!Number.isFinite(base) || Math.abs(round2(base)) < cfg.minRateBase) return null;
  return numerator / base;
}

export function measures(sums: WorklossSums, cfg: CalcConfig): WorklossMeasures {
  const base = rateBase(sums, cfg);
  return {
    ...sums,
    base,
    rate: safeRate(sums.netWorkloss, base, cfg),
    unexplainedRate: safeRate(sums.unexplainedCost, base, cfg),
  };
}

export function addSums(a: WorklossSums, b: WorklossSums): WorklossSums {
  return {
    finishedGoodsCost: a.finishedGoodsCost + b.finishedGoodsCost,
    netWorkloss: a.netWorkloss + b.netWorkloss,
    preLam: a.preLam + b.preLam,
    unexplainedCost: a.unexplainedCost + b.unexplainedCost,
  };
}

/** Reads the standard sum columns returned by workloss SQL (see sql.ts). */
export function sumsFromRow(row: Record<string, unknown>): WorklossSums {
  return {
    finishedGoodsCost: Number(row.fgc ?? 0),
    netWorkloss: Number(row.net_wl ?? 0),
    preLam: Number(row.pre_lam ?? 0),
    unexplainedCost: Number(row.unexplained ?? 0),
  };
}

// ---------------------------------------------------------------------------------------------
// Recurrence and concentration
// ---------------------------------------------------------------------------------------------

export type LossPattern = 'recurrent' | 'isolated_high_impact' | 'mixed' | 'no_loss' | 'insufficient_data';

export interface RecurrenceResult {
  orders: number;
  ordersWithLoss: number;
  recurrenceRate: number;
  positiveTotal: number;
  largestOrderLoss: number;
  /** Largest PO share: largest single positive order loss / total positive loss. */
  concentration: number;
  eligible: boolean;
  pattern: LossPattern;
}

/** @param orderLosses Net Workloss per order in the window. */
export function analyzeRecurrence(orderLosses: number[], cfg: CalcConfig): RecurrenceResult {
  const orders = orderLosses.length;
  const positives = orderLosses.filter((x) => x > 0);
  const positiveTotal = positives.reduce((s, x) => s + x, 0);
  const largestOrderLoss = positives.length ? Math.max(...positives) : 0;
  const recurrenceRate = orders ? positives.length / orders : 0;
  const concentration = positiveTotal > 0 ? largestOrderLoss / positiveTotal : 0;
  let pattern: LossPattern;
  if (orders < cfg.recurrence.minOrders) pattern = 'insufficient_data';
  else if (positiveTotal <= 0) pattern = 'no_loss';
  else if (recurrenceRate >= cfg.recurrence.recurrentRate) pattern = 'recurrent';
  else if (concentration >= cfg.recurrence.isolatedConcentration) pattern = 'isolated_high_impact';
  else pattern = 'mixed';
  return {
    orders,
    ordersWithLoss: positives.length,
    recurrenceRate,
    positiveTotal,
    largestOrderLoss,
    concentration,
    eligible: orders >= cfg.eligibility.minRuns,
    pattern,
  };
}

// ---------------------------------------------------------------------------------------------
// Targets
// ---------------------------------------------------------------------------------------------

export interface TargetEvaluation {
  targetRate: number | null;
  actualRate: number | null;
  /** Positive = better than target (rate below target). */
  gap: number | null;
  met: boolean | null;
  /** actual / target; 1.0 means exactly on target. */
  ratio: number | null;
}

export function evaluateTarget(actualRate: number | null, targetRate: number | null): TargetEvaluation {
  if (actualRate === null || targetRate === null) {
    return { targetRate, actualRate, gap: null, met: null, ratio: null };
  }
  return {
    targetRate,
    actualRate,
    gap: targetRate - actualRate,
    met: actualRate <= targetRate,
    ratio: targetRate > 0 ? actualRate / targetRate : null,
  };
}

export function isCriticalProgram(
  m: Pick<WorklossMeasures, 'netWorkloss' | 'rate'>,
  targetRate: number | null,
  cfg: CalcConfig,
): boolean {
  if (m.netWorkloss < cfg.criticalProgram.minNetWorkloss) return false;
  if (!cfg.criticalProgram.requireAboveTarget) return true;
  if (targetRate === null || m.rate === null) return false;
  return m.rate > targetRate;
}

// ---------------------------------------------------------------------------------------------
// Savings and actions
// ---------------------------------------------------------------------------------------------

export interface SavingsEntryInput {
  projectId: number;
  period: string;
  kind: 'estimated' | 'verified';
  amount: number;
}

export interface SavingsTotals {
  verified: number;
  /** Estimates for months that are not verified yet. */
  estimatedOpen: number;
  /** All estimates, including months already verified (for reference only). */
  estimatedGross: number;
  /** verified + estimatedOpen: each project-month counted once. */
  combined: number;
}

export function savingsTotals(entries: SavingsEntryInput[]): SavingsTotals {
  const verifiedKeys = new Set(
    entries.filter((e) => e.kind === 'verified').map((e) => `${e.projectId}|${e.period}`),
  );
  let verified = 0;
  let estimatedOpen = 0;
  let estimatedGross = 0;
  for (const e of entries) {
    if (e.kind === 'verified') verified += e.amount;
    else {
      estimatedGross += e.amount;
      if (!verifiedKeys.has(`${e.projectId}|${e.period}`)) estimatedOpen += e.amount;
    }
  }
  return { verified, estimatedOpen, estimatedGross, combined: verified + estimatedOpen };
}

export const CLOSED_ACTION_STATUSES = ['completed', 'cancelled'] as const;

/**
 * Overdue: open past its due date. Work that is done and waits for its effectiveness verdict (In Validation with a
 * completion date) is not overdue; the waiting verdict is listed on its own in Needs attention.
 */
export function isActionOverdue(a: { status: string; due_date: string | null; completion_date?: string | null }, today: string): boolean {
  if (!a.due_date) return false;
  if ((CLOSED_ACTION_STATUSES as readonly string[]).includes(a.status)) return false;
  if (a.status === 'in_validation' && a.completion_date) return false;
  return a.due_date < today;
}

export interface ActionCompletion {
  total: number;
  completed: number;
  cancelled: number;
  open: number;
  overdue: number;
  completedOnTime: number;
  /** completed / (total − cancelled) */
  completionRate: number | null;
  onTimeRate: number | null;
}

export function actionCompletion(
  actions: { status: string; due_date: string | null; completion_date: string | null }[],
  today: string,
): ActionCompletion {
  let completed = 0;
  let cancelled = 0;
  let overdue = 0;
  let completedOnTime = 0;
  for (const a of actions) {
    if (a.status === 'completed') {
      completed++;
      if (!a.due_date || (a.completion_date !== null && a.completion_date <= a.due_date)) completedOnTime++;
    } else if (a.status === 'cancelled') cancelled++;
    if (isActionOverdue(a, today)) overdue++;
  }
  const active = actions.length - cancelled;
  return {
    total: actions.length,
    completed,
    cancelled,
    open: actions.length - completed - cancelled,
    overdue,
    completedOnTime,
    completionRate: active > 0 ? completed / active : null,
    onTimeRate: completed > 0 ? completedOnTime / completed : null,
  };
}

/** Percentage change helper used for period comparisons. */
export function relativeChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return (current - previous) / Math.abs(previous);
}

// ---------------------------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------------------------

export type ProjectHealth = 'done' | 'cancelled' | 'on_hold' | 'not_started' | 'late' | 'at_risk' | 'on_track' | 'unscheduled';

/** Linear schedule expectation: share of the start→target window already elapsed. */
export function expectedProgress(startDate: string | null, targetDate: string | null, today: string): number | null {
  if (!startDate || !targetDate) return null;
  const s = Date.parse(`${startDate}T00:00:00Z`);
  const t = Date.parse(`${targetDate}T00:00:00Z`);
  const n = Date.parse(`${today}T00:00:00Z`);
  if (t <= s) return n >= t ? 1 : 0;
  return Math.min(1, Math.max(0, (n - s) / (t - s)));
}

/**
 * Schedule health. Late: past the target date and not completed. At risk: progress more than
 * `tolerance` (default 15 points) behind the linear expectation.
 */
export function projectHealth(
  p: { status: string; progress: number; startDate: string | null; targetDate: string | null },
  today: string,
  tolerance = 0.15,
): { health: ProjectHealth; expected: number | null } {
  const expected = expectedProgress(p.startDate, p.targetDate, today);
  if (p.status === 'completed') return { health: 'done', expected };
  if (p.status === 'cancelled') return { health: 'cancelled', expected };
  if (p.status === 'on_hold') return { health: 'on_hold', expected };
  if (p.targetDate && today > p.targetDate) return { health: 'late', expected };
  if (p.startDate && today < p.startDate) return { health: 'not_started', expected };
  if (expected === null) return { health: 'unscheduled', expected };
  return { health: p.progress / 100 < expected - tolerance ? 'at_risk' : 'on_track', expected };
}

export interface MonthlySavings {
  period: string;
  verified: number;
  estimatedOpen: number;
  /** Estimates of months that were later verified (reference only, never added to totals). */
  estimatedVerifiedMonths: number;
}

/** Monthly savings series with the same no-double-counting rule as savingsTotals. */
export function savingsByMonth(entries: SavingsEntryInput[]): MonthlySavings[] {
  const verifiedKeys = new Set(entries.filter((e) => e.kind === 'verified').map((e) => `${e.projectId}|${e.period}`));
  const map = new Map<string, MonthlySavings>();
  for (const e of entries) {
    const m = map.get(e.period) ?? { period: e.period, verified: 0, estimatedOpen: 0, estimatedVerifiedMonths: 0 };
    if (e.kind === 'verified') m.verified += e.amount;
    else if (verifiedKeys.has(`${e.projectId}|${e.period}`)) m.estimatedVerifiedMonths += e.amount;
    else m.estimatedOpen += e.amount;
    map.set(e.period, m);
  }
  return [...map.values()].sort((a, b) => a.period.localeCompare(b.period));
}

/** Verified savings ÷ the estimates for the same verified project-months. */
export function realizationRate(entries: SavingsEntryInput[]): number | null {
  const months = savingsByMonth(entries);
  const est = months.reduce((s, m) => s + m.estimatedVerifiedMonths, 0);
  const ver = entries
    .filter((e) => e.kind === 'verified' && entries.some((x) => x.kind === 'estimated' && x.projectId === e.projectId && x.period === e.period))
    .reduce((s, e) => s + e.amount, 0);
  return est > 0 ? ver / est : null;
}
