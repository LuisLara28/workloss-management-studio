/**
 * 28-Day Workloss Performance: one row per calendar day with the columns of the Cognos
 * "28-Day Workloss Summary", plus target evaluation. Validated against the report of Sep 8 – Oct 5, 2026
 * (picture in the master workbook) and the workbook's staging data — see docs/CALCULATIONS.md:
 *
 * - RunDate = production date. Days without production have no row in the report; here they are kept and marked.
 * - AllocCost = Finished $ + Net Workloss $ (identity holds on every row and the summary of the report).
 * - PreLam $ = Σ row-level adjusted Pre-Lam (Pre-Lam − Net WL when Pre-Lam ≠ 0); equals the report to the dollar.
 * - Net Work Cost % = Net Workloss ÷ (Finished − PreLam), the engine's Workloss rate; Summary = ratio of the sums.
 * - Unexplained % = Unexplained $ ÷ (Finished − PreLam); Summary = ratio of the sums.
 * - Gross Workloss $ = Σ Cognos “Gross Worklss $”; unknown (not zero) when the source has no such column.
 * - MTD = month-to-date ratio of sums from the 1st of that day's month through the day; Summary = MTD at the end date.
 *   PENDING VALIDATION: the report's “MTD Avg” shows the same 2.9 % on every row, which equals the 28-day ratio.
 * - Closed % and To Be Reworked $: PENDING VALIDATION, formulas not derivable from the report. Not computed.
 */
import type { DbAdapter } from '@/database/adapter';
import { programClassMap } from '@/repositories/analytics.repo';
import { listOrders, type OrderRow } from '@/repositories/orders.repo';
import { orderStats, periodSums, sumsByClass, sumsByMachine, sumsByProgram, topDefects, type DefectCost } from '@/repositories/workloss.repo';
import { orderJoins, orderWhere, sumColumns } from '@/repositories/workloss-sql';
import { isActionOverdue, measures, sumsFromRow, type WorklossMeasures, type WorklossSums } from '@/services/calc/engine';
import { dayTargetStats, evaluateRate, resolveTarget, targetSegments, type RateEvaluation, type ScopeRef, type TargetDayStats, type TargetRecord, type TargetSegment } from '@/services/targets.service';
import type { WorklossFilter } from '@/types/filters';
import { eachDay, monthStartISO } from '@/utils/dates';
import type { CalcConfig } from '@/validators/calc-config.schema';

export type DayStatus = 'production' | 'no_production' | 'incomplete' | 'pending';

export const DAY_STATUS_LABEL: Record<DayStatus, string> = {
  production: 'Production',
  no_production: 'No production',
  incomplete: 'Incomplete data',
  pending: 'Pending refresh',
};

export interface PerformanceRow {
  date: string;
  status: DayStatus;
  /** Why a day is incomplete, in plain words. */
  issues: string[];
  orders: number;
  /** Cost rows present in the snapshot, independent of order count. */
  costRows?: number;
  allocCost: number;
  finished: number;
  /** Null when no cost row of the day carries Gross Workloss. */
  gross: number | null;
  /** True when some, but not all, cost rows of the day carry Gross Workloss. */
  grossPartial: boolean;
  net: number;
  preLam: number;
  base: number;
  /** Net Work Cost % (Workloss %). */
  rate: number | null;
  mtdRate: number | null;
  unexplained: number;
  unexplainedRate: number | null;
  toBeReworkedQty: number | null;
  /** Pending validation: never computed. */
  closedPct: null;
  toBeReworked: null;
  target: number | null;
  evaluation: RateEvaluation;
  mtdEvaluation: RateEvaluation;
}

export interface PerformanceData {
  from: string;
  to: string;
  rows: PerformanceRow[];
  summary: Omit<PerformanceRow, 'date' | 'status' | 'issues'> & { productionDays: number; incompleteDays: number; noProductionDays: number; pendingDays: number };
  stats: TargetDayStats;
  segments: TargetSegment[];
  /** Month of the end date, for the MTD vs target figure. */
  mtd: { from: string; to: string };
}

interface DayRaw {
  day: string;
  orders: number;
  orders_without_costs: number;
  cost_rows: number;
  gross: number | null;
  gross_rows: number;
  tbr: number | null;
}

/**
 * Builds the table. `latestProductionDate` is the last production date in the whole database: days after it
 * are "pending refresh", not "no production".
 */
export async function loadPerformance(
  db: DbAdapter,
  f: WorklossFilter,
  cfg: CalcConfig,
  targets: readonly TargetRecord[],
  latestProductionDate: string | null,
): Promise<PerformanceData> {
  // Start at the first day of the first month so every row can carry its month-to-date figure.
  const mtdStart = monthStartISO(f.from);
  const w = orderWhere({ ...f, from: mtdStart }, cfg);
  const raw = await db.select<DayRaw & Record<string, unknown>>(
    `SELECT po.production_date AS day,
            COUNT(DISTINCT po.id) AS orders,
            COUNT(DISTINCT CASE WHEN wr.id IS NULL THEN po.id END) AS orders_without_costs,
            COUNT(wr.id) AS cost_rows,
            SUM(wr.gross_workloss) AS gross,
            COUNT(wr.gross_workloss) AS gross_rows,
            SUM(wr.to_be_reworked_qty) AS tbr,
            ${sumColumns(cfg)}
     FROM production_orders po
     LEFT JOIN workloss_records wr ON wr.production_order_id = po.id
     ${orderJoins(cfg)}
     WHERE ${w.sql}
     GROUP BY po.production_date`,
    w.params,
  );
  const byDay = new Map(raw.map((r) => [r.day, r]));

  const rows: PerformanceRow[] = [];
  let month = '';
  let mtdSums: WorklossSums = { finishedGoodsCost: 0, netWorkloss: 0, preLam: 0, unexplainedCost: 0 };
  for (const date of eachDay(mtdStart, f.to)) {
    if (date.slice(0, 7) !== month) {
      month = date.slice(0, 7);
      mtdSums = { finishedGoodsCost: 0, netWorkloss: 0, preLam: 0, unexplainedCost: 0 };
    }
    const r = byDay.get(date);
    const sums = r ? sumsFromRow(r) : { finishedGoodsCost: 0, netWorkloss: 0, preLam: 0, unexplainedCost: 0 };
    mtdSums = {
      finishedGoodsCost: mtdSums.finishedGoodsCost + sums.finishedGoodsCost,
      netWorkloss: mtdSums.netWorkloss + sums.netWorkloss,
      preLam: mtdSums.preLam + sums.preLam,
      unexplainedCost: mtdSums.unexplainedCost + sums.unexplainedCost,
    };
    if (date < f.from) continue;

    const m = measures(sums, cfg);
    const mtd = measures(mtdSums, cfg);
    const orders = Number(r?.orders ?? 0);
    const issues: string[] = [];
    let status: DayStatus;
    if (!orders) status = latestProductionDate && date > latestProductionDate ? 'pending' : 'no_production';
    else {
      const missing = Number(r?.orders_without_costs ?? 0);
      if (missing) issues.push(`${missing} of ${orders} orders have no cost records`);
      if (m.rate === null) issues.push('Finished goods cost minus Pre-Lam is zero, so the rate can not be computed');
      status = issues.length ? 'incomplete' : 'production';
    }
    const target = resolveTarget(targets, date)?.target.targetRate ?? null;
    const grossRows = Number(r?.gross_rows ?? 0);
    const costRows = Number(r?.cost_rows ?? 0);
    rows.push({
      date,
      status,
      issues,
      orders,
      costRows,
      allocCost: sums.finishedGoodsCost + sums.netWorkloss,
      finished: sums.finishedGoodsCost,
      gross: grossRows ? Number(r?.gross ?? 0) : null,
      grossPartial: grossRows > 0 && grossRows < costRows,
      net: sums.netWorkloss,
      preLam: sums.preLam,
      base: m.base,
      rate: m.rate,
      mtdRate: mtd.rate,
      unexplained: sums.unexplainedCost,
      unexplainedRate: m.unexplainedRate,
      toBeReworkedQty: r?.tbr === null || r?.tbr === undefined ? null : Number(r.tbr),
      closedPct: null,
      toBeReworked: null,
      target,
      evaluation: evaluateRate(status === 'production' ? m.rate : null, target),
      mtdEvaluation: evaluateRate(mtd.rate, target),
    });
  }

  const total = rows.reduce<WorklossSums>(
    (s, r) => ({
      finishedGoodsCost: s.finishedGoodsCost + r.finished,
      netWorkloss: s.netWorkloss + r.net,
      preLam: s.preLam + r.preLam,
      unexplainedCost: s.unexplainedCost + r.unexplained,
    }),
    { finishedGoodsCost: 0, netWorkloss: 0, preLam: 0, unexplainedCost: 0 },
  );
  const tm = measures(total, cfg);
  const endRow = rows.at(-1);
  const endTarget = resolveTarget(targets, f.to)?.target.targetRate ?? null;
  const withGross = rows.filter((r) => r.gross !== null);
  const tbrRows = rows.filter((r) => r.toBeReworkedQty !== null);
  const productionRows = rows.filter((r) => r.orders > 0);
  const stats = dayTargetStats(
    rows.map((r) => ({ date: r.date, rate: r.rate, valid: r.status === 'production' })),
    targets,
  );

  return {
    from: f.from,
    to: f.to,
    rows,
    summary: {
      orders: rows.reduce((s, r) => s + r.orders, 0),
      allocCost: total.finishedGoodsCost + total.netWorkloss,
      finished: total.finishedGoodsCost,
      gross: withGross.length ? withGross.reduce((s, r) => s + (r.gross ?? 0), 0) : null,
      grossPartial: withGross.length > 0 && (withGross.length < productionRows.length || withGross.some((r) => r.grossPartial)),
      net: total.netWorkloss,
      preLam: total.preLam,
      base: tm.base,
      rate: tm.rate,
      mtdRate: endRow?.mtdRate ?? null,
      unexplained: total.unexplainedCost,
      unexplainedRate: tm.unexplainedRate,
      toBeReworkedQty: tbrRows.length ? tbrRows.reduce((s, r) => s + (r.toBeReworkedQty ?? 0), 0) : null,
      closedPct: null,
      toBeReworked: null,
      target: endTarget,
      evaluation: evaluateRate(tm.rate, endTarget),
      mtdEvaluation: evaluateRate(endRow?.mtdRate ?? null, endTarget),
      productionDays: rows.filter((r) => r.status === 'production').length,
      incompleteDays: rows.filter((r) => r.status === 'incomplete').length,
      noProductionDays: rows.filter((r) => r.status === 'no_production').length,
      pendingDays: rows.filter((r) => r.status === 'pending').length,
    },
    stats,
    segments: targetSegments(targets, f.from, f.to),
    mtd: { from: monthStartISO(f.to), to: f.to },
  };
}

// Daily Performance Details --------------------------------------------------------------------

export interface DayBreakdownItem {
  id: number | null;
  code: string;
  net: number;
  finished: number;
  rate: number | null;
  target: number | null;
  /** True when the scope has no own target and the plant target applies. */
  inheritedTarget: boolean;
  evaluation: RateEvaluation;
  orders?: number;
  /** Unexplained cost and its share of the Workloss base. */
  unexplained: number;
  unexplainedRate: number | null;
  /** Workloss classes of a program's orders (programs only). */
  classes?: string[];
}

export interface DayDetail {
  date: string;
  kpis: WorklossMeasures & { allocCost: number; orders: number };
  target: number | null;
  evaluation: RateEvaluation;
  byMachine: DayBreakdownItem[];
  byClass: DayBreakdownItem[];
  topPrograms: DayBreakdownItem[];
  topDefects: DefectCost[];
  orders: OrderRow[];
  investigations: { id: number; code: string; title: string; status: string; reason: 'linked order' | 'program' | 'machine' }[];
  actions: { id: number; code: string; title: string; status: string; dueDate: string | null; overdue: boolean }[];
}

/** Everything about one day, with the global machine / program / class filters kept. */
export async function loadDayDetail(db: DbAdapter, f: WorklossFilter, date: string, cfg: CalcConfig, targets: readonly TargetRecord[], today: string): Promise<DayDetail> {
  const day = { ...f, from: date, to: date };
  const [sums, stats, machines, classes, programs, defects, orders, programClasses] = await Promise.all([
    periodSums(db, day, cfg),
    orderStats(db, day, cfg),
    sumsByMachine(db, day, cfg),
    sumsByClass(db, day, cfg),
    sumsByProgram(db, day, cfg),
    topDefects(db, day, cfg, 5),
    listOrders(db, { ...day, sort: { id: 'net', desc: true }, limit: 200 }, cfg),
    programClassMap(db, day, cfg),
  ]);
  const m = measures(sums, cfg);
  const plant = resolveTarget(targets, date)?.target.targetRate ?? null;
  const item = (scope: ScopeRef | null, id: number | null, code: string, s: WorklossSums, extra: Partial<DayBreakdownItem> = {}): DayBreakdownItem => {
    const x = measures(s, cfg);
    const r = resolveTarget(targets, date, scope);
    const t = r?.target.targetRate ?? null;
    return {
      id, code, net: x.netWorkloss, finished: x.finishedGoodsCost, rate: x.rate, target: t, inheritedTarget: r?.inherited ?? false, evaluation: evaluateRate(x.rate, t),
      unexplained: x.unexplainedCost, unexplainedRate: x.unexplainedRate, ...extra,
    };
  };

  const orderIds = orders.rows.map((o) => o.id);
  const programIds = [...new Set(orders.rows.map((o) => o.programId))];
  const machineIds = [...new Set(orders.rows.map((o) => o.machineId))];
  const list = (ids: number[]) => (ids.length ? ids.join(',') : 'NULL');
  const invRows = orderIds.length
    ? await db.select<{ id: number; code: string; title: string; status: string; via_order: number; program_id: number | null; machine_id: number | null }>(
        `SELECT i.id, i.code, i.title, i.status, i.program_id, i.machine_id,
                EXISTS (SELECT 1 FROM investigation_orders io WHERE io.investigation_id = i.id AND io.production_order_id IN (${list(orderIds)})) AS via_order
         FROM investigations i
         WHERE EXISTS (SELECT 1 FROM investigation_orders io WHERE io.investigation_id = i.id AND io.production_order_id IN (${list(orderIds)}))
            OR (i.status <> 'closed' AND (i.program_id IN (${list(programIds)}) OR i.machine_id IN (${list(machineIds)})))
         ORDER BY via_order DESC, i.code DESC LIMIT 30`,
      )
    : [];
  const invIds = invRows.map((i) => Number(i.id));
  const actRows = invIds.length || programIds.length
    ? await db.select<{ id: number; code: string; title: string; status: string; due_date: string | null }>(
        `SELECT a.id, a.code, a.title, a.status, a.due_date FROM actions a
         WHERE a.investigation_id IN (${list(invIds)})
            OR (a.status NOT IN ('completed','cancelled') AND a.program_id IN (${list(programIds)}))
         ORDER BY CASE WHEN a.status IN ('completed','cancelled') THEN 1 ELSE 0 END, a.due_date IS NULL, a.due_date LIMIT 30`,
      )
    : [];

  return {
    date,
    kpis: { ...m, allocCost: m.finishedGoodsCost + m.netWorkloss, orders: stats.orders },
    target: plant,
    evaluation: evaluateRate(m.rate, plant),
    byMachine: machines.map((x) => item({ type: 'machine', id: x.machineId }, x.machineId, x.code, x.sums)),
    byClass: classes.map((x) => item(x.classId ? { type: 'class', id: x.classId } : null, x.classId, x.code, x.sums)),
    topPrograms: programs
      .map((x) => item({ type: 'program', id: x.programId }, x.programId, x.code, x.sums, { orders: x.orders, classes: programClasses.get(x.programId) ?? [] }))
      .sort((a, b) => b.net - a.net)
      .slice(0, 5),
    topDefects: defects,
    orders: orders.rows,
    investigations: invRows.map((i) => ({
      id: Number(i.id),
      code: i.code,
      title: i.title,
      status: i.status,
      reason: Number(i.via_order) ? 'linked order' : i.program_id !== null && programIds.includes(Number(i.program_id)) ? 'program' : 'machine',
    })),
    actions: actRows.map((a) => ({
      id: Number(a.id),
      code: a.code,
      title: a.title,
      status: a.status,
      dueDate: a.due_date,
      overdue: isActionOverdue(a, today),
    })),
  };
}
