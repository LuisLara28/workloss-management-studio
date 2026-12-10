/**
 * SQL fragments shared by every Workloss query. They only produce sums; rates and every other
 * derived measure are computed by the calc engine (src/services/calc/engine.ts).
 */
import type { SqlValue } from '@/database/adapter';
import type { CalcConfig } from '@/validators/calc-config.schema';
import type { WorklossFilter } from '@/types/filters';
import { CATEGORY_TEXT, DEFECT_CATEGORIES } from '@/services/calc/defect-categories';

export function preLamExpr(cfg: CalcConfig): string {
  return cfg.preLamAdjustment === 'none'
    ? 'wr.pre_lam_alloc'
    : 'CASE WHEN wr.pre_lam_alloc = 0 THEN 0 ELSE wr.pre_lam_alloc - wr.net_workloss END';
}

/** Standard sum columns: fgc, net_wl, pre_lam, unexplained (read with sumsFromRow). */
export function sumColumns(cfg: CalcConfig): string {
  return [
    'COALESCE(SUM(wr.finished_goods_cost), 0) AS fgc',
    'COALESCE(SUM(wr.net_workloss), 0) AS net_wl',
    `COALESCE(SUM(${preLamExpr(cfg)}), 0) AS pre_lam`,
    'COALESCE(SUM(wr.unexplained_cost), 0) AS unexplained',
  ].join(',\n  ');
}

/** Machine used for grouping and filtering; Bake loss can be attributed to its upstream flame order. */
export function machineExpr(cfg: CalcConfig): string {
  return cfg.attributeConsecutiveToUpstream ? 'COALESCE(up.machine_id, po.machine_id)' : 'po.machine_id';
}

export function orderJoins(cfg: CalcConfig): string {
  return cfg.attributeConsecutiveToUpstream
    ? `LEFT JOIN order_links ol ON ol.downstream_order_id = po.id
       LEFT JOIN production_orders up ON up.id = ol.upstream_order_id`
    : '';
}

const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');

export interface SqlPart {
  sql: string;
  params: SqlValue[];
}

/** Orders of machines not counted (Settings > Master data) are left out of every figure. */
export const IN_ANALYSIS = '(po.machine_id IN (SELECT id FROM machines WHERE in_analysis = 1) AND po.source_missing_on IS NULL)';

/**
 * Orders of machines hidden from lists (UNKNOWN by default: orders without a machine, mostly not produced) are left
 * out of order lists, order counts and machine breakdowns. Their amounts still count in totals, as in Cognos.
 */
export const LISTED = 'po.machine_id IN (SELECT id FROM machines WHERE listed = 1)';

/** WHERE clause on production_orders (alias po) for the global filters. */
export function orderWhere(f: WorklossFilter, cfg: CalcConfig): SqlPart {
  const parts = ['po.production_date BETWEEN ? AND ?', IN_ANALYSIS];
  const params: SqlValue[] = [f.from, f.to];
  if (f.through) {
    parts.push('po.production_date <= ?');
    params.push(f.through);
  }
  if (f.machineIds.length) {
    parts.push(`${machineExpr(cfg)} IN (${marks(f.machineIds.length)})`);
    params.push(...f.machineIds);
  }
  if (f.programIds.length) {
    parts.push(`po.program_id IN (${marks(f.programIds.length)})`);
    params.push(...f.programIds);
  }
  if (f.classIds.length) {
    parts.push(`po.class_id IN (${marks(f.classIds.length)})`);
    params.push(...f.classIds);
  }
  if (f.classIdExact !== undefined) {
    if (f.classIdExact === null) parts.push('po.class_id IS NULL');
    else { parts.push('po.class_id = ?'); params.push(f.classIdExact); }
  }
  // Shift, supervisor and leader come from the personnel view (one evaluation of it per query, however many are set).
  const person: string[] = [];
  for (const [col, values] of [['shift', f.shifts], ['supervisor', f.supervisors], ['leader', f.leaders]] as const) {
    if (!values?.length) continue;
    person.push(`op.${col} IN (${marks(values.length)})`);
    params.push(...values);
  }
  if (person.length) parts.push(`po.id IN (SELECT op.id FROM order_personnel op WHERE ${person.join(' AND ')})`);
  return { sql: parts.join(' AND '), params };
}

/** FROM clause joining orders to their cost records. */
export function worklossFrom(cfg: CalcConfig): string {
  return `production_orders po
  JOIN workloss_records wr ON wr.production_order_id = po.id
  ${orderJoins(cfg)}`;
}

/** SQL twin of defectKey() (services/calc/defect-categories.ts). */
export function defectKeySql(expr: string): string {
  let e = `replace(replace(replace(coalesce(${expr}, ''), char(9), ' '), char(10), ' '), char(13), ' ')`;
  for (let i = 0; i < 5; i++) e = `replace(${e}, '  ', ' ')`;
  return `upper(trim(${e}))`;
}

const catalogCategory = (alias: string) => {
  const t = `replace(replace(${defectKeySql(`${alias}.category`)}, '-', ' '), '_', ' ')`;
  const when = (list: string[], cat: string) => `WHEN ${t} IN (${list.map((x) => `'${x.replace(/'/g, "''")}'`).join(', ')}) THEN '${cat}'`;
  return `CASE ${when(CATEGORY_TEXT.process, 'process')} ${when(CATEGORY_TEXT.non_process, 'non_process')} ${when(CATEGORY_TEXT.operational, 'operational')} ${when(CATEGORY_TEXT.unexplained, 'unexplained')} END`;
};

/**
 * Category of a defect row (alias of the defects table), resolved as described in defect-categories.ts: a category set
 * in Settings, then an imported catalog (Classification, or rule EXCLUDE), then the initial classification (master
 * workbook and earlier exclusions), otherwise Unclassified. Rules match the code first, then the description.
 */
export function defectCategorySql(alias = 'd'): string {
  const rule = (where: string) => (col: string) =>
    `(SELECT dc.category FROM defect_classification dc WHERE dc.defect_key = ${defectKeySql(`${alias}.${col}`)} AND ${where})`;
  const chosen = rule("dc.source = 'settings'");
  const initial = rule("dc.source <> 'settings'");
  return `COALESCE(
    ${chosen('code')}, ${chosen('name')},
    ${catalogCategory(alias)},
    CASE WHEN ${alias}.ranking_rule = 'exclude' THEN 'non_process' END,
    ${initial('code')}, ${initial('name')},
    'unclassified')`;
}

/**
 * Defects in the categories counted by rankings, trends and defect charts (calculation rules, Process-related by
 * default; views pass the categories picked in their filter). Evaluated once per defect, not per record.
 */
export function defectScopeClause(cfg: CalcConfig, alias = 'd'): SqlPart {
  const cats = [...new Set(cfg.rankingCategories)];
  if (cats.length === DEFECT_CATEGORIES.length) return { sql: '1 = 1', params: [] };
  return { sql: `${alias}.id IN (SELECT dd.id FROM defects dd WHERE ${defectCategorySql('dd')} IN (${marks(cats.length)}))`, params: cats };
}

/**
 * SQL mirror of engine.safeRate(net, base) used only for ORDER BY on large result sets.
 * Display values always come from the engine; tests check both agree.
 */
export function rateSql(cfg: CalcConfig, fgc: string, preLam: string, net: string): string {
  const base = cfg.rateBase === 'fgc' ? fgc : `(${fgc} - ${preLam})`;
  return `CASE WHEN ABS(ROUND(${base}, 2)) < ${cfg.minRateBase} THEN NULL ELSE ${net} * 1.0 / ${base} END`;
}
