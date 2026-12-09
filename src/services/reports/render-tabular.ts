import * as XLSX from 'xlsx';
import { csvLine, encodeCsv } from '../csv';
import { basicSections } from './flatten';
import { formatCell } from './format';
import { REPORT_INFO, type Report, type ValueFormat } from './model';

/** Excel number formats: cells keep raw numbers and display like the app (fractions as %, pp with its unit). */
const XLSX_FORMAT: Partial<Record<ValueFormat, string>> = {
  money: '"$"#,##0',
  acct: '"$"#,##0;("$"#,##0)',
  pct: '0.00%',
  pct1: '0.0%',
  pp: '+0.00" pp";-0.00" pp"',
  int: '#,##0',
};

function applyFormat(ws: XLSX.WorkSheet, row: number, col: number, f: ValueFormat) {
  const cell = ws[XLSX.utils.encode_cell({ r: row, c: col })] as XLSX.CellObject | undefined;
  const z = XLSX_FORMAT[f];
  if (cell && cell.t === 'n' && z) cell.z = z;
}

function headerRows(r: Report): (string | null)[][] {
  const h = r.header;
  return [
    [h.title],
    ['Report', REPORT_INFO[r.kind].label],
    ['Plant', h.plant || '—'],
    ['Prepared by', h.author || '—'],
    ['Period', h.period ? `${h.period.from} to ${h.period.to}` : 'Status on the generation date'],
    ['Filters', h.filters],
    ['Generated', h.generatedAt.replace('T', ' ').slice(0, 16) + ' UTC'],
    ...(h.notes ? [['Notes', h.notes]] : []),
  ];
}

/** Excel: a Report sheet with the header and KPIs, then one sheet per table with raw numbers (not text). */
export function reportToXlsx(r: Report): Uint8Array {
  const wb = XLSX.utils.book_new();
  const first: (string | number | null)[][] = headerRows(r);
  const kpiFormats: [number, ValueFormat][] = [];
  const sections = basicSections(r.sections);
  for (const s of sections) {
    if (s.kind === 'kpis') {
      first.push([], [s.title]);
      for (const k of s.items) {
        kpiFormats.push([first.length, k.format]);
        first.push([k.label, typeof k.value === 'number' ? k.value : (k.value ?? null), k.sub ?? null]);
      }
      if(s.note)first.push([s.note]);
    } else if (s.kind === 'text') {
      first.push([], [s.title], ...s.lines.map((l) => [l]));
    } else if (s.kind === 'bars') {
      first.push([], [s.title], ...s.items.map((i) => [i.label, i.value]));
    }
  }
  const sheet = XLSX.utils.aoa_to_sheet(first);
  for (const [row, f] of kpiFormats) applyFormat(sheet, row, 1, f);
  sheet['!cols'] = [{ wch: 28 }, { wch: 16 }, { wch: 40 }];
  XLSX.utils.book_append_sheet(wb, sheet, 'Report');
  const used = new Set<string>(['Report']);
  for (const s of sections) {
    if (s.kind !== 'table') continue;
    const clean = s.title.replace(/[\\/?*[\]:]/g, ' ');
    let name = clean.slice(0, 31);
    for (let i = 2; used.has(name); i++) name = `${clean.slice(0, 27)} ${i}`;
    used.add(name);
    const aoa = [s.columns.map((c) => (c.pending ? `${c.label} (pending validation)` : c.label)), ...[...s.rows, ...(s.summary ? [s.summary] : [])].map((row) => s.columns.map((c) => row[c.key] ?? null))];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    for (let r = 1; r < aoa.length; r++) s.columns.forEach((c, i) => applyFormat(ws, r, i, c.format));
    if(s.note)XLSX.utils.sheet_add_aoa(ws,[[],['Note',s.note]],{origin:-1});
    ws['!cols'] = s.columns.map((c) => ({ wch: Math.min(40, Math.max(10, c.label.length + 2)) }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

/** CSV: header lines, then every section in order (tables keep raw numbers; KPIs carry the raw value and the value as shown). */
export function reportToCsv(r: Report): Uint8Array {
  const lines: string[] = headerRows(r).map(csvLine);
  for (const s of basicSections(r.sections)) {
    lines.push('', csvLine([s.title]));
    if (s.kind === 'kpis') {
      lines.push(csvLine(['Indicator', 'Value', 'Shown as', 'Detail']));
      for (const k of s.items) lines.push(csvLine([k.label, k.value, formatCell(k.value ?? null, k.format), k.sub]));
    } else if (s.kind === 'bars') for (const i of s.items) lines.push(csvLine([i.label, i.value]));
    else if (s.kind === 'text') for (const l of s.lines) lines.push(csvLine([l]));
    else {
      lines.push(csvLine(s.columns.map((c) => (c.pending ? `${c.label} (pending validation)` : c.label))));
      for (const row of [...s.rows, ...(s.summary ? [s.summary] : [])]) lines.push(csvLine(s.columns.map((c) => row[c.key])));
    }
    if('note' in s && s.note)lines.push(csvLine(['Note',s.note]));
  }
  return encodeCsv(lines);
}

export { formatCell };
