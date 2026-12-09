/**
 * Turns raw rows into typed, validated records using a column mapping. Pure functions: no database.
 */
import { excelSerialToISO, type ParsedTable } from './parse';
import { FIELDS, type FieldDef, type ImportKind, type ImportOptions } from './profiles';

export type Mapping = Record<string, string | null>;

export interface RowError {
  rowNumber: number;
  column: string | null;
  message: string;
  rawValue: string | null;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

const pad = (n: number) => String(n).padStart(2, '0');
const validYmd = (y: number, m: number, d: number) => y > 1900 && y < 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31;

export function isBlank(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  const s = String(v).trim();
  return s === '' || s === '-';
}

/** Numbers with thousands separators, currency signs, percent and (negative) parentheses. */
export function parseNumber(v: unknown): number | null | undefined {
  if (isBlank(v)) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'boolean') return v ? 1 : 0;
  let s = String(v).trim();
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  const percent = s.endsWith('%');
  s = s.replace(/[$,%\s]/g, '');
  if (s.endsWith('-')) {
    negative = !negative;
    s = s.slice(0, -1);
  }
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return undefined;
  let n = Number(s);
  if (percent) n /= 100;
  return negative ? -n : n;
}

/** Dates as Excel serials, ISO, M/D/YYYY (US, as exported by Cognos), D-Mon-YYYY, with optional time. */
export function parseDate(v: unknown): string | null | undefined {
  if (isBlank(v)) return null;
  if (typeof v === 'number') return v > 59 && v < 80000 ? (excelSerialToISO(v) ?? undefined) : undefined;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  const s = String(v).trim();
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return validYmd(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : undefined;
  }
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) {
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    const [mo, d] = [Number(m[1]), Number(m[2])];
    return validYmd(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : undefined;
  }
  m = s.match(/^(\d{1,2})[- ]([A-Za-z]{3})[a-z]*[- ,]+(\d{4})/);
  if (m) {
    const mo = MONTHS[m[2]!.toLowerCase()];
    const [y, d] = [Number(m[3]), Number(m[1])];
    return mo && validYmd(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : undefined;
  }
  if (/^\d+(\.\d+)?$/.test(s)) return parseDate(Number(s));
  return undefined;
}

/** Cognos RunTime is HHMMSS as an integer (51907 = 05:19:07); Excel times are day fractions. */
export function parseTime(v: unknown): string | null | undefined {
  if (isBlank(v)) return null;
  if (typeof v === 'number' && v > 0 && v < 1) {
    const secs = Math.round(v * 86400);
    return `${pad(Math.floor(secs / 3600))}:${pad(Math.floor((secs % 3600) / 60))}:${pad(secs % 60)}`;
  }
  const s = String(v).trim();
  const colon = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (colon) return `${pad(Number(colon[1]))}:${colon[2]}:${colon[3] ?? '00'}`;
  if (/^\d{1,6}$/.test(s)) {
    const n = s.padStart(6, '0');
    const [h, mi, se] = [Number(n.slice(0, 2)), Number(n.slice(2, 4)), Number(n.slice(4, 6))];
    return h < 24 && mi < 60 && se < 60 ? `${n.slice(0, 2)}:${n.slice(2, 4)}:${n.slice(4, 6)}` : undefined;
  }
  return undefined;
}

export function parseBoolean(v: unknown): boolean | null | undefined {
  if (isBlank(v)) return null;
  if (typeof v === 'boolean') return v;
  const s = String(v).trim().toLowerCase();
  if (['true', 'yes', 'y', '1', 'x'].includes(s)) return true;
  if (['false', 'no', 'n', '0'].includes(s)) return false;
  return undefined;
}

export function cleanText(v: unknown): string | null {
  if (isBlank(v)) return null;
  if (typeof v === 'number' && Number.isInteger(v)) return String(v);
  return String(v).trim();
}

function convert(field: FieldDef, raw: unknown): { ok: true; value: unknown } | { ok: false } {
  let value: unknown;
  switch (field.type) {
    case 'number':
      value = parseNumber(raw);
      break;
    case 'date':
      value = parseDate(raw);
      break;
    case 'time':
      value = parseTime(raw);
      break;
    case 'boolean':
      value = parseBoolean(raw);
      break;
    default:
      value = cleanText(raw);
  }
  return value === undefined ? { ok: false } : { ok: true, value };
}

export interface NormalizedRow {
  rowNumber: number;
  values: Record<string, unknown>;
  raw: Record<string, unknown>;
}

export interface NormalizeResult {
  rows: NormalizedRow[];
  errors: RowError[];
  /** Rows dropped by an import rule (not errors), with the reason. */
  excluded: { rowNumber: number; reason: string }[];
  missingRequired: string[];
  /** Human-readable notes, e.g. how many blank cells received a fallback value. */
  notices: string[];
}

export function missingRequiredFields(kind: ImportKind, mapping: Mapping): string[] {
  return FIELDS[kind].filter((f) => f.required && !mapping[f.key]).map((f) => f.label);
}

/** Converts mapped cells to typed values, reporting conversion and required-value errors per row. */
export function normalizeRows(
  kind: ImportKind,
  table: ParsedTable,
  mapping: Mapping,
  options: ImportOptions,
): NormalizeResult {
  const fields = FIELDS[kind];
  const missingRequired = missingRequiredFields(kind, mapping);
  const rows: NormalizedRow[] = [];
  const errors: RowError[] = [];
  const excluded: { rowNumber: number; reason: string }[] = [];
  const fallbackUse = new Map<string, number>();
  if (missingRequired.length) return { rows, errors, excluded, missingRequired, notices: [] };

  const skipCodes = new Set(options.skipDefectCodes.map((c) => String(Number(c)) === 'NaN' ? c.trim() : String(Number(c))));

  table.rows.forEach((raw, i) => {
    const rowNumber = table.rowNumbers[i] ?? i + 2;
    const values: Record<string, unknown> = {};
    let failed = false;
    for (const f of fields) {
      const column = mapping[f.key];
      if (!column) {
        values[f.key] = null;
        continue;
      }
      const cell = raw[column];
      const c = convert(f, cell);
      if (!c.ok) {
        errors.push({ rowNumber, column, message: `${f.label}: "${String(cell)}" is not a valid ${f.type}`, rawValue: cell === null || cell === undefined ? null : String(cell) });
        failed = true;
        continue;
      }
      if ((c.value === null || c.value === '') && f.fallback !== undefined) {
        values[f.key] = f.fallback;
        fallbackUse.set(f.label, (fallbackUse.get(f.label) ?? 0) + 1);
        continue;
      }
      if (f.required && (c.value === null || c.value === '')) {
        errors.push({ rowNumber, column, message: `${f.label} is required`, rawValue: null });
        failed = true;
        continue;
      }
      values[f.key] = c.value;
    }
    if (failed) return;
    if (kind === 'defect_detail' && values.defect_code !== null && values.defect_code !== undefined) {
      const code = String(values.defect_code).trim();
      const normalized = /^\d+$/.test(code) ? String(Number(code)) : code;
      if (skipCodes.has(normalized)) {
        excluded.push({ rowNumber, reason: `Defect code ${code} is skipped by the source options` });
        return;
      }
    }
    rows.push({ rowNumber, values, raw });
  });
  const notices = [...fallbackUse].map(([label, n]) => {
    const f = fields.find((x) => x.label === label);
    return `${n} rows have a blank ${label}; "${String(f?.fallback)}" was used so their amounts still count.`;
  });
  return { rows, errors, excluded, missingRequired, notices };
}

/** Stable string hash (FNV-1a, 64-bit as two 32-bit halves) for row identity and change detection. */
export function hashString(s: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}
