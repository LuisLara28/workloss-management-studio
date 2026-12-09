import type { Migration } from '../migrator';

const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))";

/**
 * Version 6:
 * - `defect_pending`: Jomar rows whose production order is not imported yet. Until now they were skipped (listed
 *   as "not linked"), so importing the Jomar files before the Cognos files lost every defect. They now wait here,
 *   count in no figure, and move to `defect_records` when their order is imported (see defect-pending-sql.ts).
 * - `defect_snapshot_days.is_partial`: the first day of a Jomar export is cut by the export time. It is still
 *   stored when nothing better exists, marked partial, so an export that covers that day in full replaces it later
 *   whatever their dates. Until now a cut first day stored from a newer export blocked the full day of older ones.
 * - Defect days with no stored row lose their snapshot mark: nothing is there to protect, and the mark stopped a
 *   re-import of the same files from filling those days.
 */
export const migration006: Migration = {
  version: 6,
  name: 'defect_pending',
  up: `
CREATE TABLE defect_pending (
  id INTEGER PRIMARY KEY,
  order_number TEXT NOT NULL,
  defect_code TEXT NOT NULL,
  defect_date TEXT,
  quantity REAL NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0,
  roll_id TEXT,
  source_row_hash TEXT NOT NULL UNIQUE,
  import_batch_id INTEGER REFERENCES import_batches(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE INDEX idx_defect_pending_order ON defect_pending(order_number);
CREATE INDEX idx_defect_pending_date ON defect_pending(defect_date);
CREATE INDEX idx_defect_pending_batch ON defect_pending(import_batch_id);
ALTER TABLE defect_snapshot_days ADD COLUMN is_partial INTEGER NOT NULL DEFAULT 0 CHECK (is_partial IN (0, 1));
DELETE FROM defect_snapshot_days
  WHERE NOT EXISTS (SELECT 1 FROM defect_records dr WHERE dr.defect_date = defect_snapshot_days.defect_date);
INSERT INTO audit_logs (entity_type, entity_id, operation, summary)
  VALUES ('database', 6, 'update', 'Defect rows without an imported order now wait in a queue and are linked when the order arrives');
`,
};
