import type { DbAdapter, SqlValue } from '@/database/adapter';
import { FLAME_MACHINES, INSPECTION_MACHINES, type SourceId } from '@/services/productivity/contracts';

/**
 * Aggregates over the active productivity facts. Each fact is aggregated on its own, at its own grain; anything
 * shared (setup documents, programs) filters through EXISTS on distinct keys, so no metric is ever multiplied by a
 * join. Sums skip missing values (NULL), never treat them as 0, and the counts of what was missing come with them.
 */

export interface ProdFilter {
  /** Inclusive dates on each fact's own date column (OEE RunDate, events StartDate, inspection Run Date, rolls MfgDate). */
  from?: string;
  to?: string;
  /** Snapshot months (YYYY-MM). Setup has no row date, so only this filter narrows it in time. */
  periodKeys?: string[];
  machines?: string[];
  orders?: string[];
  items?: string[];
  /** Setup documents (normalized); a fact row qualifies when its order/item has one of them in the same month. */
  setupDocs?: string[];
  /** Programs from the roll records; a fact row qualifies when its order/item was produced under one of them. */
  programs?: string[];
}

const VIEW: Record<SourceId, { view: string; date: string | null; item: string; machine: string | null }> = {
  oee: { view: 'prod_v_oee', date: 'run_date', item: 'stock_item', machine: 'machine' },
  events: { view: 'prod_v_events', date: 'start_date', item: 'item', machine: 'machine' },
  inspection: { view: 'prod_v_inspection', date: 'run_date', item: 'item', machine: 'machine' },
  rolls: { view: 'prod_v_rolls', date: 'mfg_date', item: 'stock_item', machine: 'machine' },
  setup: { view: 'prod_v_setup', date: null, item: 'stock_item', machine: null },
};
const list = (values: readonly string[]) => values.map(() => '?').join(', ');

export function whereFor(source: SourceId, f: ProdFilter, alias = 'f'): { sql: string; params: SqlValue[] } {
  const v = VIEW[source];
  const parts: string[] = ['1 = 1'];
  const params: SqlValue[] = [];
  if (v.date && f.from) { parts.push(`${alias}.${v.date} >= ?`); params.push(f.from); }
  if (v.date && f.to) { parts.push(`${alias}.${v.date} <= ?`); params.push(f.to); }
  if (f.periodKeys?.length) { parts.push(`${alias}.period_key IN (${list(f.periodKeys)})`); params.push(...f.periodKeys); }
  if (f.machines?.length) {
    if (!v.machine) parts.push('0 = 1');
    else { parts.push(`${alias}.${v.machine} IN (${list(f.machines)})`); params.push(...f.machines); }
  }
  if (f.orders?.length) { parts.push(`${alias}.order_num IN (${list(f.orders)})`); params.push(...f.orders); }
  if (f.items?.length) { parts.push(`${alias}.${v.item} IN (${list(f.items)})`); params.push(...f.items); }
  if (f.setupDocs?.length) {
    parts.push(`EXISTS (SELECT 1 FROM prod_v_bridge_order_setup b WHERE b.order_num = ${alias}.order_num AND b.stock_item = COALESCE(${alias}.${v.item}, '') AND b.period_key = ${alias}.period_key AND b.setup_doc_norm IN (${list(f.setupDocs)}))`);
    params.push(...f.setupDocs);
  }
  if (f.programs?.length) {
    parts.push(`EXISTS (SELECT 1 FROM prod_v_rolls r WHERE r.order_num = ${alias}.order_num AND r.stock_item IS ${alias}.${v.item} AND r.program IN (${list(f.programs)}))`);
    params.push(...f.programs);
  }
  return { sql: parts.join(' AND '), params };
}

const FLAME = list(FLAME_MACHINES);
const INSPECTION = list(INSPECTION_MACHINES);

export type OeeGroup = 'all' | 'machine' | 'period' | 'machine_period';
export interface OeeSumsRow {
  machine: string | null;
  period_key: string | null;
  rows: number;
  R: number | null; nR: number; D: number | null; nD: number; B: number | null; nB: number;
  Q: number | null; nQ: number; S: number | null; nS: number; F: number | null; nF: number;
  nonpositive_run: number; performance_over: number; quality_over: number; oee_over: number;
}
/** Flame OEE components summed over SLF01/SLF02 rows of the filter, grouped as asked. */
export async function flameOeeSums(db: DbAdapter, f: ProdFilter, group: OeeGroup): Promise<OeeSumsRow[]> {
  const w = whereFor('oee', f);
  const keys: string[] = { all: [], machine: ['machine'], period: ['period_key'], machine_period: ['machine', 'period_key'] }[group];
  const sel = `${keys.includes('machine') ? 'f.machine' : 'NULL'} AS machine, ${keys.includes('period_key') ? 'f.period_key' : 'NULL'} AS period_key`;
  return db.select<OeeSumsRow>(`
    SELECT ${sel}, COUNT(*) AS rows,
      SUM(run_hours) AS R, COUNT(run_hours) AS nR, SUM(down_hours) AS D, COUNT(down_hours) AS nD, SUM(break_hours) AS B, COUNT(break_hours) AS nB,
      SUM(qty_run) AS Q, COUNT(qty_run) AS nQ, SUM(std_hours) AS S, COUNT(std_hours) AS nS, SUM(fq_run) AS F, COUNT(fq_run) AS nF,
      SUM(CASE WHEN run_hours <= 0 THEN 1 ELSE 0 END) AS nonpositive_run,
      SUM(CASE WHEN run_hours > 0 AND std_hours IS NOT NULL AND std_hours > run_hours THEN 1 ELSE 0 END) AS performance_over,
      SUM(CASE WHEN qty_run > 0 AND fq_run IS NOT NULL AND fq_run > qty_run THEN 1 ELSE 0 END) AS quality_over,
      SUM(CASE WHEN run_hours > 0 AND qty_run > 0 AND std_hours IS NOT NULL AND fq_run IS NOT NULL AND run_hours + down_hours - break_hours > 0
               AND (run_hours / (run_hours + down_hours - break_hours)) * (std_hours / run_hours) * (fq_run / qty_run) > 1 THEN 1 ELSE 0 END) AS oee_over
    FROM prod_v_oee f WHERE f.machine IN (${FLAME}) AND ${w.sql}
    ${keys.length ? `GROUP BY ${keys.map((k) => `f.${k}`).join(', ')} ORDER BY ${keys.map((k) => `f.${k}`).join(', ')}` : ''}`, [...FLAME_MACHINES, ...w.params]);
}

export interface EventSumRow {
  machine: string;
  period_key: string;
  status: string | null;
  reason: string | null;
  events: number;
  hours: number | null;
  with_hours: number;
  over_24h: number;
  crossing: number;
}
export async function eventSums(db: DbAdapter, f: ProdFilter): Promise<EventSumRow[]> {
  const w = whereFor('events', f);
  return db.select<EventSumRow>(`
    SELECT f.machine, f.period_key, f.status, f.downtime_reason AS reason, COUNT(*) AS events, SUM(f.elapsed_hours) AS hours, COUNT(f.elapsed_hours) AS with_hours,
      SUM(CASE WHEN f.elapsed_hours > 24 THEN 1 ELSE 0 END) AS over_24h, SUM(f.crosses_midnight) AS crossing
    FROM prod_v_events f WHERE ${w.sql}
    GROUP BY f.machine, f.period_key, f.status, f.downtime_reason ORDER BY f.machine, f.period_key, f.status, f.downtime_reason`, w.params);
}

export interface RunCompareRow {
  machine: string;
  order_num: string;
  date: string;
  period_key: string;
  oee_run: number | null;
  events_run: number | null;
  in_oee: number;
  in_events: number;
}
/**
 * OEE RunHours against the Running time of the event log, at machine / order / date (each side summed on its own
 * first, then joined). Events are attributed to their StartDate, as the OEE export does.
 */
export async function runHoursByKey(db: DbAdapter, f: ProdFilter): Promise<RunCompareRow[]> {
  const wo = whereFor('oee', f, 'o');
  const we = whereFor('events', f, 'e');
  return db.select<RunCompareRow>(`
    WITH o AS (SELECT machine, order_num, run_date AS date, period_key, SUM(run_hours) AS run FROM prod_v_oee o WHERE machine IN (${FLAME}) AND ${wo.sql} GROUP BY 1, 2, 3, 4),
         e AS (SELECT machine, order_num, start_date AS date, period_key, SUM(elapsed_hours) AS run FROM prod_v_events e WHERE machine IN (${FLAME}) AND status = 'Running' AND ${we.sql} GROUP BY 1, 2, 3, 4),
         k AS (SELECT machine, order_num, date, period_key FROM o UNION SELECT machine, order_num, date, period_key FROM e)
    SELECT k.machine, k.order_num, k.date, k.period_key, o.run AS oee_run, e.run AS events_run,
      CASE WHEN o.machine IS NULL THEN 0 ELSE 1 END AS in_oee, CASE WHEN e.machine IS NULL THEN 0 ELSE 1 END AS in_events
    FROM k
    LEFT JOIN o ON o.machine = k.machine AND o.order_num IS k.order_num AND o.date = k.date AND o.period_key = k.period_key
    LEFT JOIN e ON e.machine = k.machine AND e.order_num IS k.order_num AND e.date = k.date AND e.period_key = k.period_key
    ORDER BY k.period_key, k.machine, k.date, k.order_num`, [...FLAME_MACHINES, ...wo.params, ...FLAME_MACHINES, ...we.params]);
}

export interface InspectionSumRow {
  machine: string | null;
  period_key: string | null;
  rows: number;
  staffed: number | null; web: number | null; tasks: number | null; logged: number | null; variance: number | null;
  downtime_logged: number | null; actual_quantity: number | null; with_quantity: number; fin_rolls: number | null;
}
export async function inspectionSums(db: DbAdapter, f: ProdFilter, byMachine: boolean): Promise<InspectionSumRow[]> {
  const w = whereFor('inspection', f);
  return db.select<InspectionSumRow>(`
    SELECT ${byMachine ? 'f.machine' : 'NULL'} AS machine, f.period_key, COUNT(*) AS rows,
      SUM(staffed_hrs) AS staffed, SUM(web_moving_hrs) AS web, SUM(tasks_at_standard_hrs) AS tasks, SUM(logged_downtime_hrs) AS logged,
      SUM(variance_hrs) AS variance, SUM(downtime_logged) AS downtime_logged, SUM(actual_quantity) AS actual_quantity, COUNT(actual_quantity) AS with_quantity,
      SUM(fin_rolls) AS fin_rolls
    FROM prod_v_inspection f WHERE f.machine IN (${INSPECTION}) AND ${w.sql}
    GROUP BY ${byMachine ? 'f.machine, ' : ''}f.period_key ORDER BY f.period_key${byMachine ? ', f.machine' : ''}`, [...INSPECTION_MACHINES, ...w.params]);
}

export interface RollUomRow {
  period_key: string;
  uom: string | null;
  rows: number;
  gross: number | null;
  net: number | null;
  ship: number | null;
  missing_conversion: number;
  distinct_rolls: number;
}
/** Inspection-machine rolls per unit of measure: unlike units are never added together. */
export async function inspectionRollsByUom(db: DbAdapter, f: ProdFilter): Promise<RollUomRow[]> {
  const w = whereFor('rolls', f);
  return db.select<RollUomRow>(`
    SELECT f.period_key, f.uom, COUNT(*) AS rows, SUM(gross_qty) AS gross, SUM(net_qty) AS net, SUM(ship_qty) AS ship,
      SUM(CASE WHEN conv_to_yards IS NULL THEN 1 ELSE 0 END) AS missing_conversion, COUNT(DISTINCT roll_id) AS distinct_rolls
    FROM prod_v_rolls f WHERE f.machine IN (${INSPECTION}) AND ${w.sql}
    GROUP BY f.period_key, f.uom ORDER BY f.period_key, f.uom`, [...INSPECTION_MACHINES, ...w.params]);
}
export async function flameRollRows(db: DbAdapter, f: ProdFilter): Promise<{ period_key: string; rows: number; zero_net: number }[]> {
  const w = whereFor('rolls', f);
  return db.select(`
    SELECT f.period_key, COUNT(*) AS rows, SUM(CASE WHEN net_qty = 0 THEN 1 ELSE 0 END) AS zero_net
    FROM prod_v_rolls f WHERE f.machine IN (${FLAME}) AND ${w.sql} GROUP BY f.period_key ORDER BY f.period_key`, [...FLAME_MACHINES, ...w.params]);
}

export interface CoverageRow {
  period_key: string;
  keys: number;
  events: number;
  inspection: number;
  rolls: number;
  setup: number;
}
/** OEE order/item keys found in each other source of the same month (order/item only: not proof of same machine or day). */
export async function oeeKeyCoverage(db: DbAdapter, f: ProdFilter): Promise<CoverageRow[]> {
  const w = whereFor('oee', f, 'o');
  return db.select<CoverageRow>(`
    WITH k AS (SELECT DISTINCT period_key, order_num, stock_item FROM prod_v_oee o WHERE ${w.sql})
    SELECT period_key, COUNT(*) AS keys,
      SUM(EXISTS (SELECT 1 FROM prod_v_events x WHERE x.period_key = k.period_key AND x.order_num = k.order_num AND x.item IS k.stock_item)) AS events,
      SUM(EXISTS (SELECT 1 FROM prod_v_inspection x WHERE x.period_key = k.period_key AND x.order_num = k.order_num AND x.item IS k.stock_item)) AS inspection,
      SUM(EXISTS (SELECT 1 FROM prod_v_rolls x WHERE x.period_key = k.period_key AND x.order_num = k.order_num AND x.stock_item IS k.stock_item)) AS rolls,
      SUM(EXISTS (SELECT 1 FROM prod_v_setup x WHERE x.period_key = k.period_key AND x.order_num = k.order_num AND x.stock_item IS k.stock_item)) AS setup
    FROM k GROUP BY period_key ORDER BY period_key`, w.params);
}

export interface SetupStatsRow {
  period_key: string;
  rows: number;
  blank_document: number;
  negative_qty: number;
  repeated_order_item_qty: number;
  order_items: number;
  order_items_with_document: number;
  order_items_blank_only: number;
  documents: number;
}
export async function setupStats(db: DbAdapter, f: ProdFilter): Promise<SetupStatsRow[]> {
  const w = whereFor('setup', f);
  return db.select<SetupStatsRow>(`
    WITH s AS (SELECT * FROM prod_v_setup f WHERE ${w.sql}),
         k AS (SELECT period_key, order_num, stock_item, MAX(setup_doc_norm IS NOT NULL) AS has_doc FROM s GROUP BY 1, 2, 3)
    SELECT p.period_key,
      (SELECT COUNT(*) FROM s WHERE s.period_key = p.period_key) AS rows,
      (SELECT COUNT(*) FROM s WHERE s.period_key = p.period_key AND setup_doc IS NULL) AS blank_document,
      (SELECT COUNT(*) FROM s WHERE s.period_key = p.period_key AND qty < 0) AS negative_qty,
      (SELECT COUNT(*) - COUNT(DISTINCT order_num || char(31) || COALESCE(stock_item, '') || char(31) || COALESCE(CAST(qty AS TEXT), '')) FROM s WHERE s.period_key = p.period_key) AS repeated_order_item_qty,
      (SELECT COUNT(*) FROM k WHERE k.period_key = p.period_key) AS order_items,
      (SELECT COUNT(*) FROM k WHERE k.period_key = p.period_key AND has_doc) AS order_items_with_document,
      (SELECT COUNT(*) FROM k WHERE k.period_key = p.period_key AND NOT has_doc) AS order_items_blank_only,
      (SELECT COUNT(DISTINCT setup_doc_norm) FROM s WHERE s.period_key = p.period_key) AS documents
    FROM (SELECT DISTINCT period_key FROM s) p ORDER BY p.period_key`, w.params);
}

export async function programMapping(db: DbAdapter): Promise<{ mapping: string; order_items: number }[]> {
  return db.select('SELECT mapping, COUNT(*) AS order_items FROM prod_dim_program GROUP BY mapping ORDER BY mapping');
}

export async function activePeriods(db: DbAdapter): Promise<string[]> {
  return (await db.select<{ period_key: string }>("SELECT DISTINCT period_key FROM prod_snapshots WHERE status = 'active' AND period_key IS NOT NULL ORDER BY period_key")).map((r) => r.period_key);
}
