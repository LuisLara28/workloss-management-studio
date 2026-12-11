import type { DbAdapter, SqlValue } from '@/database/adapter';
import { rateBase, safeRate, sumsFromRow } from '@/services/calc/engine';
import type { BreakdownDimension, BreakdownLevel } from '@/services/tbp/model';
import type { WorklossFilter } from '@/types/filters';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { defectScopeClause, machineExpr, orderWhere, sumColumns, worklossFrom } from './workloss-sql';

/**
 * Step 2 of a TBP investigation: the problem broken down one dimension at a time. Each chosen level narrows the next
 * query. Net Workloss uses the same sums and Workloss % formula as every other page (workloss-sql.ts and the calc
 * engine); defect cost uses the defect records of the orders in scope.
 */
export interface BreakdownBar {
  key: string;
  label: string;
  value: number;
  share: number;
  /** Workloss % of the bar (net Workloss metric only). */
  rate: number | null;
  orders: number;
}

const MONDAY = "date(po.production_date, '-' || ((CAST(strftime('%w', po.production_date) AS INTEGER) + 6) % 7) || ' days')";

/** Group key and label of a dimension on production orders (alias po; personnel through order_personnel op). */
function dimSql(dim: Exclude<BreakdownDimension, 'defect'>, cfg: CalcConfig): { key: string; label: string; join: string } {
  switch (dim) {
    case 'machine': return { key: `CAST(${machineExpr(cfg)} AS TEXT)`, label: 'mx.code', join: `JOIN machines mx ON mx.id = ${machineExpr(cfg)}` };
    case 'program': return { key: 'CAST(po.program_id AS TEXT)', label: 'px.code', join: 'JOIN programs px ON px.id = po.program_id' };
    case 'class': return { key: "COALESCE(CAST(po.class_id AS TEXT), 'none')", label: "COALESCE(cx.code, 'Unclassified')", join: 'LEFT JOIN workloss_classes cx ON cx.id = po.class_id' };
    case 'stock_item': return { key: "COALESCE(NULLIF(trim(po.stock_item), ''), '(none)')", label: "COALESCE(NULLIF(trim(po.stock_item), ''), '(none)')", join: '' };
    case 'flame_setup': return { key: "COALESCE(NULLIF(trim(po.flame_setup), ''), '(none)')", label: "COALESCE(NULLIF(trim(po.flame_setup), ''), '(none)')", join: '' };
    case 'shift': return { key: "COALESCE(op.shift, 'Unknown')", label: "COALESCE(op.shift, 'Unknown')", join: 'LEFT JOIN order_personnel op ON op.id = po.id' };
    case 'supervisor': return { key: "COALESCE(op.supervisor, 'Unknown')", label: "COALESCE(op.supervisor, 'Unknown')", join: 'LEFT JOIN order_personnel op ON op.id = po.id' };
    case 'leader': return { key: "COALESCE(op.leader, 'Unknown')", label: "COALESCE(op.leader, 'Unknown')", join: 'LEFT JOIN order_personnel op ON op.id = po.id' };
    case 'week': return { key: MONDAY, label: MONDAY, join: '' };
    case 'order': return { key: 'CAST(po.id AS TEXT)', label: 'po.order_number', join: '' };
  }
}

/** Conditions of the levels already chosen, on po (and up, the upstream order, like orderWhere). */
function levelWhere(levels: readonly BreakdownLevel[], cfg: CalcConfig): { sql: string; params: SqlValue[] } {
  const parts: string[] = [];
  const params: SqlValue[] = [];
  const person = (col: 'shift' | 'supervisor' | 'leader', key: string) => {
    parts.push(`po.id IN (SELECT op2.id FROM order_personnel op2 WHERE COALESCE(op2.${col}, 'Unknown') = ?)`);
    params.push(key);
  };
  for (const l of levels) {
    switch (l.dimension) {
      case 'defect': {
        const scope = defectScopeClause(cfg, 'dz');
        parts.push(`po.id IN (SELECT dr2.production_order_id FROM defect_records dr2 JOIN defects dz ON dz.id = dr2.defect_id WHERE dr2.defect_id = ? AND ${scope.sql})`);
        params.push(Number(l.key), ...scope.params);
        break;
      }
      case 'machine': parts.push(`${machineExpr(cfg)} = ?`); params.push(Number(l.key)); break;
      case 'program': parts.push('po.program_id = ?'); params.push(Number(l.key)); break;
      case 'class':
        if (l.key === 'none') parts.push('po.class_id IS NULL');
        else { parts.push('po.class_id = ?'); params.push(Number(l.key)); }
        break;
      case 'stock_item': parts.push("COALESCE(NULLIF(trim(po.stock_item), ''), '(none)') = ?"); params.push(l.key); break;
      case 'flame_setup': parts.push("COALESCE(NULLIF(trim(po.flame_setup), ''), '(none)') = ?"); params.push(l.key); break;
      case 'shift': case 'supervisor': case 'leader': person(l.dimension, l.key); break;
      case 'week': parts.push(`${MONDAY} = ?`); params.push(l.key); break;
      case 'order': parts.push('po.id = ?'); params.push(Number(l.key)); break;
    }
  }
  return { sql: parts.length ? parts.join(' AND ') : '1 = 1', params };
}

export async function breakdown(
  db: DbAdapter,
  base: WorklossFilter,
  cfg: CalcConfig,
  levels: readonly BreakdownLevel[],
  dim: BreakdownDimension,
  metric: 'net_workloss' | 'defect_cost',
  limit = 15,
): Promise<{ bars: BreakdownBar[]; total: number; others: number }> {
  const w = orderWhere(base, cfg);
  const lv = levelWhere(levels, cfg);
  let rows: { key: string; label: string; value: number; rate: number | null; orders: number }[];
  if (dim === 'defect' || metric === 'defect_cost') {
    const scope = defectScopeClause(cfg, 'd');
    const d = dim === 'defect' ? null : dimSql(dim, cfg);
    const key = d ? d.key : 'CAST(d.id AS TEXT)';
    const label = d ? d.label : 'd.name';
    const raw = await db.select<Record<string, unknown>>(
      `SELECT ${key} AS k, ${label} AS l, COALESCE(SUM(dr.cost), 0) AS v, COUNT(DISTINCT po.id) AS n
       FROM defect_records dr JOIN defects d ON d.id = dr.defect_id JOIN production_orders po ON po.id = dr.production_order_id
       ${cfg.attributeConsecutiveToUpstream ? 'LEFT JOIN order_links ol ON ol.downstream_order_id = po.id LEFT JOIN production_orders up ON up.id = ol.upstream_order_id' : ''}
       ${d?.join ?? ''}
       WHERE ${w.sql} AND ${lv.sql} AND ${scope.sql}
       GROUP BY k ORDER BY v DESC`,
      [...w.params, ...lv.params, ...scope.params],
    );
    rows = raw.map((r) => ({ key: String(r.k), label: String(r.l), value: Number(r.v), rate: null, orders: Number(r.n) }));
  } else {
    const d = dimSql(dim, cfg);
    const raw = await db.select<Record<string, unknown>>(
      `SELECT ${d.key} AS k, ${d.label} AS l, ${sumColumns(cfg)}, COUNT(DISTINCT po.id) AS n
       FROM ${worklossFrom(cfg)} ${d.join}
       WHERE ${w.sql} AND ${lv.sql}
       GROUP BY k ORDER BY net_wl DESC`,
      [...w.params, ...lv.params],
    );
    rows = raw.map((r) => {
      const s = sumsFromRow(r);
      return { key: String(r.k), label: String(r.l), value: s.netWorkloss, rate: safeRate(s.netWorkloss, rateBase(s, cfg), cfg), orders: Number(r.n) };
    });
  }
  // Share of the positive total: credits (negative bars) are shown but do not make other shares exceed 100 %.
  const total = rows.reduce((a, r) => a + Math.max(0, r.value), 0);
  const ordered = dim === 'week' ? rows.slice().sort((a, b) => a.key.localeCompare(b.key)) : rows;
  const shown = dim === 'week' ? ordered : ordered.slice(0, limit);
  const others = dim === 'week' ? 0 : ordered.slice(limit).reduce((a, r) => a + r.value, 0);
  return { bars: shown.map((r) => ({ ...r, share: total > 0 ? Math.max(0, r.value) / total : 0 })), total, others };
}

export interface ScopeFigures {
  from: string;
  to: string;
  weeks: number;
  net: number;
  rate: number | null;
  defectCost: number;
  orders: number;
}

/**
 * Totals of the investigation scope narrowed by the breakdown levels (the point of cause) over a period: the numbers
 * step 7 compares before and after. Same sums and Workloss % formula as the rest of the app.
 */
export async function scopeFigures(db: DbAdapter, base: WorklossFilter, cfg: CalcConfig, levels: readonly BreakdownLevel[]): Promise<ScopeFigures> {
  const w = orderWhere(base, cfg);
  const lv = levelWhere(levels, cfg);
  const r = (await db.select<Record<string, unknown>>(
    `SELECT ${sumColumns(cfg)}, COUNT(DISTINCT po.id) AS n FROM ${worklossFrom(cfg)} WHERE ${w.sql} AND ${lv.sql}`,
    [...w.params, ...lv.params],
  ))[0] ?? {};
  const s = sumsFromRow(r);
  const scope = defectScopeClause(cfg, 'd');
  const d = (await db.select<{ v: number }>(
    `SELECT COALESCE(SUM(dr.cost), 0) AS v FROM defect_records dr JOIN defects d ON d.id = dr.defect_id JOIN production_orders po ON po.id = dr.production_order_id
     ${cfg.attributeConsecutiveToUpstream ? 'LEFT JOIN order_links ol ON ol.downstream_order_id = po.id LEFT JOIN production_orders up ON up.id = ol.upstream_order_id' : ''}
     WHERE ${w.sql} AND ${lv.sql} AND ${scope.sql}`,
    [...w.params, ...lv.params, ...scope.params],
  ))[0]?.v ?? 0;
  const days = Math.round((Date.parse(`${base.to}T00:00:00Z`) - Date.parse(`${base.from}T00:00:00Z`)) / 86400000) + 1;
  return { from: base.from, to: base.to, weeks: days / 7, net: s.netWorkloss, rate: safeRate(s.netWorkloss, rateBase(s, cfg), cfg), defectCost: Number(d), orders: Number(r.n ?? 0) };
}
