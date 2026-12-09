/**
 * File readers: delimited text (UTF-8, UTF-16 LE/BE, Windows-1252; tab, comma or semicolon) and
 * Excel workbooks through SheetJS. Every reader returns plain header + row objects.
 */
import * as XLSX from 'xlsx';

export interface ParsedTable {
  sheet: string | null;
  headers: string[];
  rows: Record<string, unknown>[];
  /** 1-based source row number of each row (for error messages and traceability). */
  rowNumbers: number[];
  encoding?: string;
  delimiter?: string;
}

export const SPREADSHEET_EXT = ['.xlsx', '.xlsm', '.xls', '.xlsb'];
export const TEXT_EXT = ['.csv', '.tsv', '.txt'];

export function extensionOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i).toLowerCase();
}

export function decodeText(bytes: Uint8Array): { text: string; encoding: string } {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'UTF-16 LE' };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'UTF-16 BE' };
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'UTF-8' };
  // UTF-16 LE without BOM: many zero bytes in odd positions.
  const sample = bytes.subarray(0, Math.min(bytes.length, 2000));
  let zeros = 0;
  for (let i = 1; i < sample.length; i += 2) if (sample[i] === 0) zeros++;
  if (sample.length > 20 && zeros > sample.length / 4) return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'UTF-16 LE' };
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'UTF-8' };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'Windows-1252' };
  }
}

export function detectDelimiter(firstLine: string): string {
  const counts: [string, number][] = [
    ['\t', firstLine.split('\t').length - 1],
    [',', firstLine.split(',').length - 1],
    [';', firstLine.split(';').length - 1],
  ];
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0] && counts[0][1] > 0 ? counts[0][0] : ',';
}

/**
 * Splits delimited text. Quotes are honoured for comma/semicolon files; tab-separated Cognos
 * exports are read without quote handling, like the workbook (QuoteStyle.None).
 */
export function splitDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  const quoted = delimiter !== '\t';
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
      continue;
    }
    if (quoted && ch === '"' && field === '') inQuotes = true;
    else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function uniqueHeaders(raw: unknown[]): string[] {
  const seen = new Map<string, number>();
  return raw.map((h, i) => {
    const base = String(h ?? '').trim() || `Column ${i + 1}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n ? `${base} (${n + 1})` : base;
  });
}

/** Finds the header row: the first row with at least three non-empty text cells. */
function headerIndex(matrix: unknown[][]): number {
  const i = matrix.findIndex((r) => r.filter((c) => typeof c === 'string' && c.trim() !== '').length >= 3);
  return Math.max(0, i);
}

function toTable(matrix: unknown[][], sheet: string | null, extra: Partial<ParsedTable> = {}): ParsedTable {
  const hi = headerIndex(matrix);
  const headers = uniqueHeaders(matrix[hi] ?? []);
  const rows: Record<string, unknown>[] = [];
  const rowNumbers: number[] = [];
  for (let r = hi + 1; r < matrix.length; r++) {
    const cells = matrix[r] ?? [];
    if (!cells.some((c) => c !== null && c !== undefined && String(c).trim() !== '')) continue;
    const obj: Record<string, unknown> = {};
    headers.forEach((h, c) => {
      obj[h] = cells[c] ?? null;
    });
    rows.push(obj);
    rowNumbers.push(r + 1);
  }
  return { sheet, headers, rows, rowNumbers, ...extra };
}

export function parseDelimited(bytes: Uint8Array): ParsedTable {
  const { text, encoding } = decodeText(bytes);
  const firstLine = text.slice(0, text.search(/\r?\n/) === -1 ? undefined : text.search(/\r?\n/));
  const delimiter = detectDelimiter(firstLine);
  return toTable(splitDelimited(text, delimiter), null, { encoding, delimiter });
}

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

/**
 * Converts an Excel serial date number to YYYY-MM-DD (1900 date system, time of day ignored).
 * Serial 60 is Excel's non-existent 1900-02-29 and returns null.
 */
export function excelSerialToISO(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1) return null;
  const days = Math.floor(serial);
  if (days === 60) return null;
  const base = Date.UTC(1899, 11, days < 60 ? 31 : 30);
  return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}
