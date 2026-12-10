import type { Migration } from '../migrator';

/** An explicitly confirmed absence in a newer source snapshot; never deletes the order or its links. */
export const migration012: Migration = {
  version: 12,
  name: 'source_reconciliation',
  up: `
ALTER TABLE production_orders ADD COLUMN source_missing_on TEXT;
`,
};
