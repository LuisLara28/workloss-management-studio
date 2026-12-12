import type { DbAdapter, Statement } from '@/database/adapter';
import type { WorklossFilter } from '@/types/filters';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { measures, sumsFromRow } from '@/services/calc/engine';
import { orderWhere, orderJoins, preLamExpr, LISTED } from './workloss-sql';
import { parseDelimited } from '@/services/import/parse-text';
import { parseDate } from '@/services/import/normalize';

export interface ScheduleRow { start: string; end: string | null; shift: 'Day' | 'Night'; machine: string; supervisor: string | null; leader: string | null; crew: string | null }
export function parseSchedule(text: string): ScheduleRow[] {
  const t = parseDelimited(new TextEncoder().encode(text));
  const normalized = (s: string) => s.trim().toLowerCase().replace(/\s+/g,' ');
  const names = new Map(t.headers.map(h => [normalized(h),h]));
  for (const h of ['start date','end date','shift','machine','supervisor','leader']) if (!names.has(h)) throw new Error(`Missing column: ${h}`);
  const clean = (x: unknown) => String(x ?? '').trim();
  const out = t.rows.map((r,i): ScheduleRow => {
    const get = (h: string) => clean(r[names.get(h) ?? '']);
    const validDate = (s: string) => { const d = parseDate(s); if (!d) return null; const time = new Date(d+'T00:00:00Z'); return Number.isFinite(time.getTime()) && time.toISOString().slice(0,10)===d ? d : null; };
    const start = validDate(get('start date')); const end = validDate(get('end date')); const sh = get('shift').toLowerCase();
    if (!start || (get('end date') && !end) || (end && end<start) || !['day','night'].includes(sh)) throw new Error(`Invalid date or shift on row ${t.rowNumbers[i] ?? i+2}`);
    const machine = get('machine').toUpperCase();
    if (!machine && get('leader')) throw new Error(`Leader without machine on row ${t.rowNumbers[i] ?? i+2}`);
    return {start,end,shift:sh==='day'?'Day':'Night',machine,supervisor:get('supervisor')||null,leader:get('leader')||null,crew:get('crew')||null};
  });
  if (!out.length) throw new Error('No schedule rows found');
  return out;
}
/** Audit entry for a change to the shift crew schedule (entity: shift_schedule, no single record id). */
export function scheduleAudit(operation: 'create' | 'update', summary: string, changes: unknown): Statement {
  return {
    sql: "INSERT INTO audit_logs (entity_type, entity_id, operation, summary, changes) VALUES ('shift_schedule', NULL, ?, ?, ?)",
    params: [operation, summary, JSON.stringify(changes)],
  };
}
export async function replaceSchedule(db: DbAdapter, rows: ScheduleRow[]) {
  if (!rows.length) throw new Error('Empty schedule');
  const before = await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM shift_crew_schedule');
  await db.transaction([
    {sql:'DELETE FROM shift_crew_schedule'},
    ...rows.map(r=>({sql:'INSERT INTO shift_crew_schedule(start_date,end_date,shift,machine,supervisor,leader,crew) VALUES (?,?,?,?,?,?,?)',params:[r.start,r.end,r.shift,r.machine,r.supervisor,r.leader,r.crew]})),
    scheduleAudit('update', `Shift schedule replaced: ${Number(before[0]?.n ?? 0)} rows by ${rows.length}`, { replacedRows: Number(before[0]?.n ?? 0), rows }),
  ]);
}
export const PERSONNEL_DIMENSIONS = {
  shift: 'person.shift',
  supervisor: "person.supervisor || ' · ' || person.shift",
  leader: `CASE
    WHEN person.leader='Not Applicable' THEN person.leader || ' · ' || person.shift
    WHEN person.leader IN ('Unknown Date','Not Tracked','Unassigned','Conflict') THEN person.leader || ' · ' || person.original_machine || ' · ' || person.shift
    ELSE person.leader || ' · ' || coalesce(nullif(person.supervisor,''),'Unassigned') || ' · ' || person.original_machine || ' · ' || person.shift
  END`,
  machineShift:"person.original_machine || ' / ' || person.shift"
} as const;
export type PersonnelDimension = keyof typeof PERSONNEL_DIMENSIONS;
export async function loadPersonnel(db:DbAdapter, filters:WorklossFilter, cfg:CalcConfig, dimension:PersonnelDimension) {
  const w=orderWhere(filters,cfg); const dim=PERSONNEL_DIMENSIONS[dimension];
  const rows=await db.select<Record<string,unknown>>(`SELECT ${dim} AS label, COUNT(*) AS orders, SUM(po.produced_qty) AS produced,
    SUM(COALESCE(w.fgc,0)) AS fgc,SUM(COALESCE(w.net_wl,0)) AS net_wl,SUM(COALESCE(w.pre_lam,0)) AS pre_lam,SUM(COALESCE(w.unexplained,0)) AS unexplained
    FROM production_orders po JOIN order_personnel person ON person.id=po.id
    LEFT JOIN (SELECT wr.production_order_id,SUM(wr.finished_goods_cost) AS fgc,SUM(wr.net_workloss) AS net_wl,SUM(${preLamExpr(cfg)}) AS pre_lam,SUM(wr.unexplained_cost) AS unexplained FROM workloss_records wr GROUP BY wr.production_order_id) w ON w.production_order_id=po.id
    ${orderJoins(cfg)} WHERE ${w.sql} AND ${LISTED} GROUP BY ${dim} ORDER BY net_wl DESC`,w.params);
  return rows.map(r=>({label:String(r.label??'Unknown'),orders:Number(r.orders),produced:Number(r.produced??0),m:measures(sumsFromRow(r),cfg)}));
}

/** Same groups as loadPersonnel, per week (Monday of the production date), for the comparison charts. */
export async function loadPersonnelWeekly(db:DbAdapter, filters:WorklossFilter, cfg:CalcConfig, dimension:PersonnelDimension) {
  const w=orderWhere(filters,cfg); const dim=PERSONNEL_DIMENSIONS[dimension];
  const week="date(po.production_date, '-' || ((CAST(strftime('%w', po.production_date) AS INTEGER) + 6) % 7) || ' days')";
  const rows=await db.select<Record<string,unknown>>(`SELECT ${dim} AS label, ${week} AS week, COUNT(*) AS orders,
    SUM(COALESCE(w.fgc,0)) AS fgc,SUM(COALESCE(w.net_wl,0)) AS net_wl,SUM(COALESCE(w.pre_lam,0)) AS pre_lam,SUM(COALESCE(w.unexplained,0)) AS unexplained
    FROM production_orders po JOIN order_personnel person ON person.id=po.id
    LEFT JOIN (SELECT wr.production_order_id,SUM(wr.finished_goods_cost) AS fgc,SUM(wr.net_workloss) AS net_wl,SUM(${preLamExpr(cfg)}) AS pre_lam,SUM(wr.unexplained_cost) AS unexplained FROM workloss_records wr GROUP BY wr.production_order_id) w ON w.production_order_id=po.id
    ${orderJoins(cfg)} WHERE ${w.sql} AND ${LISTED} GROUP BY ${dim}, ${week} ORDER BY week`,w.params);
  return rows.map(r=>({label:String(r.label??'Unknown'),week:String(r.week),orders:Number(r.orders),m:measures(sumsFromRow(r),cfg)}));
}

/** One row per listed order, including input and resolved assignment; no reassignment is performed here. */
export async function personnelAudit(db:DbAdapter,filters:WorklossFilter,cfg:CalcConfig) {
  const w=orderWhere(filters,cfg);
  return db.select<Record<string,string|number|null>>(`SELECT po.order_number AS PO, po.stock_item AS StockItem, po.production_date AS RunDate, po.run_datetime AS ClintonTime, person.leon AS LeonTime, po.shift AS ImportedShift, po.shift_date AS ImportedShiftDate, person.shift AS ResolvedShift, person.shift_date AS ResolvedShiftDate, person.original_machine AS OriginalMachine, person.supervisor AS Supervisor, person.leader AS Leader,
    (SELECT group_concat(DISTINCT u.order_number) FROM order_links l JOIN production_orders u ON u.id=l.upstream_order_id WHERE l.downstream_order_id=po.id) AS UpstreamPO,
    (SELECT group_concat(DISTINCT um.code) FROM order_links l JOIN production_orders u ON u.id=l.upstream_order_id JOIN machines um ON um.id=u.machine_id WHERE l.downstream_order_id=po.id) AS UpstreamMachine,
    (SELECT COUNT(*) FROM shift_crew_schedule s WHERE s.shift=person.shift AND person.shift_date BETWEEN s.start_date AND coalesce(s.end_date,date('now','+180 days'))) AS ScheduleRows,
    (SELECT COUNT(*) FROM shift_crew_schedule s WHERE s.shift=person.shift AND upper(s.machine)=upper(person.original_machine) AND person.shift_date BETWEEN s.start_date AND coalesce(s.end_date,date('now','+180 days'))) AS MachineScheduleRows,
    COALESCE((SELECT SUM(wr.net_workloss) FROM workloss_records wr WHERE wr.production_order_id=po.id),0) AS NetWorkloss
    FROM production_orders po JOIN order_personnel person ON person.id=po.id ${orderJoins(cfg)} WHERE ${w.sql} AND ${LISTED} ORDER BY po.production_date,po.order_number`,w.params);
}

const STATUS_ORDER = ['Unassigned', 'Conflict', 'Not Tracked', 'Not Applicable', 'Unknown Date', 'Unknown'];

/** Values of the shift, supervisor and leader filters: names first (A–Z), then the status labels. */
export async function personnelOptions(db: DbAdapter): Promise<{ shifts: string[]; supervisors: string[]; leaders: string[] }> {
  const rows = await db.select<{ shift: string | null; supervisor: string | null; leader: string | null }>(
    'SELECT DISTINCT shift, supervisor, leader FROM order_personnel',
  );
  const sorted = (values: (string | null)[]) =>
    [...new Set(values.filter((v): v is string => Boolean(v && v.trim())))].sort((a, b) => {
      const sa = STATUS_ORDER.indexOf(a), sb = STATUS_ORDER.indexOf(b);
      return (sa === -1 ? -1 : sa) - (sb === -1 ? -1 : sb) || a.localeCompare(b);
    });
  return { shifts: sorted(rows.map((r) => r.shift)), supervisors: sorted(rows.map((r) => r.supervisor)), leaders: sorted(rows.map((r) => r.leader)) };
}
