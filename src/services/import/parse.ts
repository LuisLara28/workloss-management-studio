/**
 * File readers: delimited text (parse-text.ts) and Excel workbooks through SheetJS. Every reader returns plain
 * header + row objects.
 */
import * as XLSX from 'xlsx';
import { toTable, type ParsedTable } from './parse-text';

export * from './parse-text';

/** Sheet names only (fast: does not parse cell data). */
export function listSheets(bytes: Uint8Array): string[] {
  const wb = XLSX.read(bytes, { type: 'array', bookSheets: true });
  return wb.SheetNames;
}

/** Parses a single sheet. Dates stay as Excel serial numbers and are converted per field. */
export function parseSheet(bytes: Uint8Array, sheet: string): ParsedTable {
  const wb = XLSX.read(bytes, { type: 'array', sheets: [sheet], cellDates: false, cellFormula: false, cellHTML: false, cellText: false });
  const ws = wb.Sheets[sheet];
  if (!ws) throw new Error(`Sheet "${sheet}" not found`);
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null, blankrows: false });
  return toTable(matrix, sheet);
}
