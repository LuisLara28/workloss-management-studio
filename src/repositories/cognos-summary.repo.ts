import type { DbAdapter, SqlValue } from '@/database/adapter';
import { measures, sumsFromRow } from '@/services/calc/engine';
import type { CalcConfig } from '@/validators/calc-config.schema';
import type { AmountKey, ApplicationValues, BreakdownDimension, BreakdownRow, PreLamKind } from '@/services/reconciliation/cognos-summary';
import { machineExpr, orderWhere, sumColumns, worklossFrom } from './workloss-sql';

/** One official Cognos summary as entered by the user (migration 013). Amounts not shown by Cognos stay null. */
export interface CognosSummary {
  id: number;
  periodFrom: string;
  periodTo: string;
  reportDate: string | null;
  extractedOn: string | null;
  finishedGoodsCost: number | null;
  prelamAllocation: number | null;
  prelamKind: PreLamKind;
  netWorkloss: number | null;
  unexplainedCost: number | null;
  /** Fraction (0.023 = 2.30 %). */
  workloss: number | null;
  orders: number | null;
  source: string;
  note: string;
  breakdownDimension: BreakdownDimension | null;
  breakdown: BreakdownRow[] | null;
  createdAt: string;
}
export type CognosSummaryInput = Omit<CognosSummary, 'id' | 'createdAt'>;

const row = (r: Record<string, unknown>): CognosSummary => ({
  id: Number(r.id),
  periodFrom: String(r.period_from),
  periodTo: String(r.period_to),
  reportDate: (r.report_date as string | null) ?? null,
  extractedOn: (r.extracted_on as string | null) ?? null,
  finishedGoodsCost: r.finished_goods_cost == null ? null : Number(r.finished_goods_cost),
  prelamAllocation: r.prelam_allocation == null ? null : Number(r.prelam_allocation),
  prelamKind: r.prelam_kind === 'adjusted' ? 'adjusted' : 'raw',
  netWorkloss: r.net_workloss == null ? null : Number(r.net_workloss),
  unexplainedCost: r.unexplained_cost == null ? null : Number(r.unexplained_cost),
  workloss: r.workloss_rate == null ? null : Number(r.workloss_rate),
  orders: r.orders == null ? null : Number(r.orders),
  source: String(r.source ?? ''),
  note: String(r.note ?? ''),
  breakdownDimension: (r.breakdown_dimension as BreakdownDimension | null) ?? null,
  breakdown: parseRows(r.breakdown),
  createdAt: String(r.created_at),
});

function parseRows(v: unknown): BreakdownRow[] | null {
  if (typeof v !== 'string' || !v) return null;
  try {
    const rows = JSON.parse(v) as unknown;
    return Array.isArray(rows) ? (rows as BreakdownRow[]) : null;
  } catch {
    return null;
  }
}

export async function listCognosSummaries(db: DbAdapter): Promise<CognosSummary[]> {
  return (await db.select<Record<string, unknown>>('SELECT * FROM cognos_summaries ORDER BY period_to DESC, created_at DESC')).map(row);
}

export async function saveCognosSummary(db: DbAdapter, s: CognosSummaryInput): Promise<number> {
  const res = await db.transaction([
    {
      sql: `INSERT INTO cognos_summaries (period_from, period_to, report_date, extracted_on, finished_goods_cost, prelam_allocation, prelam_kind,
         net_workloss, unexplained_cost, workloss_rate, orders, source, note, breakdown_dimension, breakdown)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        s.periodFrom, s.periodTo, s.reportDate, s.extractedOn, s.finishedGoodsCost, s.prelamAllocation, s.prelamKind,
        s.netWorkloss, s.unexplainedCost, s.workloss, s.orders, s.source, s.note,
        s.breakdown?.length ? s.breakdownDimension : null, s.breakdown?.length ? JSON.stringify(s.breakdown) : null,
      ],
    },
    {
      sql: "INSERT INTO audit_logs (entity_type, entity_id, operation, summary, changes) VALUES ('cognos_summary', ?, 'create', ?, ?)",
      params: [
        { $insertId: 0 },
        `Official Cognos summary recorded for ${s.periodFrom} – ${s.periodTo}`,
        JSON.stringify({ ...s, breakdown: s.breakdown?.length ?? 0 }),
      ],
    },
  ]);
  return Number(res[0]!.lastInsertId);
}

/** Removes a typed-in reference value only; no production record is touched. The removal is kept in the audit log. */
export async function deleteCognosSummary(db: DbAdapter, id: number): Promise<void> {
  const [r] = await db.select<Record<string, unknown>>('SELECT * FROM cognos_summaries WHERE id = ?', [id]);
  if (!r) return;
  await db.transaction([
    { sql: 'DELETE FROM cognos_summaries WHERE id = ?', params: [id] },
    {
      sql: "INSERT INTO audit_logs (entity_type, entity_id, operation, summary, changes) VALUES ('cognos_summary', ?, 'delete', ?, ?)",
      params: [id, `Official Cognos summary removed (${String(r.period_from)} – ${String(r.period_to)})`, JSON.stringify(r)],
    },
  ]);
}

export interface OrderGroup {
  orders: number;
  finishedGoodsCost: number;
  netWorkloss: number;
}
/** What the application holds for a period, to explain differences against an official summary. */
export interface PeriodCoverage {
  orders: number;
  daysWithData: number;
  daysInPeriod: number;
  firstDay: string | null;
  lastDay: string | null;
  /** Newest and oldest source snapshot (report date) among the period's orders. */
  newestSnapshot: string | null;
  oldestSnapshot: string | null;
  lastImport: string | null;
  /** Orders confirmed absent from a newer source and kept out of every figure (migration 012). */
  confirmedMissing: OrderGroup;
  /** Orders whose stored snapshot is newer than the official report: they may have changed after it. */
  newerThanReport: OrderGroup | null;
  /** Orders whose stored snapshot is older than the official report: not refreshed by a later export. */
  olderThanReport: OrderGroup | null;
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1;

export async function periodCoverage(db: DbAdapter, from: string, to: string, reportDate: string | null, cfg: CalcConfig): Promise<PeriodCoverage> {
  const w = orderWhere({ from, to, machineIds: [], programIds: [], classIds: [] }, cfg);
  const group = async (extra: string, params: SqlValue[], scoped = true): Promise<OrderGroup> => {
    const where = scoped ? `${w.sql} AND ${extra}` : extra;
    const r = (await db.select<Record<string, unknown>>(
      `SELECT COUNT(DISTINCT po.id) AS orders, COALESCE(SUM(wr.finished_goods_cost), 0) AS fgc, COALESCE(SUM(wr.net_workloss), 0) AS net
       FROM production_orders po LEFT JOIN workloss_records wr ON wr.production_order_id = po.id WHERE ${where}`,
      scoped ? [...w.params, ...params] : params,
    ))[0] ?? {};
    return { orders: Number(r.orders ?? 0), finishedGoodsCost: Number(r.fgc ?? 0), netWorkloss: Number(r.net ?? 0) };
  };
  const [stats] = await db.select<Record<string, unknown>>(
    `SELECT COUNT(DISTINCT po.id) AS orders, COUNT(DISTINCT po.production_date) AS days, MIN(po.production_date) AS first_day, MAX(po.production_date) AS last_day,
       MAX(po.latest_report_date) AS newest, MIN(po.latest_report_date) AS oldest
     FROM production_orders po WHERE ${w.sql}`,
    w.params,
  );
  const [imp] = await db.select<{ last: string | null }>("SELECT MAX(imported_at) AS last FROM import_batches WHERE status = 'completed' AND is_demo = 0");
  return {
    orders: Number(stats?.orders ?? 0),
    daysWithData: Number(stats?.days ?? 0),
    daysInPeriod: daysBetween(from, to),
    firstDay: (stats?.first_day as string | null) ?? null,
    lastDay: (stats?.last_day as string | null) ?? null,
    newestSnapshot: (stats?.newest as string | null) ?? null,
    oldestSnapshot: (stats?.oldest as string | null) ?? null,
    lastImport: imp?.last ?? null,
    // Confirmed-missing orders are outside the shared scope by design, so this one is queried without it.
    confirmedMissing: await group(
      'po.source_missing_on IS NOT NULL AND po.production_date BETWEEN ? AND ? AND po.machine_id IN (SELECT id FROM machines WHERE in_analysis = 1)',
      [from, to],
      false,
    ),
    newerThanReport: reportDate ? await group('po.latest_report_date > ?', [reportDate]) : null,
    olderThanReport: reportDate ? await group('po.latest_report_date < ?', [reportDate]) : null,
  };
}

const ALL = (from: string, to: string) => ({ from, to, machineIds: [], programIds: [], classIds: [] });

/** The application's figures for a period, with the same scope and formula as every Workloss screen. */
export async function applicationTotals(db: DbAdapter, from: string, to: string, cfg: CalcConfig): Promise<ApplicationValues> {
  const w = orderWhere(ALL(from, to), cfg);
  const [r] = await db.select<Record<string, unknown>>(
    `SELECT ${sumColumns(cfg)}, COALESCE(SUM(wr.pre_lam_alloc), 0) AS pre_lam_raw, COUNT(DISTINCT po.id) AS orders
     FROM ${worklossFrom(cfg)} WHERE ${w.sql}`,
    w.params,
  );
  const sums = sumsFromRow(r ?? {});
  const m = measures(sums, cfg);
  return {
    finishedGoodsCost: sums.finishedGoodsCost,
    prelamRaw: Number(r?.pre_lam_raw ?? 0),
    prelamAdjusted: sums.preLam,
    netWorkloss: sums.netWorkloss,
    unexplainedCost: sums.unexplainedCost,
    workloss: m.rate,
    orders: Number(r?.orders ?? 0),
  };
}

/**
 * The application's amounts grouped like a pasted Cognos breakdown: by production date, machine code or program code.
 * Pre-Lam follows the kind typed for the official summary (raw or adjusted).
 */
export async function applicationBreakdown(
  db: DbAdapter,
  from: string,
  to: string,
  dimension: BreakdownDimension,
  prelamKind: PreLamKind,
  cfg: CalcConfig,
): Promise<Map<string, Record<AmountKey, number>>> {
  const w = orderWhere(ALL(from, to), cfg);
  const key =
    dimension === 'date'
      ? { expr: 'po.production_date', join: '' }
      : dimension === 'machine'
        ? { expr: "UPPER(COALESCE(m.code, 'UNKNOWN'))", join: `LEFT JOIN machines m ON m.id = ${machineExpr(cfg)}` }
        : { expr: "UPPER(COALESCE(p.code, 'NO PROGRAM'))", join: 'LEFT JOIN programs p ON p.id = po.program_id' };
  const rows = await db.select<Record<string, unknown>>(
    `SELECT ${key.expr} AS k, ${sumColumns(cfg)}, COALESCE(SUM(wr.pre_lam_alloc), 0) AS pre_lam_raw
     FROM ${worklossFrom(cfg)} ${key.join} WHERE ${w.sql} GROUP BY k`,
    w.params,
  );
  const map = new Map<string, Record<AmountKey, number>>();
  for (const r of rows) {
    const s = sumsFromRow(r);
    map.set(String(r.k).replace(/\s+/g, ' '), {
      finishedGoodsCost: s.finishedGoodsCost,
      prelam: prelamKind === 'raw' ? Number(r.pre_lam_raw ?? 0) : s.preLam,
      netWorkloss: s.netWorkloss,
      unexplainedCost: s.unexplainedCost,
    });
  }
  return map;
}
