/**
 * Program Explorer (specification sections 14–15): one card per Program + Class (or per program in total), from a few
 * grouped queries, never one query per card. Amounts use the same scope and formula as every Workloss screen.
 * Downtime is the program's own unplanned downtime from the machine event log, linked through its orders
 * (program-link.ts): it is program-level, never machine downtime repeated on every program of the machine.
 */
import type { DbAdapter, SqlValue } from '@/database/adapter';
import { analyzeRecurrence, measures, sumsFromRow, type LossPattern, type WorklossMeasures } from '@/services/calc/engine';
import { classify } from '@/services/productivity/downtime';
import { evaluateRate, resolveTarget, type RateEvaluation, type TargetRecord } from '@/services/targets.service';
import type { CalcConfig } from '@/validators/calc-config.schema';
import type { WorklossFilter } from '@/types/filters';
import { eventsByProgram } from './productivity-downtime.repo';
import { defectScopeClause, orderJoins, orderWhere, sumColumns, worklossFrom } from './workloss-sql';

export type ExplorerGrouping = 'class' | 'program';

export interface ProgramCard {
  /** programId or programId:classId. */
  key: string;
  programId: number;
  program: string;
  name: string | null;
  classId: number | null;
  /** Class code ('Unclassified' when none); null in Program total grouping. */
  cls: string | null;
  measures: WorklossMeasures;
  orders: number;
  produced: number;
  rejected: number;
  machines: string[];
  firstDay: string | null;
  lastDay: string | null;
  mainDefect: { code: string; cost: number } | null;
  /** Weekly Workloss % (Monday weeks), oldest first; null where the base is too small. */
  weekly: { week: string; rate: number | null; net: number }[];
  /** Change of the rate between the first and second half of the weeks, in fraction points; null without data. */
  trend: number | null;
  recurrence: { pattern: LossPattern; recurrenceRate: number; concentration: number };
  target: RateEvaluation;
  openInvestigations: number;
  /** Program-level unplanned downtime hours (events linked to the program); null when no productivity data covers the period. */
  downtimeHours: number | null;
}

const groupCols = (g: ExplorerGrouping) => (g === 'class' ? 'po.program_id, po.class_id' : 'po.program_id');
const keyOf = (programId: number, classId: number | null, g: ExplorerGrouping) => (g === 'class' ? `${programId}:${classId ?? 'none'}` : String(programId));
const WEEK = "date(po.production_date, '-' || ((CAST(strftime('%w', po.production_date) AS INTEGER) + 6) % 7) || ' days')";

export async function programCards(
  db: DbAdapter,
  f: WorklossFilter,
  cfg: CalcConfig,
  grouping: ExplorerGrouping,
  targets: readonly TargetRecord[],
): Promise<ProgramCard[]> {
  const w = orderWhere(f, cfg);
  const g = groupCols(grouping);
  const [base, extra, weekly, defects, losses, inv] = await Promise.all([
    db.select<Record<string, unknown>>(
      `SELECT po.program_id AS pid, ${grouping === 'class' ? 'po.class_id' : 'NULL'} AS cid, p.code, p.name, ${grouping === 'class' ? "COALESCE(cl.code, 'Unclassified')" : 'NULL'} AS cls,
         COUNT(DISTINCT po.id) AS orders, ${sumColumns(cfg)}
       FROM ${worklossFrom(cfg)} JOIN programs p ON p.id = po.program_id LEFT JOIN workloss_classes cl ON cl.id = po.class_id
       WHERE ${w.sql} GROUP BY ${g}`,
      w.params,
    ),
    // Quantities and machines per order once (cost rows would repeat them).
    db.select<Record<string, unknown>>(
      `SELECT po.program_id AS pid, ${grouping === 'class' ? 'po.class_id' : 'NULL'} AS cid, SUM(po.produced_qty) AS produced, SUM(po.rejected_qty) AS rejected,
         group_concat(DISTINCT m.code) AS machines, MIN(po.production_date) AS first_day, MAX(po.production_date) AS last_day
       FROM production_orders po ${orderJoins(cfg)} JOIN machines m ON m.id = po.machine_id
       WHERE ${w.sql} AND EXISTS (SELECT 1 FROM workloss_records wr WHERE wr.production_order_id = po.id) GROUP BY ${g}`,
      w.params,
    ),
    db.select<Record<string, unknown>>(
      `SELECT po.program_id AS pid, ${grouping === 'class' ? 'po.class_id' : 'NULL'} AS cid, ${WEEK} AS week, ${sumColumns(cfg)}
       FROM ${worklossFrom(cfg)} WHERE ${w.sql} GROUP BY ${g}, week ORDER BY week`,
      w.params,
    ),
    (async () => {
      const ex = defectScopeClause(cfg);
      return db.select<Record<string, unknown>>(
        `SELECT po.program_id AS pid, ${grouping === 'class' ? 'po.class_id' : 'NULL'} AS cid, d.code, SUM(dr.cost) AS cost
         FROM defect_records dr JOIN production_orders po ON po.id = dr.production_order_id ${orderJoins(cfg)} JOIN defects d ON d.id = dr.defect_id
         WHERE ${w.sql} AND ${ex.sql} GROUP BY ${g}, d.id`,
        [...w.params, ...ex.params] as SqlValue[],
      );
    })(),
    db.select<Record<string, unknown>>(
      `SELECT po.program_id AS pid, ${grouping === 'class' ? 'po.class_id' : 'NULL'} AS cid, SUM(wr.net_workloss) AS net
       FROM ${worklossFrom(cfg)} WHERE ${w.sql} GROUP BY po.id`,
      w.params,
    ),
    db.select<{ pid: number; n: number }>("SELECT program_id AS pid, COUNT(*) AS n FROM investigations WHERE status <> 'closed' AND program_id IS NOT NULL GROUP BY program_id"),
  ]);
  const k = (r: Record<string, unknown>) => keyOf(Number(r.pid), r.cid == null ? null : Number(r.cid), grouping);
  const extraBy = new Map(extra.map((r) => [k(r), r]));
  const weeklyBy = new Map<string, ProgramCard['weekly']>();
  for (const r of weekly) {
    const m = measures(sumsFromRow(r), cfg);
    const list = weeklyBy.get(k(r)) ?? [];
    list.push({ week: String(r.week), rate: m.rate, net: m.netWorkloss });
    weeklyBy.set(k(r), list);
  }
  const defectBy = new Map<string, { code: string; cost: number }>();
  for (const r of defects) {
    const c = Number(r.cost ?? 0);
    const cur = defectBy.get(k(r));
    if (c > 0 && (!cur || c > cur.cost)) defectBy.set(k(r), { code: String(r.code), cost: c });
  }
  const lossBy = new Map<string, number[]>();
  for (const r of losses) lossBy.set(k(r), [...(lossBy.get(k(r)) ?? []), Number(r.net ?? 0)]);
  const invBy = new Map(inv.map((r) => [Number(r.pid), Number(r.n)]));

  // Program-level unplanned downtime from the event log, linked through orders and items (no class split).
  const dt = new Map<string, number>();
  let hasEvents = false;
  try {
    const ev = await eventsByProgram(db, { from: f.from, to: f.to });
    hasEvents = ev.length > 0;
    for (const r of ev) if (r.program && classify(r).kind === 'unplanned') dt.set(r.program.toUpperCase(), (dt.get(r.program.toUpperCase()) ?? 0) + Number(r.hours ?? 0));
  } catch {
    hasEvents = false;
  }

  return base.map((r) => {
    const key = k(r);
    const programId = Number(r.pid);
    const x = extraBy.get(key);
    const m = measures(sumsFromRow(r), cfg);
    const weeks = weeklyBy.get(key) ?? [];
    const rates = weeks.map((w) => w.rate).filter((v): v is number => v !== null);
    const half = Math.floor(rates.length / 2);
    const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
    const rec = analyzeRecurrence(lossBy.get(key) ?? [], cfg);
    const t = resolveTarget(targets, f.to, { type: 'program', id: programId });
    return {
      key,
      programId,
      program: String(r.code),
      name: (r.name as string | null) ?? null,
      classId: r.cid == null ? null : Number(r.cid),
      cls: grouping === 'class' ? String(r.cls) : null,
      measures: m,
      orders: Number(r.orders),
      produced: Number(x?.produced ?? 0),
      rejected: Number(x?.rejected ?? 0),
      machines: x?.machines ? String(x.machines).split(',').sort() : [],
      firstDay: (x?.first_day as string | null) ?? null,
      lastDay: (x?.last_day as string | null) ?? null,
      mainDefect: defectBy.get(key) ?? null,
      weekly: weeks,
      trend: rates.length >= 4 ? avg(rates.slice(half)) - avg(rates.slice(0, half)) : null,
      recurrence: { pattern: rec.pattern, recurrenceRate: rec.recurrenceRate, concentration: rec.concentration },
      target: evaluateRate(m.rate, t?.target.targetRate ?? null),
      openInvestigations: invBy.get(programId) ?? 0,
      downtimeHours: hasEvents ? (dt.get(String(r.code).toUpperCase()) ?? 0) : null,
    };
  });
}

export type ExplorerSort = 'net' | 'rate' | 'fgc' | 'unexplained' | 'trend' | 'orders' | 'name';
export function sortCards(cards: ProgramCard[], by: ExplorerSort): ProgramCard[] {
  const v = (c: ProgramCard): number | string =>
    by === 'net' ? c.measures.netWorkloss : by === 'rate' ? (c.measures.rate ?? -Infinity) : by === 'fgc' ? c.measures.finishedGoodsCost : by === 'unexplained' ? c.measures.unexplainedCost : by === 'trend' ? (c.trend ?? -Infinity) : by === 'orders' ? c.orders : `${c.program} ${c.cls ?? ''}`;
  return [...cards].sort((a, b) => {
    const x = v(a), y = v(b);
    return typeof x === 'string' ? x.localeCompare(String(y)) : (y as number) - x;
  });
}

// ── Program dashboard ───────────────────────────────────────────────────────

export interface ProgramDashboard {
  weekly: { week: string; measures: WorklossMeasures }[];
  machines: { machine: string; measures: WorklossMeasures }[];
  defects: { code: string; name: string; cost: number; quantity: number; orders: number }[];
  orders: { order: string; date: string; machine: string; net: number; fgc: number }[];
  /** All order losses of the selection, for concentration (positive losses only). */
  orderLosses: number[];
  downtime: { reason: string; hours: number; events: number }[] | null;
  investigations: { id: number; code: string; title: string; status: string }[];
  actions: { id: number; code: string; title: string; status: string; due: string | null }[];
}

/**
 * Everything the program profile shows, for one program (classId undefined: every class; null: unclassified orders).
 * Downtime is the program's own (events linked through its orders); null when no event log covers the period.
 */
export async function programDashboard(db: DbAdapter, base: WorklossFilter, cfg: CalcConfig, programId: number, programCode: string, classId?: number | null): Promise<ProgramDashboard> {
  const f: WorklossFilter = { ...base, programIds: [programId], ...(classId !== undefined ? { classIdExact: classId } : {}) };
  const w = orderWhere(f, cfg);
  const ex = defectScopeClause(cfg);
  const [weekly, machines, defects, orders, inv, act] = await Promise.all([
    db.select<Record<string, unknown>>(`SELECT ${WEEK} AS week, ${sumColumns(cfg)} FROM ${worklossFrom(cfg)} WHERE ${w.sql} GROUP BY week ORDER BY week`, w.params),
    db.select<Record<string, unknown>>(
      `SELECT m.code AS machine, ${sumColumns(cfg)} FROM ${worklossFrom(cfg)} JOIN machines m ON m.id = po.machine_id WHERE ${w.sql} GROUP BY m.id ORDER BY net_wl DESC`,
      w.params,
    ),
    db.select<Record<string, unknown>>(
      `SELECT d.code, d.name, SUM(dr.cost) AS cost, SUM(dr.quantity) AS qty, COUNT(DISTINCT po.id) AS orders
       FROM defect_records dr JOIN production_orders po ON po.id = dr.production_order_id ${orderJoins(cfg)} JOIN defects d ON d.id = dr.defect_id
       WHERE ${w.sql} AND ${ex.sql} GROUP BY d.id ORDER BY cost DESC LIMIT 12`,
      [...w.params, ...ex.params] as SqlValue[],
    ),
    db.select<Record<string, unknown>>(
      `SELECT po.order_number AS o, po.production_date AS d, m.code AS machine, SUM(wr.net_workloss) AS net, SUM(wr.finished_goods_cost) AS fgc
       FROM ${worklossFrom(cfg)} JOIN machines m ON m.id = po.machine_id WHERE ${w.sql} GROUP BY po.id ORDER BY net DESC`,
      w.params,
    ),
    db.select<Record<string, unknown>>('SELECT id, code, title, status FROM investigations WHERE program_id = ? ORDER BY detection_date DESC LIMIT 20', [programId]),
    db.select<Record<string, unknown>>('SELECT id, code, title, status, due_date FROM actions WHERE program_id = ? ORDER BY created_date DESC LIMIT 20', [programId]),
  ]);
  let downtime: ProgramDashboard['downtime'] = null;
  try {
    const ev = await eventsByProgram(db, { from: f.from, to: f.to });
    if (ev.length) {
      const by = new Map<string, { hours: number; events: number }>();
      for (const r of ev) {
        if (!r.program || r.program.toUpperCase() !== programCode.toUpperCase() || classify(r).kind !== 'unplanned') continue;
        const k = r.std_id ? (r.std_name ?? r.reason ?? 'No reason given') : (r.reason ?? 'No reason given');
        const s = by.get(k) ?? { hours: 0, events: 0 };
        s.hours += Number(r.hours ?? 0);
        s.events += Number(r.events);
        by.set(k, s);
      }
      downtime = [...by.entries()].map(([reason, s]) => ({ reason, ...s })).sort((a, b) => b.hours - a.hours);
    }
  } catch {
    downtime = null;
  }
  return {
    weekly: weekly.map((r) => ({ week: String(r.week), measures: measures(sumsFromRow(r), cfg) })),
    machines: machines.map((r) => ({ machine: String(r.machine), measures: measures(sumsFromRow(r), cfg) })),
    defects: defects.map((r) => ({ code: String(r.code), name: String(r.name), cost: Number(r.cost ?? 0), quantity: Number(r.qty ?? 0), orders: Number(r.orders ?? 0) })),
    orders: orders.slice(0, 12).map((r) => ({ order: String(r.o), date: String(r.d), machine: String(r.machine), net: Number(r.net ?? 0), fgc: Number(r.fgc ?? 0) })),
    orderLosses: orders.map((r) => Number(r.net ?? 0)),
    downtime,
    investigations: inv.map((r) => ({ id: Number(r.id), code: String(r.code), title: String(r.title), status: String(r.status) })),
    actions: act.map((r) => ({ id: Number(r.id), code: String(r.code), title: String(r.title), status: String(r.status), due: (r.due_date as string | null) ?? null })),
  };
}
