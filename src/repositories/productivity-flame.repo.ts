import type { DbAdapter } from '@/database/adapter';
import { FLAME_MACHINES } from '@/services/productivity/contracts';
import { whereFor, type OeeSumsRow, type ProdFilter } from './productivity-kpi.repo';
import { programLink, type ProgramSource } from './program-link';

/**
 * Flame Productivity queries (SLF01, SLF02), over the active OEE and event facts. Each fact is aggregated on its own;
 * Workloss orders and roll programs are looked up per order (both unique per key), so no figure is multiplied.
 */

const FLAME = FLAME_MACHINES.map(() => '?').join(', ');
const LINK = programLink('o.order_num', 'o.stock_item');
const SUMS = `COUNT(*) AS rows,
  SUM(run_hours) AS R, COUNT(run_hours) AS nR, SUM(down_hours) AS D, COUNT(down_hours) AS nD, SUM(break_hours) AS B, COUNT(break_hours) AS nB,
  SUM(qty_run) AS Q, COUNT(qty_run) AS nQ, SUM(std_hours) AS S, COUNT(std_hours) AS nS, SUM(fq_run) AS F, COUNT(fq_run) AS nF,
  SUM(CASE WHEN run_hours <= 0 THEN 1 ELSE 0 END) AS nonpositive_run,
  SUM(CASE WHEN run_hours > 0 AND std_hours IS NOT NULL AND std_hours > run_hours THEN 1 ELSE 0 END) AS performance_over,
  SUM(CASE WHEN qty_run > 0 AND fq_run IS NOT NULL AND fq_run > qty_run THEN 1 ELSE 0 END) AS quality_over,
  SUM(CASE WHEN run_hours > 0 AND qty_run > 0 AND std_hours IS NOT NULL AND fq_run IS NOT NULL AND run_hours + down_hours - break_hours > 0
           AND (run_hours / (run_hours + down_hours - break_hours)) * (std_hours / run_hours) * (fq_run / qty_run) > 1 THEN 1 ELSE 0 END) AS oee_over`;

export interface DailyRow extends OeeSumsRow {
  date: string;
}
/** OEE components per machine and RunDate; weeks and months are summed from these in the service. */
export async function flameDaily(db: DbAdapter, f: ProdFilter): Promise<DailyRow[]> {
  const w = whereFor('oee', f);
  return db.select<DailyRow>(`
    SELECT f.machine, f.period_key, f.run_date AS date, ${SUMS}
    FROM prod_v_oee f WHERE f.machine IN (${FLAME}) AND ${w.sql}
    GROUP BY f.machine, f.period_key, f.run_date ORDER BY f.run_date, f.machine`, [...FLAME_MACHINES, ...w.params]);
}

export interface OrderRow extends OeeSumsRow {
  order_num: string;
  stock_item: string | null;
  first_date: string;
  last_date: string;
  days: number;
  /** Workloss production order (not demo) with the same number, when there is one. */
  workloss_order_id: number | null;
  workloss_program: string | null;
  workloss_class: string | null;
  /** Program of the roll records of the same order and item: one program, or a conflict / missing flag. */
  roll_program: string | null;
  roll_mapping: 'single' | 'conflict' | 'missing' | null;
  /** Program resolved by program-link.ts (Workloss order, roll records of the order, then single-program stock item). */
  program: string | null;
  program_source: ProgramSource | null;
}
/** One row per machine, order and item in the selection. */
export async function flameOrders(db: DbAdapter, f: ProdFilter): Promise<OrderRow[]> {
  const w = whereFor('oee', f);
  return db.select<OrderRow>(`
    WITH o AS (
      SELECT f.machine, f.order_num, f.stock_item, MIN(f.period_key) AS period_key, MIN(f.run_date) AS first_date, MAX(f.run_date) AS last_date,
        COUNT(DISTINCT f.run_date) AS days, ${SUMS}
      FROM prod_v_oee f WHERE f.machine IN (${FLAME}) AND ${w.sql}
      GROUP BY f.machine, f.order_num, f.stock_item
    )
    SELECT o.*, po.id AS workloss_order_id, p.code AS workloss_program, c.code AS workloss_class, dp.program AS roll_program, dp.mapping AS roll_mapping,
      ${LINK.select}
    FROM o
    LEFT JOIN production_orders po ON po.order_number = o.order_num AND po.is_demo = 0
    LEFT JOIN programs p ON p.id = po.program_id
    LEFT JOIN workloss_classes c ON c.id = po.class_id
    LEFT JOIN prod_dim_program dp ON dp.order_num = o.order_num AND dp.stock_item IS o.stock_item
    ${LINK.joins}
    ORDER BY o.machine, o.first_date, o.order_num`, [...FLAME_MACHINES, ...w.params]);
}

export interface OeeRowLite {
  snapshot_id: number;
  row_number: number;
  machine: string;
  order_num: string;
  stock_item: string | null;
  run_date: string;
  R: number | null;
  D: number | null;
  B: number | null;
  Q: number | null;
  S: number | null;
  F: number | null;
}
/** The OEE rows of the selection (one per machine, order, item and day), for shift allocation and order details. */
export async function flameOeeRows(db: DbAdapter, f: ProdFilter): Promise<OeeRowLite[]> {
  const w = whereFor('oee', f);
  return db.select<OeeRowLite>(`
    SELECT f.snapshot_id, f.row_number, f.machine, f.order_num, f.stock_item, f.run_date,
      f.run_hours AS R, f.down_hours AS D, f.break_hours AS B, f.qty_run AS Q, f.std_hours AS S, f.fq_run AS F
    FROM prod_v_oee f WHERE f.machine IN (${FLAME}) AND ${w.sql} ORDER BY f.run_date, f.machine, f.order_num`, [...FLAME_MACHINES, ...w.params]);
}

export interface EventLite {
  snapshot_id: number;
  row_number: number;
  machine: string;
  order_num: string | null;
  item: string | null;
  start_date: string;
  start_hms: string | null;
  hours: number | null;
  status: string | null;
  reason: string | null;
}
/** The flame machine events of the selection (dates are event start dates, as the OEE export attributes them). */
export async function flameEvents(db: DbAdapter, f: ProdFilter): Promise<EventLite[]> {
  const w = whereFor('events', f);
  return db.select<EventLite>(`
    SELECT f.snapshot_id, f.row_number, f.machine, f.order_num, f.item, f.start_date, f.start_hms, f.elapsed_hours AS hours, f.status, f.downtime_reason AS reason
    FROM prod_v_events f WHERE f.machine IN (${FLAME}) AND ${w.sql} ORDER BY f.start_date, f.start_hms, f.machine`, [...FLAME_MACHINES, ...w.params]);
}

export interface CrewRow {
  start_date: string;
  end_date: string | null;
  shift: 'Day' | 'Night';
  machine: string;
  supervisor: string | null;
  leader: string | null;
}
/** The Workloss shift crew schedule (Settings › Personnel Management). */
export async function crewSchedule(db: DbAdapter): Promise<CrewRow[]> {
  return db.select<CrewRow>('SELECT start_date, end_date, shift, machine, supervisor, leader FROM shift_crew_schedule ORDER BY start_date');
}
