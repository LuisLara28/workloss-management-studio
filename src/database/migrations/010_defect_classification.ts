import type { Migration } from '../migrator';
import { workbookClassification } from '@/services/calc/defect-categories';

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const seeds = [...workbookClassification()].map(([key, category]) => `(${q(key)}, ${q(category)}, 'workbook')`).join(',\n  ');

/** SQL twin of defectKey(): trimmed, upper case, tabs and line breaks as spaces, repeated spaces collapsed. */
const KEY = (col: string) => {
  let e = `replace(replace(replace(coalesce(${col}, ''), char(9), ' '), char(10), ' '), char(13), ' ')`;
  for (let i = 0; i < 5; i++) e = `replace(${e}, '  ', ' ')`;
  return `upper(trim(${e}))`;
};

/**
 * Version 10: defect classification (services/calc/defect-categories.ts).
 * - defect_classification: one category per normalized defect code, edited in Settings > Defect classification.
 * - Seeded with the master workbook classification. What earlier versions already left out of rankings is kept out:
 *   defects with the catalog ranking rule EXCLUDE and the "excluded defects" list of the calculation rules become
 *   Non-process (unless the workbook seed already places them, for example SAMPLE AREAS as an operational loss).
 * - The rules' list is removed from the stored calculation rules (it is replaced by the categories to rank).
 * No defect record, cost or Workloss figure changes. The app makes a backup before applying it (database/client.ts).
 */
export const migration010: Migration = {
  version: 10,
  name: 'defect_classification',
  up: `
CREATE TABLE defect_classification (
  defect_key TEXT PRIMARY KEY CHECK (length(defect_key) > 0 AND defect_key = upper(trim(defect_key))),
  category TEXT NOT NULL CHECK (category IN ('process','non_process','operational','unexplained','unclassified')),
  source TEXT NOT NULL CHECK (source IN ('workbook','previous_rules','settings')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

INSERT INTO defect_classification (defect_key, category, source) VALUES
  ${seeds};

INSERT OR IGNORE INTO defect_classification (defect_key, category, source)
  SELECT DISTINCT ${KEY('code')}, 'non_process', 'previous_rules' FROM defects
  WHERE ranking_rule = 'exclude' AND length(${KEY('code')}) > 0;

INSERT OR IGNORE INTO defect_classification (defect_key, category, source)
  SELECT DISTINCT ${KEY('j.value')}, 'non_process', 'previous_rules'
  FROM settings s, json_each(s.value, '$.excludedDefects') j
  WHERE s.key = 'calc.config' AND json_valid(s.value) AND j.type = 'text' AND length(${KEY('j.value')}) > 0;

UPDATE settings SET value = json_remove(value, '$.excludedDefects'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE key = 'calc.config' AND json_valid(value) AND json_type(value, '$.excludedDefects') IS NOT NULL;
`,
};
