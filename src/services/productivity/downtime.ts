import type { DayRow, HourRow, ProgramEventRow } from '@/repositories/productivity-downtime.repo';
import type { ProgramSource } from '@/repositories/program-link';
import type { EventClock } from '@/validators/settings.schema';
import { bucketOf, PLANNED_STOPS, shiftOf, toPlantTime, type Grain } from './flame';
import type { Ratio } from './kpi';

/**
 * Downtime from the machine event log, every machine. Decision of 2026-12-08: End Of Shift and Break are planned
 * stops; every other DownTime reason (and DownTime without a reason) is unplanned downtime. Hours are ElapsedTime as
 * exported, on the event start date; nothing is split, capped or dropped (long events are flagged, not removed).
 */

export type EventKind = 'running' | 'planned' | 'unplanned' | 'other';
export const NO_REASON = 'No reason given';
export function kindOf(status: string | null, reason: string | null): EventKind {
  if (status === 'Running') return 'running';
  if (status !== 'DownTime') return 'other';
  return (PLANNED_STOPS as readonly string[]).includes(reason ?? '') ? 'planned' : 'unplanned';
}
const reasonLabel = (r: string | null) => r ?? NO_REASON;
const ratio = (num: number, den: number): Ratio => (den > 0 ? { value: num / den } : { value: null, reason: 'No running or unplanned downtime hours in the selection' });

export interface Totals {
  events: number;
  running: number;
  planned: number;
  unplanned: number;
  other: number;
  unplannedEvents: number;
  /** Running / (running + unplanned downtime): planned stops are left out, as in Flame OEE. */
  availability: Ratio;
}
function emptyTotals(): Omit<Totals, 'availability'> {
  return { events: 0, running: 0, planned: 0, unplanned: 0, other: 0, unplannedEvents: 0 };
}
function add(t: Omit<Totals, 'availability'>, r: DayRow) {
  const h = Number(r.hours ?? 0);
  const n = Number(r.events);
  const k = kindOf(r.status, r.reason);
  t.events += n;
  t[k] += h;
  if (k === 'unplanned') t.unplannedEvents += n;
}
const finish = (t: Omit<Totals, 'availability'>): Totals => ({ ...t, availability: ratio(t.running, t.running + t.unplanned) });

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

export interface ParetoRow {
  reason: string;
  /** The reason as stored (null: DownTime without a reason). */
  raw: string | null;
  hours: number;
  events: number;
  /** Mean hours per event that has a duration (events without one are counted, not averaged in). */
  averageHours: number | null;
  share: number;
  cumulative: number;
}
/** Unplanned downtime by reason, largest first, with share and cumulative share of the unplanned hours. */
export function pareto(rows: DayRow[]): ParetoRow[] {
  const by = new Map<string, { raw: string | null; hours: number; events: number; timed: number }>();
  for (const r of rows) {
    if (kindOf(r.status, r.reason) !== 'unplanned') continue;
    const k = reasonLabel(r.reason);
    const s = by.get(k) ?? { raw: r.reason, hours: 0, events: 0, timed: 0 };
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
      return { reason, raw: s.raw, hours: s.hours, events: s.events, averageHours: s.timed ? s.hours / s.timed : null, share: total > 0 ? s.hours / total : 0, cumulative: total > 0 ? cum / total : 0 };
    });
}

/** Planned stops by reason (End Of Shift, Break), shown apart from the losses. */
export function plannedStops(rows: DayRow[]): { reason: string; hours: number; events: number }[] {
  const by = new Map<string, { hours: number; events: number }>();
  for (const r of rows) {
    if (kindOf(r.status, r.reason) !== 'planned') continue;
    const s = by.get(r.reason!) ?? { hours: 0, events: 0 };
    s.hours += Number(r.hours ?? 0);
    s.events += Number(r.events);
    by.set(r.reason!, s);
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
  const by = new Map<string, { t: Omit<Totals, 'availability'>; focus: number }>();
  for (const r of rows) {
    const k = bucketOf(r.date, grain);
    const s = by.get(k) ?? { t: emptyTotals(), focus: 0 };
    add(s.t, r);
    if (kindOf(r.status, r.reason) === 'unplanned' && (reason === undefined || reasonLabel(r.reason) === reason)) s.focus += Number(r.hours ?? 0);
    by.set(k, s);
  }
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([bucket, s]) => ({ bucket, unplanned: s.t.unplanned, planned: s.t.planned, running: s.t.running, focus: s.focus, availability: ratio(s.t.running, s.t.running + s.t.unplanned) }));
}

/** Unplanned hours per machine for the largest reasons of the selection (the rest stays in the machine total). */
export function machineReasonMatrix(rows: DayRow[], top = 8): { reasons: string[]; machines: { machine: string; total: number; cells: Record<string, number> }[] } {
  const reasons = pareto(rows).slice(0, top).map((p) => p.reason);
  const by = new Map<string, { total: number; cells: Record<string, number> }>();
  for (const r of rows) {
    if (kindOf(r.status, r.reason) !== 'unplanned') continue;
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
  const by = new Map<ShiftSplit['shift'], { t: Omit<Totals, 'availability'>; reasons: Record<string, number> }>();
  for (const r of rows) {
    let shift: ShiftSplit['shift'] = 'Unknown time';
    if (r.hh !== null && /^\d\d$/.test(r.hh)) {
      const t = toPlantTime(r.date, `${r.hh}0000`, clock);
      shift = shiftOf(t.date, t.hms).shift;
    }
    const s = by.get(shift) ?? { t: emptyTotals(), reasons: {} };
    add(s.t, r);
    if (kindOf(r.status, r.reason) === 'unplanned') s.reasons[reasonLabel(r.reason)] = (s.reasons[reasonLabel(r.reason)] ?? 0) + Number(r.hours ?? 0);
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
  const by = new Map<string, { program: string | null; t: Omit<Totals, 'availability'>; reasons: Map<string, number>; machines: Map<string, number>; sources: Partial<Record<ProgramSource, number>> }>();
  for (const r of rows) {
    const k = r.program ?? '';
    const s = by.get(k) ?? { program: r.program, t: emptyTotals(), reasons: new Map<string, number>(), machines: new Map<string, number>(), sources: {} as Partial<Record<ProgramSource, number>> };
    add(s.t, { date: '', machine: r.machine, status: r.status, reason: r.reason, events: r.events, hours: r.hours });
    if (kindOf(r.status, r.reason) === 'unplanned') {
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
    if (kindOf(r.status, r.reason) !== 'unplanned') continue;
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
