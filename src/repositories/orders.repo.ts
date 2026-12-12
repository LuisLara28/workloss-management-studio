import type { DbAdapter, SqlValue } from '@/database/adapter';
import { measures, sumsFromRow, type WorklossMeasures } from '@/services/calc/engine';
import type { WorklossFilter } from '@/types/filters';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { defectCategorySql, orderJoins, orderWhere, preLamExpr, rateSql, LISTED } from './workloss-sql';
import type { DefectCategory } from '@/services/calc/defect-categories';

/**
 * Fields the Production Orders search can pick values from. Plain fields are columns of the order query; Program
 * Nameplate and PLM Code exist only in the retained Cognos rows (raw_data "Program" and "PPS - Program"), so an order
 * matches when any of its Workloss rows carries the value.
 */
export const ORDER_SEARCH_FIELDS = {
  order: { column: 'po.order_number' },
  stockItem: { column: 'po.stock_item' },
  program: { column: 'p.code' },
  flameSetup: { column: 'po.flame_setup' },
  nameplate: { raw: 'Program' },
  plm: { raw: 'PPS - Program' },
  machine: { column: 'm.code' },
  class: { column: 'c.code' },
} as const satisfies Record<string, { column: string } | { raw: string }>;
export type OrderSearchField = keyof typeof ORDER_SEARCH_FIELDS;
const rawValue = (key: string) => `TRIM(CAST(json_extract(wr.raw_data, '$."${key}"') AS TEXT))`;
function searchClause(field: OrderSearchField): string {
  const f = ORDER_SEARCH_FIELDS[field];
  return 'column' in f
    ? `${f.column} COLLATE NOCASE = ?`
    : `po.id IN (SELECT wr.production_order_id FROM workloss_records wr WHERE wr.raw_data IS NOT NULL AND json_valid(wr.raw_data) AND ${rawValue(f.raw)} = ? COLLATE NOCASE)`;
}

export interface OrderQuery extends WorklossFilter {
  searchField?: OrderSearchField;
  searchValue?: string;
  search?: string;
  personnelShift?: string;
  supervisor?: string;
  leader?: string;
  onlyWithLoss?: boolean;
  includeHiddenMachines?: boolean;
  withInvestigation?: boolean;
  defectIds?: number[];
  subprogramIds?: number[];
  sort?: { id: OrderSortKey; desc: boolean };
  limit?: number;
  offset?: number;
}

export type OrderSortKey = 'date' | 'order' | 'program' | 'machine' | 'net' | 'rate' | 'fgc' | 'produced' | 'defectCost';

export interface OrderRow {
  id: number;
  orderNumber: string;
  stockItem: string | null;
  flameSetup: string | null;
  program: string;
  programId: number;
  machine: string;
  machineName: string;
  machineId: number;
  cls: string | null;
  subprogram: string | null;
  date: string;
  shift: string | null;
  shiftDate: string | null;
  localDatetime: string | null;
  supervisor: string;
  leader: string;
  produced: number;
  rejected: number;
  m: WorklossMeasures;
  defectCost: number;
  defectRows: number;
  investigations: number;
  upstream: string | null;
  /** Machine of the upstream order (for a Bake order, the laminator that made its laminate). */
  upstreamMachine: string | null;
  downstreamCount: number;
  processStep: string;
  isDemo: boolean;
}

const SORT: Record<OrderSortKey, string> = {
  date: 'po.production_date',
  order: 'po.order_number',
  program: 'p.code',
  machine: 'm.code',
  net: 'net_wl',
  rate: 'rate_sort',
  fgc: 'fgc',
  produced: 'po.produced_qty',
  defectCost: 'defect_cost',
};

function where(q: OrderQuery, cfg: CalcConfig): { sql: string; params: SqlValue[] } {
  const w = orderWhere(q, cfg);
  const parts = [w.sql];
  if (!q.includeHiddenMachines) parts.push(LISTED);
  const params = [...w.params];
  const s = q.search?.trim();
  if (s) {
    parts.push('(po.order_number LIKE ? OR p.code LIKE ? OR IFNULL(po.stock_item, \'\') LIKE ? OR IFNULL(po.flame_setup, \'\') LIKE ? OR m.code LIKE ? OR IFNULL(c.code, \'\') LIKE ?)');
    const like = `%${s}%`;
    params.push(like, like, like, like, like, like);
  }
  if (q.searchField && q.searchValue?.trim()) {
    parts.push(searchClause(q.searchField));
    params.push(q.searchValue.trim());
  }
  if (q.personnelShift) { parts.push('person.shift = ?'); params.push(q.personnelShift); }
  if (q.supervisor?.trim()) { parts.push('person.supervisor LIKE ?'); params.push(`%${q.supervisor.trim()}%`); }
  if (q.leader?.trim()) { parts.push('person.leader LIKE ?'); params.push(`%${q.leader.trim()}%`); }
  if (q.onlyWithLoss) parts.push('IFNULL(w.net_wl, 0) > 0');
  if (q.withInvestigation) parts.push('EXISTS (SELECT 1 FROM investigation_orders io WHERE io.production_order_id = po.id)');
  if (q.defectIds?.length) {
    parts.push(`po.id IN (SELECT production_order_id FROM defect_records WHERE defect_id IN (${q.defectIds.map(() => '?').join(', ')}))`);
    params.push(...q.defectIds);
  }
  if (q.subprogramIds?.length) {
    parts.push(`po.subprogram_id IN (${q.subprogramIds.map(() => '?').join(', ')})`);
    params.push(...q.subprogramIds);
  }
  return { sql: parts.join(' AND '), params };
}

function from(cfg: CalcConfig): string {
  return `production_orders po
    LEFT JOIN order_personnel person ON person.id=po.id
    JOIN programs p ON p.id = po.program_id
    JOIN machines m ON m.id = po.machine_id
    LEFT JOIN workloss_classes c ON c.id = po.class_id
    LEFT JOIN subprograms sp ON sp.id = po.subprogram_id
    LEFT JOIN (
      SELECT wr.production_order_id,
             SUM(wr.finished_goods_cost) AS fgc, SUM(wr.net_workloss) AS net_wl,
             SUM(${preLamExpr(cfg)}) AS pre_lam, SUM(wr.unexplained_cost) AS unexplained
      FROM workloss_records wr GROUP BY wr.production_order_id
    ) w ON w.production_order_id = po.id
    ${orderJoins(cfg)}`;
}

function toRow(r: Record<string, unknown>, cfg: CalcConfig): OrderRow {
  return {
    id: Number(r.id),
    orderNumber: String(r.order_number),
    stockItem: (r.stock_item as string | null) ?? null,
    flameSetup: (r.flame_setup as string | null) ?? null,
    program: String(r.program),
    programId: Number(r.program_id),
    machine: String(r.machine),
    machineName: String(r.machine_name),
    machineId: Number(r.machine_id),
    cls: (r.cls as string | null) ?? null,
    subprogram: (r.subprogram as string | null) ?? null,
    date: String(r.production_date),
    shift: (r.personnel_shift as string | null) ?? 'Unknown',
    shiftDate: (r.personnel_date as string | null) ?? null,
    localDatetime: (r.local_datetime as string | null) ?? null,
    supervisor: String(r.supervisor ?? 'Unassigned'),
    leader: String(r.leader ?? 'Unassigned'),
    produced: Number(r.produced_qty ?? 0),
    rejected: Number(r.rejected_qty ?? 0),
    m: measures(sumsFromRow(r), cfg),
    defectCost: Number(r.defect_cost ?? 0),
    defectRows: Number(r.defect_rows ?? 0),
    investigations: Number(r.investigations ?? 0),
    upstream: (r.upstream as string | null) ?? null,
    upstreamMachine: (r.upstream_machine as string | null) ?? null,
    downstreamCount: Number(r.downstream_count ?? 0),
    processStep: String(r.process_step),
    isDemo: Number(r.is_demo) === 1,
  };
}

/** Distinct values in the same scope as Production Orders, before applying the category selection. */
export async function listOrderSearchValues(db: DbAdapter, q: OrderQuery, cfg: CalcConfig, field: OrderSearchField): Promise<string[]> {
  const w = where({ ...q, search: undefined, searchField: undefined, searchValue: undefined }, cfg);
  const f = ORDER_SEARCH_FIELDS[field];
  if ('raw' in f) {
    const rows = await db.select<{ value: string }>(
      `SELECT DISTINCT ${rawValue(f.raw)} AS value FROM workloss_records wr
        WHERE wr.production_order_id IN (SELECT po.id FROM ${from(cfg)} WHERE ${w.sql})
          AND wr.raw_data IS NOT NULL AND json_valid(wr.raw_data) AND ${rawValue(f.raw)} <> ''
        ORDER BY value COLLATE NOCASE`,
      w.params,
    );
    return rows.map(r => String(r.value));
  }
  const col = f.column;
  const rows = await db.select<{ value: string }>(
    `SELECT DISTINCT CAST(${col} AS TEXT) AS value FROM ${from(cfg)} WHERE ${w.sql}
      AND ${col} IS NOT NULL AND trim(CAST(${col} AS TEXT)) <> '' ORDER BY value COLLATE NOCASE`,
    w.params,
  );
  return rows.map(r => String(r.value));
}

export async function listOrders(
  db: DbAdapter,
  q: OrderQuery,
  cfg: CalcConfig,
): Promise<{ rows: OrderRow[]; total: number; totals: WorklossMeasures }> {
  const w = where(q, cfg);
  const sort = q.sort ?? { id: 'date', desc: true };
  const rows = await db.select<Record<string, unknown>>(
    `SELECT po.id, po.order_number, po.stock_item, po.flame_setup, po.program_id, po.machine_id, po.production_date, person.shift AS personnel_shift, person.shift_date AS personnel_date, person.leon AS local_datetime, person.supervisor, person.leader, po.produced_qty,
            po.rejected_qty, po.process_step, po.is_demo, p.code AS program, m.code AS machine, m.name AS machine_name,
            c.code AS cls, sp.code AS subprogram,
            IFNULL(w.fgc, 0) AS fgc, IFNULL(w.net_wl, 0) AS net_wl, IFNULL(w.pre_lam, 0) AS pre_lam, IFNULL(w.unexplained, 0) AS unexplained,
            ${rateSql(cfg, 'IFNULL(w.fgc, 0)', 'IFNULL(w.pre_lam, 0)', 'IFNULL(w.net_wl, 0)')} AS rate_sort,
            -- Per order through the covering index, instead of aggregating every defect row of the database.
            (SELECT IFNULL(SUM(dr.cost), 0) FROM defect_records dr WHERE dr.production_order_id = po.id) AS defect_cost,
            (SELECT COUNT(*) FROM defect_records dr WHERE dr.production_order_id = po.id) AS defect_rows,
            (SELECT COUNT(*) FROM investigation_orders io WHERE io.production_order_id = po.id) AS investigations,
            (SELECT u.order_number FROM order_links l JOIN production_orders u ON u.id = l.upstream_order_id WHERE l.downstream_order_id = po.id) AS upstream,
            (SELECT um.code FROM order_links l JOIN production_orders u ON u.id = l.upstream_order_id JOIN machines um ON um.id = u.machine_id
              WHERE l.downstream_order_id = po.id) AS upstream_machine,
            (SELECT COUNT(*) FROM order_links l WHERE l.upstream_order_id = po.id) AS downstream_count
     FROM ${from(cfg)}
     WHERE ${w.sql}
     ORDER BY ${SORT[sort.id]} ${sort.desc ? 'DESC' : 'ASC'} NULLS LAST, po.id DESC
     LIMIT ? OFFSET ?`,
    [...w.params, q.limit ?? 100, q.offset ?? 0],
  );
  const agg = await db.select<Record<string, unknown>>(
    `SELECT COUNT(*) AS n, SUM(IFNULL(w.fgc, 0)) AS fgc, SUM(IFNULL(w.net_wl, 0)) AS net_wl, SUM(IFNULL(w.pre_lam, 0)) AS pre_lam,
            SUM(IFNULL(w.unexplained, 0)) AS unexplained
     FROM ${from(cfg)} WHERE ${w.sql}`,
    w.params,
  );
  return { rows: rows.map((r) => toRow(r, cfg)), total: Number(agg[0]?.n ?? 0), totals: measures(sumsFromRow(agg[0] ?? {}), cfg) };
}

export interface OrderDetail {
  order: OrderRow & { classId: number | null; flameSetup: string | null; runDatetime: string | null; latestReportDate: string | null; importFile: string | null; importBatchId: number | null };
  components: { id: number; component: string; m: WorklossMeasures; unexplainedQty: number; reportDate: string | null; rowNumber: number | null }[];
  defects: { id: number; defectId: number; code: string; category: DefectCategory; date: string | null; quantity: number; cost: number; rollId: string | null }[];
  links: { direction: 'upstream' | 'downstream'; id: number; orderNumber: string; machine: string; date: string; net: number }[];
  investigations: { id: number; code: string; title: string; status: string }[];
}

export async function getOrderDetail(db: DbAdapter, id: number, cfg: CalcConfig): Promise<OrderDetail | null> {
  const rows = await db.select<Record<string, unknown>>(
    `SELECT po.*, person.shift AS personnel_shift, person.shift_date AS personnel_date, person.leon AS local_datetime, person.supervisor, person.leader, p.code AS program, m.code AS machine, m.name AS machine_name, c.code AS cls, sp.code AS subprogram,
            IFNULL(w.fgc, 0) AS fgc, IFNULL(w.net_wl, 0) AS net_wl, IFNULL(w.pre_lam, 0) AS pre_lam, IFNULL(w.unexplained, 0) AS unexplained,
            -- Per order through the covering index, instead of aggregating every defect row of the database.
            (SELECT IFNULL(SUM(dr.cost), 0) FROM defect_records dr WHERE dr.production_order_id = po.id) AS defect_cost,
            (SELECT COUNT(*) FROM defect_records dr WHERE dr.production_order_id = po.id) AS defect_rows, b.file_name AS import_file,
            (SELECT COUNT(*) FROM investigation_orders io WHERE io.production_order_id = po.id) AS investigations,
            (SELECT u.order_number FROM order_links l JOIN production_orders u ON u.id = l.upstream_order_id WHERE l.downstream_order_id = po.id) AS upstream,
            (SELECT um.code FROM order_links l JOIN production_orders u ON u.id = l.upstream_order_id JOIN machines um ON um.id = u.machine_id
              WHERE l.downstream_order_id = po.id) AS upstream_machine,
            (SELECT COUNT(*) FROM order_links l WHERE l.upstream_order_id = po.id) AS downstream_count
     FROM ${from({ ...cfg, attributeConsecutiveToUpstream: false })}
     LEFT JOIN import_batches b ON b.id = po.import_batch_id
     WHERE po.id = ?`,
    [id],
  );
  const r = rows[0];
  if (!r) return null;
  const [components, defects, links, investigations] = await Promise.all([
    db.select<Record<string, unknown>>(
      `SELECT wr.id, wr.component, wr.finished_goods_cost AS fgc, wr.net_workloss AS net_wl, ${preLamExpr(cfg)} AS pre_lam,
              wr.unexplained_cost AS unexplained, wr.unexplained_qty, wr.report_date, wr.source_row_number
       FROM workloss_records wr WHERE wr.production_order_id = ? ORDER BY wr.net_workloss DESC`,
      [id],
    ),
    db.select<Record<string, unknown>>(
      `SELECT dr.id, dr.defect_id, d.code, ${defectCategorySql('d')} AS category, dr.defect_date, dr.quantity, dr.cost, dr.roll_id
       FROM defect_records dr JOIN defects d ON d.id = dr.defect_id WHERE dr.production_order_id = ? ORDER BY dr.cost DESC`,
      [id],
    ),
    db.select<Record<string, unknown>>(
      `SELECT 'upstream' AS direction, u.id, u.order_number, m.code AS machine, u.production_date,
              (SELECT IFNULL(SUM(net_workloss), 0) FROM workloss_records WHERE production_order_id = u.id) AS net
       FROM order_links l JOIN production_orders u ON u.id = l.upstream_order_id JOIN machines m ON m.id = u.machine_id
       WHERE l.downstream_order_id = ?
       UNION ALL
       SELECT 'downstream', dn.id, dn.order_number, m.code, dn.production_date,
              (SELECT IFNULL(SUM(net_workloss), 0) FROM workloss_records WHERE production_order_id = dn.id)
       FROM order_links l JOIN production_orders dn ON dn.id = l.downstream_order_id JOIN machines m ON m.id = dn.machine_id
       WHERE l.upstream_order_id = ?`,
      [id, id],
    ),
    db.select<Record<string, unknown>>(
      `SELECT i.id, i.code, i.title, i.status FROM investigation_orders io JOIN investigations i ON i.id = io.investigation_id
       WHERE io.production_order_id = ? ORDER BY i.id DESC`,
      [id],
    ),
  ]);
  return {
    order: {
      ...toRow(r, cfg),
      classId: r.class_id === null ? null : Number(r.class_id),
      flameSetup: (r.flame_setup as string | null) ?? null,
      runDatetime: (r.run_datetime as string | null) ?? null,
      latestReportDate: (r.latest_report_date as string | null) ?? null,
      importFile: (r.import_file as string | null) ?? null,
      importBatchId: r.import_batch_id === null ? null : Number(r.import_batch_id),
    },
    components: components.map((c) => ({
      id: Number(c.id),
      component: String(c.component) || '(none)',
      m: measures(sumsFromRow(c), cfg),
      unexplainedQty: Number(c.unexplained_qty ?? 0),
      reportDate: (c.report_date as string | null) ?? null,
      rowNumber: c.source_row_number === null ? null : Number(c.source_row_number),
    })),
    defects: defects.map((d) => ({
      id: Number(d.id),
      defectId: Number(d.defect_id),
      code: String(d.code),
      category: (d.category as DefectCategory) ?? 'unclassified',
      date: (d.defect_date as string | null) ?? null,
      quantity: Number(d.quantity ?? 0),
      cost: Number(d.cost ?? 0),
      rollId: (d.roll_id as string | null) ?? null,
    })),
    links: links.map((l) => ({
      direction: l.direction as 'upstream' | 'downstream',
      id: Number(l.id),
      orderNumber: String(l.order_number),
      machine: String(l.machine),
      date: String(l.production_date),
      net: Number(l.net ?? 0),
    })),
    investigations: investigations.map((i) => ({ id: Number(i.id), code: String(i.code), title: String(i.title), status: String(i.status) })),
  };
}
