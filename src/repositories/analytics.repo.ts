import type { DbAdapter } from '@/database/adapter';
import { sumsFromRow, type WorklossSums } from '@/services/calc/engine';
import type { WorklossFilter } from '@/types/filters';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { defectScopeClause, machineExpr, orderJoins, orderWhere, sumColumns, worklossFrom } from './workloss-sql';
import { periodSums, topDefects } from './workloss.repo';

export interface DimensionSums {
  id: number | null;
  code: string;
  label: string;
  orders: number;
  sums: WorklossSums;
  /** Workloss class of the row (program_class only; null for orders without a class). */
  classId?: number | null;
  classCode?: string | null;
}

/** program_class: one row per program and Workloss class, so runs of different classes are never mixed. */
export type Dimension = 'program' | 'program_class' | 'machine' | 'class' | 'subprogram';

const DIM: Record<Dimension, { join: string; id: string; code: string; label: string; byClass?: boolean }> = {
  program: { join: 'JOIN programs x ON x.id = po.program_id', id: 'x.id', code: 'x.code', label: "IFNULL(x.name, x.code)" },
  program_class: { join: 'JOIN programs x ON x.id = po.program_id LEFT JOIN workloss_classes xc ON xc.id = po.class_id', id: 'x.id', code: 'x.code', label: "IFNULL(x.name, x.code)", byClass: true },
  machine: { join: '', id: 'mm.id', code: 'mm.code', label: 'mm.name' },
  class: { join: 'LEFT JOIN workloss_classes x ON x.id = po.class_id', id: 'x.id', code: "IFNULL(x.code, 'Unclassified')", label: "IFNULL(x.code, 'Unclassified')" },
  subprogram: {
    join: 'LEFT JOIN subprograms x ON x.id = po.subprogram_id LEFT JOIN programs xp ON xp.id = po.program_id',
    id: 'x.id',
    code: "IFNULL(x.code, '(none)')",
    label: "IFNULL(x.code, '(none)') || ' (' || xp.code || ')'",
  },
};

/** Workloss sums grouped by one dimension, largest Net Workloss first. */
export async function sumsByDimension(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig, dim: Dimension): Promise<DimensionSums[]> {
  const w = orderWhere(f, cfg);
  const d = DIM[dim];
  const rows = await db.select<Record<string, unknown>>(
    `SELECT ${d.id} AS id, ${d.code} AS code, ${d.label} AS label,${d.byClass ? ' xc.id AS class_id, xc.code AS class_code,' : ''} COUNT(DISTINCT po.id) AS orders, ${sumColumns(cfg)}
     FROM ${worklossFrom(cfg)}
     JOIN machines mm ON mm.id = ${machineExpr(cfg)}
     ${d.join}
     WHERE ${w.sql}${dim === 'machine' ? ' AND mm.listed = 1' : ''}
     GROUP BY ${d.id}, ${d.code}${d.byClass ? ', xc.id' : ''}
     ORDER BY net_wl DESC`,
    w.params,
  );
  return rows.map((r) => ({
    id: r.id === null ? null : Number(r.id),
    code: String(r.code),
    label: String(r.label),
    orders: Number(r.orders),
    sums: sumsFromRow(r),
    ...(d.byClass ? { classId: r.class_id === null || r.class_id === undefined ? null : Number(r.class_id), classCode: r.class_code === null || r.class_code === undefined ? null : String(r.class_code) } : {}),
  }));
}

export interface OrderLoss {
  orderId: number;
  orderNumber: string;
  programId: number;
  program: string;
  machine: string;
  date: string;
  net: number;
}

/** Net Workloss per order (one row per order) for recurrence and concentration analysis. */
export async function orderLosses(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<OrderLoss[]> {
  const w = orderWhere(f, cfg);
  const rows = await db.select<Record<string, unknown>>(
    `SELECT po.id, po.order_number, po.program_id, p.code AS program, mm.code AS machine, po.production_date, SUM(wr.net_workloss) AS net
     FROM ${worklossFrom(cfg)}
     JOIN programs p ON p.id = po.program_id
     JOIN machines mm ON mm.id = ${machineExpr(cfg)}
     WHERE ${w.sql}
     GROUP BY po.id`,
    w.params,
  );
  return rows.map((r) => ({
    orderId: Number(r.id),
    orderNumber: String(r.order_number),
    programId: Number(r.program_id),
    program: String(r.program),
    machine: String(r.machine),
    date: String(r.production_date),
    net: Number(r.net ?? 0),
  }));
}

export interface HeatCell {
  row: string;
  rowId: number;
  col: string;
  sums: WorklossSums;
}

/** Machine × day sums for heatmaps. */
export async function machineDaySums(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<HeatCell[]> {
  const w = orderWhere(f, cfg);
  const rows = await db.select<Record<string, unknown>>(
    `SELECT mm.id AS row_id, mm.code AS row_label, po.production_date AS col, ${sumColumns(cfg)}
     FROM ${worklossFrom(cfg)} JOIN machines mm ON mm.id = ${machineExpr(cfg)}
     WHERE ${w.sql} AND mm.listed = 1 GROUP BY mm.id, po.production_date`,
    w.params,
  );
  return rows.map((r) => ({ row: String(r.row_label), rowId: Number(r.row_id), col: String(r.col), sums: sumsFromRow(r) }));
}

/** Program × week (Monday) sums for heatmaps. */
export async function programWeekSums(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<HeatCell[]> {
  const w = orderWhere(f, cfg);
  const rows = await db.select<Record<string, unknown>>(
    `SELECT p.id AS row_id, p.code AS row_label,
            date(po.production_date, '-' || ((CAST(strftime('%w', po.production_date) AS INTEGER) + 6) % 7) || ' days') AS col,
            ${sumColumns(cfg)}
     FROM ${worklossFrom(cfg)} JOIN programs p ON p.id = po.program_id
     WHERE ${w.sql} GROUP BY p.id, col`,
    w.params,
  );
  return rows.map((r) => ({ row: String(r.row_label), rowId: Number(r.row_id), col: String(r.col), sums: sumsFromRow(r) }));
}

/** Defect cost by defect, plus the unexplained cost as a virtual row (never stored) when Unexplained is counted. */
export async function defectPareto(
  db: DbAdapter,
  f: WorklossFilter,
  cfg: CalcConfig,
): Promise<{ id: number | null; code: string; cost: number; quantity: number; orders: number }[]> {
  const [defects, totals] = await Promise.all([topDefects(db, f, cfg, 500), periodSums(db, f, cfg)]);
  const rows: { id: number | null; code: string; cost: number; quantity: number; orders: number }[] = defects.map((d) => ({
    id: d.defectId,
    code: d.code,
    cost: d.cost,
    quantity: d.quantity,
    orders: d.orders,
  }));
  // The unexplained cost belongs to the Unexplained category: listed only when that category is counted.
  if (totals.unexplainedCost !== 0 && cfg.rankingCategories.includes('unexplained')) rows.push({ id: null, code: 'UNEXPLAINED', cost: totals.unexplainedCost, quantity: 0, orders: 0 });
  return rows.sort((a, b) => b.cost - a.cost);
}

/** Net Workloss per day for the given programs, for micro bar charts. */
export async function programDailyNet(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig, programIds: number[]): Promise<Map<number, Map<string, number>>> {
  const out = new Map<number, Map<string, number>>();
  if (!programIds.length) return out;
  const w = orderWhere({ ...f, programIds }, cfg);
  const rows = await db.select<{ id: number; day: string; net: number }>(
    `SELECT po.program_id AS id, po.production_date AS day, SUM(wr.net_workloss) AS net
     FROM ${worklossFrom(cfg)} WHERE ${w.sql} GROUP BY po.program_id, po.production_date`,
    w.params,
  );
  for (const r of rows) {
    const m = out.get(Number(r.id)) ?? new Map<string, number>();
    m.set(r.day, Number(r.net));
    out.set(Number(r.id), m);
  }
  return out;
}

/**
 * Workloss classes of each program's orders in the filter, most frequent first (a program normally runs in one
 * class; a second one is shown when its orders were classified differently).
 */
export async function programClassMap(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<Map<number, string[]>> {
  const w = orderWhere(f, cfg);
  const rows = await db.select<{ id: number; cls: string | null; n: number }>(
    `SELECT po.program_id AS id, cl.code AS cls, COUNT(*) AS n
     FROM production_orders po ${orderJoins(cfg)}
     LEFT JOIN workloss_classes cl ON cl.id = po.class_id
     WHERE ${w.sql}
     GROUP BY po.program_id, cl.code
     ORDER BY n DESC`,
    w.params,
  );
  const out = new Map<number, string[]>();
  for (const r of rows) {
    if (r.cls === null) continue;
    const list = out.get(Number(r.id)) ?? [];
    list.push(String(r.cls));
    out.set(Number(r.id), list);
  }
  return out;
}

/**
 * Machines of a program's orders, most orders first, with the same machine attribution as the filters
 * (Settings > Calculation rules > Attribute to upstream). Hidden machines (UNKNOWN) are left out.
 */
export async function programMachineMap(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<Map<number, string[]>> {
  const w = orderWhere(f, cfg);
  const rows = await db.select<{ id: number; code: string | null; n: number }>(
    `SELECT po.program_id AS id, mm.code AS code, COUNT(DISTINCT po.id) AS n
     FROM production_orders po ${orderJoins(cfg)}
     JOIN machines mm ON mm.id = ${machineExpr(cfg)}
     WHERE ${w.sql} AND mm.listed = 1
     GROUP BY po.program_id, mm.code
     ORDER BY n DESC, mm.code`,
    w.params,
  );
  const out = new Map<number, string[]>();
  for (const r of rows) {
    if (r.code === null || r.id === null) continue;
    const list = out.get(Number(r.id)) ?? [];
    list.push(String(r.code));
    out.set(Number(r.id), list);
  }
  return out;
}

/** Operational cost of included defects per heatmap cell. Never changes official Net Workloss. */
export async function includedDefectHeatCosts(db:DbAdapter,f:WorklossFilter,cfg:CalcConfig,mode:'machine_day'|'program_week') {
  const w=orderWhere(f,cfg), ex=defectScopeClause(cfg);
  const row=mode==='machine_day'?'mm.id':'po.program_id';
  const col=mode==='machine_day'?'po.production_date':"date(po.production_date, '-' || ((CAST(strftime('%w', po.production_date) AS INTEGER) + 6) % 7) || ' days')";
  const rows=await db.select<{row_id:number;col:string;cost:number}>(`SELECT ${row} AS row_id, ${col} AS col, SUM(dr.cost) AS cost FROM defect_records dr JOIN production_orders po ON po.id=dr.production_order_id JOIN defects d ON d.id=dr.defect_id ${orderJoins(cfg)} JOIN machines mm ON mm.id=${machineExpr(cfg)} WHERE ${w.sql} AND ${ex.sql}${mode==='machine_day'?' AND mm.listed=1':''} GROUP BY ${row}, ${col}`,[...w.params,...ex.params]);
  return new Map(rows.map(r=>[`${r.row_id}|${r.col}`,Number(r.cost??0)]));
}
