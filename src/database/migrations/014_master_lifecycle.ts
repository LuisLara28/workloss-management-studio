import type { Migration } from '../migrator';

const DATE = (col: string) => `CHECK (${col} IS NULL OR ${col} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]')`;

/**
 * Master data lifecycle (additive; no existing row changes):
 * - programs.merged_into_id: a program merged into another stays as an archived record that points at the survivor,
 *   so later imports of its code land on the survivor and the merge can be undone;
 * - effective dates for programs and machines (informational; orders outside them are reported, never moved);
 * - master_merges: one row per merge with the ids it moved, for review and undo.
 */
export const migration014: Migration = {
  version: 14,
  name: 'master_lifecycle',
  up: `
ALTER TABLE programs ADD COLUMN merged_into_id INTEGER REFERENCES programs(id) ON DELETE SET NULL;
ALTER TABLE programs ADD COLUMN effective_from TEXT ${DATE('effective_from')};
ALTER TABLE programs ADD COLUMN effective_to TEXT ${DATE('effective_to')};
ALTER TABLE machines ADD COLUMN effective_from TEXT ${DATE('effective_from')};
ALTER TABLE machines ADD COLUMN effective_to TEXT ${DATE('effective_to')};

CREATE TABLE master_merges (
  id INTEGER PRIMARY KEY,
  entity TEXT NOT NULL CHECK (entity IN ('program')),
  source_id INTEGER NOT NULL,
  target_id INTEGER NOT NULL,
  source_code TEXT NOT NULL,
  target_code TEXT NOT NULL,
  moved TEXT NOT NULL CHECK (json_valid(moved)),
  note TEXT NOT NULL DEFAULT '',
  merged_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  undone_at TEXT,
  CHECK (source_id <> target_id)
);
CREATE INDEX idx_master_merges_source ON master_merges(entity, source_id);
`,
};
