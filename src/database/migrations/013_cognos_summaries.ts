import type { Migration } from '../migrator';

const DATE = (col: string, nullable = true) =>
  `${col} TEXT ${nullable ? '' : 'NOT NULL '}CHECK (${col} IS NULL OR ${col} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]')`;

/**
 * Official Cognos summary totals typed in (or pasted) by the user, kept as a history so the application's figures
 * can be compared with them period by period. Additive: no existing table changes. Amounts are optional: only what
 * the official report shows is entered; a missing amount is NULL, never zero. An optional breakdown (by date, machine
 * or program, pasted from Cognos) is kept as JSON rows next to the totals.
 */
export const migration013: Migration = {
  version: 13,
  name: 'cognos_summaries',
  up: `
CREATE TABLE cognos_summaries (
  id INTEGER PRIMARY KEY,
  ${DATE('period_from', false)},
  ${DATE('period_to', false)},
  ${DATE('report_date')},
  ${DATE('extracted_on')},
  finished_goods_cost REAL,
  prelam_allocation REAL,
  prelam_kind TEXT NOT NULL DEFAULT 'raw' CHECK (prelam_kind IN ('raw','adjusted')),
  net_workloss REAL,
  unexplained_cost REAL,
  workloss_rate REAL,
  orders INTEGER CHECK (orders IS NULL OR orders >= 0),
  source TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  breakdown_dimension TEXT CHECK (breakdown_dimension IS NULL OR breakdown_dimension IN ('date','machine','program')),
  breakdown TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (period_from <= period_to)
);
CREATE INDEX idx_cognos_summaries_period ON cognos_summaries(period_from, period_to);
`,
};
