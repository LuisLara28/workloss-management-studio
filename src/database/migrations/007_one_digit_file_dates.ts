import type { Migration } from '../migrator';

/** Audit summary of the batches this migration re-dates (read by the Data Management notice). */
export const ONE_DIGIT_DATE_FIX = 'Report date taken from the file name (one-digit month or day)';

/** File name without its extension, for the file types the importer reads. */
const BASE = `CASE
  WHEN lower(file_name) GLOB '*.csv' OR lower(file_name) GLOB '*.txt' OR lower(file_name) GLOB '*.tsv' OR lower(file_name) GLOB '*.xls'
    THEN substr(file_name, 1, length(file_name) - 4)
  WHEN lower(file_name) GLOB '*.xlsx' OR lower(file_name) GLOB '*.xlsm' THEN substr(file_name, 1, length(file_name) - 5)
  ELSE file_name END`;

/**
 * Version 7: Cognos names September files with a one-digit month (Workloss_Full_Detail_9-30-2026.csv). Versions up
 * to 1.0.4 read only two digits, so those batches were dated with the import day, and their orders looked newer than
 * the October and November files: later rows of the same orders were skipped as older snapshots. The dates are taken
 * from the file name now (batches, orders and cost rows they wrote, same rule as migration 4). Importing the later
 * Cognos files again brings the rows that were skipped.
 */
export const migration007: Migration = {
  version: 7,
  name: 'one_digit_file_dates',
  up: `
CREATE TEMP TABLE fix_dates AS
  WITH named AS (
    SELECT id, kind, report_date AS old_date, imported_at, ${BASE} AS base FROM import_batches
  ), tokens AS (
    SELECT id, kind, old_date, imported_at, substr(base, length(rtrim(base, replace(base, '_', ''))) + 1) AS tok FROM named
  ), parts AS (
    SELECT id, kind, old_date, imported_at, tok,
      CAST(substr(tok, 1, instr(tok, '-') - 1) AS INTEGER) AS a,
      substr(tok, instr(tok, '-') + 1) AS rest
    FROM tokens
    WHERE tok GLOB '[0-9]-[0-9]-[0-9][0-9][0-9][0-9]' OR tok GLOB '[0-9]-[0-9][0-9]-[0-9][0-9][0-9][0-9]'
       OR tok GLOB '[0-9][0-9]-[0-9]-[0-9][0-9][0-9][0-9]' OR tok GLOB '[0-9][0-9]-[0-9][0-9]-[0-9][0-9][0-9][0-9]'
  ), dated AS (
    SELECT id, kind, old_date, imported_at, a,
      CAST(substr(rest, 1, instr(rest, '-') - 1) AS INTEGER) AS b,
      substr(rest, instr(rest, '-') + 1) AS y
    FROM parts
  )
  SELECT id, kind, old_date, imported_at,
    CASE WHEN a > 12 THEN printf('%s-%02d-%02d', y, b, a) ELSE printf('%s-%02d-%02d', y, a, b) END AS new_date
  FROM dated;
DELETE FROM fix_dates WHERE new_date IS NULL OR date(new_date) IS NOT new_date;
-- Only batches whose date was the import day (the fallback), and only to an earlier date.
DELETE FROM fix_dates WHERE kind <> 'workloss_detail'
  OR old_date IS NULL OR new_date >= old_date OR old_date NOT IN (date(imported_at), date(imported_at, 'localtime'));

UPDATE workloss_records SET report_date = (SELECT new_date FROM fix_dates f WHERE f.id = workloss_records.import_batch_id)
  WHERE import_batch_id IN (SELECT id FROM fix_dates)
    AND report_date = (SELECT old_date FROM fix_dates f WHERE f.id = workloss_records.import_batch_id);
UPDATE production_orders SET latest_report_date = (SELECT new_date FROM fix_dates f WHERE f.id = production_orders.import_batch_id)
  WHERE import_batch_id IN (SELECT id FROM fix_dates)
    AND latest_report_date = (SELECT old_date FROM fix_dates f WHERE f.id = production_orders.import_batch_id);
INSERT INTO audit_logs (entity_type, entity_id, operation, summary, changes)
  SELECT 'import_batch', id, 'update', '${ONE_DIGIT_DATE_FIX}', json_object('from', old_date, 'to', new_date)
  FROM fix_dates;
UPDATE import_batches SET report_date = (SELECT new_date FROM fix_dates f WHERE f.id = import_batches.id)
  WHERE id IN (SELECT id FROM fix_dates);
DROP TABLE fix_dates;
`,
};
