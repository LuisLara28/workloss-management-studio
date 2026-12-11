/**
 * Downtime analytics (specification section 9): KPIs, breakdowns by any dimension with a chosen metric, frequency
 * versus duration, machine × day heatmap and recurrence. Pure functions over the grouped, classified event rows of
 * productivity-downtime.repo (one row per date, machine, status, description and standardized reason). Nothing is
 * attributed to a program here and no cost is derived from time.
 */
import type { DayRow } from '@/repositories/productivity-downtime.repo';
import { classify, NO_REASON, UNCLASSIFIED, type Classified } from './downtime';

export type DowntimeScope = 'unplanned' | 'planned' | 'all';
export type DowntimeMetric = 'hours' | 'events' | 'average' | 'share';
export type DowntimeDimension = 'reason' | 'standard' | 'category' | 'department' | 'machine' | 'loss' | 'planned';

export const METRIC_LABEL: Record<DowntimeMetric, string> = {
  hours: 'Total duration',
  events: 'Frequency',
  average: 'Average duration',
  share: '% of production time',
};
export const DIMENSION_LABEL: Record<DowntimeDimension, string> = {
  reason: 'Imported description',
  standard: 'Standardized reason',
  category: 'Category',
  department: 'Department',
  machine: 'Machine',
  loss: 'Six Big Losses',
  planned: 'Planned / unplanned',
};
const LOSS_NAME: Record<string, string> = {
  equipment_failure: 'Equipment failure', setup_adjustment: 'Setup and adjustments', minor_stops: 'Idling and minor stops',
  reduced_speed: 'Reduced speed', process_defects: 'Process defects', startup: 'Startup losses', none: 'Not a Six Big Loss',
};

const isDown = (c: Classified) => c.kind === 'planned' || c.kind === 'unplanned';
const inScope = (c: Classified, s: DowntimeScope) => (s === 'all' ? isDown(c) : c.kind === s);

/** Production time of the selection: running + downtime inside Planned Production Time (availability or performance loss). */
export function productionTime(rows: DayRow[]): number {
  let t = 0;
  for (const r of rows) {
    const c = classify(r);
    if (c.kind === 'running' || c.treatment === 'availability_loss' || c.treatment === 'performance_loss') t += Number(r.hours ?? 0);
  }
  return t;
}

export interface DowntimeKpis {
  total: number;
  planned: number;
  unplanned: number;
  /** Availability or performance loss. */
  includedInOee: number;
  excludedFromPpt: number;
  events: number;
  averageHours: number | null;
  longest: { hours: number; machine: string; reason: string; date: string } | null;
  mostAffectedMachine: { machine: string; hours: number } | null;
  mostFrequentReason: { reason: string; events: number } | null;
  highestImpactReason: { reason: string; hours: number } | null;
  /** Downtime counted in OEE ÷ (running + downtime counted in OEE). */
  shareOfProductionTime: number | null;
}

export function downtimeKpis(rows: DayRow[]): DowntimeKpis {
  const k = { total: 0, planned: 0, unplanned: 0, includedInOee: 0, excludedFromPpt: 0, events: 0, timedEvents: 0 };
  let longest: DowntimeKpis['longest'] = null;
  const machines = new Map<string, number>();
  const reasons = new Map<string, { events: number; hours: number }>();
  let running = 0;
  for (const r of rows) {
    const c = classify(r);
    const h = Number(r.hours ?? 0);
    if (c.kind === 'running') running += h;
    if (!isDown(c)) continue;
    k.total += h;
    k.events += Number(r.events);
    if (r.hours !== null) k.timedEvents += Number(r.events);
    if (c.kind === 'planned') k.planned += h;
    else k.unplanned += h;
    if (c.treatment === 'excluded') k.excludedFromPpt += h;
    else k.includedInOee += h;
    const max = r.max_hours === undefined || r.max_hours === null ? null : Number(r.max_hours);
    if (max !== null && (!longest || max > longest.hours)) longest = { hours: max, machine: r.machine, reason: r.reason ?? NO_REASON, date: r.date };
    if (c.kind === 'unplanned') {
      machines.set(r.machine, (machines.get(r.machine) ?? 0) + h);
      const key = r.reason ?? NO_REASON;
      const s = reasons.get(key) ?? { events: 0, hours: 0 };
      s.events += Number(r.events);
      s.hours += h;
      reasons.set(key, s);
    }
  }
  const top = <T,>(m: Map<string, T>, f: (v: T) => number) => [...m.entries()].sort((a, b) => f(b[1]) - f(a[1]))[0];
  const m = top(machines, (v) => v);
  const freq = top(reasons, (v) => v.events);
  const impact = top(reasons, (v) => v.hours);
  const base = running + k.includedInOee;
  return {
    total: k.total, planned: k.planned, unplanned: k.unplanned, includedInOee: k.includedInOee, excludedFromPpt: k.excludedFromPpt, events: k.events,
    averageHours: k.timedEvents ? k.total / k.timedEvents : null,
    longest,
    mostAffectedMachine: m ? { machine: m[0], hours: m[1] } : null,
    mostFrequentReason: freq ? { reason: freq[0], events: freq[1].events } : null,
    highestImpactReason: impact ? { reason: impact[0], hours: impact[1].hours } : null,
    shareOfProductionTime: base > 0 ? k.includedInOee / base : null,
  };
}

export interface BreakdownRow {
  key: string;
  /** For drill-down: the imported description (reason), the standardized reason id (standard) or the machine. */
  raw: string | number | null;
  hours: number;
  events: number;
  average: number | null;
  /** Hours ÷ production time of the whole selection. */
  share: number | null;
  value: number | null;
}

function keyOf(r: DayRow, c: Classified, d: DowntimeDimension): { key: string; raw: string | number | null } {
  switch (d) {
    case 'reason': return { key: r.reason ?? NO_REASON, raw: r.reason };
    case 'standard': return { key: c.standard ?? UNCLASSIFIED, raw: c.unclassified ? null : (r.std_id ?? null) };
    case 'category': return { key: c.unclassified ? UNCLASSIFIED : (r.std_category ?? 'No category'), raw: null };
    case 'department': return { key: c.unclassified ? UNCLASSIFIED : (r.std_department ?? 'No department'), raw: null };
    case 'machine': return { key: r.machine, raw: r.machine };
    case 'loss': return { key: c.unclassified ? UNCLASSIFIED : LOSS_NAME[r.std_loss ?? 'none'] ?? 'Not a Six Big Loss', raw: null };
    case 'planned': return { key: c.kind === 'planned' ? 'Planned' : 'Unplanned', raw: null };
  }
}

/** Downtime of the scope grouped by a dimension, sorted by the chosen metric (largest first). */
export function breakdown(rows: DayRow[], dimension: DowntimeDimension, metric: DowntimeMetric, scope: DowntimeScope): BreakdownRow[] {
  const prod = productionTime(rows);
  const by = new Map<string, { raw: string | number | null; hours: number; events: number; timed: number }>();
  for (const r of rows) {
    const c = classify(r);
    if (!inScope(c, scope)) continue;
    const { key, raw } = keyOf(r, c, dimension);
    const s = by.get(key) ?? { raw, hours: 0, events: 0, timed: 0 };
    s.hours += Number(r.hours ?? 0);
    s.events += Number(r.events);
    if (r.hours !== null) s.timed += Number(r.events);
    by.set(key, s);
  }
  return [...by.entries()]
    .map(([key, s]) => {
      const average = s.timed ? s.hours / s.timed : null;
      const share = prod > 0 ? s.hours / prod : null;
      const value = metric === 'hours' ? s.hours : metric === 'events' ? s.events : metric === 'average' ? average : share;
      return { key, raw: s.raw, hours: s.hours, events: s.events, average, share, value };
    })
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.key.localeCompare(b.key));
}

export interface ScatterPoint {
  key: string;
  raw: string | number | null;
  events: number;
  hours: number;
  average: number | null;
}
/** Frequency (events) versus total duration per reason, standardized reason or machine. */
export function frequencyDuration(rows: DayRow[], dimension: DowntimeDimension, scope: DowntimeScope): ScatterPoint[] {
  return breakdown(rows, dimension, 'hours', scope).map(({ key, raw, events, hours, average }) => ({ key, raw, events, hours, average }));
}

export interface Heatmap {
  machines: string[];
  dates: string[];
  /** cells[machine][date] = metric value (null: no downtime). */
  cells: Record<string, Record<string, number>>;
  max: number;
}
/** Machine × day matrix of the chosen metric for the scope (share: downtime ÷ that machine-day's production time). */
export function machineDayHeatmap(rows: DayRow[], metric: DowntimeMetric, scope: DowntimeScope): Heatmap {
  const acc = new Map<string, { hours: number; events: number; timed: number; prod: number }>();
  const machines = new Set<string>();
  const dates = new Set<string>();
  for (const r of rows) {
    const c = classify(r);
    const k = `${r.machine}|${r.date}`;
    const s = acc.get(k) ?? { hours: 0, events: 0, timed: 0, prod: 0 };
    const h = Number(r.hours ?? 0);
    if (c.kind === 'running' || c.treatment === 'availability_loss' || c.treatment === 'performance_loss') s.prod += h;
    if (inScope(c, scope)) {
      s.hours += h;
      s.events += Number(r.events);
      if (r.hours !== null) s.timed += Number(r.events);
    }
    acc.set(k, s);
    machines.add(r.machine);
    dates.add(r.date);
  }
  const cells: Heatmap['cells'] = {};
  let max = 0;
  for (const [k, s] of acc) {
    if (!s.events) continue;
    const [m, d] = k.split('|') as [string, string];
    const v = metric === 'hours' ? s.hours : metric === 'events' ? s.events : metric === 'average' ? (s.timed ? s.hours / s.timed : null) : s.prod > 0 ? s.hours / s.prod : null;
    if (v === null) continue;
    (cells[m] ??= {})[d] = v;
    max = Math.max(max, v);
  }
  return { machines: [...machines].sort(), dates: [...dates].sort(), cells, max };
}

export interface Recurrence {
  reason: string;
  raw: string | null;
  /** Days with at least one event of the reason. */
  days: number;
  /** Days of the selection that have any downtime. */
  ofDays: number;
  machines: number;
  events: number;
  hours: number;
}
/** How often each reason comes back: days with it out of the days with any downtime, most recurrent first. */
export function recurrence(rows: DayRow[], scope: DowntimeScope = 'unplanned'): Recurrence[] {
  const allDays = new Set<string>();
  const by = new Map<string, { raw: string | null; days: Set<string>; machines: Set<string>; events: number; hours: number }>();
  for (const r of rows) {
    const c = classify(r);
    if (!isDown(c)) continue;
    allDays.add(r.date);
    if (!inScope(c, scope)) continue;
    const key = r.reason ?? NO_REASON;
    const s = by.get(key) ?? { raw: r.reason, days: new Set<string>(), machines: new Set<string>(), events: 0, hours: 0 };
    s.days.add(r.date);
    s.machines.add(r.machine);
    s.events += Number(r.events);
    s.hours += Number(r.hours ?? 0);
    by.set(key, s);
  }
  return [...by.entries()]
    .map(([reason, s]) => ({ reason, raw: s.raw, days: s.days.size, ofDays: allDays.size, machines: s.machines.size, events: s.events, hours: s.hours }))
    .sort((a, b) => b.days - a.days || b.hours - a.hours);
}
