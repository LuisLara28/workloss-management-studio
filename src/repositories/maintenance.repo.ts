/**
 * Database upkeep. Versions up to 1.0.0 kept a copy of every source column with each imported defect row
 * (`defect_records.raw_data`). The app never reads it, and with daily Jomar exports it made the file grow by
 * megabytes a day. Compacting clears those copies and rewrites the file; every figure stays the same.
 */
import type { DbAdapter } from '@/database/adapter';
import { ONE_DIGIT_DATE_FIX } from '@/database/migrations/007_one_digit_file_dates';

export interface StorageStats {
  /** Bytes of empty pages inside the file (returned to the disk by compacting). */
  freeBytes: number;
  /** Defect rows that still carry a copy of their source columns. */
  rowsWithSourceCopy: number;
}

export async function storageStats(db: DbAdapter): Promise<StorageStats> {
  const r = (
    await db.select<{ free: number; raw: number }>(
      `SELECT (SELECT freelist_count FROM pragma_freelist_count()) * (SELECT page_size FROM pragma_page_size()) AS free,
              (SELECT COUNT(*) FROM defect_records WHERE raw_data IS NOT NULL) AS raw`,
    )
  )[0];
  return { freeBytes: Number(r?.free ?? 0), rowsWithSourceCopy: Number(r?.raw ?? 0) };
}

/** Clears the unused source copies and rewrites the file (VACUUM). Run a backup first. */
export async function compactDatabase(db: DbAdapter): Promise<void> {
  const before = await storageStats(db);
  await db.transaction([
    { sql: 'UPDATE defect_records SET raw_data = NULL WHERE raw_data IS NOT NULL' },
    {
      sql: "INSERT INTO audit_logs (entity_type, entity_id, operation, summary) VALUES ('database', NULL, 'update', ?)",
      params: [`Database compacted: source copies cleared from ${before.rowsWithSourceCopy} defect rows`],
    },
  ]);
  await db.execute('VACUUM');
}

/**
 * Defect days stored before 1.0.1 that no Jomar export has refreshed as a snapshot yet. Version 1.0.0 added changed
 * rows of every export next to the old ones, so these days can hold repeated rows until an export covering them is
 * imported again.
 */
export async function defectDaysToRefresh(db: DbAdapter): Promise<{ days: number; first: string | null; last: string | null }> {
  const r = (
    await db.select<{ n: number; first: string | null; last: string | null }>(
      `SELECT COUNT(*) AS n, MIN(d) AS first, MAX(d) AS last FROM (
         SELECT DISTINCT defect_date AS d FROM defect_records
         WHERE is_demo = 0 AND defect_date IS NOT NULL AND defect_date NOT IN (SELECT defect_date FROM defect_snapshot_days))`,
    )
  )[0];
  return { days: Number(r?.n ?? 0), first: r?.first ?? null, last: r?.last ?? null };
}

/**
 * Jomar files imported by versions before 1.0.4 skipped the rows whose order was not imported yet (for example when
 * the Jomar files were imported before the Cognos files). Importing such a file again keeps those rows. A file counts
 * here until a later import of the same file exists.
 */
export async function defectFilesWithSkippedRows(db: DbAdapter): Promise<{ files: number; rows: number }> {
  const r = (
    await db.select<{ files: number; rows: number | null }>(
      `SELECT COUNT(DISTINCT b.id) AS files, COUNT(*) AS rows
       FROM import_errors e JOIN import_batches b ON b.id = e.import_batch_id
       WHERE e.kind = 'unmatched' AND b.status = 'completed' AND b.kind = 'defect_detail'
         AND NOT EXISTS (SELECT 1 FROM import_batches n WHERE n.id > b.id AND n.status = 'completed' AND n.file_hash = b.file_hash)`,
    )
  )[0];
  return { files: Number(r?.files ?? 0), rows: Number(r?.rows ?? 0) };
}


/**
 * Cognos files imported after the files that were dated with the import day (one-digit month, fixed by migration 7):
 * their rows for the orders of those files were skipped as older snapshots, so they need to be imported again.
 * A file counts until a later import of the same file (same content or same name) exists.
 */
export async function cognosFilesToReimport(db: DbAdapter): Promise<{ files: number; from: string | null }> {
  const r = (
    await db.select<{ files: number; first: string | null }>(
      `WITH fixed AS (
         SELECT MAX(json_extract(changes, '$.to')) AS last_fixed, MIN(created_at) AS at FROM audit_logs WHERE summary = ?
       )
       SELECT COUNT(*) AS files, MIN(b.report_date) AS first
       FROM import_batches b, fixed
       WHERE fixed.last_fixed IS NOT NULL AND b.kind = 'workloss_detail' AND b.status = 'completed'
         AND b.report_date > fixed.last_fixed AND b.imported_at < fixed.at
         AND NOT EXISTS (SELECT 1 FROM import_batches n WHERE n.id > b.id AND n.status = 'completed' AND (n.file_hash = b.file_hash OR n.file_name = b.file_name))`,
      [ONE_DIGIT_DATE_FIX],
    )
  )[0];
  return { files: Number(r?.files ?? 0), from: r?.first ?? null };
}
