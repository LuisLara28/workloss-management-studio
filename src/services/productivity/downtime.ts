import type { DayRow, HourRow, ProgramEventRow, StdColumns } from '@/repositories/productivity-downtime.repo';
import type { ProgramSource } from '@/repositories/program-link';
import type { EventClock } from '@/validators/settings.schema';
import { bucketOf, PLANNED_STOPS, shiftOf, toPlantTime, type Grain } from './flame';
import type { Ratio } from './kpi';

/**
 * Downtime from the machine event log, every machine. Each DownTime event is classified by its standardized reason
 * (Settings › Downtime classification, migration 015): planned or unplanned, and, independently, how it counts in OEE
 * (availability loss, performance loss, or excluded from Planned Production Time). A description nobody has classified
 * yet is counted as unplanned availability loss, the plant decision of 2026-12-08, and reported as unclassified. Rows
 * built without classification columns follow that decision directly (End Of Shift and Break planned and excluded).
 * Hours are ElapsedTime as exported, on the event start date; nothing is split, capped or dropped.
 */

export type EventKind = 'running' | 'planned' | 'unplanned' | 'other';
export type Treatment = 'availability_loss' | 'performance_loss' | 'excluded';
export const NO_REASON = 'No reason given';
export const UNCLASSIFIED = 'Unclassified';

export interface Classified {
  kind: EventKind;
  /** DownTime only. */
  treatment: Treatment | null;
  /** DownTime only: the description has no standardized reason yet. */
  unclassified: boolean;
  /** Standardized reason name; UNCLASSIFIED when none; null for other statuses. */
  standard: string | null;
}

type Classifiable = { status: string | null; reason: string | null } & StdColumns;

export function classify(r: Classifiable): Classified {
  if (r.status === 'Running') return { kind: 'running', treatment: null, unclassified: false, standard: null };
  if (r.status !== 'DownTime') return { kind: 'other', treatment: null, unclassified: false, standard: null };
  if (!('std_id' in r)) {
    const planned = (PLANNED_STOPS as readonly string[]).includes(r.reason ?? '');
    return { kind: planned ? 'planned' : 'unplanned', treatment: planned ? 'excluded' : 'availability_loss', unclassified: false, standard: null };
  }
  if (r.std_id == null) return { kind: 'unplanned', treatment: 'availability_loss', unclassified: true, standard: UNCLASSIFIED };
  return { kind: Number(r.std_planned) === 1 ? 'planned' : 'unplanned', treatment: r.std_treatment ?? 'availability_loss', unclassified: false, standard: r.std_name ?? UNCLASSIFIED };
}

/** Kind by the plant decision of 2026-12-08, for rows without classification. */
export function kindOf(status: string | null, reason: string | null): EventKind {
  return classify({ status, reason }).kind;
}
const reasonLabel = (r: string | null) => r ?? NO_REASON;
const ratio = (num: number, den: number): Ratio => (den > 0 ? { value: num / den } : { value: null, reason: 'No running or downtime counted in OEE in the selection' });

export interface Totals {
  events: number;
  running: number;
  planned: number;
  unplanned: number;
  other: number;
  unplannedEvents: number;
  /** DownTime that lowers Availability (inside Planned Production Time). */
  availabilityLoss: number;
  /** DownTime counted as speed loss: inside operating time. */
  performanceLoss: number;
  /** DownTime taken out of Planned Production Time. */
  excluded: number;
  /** DownTime whose description has no standardized reason yet (counted as unplanned availability loss). */
  unclassified: number;
  unclassifiedEvents: number;
  /**
   * Event-log availability: operating ÷ (operating + availability loss), operating = running + downtime counted as
   * performance loss. With the plant decision (no performance-loss reasons) this is running ÷ (running + unplanned).
   */
  availability: Ratio;
}
type Sums = Omit<Totals, 'availability'>;
function emptyTotals(): Sums {
  return { events: 0, running: 0, planned: 0, unplanned: 0, other: 0, unplannedEvents: 0, availabilityLoss: 0, performanceLoss: 0, excluded: 0, unclassified: 0, unclassifiedEvents: 0 };
}
function add(t: Sums, r: Classifiable & { events: number; hours: number | null }) {
  const h = Number(r.hours ?? 0);
  const n = Number(r.events);
  const c = classify(r);
  t.events += n;
  t[c.kind] += h;
  if (c.kind === 'unplanned') t.unplannedEvents += n;
  if (c.treatment === 'availability_loss') t.availabilityLoss += h;
  else if (c.treatment === 'performance_loss') t.performanceLoss += h;
  else if (c.treatment === 'excluded') t.excluded += h;
  if (c.unclassified) {
    t.unclassified += h;
    t.unclassifiedEvents += n;
  }
}
const availabilityOf = (t: Sums) => ratio(t.running + t.performanceLoss, t.running + t.performanceLoss + t.availabilityLoss);
const finish = (t: Sums): Totals => ({ ...t, availability: availabilityOf(t) });

export function totals(rows: DayRow[]): Totals {
  const t = emptyTotals();
  for (const r of rows) add(t, r);
  return finish(t);
}

export interface MachineSummary extends Totals {
  machine: string;
  topReason: { reason: string; hours: number } | null;
}
export function byMachine(rows: DayRow[]): MachineSummary[] {
  const by = new Map<string, DayRow[]>();
  for (const r of rows) by.set(r.machine, [...(by.get(r.machine) ?? []), r]);
  return [...by.entries()]
    .map(([machine, list]) => {
      const top = pareto(list)[0];
      return { machine, ...totals(list), topReason: top ? { reason: top.reason, hours: top.hours } : null };
    })
    .sort((a, b) => b.unplanned - a.unplanned);
}

export type ParetoBy = 'source' | 'standard';
export interface ParetoRow {
  reason: string;
  /** Standardized reason id when grouped by standard reason (null: unclassified). */
  standardId?: number | null;
  /** The reason as stored (null: DownTime without a reason). */
  raw: string | null;
  hours: number;
  events: number;
  /** Mean hours per event that has a duration (events without one are counted, not averaged in). */
  averageHours: number | null;
  share: number;
  cumulative: number;
}
/**
 * Unplanned downtime by reason, largest first, with share and cumulative share of the unplanned hours; by the imported
 * description (default) or by standardized reason.
 */
export function pareto(rows: DayRow[], by_: ParetoBy = 'source'): ParetoRow[] {
  const by = new Map<string, { raw: string | null; std: number | null; hours: number; events: number; timed: number }>();
  for (const r of rows) {
    const c = classify(r);
    if (c.kind !== 'unplanned') continue;
    const k = by_ === 'standard' ? (c.standard ?? UNCLASSIFIED) : reasonLabel(r.reason);
    const s = by.get(k) ?? { raw: by_ === 'standard' ? null : r.reason, std: r.std_id ?? null, hours: 0, events: 0, timed: 0 };
    s.hours += Number(r.hours ?? 0);
    s.events += Number(r.events);
    if (r.hours !== null) s.timed += Number(r.events);
    by.set(k, s);
  }
  const total = [...by.values()].reduce((a, s) => a + s.hours, 0);
  let cum = 0;
  return [...by.entries()]
    .sort((a, b) => b[1].hours - a[1].hours)
    .map(([reason, s]) => {
      cum += s.hours;
      return { reason, raw: s.raw, ...(by_ === 'standard' ? { standardId: s.std } : {}), hours: s.hours, events: s.events, averageHours: s.timed ? s.hours / s.timed : null, share: total > 0 ? s.hours / total : 0, cumulative: total > 0 ? cum / total : 0 };
    });
}

/** Planned downtime by standardized reason (by description for rows without classification), with its OEE treatment. */
export function plannedStops(rows: DayRow[]): { reason: string; standard: string | null; treatment: Treatment | null; hours: number; events: number }[] {
  const by = new Map<string, { standard: string | null; treatment: Treatment | null; hours: number; events: number }>();
  for (const r of rows) {
    const c = classify(r);
    if (c.kind !== 'planned') continue;
    const k = c.standard ?? reasonLabel(r.reason);
    const s = by.get(k) ?? { standard: c.standard, treatment: c.treatment, hours: 0, events: 0 };
    s.hours += Number(r.hours ?? 0);
    s.events += Number(r.events);
    by.set(k, s);
  }
  return [...by.entries()].map(([reason, s]) => ({ reason, ...s })).sort((a, b) => b.hours - a.hours);
}

export interface TrendBucket {
  bucket: string;
  unplanned: number;
  planned: number;
  running: number;
  /** Unplanned hours of the chosen reason (all reasons when none is chosen). */
  focus: number;
  availability: Ratio;
}
export function downtimeTrend(rows: DayRow[], grain: Grain, reason?: string): TrendBucket[] {
  const by = new Map<string, { t: Sums; focus: number }>();
  for (const r of rows) {
    const k = bucketOf(r.date, grain);
    const s = by.get(k) ?? { t: emptyTotals(), focus: 0 };
    add(s.t, r);
    if (classify(r).kind === 'unplanned' && (reason === undefined || reasonLabel(r.reason) === reason)) s.focus += Number(r.hours ?? 0);
    by.set(k, s);
  }
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([bucket, s]) => ({ bucket, unplanned: s.t.unplanned, planned: s.t.planned, running: s.t.running, focus: s.focus, availability: availabilityOf(s.t) }));
}

/** Unplanned hours per machine for the largest reasons of the selection (the rest stays in the machine total). */
export function machineReasonMatrix(rows: DayRow[], top = 8): { reasons: string[]; machines: { machine: string; total: number; cells: Record<string, number> }[] } {
  const reasons = pareto(rows).slice(0, top).map((p) => p.reason);
  const by = new Map<string, { total: number; cells: Record<string, number> }>();
  for (const r of rows) {
    if (classify(r).kind !== 'unplanned') continue;
    const s = by.get(r.machine) ?? { total: 0, cells: {} };
    const h = Number(r.hours ?? 0);
    s.total += h;
    const k = reasonLabel(r.reason);
    if (reasons.includes(k)) s.cells[k] = (s.cells[k] ?? 0) + h;
    by.set(r.machine, s);
  }
  return { reasons, machines: [...by.entries()].map(([machine, s]) => ({ machine, ...s })).sort((a, b) => b.total - a.total) };
}

export interface ShiftSplit {
  shift: 'Day' | 'Night' | 'Unknown time';
  totals: Totals;
  reasons: Record<string, number>;
}
/**
 * Preliminary: each event in the shift where it started, on the plant clock (Day 07:00–19:00, the Workloss rule). The
 * event clock moves by whole hours and shifts start on the hour, so the start hour is enough to place an event.
 */
export function shiftSplit(rows: HourRow[], clock: EventClock): ShiftSplit[] {
  const by = new Map<ShiftSplit['shift'], { t: Sums; reasons: Record<string, number> }>();
  for (const r of rows) {
    let shift: ShiftSplit['shift'] = 'Unknown time';
    if (r.hh !== null && /^\d\d$/.test(r.hh)) {
      const t = toPlantTime(r.date, `${r.hh}0000`, clock);
      shift = shiftOf(t.date, t.hms).shift;
    }
    const s = by.get(shift) ?? { t: emptyTotals(), reasons: {} };
    add(s.t, r);
    if (classify(r).kind === 'unplanned') s.reasons[reasonLabel(r.reason)] = (s.reasons[reasonLabel(r.reason)] ?? 0) + Number(r.hours ?? 0);
    by.set(shift, s);
  }
  const order = { Day: 0, Night: 1, 'Unknown time': 2 } as const;
  return [...by.entries()].map(([shift, s]) => ({ shift, totals: finish(s.t), reasons: s.reasons })).sort((a, b) => order[a.shift] - order[b.shift]);
}

// Programs ------------------------------------------------------------------------------------------------------

export const NO_PROGRAM = 'No program linked';

export interface ProgramSummary extends Totals {
  /** Linked program; null for events whose order and item link to no program. */
  program: string | null;
  label: string;
  /** Distinct orders with unplanned downtime (from programOrderCounts). */
  orders: number;
  share: number;
  /** Largest unplanned reasons of the program. */
  reasons: { reason: string; hours: number }[];
  /** Machines by unplanned hours. */
  machines: { machine: string; hours: number }[];
  /** Unplanned hours by how the program was linked. */
  sources: Partial<Record<ProgramSource, number>>;
}
/** Unplanned downtime per linked program, largest first; events without a program come last as one group. */
export function byProgram(rows: ProgramEventRow[], orderCounts: { program: string | null; orders: number }[] = []): ProgramSummary[] {
  const orders = new Map(orderCounts.map((o) => [o.program ?? '', Number(o.orders)]));
  const by = new Map<string, { program: string | null; t: Sums; reasons: Map<string, number>; machines: Map<string, number>; sources: Partial<Record<ProgramSource, number>> }>();
  for (const r of rows) {
    const k = r.program ?? '';
    const s = by.get(k) ?? { program: r.program, t: emptyTotals(), reasons: new Map<string, number>(), machines: new Map<string, number>(), sources: {} as Partial<Record<ProgramSource, number>> };
    add(s.t, r);
    if (classify(r).kind === 'unplanned') {
      const h = Number(r.hours ?? 0);
      s.reasons.set(reasonLabel(r.reason), (s.reasons.get(reasonLabel(r.reason)) ?? 0) + h);
      s.machines.set(r.machine, (s.machines.get(r.machine) ?? 0) + h);
      if (r.program_source) s.sources[r.program_source] = (s.sources[r.program_source] ?? 0) + h;
    }
    by.set(k, s);
  }
  const total = [...by.values()].reduce((a, s) => a + s.t.unplanned, 0);
  const top = (m: Map<string, number>, n: number) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  return [...by.values()]
    .filter((s) => s.t.unplanned > 0 || s.t.unplannedEvents > 0)
    .map((s) => ({
      ...finish(s.t),
      program: s.program,
      label: s.program ?? NO_PROGRAM,
      orders: orders.get(s.program ?? '') ?? 0,
      share: total > 0 ? s.t.unplanned / total : 0,
      reasons: top(s.reasons, 3).map(([reason, hours]) => ({ reason, hours })),
      machines: top(s.machines, 16).map(([machine, hours]) => ({ machine, hours })),
      sources: s.sources,
    }))
    .sort((a, b) => (a.program === null ? 1 : b.program === null ? -1 : b.unplanned - a.unplanned));
}

export interface LinkCoverage {
  /** Unplanned hours by link source, and without a program. */
  hours: Partial<Record<ProgramSource, number>> & { none: number };
  total: number;
  /** Share of unplanned hours with a program. */
  linked: number;
  /** Machines with unplanned hours that link to no program, largest first. */
  unlinkedMachines: { machine: string; hours: number }[];
}
export function linkCoverage(rows: ProgramEventRow[]): LinkCoverage {
  const hours: LinkCoverage['hours'] = { none: 0 };
  const unlinked = new Map<string, number>();
  let total = 0;
  for (const r of rows) {
    if (classify(r).kind !== 'unplanned') continue;
    const h = Number(r.hours ?? 0);
    total += h;
    if (r.program_source) hours[r.program_source] = (hours[r.program_source] ?? 0) + h;
    else {
      hours.none += h;
      unlinked.set(r.machine, (unlinked.get(r.machine) ?? 0) + h);
    }
  }
  return {
    hours,
    total,
    linked: total > 0 ? (total - hours.none) / total : 0,
    unlinkedMachines: [...unlinked.entries()].sort((a, b) => b[1] - a[1]).map(([machine, h]) => ({ machine, hours: h })),
  };
}
