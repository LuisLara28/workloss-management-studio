import { z } from 'zod';
import {
  BUSINESS_UNIT, CONTRACTS, FLAME_MACHINES, INSPECTION_MACHINES, PLANT, type ColumnSpec, type SourceContract, type SourceId,
} from './contracts';
import { decodeUtf16Le, parseTsv, TsvError } from './tsv';

/**
 * Validation of one manifest and its data file. Nothing is trimmed into apparent validity: a structural problem
 * rejects the whole file with the reason and the rows involved; row-level oddities become anomalies (flags for
 * review), never corrections. Pure: no database, no file access.
 */

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

const manifestSchema = z.object({
  report: z.string().min(1),
  requested_start: z.string().regex(ISO),
  requested_end: z.string().regex(ISO),
  downloaded_at: z.string().optional(),
  manual_filter_confirmation: z.boolean().optional(),
  filter_verification: z.string().nullable().optional(),
  validation: z.string().optional(),
  sha256: z.string().regex(/^[0-9a-fA-F]{64}$/),
  file: z.string().min(1),
  summary: z.array(z.object({ records_with_order: z.number().int().nonnegative().optional() }).passthrough()).optional(),
}).passthrough();
export type Manifest = z.infer<typeof manifestSchema>;

export type Value = string | number | null;
export interface NormalizedRow {
  rowNumber: number;
  line: number;
  /** Field texts exactly as read, in source order. */
  fields: string[];
  detail: boolean;
  exclusion: string | null;
  values: Record<string, Value>;
}

export type Severity = 'info' | 'warning' | 'critical';
export interface AnomalyDraft {
  code: string;
  severity: Severity;
  rowNumber: number | null;
  machine?: string | null;
  order?: string | null;
  item?: string | null;
  date?: string | null;
  value?: number | null;
  message: string;
}

export interface ValidationIssue {
  message: string;
  rows?: number[];
}

export interface Evaluation {
  source: SourceId;
  folder: string;
  manifest: Manifest | null;
  manifestText: string;
  fileName: string | null;
  sha256: string | null;
  sizeBytes: number | null;
  periodStart: string | null;
  periodEnd: string | null;
  /** YYYY-MM when the period is one full calendar month or a month to date (day 1 up to a day of that month). */
  periodKey: string | null;
  /** True for a month to date: it counts for its month until a longer month to date or the full month replaces it. */
  partialMonth: boolean;
  downloadedAt: string | null;
  scope: 'row_verified' | 'manually_confirmed' | null;
  outcome: 'valid' | 'rejected' | 'review';
  reason: string | null;
  issues: ValidationIssue[];
  header: string[];
  rows: NormalizedRow[];
  physicalRows: number;
  detailRows: number;
  excludedRows: number;
  observedMin: string | null;
  observedMax: string | null;
  anomalies: AnomalyDraft[];
}

const validDate = (iso: string) => {
  if (!ISO.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
const lastDayOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** YYYY-MM when start..end is exactly one calendar month. */
export function fullMonth(start: string, end: string): string | null {
  if (!validDate(start) || !validDate(end)) return null;
  const [y, m, d] = start.split('-').map(Number) as [number, number, number];
  if (d !== 1) return null;
  const expected = `${start.slice(0, 7)}-${String(lastDayOfMonth(y, m)).padStart(2, '0')}`;
  return end === expected ? start.slice(0, 7) : null;
}
/** YYYY-MM when start..end runs from day 1 to an earlier day of the same month (a month to date), else null. */
export function monthToDate(start: string, end: string): string | null {
  if (!validDate(start) || !validDate(end) || start.slice(8) !== '01' || end.slice(0, 7) !== start.slice(0, 7) || end < start) return null;
  return fullMonth(start, end) ? null : start.slice(0, 7);
}

/**
 * Which of two valid files of the same source and month counts: a full month beats a month to date, a longer month
 * to date beats a shorter one, and between equal periods the later download wins (an older file never displaces a newer).
 */
export function outranks(a: { start: string | null; end: string | null; downloadedAt: string | null }, b: { start: string | null; end: string | null; downloadedAt: string | null }): boolean {
  const aFull = Boolean(a.start && a.end && fullMonth(a.start, a.end));
  const bFull = Boolean(b.start && b.end && fullMonth(b.start, b.end));
  if (aFull !== bFull) return aFull;
  if (!aFull && (a.end ?? '') !== (b.end ?? '')) return (a.end ?? '') > (b.end ?? '');
  return (a.downloadedAt ?? '') >= (b.downloadedAt ?? '');
}

/** Calendar days of start..end, as ISO dates (no time zone involved). */
export function daysBetween(start: string, end: string): string[] {
  const out: string[] = [];
  const [y, m, d] = start.split('-').map(Number) as [number, number, number];
  for (let t = Date.UTC(y, m - 1, d); ; t += 86_400_000) {
    const iso = new Date(t).toISOString().slice(0, 10);
    if (iso > end) break;
    out.push(iso);
    if (out.length > 400) break;
  }
  return out;
}

function readField(spec: ColumnSpec, raw: string): { value: Value; error?: string } {
  const t = raw.trim();
  if (t === '') return { value: null };
  switch (spec.kind) {
    case 'id':
    case 'text':
      return { value: t };
    case 'num':
      return NUMBER.test(t) ? { value: Number(t) } : { value: null, error: `"${raw}" is not a number with a decimal point` };
    case 'iso':
      return validDate(t) ? { value: t } : { value: null, error: `"${raw}" is not a YYYY-MM-DD date` };
    case 'ymd': {
      const iso = /^\d{8}$/.test(t) ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}` : '';
      return validDate(iso) ? { value: iso } : { value: null, error: `"${raw}" is not a YYYYMMDD date` };
    }
    case 'mdy': {
      const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
      const iso = m ? `${m[3]}-${m[1]}-${m[2]}` : '';
      return validDate(iso) ? { value: iso } : { value: null, error: `"${raw}" is not an MM/DD/YYYY date` };
    }
    case 'hms': {
      if (!/^\d{1,6}$/.test(t)) return { value: null, error: `"${raw}" is not an HHMMSS time` };
      const p = t.padStart(6, '0');
      const [h, mi, s] = [Number(p.slice(0, 2)), Number(p.slice(2, 4)), Number(p.slice(4, 6))];
      if (h > 23 || mi > 59 || s > 59) return { value: null, error: `"${raw}" is not a valid HHMMSS time` };
      return { value: `${p.slice(0, 2)}:${p.slice(2, 4)}:${p.slice(4, 6)}` };
    }
  }
}

/** Maps the file header to the contract: exact text and order after the contract's own aliases. */
export function checkHeader(contract: SourceContract, header: string[]): string | null {
  const mapped = header.map((h) => contract.aliases[h] ?? h);
  const expected = contract.columns.map((c) => c.header);
  const counts = new Map<string, number>();
  for (const h of mapped) counts.set(h, (counts.get(h) ?? 0) + 1);
  const allowed = new Map<string, number>();
  for (const h of expected) allowed.set(h, (allowed.get(h) ?? 0) + 1);
  const dup = [...counts].filter(([h, n]) => n > 1 && n !== allowed.get(h)).map(([h]) => h);
  if (dup.length) return `Unexpected duplicated header: ${dup.join(', ')}`;
  if (mapped.length !== expected.length || mapped.some((h, i) => h !== expected[i])) {
    const missing = expected.filter((h) => !mapped.includes(h));
    const extra = mapped.filter((h) => !expected.includes(h));
    const order = !missing.length && !extra.length ? ' (columns in a different order)' : '';
    return `Header does not match contract v1${order}.${missing.length ? ` Missing: ${missing.join(', ')}.` : ''}${extra.length ? ` Unexpected: ${extra.join(', ')}.` : ''}`;
  }
  return null;
}

const sample = (rows: number[]) => (rows.length > 10 ? `${rows.slice(0, 10).join(', ')} and ${rows.length - 10} more` : rows.join(', '));

export interface EvaluateInput {
  source: SourceId;
  /** Folder of the manifest, relative to the Productivity Reports root, with forward slashes. */
  folder: string;
  manifestText: string;
  /** The data file named by the manifest, or null when it is missing. */
  data: Uint8Array | null;
  /** SHA-256 of data, lowercase hex. */
  sha256: string | null;
}

export function evaluate(input: EvaluateInput): Evaluation {
  const contract = CONTRACTS[input.source];
  const ev: Evaluation = {
    source: input.source, folder: input.folder, manifest: null, manifestText: input.manifestText, fileName: null,
    sha256: input.sha256, sizeBytes: input.data?.length ?? null, periodStart: null, periodEnd: null, periodKey: null, downloadedAt: null,
    partialMonth: false, scope: null, outcome: 'rejected', reason: null, issues: [], header: [], rows: [], physicalRows: 0, detailRows: 0, excludedRows: 0,
    observedMin: null, observedMax: null, anomalies: [],
  };
  const reject = (reason: string, issues: ValidationIssue[] = []) => {
    ev.outcome = 'rejected';
    ev.reason = reason;
    ev.issues = issues.length ? issues : [{ message: reason }];
    ev.rows = [];
    ev.anomalies = [];
    return ev;
  };

  // Manifest -----------------------------------------------------------------------------------------------
  let json: unknown;
  try {
    json = JSON.parse(input.manifestText);
  } catch {
    return reject('manifest.json is not valid JSON.');
  }
  const parsed = manifestSchema.safeParse(json);
  if (!parsed.success) return reject(`manifest.json is incomplete: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'manifest'} ${i.message}`).join('; ')}.`);
  const m = parsed.data;
  ev.manifest = m;
  ev.fileName = m.file;
  ev.periodStart = m.requested_start;
  ev.periodEnd = m.requested_end;
  ev.downloadedAt = m.downloaded_at ?? null;
  if (!contract.reports.includes(m.report)) return reject(`The manifest is for "${m.report}", not a ${contract.label} report (${contract.reports.join(' / ')}).`);
  if (m.validation && m.validation !== 'structural_only') return reject(`The downloader marked this export "${m.validation}".`);
  if (!/^[^\\/:*?"<>|]+$/.test(m.file) || m.file === '.' || m.file === '..') return reject(`The manifest names an unsafe data file: "${m.file}".`);
  if (!validDate(m.requested_start) || !validDate(m.requested_end) || m.requested_start > m.requested_end) return reject('The requested period in the manifest is not a valid date range.');
  const periodDir = input.folder.split('/')[1] ?? '';
  if (/^\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}$/.test(periodDir) && periodDir !== `${m.requested_start}_${m.requested_end}`) {
    return reject(`The folder ${periodDir} does not match the requested period ${m.requested_start} to ${m.requested_end}.`);
  }
  ev.periodKey = fullMonth(m.requested_start, m.requested_end) ?? monthToDate(m.requested_start, m.requested_end);
  ev.partialMonth = ev.periodKey !== null && !fullMonth(m.requested_start, m.requested_end);

  // File integrity -----------------------------------------------------------------------------------------
  if (!input.data) return reject(`The data file ${m.file} named by the manifest is missing.`);
  if (!input.sha256 || input.sha256.toLowerCase() !== m.sha256.toLowerCase()) {
    return reject(`SHA-256 mismatch: the manifest expects ${m.sha256.toLowerCase()}, the file is ${input.sha256 ?? 'unreadable'}.`);
  }

  // Structure -----------------------------------------------------------------------------------------------
  let header: string[];
  let records: { line: number; fields: string[] }[];
  try {
    const tsv = parseTsv(decodeUtf16Le(input.data));
    header = tsv.header;
    records = tsv.rows;
  } catch (e) {
    return reject(e instanceof TsvError ? e.message : `The file cannot be read: ${String(e)}`);
  }
  ev.header = header;
  const headerError = checkHeader(contract, header);
  if (headerError) return reject(headerError);
  const width = header.length;
  const wrongWidth = records.filter((r) => r.fields.length !== width).map((r) => r.line);
  if (wrongWidth.length) return reject(`${wrongWidth.length} rows do not have ${width} fields.`, [{ message: `Lines with another number of fields: ${sample(wrongWidth)}`, rows: wrongWidth.slice(0, 200) }]);

  const issues = new Map<string, number[]>();
  const issue = (message: string, row: number) => {
    const list = issues.get(message) ?? [];
    list.push(row);
    issues.set(message, list);
  };
  ev.physicalRows = records.length;
  records.forEach((rec, i) => {
    const rowNumber = i + 1;
    const values: Record<string, Value> = {};
    contract.columns.forEach((spec, ci) => {
      const r = readField(spec, rec.fields[ci]!);
      values[spec.key] = r.value;
      if (r.error) issue(`${spec.header}: ${r.error}`, rec.line);
    });
    let detail = true;
    let exclusion: string | null = null;
    if (contract.id === 'setup' && values.order_num === null) {
      detail = false;
      const others = ['sold_to_name', 'stock_item', 'description', 'setup_doc'].every((k) => values[k] === null);
      exclusion = others && values.qty !== null ? 'Total row: no order, stock item, description or setup document (Qty only)' : 'No order number';
    }
    if (detail) {
      for (const spec of contract.columns) if (spec.required && values[spec.key] === null) issue(`${spec.header} is blank`, rec.line);
    }
    ev.rows.push({ rowNumber, line: rec.line, fields: rec.fields, detail, exclusion, values });
  });
  const details = ev.rows.filter((r) => r.detail);
  ev.detailRows = details.length;
  ev.excludedRows = ev.rows.length - details.length;

  // Business scope checks: plant, business unit, dates inside the requested period.
  for (const r of details) {
    if (contract.plantKey && r.values[contract.plantKey] !== null && r.values[contract.plantKey] !== PLANT) issue(`Plant is not ${PLANT}`, r.line);
    if (contract.businessUnitKey && r.values[contract.businessUnitKey] !== null && r.values[contract.businessUnitKey] !== BUSINESS_UNIT) issue(`Business unit is not ${BUSINESS_UNIT}`, r.line);
    for (const k of contract.dateKeys) {
      const d = r.values[k];
      if (typeof d === 'string' && (d < m.requested_start || d > m.requested_end)) issue(`${k === 'run_date_display' ? 'Run Date (MM/DD/YYYY)' : contract.columns.find((c) => c.key === k)!.header} outside the requested period`, r.line);
    }
    if (contract.id === 'inspection' && r.values.run_date_key !== null && r.values.run_date_key !== r.values.run_date_display) issue('The two Run Date columns disagree', r.line);
  }
  if (issues.size) {
    const list = [...issues].map(([message, rows]) => ({ message: `${message}: ${rows.length} row${rows.length === 1 ? '' : 's'} (lines ${sample(rows)})`, rows: rows.slice(0, 200) }));
    return reject(list.map((l) => l.message).join(' · '), list);
  }
  const expected = m.summary?.reduce<number | null>((a, s) => (s.records_with_order === undefined ? a : (a ?? 0) + s.records_with_order), null) ?? null;
  if (expected !== null && expected !== ev.detailRows) return reject(`The manifest reports ${expected} records, the file has ${ev.detailRows} detail rows.`);

  const dates = details.flatMap((r) => contract.dateKeys.slice(0, 1).map((k) => r.values[k])).filter((d): d is string => typeof d === 'string').sort();
  ev.observedMin = dates[0] ?? null;
  ev.observedMax = dates[dates.length - 1] ?? null;
  ev.anomalies = rowAnomalies(contract, details);
  if (contract.dateKeys.length) {
    const seen = new Set(dates);
    const missing = daysBetween(m.requested_start, m.requested_end).filter((d) => !seen.has(d));
    if (missing.length) {
      ev.anomalies.push({
        code: 'coverage_gap', severity: 'info', rowNumber: null, value: missing.length,
        message: `${missing.length} day${missing.length === 1 ? '' : 's'} of the period without rows (not proof of no production): ${missing.join(', ')}`,
      });
    }
  }

  // Scope and period: a calendar month, or a month to date, with a verified or confirmed scope can become active.
  if (contract.dateKeys.length) ev.scope = 'row_verified';
  else if (m.manual_filter_confirmation === true) ev.scope = 'manually_confirmed';
  ev.outcome = 'valid';
  if (!ev.periodKey) {
    ev.outcome = 'review';
    ev.reason = `The period ${m.requested_start} to ${m.requested_end} is neither one calendar month nor a month to date from day 1; it is staged for review so it cannot be counted twice.`;
  } else if (!ev.scope) {
    ev.outcome = 'review';
    ev.reason = 'This source has no row-level date, plant or machine and the manifest does not confirm the filters. Confirm the scope before it counts.';
  }
  return ev;
}

const num = (v: Value | undefined) => (typeof v === 'number' ? v : null);
const str = (v: Value | undefined) => (typeof v === 'string' ? v : null);

function rowAnomalies(contract: SourceContract, rows: NormalizedRow[]): AnomalyDraft[] {
  const out: AnomalyDraft[] = [];
  const add = (r: NormalizedRow, code: string, severity: Severity, message: string, value: number | null = null, date: Value = null) =>
    out.push({
      code, severity, rowNumber: r.rowNumber, machine: str(r.values.machine ?? null), order: str(r.values[contract.orderKey] ?? null),
      item: str(r.values[contract.itemKey] ?? null), date: str(date), value, message,
    });
  // A repeated candidate key is flagged for investigation, never dropped.
  if (contract.candidateKey.length) {
    const seen = new Map<string, number>();
    for (const r of rows) {
      const key = contract.candidateKey.map((k) => r.values[k] ?? '').join('\u001f');
      const first = seen.get(key);
      if (first !== undefined) add(r, 'duplicate_key', 'warning', `Repeats the candidate key of row ${first}; kept and counted, review upstream.`);
      else seen.set(key, r.rowNumber);
    }
  }
  for (const r of rows) {
    const v = r.values;
    switch (contract.id) {
      case 'oee': {
        const date = v.run_date ?? null;
        const R = num(v.run_hours), S = num(v.std_hours), Q = num(v.qty_run), F = num(v.fq_run), D = num(v.down_hours), B = num(v.break_hours);
        if (!FLAME_MACHINES.includes(String(v.machine) as (typeof FLAME_MACHINES)[number])) add(r, 'oee_outside_flame_scope', 'info', `Machine ${v.machine} is not SLF01 or SLF02; left out of Flame OEE.`, null, date);
        const missing = (['qty_run', 'std_hours', 'fq_run'] as const).filter((k) => v[k] === null).map((k) => ({ qty_run: 'QtyRun', std_hours: 'StdHours', fq_run: 'FQRun' })[k]);
        if (missing.length) add(r, 'oee_missing_component', 'info', `Missing ${missing.join(', ')}; the row adds its other components, nothing is filled with 0.`, null, date);
        if (R !== null && R <= 0) add(r, 'oee_nonpositive_run_hours', 'warning', `RunHours is ${R}; kept as reported.`, R, date);
        const perf = R !== null && R > 0 && S !== null ? S / R : null;
        const qual = Q !== null && Q > 0 && F !== null ? F / Q : null;
        const avail = R !== null && D !== null && B !== null && R + D - B > 0 ? R / (R + D - B) : null;
        if (perf !== null && perf > 1) add(r, 'oee_performance_over_100', 'warning', `Performance ${(perf * 100).toFixed(1)}% (StdHours above RunHours); not clipped.`, perf, date);
        if (qual !== null && qual > 1) add(r, 'oee_quality_over_100', 'warning', `Quality ${(qual * 100).toFixed(1)}% (FQRun above QtyRun); not clipped.`, qual, date);
        if (avail !== null && perf !== null && qual !== null && avail * perf * qual > 1) add(r, 'oee_over_100', 'warning', `Row OEE ${(avail * perf * qual * 100).toFixed(1)}%; not clipped.`, avail * perf * qual, date);
        for (const [calc, src, name] of [[avail, v.src_availability, 'Equipment Availability'], [perf, v.src_performance, 'Performance Efficiency'], [qual, v.src_quality, 'Quality Rate']] as const) {
          if (calc !== null && typeof src === 'number' && Math.abs(calc - src) > 0.0001) add(r, 'oee_ratio_mismatch', 'warning', `${name} in the file is ${src}, the components give ${calc.toFixed(6)}.`, src, date);
        }
        break;
      }
      case 'events': {
        const e = num(v.elapsed_hours);
        const date = v.start_date ?? null;
        if (e === null) add(r, 'event_missing_elapsed', 'warning', 'ElapsedTime is blank; the event has no duration (not 0).', null, date);
        else if (e < 0) add(r, 'event_negative_elapsed', 'critical', `ElapsedTime is ${e} h.`, e, date);
        else if (e > 24) add(r, 'event_over_24h', 'warning', `ElapsedTime ${e.toFixed(2)} h is longer than a day; kept, review before using it as loss.`, e, date);
        const status = str(v.status);
        if (status !== 'Running' && status !== 'DownTime') add(r, 'event_unknown_status', 'warning', `Status "${status ?? ''}" is neither Running nor DownTime.`, null, date);
        if (status === 'DownTime' && v.downtime_reason === null) add(r, 'event_downtime_without_reason', 'info', 'DownTime without a reason; counted as unknown downtime.', e, date);
        break;
      }
      case 'inspection': {
        const machine = String(v.machine);
        const date = v.run_date_key ?? null;
        if (!INSPECTION_MACHINES.includes(machine as (typeof INSPECTION_MACHINES)[number])) {
          add(r, 'inspection_outside_scope', 'info', `Machine ${machine} is not SLI01–SLI08; kept, left out of the inspection KPIs.`, null, date);
          break;
        }
        const n = (k: string) => num(v[k] ?? null);
        const staffed = n('staffed_hrs'), web = n('web_moving_hrs'), tasks = n('tasks_at_standard_hrs'), logged = n('logged_downtime_hrs'), variance = n('variance_hrs');
        if (staffed !== null && web !== null && tasks !== null && logged !== null && variance !== null && Math.abs(staffed - (web + tasks + logged - variance)) > 0.001) {
          add(r, 'inspection_staffed_identity', 'warning', `Staffed HRS ${staffed} ≠ Web Moving + Tasks @ Standard + Logged Downtime − Variance (${(web + tasks + logged - variance).toFixed(5)}).`, staffed, date);
        }
        const parts = ['finished_roll_downtime_hrs', 'aframes_loaded_downtime_hrs', 'defects_downtime_hrs', 'cutouts_downtime_hrs', 'order_change_downtime_hrs', 'break_downtime_hrs'].map(n);
        if (tasks !== null && parts.every((p) => p !== null) && Math.abs(tasks - parts.reduce((a, p) => a + p!, 0)) > 0.001) {
          add(r, 'inspection_tasks_sum', 'warning', `Tasks @ Standard HRS ${tasks} ≠ the sum of its six task fields.`, tasks, date);
        }
        const q = n('actual_quantity'), speed = n('speed');
        if (q === null) add(r, 'inspection_missing_quantity', 'info', 'Actual Quantity is blank; kept as missing.', null, date);
        else if (speed !== null && speed > 0 && web !== null && Math.abs(web - q / speed / 60) > 0.001) {
          add(r, 'inspection_web_moving', 'warning', `Web Moving HRS ${web} ≠ Actual Quantity / Speed / 60 (${(q / speed / 60).toFixed(6)}).`, web, date);
        }
        break;
      }
      case 'rolls': {
        const machine = String(v.machine);
        const date = v.mfg_date ?? null;
        if (!INSPECTION_MACHINES.includes(machine as (typeof INSPECTION_MACHINES)[number])) break;
        if (v.uom === 'YD' && v.conv_to_yards === null) add(r, 'roll_yd_without_conversion', 'info', 'YD roll without Conv To Yards; its quantity is already in yards and is kept.', num(v.net_qty), date);
        if (v.uom !== 'YD') add(r, 'roll_unconverted_uom', 'info', `Unit ${v.uom ?? 'blank'}: kept apart from yards until the conversion is confirmed.`, num(v.net_qty), date);
        break;
      }
      case 'setup': {
        if (v.setup_doc === null) add(r, 'setup_blank_document', 'info', 'No setup document: unresolved, not a missing match.');
        const q = num(v.qty);
        if (q !== null && q < 0) add(r, 'setup_negative_qty', 'info', `Qty ${q}: adjustment kept; Qty is never totalled.`, q);
        break;
      }
    }
  }
  // Within inspection scope a roll ID is expected once per file.
  if (contract.id === 'rolls') {
    const seen = new Map<string, number>();
    for (const r of rows) {
      if (!INSPECTION_MACHINES.includes(String(r.values.machine) as (typeof INSPECTION_MACHINES)[number])) continue;
      const id = String(r.values.roll_id);
      if (seen.has(id)) add(r, 'roll_id_repeated', 'warning', `Roll ID ${id} also on row ${seen.get(id)}.`);
      else seen.set(id, r.rowNumber);
    }
  }
  return out;
}
