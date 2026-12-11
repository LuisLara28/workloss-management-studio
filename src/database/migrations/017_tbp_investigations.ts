import type { Migration } from '../migrator';

const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))";
const DATE = (col: string) => `${col} TEXT CHECK (${col} IS NULL OR ${col} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]')`;

/**
 * Version 17: Toyota Business Practices investigations (specification sections 18 and 21), additive only.
 *
 * - investigations.tbp_step: the step the team is working on (1 Clarify … 8 Standardize); blocked_reason marks an
 *   investigation as blocked without changing its status (the existing statuses stay as they are).
 * - investigation_tbp: the narrative of steps 1, 2, 3, 7 and 8 as validated JSON (services/tbp/model.ts).
 * - investigation_causes: root cause analysis entries (Ishikawa categories, 5 Whys chains through parent_id,
 *   hypotheses and tests). A cause can only be "verified" with a test result and a verification date, so appearing in a
 *   diagram is never enough.
 * - actions gain what countermeasures and activities need, so there is one activity system: kind (containment,
 *   countermeasure, activity, milestone), the TBP step and cause it serves, impact and effort (1–5), cost, risk,
 *   resources, a baseline schedule for planned versus actual, and whether it was standardized.
 */
export const migration017: Migration = {
  version: 17,
  name: 'tbp_investigations',
  up: `
ALTER TABLE investigations ADD COLUMN tbp_step INTEGER NOT NULL DEFAULT 1 CHECK (tbp_step BETWEEN 1 AND 8);
ALTER TABLE investigations ADD COLUMN blocked_reason TEXT;

CREATE TABLE investigation_tbp (
  investigation_id INTEGER PRIMARY KEY REFERENCES investigations(id) ON DELETE CASCADE,
  data TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(data)),
  updated_at TEXT NOT NULL DEFAULT ${NOW}
);

CREATE TABLE investigation_causes (
  id INTEGER PRIMARY KEY,
  investigation_id INTEGER NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES investigation_causes(id) ON DELETE CASCADE,
  category TEXT,
  kind TEXT NOT NULL DEFAULT 'cause' CHECK (kind IN ('observation','cause','question','measurement','experiment')),
  text TEXT NOT NULL CHECK (length(trim(text)) > 0),
  status TEXT NOT NULL DEFAULT 'suspected' CHECK (status IN ('suspected','supported','verified','rejected')),
  hypothesis TEXT,
  test_method TEXT,
  test_result TEXT,
  evidence TEXT,
  owner TEXT,
  ${DATE('verified_date')},
  is_root INTEGER NOT NULL DEFAULT 0 CHECK (is_root IN (0,1)),
  sort_order REAL NOT NULL DEFAULT 0,
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0,1)),
  created_at TEXT NOT NULL DEFAULT ${NOW},
  updated_at TEXT NOT NULL DEFAULT ${NOW},
  CHECK (status <> 'verified' OR (test_result IS NOT NULL AND length(trim(test_result)) > 0 AND verified_date IS NOT NULL)),
  CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX idx_causes_investigation ON investigation_causes(investigation_id);
CREATE INDEX idx_causes_parent ON investigation_causes(parent_id);

ALTER TABLE actions ADD COLUMN kind TEXT NOT NULL DEFAULT 'action' CHECK (kind IN ('action','containment','countermeasure','activity','milestone'));
ALTER TABLE actions ADD COLUMN tbp_step INTEGER CHECK (tbp_step IS NULL OR tbp_step BETWEEN 1 AND 8);
ALTER TABLE actions ADD COLUMN cause_id INTEGER REFERENCES investigation_causes(id) ON DELETE SET NULL;
ALTER TABLE actions ADD COLUMN impact INTEGER CHECK (impact IS NULL OR impact BETWEEN 1 AND 5);
ALTER TABLE actions ADD COLUMN effort INTEGER CHECK (effort IS NULL OR effort BETWEEN 1 AND 5);
ALTER TABLE actions ADD COLUMN cost REAL CHECK (cost IS NULL OR cost >= 0);
ALTER TABLE actions ADD COLUMN risk TEXT CHECK (risk IS NULL OR risk IN ('low','medium','high'));
ALTER TABLE actions ADD COLUMN resources TEXT;
ALTER TABLE actions ADD COLUMN ${DATE('baseline_start')};
ALTER TABLE actions ADD COLUMN ${DATE('baseline_due')};
ALTER TABLE actions ADD COLUMN standardized INTEGER NOT NULL DEFAULT 0 CHECK (standardized IN (0,1));
CREATE INDEX idx_actions_cause ON actions(cause_id);

-- Existing investigations start at the step their status already shows.
UPDATE investigations SET tbp_step = CASE status
  WHEN 'root_cause_identified' THEN 5
  WHEN 'action_required' THEN 6
  WHEN 'in_validation' THEN 7
  WHEN 'closed' THEN 8
  WHEN 'under_investigation' THEN 2
  ELSE 1 END;
`,
};
