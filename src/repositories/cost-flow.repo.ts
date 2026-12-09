import type { DbAdapter } from '@/database/adapter';
import type { WorklossFilter } from '@/types/filters';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { CATEGORY_LABEL, type DefectCategory } from '@/services/calc/defect-categories';
import { defectCategorySql, machineExpr, orderJoins, orderWhere } from './workloss-sql';

export interface CostFlowRow {
  machine: string;
  program: string;
  class: string;
  /** Label of the defect category (Process-related, Non-process, …): a level of the flow. */
  category: string;
  categoryKey: DefectCategory;
  defect: string;
  positive: number;
  negative: number;
}

/**
 * Defect-record grain, never joined to workloss_records (which may contain multiple components). Every category is
 * returned; the view keeps the categories picked in its filter.
 */
export async function loadCostFlow(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<CostFlowRow[]> {
  const w = orderWhere(f, cfg);
  const rows = await db.select<Omit<CostFlowRow, 'category'>>(`SELECT COALESCE(m.code, 'Unassigned') AS machine,
      COALESCE(p.code, 'Unassigned') AS program, COALESCE(cl.code, 'Unclassified') AS class,
      ${defectCategorySql('d')} AS categoryKey,
      d.code AS defect,
      SUM(CASE WHEN dr.cost > 0 THEN dr.cost ELSE 0 END) AS positive,
      SUM(CASE WHEN dr.cost < 0 THEN dr.cost ELSE 0 END) AS negative
    FROM defect_records dr JOIN production_orders po ON po.id = dr.production_order_id
    ${orderJoins(cfg)}
    JOIN defects d ON d.id = dr.defect_id
    LEFT JOIN machines m ON m.id = ${machineExpr(cfg)}
    LEFT JOIN programs p ON p.id = po.program_id
    LEFT JOIN workloss_classes cl ON cl.id = po.class_id
    WHERE ${w.sql}
    GROUP BY 1, 2, 3, d.id`, w.params);
  return rows.map((r) => ({ ...r, category: CATEGORY_LABEL[r.categoryKey] ?? CATEGORY_LABEL.unclassified }));
}
