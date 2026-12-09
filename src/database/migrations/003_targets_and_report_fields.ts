import type { Migration } from '../migrator';

const DATE = (col: string) => `${col} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'`;
const OVERLAP = (exceptSelf: boolean) => `
  EXISTS (
    SELECT 1 FROM performance_targets t
    WHERE t.scope_type = NEW.scope_type AND IFNULL(t.scope_id, 0) = IFNULL(NEW.scope_id, 0)
      ${exceptSelf ? 'AND t.id <> NEW.id' : ''}
      AND t.effective_from <= IFNULL(NEW.effective_to, '9999-12-31')
      AND NEW.effective_from <= IFNULL(t.effective_to, '9999-12-31')
  )`;

/**
 * Version 3:
 * - `performance_targets`: Workloss % targets with effective dates per scope (plant, machine, class, program).
 *   Periods of the same scope can never overlap (triggers), so every date resolves to one target per scope.
 *   The official plant target (≤ 2.70 %) is created here once; it is data, not code.
 * - Columns of the Cognos 28-day summary that the first schema did not keep: Gross Workloss $ and
 *   To Be Reworked Qty per cost row, Order Status per order. They stay NULL for sources that do not carry them
 *   (the workbook staging sheet), so "no data" is never shown as zero.
 */
export const migration003: Migration = {
  version: 3,
  name: 'performance_targets_and_report_fields',
  up: `
CREATE TABLE performance_targets (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  target_rate REAL NOT NULL CHECK (target_rate >= 0 AND target_rate <= 1),
  scope_type TEXT NOT NULL CHECK (scope_type IN ('plant','machine','class','program')),
  scope_id INTEGER,
  effective_from TEXT NOT NULL CHECK (${DATE('effective_from')}),
  effective_to TEXT CHECK (effective_to IS NULL OR ${DATE('effective_to')}),
  fiscal_year INTEGER CHECK (fiscal_year IS NULL OR fiscal_year BETWEEN 2000 AND 2100),
  comments TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK ((scope_type = 'plant') = (scope_id IS NULL)),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE INDEX idx_performance_targets_scope ON performance_targets(scope_type, scope_id, effective_from);

CREATE TRIGGER trg_performance_targets_no_overlap_insert BEFORE INSERT ON performance_targets
WHEN ${OVERLAP(false)}
BEGIN
  SELECT RAISE(ABORT, 'Target periods overlap for this scope');
END;

CREATE TRIGGER trg_performance_targets_no_overlap_update
BEFORE UPDATE OF scope_type, scope_id, effective_from, effective_to ON performance_targets
WHEN ${OVERLAP(true)}
BEGIN
  SELECT RAISE(ABORT, 'Target periods overlap for this scope');
END;

INSERT INTO performance_targets (name, target_rate, scope_type, scope_id, effective_from, effective_to, fiscal_year, comments)
VALUES ('Plant Workloss target', 0.027, 'plant', NULL, '2026-01-01', NULL, 2026,
        'Official plant target: Workloss % at or below 2.70 %. Created as the initial target; change the start date if it applied earlier.');
INSERT INTO audit_logs (entity_type, entity_id, operation, summary, changes)
VALUES ('performance_target', last_insert_rowid(), 'create', 'Plant Workloss target 2.70 % from 2026-01-01',
        json_object('target_rate', 0.027, 'effective_from', '2026-01-01', 'scope_type', 'plant'));

ALTER TABLE workloss_records ADD COLUMN gross_workloss REAL;
ALTER TABLE workloss_records ADD COLUMN to_be_reworked_qty REAL;
ALTER TABLE production_orders ADD COLUMN order_status TEXT;
`,
};
