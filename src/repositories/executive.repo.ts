/**
 * Queries of the Executive Summary. They return sums and rows only; every rule (recurrence, trends, verdicts) is
 * applied in src/services/executive.service.ts.
 */
import type { DbAdapter } from '@/database/adapter';
import { sumsFromRow, type WorklossSums } from '@/services/calc/engine';
import type { WorklossFilter } from '@/types/filters';
import { CATEGORY_LABEL, type DefectCategory } from '@/services/calc/defect-categories';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { defectCategorySql, defectScopeClause, machineExpr, orderJoins, orderWhere, sumColumns, worklossFrom } from './workloss-sql';

export interface ComboDay {
  programId: number;
  program: string;
  classId: number | null;
  classCode: string;
  defectId: number;
  defect: string;
  date: string;
  cost: number;
}

/** Defect cost of the ranked categories per program, defect and production date. */
export async function defectComboDays(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<ComboDay[]> {
  const w = orderWhere(f, cfg);
  const ex = defectScopeClause(cfg);
  const rows = await db.select<Record<string, unknown>>(
    `SELECT po.program_id, p.code AS program, po.class_id, COALESCE(cl.code, 'Unclassified') AS class_code, d.id AS defect_id, d.code AS defect, po.production_date AS day, SUM(dr.cost) AS cost
     FROM defect_records dr
     JOIN production_orders po ON po.id = dr.production_order_id
     ${orderJoins(cfg)}
     JOIN programs p ON p.id = po.program_id
     LEFT JOIN workloss_classes cl ON cl.id = po.class_id
     JOIN defects d ON d.id = dr.defect_id
     WHERE ${w.sql} AND ${ex.sql}
     GROUP BY po.program_id, po.class_id, d.id, po.production_date`,
    [...w.params, ...ex.params],
  );
  return rows.map((r) => ({
    programId: Number(r.program_id),
    program: String(r.program),
    classId: r.class_id == null ? null : Number(r.class_id),
    classCode: String(r.class_code),
    defectId: Number(r.defect_id),
    defect: String(r.defect),
    date: String(r.day),
    cost: Number(r.cost ?? 0),
  }));
}

export interface ExcludedDefectCost {
  defect: string;
  /** Why it is left out: the label of its category (Non-process, Operational losses, …). */
  reason: string;
  cost: number;
  orders: number;
}

/** Cost of the defects outside the ranked categories (non-process, operational, unclassified…), by defect. */
export async function excludedDefectCosts(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<ExcludedDefectCost[]> {
  const w = orderWhere(f, cfg);
  const ex = defectScopeClause(cfg);
  const rows = await db.select<Record<string, unknown>>(
    `SELECT d.code AS defect, ${defectCategorySql('d')} AS category, SUM(dr.cost) AS cost, COUNT(DISTINCT po.id) AS orders
     FROM defect_records dr
     JOIN production_orders po ON po.id = dr.production_order_id
     ${orderJoins(cfg)}
     JOIN defects d ON d.id = dr.defect_id
     WHERE ${w.sql} AND NOT (${ex.sql})
     GROUP BY d.id ORDER BY cost DESC`,
    [...w.params, ...ex.params],
  );
  return rows.map((r) => ({
    defect: String(r.defect),
    reason: CATEGORY_LABEL[(r.category as DefectCategory) ?? 'unclassified'] ?? 'Unclassified',
    cost: Number(r.cost ?? 0),
    orders: Number(r.orders ?? 0),
  }));
}

export interface ProgramDay {
  date: string;
  orders: number;
  sums: WorklossSums;
}

/** Workloss sums of one program per production date (same filters), newest last. */
export async function programDays(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig, programId: number): Promise<ProgramDay[]> {
  const w = orderWhere({ ...f, programIds: [programId] }, cfg);
  const rows = await db.select<Record<string, unknown> & { day: string }>(
    `SELECT po.production_date AS day, COUNT(DISTINCT po.id) AS orders, ${sumColumns(cfg)}
     FROM ${worklossFrom(cfg)} WHERE ${w.sql}
     GROUP BY po.production_date ORDER BY po.production_date`,
    w.params,
  );
  return rows.map((r) => ({ date: r.day, orders: Number(r.orders ?? 0), sums: sumsFromRow(r) }));
}

export interface FocusOrder {
  orderId: number;
  orderNumber: string;
  date: string;
  /** Shift and leader from the shift schedule (order_personnel view, workbook rules). */
  shift: string | null;
  leader: string | null;
  machine: string;
  sums: WorklossSums;
  /** Cost of the selected defect on this order. */
  defectCost: number;
}

/** Orders of one program on the given production dates, with the cost of one defect on each. */
export async function focusOrders(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig, programId: number, dates: string[], defectId: number): Promise<FocusOrder[]> {
  if (!dates.length) return [];
  const w = orderWhere({ ...f, programIds: [programId] }, cfg);
  const marks = dates.map(() => '?').join(', ');
  const rows = await db.select<Record<string, unknown>>(
    `SELECT po.id, po.order_number, po.production_date AS day, person.shift AS shift, person.leader AS leader, mm.code AS machine, ${sumColumns(cfg)},
            (SELECT COALESCE(SUM(dr.cost), 0) FROM defect_records dr WHERE dr.production_order_id = po.id AND dr.defect_id = ?) AS defect_cost
     FROM ${worklossFrom(cfg)}
     JOIN machines mm ON mm.id = ${machineExpr(cfg)}
     LEFT JOIN order_personnel person ON person.id = po.id
     WHERE ${w.sql} AND po.production_date IN (${marks})
     GROUP BY po.id ORDER BY po.production_date, po.order_number`,
    [defectId, ...w.params, ...dates],
  );
  return rows.map((r) => ({
    orderId: Number(r.id),
    orderNumber: String(r.order_number),
    date: String(r.day),
    shift: r.shift === null || r.shift === undefined || r.shift === 'Unknown' ? null : String(r.shift),
    leader: (r.leader as string | null) ?? null,
    machine: String(r.machine),
    sums: sumsFromRow(r),
    defectCost: Number(r.defect_cost ?? 0),
  }));
}

export interface LinkedInvestigation {
  id: number;
  code: string;
  title: string;
  status: string;
  rootCause: string | null;
  correctiveAction: string | null;
  owner: string | null;
}

/**
 * Investigation of a program and defect: open ones first, then the latest. An investigation of the same program and
 * defect on another machine is not taken.
 */
export async function investigationFor(db: DbAdapter, programId: number, defectId: number, machineId: number | null): Promise<LinkedInvestigation | null> {
  const rows = await db.select<Record<string, unknown>>(
    `SELECT i.id, i.code, i.title, i.status, i.root_cause, i.corrective_action, o.name AS owner
     FROM investigations i LEFT JOIN owners o ON o.id = i.owner_id
     WHERE i.program_id = ? AND i.defect_id = ? AND (i.machine_id IS NULL OR ? IS NULL OR i.machine_id = ?)
     ORDER BY CASE WHEN i.status = 'closed' THEN 1 ELSE 0 END, i.detection_date DESC, i.id DESC LIMIT 1`,
    [programId, defectId, machineId, machineId],
  );
  const r = rows[0];
  if (!r) return null;
  const t = (v: unknown) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v));
  return { id: Number(r.id), code: String(r.code), title: String(r.title), status: String(r.status), rootCause: t(r.root_cause), correctiveAction: t(r.corrective_action), owner: t(r.owner) };
}
