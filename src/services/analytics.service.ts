/**
 * Workloss Analytics: Pareto, period comparison, heatmaps, recurrence and concentration.
 * Repositories provide sums; every derived measure comes from the calc engine.
 */
import type { DbAdapter } from '@/database/adapter';
import { includedDefectHeatCosts, defectPareto, machineDaySums, orderLosses, programClassMap, programWeekSums, sumsByDimension, type Dimension, type OrderLoss } from '@/repositories/analytics.repo';
import { defectCostBy, type DefectGroup, type DefectGroupRow } from '@/repositories/defects.repo';
import { dailySums, orderStats, periodSums } from '@/repositories/workloss.repo';
import type { WorklossFilter } from '@/types/filters';
import { daysBetweenInclusive, eachDay, shiftISO, weekStartISO } from '@/utils/dates';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { addSums, analyzeRecurrence, EMPTY_SUMS, measures, relativeChange, type RecurrenceResult, type WorklossMeasures, type WorklossSums } from './calc/engine';

export type ParetoDimension = Dimension | 'defect';

export interface ParetoItem {
  id: number | null;
  code: string;
  label: string;
  value: number;
  share: number;
  cumulative: number;
  rate: number | null;
  orders: number;
  quantity?: number;
  /** Unexplained cost and its share of the Workloss base (not for defects). */
  unexplained: number | null;
  unexplainedRate: number | null;
  /** Workloss classes of a program's orders (program dimension), or the one class of a program_class row. */
  classes: string[];
  /** Class of a program_class row (null: orders without a class). */
  classId?: number | null;
}

/** Items sorted by loss with share of the positive total and cumulative share. */
export async function pareto(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig, dim: ParetoDimension, includeUnexplained = true): Promise<ParetoItem[]> {
  const classes = dim === 'program' ? await programClassMap(db, f, cfg) : new Map<number, string[]>();
  const base =
    dim === 'defect'
      ? (await defectPareto(db, f, cfg))
          .filter((d) => includeUnexplained || d.code !== 'UNEXPLAINED')
          .map((d) => ({ id: d.id, code: d.code, label: d.code, value: d.cost, rate: null, orders: d.orders, quantity: d.quantity, unexplained: null, unexplainedRate: null, classes: [] }))
      : (await sumsByDimension(db, f, cfg, dim)).map((d) => {
          const m = measures(d.sums, cfg);
          return {
            id: d.id, code: d.code, label: d.label, value: m.netWorkloss, rate: m.rate, orders: d.orders,
            unexplained: m.unexplainedCost, unexplainedRate: m.unexplainedRate,
            ...(dim === 'program_class'
              ? { classes: d.classCode ? [d.classCode] : [], classId: d.classId ?? null }
              : { classes: d.id === null ? [] : (classes.get(d.id) ?? []) }),
          };
        });
  const positive = base.reduce((s, x) => s + Math.max(0, x.value), 0);
  let running = 0;
  return base
    .sort((a, b) => b.value - a.value)
    .map((x) => {
      running += Math.max(0, x.value);
      return { ...x, share: positive > 0 ? Math.max(0, x.value) / positive : 0, cumulative: positive > 0 ? running / positive : 0 };
    });
}

export interface PeriodComparison {
  days: number;
  current: { from: string; to: string; m: WorklossMeasures; orders: number };
  previous: { from: string; to: string; m: WorklossMeasures; orders: number };
  change: { net: number | null; rate: number | null; orders: number | null };
  series: { day: number; currentDate: string; previousDate: string; current: number | null; previous: number | null; currentNet: number | null; previousNet: number | null }[];
  movers: { programId: number | null; code: string; current: number; previous: number; delta: number; currentRate: number | null; currentUnexplainedRate: number | null }[];
}

/** Window of `days` ending at `anchor` against the same-length window just before it. */
export async function comparePeriods(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig, anchor: string, days: number): Promise<PeriodComparison> {
  const cur = { ...f, from: shiftISO(anchor, -(days - 1)), to: anchor };
  const prev = { ...f, from: shiftISO(cur.from, -days), to: shiftISO(cur.from, -1) };
  const [cs, ps, co, pco, cd, pd, cp, pp] = await Promise.all([
    periodSums(db, cur, cfg),
    periodSums(db, prev, cfg),
    orderStats(db, cur, cfg),
    orderStats(db, prev, cfg),
    dailySums(db, cur, cfg),
    dailySums(db, prev, cfg),
    sumsByDimension(db, cur, cfg, 'program'),
    sumsByDimension(db, prev, cfg, 'program'),
  ]);
  const cm = measures(cs, cfg);
  const pm = measures(ps, cfg);
  const cMap = new Map(cd.map((d) => [d.key, measures(d.sums, cfg)]));
  const pMap = new Map(pd.map((d) => [d.key, measures(d.sums, cfg)]));
  const curDays = eachDay(cur.from, cur.to);
  const prevDays = eachDay(prev.from, prev.to);
  const prevByCode = new Map(pp.map((p) => [p.code, measures(p.sums, cfg)]));
  const codes = new Set([...cp.map((p) => p.code), ...pp.map((p) => p.code)]);
  const curByCode = new Map(cp.map((p) => [p.code, { id: p.id, m: measures(p.sums, cfg) }]));
  const movers = [...codes]
    .map((code) => {
      const c = curByCode.get(code);
      const p = prevByCode.get(code);
      const current = c?.m.netWorkloss ?? 0;
      const previous = p?.netWorkloss ?? 0;
      return { programId: c?.id ?? null, code, current, previous, delta: current - previous, currentRate: c?.m.rate ?? null, currentUnexplainedRate: c?.m.unexplainedRate ?? null };
    })
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 10);
  return {
    days,
    current: { ...cur, m: cm, orders: co.orders },
    previous: { ...prev, m: pm, orders: pco.orders },
    change: {
      net: relativeChange(cm.netWorkloss, pm.netWorkloss),
      rate: cm.rate !== null && pm.rate !== null ? cm.rate - pm.rate : null,
      orders: relativeChange(co.orders, pco.orders),
    },
    series: curDays.map((d, i) => {
      const pdKey = prevDays[i]!;
      return {
        day: i + 1,
        currentDate: d,
        previousDate: pdKey,
        current: cMap.get(d)?.rate ?? null,
        previous: pMap.get(pdKey)?.rate ?? null,
        currentNet: cMap.get(d)?.netWorkloss ?? null,
        previousNet: pMap.get(pdKey)?.netWorkloss ?? null,
      };
    }),
    movers,
  };
}

export interface Heatmap {
  rows: { id: number; label: string; total: number; classes: string[] }[];
  cols: string[];
  cells: Map<string, WorklossMeasures>;
  measure: 'rate' | 'net';
  defectCosts: Map<string,number>;
}

export async function heatmap(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig, mode: 'machine_day' | 'program_week', limit = 15, basis: 'official' | 'defect' = 'official'): Promise<Heatmap> {
  const [cells, classes, defectCosts] = await Promise.all([
    mode === 'machine_day' ? machineDaySums(db, f, cfg) : programWeekSums(db, f, cfg),
    mode === 'program_week' ? programClassMap(db, f, cfg) : Promise.resolve(new Map<number, string[]>()),
    includedDefectHeatCosts(db,f,cfg,mode),
  ]);
  const map = new Map<string, WorklossMeasures>();
  const totals = new Map<number, { label: string; total: number }>();
  for (const c of cells) {
    const m = measures(c.sums, cfg);
    map.set(`${c.rowId}|${c.col}`, m);
    const t = totals.get(c.rowId) ?? { label: c.row, total: 0 };
    t.total += basis==='defect' ? (defectCosts.get(`${c.rowId}|${c.col}`)??0) : m.netWorkloss;
    totals.set(c.rowId, t);
  }
  const rows = [...totals.entries()]
    .map(([id, t]) => ({ id, label: t.label, total: t.total, classes: classes.get(id) ?? [] }))
    .sort((a, b) => (mode === 'machine_day' ? a.label.localeCompare(b.label) : b.total - a.total))
    .slice(0, limit);
  const cols = mode === 'machine_day' ? eachDay(f.from, f.to) : [...new Set(cells.map((c) => c.col))].sort();
  return { rows, cols, cells: map, defectCosts, measure: mode === 'machine_day' ? 'rate' : 'net' };
}

export interface ProgramRecurrence extends RecurrenceResult {
  programId: number;
  code: string;
  net: number;
  rate: number | null;
  unexplained: number;
  unexplainedRate: number | null;
  classes: string[];
  largestOrder: OrderLoss | null;
  productionDays: number;
}

export interface RecurrenceAnalysis {
  programs: ProgramRecurrence[];
  topOrders: OrderLoss[];
  /** Share of positive loss produced by the top 10 % of orders with loss. */
  topDecileShare: number;
  ordersWithLoss: number;
  positiveTotal: number;
}

export async function recurrence(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<RecurrenceAnalysis> {
  const [losses, programs, classes] = await Promise.all([orderLosses(db, f, cfg), sumsByDimension(db, f, cfg, 'program'), programClassMap(db, f, cfg)]);
  const byProgram = new Map<number, OrderLoss[]>();
  for (const o of losses) byProgram.set(o.programId, [...(byProgram.get(o.programId) ?? []), o]);
  const result: ProgramRecurrence[] = programs.map((p) => {
    const list = byProgram.get(p.id ?? -1) ?? [];
    const rec = analyzeRecurrence(list.map((o) => o.net), cfg);
    const largest = list.reduce<OrderLoss | null>((best, o) => (o.net > 0 && (!best || o.net > best.net) ? o : best), null);
    const m = measures(p.sums, cfg);
    return {
      ...rec, programId: p.id ?? 0, code: p.code, net: m.netWorkloss, rate: m.rate, unexplained: m.unexplainedCost, unexplainedRate: m.unexplainedRate,
      classes: classes.get(p.id ?? -1) ?? [], largestOrder: largest, productionDays: new Set(list.map((o) => o.date)).size,
    };
  });
  const positive = losses.filter((o) => o.net > 0).sort((a, b) => b.net - a.net);
  const positiveTotal = positive.reduce((s, o) => s + o.net, 0);
  const decile = Math.max(1, Math.ceil(positive.length * 0.1));
  const topDecile = positive.slice(0, decile).reduce((s, o) => s + o.net, 0);
  return {
    programs: result,
    topOrders: positive.slice(0, 10),
    topDecileShare: positiveTotal > 0 ? topDecile / positiveTotal : 0,
    ordersWithLoss: positive.length,
    positiveTotal,
  };
}

// Defects ----------------------------------------------------------------------------------------------

export interface DefectGroupSummary {
  /** Program, machine or class id; null for dates and for "Unclassified". */
  id: number | null;
  /** Code of the group, or the date (week: its Monday). */
  key: string;
  classes: string[];
  /** Class of a program_class group (null: orders without a class). */
  classId?: number | null;
  defectCost: number;
  /** Workloss figures of the same group (null when the group has no cost records). */
  net: number | null;
  rate: number | null;
  unexplained: number | null;
  unexplainedRate: number | null;
  /** Largest defects of the group, largest first. */
  top: { defectId: number; code: string; cost: number; quantity: number; share: number }[];
}

/**
 * Defect cost by program, machine, class, day or week, with each group's largest defects and its Workloss and
 * unexplained figures. Programs, machines and classes are ranked by defect cost; days and weeks are newest first.
 */
export async function defectsByGroup(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig, group: DefectGroup, topN = 3): Promise<DefectGroupSummary[]> {
  const byDate = group === 'day' || group === 'week';
  const [rows, sums, classes] = await Promise.all([
    defectCostBy(db, f, cfg, group),
    byDate ? dailySums(db, f, cfg) : sumsByDimension(db, f, cfg, group),
    group === 'program' ? programClassMap(db, f, cfg) : Promise.resolve(new Map<number, string[]>()),
  ]);
  // program_class: a program run in two classes is two groups (code + class); the key keeps them apart.
  const keyOf = (code: string, classId: number | null | undefined) => (group === 'program_class' ? `${code}\u0001${classId ?? ''}` : code);
  const measuresByKey = new Map<string, WorklossMeasures>();
  if (byDate) {
    const acc = new Map<string, WorklossSums>();
    for (const d of sums as Awaited<ReturnType<typeof dailySums>>) {
      const k = group === 'week' ? weekStartISO(d.key) : d.key;
      acc.set(k, addSums(acc.get(k) ?? EMPTY_SUMS, d.sums));
    }
    for (const [k, s] of acc) measuresByKey.set(k, measures(s, cfg));
  } else {
    for (const d of sums as Awaited<ReturnType<typeof sumsByDimension>>) measuresByKey.set(keyOf(d.code, d.classId), measures(d.sums, cfg));
  }
  const groups = new Map<string, { id: number | null; code: string; classId: number | null; classCode: string | null; rows: DefectGroupRow[] }>();
  for (const r of rows) {
    const k = keyOf(r.group, r.classId);
    const g = groups.get(k) ?? { id: r.groupId, code: r.group, classId: r.classId ?? null, classCode: r.classCode ?? null, rows: [] };
    g.rows.push(r);
    groups.set(k, g);
  }
  const out: DefectGroupSummary[] = [...groups.entries()].map(([k, g]) => {
    const total = g.rows.reduce((s, r) => s + r.cost, 0);
    const m = measuresByKey.get(k);
    const sorted = [...g.rows].sort((a, b) => b.cost - a.cost);
    return {
      id: g.id,
      key: g.code,
      ...(group === 'program_class' ? { classes: g.classCode ? [g.classCode] : [], classId: g.classId } : { classes: g.id !== null ? (classes.get(g.id) ?? []) : [] }),
      defectCost: total,
      net: m?.netWorkloss ?? null,
      rate: m?.rate ?? null,
      unexplained: m?.unexplainedCost ?? null,
      unexplainedRate: m?.unexplainedRate ?? null,
      top: sorted.slice(0, topN).map((r) => ({ defectId: r.defectId, code: r.defect, cost: r.cost, quantity: r.quantity, share: total > 0 ? r.cost / total : 0 })),
    };
  });
  return byDate ? out.sort((a, b) => b.key.localeCompare(a.key)) : out.sort((a, b) => b.defectCost - a.defectCost);
}

export interface DefectTrend {
  grain: 'day' | 'week';
  /** Production days, or 7-day periods with production ending on the last day of data, oldest first (first day of each). */
  buckets: string[];
  /** Last day of each bucket (same as the bucket for days). */
  bucketEnds: string[];
  /** Largest defects of the scope, largest first; `values[i]` is the cost in `buckets[i]`. */
  series: { defectId: number; code: string; total: number; values: number[] }[];
  /** Cost of every other defect per bucket. */
  other: number[];
  total: number;
}

/**
 * Cost of the largest defects over time for the filters (add a program, machine or class to the filter to see the
 * trend of that program). Only days (or weeks) with production are buckets, so a day without production is never
 * drawn as a day without defects.
 */
export async function defectTrend(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig, top = 5): Promise<DefectTrend> {
  const grain: 'day' | 'week' = daysBetweenInclusive(f.from, f.to) > 35 ? 'week' : 'day';
  const [daily, days] = await Promise.all([defectCostBy(db, f, cfg, 'day'), dailySums(db, f, cfg)]);
  // Weeks are 7-day periods counted back from the last day of data, so the latest point is always a full week.
  const end = f.through && f.through < f.to ? f.through : f.to;
  const window = (d: string) => {
    if (grain === 'day') return { start: d, end: d };
    const k = Math.floor((daysBetweenInclusive(d, end) - 1) / 7);
    const start = shiftISO(end, -(7 * k + 6));
    return { start: start < f.from ? f.from : start, end: shiftISO(end, -7 * k) };
  };
  const ends = new Map<string, string>();
  for (const d of days) {
    const w = window(d.key);
    ends.set(w.start, w.end);
  }
  const buckets = [...ends.keys()].sort();
  const index = new Map(buckets.map((b, i) => [b, i]));
  const rows = daily.map((r) => ({ ...r, group: window(r.group).start }));
  const totals = new Map<number, { code: string; total: number }>();
  for (const r of rows) {
    const t = totals.get(r.defectId) ?? { code: r.defect, total: 0 };
    t.total += r.cost;
    totals.set(r.defectId, t);
  }
  const chosen = [...totals.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, top);
  const chosenIds = new Set(chosen.map(([id]) => id));
  const series = chosen.map(([defectId, t]) => ({ defectId, code: t.code, total: t.total, values: buckets.map(() => 0) }));
  const byId = new Map(series.map((s) => [s.defectId, s]));
  const other = buckets.map(() => 0);
  for (const r of rows) {
    const i = index.get(r.group);
    if (i === undefined) continue;
    if (chosenIds.has(r.defectId)) byId.get(r.defectId)!.values[i]! += r.cost;
    else other[i]! += r.cost;
  }
  return { grain, buckets, bucketEnds: buckets.map((b) => ends.get(b)!), series, other, total: [...totals.values()].reduce((s, t) => s + t.total, 0) };
}
