import type { Migration } from '../migrator';

/**
 * Version 2: the import journal also records deletions (a newer snapshot replaces an order's
 * component rows), and the default data sources are registered.
 */
export const migration002: Migration = {
  version: 2,
  name: 'import_journal_deletes_and_sources',
  up: `
CREATE TABLE import_changes_v2 (
  id INTEGER PRIMARY KEY,
  import_batch_id INTEGER NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
  table_name TEXT NOT NULL,
  record_id INTEGER NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('insert','update','delete')),
  previous_data TEXT CHECK (previous_data IS NULL OR json_valid(previous_data))
);
INSERT INTO import_changes_v2 (id, import_batch_id, table_name, record_id, operation, previous_data)
  SELECT id, import_batch_id, table_name, record_id, operation, previous_data FROM import_changes;
DROP TABLE import_changes;
ALTER TABLE import_changes_v2 RENAME TO import_changes;
CREATE INDEX idx_import_changes_batch ON import_changes(import_batch_id);
CREATE INDEX idx_import_changes_record ON import_changes(table_name, record_id);

INSERT OR IGNORE INTO data_sources (name, kind, file_pattern, column_mapping, options) VALUES
  ('Cognos Workloss Full Detail', 'workloss_detail', 'Workloss_Full_Detail_*.csv', '{}', '{"importKind":"workloss_detail","skipDefectCodes":[]}'),
  ('Jomar Defect Details', 'defect_detail', 'Jomar_Defect_Details_*.csv', '{}', '{"importKind":"defect_detail","skipDefectCodes":["3"]}'),
  ('Master workbook staging sheet', 'workbook_staging', '*.xlsm|_Staging_Workloss', '{}', '{"importKind":"workloss_detail","sheet":"_Staging_Workloss","skipDefectCodes":[]}'),
  ('Master workbook defect catalog', 'generic', '*.xlsm|Defect Catalog', '{}', '{"importKind":"defect_catalog","sheet":"Defect Catalog","skipDefectCodes":[]}');
`,
};
