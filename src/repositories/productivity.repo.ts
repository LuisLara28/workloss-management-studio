import type { DbAdapter, SqlValue, Statement } from '@/database/adapter';
import { CONTRACTS, CONTRACT_VERSION, normalizeSetupDoc, type SourceId } from '@/services/productivity/contracts';
import { PARSER_VERSION } from '@/services/productivity/tsv';
import type { Evaluation, NormalizedRow } from '@/services/productivity/validate';

/**
 * Storage of productivity snapshots (migration 011). One import of one manifest is one transaction: the snapshot,
 * its raw rows, facts, anomalies, the activation and the log commit together or not at all, so a failed or
 * interrupted import leaves the previous active data exactly as it was.
 */

export type SnapshotStatus = 'active' | 'superseded' | 'rejected' | 'review';
export interface SnapshotRow {
  id: number;
  source: SourceId;
  report_name: string | null;
  folder: string;
  file_name: string | null;
  sha256: string | null;
  size_bytes: number | null;
  period_start: string | null;
  period_end: string | null;
  period_key: string | null;
  downloaded_at: string | null;
  scope: 'row_verified' | 'manually_confirmed' | null;
  status: SnapshotStatus;
  status_reason: string | null;
  errors: string | null;
  header: string | null;
  manifest: string | null;
  parser_version: string;
  contract_version: number;
  physical_rows: number | null;
  detail_rows: number | null;
  excluded_rows: number | null;
  observed_date_min: string | null;
  observed_date_max: string | null;
  imported_at: string;
  activated_at: string | null;
  superseded_at: string | null;
  superseded_by: number | null;
}

const SNAPSHOT: SqlValue = { $insertId: 1 };
/** Keeps every statement well under SQLite's smallest parameter limit (999). */
const MAX_PARAMS = 900;

function insertMany(table: string, columns: string[], rows: SqlValue[][], rowSql?: string): Statement[] {
  if (!rows.length) return [];
  const per = Math.max(1, Math.floor(MAX_PARAMS / Math.max(1, rows[0]!.length)));
  const tuple = rowSql ?? `(${columns.map(() => '?').join(', ')})`;
  const out: Statement[] = [];
  for (let i = 0; i < rows.length; i += per) {
    const part = rows.slice(i, i + per);
    out.push({ sql: `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${part.map(() => tuple).join(', ')}`, params: part.flat() });
  }
  return out;
}

const RAW_ID = '(SELECT id FROM prod_raw_rows WHERE snapshot_id = ? AND row_number = ?)';
const v = (r: NormalizedRow, key: string): SqlValue => (r.values[key] === undefined ? null : r.values[key]!);

function factStatements(ev: Evaluation): Statement[] {
  const rows = ev.rows.filter((r) => r.detail);
  const contract = CONTRACTS[ev.source];
  const prov = (r: NormalizedRow): SqlValue[] => [SNAPSHOT, SNAPSHOT, r.rowNumber, r.rowNumber];
  const provCols = ['snapshot_id', 'raw_row_id', 'row_number'];
  const provSql = `?, ${RAW_ID}, ?`;
  const plain = (table: string, keys: string[], extra?: (r: NormalizedRow) => SqlValue[], extraCols: string[] = []) =>
    insertMany(table, [...provCols, ...keys, ...extraCols], rows.map((r) => [...prov(r), ...keys.map((k) => v(r, k)), ...(extra?.(r) ?? [])]),
      `(${provSql}, ${[...keys, ...extraCols].map(() => '?').join(', ')})`);
  const keys = contract.columns.map((c) => c.key);
  switch (ev.source) {
    case 'oee':
      return plain('prod_fact_oee', keys);
    case 'events': {
      const k = keys.filter((x) => x !== 'start_time' && x !== 'stop_time');
      return plain('prod_fact_events', k, (r) => {
        const s = r.values.start_time ?? null, e = r.values.stop_time ?? null;
        const raw = (i: number) => r.fields[i]!.trim() || null;
        return [raw(4), raw(5), s, e, typeof s === 'string' && typeof e === 'string' && e < s ? 1 : 0];
      }, ['start_time', 'stop_time', 'start_hms', 'stop_hms', 'crosses_midnight']);
    }
    case 'inspection': {
      // run_date_key / run_date_display keep their own formats (YYYYMMDD, MM/DD/YYYY); run_date is the canonical date,
      // set only after both parsed to the same day (validate.ts).
      const k = keys.filter((x) => x !== 'run_date_key' && x !== 'run_date_display');
      return plain('prod_fact_inspection', k, (r) => [r.fields[4]!.trim(), r.fields[5]!.trim(), r.values.run_date_key ?? null], ['run_date_key', 'run_date_display', 'run_date']);
    }
    case 'rolls':
      return plain('prod_fact_rolls', keys);
    case 'setup': {
      const out = plain('prod_setup_rows', keys, (r) => [normalizeSetupDoc(typeof r.values.setup_doc === 'string' ? r.values.setup_doc : null)], ['setup_doc_norm']);
      // Distinct order/item/document links: filters use EXISTS on this table and never multiply a metric.
      out.push({
        sql: `INSERT OR IGNORE INTO prod_bridge_order_setup (snapshot_id, order_num, stock_item, setup_doc_norm)
              SELECT DISTINCT snapshot_id, order_num, COALESCE(stock_item, ''), setup_doc_norm FROM prod_setup_rows
              WHERE snapshot_id = ? AND setup_doc_norm IS NOT NULL`,
        params: [SNAPSHOT],
      });
      return out;
    }
  }
}

export interface PlannedImport {
  ev: Evaluation;
  status: SnapshotStatus;
  reason: string | null;
  /** Active snapshot this one replaces (same source and month). */
  replaces: SnapshotRow | null;
  runId: string;
  outcome: 'activated' | 'replaced' | 'superseded' | 'rejected' | 'review';
  message: string;
  details?: Record<string, unknown>;
  /** Raw rows and facts are stored for active, superseded and review snapshots; a rejected file keeps its reasons only. */
  storeRows: boolean;
}

/** The statements of one import, in order. Statement 1 inserts the snapshot ($insertId 1 = its id). */
export function importStatements(p: PlannedImport): Statement[] {
  const ev = p.ev;
  const s: Statement[] = [];
  // 0: the replaced snapshot steps aside first (one active per source and month, enforced by a unique index). With
  // nothing to replace it is a statement that changes nothing and returns no rows: the desktop runs every statement of
  // a transaction as an execute, which refuses a SELECT.
  s.push(
    p.replaces
      ? { sql: "UPDATE prod_snapshots SET status = 'superseded', superseded_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'active'", params: [p.replaces.id] }
      : { sql: 'UPDATE prod_snapshots SET status = status WHERE 0', params: [] },
  );
  s.push({
    sql: `INSERT INTO prod_snapshots (source, report_name, folder, file_name, sha256, size_bytes, period_start, period_end, period_key, downloaded_at,
            manifest, scope, status, status_reason, errors, header, parser_version, contract_version, physical_rows, detail_rows, excluded_rows,
            observed_date_min, observed_date_max, activated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'active' THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') END)`,
    params: [
      ev.source, ev.manifest?.report ?? null, ev.folder, ev.fileName, ev.sha256, ev.sizeBytes, ev.periodStart, ev.periodEnd, ev.periodKey, ev.downloadedAt,
      safeJson(ev.manifestText), ev.scope, p.status, p.reason, ev.issues.length ? JSON.stringify(ev.issues) : null, ev.header.length ? JSON.stringify(ev.header) : null,
      PARSER_VERSION, CONTRACT_VERSION, p.storeRows ? ev.physicalRows : null, p.storeRows ? ev.detailRows : null, p.storeRows ? ev.excludedRows : null,
      ev.observedMin, ev.observedMax, p.status,
    ],
  });
  if (p.replaces) s.push({ sql: 'UPDATE prod_snapshots SET superseded_by = ? WHERE id = ?', params: [SNAPSHOT, p.replaces.id] });
  if (p.storeRows) {
    s.push(...insertMany('prod_raw_rows', ['snapshot_id', 'row_number', 'fields', 'is_detail', 'exclusion'],
      ev.rows.map((r) => [SNAPSHOT, r.rowNumber, JSON.stringify(r.fields), r.detail ? 1 : 0, r.exclusion])));
    s.push(...factStatements(ev));
    s.push(...insertMany('prod_anomalies', ['snapshot_id', 'source', 'code', 'severity', 'raw_row_id', 'row_number', 'machine', 'order_num', 'item', 'date', 'value', 'message'],
      ev.anomalies.map((a) => [SNAPSHOT, ev.source, a.code, a.severity, SNAPSHOT, a.rowNumber, a.rowNumber, a.machine ?? null, a.order ?? null, a.item ?? null, a.date ?? null, a.value ?? null, a.message]),
      `(?, ?, ?, ?, (SELECT id FROM prod_raw_rows WHERE snapshot_id = ? AND row_number = ?), ?, ?, ?, ?, ?, ?, ?)`));
  }
  s.push({
    sql: 'INSERT INTO prod_import_log (run_id, source, folder, snapshot_id, outcome, message, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
    params: [p.runId, ev.source, ev.folder, SNAPSHOT, p.outcome, p.message, p.details ? JSON.stringify(p.details) : null],
  });
  return s;
}

function safeJson(text: string): string | null {
  try {
    return JSON.stringify(JSON.parse(text));
  } catch {
    return null;
  }
}

export async function logOnly(db: DbAdapter, runId: string, source: SourceId, folder: string, snapshotId: number | null, outcome: 'unchanged' | 'failed' | 'skipped', message: string, details?: Record<string, unknown>) {
  await db.execute('INSERT INTO prod_import_log (run_id, source, folder, snapshot_id, outcome, message, details) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    runId, source, folder, snapshotId, outcome, message, details ? JSON.stringify(details) : null,
  ]);
}

// Reads -----------------------------------------------------------------------------------------------------------

export async function snapshotByFolder(db: DbAdapter, source: SourceId, folder: string): Promise<SnapshotRow | null> {
  return (await db.select<SnapshotRow>('SELECT * FROM prod_snapshots WHERE source = ? AND folder = ?', [source, folder]))[0] ?? null;
}
export async function snapshotsByHash(db: DbAdapter, source: SourceId, sha: string, start: string | null, end: string | null): Promise<SnapshotRow[]> {
  return db.select<SnapshotRow>('SELECT * FROM prod_snapshots WHERE source = ? AND sha256 = ? AND period_start IS ? AND period_end IS ? ORDER BY id', [source, sha, start, end]);
}
export async function activeSnapshot(db: DbAdapter, source: SourceId, periodKey: string): Promise<SnapshotRow | null> {
  return (await db.select<SnapshotRow>("SELECT * FROM prod_snapshots WHERE source = ? AND period_key = ? AND status = 'active'", [source, periodKey]))[0] ?? null;
}

export interface SnapshotListRow extends SnapshotRow {
  anomalies_info: number;
  anomalies_warning: number;
  anomalies_critical: number;
}
export async function listSnapshots(db: DbAdapter): Promise<SnapshotListRow[]> {
  return db.select<SnapshotListRow>(`
    SELECT s.*,
      (SELECT COUNT(*) FROM prod_anomalies a WHERE a.snapshot_id = s.id AND a.severity = 'info') AS anomalies_info,
      (SELECT COUNT(*) FROM prod_anomalies a WHERE a.snapshot_id = s.id AND a.severity = 'warning') AS anomalies_warning,
      (SELECT COUNT(*) FROM prod_anomalies a WHERE a.snapshot_id = s.id AND a.severity = 'critical') AS anomalies_critical
    FROM prod_snapshots s ORDER BY s.source, s.period_start, s.downloaded_at, s.id`);
}

export interface AnomalyGroup {
  source: SourceId;
  code: string;
  severity: 'info' | 'warning' | 'critical';
  period_key: string | null;
  count: number;
  example: string;
}
/** Anomalies of the active snapshots, grouped by source, code and month. */
export async function anomalyGroups(db: DbAdapter): Promise<AnomalyGroup[]> {
  return db.select<AnomalyGroup>(`
    SELECT a.source, a.code, a.severity, s.period_key, COUNT(*) AS count, MIN(a.message) AS example
    FROM prod_anomalies a JOIN prod_snapshots s ON s.id = a.snapshot_id AND s.status = 'active'
    GROUP BY a.source, a.code, a.severity, s.period_key
    ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, a.source, a.code, s.period_key`);
}

export interface AnomalyRow {
  id: number;
  snapshot_id: number;
  source: SourceId;
  code: string;
  severity: string;
  raw_row_id: number | null;
  row_number: number | null;
  machine: string | null;
  order_num: string | null;
  item: string | null;
  date: string | null;
  value: number | null;
  message: string;
  period_key: string | null;
  folder: string;
}
export async function anomalies(db: DbAdapter, f: { source?: SourceId; code?: string; periodKey?: string | null; snapshotId?: number; limit?: number; offset?: number }): Promise<AnomalyRow[]> {
  const where: string[] = [];
  const params: SqlValue[] = [];
  if (f.snapshotId !== undefined) {
    where.push('a.snapshot_id = ?');
    params.push(f.snapshotId);
  } else where.push("s.status = 'active'");
  if (f.source) { where.push('a.source = ?'); params.push(f.source); }
  if (f.code) { where.push('a.code = ?'); params.push(f.code); }
  if (f.periodKey !== undefined) { where.push('s.period_key IS ?'); params.push(f.periodKey); }
  params.push(f.limit ?? 200, f.offset ?? 0);
  return db.select<AnomalyRow>(`
    SELECT a.*, s.period_key, s.folder FROM prod_anomalies a JOIN prod_snapshots s ON s.id = a.snapshot_id
    WHERE ${where.join(' AND ')} ORDER BY a.snapshot_id, a.row_number LIMIT ? OFFSET ?`, params);
}

export interface SourceRow {
  snapshot_id: number;
  row_number: number;
  fields: string[];
  is_detail: boolean;
  exclusion: string | null;
}
/** Original rows (field texts as read) with the header of their snapshot, for drill-through. */
export async function sourceRows(db: DbAdapter, snapshotId: number, rowNumbers: number[]): Promise<{ header: string[]; folder: string; rows: SourceRow[] }> {
  const snap = (await db.select<{ header: string | null; folder: string }>('SELECT header, folder FROM prod_snapshots WHERE id = ?', [snapshotId]))[0];
  if (!snap || !rowNumbers.length) return { header: snap?.header ? JSON.parse(snap.header) : [], folder: snap?.folder ?? '', rows: [] };
  const rows = await db.select<{ snapshot_id: number; row_number: number; fields: string; is_detail: number; exclusion: string | null }>(
    `SELECT snapshot_id, row_number, fields, is_detail, exclusion FROM prod_raw_rows WHERE snapshot_id = ? AND row_number IN (${rowNumbers.map(() => '?').join(', ')}) ORDER BY row_number`,
    [snapshotId, ...rowNumbers],
  );
  return {
    header: snap.header ? JSON.parse(snap.header) : [],
    folder: snap.folder,
    rows: rows.map((r) => ({ snapshot_id: r.snapshot_id, row_number: r.row_number, fields: JSON.parse(r.fields), is_detail: Boolean(r.is_detail), exclusion: r.exclusion })),
  };
}

/** Rows kept in the raw audit but not counted as facts (the setup total row), with the reason. */
export async function excludedRows(db: DbAdapter, snapshotId: number): Promise<number[]> {
  return (await db.select<{ row_number: number }>('SELECT row_number FROM prod_raw_rows WHERE snapshot_id = ? AND is_detail = 0 ORDER BY row_number LIMIT 50', [snapshotId])).map((r) => r.row_number);
}

/** Source rows behind one machine / order / date key of the run-hours reconciliation (active snapshots only). */
export async function runKeyRows(db: DbAdapter, key: { machine: string; orderNum: string; date: string }): Promise<{ source: 'oee' | 'events'; snapshot_id: number; row_number: number }[]> {
  return db.select(`
    SELECT 'oee' AS source, snapshot_id, row_number FROM prod_v_oee WHERE machine = ? AND order_num IS ? AND run_date = ?
    UNION ALL
    SELECT 'events', snapshot_id, row_number FROM prod_v_events WHERE machine = ? AND order_num IS ? AND start_date = ? AND status = 'Running'
    ORDER BY 1, 2, 3`, [key.machine, key.orderNum, key.date, key.machine, key.orderNum, key.date]);
}

export interface ImportLogRow {
  id: number;
  run_id: string;
  source: SourceId;
  folder: string | null;
  snapshot_id: number | null;
  outcome: string;
  message: string;
  details: string | null;
  at: string;
}
export async function importLog(db: DbAdapter, limit = 200, folder?: string): Promise<ImportLogRow[]> {
  if (folder !== undefined) return db.select<ImportLogRow>('SELECT * FROM prod_import_log WHERE folder = ? ORDER BY id DESC LIMIT ?', [folder, limit]);
  return db.select<ImportLogRow>('SELECT * FROM prod_import_log ORDER BY id DESC LIMIT ?', [limit]);
}

/** Counts of active rows per source, from the facts themselves (not from the snapshot record). */
export async function activeCounts(db: DbAdapter): Promise<{ source: SourceId; period_key: string; rows: number }[]> {
  return db.select(`
    SELECT 'oee' AS source, period_key, COUNT(*) AS rows FROM prod_v_oee GROUP BY period_key
    UNION ALL SELECT 'events', period_key, COUNT(*) FROM prod_v_events GROUP BY period_key
    UNION ALL SELECT 'inspection', period_key, COUNT(*) FROM prod_v_inspection GROUP BY period_key
    UNION ALL SELECT 'rolls', period_key, COUNT(*) FROM prod_v_rolls GROUP BY period_key
    UNION ALL SELECT 'setup', period_key, COUNT(*) FROM prod_v_setup GROUP BY period_key
    ORDER BY 1, 2`);
}

/** Sums of the numeric columns of a snapshot's facts, for the change log of a replacement. */
export async function factTotals(db: DbAdapter, source: SourceId, snapshotId: number): Promise<Record<string, number | null>> {
  const table = { oee: 'prod_fact_oee', events: 'prod_fact_events', inspection: 'prod_fact_inspection', rolls: 'prod_fact_rolls', setup: 'prod_setup_rows' }[source];
  const cols = CONTRACTS[source].columns.filter((c) => c.kind === 'num').map((c) => c.key);
  const rows = await db.select<Record<string, number | null>>(`SELECT COUNT(*) AS rows, ${cols.map((c) => `SUM(${c}) AS ${c}`).join(', ')} FROM ${table} WHERE snapshot_id = ?`, [snapshotId]);
  return rows[0] ?? {};
}

// Source-scoped lock ---------------------------------------------------------------------------------------------

const STALE_MINUTES = 15;
export async function acquireLock(db: DbAdapter, source: SourceId, owner: string): Promise<boolean> {
  await db.execute(`DELETE FROM prod_locks WHERE source = ? AND locked_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-${STALE_MINUTES} minutes')`, [source]);
  const r = await db.execute('INSERT OR IGNORE INTO prod_locks (source, owner) VALUES (?, ?)', [source, owner]);
  return r.rowsAffected === 1;
}
export async function releaseLock(db: DbAdapter, source: SourceId, owner: string): Promise<void> {
  await db.execute('DELETE FROM prod_locks WHERE source = ? AND owner = ?', [source, owner]);
}

/** Activates a snapshot held for review once its scope is confirmed by a person (setup without manifest confirmation). */
export function confirmScopeStatements(snapshot: SnapshotRow, current: SnapshotRow | null, runId: string): Statement[] {
  const s: Statement[] = [];
  if (current) s.push({ sql: "UPDATE prod_snapshots SET status = 'superseded', superseded_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), superseded_by = ? WHERE id = ? AND status = 'active'", params: [snapshot.id, current.id] });
  s.push({
    sql: "UPDATE prod_snapshots SET status = 'active', scope = 'manually_confirmed', status_reason = 'Scope confirmed in the app', activated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'review' AND period_key IS NOT NULL",
    params: [snapshot.id],
  });
  s.push({
    sql: 'INSERT INTO prod_import_log (run_id, source, folder, snapshot_id, outcome, message) VALUES (?, ?, ?, ?, ?, ?)',
    params: [runId, snapshot.source, snapshot.folder, snapshot.id, current ? 'replaced' : 'activated', 'Scope confirmed by a user; snapshot activated.'],
  });
  return s;
}

/** How current each productivity source is: the last day its active snapshots cover and when they were imported. */
export async function productivityFreshness(db: DbAdapter): Promise<{ source: SourceId; through: string | null; importedAt: string | null }[]> {
  return db.select(
    `SELECT source, max(coalesce(observed_date_max, period_end)) AS through, max(imported_at) AS importedAt
     FROM prod_snapshots WHERE status = 'active' GROUP BY source ORDER BY source`,
  );
}
