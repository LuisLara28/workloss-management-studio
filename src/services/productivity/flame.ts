import type { CrewRow, DailyRow, EventLite, OeeRowLite, OrderRow } from '@/repositories/productivity-flame.repo';
import type { OeeSumsRow } from '@/repositories/productivity-kpi.repo';
import { weekStartISO } from '@/utils/dates';
import type { EventClock } from '@/validators/settings.schema';
import { flameOeeFrom, type FlameOee } from './kpi';

/**
 * Flame Productivity (SLF01, SLF02). Definition approved on 2026-12-08: End Of Shift and Break are planned stops, not
 * losses (A = RunHours / (RunHours + DownHours − BreakHours), as in Cognos); quantities are yards. Every figure is a
 * ratio of sums of the imported rows; nothing is averaged, clipped or stored.
 */

export const PLANNED_STOPS = ['End Of Shift', 'Break'] as const;
export type Grain = 'day' | 'week' | 'month';

const add = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : a + b);
const num = (x: number | null | undefined) => (x === null || x === undefined ? null : Number(x));

/** Adds two sets of OEE component sums: blanks stay blank, counts add. */
export function addSums(a: OeeSumsRow, b: OeeSumsRow): OeeSumsRow {
  return {
    machine: a.machine === b.machine ? a.machine : null,
    period_key: a.period_key === b.period_key ? a.period_key : null,
    rows: Number(a.rows) + Number(b.rows),
    R: add(num(a.R), num(b.R)), nR: Number(a.nR) + Number(b.nR),
    D: add(num(a.D), num(b.D)), nD: Number(a.nD) + Number(b.nD),
    B: add(num(a.B), num(b.B)), nB: Number(a.nB) + Number(b.nB),
    Q: add(num(a.Q), num(b.Q)), nQ: Number(a.nQ) + Number(b.nQ),
    S: add(num(a.S), num(b.S)), nS: Number(a.nS) + Number(b.nS),
    F: add(num(a.F), num(b.F)), nF: Number(a.nF) + Number(b.nF),
    nonpositive_run: Number(a.nonpositive_run) + Number(b.nonpositive_run),
    performance_over: Number(a.performance_over) + Number(b.performance_over),
    quality_over: Number(a.quality_over) + Number(b.quality_over),
    oee_over: Number(a.oee_over) + Number(b.oee_over),
  };
}
export const sumAll = (rows: OeeSumsRow[]): OeeSumsRow | null => (rows.length ? rows.reduce(addSums) : null);

export function bucketOf(date: string, grain: Grain): string {
  return grain === 'day' ? date : grain === 'week' ? weekStartISO(date) : date.slice(0, 7);
}

export interface TrendPoint {
  /** Day, Monday of the week, or YYYY-MM. */
  bucket: string;
  byMachine: Record<string, FlameOee>;
  /** Both machines together (ratios of the summed components, not an average of the two). */
  all: FlameOee;
}
/** OEE and its components per day, week or month, per machine and for both machines together. */
export function trend(rows: DailyRow[], grain: Grain): TrendPoint[] {
  const buckets = new Map<string, DailyRow[]>();
  for (const r of rows) {
    const k = bucketOf(r.date, grain);
    buckets.set(k, [...(buckets.get(k) ?? []), r]);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([bucket, list]) => {
      const byMachine: Record<string, FlameOee> = {};
      for (const m of [...new Set(list.map((r) => r.machine!))]) byMachine[m] = flameOeeFrom(sumAll(list.filter((r) => r.machine === m))!);
      return { bucket, byMachine, all: flameOeeFrom(sumAll(list)!) };
    });
}

export interface Cascade {
  hours: {
    /** RunHours + DownHours − BreakHours (End Of Shift is not in DownHours; Break is taken out: both planned stops). */
    planned: number | null;
    availabilityLoss: number | null;
    run: number | null;
    performanceLoss: number | null;
    /** StdHours: the time the yards run would take at standard rate. */
    standard: number | null;
    qualityLoss: number | null;
    /** StdHours × quality: the time that made good yards at standard rate. productive / planned = OEE. */
    productive: number | null;
  };
  yards: {
    /** Yards per standard hour of the selection (QtyRun / StdHours). */
    rate: number | null;
    /** Planned time at the standard rate. */
    ideal: number | null;
    availabilityLoss: number | null;
    performanceLoss: number | null;
    run: number | null;
    qualityLoss: number | null;
    good: number | null;
  };
}
/**
 * Where the planned time and yards went. Hours: planned → availability loss → run → performance loss → standard →
 * quality loss → productive. Yards: equivalent yards at the standard rate for the time losses, actual yards for quality.
 * A negative performance loss means StdHours above RunHours (performance over 100 %): shown as it is.
 */
export function lossCascade(k: FlameOee): Cascade {
  const { R, D, B, Q, S, F } = k.components;
  const planned = k.plannedHours;
  const availabilityLoss = D === null ? null : D - (B ?? 0);
  const quality = k.quality.value;
  const productive = S !== null && quality !== null ? S * quality : null;
  const rate = Q !== null && S !== null && S > 0 ? Q / S : null;
  const times = (h: number | null) => (h === null || rate === null ? null : h * rate);
  return {
    hours: {
      planned, availabilityLoss, run: R,
      performanceLoss: R !== null && S !== null ? R - S : null,
      standard: S,
      qualityLoss: S !== null && productive !== null ? S - productive : null,
      productive,
    },
    yards: {
      rate, ideal: times(planned), availabilityLoss: times(availabilityLoss),
      performanceLoss: times(R !== null && S !== null ? R - S : null),
      run: Q, qualityLoss: Q !== null && F !== null ? Q - F : null, good: F,
    },
  };
}

/** Unplanned downtime (every DownTime event except the planned stops) by reason, from the machine event log. */
export function availabilityLossByReason(events: EventLite[]): { reason: string; hours: number; events: number }[] {
  const by = new Map<string, { hours: number; events: number }>();
  for (const e of events) {
    if (e.status !== 'DownTime' || (PLANNED_STOPS as readonly string[]).includes(e.reason ?? '')) continue;
    const k = e.reason ?? 'Unknown (no reason)';
    const s = by.get(k) ?? { hours: 0, events: 0 };
    s.hours += Number(e.hours ?? 0);
    s.events += 1;
    by.set(k, s);
  }
  return [...by.entries()].map(([reason, s]) => ({ reason, ...s })).sort((a, b) => b.hours - a.hours);
}

// Orders and programs ------------------------------------------------------------------------------------------

export interface FlameOrder extends OrderRow {
  kpi: FlameOee;
  /**
   * Workloss program when the order exists in Workloss, otherwise the single program of its roll records, otherwise the
   * program of its stock item when every order of that item has one same program (repositories/program-link.ts).
   */
  program: string | null;
  programSource: 'workloss' | 'rolls' | 'item' | null;
  /** Planned hours not turned into good yards at standard rate (planned − productive). */
  lostHours: number | null;
}
export function buildOrders(rows: OrderRow[]): FlameOrder[] {
  return rows.map((r) => {
    const kpi = flameOeeFrom(r);
    const c = lossCascade(kpi);
    const program = r.program ?? null;
    const src = r.program_source;
    return {
      ...r, kpi, program,
      programSource: src === 'workloss_order' ? 'workloss' : src === 'roll_order' ? 'rolls' : src ? 'item' : null,
      lostHours: c.hours.planned !== null && c.hours.productive !== null ? c.hours.planned - c.hours.productive : null,
    };
  });
}

export interface FlameProgram {
  program: string | null;
  classes: string[];
  machines: string[];
  orders: number;
  kpi: FlameOee;
  lostHours: number | null;
}
/** Orders grouped by program (their components summed, never their ratios averaged). */
export function buildPrograms(orders: FlameOrder[]): FlameProgram[] {
  const by = new Map<string, FlameOrder[]>();
  for (const o of orders) {
    const k = o.program ?? '';
    by.set(k, [...(by.get(k) ?? []), o]);
  }
  return [...by.entries()].map(([k, list]) => {
    const kpi = flameOeeFrom(sumAll(list)!);
    const c = lossCascade(kpi);
    return {
      program: k || null,
      classes: [...new Set(list.map((o) => o.workloss_class).filter((x): x is string => Boolean(x)))].sort(),
      machines: [...new Set(list.map((o) => o.machine!))].sort(),
      orders: list.length, kpi,
      lostHours: c.hours.planned !== null && c.hours.productive !== null ? c.hours.planned - c.hours.productive : null,
    };
  }).sort((a, b) => (b.lostHours ?? 0) - (a.lostHours ?? 0));
}

// Shifts (preliminary) -----------------------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, '0');
function nthSunday(year: number, month: number, n: number): number {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return 1 + ((7 - first) % 7) + 7 * (n - 1);
}
/** Times arrive as HH:MM:SS (stored) or HHMMSS; compared as HHMMSS. */
const compact = (hms: string) => hms.replace(/:/g, '').padStart(6, '0');
/** US daylight saving time on the event clock: second Sunday of March 02:00 to first Sunday of November 02:00. */
export function usDst(date: string, hms: string): boolean {
  const y = Number(date.slice(0, 4));
  const start = `${y}-03-${pad(nthSunday(y, 3, 2))}T020000`;
  const end = `${y}-11-${pad(nthSunday(y, 11, 1))}T020000`;
  const t = `${date}T${compact(hms)}`;
  return t >= start && t < end;
}
/** Event start on the plant clock (León, no daylight saving time), as HHMMSS. */
export function toPlantTime(date: string, time: string, clock: EventClock): { date: string; hms: string } {
  const hms = compact(time);
  if (clock === 'plant_local' || !usDst(date, hms)) return { date, hms };
  const h = Number(hms.slice(0, 2));
  if (h >= 1) return { date, hms: `${pad(h - 1)}${hms.slice(2)}` };
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return { date: d.toISOString().slice(0, 10), hms: `23${hms.slice(2)}` };
}
/** Workloss shift rule: Day 07:00–19:00; Night belongs to the day it started (00:00–06:59 to the day before). */
export function shiftOf(date: string, time: string): { shift: 'Day' | 'Night'; shiftDate: string } {
  const hms = compact(time);
  if (hms >= '070000' && hms < '190000') return { shift: 'Day', shiftDate: date };
  if (hms >= '190000') return { shift: 'Night', shiftDate: date };
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return { shift: 'Night', shiftDate: d.toISOString().slice(0, 10) };
}

const IGNORED = new Set(['', 'UNKNOWN', 'UNASSIGNED']);
/** Supervisor or leader on duty, with the rules of the Workloss personnel view (order_personnel). */
export function crewOf(crew: CrewRow[], shift: 'Day' | 'Night', shiftDate: string, machine: string, role: 'supervisor' | 'leader'): string {
  if (shiftDate < '2026-08-01') return 'Not tracked';
  const names = crew
    .filter((c) => c.shift === shift && shiftDate >= c.start_date && (c.end_date === null || shiftDate <= c.end_date) && (role === 'supervisor' || c.machine.toUpperCase() === machine.toUpperCase()))
    .map((c) => (c[role] ?? '').trim())
    .filter((n) => !IGNORED.has(n.toUpperCase()));
  const distinct = [...new Set(names.map((n) => n.toUpperCase()))];
  if (!distinct.length) return 'Unassigned';
  const first = [...names].sort()[0]!;
  return distinct.length > 1 || first.toUpperCase().startsWith('CONFLICT:') ? 'Conflict' : first;
}

export type ShiftGroup = 'shift' | 'supervisor' | 'leader';
export const UNASSIGNED = 'No running event';
export interface ShiftRow {
  group: string;
  events: number;
  runHours: number;
  /** DownTime events other than End Of Shift and Break. */
  unplannedHours: number;
  plannedStopHours: number;
  /** StdHours, QtyRun and FQRun of the OEE rows, shared out by the running time of each order and day. */
  standardHours: number;
  yardsRun: number;
  goodYards: number;
  kpi: FlameOee;
}
/**
 * Preliminary shift view. Event time comes straight from the event log, each event in the shift where it started (on
 * the plant clock). Standard hours and yards of each OEE row (machine, order, day) are shared out by that order's
 * running time per shift that day; rows without a running event stay in "No running event", so totals add up.
 */
export function shiftAllocation(oee: OeeRowLite[], events: EventLite[], clock: EventClock, crew: CrewRow[], group: ShiftGroup): { rows: ShiftRow[]; unallocated: { rows: number; standardHours: number; yardsRun: number; goodYards: number } } {
  const keyOf = (e: { machine: string; order_num: string | null; date: string }) => `${e.machine}\u001f${e.order_num ?? ''}\u001f${e.date}`;
  const acc = new Map<string, { events: number; run: number; unplanned: number; planned: number; S: number; Q: number; F: number }>();
  const get = (g: string) => {
    const a = acc.get(g) ?? { events: 0, run: 0, unplanned: 0, planned: 0, S: 0, Q: 0, F: 0 };
    acc.set(g, a);
    return a;
  };
  const runByKey = new Map<string, Map<string, number>>();
  for (const e of events) {
    let g = 'Unknown time';
    if (e.start_hms) {
      const t = toPlantTime(e.start_date, e.start_hms, clock);
      const s = shiftOf(t.date, t.hms);
      g = group === 'shift' ? s.shift : crewOf(crew, s.shift, s.shiftDate, e.machine, group);
    }
    const a = get(g);
    const h = Number(e.hours ?? 0);
    a.events += 1;
    if (e.status === 'Running') {
      a.run += h;
      const k = keyOf({ machine: e.machine, order_num: e.order_num, date: e.start_date });
      const m = runByKey.get(k) ?? new Map<string, number>();
      m.set(g, (m.get(g) ?? 0) + h);
      runByKey.set(k, m);
    } else if (e.status === 'DownTime') {
      if ((PLANNED_STOPS as readonly string[]).includes(e.reason ?? '')) a.planned += h;
      else a.unplanned += h;
    }
  }
  const unallocated = { rows: 0, standardHours: 0, yardsRun: 0, goodYards: 0 };
  for (const r of oee) {
    const shares = runByKey.get(keyOf({ machine: r.machine, order_num: r.order_num, date: r.run_date }));
    const total = shares ? [...shares.values()].reduce((x, y) => x + y, 0) : 0;
    if (!shares || total <= 0) {
      unallocated.rows += 1;
      unallocated.standardHours += Number(r.S ?? 0);
      unallocated.yardsRun += Number(r.Q ?? 0);
      unallocated.goodYards += Number(r.F ?? 0);
      continue;
    }
    for (const [g, h] of shares) {
      const a = get(g);
      a.S += Number(r.S ?? 0) * (h / total);
      a.Q += Number(r.Q ?? 0) * (h / total);
      a.F += Number(r.F ?? 0) * (h / total);
    }
  }
  const rows = [...acc.entries()].map(([g, a]) => ({
    group: g, events: a.events, runHours: a.run, unplannedHours: a.unplanned, plannedStopHours: a.planned, standardHours: a.S, yardsRun: a.Q, goodYards: a.F,
    kpi: flameOeeFrom({ machine: null, period_key: null, rows: a.events, R: a.run, nR: a.events, D: a.unplanned, nD: a.events, B: 0, nB: a.events, Q: a.Q, nQ: a.events, S: a.S, nS: a.events, F: a.F, nF: a.events, nonpositive_run: 0, performance_over: 0, quality_over: 0, oee_over: 0 }),
  }));
  const order = (g: string) => (g === 'Day' ? 0 : g === 'Night' ? 1 : ['Unassigned', 'Conflict', 'Not tracked', 'Unknown time'].includes(g) ? 3 : 2);
  rows.sort((a, b) => order(a.group) - order(b.group) || a.group.localeCompare(b.group));
  return { rows, unallocated };
}
