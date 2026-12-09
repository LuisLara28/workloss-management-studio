import type { DbAdapter } from '@/database/adapter';
import type { WorklossFilter } from '@/types/filters';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { defectScopeClause, machineExpr, orderJoins, orderWhere } from './workloss-sql';

/** program_class: one group per program and Workloss class (runs of different classes are not mixed). */
export type DefectGroup = 'program' | 'program_class' | 'machine' | 'class' | 'day' | 'week';

export interface DefectGroupRow {
  groupId: number | null;
  /** Program, machine or class code, or the date (week: its Monday). */
  group: string;
  defectId: number;
  defect: string;
  cost: number;
  quantity: number;
  orders: number;
  /** Workloss class of the group (program_class only). */
  classId?: number | null;
  classCode?: string | null;
}

const WEEK = "date(po.production_date, '-' || ((CAST(strftime('%w', po.production_date) AS INTEGER) + 6) % 7) || ' days')";

function groupSql(group: DefectGroup, cfg: CalcConfig): { id: string; label: string; join: string; where: string; byClass?: boolean } {
  switch (group) {
    case 'program':
      return { id: 'p.id', label: 'p.code', join: 'JOIN programs p ON p.id = po.program_id', where: '' };
    case 'program_class':
      return { id: 'p.id', label: 'p.code', join: 'JOIN programs p ON p.id = po.program_id LEFT JOIN workloss_classes pcl ON pcl.id = po.class_id', where: '', byClass: true };
    case 'machine':
      return { id: 'mm.id', label: 'mm.code', join: `JOIN machines mm ON mm.id = ${machineExpr(cfg)}`, where: ' AND mm.listed = 1' };
    case 'class':
      return { id: 'cl.id', label: "IFNULL(cl.code, 'Unclassified')", join: 'LEFT JOIN workloss_classes cl ON cl.id = po.class_id', where: '' };
    case 'day':
      return { id: 'NULL', label: 'po.production_date', join: '', where: '' };
    case 'week':
      return { id: 'NULL', label: WEEK, join: '', where: '' };
  }
}

/**
 * Defect cost by group and defect, with the same filters and defect categories as every defect figure (the ranked
 * categories of the rules, or those picked in the view). Dates are production dates of the orders, as everywhere else.
 */
export async function defectCostBy(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig, group: DefectGroup): Promise<DefectGroupRow[]> {
  const w = orderWhere(f, cfg);
  const ex = defectScopeClause(cfg);
  const g = groupSql(group, cfg);
  const rows = await db.select<Record<string, unknown>>(
    `SELECT ${g.id} AS gid, ${g.label} AS glabel,${g.byClass ? ' pcl.id AS cid, pcl.code AS ccode,' : ''} d.id AS defect_id, d.code AS defect, SUM(dr.cost) AS cost, SUM(dr.quantity) AS qty,
            COUNT(DISTINCT po.id) AS orders
     FROM defect_records dr
     JOIN production_orders po ON po.id = dr.production_order_id
     ${orderJoins(cfg)}
     JOIN defects d ON d.id = dr.defect_id
     ${g.join}
     WHERE ${w.sql} AND ${ex.sql}${g.where}
     GROUP BY ${g.id === 'NULL' ? 'glabel' : g.id},${g.byClass ? ' pcl.id,' : ''} d.id`,
    [...w.params, ...ex.params],
  );
  return rows.map((r) => ({
    groupId: r.gid === null || r.gid === undefined ? null : Number(r.gid),
    group: String(r.glabel),
    defectId: Number(r.defect_id),
    defect: String(r.defect),
    cost: Number(r.cost ?? 0),
    quantity: Number(r.qty ?? 0),
    orders: Number(r.orders ?? 0),
    ...(g.byClass ? { classId: r.cid === null || r.cid === undefined ? null : Number(r.cid), classCode: r.ccode === null || r.ccode === undefined ? null : String(r.ccode) } : {}),
  }));
}

/** Defects of one order in the ranked categories, largest cost first. */
export async function orderDefects(db: DbAdapter, orderId: number, cfg: CalcConfig): Promise<{ defectId: number; code: string; cost: number; quantity: number }[]> {
  const ex = defectScopeClause(cfg);
  const rows = await db.select<{ defect_id: number; code: string; cost: number; qty: number }>(
    `SELECT d.id AS defect_id, d.code, SUM(dr.cost) AS cost, SUM(dr.quantity) AS qty
     FROM defect_records dr JOIN defects d ON d.id = dr.defect_id
     WHERE dr.production_order_id = ? AND ${ex.sql}
     GROUP BY d.id ORDER BY cost DESC`,
    [orderId, ...ex.params],
  );
  return rows.map((r) => ({ defectId: Number(r.defect_id), code: r.code, cost: Number(r.cost ?? 0), quantity: Number(r.qty ?? 0) }));
}
