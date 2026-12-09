import type { Migration } from '../migrator';

/**
 * Version 8: countermeasure follow-up.
 * - `actions.effectiveness_date`: the day the effectiveness verdict was given (effective or not effective). It is
 *   usually later than the completion date, after the result was observed in production. Existing verdicts keep a
 *   blank date: the day they were given was never recorded, and no date is guessed for them.
 * - A countermeasure whose work is done and waits for its verdict (In Validation) keeps its completion date from
 *   now on; the repository stores it (see updateAction). Nothing to change in stored rows.
 */
export const migration008: Migration = {
  version: 8,
  name: 'action_follow_up',
  up: `
ALTER TABLE actions ADD COLUMN effectiveness_date TEXT
  CHECK (effectiveness_date IS NULL OR effectiveness_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]');
`,
};
