import type { Migration } from '../migrator';

const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))";
const DATE = (col: string) => `${col} TEXT CHECK (${col} IS NULL OR ${col} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]')`;

/**
 * Version 18: Historical Evidence Studio (specification section 19), additive.
 *
 * An evidence snapshot keeps the aggregated data of a chart, table or KPI set as it was when captured, with the
 * context needed to trust and recreate it: period, filters, scope, calculation rules, targets, classification and
 * configuration versions, newest import. It never copies raw source rows (only the figures shown and, where useful, a
 * short list of order numbers). The captured data is immutable (trigger); title, annotation, TBP step and the
 * investigation it belongs to can change. payload_sha256 lets an export prove the data was not altered.
 */
export const migration018: Migration = {
  version: 18,
  name: 'evidence',
  up: `
CREATE TABLE evidence (
  id INTEGER PRIMARY KEY,
  investigation_id INTEGER REFERENCES investigations(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  source TEXT NOT NULL CHECK (source IN ('workloss','defects','program','oee','downtime','production','machine','personnel','report','measurement')),
  kind TEXT NOT NULL CHECK (kind IN ('chart','table','kpi')),
  tbp_step INTEGER CHECK (tbp_step IS NULL OR tbp_step BETWEEN 1 AND 8),
  captured_at TEXT NOT NULL DEFAULT ${NOW},
  ${DATE('period_from')},
  ${DATE('period_to')},
  context TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(context)),
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  payload_sha256 TEXT NOT NULL CHECK (length(payload_sha256) = 64),
  annotation TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT ${NOW},
  CHECK (period_from IS NULL OR period_to IS NULL OR period_to >= period_from)
);
CREATE INDEX idx_evidence_investigation ON evidence(investigation_id, captured_at);

CREATE TRIGGER evidence_immutable BEFORE UPDATE OF source, kind, captured_at, period_from, period_to, context, payload, payload_sha256 ON evidence
BEGIN
  SELECT RAISE(ABORT, 'Evidence snapshots cannot be changed; capture a new one');
END;
`,
};
