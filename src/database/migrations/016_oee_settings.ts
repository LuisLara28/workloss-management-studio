import type { Migration } from '../migrator';

const DATE = (col: string, nullable: boolean) =>
  `${col} TEXT ${nullable ? '' : 'NOT NULL '}CHECK (${col} IS NULL OR ${col} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]')`;
const RATE = (col: string) => `${col} REAL CHECK (${col} IS NULL OR (${col} >= 0 AND ${col} <= 2))`;

/**
 * Version 16: OEE calculation settings (specification section 11), additive.
 *
 * One row = the settings of one scope for an effective period. NULL means "inherit from the next level". Levels, most
 * specific first: machine + program, program + class, stock item, program, machine, process (CC Group), global.
 * Rows are never edited: a change supersedes the row (superseded_at) and adds a new one, so the configuration that
 * applied on any past date can always be read back. Rows of one scope must not overlap in time (trigger).
 * A global row from 2026-01-01 keeps today's behaviour: performance above 100 % shown as it is and flagged, one decimal.
 */
export const migration016: Migration = {
  version: 16,
  name: 'oee_settings',
  up: `
CREATE TABLE oee_settings (
  id INTEGER PRIMARY KEY,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('global','process','machine','program','program_class','stock_item','machine_program')),
  scope_key TEXT NOT NULL DEFAULT '' CHECK (scope_key = upper(trim(scope_key))),
  ${DATE('effective_from', false)},
  ${DATE('effective_to', true)},
  ${RATE('oee_target')},
  ${RATE('availability_target')},
  ${RATE('performance_target')},
  ${RATE('quality_target')},
  performance_over_100 TEXT CHECK (performance_over_100 IS NULL OR performance_over_100 IN ('show_flagged','not_available')),
  decimals INTEGER CHECK (decimals IS NULL OR decimals BETWEEN 0 AND 3),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  superseded_at TEXT,
  CHECK ((scope_type = 'global') = (scope_key = '')),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE INDEX idx_oee_settings_scope ON oee_settings(scope_type, scope_key, effective_from);

CREATE TRIGGER trg_oee_settings_no_overlap BEFORE INSERT ON oee_settings
WHEN EXISTS (
  SELECT 1 FROM oee_settings s
  WHERE s.superseded_at IS NULL AND s.scope_type = NEW.scope_type AND s.scope_key = NEW.scope_key
    AND s.effective_from <= IFNULL(NEW.effective_to, '9999-12-31') AND NEW.effective_from <= IFNULL(s.effective_to, '9999-12-31')
)
BEGIN
  SELECT RAISE(ABORT, 'OEE settings of this scope overlap in time');
END;

INSERT INTO oee_settings (scope_type, scope_key, effective_from, performance_over_100, decimals, note)
VALUES ('global', '', '2026-01-01', 'show_flagged', 1, 'Default: performance above 100 % shown as it is and flagged; one decimal');
`,
};
