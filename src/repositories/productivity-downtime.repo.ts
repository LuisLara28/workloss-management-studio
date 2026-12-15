import type { DbAdapter, SqlValue } from '@/database/adapter';
import { whereFor, type ProdFilter } from './productivity-kpi.repo';
import { programLink, type ProgramSource } from './program-link';
import { CLASS_COLUMNS, CLASS_GROUP, classJoin, UNPLANNED_SQL } from './downtime-class-sql';

/**
 * Downtime queries over the active machine event log (Machine Run Details), every machine. Events are counted on their
 * start date, as exported; durations are ElapsedTime, never stop minus start; an event without a duration is counted
 * but adds no hours.
 */

export interface EventMachine {
  cc_group: string | null;
  machine: string;
  events: number;
}
/** Machines of the event log and their CC Group, for the machine selector. */
export async function eventMachines(db: DbAdapter): Promise<EventMachine[]> {
  return db.select<EventMachine>(`
    SELECT cc_group, machine, COUNT(*) AS events FROM prod_v_events GROUP BY cc_group, machine ORDER BY cc_group, machine`);
}

/** Standardized reason of grouped events (migration 015); null columns when unclassified. Absent on rows built by hand. */
export interface StdColumns {
  std_id?: number | null;
  std_name?: string | null;
  std_planned?: number | null;
  std_treatment?: 'availability_loss' | 'performance_loss' | 'excluded' | null;
  std_category?: string | null;
  std_department?: string | null;
  std_loss?: string | null;
}
export interface DayRow extends StdColumns {
  date: string;
  machine: string;
  status: string | null;
  reason: string | null;
  events: number;
  hours: number | null;
  /** Longest single event of the group (absent on rows built by hand). */
  max_hours?: number | null;
}
/** Hours and events per start date, machine, status and reason. */
export async function eventsDaily(db: DbAdapter, f: ProdFilter): Promise<DayRow[]> {
  const w = whereFor('events', f);
  return db.select<DayRow>(`
    SELECT f.start_date AS date, f.machine, f.status, f.downtime_reason AS reason, COUNT(*) AS events, SUM(f.elapsed_hours) AS hours, MAX(f.elapsed_hours) AS max_hours, ${CLASS_COLUMNS}
    FROM prod_v_events f ${classJoin()} WHERE ${w.sql}
    GROUP BY f.start_date, f.machine, f.status, f.downtime_reason, ${CLASS_GROUP} ORDER BY f.start_date`, w.params);
}

export interface HourRow extends DayRow {
  /** Start hour on the event clock ("00"–"23"), null when the start time is blank. */
  hh: string | null;
}
/** Hours per start date and start hour (for shifts: the event clock moves by whole hours, shifts start on the hour). */
export async function eventsByStartHour(db: DbAdapter, f: ProdFilter): Promise<HourRow[]> {
  const w = whereFor('events', f);
  return db.select<HourRow>(`
    SELECT f.start_date AS date, substr(f.start_hms, 1, 2) AS hh, f.machine, f.status, f.downtime_reason AS reason, COUNT(*) AS events, SUM(f.elapsed_hours) AS hours, ${CLASS_COLUMNS}
    FROM prod_v_events f ${classJoin()} WHERE ${w.sql}
    GROUP BY f.start_date, substr(f.start_hms, 1, 2), f.machine, f.status, f.downtime_reason, ${CLASS_GROUP}`, w.params);
}

export interface EventRow {
  snapshot_id: number;
  row_number: number;
  machine: string;
  order_num: string | null;
  item: string | null;
  item_desc: string | null;
  start_date: string;
  start_hms: string | null;
  stop_hms: string | null;
  hours: number | null;
  status: string | null;
  reason: string | null;
  crosses_midnight: number;
  /** Program linked to the event's order or stock item (program-link.ts), null when none. */
  program: string | null;
  program_source: ProgramSource | null;
  /** Standardized reason of a DownTime event; null when unclassified or not DownTime. */
  std_name?: string | null;
}
export type EventListKind = 'reason' | 'standard' | 'long' | 'no_duration' | 'no_reason' | 'program';
export interface EventListQuery {
  kind: EventListKind;
  /** Optional exact match for an unplanned-only reason ranking; existing drilldowns keep their scope. */
  unplannedOnly?: boolean;
  /** For kind 'reason': the reason (null: DownTime without a reason). */
  reason?: string | null;
  /** For kind 'standard': DownTime of a standardized reason (null: unclassified DownTime). */
  standardId?: number | null;
  /** For kind 'program': unplanned downtime of the program (null: events without a linked program). */
  program?: string | null;
  limit?: number;
  offset?: number;
}
const LINK = programLink('f.order_num', 'f.item');
/** Unplanned downtime by the classification (downtime-class-sql.ts); queries using it join classJoin(). */
const UNPLANNED = UNPLANNED_SQL();

function baseListWhere(q: EventListQuery): { sql: string; params: SqlValue[] } {
  switch (q.kind) {
    case 'program':
      return q.program === null || q.program === undefined
        ? { sql: `${UNPLANNED} AND ${LINK.program} IS NULL`, params: [] }
        : { sql: `${UNPLANNED} AND ${LINK.program} = ?`, params: [q.program] };
    case 'standard':
      return q.standardId === null || q.standardId === undefined
        ? { sql: "f.status = 'DownTime' AND dr.id IS NULL", params: [] }
        : { sql: "f.status = 'DownTime' AND dr.id = ?", params: [q.standardId] };
    case 'reason':
      return q.reason === null || q.reason === undefined
        ? { sql: "f.status = 'DownTime' AND f.downtime_reason IS NULL", params: [] }
        : { sql: "f.status = 'DownTime' AND f.downtime_reason = ?", params: [q.reason] };
    case 'long':
      return { sql: 'f.elapsed_hours > 24', params: [] };
    case 'no_duration':
      return { sql: 'f.elapsed_hours IS NULL', params: [] };
    case 'no_reason':
      return { sql: "f.status = 'DownTime' AND f.downtime_reason IS NULL", params: [] };
  }
}
function listWhere(q: EventListQuery): { sql: string; params: SqlValue[] } {
  const w=baseListWhere(q);
  return q.unplannedOnly?{sql:`(${w.sql}) AND (${UNPLANNED})`,params:w.params}:w;
}
/** Single events of a reason or of a data issue, longest first, with their source row. */
export async function eventList(db: DbAdapter, f: ProdFilter, q: EventListQuery): Promise<{ rows: EventRow[]; total: number; hours: number }> {
  const w = whereFor('events', f);
  const l = listWhere(q);
  const [rows, totals] = await Promise.all([
    db.select<EventRow>(`
      SELECT f.snapshot_id, f.row_number, f.machine, f.order_num, f.item, f.item_desc, f.start_date, f.start_hms, f.stop_hms, f.elapsed_hours AS hours,
        f.status, f.downtime_reason AS reason, f.crosses_midnight, ${LINK.select}, dr.name AS std_name
      FROM prod_v_events f ${LINK.joins} ${classJoin()} WHERE ${w.sql} AND ${l.sql}
      ORDER BY f.elapsed_hours IS NULL, f.elapsed_hours DESC, f.start_date, f.start_hms LIMIT ? OFFSET ?`, [...w.params, ...l.params, q.limit ?? 100, q.offset ?? 0]),
    db.select<{ total: number; hours: number | null }>(
      `SELECT COUNT(*) AS total, SUM(f.elapsed_hours) AS hours FROM prod_v_events f ${q.kind === 'program' ? LINK.joins : ''} ${classJoin()} WHERE ${w.sql} AND ${l.sql}`,
      [...w.params, ...l.params],
    ),
  ]);
  return { rows, total: Number(totals[0]?.total ?? 0), hours: Number(totals[0]?.hours ?? 0) };
}

export interface ReasonOrderRow {
  machine: string;
  order_num: string | null;
  item: string | null;
  item_desc: string | null;
  events: number;
  hours: number | null;
  program: string | null;
  program_source: ProgramSource | null;
}
/** Orders with the most hours of one downtime reason, with their linked program. */
export async function reasonOrders(db: DbAdapter, f: ProdFilter, reason: string | null, limit = 15): Promise<ReasonOrderRow[]> {
  const w = whereFor('events', f);
  const r = reason === null ? { sql: 'f.downtime_reason IS NULL', params: [] as SqlValue[] } : { sql: 'f.downtime_reason = ?', params: [reason] as SqlValue[] };
  const link = programLink('o.order_num', 'o.item');
  return db.select<ReasonOrderRow>(`
    SELECT o.*, ${link.select} FROM (
      SELECT f.machine, f.order_num, f.item, MIN(f.item_desc) AS item_desc, COUNT(*) AS events, SUM(f.elapsed_hours) AS hours
      FROM prod_v_events f WHERE ${w.sql} AND f.status = 'DownTime' AND ${r.sql}
      GROUP BY f.machine, f.order_num, f.item ORDER BY hours DESC LIMIT ?
    ) o ${link.joins} ORDER BY o.hours DESC`, [...w.params, ...r.params, limit]);
}

export interface ProgramEventRow extends StdColumns {
  program: string | null;
  program_source: ProgramSource | null;
  machine: string;
  status: string | null;
  reason: string | null;
  events: number;
  hours: number | null;
}
/**
 * Hours and events per linked program, machine, status and reason. Events are first summed per order and item (so the
 * program is looked up once per order), then grouped; no event is counted twice and none is dropped (unlinked events
 * come back with a null program).
 */
export async function eventsByProgram(db: DbAdapter, f: ProdFilter): Promise<ProgramEventRow[]> {
  const w = whereFor('events', f);
  const link = programLink('e.order_num', 'e.item');
  return db.select<ProgramEventRow>(`
    WITH e AS (
      SELECT f.order_num, f.item, f.machine, f.status, f.downtime_reason AS reason, COUNT(*) AS events, SUM(f.elapsed_hours) AS hours, ${CLASS_COLUMNS}
      FROM prod_v_events f ${classJoin()} WHERE ${w.sql}
      GROUP BY f.order_num, f.item, f.machine, f.status, f.downtime_reason, ${CLASS_GROUP}
    ), linked AS (
      SELECT e.*, ${link.select} FROM e ${link.joins}
    )
    SELECT program, program_source, machine, status, reason, SUM(events) AS events, SUM(hours) AS hours, std_id, std_name, std_planned, std_treatment, std_category, std_department, std_loss
    FROM linked GROUP BY program, program_source, machine, status, reason, std_id, std_name, std_planned, std_treatment, std_category, std_department, std_loss`, w.params);
}

/** Distinct orders with unplanned downtime per linked program (an order counts once, whatever its reasons). */
export async function programOrderCounts(db: DbAdapter, f: ProdFilter): Promise<{ program: string | null; orders: number }[]> {
  const w = whereFor('events', f);
  const link = programLink('e.order_num', 'e.item');
  return db.select<{ program: string | null; orders: number }>(`
    WITH e AS (
      SELECT DISTINCT f.order_num, f.item FROM prod_v_events f ${classJoin()} WHERE ${w.sql} AND ${UNPLANNED} AND f.order_num IS NOT NULL
    )
    SELECT ${link.program} AS program, COUNT(DISTINCT e.order_num) AS orders FROM e ${link.joins} GROUP BY 1`, w.params);
}

/** Orders with the most hours of an event list (a reason or a program), with their linked program. */
export async function topOrders(db: DbAdapter, f: ProdFilter, q: EventListQuery, limit = 10): Promise<ReasonOrderRow[]> {
  const w = whereFor('events', f);
  const l = listWhere(q);
  const link = programLink('o.order_num', 'o.item');
  return db.select<ReasonOrderRow>(`
    SELECT o.*, ${link.select} FROM (
      SELECT f.machine, f.order_num, f.item, MIN(f.item_desc) AS item_desc, COUNT(*) AS events, SUM(f.elapsed_hours) AS hours
      FROM prod_v_events f ${q.kind === 'program' ? LINK.joins : ''} ${classJoin()} WHERE ${w.sql} AND ${l.sql}
      GROUP BY f.machine, f.order_num, f.item ORDER BY hours DESC LIMIT ?
    ) o ${link.joins} ORDER BY o.hours DESC`, [...w.params, ...l.params, limit]);
}

/** Single events with start time and classification, for the production time model (services/productivity/time-model.ts). */
export interface TimedEventRow extends StdColumns {
  machine: string;
  date: string;
  start: string | null;
  hours: number | null;
  status: string | null;
  reason: string | null;
}
export async function timedEvents(db: DbAdapter, f: ProdFilter): Promise<TimedEventRow[]> {
  const w = whereFor('events', f);
  return db.select<TimedEventRow>(`
    SELECT f.machine, f.start_date AS date, f.start_hms AS start, f.elapsed_hours AS hours, f.status, f.downtime_reason AS reason, ${CLASS_COLUMNS}
    FROM prod_v_events f ${classJoin()} WHERE ${w.sql}`, w.params);
}
