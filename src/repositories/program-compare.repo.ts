/**
 * Program Comparison Studio (specification section 16). Each item is a Workloss filter (a program or class, a machine,
 * a shift, a period, before or after a countermeasure date); every item is measured with the same queries and the same
 * formula. Absolute impact and normalized performance are kept apart, so a high-volume program is not "worse" only
 * because its loss in dollars is larger.
 */
import type { DbAdapter } from '@/database/adapter';
import { measures, type WorklossMeasures } from '@/services/calc/engine';
import type { CalcConfig } from '@/validators/calc-config.schema';
import type { WorklossFilter } from '@/types/filters';
import { shiftISO } from '@/utils/dates';
import { orderStats, periodSums } from './workloss.repo';
import { orderWhere, sumColumns, worklossFrom } from './workloss-sql';
import { sumsFromRow } from '@/services/calc/engine';

export interface CompareItem {
  label: string;
  filter: WorklossFilter;
}

export interface CompareResult {
  label: string;
  from: string;
  to: string;
  measures: WorklossMeasures;
  orders: number;
  produced: number;
  rejected: number;
  /** Normalized: Net Workloss per 1,000 units produced (null without production). */
  netPer1000: number | null;
  /** Normalized: Net Workloss per order. */
  netPerOrder: number | null;
  /** Normalized: affected (rejected) quantity ÷ produced quantity. */
  affectedShare: number | null;
  /** Workloss % per Monday week; index = weeks since the Monday of the item's start date. */
  weekly: { index: number; week: string; rate: number | null }[];
}

const WEEK = "date(po.production_date, '-' || ((CAST(strftime('%w', po.production_date) AS INTEGER) + 6) % 7) || ' days')";

export async function compareItems(db: DbAdapter, cfg: CalcConfig, items: CompareItem[]): Promise<CompareResult[]> {
  return Promise.all(
    items.map(async ({ label, filter }) => {
      const [sums, stats, weekly] = await Promise.all([
        periodSums(db, filter, cfg),
        orderStats(db, filter, cfg),
        (async () => {
          const w = orderWhere(filter, cfg);
          return db.select<Record<string, unknown>>(`SELECT ${WEEK} AS week, ${sumColumns(cfg)} FROM ${worklossFrom(cfg)} WHERE ${w.sql} GROUP BY week ORDER BY week`, w.params);
        })(),
      ]);
      const m = measures(sums, cfg);
      // Weeks count from the Monday of the item's own start date: items of one period share calendar weeks, items of
      // different periods (previous period, before and after) line up week by week from their start.
      const d = new Date(`${filter.from}T00:00:00Z`);
      const first = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
      return {
        label,
        from: filter.from,
        to: filter.to,
        measures: m,
        orders: stats.orders,
        produced: stats.producedQty,
        rejected: stats.rejectedQty,
        netPer1000: stats.producedQty > 0 ? (m.netWorkloss / stats.producedQty) * 1000 : null,
        netPerOrder: stats.orders > 0 ? m.netWorkloss / stats.orders : null,
        affectedShare: stats.producedQty > 0 ? stats.rejectedQty / stats.producedQty : null,
        weekly: weekly.map((r) => ({
          index: Math.round((Date.parse(`${String(r.week)}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / (7 * 86_400_000)),
          week: String(r.week),
          rate: measures(sumsFromRow(r), cfg).rate,
        })),
      };
    }),
  );
}

/** Same length of time just before the filter's period. */
export function previousPeriod(f: WorklossFilter): WorklossFilter {
  const days = Math.round((Date.parse(`${f.to}T00:00:00Z`) - Date.parse(`${f.from}T00:00:00Z`)) / 86_400_000);
  return { ...f, from: shiftISO(f.from, -(days + 1)), to: shiftISO(f.from, -1) };
}

/** Before and after a date (the date starts "after"), within the filter's period. */
export function beforeAfter(f: WorklossFilter, at: string): [WorklossFilter, WorklossFilter] {
  return [{ ...f, to: shiftISO(at, -1) }, { ...f, from: at }];
}
