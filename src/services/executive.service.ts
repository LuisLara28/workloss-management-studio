/**
 * Executive Summary: the rules of the Top3 Executive report of the Workloss workbook, for any machine.
 *
 * Page 00 (monthly > weekly > current period): Net Workloss and Workloss % of closed months and weeks with the
 * current partial period, the direction of the last two closed periods, and month/week to date compared with the
 * same calendar days of the prior period.
 * Page 01 (understand > break down > focus), 28 days ending on the report date: plant > machine > classes >
 * recurrent program-defect combinations, and a focus card for the programs behind the top 3 recurrent defects.
 * Appendix: isolated events, non-process defects and the top programs of the last closed months.
 *
 * Every rate is a ratio of sums (never an average of daily rates). Thresholds come from CalcConfig.executive.
 */
import type { DbAdapter } from '@/database/adapter';
import { listActions, type ActionRow } from '@/repositories/actions.repo';
import { defectComboDays, excludedDefectCosts, focusOrders, investigationFor, programDays, type ComboDay, type ExcludedDefectCost, type LinkedInvestigation } from '@/repositories/executive.repo';
import { bakeParents, dailySums, periodSums, sumsByClass, sumsByMachine, sumsByProgramClass, programClassKey } from '@/repositories/workloss.repo';
import { addSums, EMPTY_SUMS, measures, type WorklossSums } from '@/services/calc/engine';
import type { WorklossFilter } from '@/types/filters';
import { daysBetweenInclusive, monthStartISO, shiftISO, weekStartISO } from '@/utils/dates';
import type { CalcConfig } from '@/validators/calc-config.schema';

export type Tone = 'good' | 'bad' | 'neutral';

export interface PeriodPoint {
  start: string;
  end: string;
  net: number;
  fgc: number;
  rate: number | null;
  partial: boolean;
}

export interface Direction {
  text: string;
  /** Change in percentage points (latest minus previous), null when it could not be calculated. */
  pp: number | null;
  tone: Tone;
}

export interface Comparison {
  label: string;
  from: string;
  to: string;
  net: number;
  rate: number | null;
  refFrom: string;
  refTo: string;
  refNet: number;
  refRate: number | null;
  direction: Direction;
}

export interface ShareItem {
  id: number | null;
  code: string;
  name?: string;
  net: number;
  rate: number | null;
  /** Share of the parent net Workloss (plant for machines, machine for classes). */
  share: number | null;
  /** Machines reviewed together with this one (its Bake machine, for example SLO01 with SLF01). */
  with?: { id: number; code: string }[];
}

export interface DefectShare {
  defectId: number;
  code: string;
  cost: number;
  share: number;
  days: number;
  programs: number;
}

export interface FocusDay {
  date: string;
  orders: number;
  defectCost: number;
  fgc: number;
  defectRate: number | null;
  net: number;
  rate: number | null;
}

export interface FocusCard {
  rank: number;
  programId: number;
  program: string;
  classId: number | null;
  classes: string[];
  defectId: number;
  defect: string;
  /** Selected defect cost of this program in the 28 days. */
  cost: number;
  /** Recurrent cost of the defect (all programs of the scope) and this program's share of it. */
  defectTotal: number;
  programShare: number | null;
  /** Signed 28-day financial totals within the reviewed machine/class scope. */
  programNet: number;
  programFgc: number;
  /** Selected defect cost / FGC of the same program, machine, classes and 28 days. */
  defectRate: number | null;
  days: FocusDay[];
  affectedDays: number;
  trend: { label: string; change: number | null; tone: Tone };
  orders: { orderId: number; date: string; order: string; shift: string | null; leader: string | null; net: number; rate: number | null; defectCost: number }[];
  investigation: LinkedInvestigation | null;
  actions: { id: number; code: string; title: string; owner: string | null; due: string | null; status: string; tone: Tone }[];
}

export interface IsolatedEvent {
  programId: number;
  program: string;
  classId: number | null;
  classCode: string;
  defectId: number;
  defect: string;
  dates: string[];
  cost: number;
  investigation: LinkedInvestigation | null;
}

export interface MonthReview {
  month: string;
  net: number;
  fgc: number;
  rate: number | null;
  topDefects: { code: string; cost: number }[];
  programs: { program: string; classes: string[]; net: number; rate: number | null; fgc: number; defects: { code: string; cost: number }[] }[];
}

export interface ExecutiveData {
  cutoff: string;
  window: { from: string; to: string };
  scopeLabel: string;
  machine: ShareItem | null;
  machines: ShareItem[];
  classes: ShareItem[];
  selectedClassIds: number[];
  classLabel: string;
  classNet: number;
  classShare: number | null;
  plantNet: number;
  monthly: PeriodPoint[];
  weekly: PeriodPoint[];
  monthlyDirection: Direction;
  weeklyDirection: Direction;
  closedMonth: PeriodPoint | null;
  closedWeek: PeriodPoint | null;
  mtd: Comparison;
  wtd: Comparison;
  recurrentTotal: number;
  recurrentDefects: DefectShare[];
  top3Total: number;
  top3Share: number | null;
  cards: FocusCard[];
  isolated: IsolatedEvent[];
  nonProcess: ExcludedDefectCost[];
  months: MonthReview[];
}

export interface ExecutiveOptions {
  /** Machine to review; the machine with the largest Net Workloss in the 28 days when absent. */
  machineId?: number | null;
  /** Classes of that machine; all classes when empty. */
  classIds?: number[];
}

const share = (part: number, whole: number) => (whole !== 0 ? part / whole : null);

function addMonths(iso: string, n: number): string {
  const [y, m] = iso.split('-').map(Number) as [number, number];
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-01`;
}
const monthEnd = (iso: string) => shiftISO(addMonths(monthStartISO(iso), 1), -1);

/** Direction of the last two closed periods; they must be adjacent (Top3 Executive rule). */
export function closedDirection(points: PeriodPoint[], unit: 'months' | 'weeks', minPp: number): Direction {
  const closed = points.filter((p) => !p.partial);
  const latest = closed[closed.length - 1];
  const previous = closed[closed.length - 2];
  if (!latest || !previous) return { text: `Not enough closed ${unit} to compare.`, pp: null, tone: 'neutral' };
  const expected = unit === 'months' ? addMonths(latest.start, -1) : shiftISO(latest.start, -7);
  if (previous.start !== expected) return { text: 'Periods are not adjacent; no direction calculated.', pp: null, tone: 'neutral' };
  if (latest.rate === null || previous.rate === null) return { text: 'Workloss % not available for both periods.', pp: null, tone: 'neutral' };
  return deltaWord((latest.rate - previous.rate) * 100, minPp);
}

/** Change in percentage points as a verdict: within ±minPp is no material change. */
export function deltaWord(pp: number, minPp: number): Direction {
  const t = `${pp >= 0 ? '+' : ''}${pp.toFixed(2)} pp`;
  if (Math.abs(pp) < minPp) return { text: `No material change (${t})`, pp, tone: 'neutral' };
  return pp < 0 ? { text: `Improving: Workloss % lower ${t}`, pp, tone: 'good' } : { text: `Worsening: Workloss % higher ${t}`, pp, tone: 'bad' };
}

/**
 * Focus trend (Top3 Executive rule): needs every one of the last N production days with FGC; compares the defect
 * rate (cost / FGC) of the latest 2 days with the 2 days before them.
 */
export function focusTrend(days: Pick<FocusDay, 'defectCost' | 'fgc'>[], need: number, band: number): FocusCard['trend'] {
  const valid = days.filter((d) => d.fgc > 0 && d.defectCost >= 0);
  if (days.length < need || valid.length < need) return { label: 'Insufficient data', change: null, tone: 'neutral' };
  const n = valid.length;
  const [a, b, c, d] = [valid[n - 4]!, valid[n - 3]!, valid[n - 2]!, valid[n - 1]!];
  const before = (a.defectCost + b.defectCost) / (a.fgc + b.fgc);
  const after = (c.defectCost + d.defectCost) / (c.fgc + d.fgc);
  if (before === 0) return after === 0 ? { label: 'No change: zero defect cost', change: 0, tone: 'neutral' } : { label: 'Worsening from zero', change: null, tone: 'bad' };
  const change = after / before - 1;
  const pct = `${change >= 0 ? '+' : ''}${Math.round(change * 100)}%`;
  if (change < -band) return { label: `Improving ${pct}`, change, tone: 'good' };
  if (change > band) return { label: `Worsening ${pct}`, change, tone: 'bad' };
  return { label: `No material change ${pct}`, change, tone: 'neutral' };
}

/** Status of a countermeasure as the executive cards show it. */
export function actionState(a: Pick<ActionRow, 'status' | 'overdue' | 'effectiveness'>): { status: string; tone: Tone } {
  if (a.status === 'completed') {
    if (a.effectiveness === 'effective') return { status: 'Closed, effective', tone: 'good' };
    if (a.effectiveness === 'not_effective') return { status: 'Closed, not effective', tone: 'bad' };
    return { status: 'Closed', tone: 'good' };
  }
  if (a.status === 'cancelled') return { status: 'Cancelled', tone: 'neutral' };
  if (a.overdue) return { status: 'Overdue', tone: 'bad' };
  if (a.status === 'in_validation') return { status: 'Validating', tone: 'neutral' };
  if (a.status === 'in_progress') return { status: 'In progress', tone: 'neutral' };
  if (a.status === 'blocked') return { status: 'Blocked', tone: 'bad' };
  return { status: 'Open', tone: 'neutral' };
}

function periodPoints(days: { key: string; sums: WorklossSums }[], starts: string[], endOf: (s: string) => string, cutoff: string, cfg: CalcConfig): PeriodPoint[] {
  const acc = new Map<string, WorklossSums>(starts.map((s) => [s, EMPTY_SUMS]));
  const startOf = (d: string) => starts.filter((s) => s <= d).pop();
  for (const d of days) {
    const s = startOf(d.key);
    if (s && d.key <= endOf(s)) acc.set(s, addSums(acc.get(s)!, d.sums));
  }
  return starts
    .map((s) => {
      const m = measures(acc.get(s)!, cfg);
      return { start: s, end: endOf(s) < cutoff ? endOf(s) : cutoff, net: m.netWorkloss, fgc: m.finishedGoodsCost, rate: m.rate, partial: endOf(s) > cutoff };
    })
    .filter((p) => p.fgc !== 0 || p.net !== 0);
}

async function compare(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig, label: string, from: string, to: string, refFrom: string, refTo: string, minPp: number): Promise<Comparison> {
  const [now, ref] = await Promise.all([periodSums(db, { ...f, from, to }, cfg), periodSums(db, { ...f, from: refFrom, to: refTo }, cfg)]);
  const a = measures(now, cfg);
  const b = measures(ref, cfg);
  const direction = a.rate !== null && b.rate !== null ? deltaWord((a.rate - b.rate) * 100, minPp) : { text: 'Workloss % not available for both periods.', pp: null, tone: 'neutral' as Tone };
  return { label, from, to, net: a.netWorkloss, rate: a.rate, refFrom, refTo, refNet: b.netWorkloss, refRate: b.rate, direction };
}

interface Combo {
  programId: number;
  program: string;
  classId: number | null;
  classCode: string;
  defectId: number;
  defect: string;
  cost: number;
  dates: Set<string>;
}

function combos(rows: ComboDay[]): Combo[] {
  const m = new Map<string, Combo>();
  for (const r of rows) {
    const k = `${programClassKey(r.programId,r.classId)}|${r.defectId}`;
    const c = m.get(k) ?? { programId: r.programId, program: r.program, classId:r.classId, classCode:r.classCode, defectId: r.defectId, defect: r.defect, cost: 0, dates: new Set<string>() };
    c.cost += r.cost;
    if (r.cost > 0) c.dates.add(r.date);
    m.set(k, c);
  }
  return [...m.values()];
}

export async function loadExecutive(db: DbAdapter, selection: WorklossFilter, cfg: CalcConfig, cutoff: string, opts: ExecutiveOptions = {}): Promise<ExecutiveData> {
  const rules = cfg.executive;
  const window = { from: shiftISO(cutoff, -27), to: cutoff };
  const base: WorklossFilter = { ...selection, ...window };

  // Plant > machine > classes (28 days).
  const [plant, machineSums, parents] = await Promise.all([periodSums(db, base, cfg), sumsByMachine(db, base, cfg), bakeParents(db)]);
  const plantNet = plant.netWorkloss;
  // A Bake machine is reviewed with the flame machine whose laminate it bakes (SLO01 with SLF01): same totals, one bar.
  const present = new Set(machineSums.map((m) => m.machineId));
  const grouped = new Map<number, { m: (typeof machineSums)[number]; sums: WorklossSums; with: { id: number; code: string }[] }>();
  for (const m of machineSums) if (!(parents.has(m.machineId) && present.has(parents.get(m.machineId)!))) grouped.set(m.machineId, { m, sums: m.sums, with: [] });
  for (const m of machineSums) {
    const parent = parents.get(m.machineId);
    const g = parent !== undefined ? grouped.get(parent) : undefined;
    if (g && parent !== m.machineId) { g.sums = addSums(g.sums, m.sums); g.with.push({ id: m.machineId, code: m.code }); }
  }
  const machines: ShareItem[] = [...grouped.values()]
    .map(({ m, sums, with: w }) => {
      const x = measures(sums, cfg);
      const code = [m.code, ...w.map((b) => b.code)].join(' + ');
      return { id: m.machineId, code, name: m.name, net: x.netWorkloss, rate: x.rate, share: share(x.netWorkloss, plantNet), ...(w.length ? { with: w } : {}) };
    })
    .sort((a, b) => b.net - a.net);
  const wanted = opts.machineId != null && parents.has(opts.machineId) && grouped.has(parents.get(opts.machineId)!) ? parents.get(opts.machineId)! : opts.machineId;
  const machine = machines.find((m) => m.id === wanted) ?? machines[0] ?? null;
  const mf: WorklossFilter = machine ? { ...base, machineIds: [machine.id!, ...(machine.with ?? []).map((b) => b.id)] } : base;
  const classSums = machine ? await sumsByClass(db, mf, cfg) : [];
  const classes: ShareItem[] = classSums
    .map((c) => {
      const x = measures(c.sums, cfg);
      return { id: c.classId, code: c.code, net: x.netWorkloss, rate: x.rate, share: share(x.netWorkloss, machine?.net ?? 0) };
    })
    .sort((a, b) => b.net - a.net);
  const selectedClassIds = (opts.classIds ?? []).filter((id) => classes.some((c) => c.id === id));
  const selectedClasses = classes.filter((c) => c.id !== null && selectedClassIds.includes(c.id));
  const classNet = selectedClassIds.length ? selectedClasses.reduce((s, c) => s + c.net, 0) : (machine?.net ?? 0);
  const classLabel = selectedClassIds.length ? `Class ${selectedClasses.map((c) => c.code).join('/')}` : 'All classes';
  const scope: WorklossFilter = selectedClassIds.length ? { ...mf, classIds: selectedClassIds } : mf;
  const scopeLabel = machine ? `${machine.code}${machine.name && machine.name !== machine.code ? ` (${machine.name})` : ''}, ${classLabel.toLowerCase()}` : 'No machine with data';

  // Page 00: months and weeks of the machine (all classes, as the trend pivots of the workbook).
  const firstMonth = addMonths(monthStartISO(cutoff), -(rules.monthsInChart - 1));
  const firstWeek = shiftISO(weekStartISO(cutoff), -7 * rules.closedWeeksInChart);
  const history = await dailySums(db, { ...mf, from: firstMonth < firstWeek ? firstMonth : firstWeek, to: cutoff }, cfg);
  const monthStarts = Array.from({ length: rules.monthsInChart }, (_, i) => addMonths(firstMonth, i));
  const weekStarts = Array.from({ length: rules.closedWeeksInChart + 1 }, (_, i) => shiftISO(firstWeek, 7 * i));
  const monthly = periodPoints(history, monthStarts, monthEnd, cutoff, cfg);
  const weeklyAll = periodPoints(history, weekStarts, (s) => shiftISO(s, 6), cutoff, cfg);
  const weekly = weeklyAll.filter((p) => p.partial || weeklyAll.filter((q) => !q.partial).slice(-rules.closedWeeksInChart).includes(p));
  const mS = monthStartISO(cutoff);
  const pmS = addMonths(mS, -1);
  const pmE = [shiftISO(pmS, daysBetweenInclusive(mS, cutoff) - 1), shiftISO(mS, -1)].sort()[0]!;
  const wS = weekStartISO(cutoff);
  const [mtd, wtd] = await Promise.all([
    compare(db, mf, cfg, 'Month to date', mS, cutoff, pmS, pmE, rules.materialChangePp),
    compare(db, mf, cfg, 'Week to date', wS, cutoff, shiftISO(wS, -7), shiftISO(cutoff, -7), rules.materialChangePp),
  ]);

  // Page 01: recurrent program-defect combinations in the machine and classes.
  const all = machine ? combos(await defectComboDays(db, scope, cfg)) : [];
  const recurrent = all.filter((c) => c.dates.size >= rules.recurrentMinDays && c.cost > 0);
  const recurrentTotal = recurrent.reduce((s, c) => s + c.cost, 0);
  const byDefect = new Map<number, DefectShare>();
  const defectDays = new Map<number, Set<string>>();
  for (const c of recurrent) {
    const d = byDefect.get(c.defectId) ?? { defectId: c.defectId, code: c.defect, cost: 0, share: 0, days: 0, programs: 0 };
    d.cost += c.cost;
    d.programs += 1;
    byDefect.set(c.defectId, d);
    const set = defectDays.get(c.defectId) ?? new Set<string>();
    c.dates.forEach((x) => set.add(x));
    defectDays.set(c.defectId, set);
  }
  const recurrentDefects = [...byDefect.values()]
    .map((d) => ({ ...d, share: recurrentTotal > 0 ? d.cost / recurrentTotal : 0, days: defectDays.get(d.defectId)?.size ?? 0 }))
    .sort((a, b) => b.cost - a.cost);
  const top3 = recurrentDefects.slice(0, 3);
  const top3Total = top3.reduce((s, d) => s + d.cost, 0);

  // Focus cards: up to 3 programs per top defect (cost >= programMinCost, or >= programMinShareCost with programMinShare).
  const scopePrograms=machine?await sumsByProgramClass(db,scope,cfg):[];
  const fgcOf=new Map(scopePrograms.map(p=>[programClassKey(p.programId,p.classId),p.sums.finishedGoodsCost]));
  const netOf=new Map(scopePrograms.map(p=>[programClassKey(p.programId,p.classId),p.sums.netWorkloss]));
  const picks: { defect: DefectShare; combo: Combo }[] = [];
  for (const d of top3) {
    const list = recurrent.filter((c) => c.defectId === d.defectId && c.cost > 0).sort((a, b) => b.cost - a.cost);
    const total = list.reduce((s, c) => s + c.cost, 0);
    const chosen = list.filter((c) => c.cost >= rules.programMinCost || (c.cost >= rules.programMinShareCost && total > 0 && c.cost / total >= rules.programMinShare)).slice(0, 3);
    for (const c of chosen) picks.push({ defect: d, combo: c });
  }
  const lookback = shiftISO(cutoff, -120);
  const cards: FocusCard[] = [];
  for (const [i, { defect, combo }] of picks.entries()) {
    const groupScope={...scope,classIdExact:combo.classId};
    const groupKey=programClassKey(combo.programId,combo.classId);
    const days = (await programDays(db, { ...groupScope, from: lookback, to: cutoff }, cfg, combo.programId)).filter((d) => d.sums.finishedGoodsCost > 0).slice(-rules.focusDays);
    const dates = days.map((d) => d.date);
    const dayCost = new Map<string, number>();
    if (dates.length) {
      for (const r of await defectComboDays(db, { ...groupScope, from: dates[0]!, to: cutoff, programIds: [combo.programId] }, cfg)) {
        if (r.defectId === combo.defectId) dayCost.set(r.date, (dayCost.get(r.date) ?? 0) + r.cost);
      }
    }
    const focusDays: FocusDay[] = days.map((d) => {
      const m = measures(d.sums, cfg);
      const cost = dayCost.get(d.date) ?? 0;
      return { date: d.date, orders: d.orders, defectCost: cost, fgc: m.finishedGoodsCost, defectRate: m.finishedGoodsCost > 0 ? cost / m.finishedGoodsCost : null, net: m.netWorkloss, rate: m.rate };
    });
    const orders = (await focusOrders(db, groupScope, cfg, combo.programId, dates, combo.defectId)).map((o) => {
      const m = measures(o.sums, cfg);
      return { orderId: o.orderId, date: o.date, order: o.orderNumber, shift: o.shift, leader: o.leader, net: m.netWorkloss, rate: m.rate, defectCost: o.defectCost };
    });
    const inv = await investigationFor(db, combo.programId, combo.defectId, machine?.id ?? null);
    const acts = inv ? await listActions(db, { investigationId: inv.id }, cutoff) : [];
    const fgc = fgcOf.get(groupKey) ?? 0;
    cards.push({
      rank: i + 1,
      programId: combo.programId,
      program: combo.program,
      classId:combo.classId,
      classes:[combo.classCode],
      defectId: combo.defectId,
      defect: combo.defect,
      cost: combo.cost,
      defectTotal: defect.cost,
      programShare: share(combo.cost, defect.cost),
      programNet: netOf.get(groupKey) ?? 0,
      programFgc: fgc,
      defectRate: fgc > 0 ? combo.cost / fgc : null,
      days: focusDays,
      affectedDays: focusDays.filter((d) => d.defectCost > 0).length,
      trend: focusTrend(focusDays, rules.focusDays, rules.trendChange),
      orders,
      investigation: inv,
      actions: acts.map((a) => ({ id: a.id, code: a.code, title: a.title, owner: a.owner, due: a.dueDate, ...actionState(a) })),
    });
  }

  // Appendix A: isolated events (fewer production days than recurrent, cost >= isolatedMinCost).
  const isolated: IsolatedEvent[] = [];
  for (const c of all.filter((x) => x.dates.size > 0 && x.dates.size < rules.recurrentMinDays && x.cost >= rules.isolatedMinCost).sort((a, b) => b.cost - a.cost)) {
    isolated.push({ programId: c.programId, program: c.program, classId:c.classId, classCode:c.classCode, defectId: c.defectId, defect: c.defect, dates: [...c.dates].sort(), cost: c.cost, investigation: await investigationFor(db, c.programId, c.defectId, machine?.id ?? null) });
  }
  // Appendix B: defects outside the ranked categories.
  const nonProcess = machine ? await excludedDefectCosts(db, scope, cfg) : [];

  // Appendix C: last closed months of the machine, top 5 programs with their top 3 defects.
  const months: MonthReview[] = [];
  const closedMonths = monthly.filter((p) => !p.partial).slice(-rules.appendixMonths);
  for (const p of closedMonths) {
    const mfm = { ...mf, from: p.start, to: monthEnd(p.start) };
    const [programs, rows] = await Promise.all([sumsByProgramClass(db, mfm, cfg), defectComboDays(db, mfm, cfg)]);
    const defectTotals = new Map<string, number>();
    const progDefects = new Map<string, Map<string, number>>();
    for (const r of rows) {
      defectTotals.set(r.defect, (defectTotals.get(r.defect) ?? 0) + r.cost);
      const key=programClassKey(r.programId,r.classId);
      const pd = progDefects.get(key) ?? new Map<string, number>();
      pd.set(r.defect, (pd.get(r.defect) ?? 0) + r.cost);
      progDefects.set(key, pd);
    }
    const top = (m: Map<string, number>, n: number) => [...m.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, n).map(([code, cost]) => ({ code, cost }));
    months.push({
      month: p.start,
      net: p.net,
      fgc: p.fgc,
      rate: p.rate,
      topDefects: top(defectTotals, 5),
      programs: programs
        .map((x) => ({ x, m: measures(x.sums, cfg) }))
        .sort((a, b) => b.m.netWorkloss - a.m.netWorkloss)
        .slice(0, 5)
        .map(({ x, m }) => ({ program: x.code, classes: [x.classCode], net: m.netWorkloss, rate: m.rate, fgc: m.finishedGoodsCost, defects: top(progDefects.get(programClassKey(x.programId,x.classId)) ?? new Map(), 3) })),
    });
  }

  return {
    cutoff,
    window,
    scopeLabel,
    machine,
    machines,
    classes,
    selectedClassIds,
    classLabel,
    classNet,
    classShare: share(classNet, machine?.net ?? 0),
    plantNet,
    monthly,
    weekly,
    monthlyDirection: closedDirection(monthly, 'months', rules.materialChangePp),
    weeklyDirection: closedDirection(weekly, 'weeks', rules.materialChangePp),
    closedMonth: monthly.filter((p) => !p.partial).pop() ?? null,
    closedWeek: weekly.filter((p) => !p.partial).pop() ?? null,
    mtd,
    wtd,
    recurrentTotal,
    recurrentDefects,
    top3Total,
    top3Share: share(top3Total, recurrentTotal),
    cards,
    isolated,
    nonProcess,
    months,
  };
}
