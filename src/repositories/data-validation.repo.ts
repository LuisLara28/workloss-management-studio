/**
 * Data › Validation: read-only checks on the imported data, the crew schedule and master data. Each check says what is
 * wrong, how much money it touches and where to fix it. Nothing is changed here.
 */
import type { DbAdapter, SqlValue } from '@/database/adapter';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { PERSONNEL_TRACKING_START, scheduleIssues, similarCodes, type ScheduleIssue } from '@/services/validation/data-checks';
import { listSchedule } from './personnel-changes';
import { orderWhere } from './workloss-sql';

export type Severity = 'error' | 'warning' | 'info';

export interface Check {
  id: string;
  title: string;
  severity: Severity;
  /** Number of records concerned; 0 = passed. */
  count: number;
  /** Net Workloss of the orders concerned, when it applies. */
  netWorkloss?: number;
  /** What it means and what to do. */
  hint: string;
  /** Where to fix it. */
  fix: string;
  columns: string[];
  rows: (string | number | null)[][];
}

export interface ValidationResult {
  from: string;
  to: string;
  checks: Check[];
  schedule: ScheduleIssue[];
}

const LIMIT = 200;

/** Rows as arrays, in column order. Every query names its columns uniquely (duplicate names would collapse). */
async function rows(db: DbAdapter, sql: string, params: SqlValue[]): Promise<(string | number | null)[][]> {
  const r = await db.select<Record<string, string | number | null>>(sql, params);
  return r.map((x) => Object.values(x));
}

async function scalar(db: DbAdapter, sql: string, params: SqlValue[]): Promise<{ n: number; net: number }> {
  const [r] = await db.select<{ n: number; net: number | null }>(sql, params);
  return { n: Number(r?.n ?? 0), net: Number(r?.net ?? 0) };
}

export async function runValidation(db: DbAdapter, from: string, to: string, cfg: CalcConfig): Promise<ValidationResult> {
  const w = orderWhere({ from, to, machineIds: [], programIds: [], classIds: [] }, cfg);
  const net = 'COALESCE((SELECT SUM(wr.net_workloss) FROM workloss_records wr WHERE wr.production_order_id = po.id), 0)';
  const checks: Check[] = [];

  // 1. Orders without cost records: they count as orders but add nothing to the amounts.
  {
    const where = `${w.sql} AND NOT EXISTS (SELECT 1 FROM workloss_records wr WHERE wr.production_order_id = po.id)`;
    const s = await scalar(db, `SELECT COUNT(*) AS n, 0 AS net FROM production_orders po WHERE ${where}`, w.params);
    checks.push({
      id: 'uncosted',
      title: 'Orders without cost rows',
      severity: 'warning',
      count: s.n,
      hint: 'These orders have no Finished goods cost or Workloss rows, so they add nothing to the amounts. Usually a partial export.',
      fix: 'Import a complete Workloss_Full_Detail export for those dates.',
      columns: ['Order', 'Date', 'Machine', 'Program'],
      rows: await rows(
        db,
        `SELECT po.order_number, po.production_date, m.code AS machine, p.code AS program FROM production_orders po JOIN machines m ON m.id = po.machine_id JOIN programs p ON p.id = po.program_id
         WHERE ${where} ORDER BY po.production_date LIMIT ${LIMIT}`,
        w.params,
      ),
    });
  }

  // 2. Cost rows that break the rate: Workloss without Finished goods cost, negative cost.
  {
    const where = `${w.sql} AND (wr.finished_goods_cost < 0 OR (wr.finished_goods_cost = 0 AND wr.net_workloss <> 0))`;
    const s = await scalar(db, `SELECT COUNT(*) AS n, COALESCE(SUM(wr.net_workloss), 0) AS net FROM production_orders po JOIN workloss_records wr ON wr.production_order_id = po.id WHERE ${where}`, w.params);
    checks.push({
      id: 'cost-rows',
      title: 'Cost rows with zero or negative Finished goods cost',
      severity: 'warning',
      count: s.n,
      netWorkloss: s.net,
      hint: 'Net Workloss on a row without Finished goods cost raises the rate without adding to its base. Often a reversal or a component booked on another order.',
      fix: 'Check the order in Cognos; the amounts are kept as imported.',
      columns: ['Order', 'Date', 'Component', 'Finished goods cost', 'Net Workloss'],
      rows: await rows(
        db,
        `SELECT po.order_number, po.production_date, wr.component, wr.finished_goods_cost, wr.net_workloss FROM production_orders po JOIN workloss_records wr ON wr.production_order_id = po.id
         WHERE ${where} ORDER BY ABS(wr.net_workloss) DESC LIMIT ${LIMIT}`,
        w.params,
      ),
    });
  }

  // 3. Orders without a usable run time: shift, supervisor and leader cannot be resolved.
  {
    const where = `${w.sql} AND po.id IN (SELECT id FROM order_shift_context WHERE shift = 'Unknown')`;
    const s = await scalar(db, `SELECT COUNT(*) AS n, COALESCE(SUM(${net}), 0) AS net FROM production_orders po WHERE ${where}`, w.params);
    checks.push({
      id: 'no-run-time',
      title: 'Orders without a run time',
      severity: 'info',
      count: s.n,
      netWorkloss: s.net,
      hint: 'Without a run time the shift cannot be worked out, so the order shows Unknown in shift, supervisor and leader breakdowns.',
      fix: 'Expected for orders not produced yet; otherwise check RunTime in the export.',
      columns: ['Order', 'Date', 'Machine', 'Net Workloss'],
      rows: await rows(
        db,
        `SELECT po.order_number, po.production_date, m.code AS machine, ${net} AS net FROM production_orders po JOIN machines m ON m.id = po.machine_id WHERE ${where} ORDER BY po.production_date LIMIT ${LIMIT}`,
        w.params,
      ),
    });
  }

  // 4. Orders the crew schedule cannot assign (supervisor or leader Unassigned or Conflict), from the tracking start.
  {
    const where = `${w.sql} AND po.production_date >= ? AND po.id IN (SELECT id FROM order_personnel WHERE supervisor IN ('Unassigned', 'Conflict') OR leader IN ('Unassigned', 'Conflict'))`;
    const params = [...w.params, PERSONNEL_TRACKING_START];
    const s = await scalar(db, `SELECT COUNT(*) AS n, COALESCE(SUM(${net}), 0) AS net FROM production_orders po WHERE ${where}`, params);
    checks.push({
      id: 'personnel',
      title: 'Orders without a supervisor or leader',
      severity: 'warning',
      count: s.n,
      netWorkloss: s.net,
      hint: 'The crew schedule has no one, or more than one person, for the shift (supervisor) or for the shift and machine (leader, SLF01 and SLF02). The gaps and overlaps are listed below.',
      fix: 'Analytics › Personnel: add the missing assignment or end the overlapping one.',
      columns: ['Order', 'Shift date', 'Shift', 'Machine', 'Supervisor', 'Leader', 'Net Workloss'],
      rows: await rows(
        db,
        `SELECT po.order_number, op.shift_date, op.shift, op.original_machine, op.supervisor, op.leader, ${net} AS net
         FROM production_orders po JOIN order_personnel op ON op.id = po.id WHERE ${where} ORDER BY op.shift_date, po.order_number LIMIT ${LIMIT}`,
        params,
      ),
    });
  }

  // 5. Orders outside the effective dates of their program or machine.
  {
    const outside = (alias: string) => `((${alias}.effective_from IS NOT NULL AND po.production_date < ${alias}.effective_from) OR (${alias}.effective_to IS NOT NULL AND po.production_date > ${alias}.effective_to))`;
    const where = `${w.sql} AND (${outside('p')} OR ${outside('m')})`;
    const from_ = 'production_orders po JOIN programs p ON p.id = po.program_id JOIN machines m ON m.id = po.machine_id';
    const s = await scalar(db, `SELECT COUNT(*) AS n, COALESCE(SUM(${net}), 0) AS net FROM ${from_} WHERE ${where}`, w.params);
    checks.push({
      id: 'effective',
      title: 'Orders outside the effective dates of their program or machine',
      severity: 'info',
      count: s.n,
      netWorkloss: s.net,
      hint: 'The orders stay as imported and keep counting. Either the effective dates are too narrow or the order carries the wrong program.',
      fix: 'Settings › Master data › Programs (Manage) or Machines (Usage).',
      columns: ['Order', 'Date', 'Program', 'Program effective', 'Machine', 'Machine effective'],
      rows: await rows(
        db,
        `SELECT po.order_number, po.production_date, p.code AS program, COALESCE(p.effective_from, '…') || ' – ' || COALESCE(p.effective_to, '…') AS program_effective,
           m.code AS machine, COALESCE(m.effective_from, '…') || ' – ' || COALESCE(m.effective_to, '…') AS machine_effective
         FROM ${from_} WHERE ${where} ORDER BY po.production_date LIMIT ${LIMIT}`,
        w.params,
      ),
    });
  }

  // 6. Program codes that differ only in spaces, hyphens or letter case: likely one program written two ways.
  {
    const programs = await db.select<{ id: number; code: string; orders: number }>(
      `SELECT p.id, p.code, (SELECT COUNT(*) FROM production_orders po WHERE po.program_id = p.id) AS orders FROM programs p WHERE p.merged_into_id IS NULL AND p.is_demo = 0`,
    );
    const groups = similarCodes(programs);
    checks.push({
      id: 'similar-programs',
      title: 'Program codes that look like the same program',
      severity: 'info',
      count: groups.length,
      hint: 'These codes have the same letters and digits. If they are one program, merge them so every breakdown shows it once.',
      fix: 'Settings › Master data › Programs › Manage › Merge into another program.',
      columns: ['Codes', 'Orders'],
      rows: groups.map((g) => [g.map((p) => p.code).join('  ·  '), g.map((p) => Number(p.orders)).join(' / ')]),
    });
  }

  // 7. Recent orders of machines left out of the analysis.
  {
    const where = `po.production_date BETWEEN ? AND ? AND po.machine_id IN (SELECT id FROM machines WHERE in_analysis = 0)`;
    const params: SqlValue[] = [from, to];
    const s = await scalar(db, `SELECT COUNT(*) AS n, COALESCE(SUM(${net}), 0) AS net FROM production_orders po WHERE ${where}`, params);
    checks.push({
      id: 'not-counted',
      title: 'Orders of machines not counted',
      severity: 'info',
      count: s.n,
      netWorkloss: s.net,
      hint: 'Machines set to “Not counted” are left out of every figure. Shown so the exclusion stays a decision, not a surprise.',
      fix: 'Settings › Master data › Machines › Workloss.',
      columns: ['Machine', 'Orders', 'Net Workloss'],
      rows: await rows(db, `SELECT m.code AS machine, COUNT(*) AS orders, COALESCE(SUM(${net}), 0) AS net FROM production_orders po JOIN machines m ON m.id = po.machine_id WHERE ${where} GROUP BY m.code ORDER BY m.code`, params),
    });
  }

  // 8. Orders confirmed missing from a newer export (kept, excluded).
  {
    const where = `po.production_date BETWEEN ? AND ? AND po.source_missing_on IS NOT NULL`;
    const params: SqlValue[] = [from, to];
    const s = await scalar(db, `SELECT COUNT(*) AS n, COALESCE(SUM(${net}), 0) AS net FROM production_orders po WHERE ${where}`, params);
    checks.push({
      id: 'confirmed-missing',
      title: 'Orders confirmed missing from a newer export',
      severity: 'info',
      count: s.n,
      netWorkloss: s.net,
      hint: 'Kept with their history but left out of every figure until a current export brings them back.',
      fix: 'Data › Import (source reconciliation) and Data › Reconciliation.',
      columns: ['Order', 'Date', 'Missing since', 'Net Workloss'],
      rows: await rows(db, `SELECT po.order_number, po.production_date, po.source_missing_on, ${net} AS net FROM production_orders po WHERE ${where} ORDER BY po.production_date LIMIT ${LIMIT}`, params),
    });
  }

  // 9. Orders dated after the newest export that contains them (production date later than report date).
  {
    const where = `${w.sql} AND po.latest_report_date IS NOT NULL AND po.production_date > po.latest_report_date`;
    const s = await scalar(db, `SELECT COUNT(*) AS n, COALESCE(SUM(${net}), 0) AS net FROM production_orders po WHERE ${where}`, w.params);
    checks.push({
      id: 'future-dates',
      title: 'Orders produced after the export that brought them',
      severity: 'warning',
      count: s.n,
      netWorkloss: s.net,
      hint: 'A production date later than the report date of its export usually means a wrong date in the file name or in RunDate.',
      fix: 'Check the file date in Data › History.',
      columns: ['Order', 'Production date', 'Report date'],
      rows: await rows(db, `SELECT po.order_number, po.production_date, po.latest_report_date FROM production_orders po WHERE ${where} ORDER BY po.production_date LIMIT ${LIMIT}`, w.params),
    });
  }

  const schedule = scheduleIssues(await listSchedule(db), from, to);
  return { from, to, checks, schedule };
}
