import type { Migration } from '../migrator';

const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))";
const DATE = (col: string) => `${col} TEXT CHECK (${col} IS NULL OR ${col} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]')`;

/** Editable examples (specification section 8). Planned and OEE treatment are independent settings. */
const SEEDS: [code: string, name: string, category: string, planned: 0 | 1, treatment: string, loss: string, color: string][] = [
  ['BREAKDOWN', 'Equipment breakdown', 'Equipment', 0, 'availability_loss', 'equipment_failure', '#d64545'],
  ['PREVENTIVE', 'Preventive maintenance', 'Maintenance', 1, 'availability_loss', 'none', '#7c8db5'],
  ['CORRECTIVE', 'Corrective maintenance', 'Maintenance', 0, 'availability_loss', 'equipment_failure', '#c2553f'],
  ['CHANGEOVER', 'Changeover', 'Setup', 1, 'availability_loss', 'setup_adjustment', '#d9a23b'],
  ['SETUP', 'Setup', 'Setup', 1, 'availability_loss', 'setup_adjustment', '#e0b354'],
  ['CLEANING', 'Cleaning', 'Housekeeping', 1, 'availability_loss', 'none', '#5fa8a0'],
  ['MATERIAL', 'Material shortage', 'Material', 0, 'availability_loss', 'none', '#a0703c'],
  ['QUALITY_ADJ', 'Quality adjustment', 'Quality', 0, 'availability_loss', 'setup_adjustment', '#8e6fc1'],
  ['PROCESS_ADJ', 'Process adjustment', 'Process', 0, 'availability_loss', 'setup_adjustment', '#6f8fc1'],
  ['OPERATOR', 'Operator shortage', 'People', 0, 'availability_loss', 'none', '#b5677d'],
  ['TRAINING', 'Training', 'People', 1, 'availability_loss', 'none', '#7aa86b'],
  ['MEETING', 'Meetings', 'People', 1, 'availability_loss', 'none', '#8aa0a8'],
  ['BREAK', 'Breaks', 'Scheduled', 1, 'excluded', 'none', '#9aa3ad'],
  ['UTILITIES', 'Utilities interruption', 'Utilities', 0, 'availability_loss', 'equipment_failure', '#4f86c6'],
  ['NO_PRODUCTION', 'No production scheduled', 'Scheduled', 1, 'excluded', 'none', '#b8bec6'],
  ['WAIT_QA', 'Waiting for quality approval', 'Quality', 0, 'availability_loss', 'none', '#a77fb8'],
  ['OTHER', 'Other', 'Other', 0, 'availability_loss', 'none', '#8c8c8c'],
];

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

/**
 * Version 15: Downtime Classification Studio (additive).
 * - downtime_reasons: standardized reasons. `planned` (planned or unplanned) and `oee_treatment` are independent:
 *   availability_loss (inside Planned Production Time, lowers Availability), performance_loss (inside operating time,
 *   counted as speed loss), excluded (taken out of Planned Production Time).
 * - downtime_reason_mappings: imported DownTime descriptions (upper-cased and trimmed; '' = no reason given) mapped to a
 *   standardized reason, optionally for one machine, for an effective date range. Rows replaced retroactively keep
 *   superseded_at and stay as history; a prospective change ends the previous row the day before.
 * - Seeds reproduce the plant decision of 2026-12-08: End Of Shift → No production scheduled and Break → Breaks, both
 *   planned and excluded from Planned Production Time. Every other description stays unclassified and is counted as
 *   unplanned downtime by the same decision until someone classifies it; figures do not change with this migration.
 */
export const migration015: Migration = {
  version: 15,
  name: 'downtime_classification',
  up: `
CREATE TABLE downtime_reasons (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(code)) > 0),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT,
  category TEXT,
  subcategory TEXT,
  planned INTEGER NOT NULL CHECK (planned IN (0,1)),
  oee_treatment TEXT NOT NULL CHECK (oee_treatment IN ('availability_loss','performance_loss','excluded')),
  loss_category TEXT NOT NULL DEFAULT 'none'
    CHECK (loss_category IN ('equipment_failure','setup_adjustment','minor_stops','reduced_speed','process_defects','startup','none')),
  department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
  owner_id INTEGER REFERENCES owners(id) ON DELETE SET NULL,
  machines TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(machines)),
  processes TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(processes)),
  ${DATE('effective_from')},
  ${DATE('effective_to')},
  color TEXT,
  icon TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT ${NOW},
  updated_at TEXT NOT NULL DEFAULT ${NOW},
  CHECK (effective_to IS NULL OR effective_from IS NULL OR effective_to >= effective_from)
);

CREATE TABLE downtime_reason_mappings (
  id INTEGER PRIMARY KEY,
  source_key TEXT NOT NULL,
  source_text TEXT NOT NULL,
  machine TEXT,
  reason_id INTEGER NOT NULL REFERENCES downtime_reasons(id) ON DELETE RESTRICT,
  ${DATE('effective_from')},
  ${DATE('effective_to')},
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT ${NOW},
  superseded_at TEXT,
  CHECK (source_key = upper(trim(source_key))),
  CHECK (effective_to IS NULL OR effective_from IS NULL OR effective_to >= effective_from)
);
CREATE INDEX idx_downtime_mappings_key ON downtime_reason_mappings(source_key, superseded_at);

${SEEDS.map(([code, name, category, planned, treatment, loss, color]) => `INSERT INTO downtime_reasons (code, name, category, planned, oee_treatment, loss_category, color) VALUES (${q(code)}, ${q(name)}, ${q(category)}, ${planned}, ${q(treatment)}, ${q(loss)}, ${q(color)});`).join('\n')}

INSERT INTO downtime_reason_mappings (source_key, source_text, reason_id, note)
  SELECT 'END OF SHIFT', 'End Of Shift', id, 'Plant decision 2026-12-08: planned stop, not a loss' FROM downtime_reasons WHERE code = 'NO_PRODUCTION';
INSERT INTO downtime_reason_mappings (source_key, source_text, reason_id, note)
  SELECT 'BREAK', 'Break', id, 'Plant decision 2026-12-08: planned stop, not a loss' FROM downtime_reasons WHERE code = 'BREAK';
`,
};
