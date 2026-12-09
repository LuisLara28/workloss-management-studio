import type { DbAdapter } from '@/database/adapter';
import {
  eventSums, flameOeeSums, flameRollRows, inspectionRollsByUom, inspectionSums, oeeKeyCoverage, runHoursByKey, setupStats,
  type EventSumRow, type InspectionSumRow, type OeeGroup, type OeeSumsRow, type ProdFilter,
} from '@/repositories/productivity-kpi.repo';

/**
 * Productivity KPIs, phase 1. Every figure is computed from the imported records each time it is asked for; nothing
 * is stored or hardcoded. All are PRELIMINARY: they replicate the Cognos definitions in the specification and stay
 * labelled so until the business decisions of section 8 are approved. Ratios are fractions (format ×100 once), never
 * averaged, never clipped at 100%, and null with a reason when they cannot be calculated.
 */
export const KPI_STATUS = 'preliminary' as const;

export interface Ratio {
  value: number | null;
  /** Why the value is null. */
  reason?: string;
}
const ratio = (num: number | null, den: number | null, what: string): Ratio => {
  if (num === null || den === null) return { value: null, reason: `No ${what} data in the selection` };
  if (!(den > 0)) return { value: null, reason: `The ${what} denominator is ${den}, not above 0` };
  return { value: num / den };
};

export interface FlameOee {
  machine: string | null;
  periodKey: string | null;
  status: typeof KPI_STATUS;
  rows: number;
  components: { R: number | null; D: number | null; B: number | null; Q: number | null; S: number | null; F: number | null };
  /** Rows where the component is blank (left out of its sum, not counted as 0). */
  missing: { R: number; D: number; B: number; Q: number; S: number; F: number };
  plannedHours: number | null;
  availability: Ratio;
  performance: Ratio;
  quality: Ratio;
  oee: Ratio;
  flags: { nonpositiveRunHours: number; performanceOver100: number; qualityOver100: number; oeeOver100: number };
}

/** A = R / (R + D − B), P = S / R, Q = F / QtyRun, OEE = A × P × Q, from sums of non-blank components. */
export function flameOeeFrom(row: OeeSumsRow): FlameOee {
  const n = (x: number | null | undefined) => (x === null || x === undefined ? null : Number(x));
  const R = n(row.R), D = n(row.D), B = n(row.B), Q = n(row.Q), S = n(row.S), F = n(row.F);
  const planned = R === null ? null : R + (D ?? 0) - (B ?? 0);
  const availability = ratio(R, planned, 'planned time (RunHours + DownHours − BreakHours)');
  const performance = ratio(S, R, 'RunHours');
  const quality = ratio(F, Q, 'QtyRun');
  const oee: Ratio =
    availability.value !== null && performance.value !== null && quality.value !== null
      ? { value: availability.value * performance.value * quality.value }
      : { value: null, reason: availability.reason ?? performance.reason ?? quality.reason };
  const rows = Number(row.rows);
  return {
    machine: row.machine, periodKey: row.period_key, status: KPI_STATUS, rows,
    components: { R, D, B, Q, S, F },
    missing: { R: rows - Number(row.nR), D: rows - Number(row.nD), B: rows - Number(row.nB), Q: rows - Number(row.nQ), S: rows - Number(row.nS), F: rows - Number(row.nF) },
    plannedHours: planned, availability, performance, quality, oee,
    flags: { nonpositiveRunHours: Number(row.nonpositive_run ?? 0), performanceOver100: Number(row.performance_over ?? 0), qualityOver100: Number(row.quality_over ?? 0), oeeOver100: Number(row.oee_over ?? 0) },
  };
}

export async function flameOee(db: DbAdapter, f: ProdFilter, group: OeeGroup = 'all'): Promise<FlameOee[]> {
  return (await flameOeeSums(db, f, group)).filter((r) => Number(r.rows) > 0).map(flameOeeFrom);
}

export interface DowntimeSummary {
  machine: string;
  periodKey: string;
  runningHours: number;
  /** Every DownTime event, End Of Shift and Break included. */
  totalDowntimeHours: number;
  endOfShiftHours: number;
  breakHours: number;
  /** DownTime without End Of Shift: what the OEE export counts as DownHours in these files (policy to confirm). */
  oeeScopeDowntimeHours: number;
  unknownReasonHours: number;
  byReason: { reason: string; events: number; hours: number }[];
  eventsOver24h: number;
  crossingMidnight: number;
  eventsWithoutDuration: number;
  otherStatusHours: number;
}
export function downtimeFrom(rows: EventSumRow[]): DowntimeSummary[] {
  const by = new Map<string, DowntimeSummary>();
  for (const r of rows) {
    const key = `${r.machine}\u001f${r.period_key}`;
    const s = by.get(key) ?? {
      machine: r.machine, periodKey: r.period_key, runningHours: 0, totalDowntimeHours: 0, endOfShiftHours: 0, breakHours: 0, oeeScopeDowntimeHours: 0,
      unknownReasonHours: 0, byReason: [], eventsOver24h: 0, crossingMidnight: 0, eventsWithoutDuration: 0, otherStatusHours: 0,
    };
    const h = Number(r.hours ?? 0);
    s.eventsOver24h += Number(r.over_24h);
    s.crossingMidnight += Number(r.crossing);
    s.eventsWithoutDuration += Number(r.events) - Number(r.with_hours);
    if (r.status === 'Running') s.runningHours += h;
    else if (r.status === 'DownTime') {
      s.totalDowntimeHours += h;
      if (r.reason === 'End Of Shift') s.endOfShiftHours += h;
      else s.oeeScopeDowntimeHours += h;
      if (r.reason === 'Break') s.breakHours += h;
      if (r.reason === null) s.unknownReasonHours += h;
      s.byReason.push({ reason: r.reason ?? 'Unknown (no reason)', events: Number(r.events), hours: h });
    } else s.otherStatusHours += h;
    by.set(key, s);
  }
  for (const s of by.values()) s.byReason.sort((a, b) => b.hours - a.hours);
  return [...by.values()];
}
export async function downtime(db: DbAdapter, f: ProdFilter): Promise<DowntimeSummary[]> {
  return downtimeFrom(await eventSums(db, f));
}

export interface RunDiscrepancy {
  machine: string;
  orderNum: string;
  date: string;
  periodKey: string;
  oeeRunHours: number | null;
  eventsRunHours: number | null;
  difference: number | null;
  kind: 'difference' | 'only_in_oee' | 'only_in_events';
}
export interface Reconciliation {
  tolerance: number;
  keys: number;
  matched: number;
  discrepancies: RunDiscrepancy[];
  /** Monthly flame-machine level: OEE DownHours / BreakHours against the event log. */
  monthly: { machine: string; periodKey: string; oeeDown: number | null; eventsDown: number; oeeBreak: number | null; eventsBreak: number; oeeRun: number | null; eventsRun: number }[];
}
export const RUN_TOLERANCE_HOURS = 0.01;

/** OEE against the event log at machine / order / date; neither source overrides the other. */
export async function reconcile(db: DbAdapter, f: ProdFilter): Promise<Reconciliation> {
  const [rows, oee, events] = await Promise.all([runHoursByKey(db, f), flameOee(db, f, 'machine_period'), downtime(db, { ...f, machines: f.machines?.length ? f.machines : ['SLF01', 'SLF02'] })]);
  const discrepancies: RunDiscrepancy[] = [];
  let matched = 0;
  for (const r of rows) {
    const o = r.oee_run === null ? null : Number(r.oee_run);
    const e = r.events_run === null ? null : Number(r.events_run);
    const base = { machine: r.machine, orderNum: r.order_num, date: r.date, periodKey: r.period_key, oeeRunHours: o, eventsRunHours: e };
    // Hours are compared as recorded: a key on one side only agrees when its hours are 0 there (5 OEE rows report
    // RunHours 0 with no running event). Anything at or above the tolerance is listed, never overridden.
    const diff = (o ?? 0) - (e ?? 0);
    if (Math.abs(diff) < RUN_TOLERANCE_HOURS) matched++;
    else discrepancies.push({ ...base, difference: diff, kind: !r.in_events ? 'only_in_oee' : !r.in_oee ? 'only_in_events' : 'difference' });
  }
  const monthly = oee.map((x) => {
    const ev = events.find((d) => d.machine === x.machine && d.periodKey === x.periodKey);
    return {
      machine: x.machine!, periodKey: x.periodKey!, oeeDown: x.components.D, eventsDown: ev?.oeeScopeDowntimeHours ?? 0, oeeBreak: x.components.B,
      eventsBreak: ev?.breakHours ?? 0, oeeRun: x.components.R, eventsRun: ev?.runningHours ?? 0,
    };
  });
  return { tolerance: RUN_TOLERANCE_HOURS, keys: rows.length, matched, discrepancies, monthly };
}

export interface InspectionKpi {
  machine: string | null;
  periodKey: string | null;
  status: typeof KPI_STATUS;
  rows: number;
  staffedHours: number | null;
  webMovingHours: number | null;
  tasksAtStandardHours: number | null;
  loggedDowntimeHours: number | null;
  downtimeLogged: number | null;
  /** Signed: negative means Staffed HRS exceeds web + tasks + logged hours. */
  varianceHours: number | null;
  actualQuantity: number | null;
  missingActualQuantity: number;
  finRolls: number | null;
  /** (Web Moving HRS + Tasks @ Standard HRS) / Staffed HRS. Includes breaks; candidate, not official labor efficiency. */
  standardTimeRatio: Ratio;
}
export function inspectionFrom(r: InspectionSumRow): InspectionKpi {
  const n = (x: number | null) => (x === null ? null : Number(x));
  const web = n(r.web), tasks = n(r.tasks), staffed = n(r.staffed);
  return {
    machine: r.machine, periodKey: r.period_key, status: KPI_STATUS, rows: Number(r.rows), staffedHours: staffed, webMovingHours: web, tasksAtStandardHours: tasks,
    loggedDowntimeHours: n(r.logged), downtimeLogged: n(r.downtime_logged), varianceHours: n(r.variance), actualQuantity: n(r.actual_quantity),
    missingActualQuantity: Number(r.rows) - Number(r.with_quantity), finRolls: n(r.fin_rolls),
    standardTimeRatio: web === null || tasks === null ? { value: null, reason: 'No web or task hours in the selection' } : ratio(web + tasks, staffed, 'Staffed HRS'),
  };
}
export async function inspectionKpis(db: DbAdapter, f: ProdFilter, byMachine = false): Promise<InspectionKpi[]> {
  return (await inspectionSums(db, f, byMachine)).map(inspectionFrom);
}

export async function rollQuantities(db: DbAdapter, f: ProdFilter) {
  const [byUom, flame] = await Promise.all([inspectionRollsByUom(db, f), flameRollRows(db, f)]);
  return { byUom, flame };
}

export async function coverage(db: DbAdapter, f: ProdFilter) {
  const [keys, setup] = await Promise.all([oeeKeyCoverage(db, f), setupStats(db, f)]);
  return { keys, setup };
}
