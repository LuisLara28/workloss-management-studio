import type { Migration } from '../migrator';

const DATE = (col: string) => `${col} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'`;

/** File name without its extension, for the file types the importer reads. */
const BASE = `CASE
  WHEN lower(file_name) GLOB '*.csv' OR lower(file_name) GLOB '*.txt' OR lower(file_name) GLOB '*.tsv' OR lower(file_name) GLOB '*.xls'
    THEN substr(file_name, 1, length(file_name) - 4)
  WHEN lower(file_name) GLOB '*.xlsx' OR lower(file_name) GLOB '*.xlsm' THEN substr(file_name, 1, length(file_name) - 5)
  ELSE file_name END`;

/**
 * Version 4, fixes found reviewing 1.0.0 with real data (2026-12-02):
 * - `machines.in_analysis`: machines left out of every Workloss figure, list and report. The importer's fallback
 *   machine UNKNOWN (orders without a machine, usually not produced yet) starts hidden.
 * - Indexes for defect days and a covering index for defect sums per order (the order list read every defect row).
 * - `import_errors.kind`: rows skipped because their order is not imported yet are "unmatched", not errors.
 * - `defect_snapshot_days`: which Jomar export last replaced each defect date. Jomar files are rolling snapshots;
 *   a newer file replaces the defects of the days it covers instead of adding changed rows as new ones.
 * - Report dates of Cognos files named MM-DD-YYYY were not read from the name, so the import date was used.
 *   They are taken from the file name now, for the batches and for the order and cost rows they wrote.
 *   Defect batches also get their file date (needed to know which export is newer).
 */
export const migration004: Migration = {
  version: 4,
  name: 'review_fixes_machines_snapshots_dates',
  up: `
ALTER TABLE machines ADD COLUMN in_analysis INTEGER NOT NULL DEFAULT 1 CHECK (in_analysis IN (0, 1));
UPDATE machines SET in_analysis = 0 WHERE UPPER(code) = 'UNKNOWN';
INSERT INTO audit_logs (entity_type, entity_id, operation, summary)
  SELECT 'machine', id, 'update', 'Hidden from Workloss analysis (orders without a machine)' FROM machines WHERE UPPER(code) = 'UNKNOWN';

ALTER TABLE import_errors ADD COLUMN kind TEXT NOT NULL DEFAULT 'error' CHECK (kind IN ('error', 'unmatched'));
UPDATE import_errors SET kind = 'unmatched' WHERE message LIKE 'Order % is not in the database; row skipped';

CREATE INDEX IF NOT EXISTS idx_defect_records_date ON defect_records(defect_date);
-- Covering index: defect sums per order read the index only, never the (large) rows.
CREATE INDEX IF NOT EXISTS idx_defect_records_order_cost ON defect_records(production_order_id, defect_id, cost, quantity);
DROP INDEX IF EXISTS idx_defect_records_order;
CREATE INDEX IF NOT EXISTS idx_production_orders_date ON production_orders(production_date);

CREATE TABLE defect_snapshot_days (
  id INTEGER PRIMARY KEY,
  defect_date TEXT NOT NULL UNIQUE CHECK (${DATE('defect_date')}),
  snapshot_date TEXT NOT NULL CHECK (${DATE('snapshot_date')}),
  import_batch_id INTEGER REFERENCES import_batches(id) ON DELETE SET NULL
);

CREATE TEMP TABLE fix_dates AS
  SELECT id, kind, report_date AS old_date, imported_at, base,
    CASE
      WHEN base GLOB '*[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' THEN substr(base, -10)
      WHEN base GLOB '*[0-9][0-9]-[0-9][0-9]-[0-9][0-9][0-9][0-9]' THEN
        CASE WHEN CAST(substr(base, -10, 2) AS INTEGER) > 12
          THEN substr(base, -4) || '-' || substr(base, -7, 2) || '-' || substr(base, -10, 2)
          ELSE substr(base, -4) || '-' || substr(base, -10, 2) || '-' || substr(base, -7, 2) END
    END AS new_date
  FROM (SELECT id, kind, report_date, imported_at, ${BASE} AS base FROM import_batches);
DELETE FROM fix_dates WHERE new_date IS NULL OR date(new_date) IS NOT new_date;
-- Cognos batches: only those whose date was the import day (the fallback), and only to an earlier date.
DELETE FROM fix_dates WHERE kind = 'workloss_detail'
  AND (old_date IS NULL OR new_date >= old_date OR old_date NOT IN (date(imported_at), date(imported_at, 'localtime')));
-- Defect batches never stored a date.
DELETE FROM fix_dates WHERE kind = 'defect_detail' AND old_date IS NOT NULL;
DELETE FROM fix_dates WHERE kind NOT IN ('workloss_detail', 'defect_detail');

UPDATE workloss_records SET report_date = (SELECT new_date FROM fix_dates f WHERE f.id = workloss_records.import_batch_id)
  WHERE import_batch_id IN (SELECT id FROM fix_dates WHERE kind = 'workloss_detail')
    AND report_date = (SELECT old_date FROM fix_dates f WHERE f.id = workloss_records.import_batch_id);
UPDATE production_orders SET latest_report_date = (SELECT new_date FROM fix_dates f WHERE f.id = production_orders.import_batch_id)
  WHERE import_batch_id IN (SELECT id FROM fix_dates WHERE kind = 'workloss_detail')
    AND latest_report_date = (SELECT old_date FROM fix_dates f WHERE f.id = production_orders.import_batch_id);
INSERT INTO audit_logs (entity_type, entity_id, operation, summary, changes)
  SELECT 'import_batch', id, 'update', 'Report date taken from the file name', json_object('from', old_date, 'to', new_date)
  FROM fix_dates;
UPDATE import_batches SET report_date = (SELECT new_date FROM fix_dates f WHERE f.id = import_batches.id)
  WHERE id IN (SELECT id FROM fix_dates);
DROP TABLE fix_dates;
`,
};
