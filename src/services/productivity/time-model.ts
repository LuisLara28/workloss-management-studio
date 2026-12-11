/**
 * Production time model (specification section 10): calendar time → scheduled time → excluded nonproduction time →
 * Planned Production Time → availability losses → operating time → performance losses → quality losses → fully
 * productive time, per machine and for the selection.
 *
 * Rules:
 * - Times come from the machine event log. With start time and duration an event is an interval: overlapping
 *   stretches of one machine count once (for the event that started first) and stretches outside the selected days are
 *   left out; both are reported. Events without a time or a duration keep their exported duration (no interval is
 *   invented).
 * - Days are the exported dates on the event clock; an event that crosses midnight is split between its days.
 * - Scheduled time is the time the event log covers: there is no shift calendar in the sources, which is reported.
 * - Each DownTime event counts by its classification (downtime.ts): excluded, availability loss or performance loss.
 * - Performance and quality come only from the OEE export (StdHours ÷ RunHours, FQRun ÷ QtyRun), for the machines that
 *   have it; elsewhere they are Not available and nothing is estimated. Performance above 100 % is never capped.
 */
import type { StdColumns } from '@/repositories/productivity-downtime.repo';
import { classify, type Treatment } from './downtime';
import type { Ratio } from './kpi';

export interface TimedEvent extends StdColumns {
  machine: string;
  date: string;
  /** HH:MM:SS or HHMMSS on the event clock; null when blank. */
  start: string | null;
  hours: number | null;
  status: string | null;
  reason: string | null;
}

export interface MachineStandards {
  /** Sums of the OEE export for the machine in the selection. */
  runHours: number | null;
  stdHours: number | null;
  qtyRun: number | null;
  goodQty: number | null;
}

export type Bucket = 'running' | Treatment | 'other';

export interface TimeBreakdown {
  calendar: number;
  /** Calendar time with no event of the machine. */
  notRecorded: number;
  /** Time covered by the event log (counted once). */
  scheduled: number;
  excluded: number;
  /** Planned Production Time = scheduled − excluded. */
  ppt: number;
  availabilityLoss: number;
  /** Operating time = PPT − availability losses (running plus stops counted as performance loss). */
  operating: number;
  running: number;
  /** Stops counted as performance loss (inside operating time). */
  performanceStops: number;
  /** Other statuses (neither Running nor DownTime): kept in PPT as availability loss and reported. */
  other: number;
  /** Operating time × (1 − Performance) + nothing else: null without production standards. */
  performanceLoss: number | null;
  qualityLoss: number | null;
  /** Operating × Performance × Quality. */
  productive: number | null;
  availability: Ratio;
  performance: Ratio;
  quality: Ratio;
  oee: Ratio;
}

export interface Reconciliation {
  /** Sum of exported ElapsedTime of the events in the selection. */
  exported: number;
  /** Hours counted in the model. */
  counted: number;
  /** Overlapping stretches counted once. */
  overlap: number;
  /** Stretches after the last selected day (long events). */
  outside: number;
  /** Events without a start time or duration (exported duration kept; overlaps cannot be checked). */
  untimedEvents: number;
}

export interface MachineTime extends TimeBreakdown {
  machine: string;
  reconciliation: Reconciliation;
  hasStandards: boolean;
}

export interface DayTime {
  date: string;
  running: number;
  availabilityLoss: number;
  performanceStops: number;
  excluded: number;
  other: number;
  /** Machine-days × 24 minus the hours above. */
  notRecorded: number;
}

export type WarningCode =
  | 'no_schedule'
  | 'overlap'
  | 'outside'
  | 'negative_operating'
  | 'long_events'
  | 'unclassified'
  | 'no_standards'
  | 'performance_over'
  | 'untimed'
  | 'over_calendar'
  | 'units';
export interface TimeWarning {
  code: WarningCode;
  severity: 'info' | 'warning';
  text: string;
  hours?: number;
  machines?: string[];
}

export interface TimeModel {
  days: number;
  machines: MachineTime[];
  total: TimeBreakdown;
  /** Machines whose productive time is known (OEE export); OEE of the total uses only these. */
  withStandards: string[];
  byDay: DayTime[];
  reconciliation: Reconciliation;
  warnings: TimeWarning[];
  /** Largest reasons per bucket (standardized name or description). */
  topReasons: Record<'excluded' | 'availability_loss' | 'performance_loss', { reason: string; hours: number }[]>;
}

const HOUR = 3_600_000;
/** Overlaps below a minute per machine are rounding between consecutive events, not a data problem. */
const OVERLAP_MIN = 1 / 60;
const dayMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const isoOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function startMs(date: string, start: string | null): number | null {
  if (!start) return null;
  const s = start.replace(/:/g, '');
  if (!/^\d{6}$/.test(s)) return null;
  const h = Number(s.slice(0, 2)), m = Number(s.slice(2, 4)), sec = Number(s.slice(4, 6));
  if (h > 23 || m > 59 || sec > 59) return null;
  return dayMs(date) + ((h * 60 + m) * 60 + sec) * 1000;
}

const r = (num: number | null, den: number | null, what: string): Ratio =>
  num === null || den === null ? { value: null, reason: `Not available: no ${what}` } : den > 0 ? { value: num / den } : { value: null, reason: `Not available: ${what} is zero` };

function bucketOf(e: TimedEvent): { bucket: Bucket; unclassified: boolean; label: string } {
  const c = classify(e);
  if (c.kind === 'running') return { bucket: 'running', unclassified: false, label: 'Running' };
  if (c.kind === 'other') return { bucket: 'other', unclassified: false, label: e.status ?? 'No status' };
  return { bucket: c.treatment ?? 'availability_loss', unclassified: c.unclassified, label: c.standard && !c.unclassified ? c.standard : `${e.reason ?? 'No reason given'} (unclassified)` };
}

function finish(t: Omit<TimeBreakdown, 'ppt' | 'operating' | 'scheduled' | 'notRecorded' | 'performanceLoss' | 'qualityLoss' | 'productive' | 'availability' | 'performance' | 'quality' | 'oee'> & { recorded: number }, std: MachineStandards | null): TimeBreakdown {
  const scheduled = t.recorded;
  const ppt = scheduled - t.excluded;
  const availabilityLoss = t.availabilityLoss + t.other;
  const operating = ppt - availabilityLoss;
  const p = std ? r(std.stdHours, std.runHours, 'RunHours in the OEE export') : { value: null, reason: 'Not available: no production standard for this machine in the sources' };
  const q = std ? r(std.goodQty, std.qtyRun, 'QtyRun in the OEE export') : { value: null, reason: 'Not available: no good and run quantities for this machine in the sources' };
  // Running time at standard rate; stops counted as performance loss produce nothing.
  const net = p.value === null ? null : t.running * p.value;
  const productive = net === null || q.value === null ? null : net * q.value;
  const availability = r(operating, ppt, 'Planned Production Time');
  const performance: Ratio = net === null ? p : r(net, operating, 'operating time');
  const quality = q;
  return {
    calendar: t.calendar,
    notRecorded: t.calendar - scheduled,
    scheduled,
    excluded: t.excluded,
    ppt,
    availabilityLoss,
    operating,
    running: t.running,
    performanceStops: t.performanceStops,
    other: t.other,
    performanceLoss: net === null ? null : operating - net,
    qualityLoss: net === null || productive === null ? null : net - productive,
    productive,
    availability,
    performance,
    quality,
    oee: productive === null ? { value: null, reason: performance.reason ?? quality.reason ?? 'Not available' } : r(productive, ppt, 'Planned Production Time'),
  };
}

/**
 * Builds the model for the selected days (inclusive, on the event clock) and machines. `machines` lists every machine
 * of the selection, so a machine without events still gets its calendar time.
 */
export function timeModel(input: { days: string[]; machines: string[]; events: TimedEvent[]; standards: Map<string, MachineStandards> }): TimeModel {
  const days = [...new Set(input.days)].sort();
  const daySet = new Set(days);
  const last = days.length ? dayMs(days[days.length - 1]!) + 24 * HOUR : 0;
  const machines = [...new Set([...input.machines, ...input.events.map((e) => e.machine)])].sort();
  const byDay = new Map<string, DayTime>(days.map((d) => [d, { date: d, running: 0, availabilityLoss: 0, performanceStops: 0, excluded: 0, other: 0, notRecorded: 0 }]));
  const top: TimeModel['topReasons'] = { excluded: [], availability_loss: [], performance_loss: [] };
  const topMap: Record<keyof TimeModel['topReasons'], Map<string, number>> = { excluded: new Map(), availability_loss: new Map(), performance_loss: new Map() };
  const warnings: TimeWarning[] = [];
  const overlapMachines = new Set<string>();
  const outsideMachines = new Set<string>();
  const negative: string[] = [];
  const noStd: string[] = [];
  const perfOver: string[] = [];
  let unclassified = 0;
  let longEvents = 0;
  let untimedTotal = 0;
  const result: MachineTime[] = [];

  for (const machine of machines) {
    const evs = input.events.filter((e) => e.machine === machine && daySet.has(e.date));
    const sums = { calendar: days.length * 24, recorded: 0, excluded: 0, availabilityLoss: 0, running: 0, performanceStops: 0, other: 0 };
    const rec: Reconciliation = { exported: 0, counted: 0, overlap: 0, outside: 0, untimedEvents: 0 };
    const add = (bucket: Bucket, label: string, hours: number, date: string | null, from?: number) => {
      if (hours <= 0) return;
      sums.recorded += hours;
      rec.counted += hours;
      if (bucket === 'running') sums.running += hours;
      else if (bucket === 'excluded') sums.excluded += hours;
      else if (bucket === 'availability_loss') sums.availabilityLoss += hours;
      else if (bucket === 'performance_loss') sums.performanceStops += hours;
      else sums.other += hours;
      if (bucket === 'excluded' || bucket === 'availability_loss' || bucket === 'performance_loss') topMap[bucket].set(label, (topMap[bucket].get(label) ?? 0) + hours);
      // Day split: an interval is cut at midnight; an untimed event stays on its date.
      const put = (d: string, h: number) => {
        const day = byDay.get(d);
        if (!day) return;
        const k = bucket === 'running' ? 'running' : bucket === 'excluded' ? 'excluded' : bucket === 'availability_loss' ? 'availabilityLoss' : bucket === 'performance_loss' ? 'performanceStops' : 'other';
        day[k] += h;
      };
      if (from === undefined || date === null) {
        if (date) put(date, hours);
        return;
      }
      let s = from;
      let left = hours * HOUR;
      while (left > 1e-6) {
        const end = dayMs(isoOf(s)) + 24 * HOUR;
        const part = Math.min(left, end - s);
        put(isoOf(s), part / HOUR);
        left -= part;
        s += part;
      }
    };
    const timed: { s: number; e: number; ev: TimedEvent }[] = [];
    for (const ev of evs) {
      const h = ev.hours === null ? null : Number(ev.hours);
      if (h !== null) rec.exported += h;
      if (h !== null && h > 24) longEvents += 1;
      const b = bucketOf(ev);
      if (b.unclassified && h) unclassified += h;
      const s = startMs(ev.date, ev.start);
      if (s === null || h === null || h < 0) {
        rec.untimedEvents += 1;
        if (h !== null && h > 0) add(b.bucket, b.label, h, ev.date);
        continue;
      }
      timed.push({ s, e: s + h * HOUR, ev });
    }
    timed.sort((a, b) => a.s - b.s || a.e - b.e);
    let cursor = -Infinity;
    for (const t of timed) {
      const b = bucketOf(t.ev);
      const end = Math.min(t.e, last);
      if (t.e > last) rec.outside += (t.e - Math.max(t.s, last)) / HOUR;
      const from = Math.max(t.s, cursor);
      if (end > t.s && cursor > t.s) rec.overlap += (Math.min(cursor, end) - t.s) / HOUR;
      if (end > from) add(b.bucket, b.label, (end - from) / HOUR, isoOf(from), from);
      cursor = Math.max(cursor, end);
    }
    untimedTotal += rec.untimedEvents;
    if (rec.overlap > OVERLAP_MIN) overlapMachines.add(machine);
    if (rec.outside > 1e-6) outsideMachines.add(machine);
    const std = input.standards.get(machine) ?? null;
    const hasStandards = Boolean(std && std.runHours !== null && std.stdHours !== null);
    const t = finish(sums, hasStandards ? std : null);
    if (t.operating < -1e-6) negative.push(machine);
    if (!hasStandards) noStd.push(machine);
    if (t.performance.value !== null && t.performance.value > 1) perfOver.push(machine);
    if (sums.recorded > sums.calendar + 1e-6) warnings.push({ code: 'over_calendar', severity: 'warning', text: `${machine}: more event time than calendar time after removing overlaps; check untimed events.`, machines: [machine] });
    result.push({ machine, ...t, reconciliation: rec, hasStandards });
  }

  for (const d of byDay.values()) d.notRecorded = machines.length * 24 - (d.running + d.availabilityLoss + d.performanceStops + d.excluded + d.other);
  for (const k of Object.keys(topMap) as (keyof typeof topMap)[]) top[k] = [...topMap[k].entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([reason, hours]) => ({ reason, hours }));

  // Total: times add up over machines; performance, quality and OEE only over machines with standards.
  const sum = (f: (m: MachineTime) => number) => result.reduce((a, m) => a + f(m), 0);
  const withStd = result.filter((m) => m.hasStandards);
  const total = finish(
    { calendar: sum((m) => m.calendar), recorded: sum((m) => m.scheduled), excluded: sum((m) => m.excluded), availabilityLoss: sum((m) => m.availabilityLoss - m.other), running: sum((m) => m.running), performanceStops: sum((m) => m.performanceStops), other: sum((m) => m.other) },
    null,
  );
  if (withStd.length) {
    const net = withStd.reduce((a, m) => a + (m.operating - (m.performanceLoss ?? 0)), 0);
    const productive = withStd.reduce((a, m) => a + (m.productive ?? 0), 0);
    const pptStd = withStd.reduce((a, m) => a + m.ppt, 0);
    const operatingStd = withStd.reduce((a, m) => a + m.operating, 0);
    const complete = withStd.length === result.length;
    total.performanceLoss = complete ? total.operating - net : null;
    total.qualityLoss = complete ? net - productive : null;
    total.productive = complete ? productive : null;
    total.performance = r(net, operatingStd, 'operating time');
    total.quality = r(productive, net, 'standard time');
    total.oee = r(productive, pptStd, 'Planned Production Time');
  }

  const recAll: Reconciliation = {
    exported: sum((m) => m.reconciliation.exported),
    counted: sum((m) => m.reconciliation.counted),
    overlap: sum((m) => m.reconciliation.overlap),
    outside: sum((m) => m.reconciliation.outside),
    untimedEvents: untimedTotal,
  };
  warnings.unshift({ code: 'no_schedule', severity: 'info', text: 'No shift calendar in the sources: scheduled time is the time the machine event log covers; days without events count as not recorded.' });
  if (overlapMachines.size) warnings.push({ code: 'overlap', severity: 'warning', text: 'Overlapping events: each overlapping stretch is counted once, for the event that started first.', hours: recAll.overlap, machines: [...overlapMachines] });
  if (recAll.outside > 1e-6) warnings.push({ code: 'outside', severity: 'info', text: 'Events running past the last selected day: the part after it is left out of this model (the Downtime figures count whole events on their start date).', hours: recAll.outside, machines: [...outsideMachines] });
  if (longEvents) warnings.push({ code: 'long_events', severity: 'warning', text: `${longEvents} event${longEvents === 1 ? '' : 's'} longer than 24 hours: downtime longer than a day of schedule. Check them in Downtime › Check before using.` });
  if (negative.length) warnings.push({ code: 'negative_operating', severity: 'warning', text: 'Negative operating time: more downtime than Planned Production Time.', machines: negative });
  if (unclassified > 1e-6) warnings.push({ code: 'unclassified', severity: 'warning', text: 'Unclassified downtime is counted as availability loss (plant decision of 2026-12-08) until it is classified in Settings › Downtime classification.', hours: unclassified });
  if (noStd.length) warnings.push({ code: 'no_standards', severity: 'info', text: 'Missing production information: no production standard or quantities in the sources, so performance, quality and productive time are Not available for these machines.', machines: noStd });
  if (perfOver.length) warnings.push({ code: 'performance_over', severity: 'warning', text: 'Performance above 100 %: standard hours exceed running hours. Shown as it is; the production standard may be wrong.', machines: perfOver });
  if (untimedTotal) warnings.push({ code: 'untimed', severity: 'info', text: `${untimedTotal} event${untimedTotal === 1 ? '' : 's'} without a start time or duration: their exported duration is used and they cannot be checked for overlaps.` });

  return { days: days.length, machines: result, total, withStandards: withStd.map((m) => m.machine), byDay: [...byDay.values()], reconciliation: recAll, warnings, topReasons: top };
}

/** Every day of the selected months ('YYYY-MM'), in order. */
export function daysOfMonths(months: string[]): string[] {
  const out: string[] = [];
  for (const m of [...new Set(months)].sort()) {
    if (!/^\d{4}-\d{2}$/.test(m)) continue;
    const [y, mo] = m.split('-').map(Number) as [number, number];
    const n = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    for (let d = 1; d <= n; d++) out.push(`${m}-${String(d).padStart(2, '0')}`);
  }
  return out;
}

/** How each metric is calculated, shown next to the model. */
export const TIME_EXPLANATIONS: { metric: string; how: string }[] = [
  { metric: 'Calendar time', how: 'Selected days × 24 h for each machine.' },
  { metric: 'Not recorded', how: 'Calendar time with no event in the machine event log (no production, or no data).' },
  { metric: 'Scheduled time', how: 'Time covered by the machine events, each overlapping stretch counted once. There is no shift calendar in the sources.' },
  { metric: 'Excluded nonproduction time', how: 'DownTime whose standardized reason is excluded from Planned Production Time (End Of Shift and Break by default).' },
  { metric: 'Planned Production Time', how: 'Scheduled time − excluded nonproduction time.' },
  { metric: 'Availability losses', how: 'DownTime counted as availability loss, including descriptions not classified yet.' },
  { metric: 'Operating time', how: 'Planned Production Time − availability losses = running time + stops counted as performance loss.' },
  { metric: 'Performance losses', how: 'Operating time − running time × (StdHours ÷ RunHours of the OEE export). Not available without the OEE export.' },
  { metric: 'Quality losses', how: 'Standard time × (1 − FQRun ÷ QtyRun of the OEE export).' },
  { metric: 'Fully productive time', how: 'Running time × Performance × Quality; ÷ Planned Production Time = OEE.' },
];
