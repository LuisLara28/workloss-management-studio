/**
 * Defect classification. Every defect belongs to one of five categories; rankings, trends and defect charts show the
 * categories chosen in the calculation rules (Process-related by default) and a filter on those views shows the
 * others. The classification never removes a defect record and never changes the official Workloss.
 *
 * A defect's category comes, in this order, from (rules match the normalized code, then the description):
 *  1. a category chosen in Settings > Defect classification (table defect_classification, source 'settings');
 *  2. an imported defect catalog: its Classification column (defects.category), or its rule EXCLUDE (Non-process,
 *     as the workbook treats it);
 *  3. the initial classification (same table: master workbook seed and the exclusions of earlier versions);
 *  4. otherwise Unclassified, so a new defect is never counted as a process defect without a decision.
 */
export const DEFECT_CATEGORIES = ['process', 'non_process', 'operational', 'unexplained', 'unclassified'] as const;
export type DefectCategory = (typeof DEFECT_CATEGORIES)[number];

export const CATEGORY_LABEL: Record<DefectCategory, string> = {
  process: 'Process-related',
  non_process: 'Non-process',
  operational: 'Operational losses',
  unexplained: 'Unexplained',
  unclassified: 'Unclassified',
};

export const CATEGORY_HINT: Record<DefectCategory, string> = {
  process: 'Defects inherent to the process; the subject of Process Engineering rankings and investigations.',
  non_process: 'External, material or customer defects (flags, splices, containment).',
  operational: 'Planned or operational losses: start-up and stop, sample areas, roll size.',
  unexplained: 'Loss without a defect record, or defects that explain nothing about the cause.',
  unclassified: 'New or unreviewed defects. Assign a category in Settings > Defect classification.',
};

/**
 * Same normalization as the SQL key (defectKeySql): trimmed, ASCII letters in upper case (SQLite's upper() changes
 * only those), tabs, line breaks and repeated spaces as one space.
 */
export function defectKey(text: string | null | undefined): string {
  return (text ?? '').replace(/[\t\r\n ]+/g, ' ').trim().replace(/[a-z]/g, (c) => c.toUpperCase());
}

/** Category from a catalog Classification text or a category name or label; null when it is none of them. */
export function parseCategory(text: string | null | undefined): Exclude<DefectCategory, 'unclassified'> | null {
  const t = defectKey(text).replace(/[_-]/g, ' ');
  if (!t) return null;
  if (CATEGORY_TEXT.process.includes(t)) return 'process';
  if (CATEGORY_TEXT.non_process.includes(t)) return 'non_process';
  if (CATEGORY_TEXT.operational.includes(t)) return 'operational';
  if (CATEGORY_TEXT.unexplained.includes(t)) return 'unexplained';
  return null;
}

/** Accepted spellings of each category in an imported catalog (normalized: upper case, "-" and "_" as spaces). */
export const CATEGORY_TEXT: Record<Exclude<DefectCategory, 'unclassified'>, string[]> = {
  process: ['PROCESS', 'PROCESS RELATED', 'PROCESS RELATED DEFECTS', 'PROCESS DEFECT', 'PROCESS DEFECTS', 'INHERENT'],
  non_process: ['NON PROCESS', 'NON PROCESS / EXTERNAL', 'NON PROCESS/EXTERNAL', 'NON PROCESS DEFECTS', 'EXTERNAL', 'NONPROCESS'],
  operational: ['OPERATIONAL', 'OPERATIONAL LOSS', 'OPERATIONAL LOSSES'],
  unexplained: ['UNEXPLAINED'],
};

/**
 * Initial classification, from the master workbook (sheet Defect Catalog) and the update request of 2026-12-02:
 * - Non-process: the ten defects the workbook's exclusion table marks EXCLUDE / NON-PROCESS / EXTERNAL, except
 *   SAMPLE AREAS, which the request lists with the operational exclusions.
 * - Operational losses: START-UP/STOP, SAMPLE AREAS, ROLL SIZE.
 * - Non-process as well: CUSTOMER CONTAINMENT, GP12 and PRINT REPEAT, the excluded defects of this application's
 *   calculation rules until version 1.1.0 (a list edited there is carried over by migration 10).
 * - Unexplained: UNEXPLAINED (the unexplained cost itself is always in this category).
 * - Process-related: every other defect of the workbook catalog (the workbook ranks them).
 * Defects that are not in the workbook catalog stay Unclassified until someone classifies them.
 */
export const WORKBOOK_NON_PROCESS = [
  'FOAM SEAM FLAG',
  'NOT PREV FLAGGED RUNNING DEFEC',
  'PREV FLAG RUNNING FABRIC DEFEC',
  'SEAM PLY3',
  'FABRIC SEAM/SPLICE',
  'FLAGGED',
  'SHAWMUT SPLICE FLAG',
  'SCRIM RUNNING DEFECT',
  'FOREIGN MATERIAL',
] as const;
/** Customer and containment defects the calculation rules of this application already left out of rankings. */
export const APP_OMISSIONS = ['CUSTOMER CONTAINMENT', 'GP12', 'PRINT REPEAT'] as const;
export const OPERATIONAL_LOSSES = ['START-UP/STOP', 'SAMPLE AREAS', 'ROLL SIZE'] as const;
export const WORKBOOK_CATALOG = [
  'Awaiting Audit', 'BAGGY EDGE', 'BURNER FLAKES', 'BURNER STREAKS', 'CREASES', 'CURL', 'CUSTOMER CONTAINMENT',
  'DEFECTS TOO CLOSE', 'DELAMINATION', 'DIRT', 'EDGE DELAMINATION', 'EDGE FOLDOVER', 'END CORE', 'EXCESS FLAGS',
  'EXCESS GLUE--PLY1', 'FABRIC SEAM/SPLICE', 'FILM CREASE', 'FILM DEFECT', 'FOAM CHIPS', 'FOAM HOLES',
  'FOAM RUNNING DEFECT', 'FOAM SEAM FLAG', 'FOAM SPLICE', 'FOAM WRINKLES', 'FOREIGN MATERIAL', 'FOREIGN MATERIAL--METAL',
  'GP12', 'HANDLING DAMAGE--SHAWMUT', 'HOLES', 'INK MARKS', 'LAM WRONG FACE', 'LAYMARKS', 'LINES', 'LOW BOND',
  'MIXED MATERIAL', 'MULTIPLE DEFECTS', 'NAP DISTORTION', 'NARROW', 'NIP IMPRESSION', 'NO GRAIN',
  'NOT PREV FLAGGED FABRIC DEFECT', 'NOT PREV FLAGGED RUNNING DEFEC', 'ORANGE PEEL', 'OVERSTRETCH', 'PICK-OFF',
  'PINHOLES', 'PLIES NOT ALIGNED', 'PREV FLAG RUNNING FABRIC DEFEC', 'PREV FLAGGED FABRIC DEFECT', 'ROLL SIZE',
  'RUN-OUT: FOAM AND FILM', 'RUN-OUT: FOAM AND SCRIM', 'RUNNING SHAWMUT DEFECTS', 'Running Allowance', 'SAMPLE AREAS',
  'SCISSOR/KNIFE CUT', 'SCRATCHES', 'SCRIM RUNNING DEFECT', 'SEAM PLY3', 'SHAWMUT SPLICE FLAG', 'SHORTAGE',
  'SPLICE/SEAM--PLY1', 'STAINS', 'START-UP/STOP', 'Spot Allowance', 'TAKE-UP MARKS/IMPRESSIONS', 'THICKNESS',
  'WIDTH TOO WIDE', 'WIND-UP CREASE', 'WRINKLES', 'YELLOW FOAM',
] as const;

/** Seed rows of the classification table (key → category), as written by migration 10. */
export function workbookClassification(): Map<string, Exclude<DefectCategory, 'unclassified'>> {
  const out = new Map<string, Exclude<DefectCategory, 'unclassified'>>();
  for (const d of WORKBOOK_CATALOG) out.set(defectKey(d), 'process');
  for (const d of [...WORKBOOK_NON_PROCESS, ...APP_OMISSIONS]) out.set(defectKey(d), 'non_process');
  for (const d of OPERATIONAL_LOSSES) out.set(defectKey(d), 'operational');
  out.set('UNEXPLAINED', 'unexplained');
  return out;
}
