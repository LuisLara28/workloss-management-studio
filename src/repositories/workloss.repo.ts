import type { DbAdapter } from '@/database/adapter';
import { sumsFromRow, type WorklossSums } from '@/services/calc/engine';
import type { CalcConfig } from '@/validators/calc-config.schema';
import type { WorklossFilter } from '@/types/filters';
import { shiftISO } from '@/utils/dates';
import { defectScopeClause, IN_ANALYSIS, LISTED, machineExpr, orderJoins, orderWhere, sumColumns, worklossFrom } from './workloss-sql';

export interface DataBounds {
  firstDate: string | null;
  /** Latest complete production date (after the data lag). */
  lastDate: string | null;
  /** Latest production date stored, including days still arriving. */
  newestDate: string | null;
  orders: number;
  demoOrders: number;
  /** Latest production date with cost records (latest valid production date). */
  lastCostedDate: string | null;
  /** When data last changed through an import (UTC ISO timestamp), or null when nothing was imported. */
  lastRefresh: string | null;
  /** Newest Cognos report (snapshot) date among imported files. */
  lastReportDate: string | null;
}

export interface BoundsOptions {
  /** Local date of today (YYYY-MM-DD). */
  today: string;
  /** Days before today whose data is still arriving (calc.config dataLagDays). */
  lagDays: number;
}

/**
 * Data window of the machines counted in Workloss. `lastDate` is the latest *complete* production date: with a data
 * lag of 2 days, production after today − 2 is still arriving and does not move it (see `newestDate`).
 */
export async function dataBounds(db: DbAdapter, opts?: BoundsOptions): Promise<DataBounds> {
  const through = opts ? shiftISO(opts.today, -opts.lagDays) : '9999-12-31';
  const rows = await db.select<{ first: string | null; last: string | null; newest: string | null; n: number; demo: number; costed: string | null; refresh: string | null; report: string | null }>(
    `SELECT MIN(po.production_date) AS first,
            MAX(CASE WHEN po.production_date <= ? THEN po.production_date END) AS last,
            MAX(po.production_date) AS newest,
            COUNT(*) AS n,
            COALESCE(SUM(po.is_demo), 0) AS demo,
            (SELECT MAX(po2.production_date) FROM production_orders po2
              WHERE po2.production_date <= ? AND po2.machine_id IN (SELECT id FROM machines WHERE in_analysis = 1)
                AND EXISTS (SELECT 1 FROM workloss_records wr WHERE wr.production_order_id = po2.id AND wr.finished_goods_cost <> 0)) AS costed,
            (SELECT MAX(imported_at) FROM import_batches WHERE status = 'completed') AS refresh,
            (SELECT MAX(report_date) FROM import_batches WHERE status = 'completed' AND kind = 'workloss_detail') AS report
     FROM production_orders po WHERE ${IN_ANALYSIS}`,
    [through, through],
  );
  const r = rows[0];
  return {
    firstDate: r?.first ?? null,
    lastDate: r?.last ?? null,
    newestDate: r?.newest ?? null,
    orders: Number(r?.n ?? 0),
    demoOrders: Number(r?.demo ?? 0),
    lastCostedDate: r?.costed ?? null,
    lastRefresh: r?.refresh ?? null,
    lastReportDate: r?.report ?? null,
  };
}

export async function periodSums(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<WorklossSums> {
  const w = orderWhere(f, cfg);
  const rows = await db.select(`SELECT ${sumColumns(cfg)} FROM ${worklossFrom(cfg)} WHERE ${w.sql}`, w.params);
  return sumsFromRow(rows[0] ?? {});
}

export interface OrderStats {
  orders: number;
  producedQty: number;
  rejectedQty: number;
}

/** Order-level facts are read from production_orders only, so component rows never duplicate them. */
export async function orderStats(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<OrderStats> {
  const w = orderWhere(f, cfg);
  const rows = await db.select<{ n: number; produced: number | null; rejected: number | null }>(
    `SELECT COUNT(*) AS n, SUM(po.produced_qty) AS produced, SUM(po.rejected_qty) AS rejected
     FROM production_orders po ${orderJoins(cfg)} WHERE ${w.sql} AND ${LISTED}`,
    w.params,
  );
  const r = rows[0];
  return { orders: Number(r?.n ?? 0), producedQty: Number(r?.produced ?? 0), rejectedQty: Number(r?.rejected ?? 0) };
}

export interface KeyedSums<K> {
  key: K;
  sums: WorklossSums;
}

export async function dailySums(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<KeyedSums<string>[]> {
  const w = orderWhere(f, cfg);
  const rows = await db.select<Record<string, unknown> & { day: string }>(
    `SELECT po.production_date AS day, ${sumColumns(cfg)}
     FROM ${worklossFrom(cfg)} WHERE ${w.sql}
     GROUP BY po.production_date ORDER BY po.production_date`,
    w.params,
  );
  return rows.map((r) => ({ key: r.day, sums: sumsFromRow(r) }));
}

export async function monthlySums(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<KeyedSums<string>[]> {
  const w = orderWhere(f, cfg);
  const rows = await db.select<Record<string, unknown> & { month: string }>(
    `SELECT substr(po.production_date, 1, 7) AS month, ${sumColumns(cfg)}
     FROM ${worklossFrom(cfg)} WHERE ${w.sql}
     GROUP BY month ORDER BY month`,
    w.params,
  );
  return rows.map((r) => ({ key: r.month, sums: sumsFromRow(r) }));
}

export interface MachineSums {
  machineId: number;
  code: string;
  name: string;
  processType: 'flame' | 'bake' | 'other';
  displayOrder: number;
  sums: WorklossSums;
}

export async function sumsByMachine(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<MachineSums[]> {
  const w = orderWhere(f, cfg);
  const rows = await db.select<Record<string, unknown>>(
    `SELECT m.id AS machine_id, m.code, m.name, m.process_type, m.display_order, ${sumColumns(cfg)}
     FROM ${worklossFrom(cfg)}
     JOIN machines m ON m.id = ${machineExpr(cfg)}
     WHERE ${w.sql} AND m.listed = 1
     GROUP BY m.id ORDER BY m.display_order, m.code`,
    w.params,
  );
  return rows.map((r) => ({
    machineId: Number(r.machine_id),
    code: String(r.code),
    name: String(r.name),
    processType: r.process_type as MachineSums['processType'],
    displayOrder: Number(r.display_order),
    sums: sumsFromRow(r),
  }));
}

/**
 * Flame machine of each Bake machine: the machine of the lamination orders its orders are linked to (most links win;
 * order-links-sql.ts). SLO01 only bakes laminate made on SLF01, so its defects belong to SLF01's review.
 */
export async function bakeParents(db: DbAdapter): Promise<Map<number, number>> {
  const rows = await db.select<{ bake: number; parent: number; n: number }>(
    `SELECT bm.id AS bake, u.machine_id AS parent, COUNT(*) AS n
     FROM order_links l
     JOIN production_orders b ON b.id = l.downstream_order_id
     JOIN machines bm ON bm.id = b.machine_id AND bm.process_type = 'bake'
     JOIN production_orders u ON u.id = l.upstream_order_id
     JOIN machines um ON um.id = u.machine_id AND um.listed = 1 AND um.process_type <> 'bake'
     GROUP BY bm.id, u.machine_id
     ORDER BY bm.id, n DESC, u.machine_id`,
  );
  const out = new Map<number, number>();
  for (const r of rows) if (!out.has(Number(r.bake))) out.set(Number(r.bake), Number(r.parent));
  return out;
}

export interface ClassSums {
  classId: number | null;
  code: string;
  sums: WorklossSums;
}

export async function sumsByClass(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<ClassSums[]> {
  const w = orderWhere(f, cfg);
  const rows = await db.select<Record<string, unknown>>(
    `SELECT c.id AS class_id, COALESCE(c.code, 'Unclassified') AS code, ${sumColumns(cfg)}
     FROM ${worklossFrom(cfg)}
     LEFT JOIN workloss_classes c ON c.id = po.class_id
     WHERE ${w.sql}
     GROUP BY c.id ORDER BY net_wl DESC`,
    w.params,
  );
  return rows.map((r) => ({
    classId: r.class_id === null ? null : Number(r.class_id),
    code: String(r.code),
    sums: sumsFromRow(r),
  }));
}

export interface ProgramSums {
  programId: number;
  code: string;
  name: string | null;
  orders: number;
  sums: WorklossSums;
}

export async function sumsByProgram(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<ProgramSums[]> {
  const w = orderWhere(f, cfg);
  const rows = await db.select<Record<string, unknown>>(
    `SELECT p.id AS program_id, p.code, p.name, COUNT(DISTINCT po.id) AS orders, ${sumColumns(cfg)}
     FROM ${worklossFrom(cfg)}
     JOIN programs p ON p.id = po.program_id
     WHERE ${w.sql}
     GROUP BY p.id ORDER BY net_wl DESC`,
    w.params,
  );
  return rows.map((r) => ({
    programId: Number(r.program_id),
    code: String(r.code),
    name: (r.name as string | null) ?? null,
    orders: Number(r.orders),
    sums: sumsFromRow(r),
  }));
}

export interface ProgramClassSums extends ProgramSums {
  classId: number | null;
  classCode: string;
}
export const programClassKey = (programId: number, classId: number | null | undefined) => `${programId}|${classId ?? 'none'}`;
export const programClassLabel = (code: string, classCode: string) => `${code} · ${classCode === 'Unclassified' ? classCode : 'Class ' + classCode}`;

/** Report-only financial aggregation. The overall program and plant queries remain unchanged. */
export async function sumsByProgramClass(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<ProgramClassSums[]> {
  const w = orderWhere(f, cfg);
  const rows = await db.select<Record<string, unknown>>(
    `SELECT p.id AS program_id, p.code, p.name, po.class_id, COALESCE(cl.code, 'Unclassified') AS class_code,
       COUNT(DISTINCT po.id) AS orders, ${sumColumns(cfg)}
     FROM ${worklossFrom(cfg)} JOIN programs p ON p.id = po.program_id
     LEFT JOIN workloss_classes cl ON cl.id = po.class_id
     WHERE ${w.sql} GROUP BY p.id, po.class_id ORDER BY net_wl DESC, p.id, po.class_id`,
    w.params,
  );
  return rows.map(r => ({programId:Number(r.program_id), code:String(r.code), name:(r.name as string|null) ?? null,
    classId:r.class_id == null ? null : Number(r.class_id), classCode:String(r.class_code),
    orders:Number(r.orders), sums:sumsFromRow(r)}));
}

export interface DefectCost {
  defectId: number;
  code: string;
  name: string;
  cost: number;
  quantity: number;
  orders: number;
}

/** Top defects by cost, in the ranked categories of the rules (defect-categories.ts). */
export async function topDefects(
  db: DbAdapter,
  f: WorklossFilter,
  cfg: CalcConfig,
  limit = 5,
): Promise<DefectCost[]> {
  const w = orderWhere(f, cfg);
  const ex = defectScopeClause(cfg);
  const rows = await db.select<Record<string, unknown>>(
    `SELECT d.id AS defect_id, d.code, d.name, SUM(dr.cost) AS cost, SUM(dr.quantity) AS qty,
            COUNT(DISTINCT po.id) AS orders
     FROM defect_records dr
     JOIN production_orders po ON po.id = dr.production_order_id
     ${orderJoins(cfg)}
     JOIN defects d ON d.id = dr.defect_id
     WHERE ${w.sql} AND ${ex.sql}
     GROUP BY d.id ORDER BY cost DESC LIMIT ?`,
    [...w.params, ...ex.params, limit],
  );
  return rows.map((r) => ({
    defectId: Number(r.defect_id),
    code: String(r.code),
    name: String(r.name),
    cost: Number(r.cost ?? 0),
    quantity: Number(r.qty ?? 0),
    orders: Number(r.orders ?? 0),
  }));
}

export interface WeeklyMachineSums {
  week: string;
  machineId: number;
  sums: WorklossSums;
}

/** Weekly sums per machine of one process type (Monday-based weeks). */
export async function weeklyByMachine(
  db: DbAdapter,
  f: WorklossFilter,
  cfg: CalcConfig,
  processType: 'flame' | 'bake' | 'other',
): Promise<WeeklyMachineSums[]> {
  const w = orderWhere(f, cfg);
  const rows = await db.select<Record<string, unknown>>(
    `SELECT date(po.production_date, '-' || ((CAST(strftime('%w', po.production_date) AS INTEGER) + 6) % 7) || ' days') AS week,
            m.id AS machine_id, ${sumColumns(cfg)}
     FROM ${worklossFrom(cfg)}
     JOIN machines m ON m.id = ${machineExpr(cfg)}
     WHERE ${w.sql} AND m.process_type = ? AND m.listed = 1
     GROUP BY week, m.id ORDER BY week, m.display_order`,
    [...w.params, processType],
  );
  return rows.map((r) => ({ week: String(r.week), machineId: Number(r.machine_id), sums: sumsFromRow(r) }));
}

/** Net Workloss per order for one program (used for recurrence and concentration). */
export async function orderLossesByProgram(
  db: DbAdapter,
  f: WorklossFilter,
  cfg: CalcConfig,
): Promise<Map<number, number[]>> {
  const w = orderWhere(f, cfg);
  const rows = await db.select<{ program_id: number; net_wl: number }>(
    `SELECT po.program_id, SUM(wr.net_workloss) AS net_wl
     FROM ${worklossFrom(cfg)} WHERE ${w.sql}
     GROUP BY po.id`,
    w.params,
  );
  const map = new Map<number, number[]>();
  for (const r of rows) {
    const list = map.get(Number(r.program_id)) ?? [];
    list.push(Number(r.net_wl));
    map.set(Number(r.program_id), list);
  }
  return map;
}
