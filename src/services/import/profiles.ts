/**
 * Import profiles: the target fields of each kind of source file and the header names that map
 * to them automatically. Defaults follow the Power Query sources of the original workbook.
 */
export type ImportKind = 'workloss_detail' | 'defect_detail' | 'defect_catalog';
export type FieldType = 'text' | 'number' | 'date' | 'time' | 'boolean';

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  aliases: string[];
  help?: string;
  /** Value used when the cell is blank, so the row is kept (the workbook keeps such rows too). */
  fallback?: string | number;
}

export const WORKLOSS_FIELDS: FieldDef[] = [
  { key: 'order_number', label: 'Processing Order', type: 'text', required: true, aliases: ['Processing Order', 'PO', 'Order', 'OrderNum'] },
  { key: 'program', label: 'Program', type: 'text', required: true, fallback: 'UNASSIGNED', aliases: ['PPS - Program', 'PPS Program', 'PPSProgram', 'Program'] },
  { key: 'machine', label: 'Machine', type: 'text', required: true, fallback: 'UNKNOWN', aliases: ['Machine', 'LamMachine'] },
  { key: 'production_date', label: 'Production date', type: 'date', required: true, aliases: ['RunDate', 'Run Date', 'Production Date'] },
  { key: 'finished_goods_cost', label: 'Finished goods cost', type: 'number', required: true, fallback: 0, aliases: ['Finished Goods Cost', 'FGC'] },
  { key: 'net_workloss', label: 'Net Workloss $', type: 'number', required: true, fallback: 0, aliases: ['Net Workloss $', 'Net Workloss', 'Net WL'] },
  { key: 'pre_lam_alloc', label: 'Pre-Lam Alloc $', type: 'number', aliases: ['Pre-Lam Alloc $', 'Pre-Lam Alloc', 'PreLam'] },
  { key: 'unexplained_cost', label: 'Unexplained cost', type: 'number', aliases: ['Unexplained Cost'] },
  { key: 'unexplained_qty', label: 'Unexplained qty', type: 'number', aliases: ['Unexplained Qty'] },
  { key: 'component', label: 'Component (raw stock item)', type: 'text', aliases: ['Raw Stock Item', 'Component'], help: 'One cost row per order and component.' },
  { key: 'report_date', label: 'Report date', type: 'date', aliases: ['ReportDate', 'Report Date'], help: 'Snapshot date. When missing, taken from the file name.' },
  { key: 'stock_item', label: 'Stock item', type: 'text', aliases: ['Stock Item', 'Item'] },
  { key: 'class', label: 'Class', type: 'text', aliases: ['Class'] },
  { key: 'subprogram', label: 'Subprogram (flame setup)', type: 'text', aliases: ['FlameSetup', 'Flame Setup', 'Subprogram'] },
  { key: 'run_time', label: 'Run time (HHMMSS)', type: 'time', aliases: ['RunTime', 'Run Time'] },
  { key: 'shift', label: 'Shift', type: 'text', aliases: ['Shift'] },
  { key: 'shift_date', label: 'Shift date', type: 'date', aliases: ['Shift Date'] },
  { key: 'produced_qty', label: 'Produced qty', type: 'number', aliases: ['Finished Qty', 'Produced Qty'] },
  { key: 'rejected_qty', label: 'Rejected qty', type: 'number', aliases: ['Shawmut Explained Defect Qty', 'Rejected Qty'] },
  { key: 'gross_workloss', label: 'Gross Workloss $', type: 'number', aliases: ['Gross Worklss $', 'Gross Workloss $', 'Gross Workloss'], help: 'Cognos spells the column “Gross Worklss $”. Left empty (not zero) when the file has no such column.' },
  { key: 'to_be_reworked_qty', label: 'To Be Reworked Qty', type: 'number', aliases: ['To Be Reworked Qty'] },
  { key: 'order_status', label: 'Order status', type: 'text', aliases: ['Order Status'] },
];

export const DEFECT_FIELDS: FieldDef[] = [
  { key: 'order_number', label: 'Order number', type: 'text', required: true, aliases: ['OrderNum', 'Processing Order', 'Order'] },
  { key: 'defect', label: 'Defect description', type: 'text', required: true, aliases: ['Description', 'Defect', 'Defect Description'] },
  { key: 'cost', label: 'Defect cost', type: 'number', required: true, fallback: 0, aliases: ['Defect Cost', 'Cost'] },
  { key: 'quantity', label: 'Quantity', type: 'number', aliases: ['Qty', 'Quantity'] },
  { key: 'defect_date', label: 'Defect date', type: 'date', aliases: ['DefectDate', 'Defect Date'] },
  { key: 'roll_id', label: 'Roll ID', type: 'text', aliases: ['RollID', 'Roll ID'] },
  { key: 'defect_code', label: 'Defect code', type: 'text', aliases: ['DefectCode', 'Defect Code'], help: 'Used by the "skip defect codes" option.' },
];

export const CATALOG_FIELDS: FieldDef[] = [
  { key: 'defect', label: 'Defect description', type: 'text', required: true, aliases: ['Defect Description', 'Description', 'Defect'] },
  { key: 'ranking_rule', label: 'Ranking rule (INCLUDE/EXCLUDE)', type: 'text', aliases: ['Ranking Rule', 'Rule'] },
  { key: 'category', label: 'Classification', type: 'text', aliases: ['Classification', 'Category'], help: 'Process-related, Non-process, Operational losses or Unexplained (NON-PROCESS / EXTERNAL is read as Non-process).' },
  { key: 'active', label: 'Active', type: 'boolean', aliases: ['Active'] },
];

export const FIELDS: Record<ImportKind, FieldDef[]> = {
  workloss_detail: WORKLOSS_FIELDS,
  defect_detail: DEFECT_FIELDS,
  defect_catalog: CATALOG_FIELDS,
};

export const KIND_LABEL: Record<ImportKind, string> = {
  workloss_detail: 'Workloss detail',
  defect_detail: 'Defect detail',
  defect_catalog: 'Defect catalog',
};

export interface ImportOptions {
  /** Jomar rule: rows with these defect codes are not imported (the workbook drops code 3). */
  skipDefectCodes: string[];
  /** Report date when neither a column nor the file name provides one (ISO). */
  fallbackReportDate: string | null;
  /**
   * When one file holds several snapshots (report dates) of the same order, keep only the latest
   * (default) or add them all together, as summing the raw rows would.
   */
  keepAllSnapshots: boolean;
}

export const DEFAULT_OPTIONS: ImportOptions = { skipDefectCodes: ['3'], fallbackReportDate: null, keepAllSnapshots: false };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9$%]+/g, '');

/** Maps each target field to the first source header matching one of its aliases. */
export function autoMap(kind: ImportKind, headers: string[]): Record<string, string | null> {
  const byNorm = new Map(headers.map((h) => [norm(h), h]));
  const used = new Set<string>();
  const mapping: Record<string, string | null> = {};
  for (const f of FIELDS[kind]) {
    const hit = f.aliases.map((a) => byNorm.get(norm(a))).find((h): h is string => Boolean(h) && !used.has(h as string));
    mapping[f.key] = hit ?? null;
    if (hit) used.add(hit);
  }
  return mapping;
}

/** Guesses the file kind from its name and headers. */
export function detectKind(fileName: string, headers: string[]): ImportKind | null {
  const name = fileName.toLowerCase();
  if (name.includes('jomar') || name.includes('defect_details')) return 'defect_detail';
  if (name.includes('workloss')) return 'workloss_detail';
  const h = new Set(headers.map(norm));
  if (h.has(norm('Net Workloss $')) && h.has(norm('Finished Goods Cost'))) return 'workloss_detail';
  if (h.has(norm('Defect Cost')) && (h.has(norm('OrderNum')) || h.has(norm('Description')))) return 'defect_detail';
  if (h.has(norm('Ranking Rule'))) return 'defect_catalog';
  return null;
}

/** Workbook sheets known to hold importable tables. */
export const KNOWN_SHEETS: Record<string, ImportKind> = {
  _Staging_Workloss: 'workloss_detail',
  'Defect Catalog': 'defect_catalog',
};

const validISO = (y: string, m: string, d: string): string | null => {
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === iso ? iso : null;
};

/**
 * Report date embedded in a file name: Jomar_Defect_Details_2026-11-30.csv (year first) or
 * Workloss_Full_Detail_11-30-2026.csv (Cognos, month first; read as day first only when the first number is above 12).
 * Month and day may have one digit (Workloss_Full_Detail_9-30-2026.csv, as Cognos names September files).
 */
export function reportDateFromFileName(fileName: string): string | null {
  const iso = fileName.match(/(?<!\d)(\d{4})[-_.](\d{1,2})[-_.](\d{1,2})(?!\d)/);
  if (iso) return validISO(iso[1]!, iso[2]!, iso[3]!);
  const us = fileName.match(/(?<!\d)(\d{1,2})[-_.](\d{1,2})[-_.](\d{4})(?!\d)/);
  if (!us) return null;
  const [a, b, y] = [us[1]!, us[2]!, us[3]!];
  return Number(a) > 12 ? validISO(y, b, a) : validISO(y, a, b);
}

/** Machine process type inferred from Shawmut naming (SLF = flame laminator, SLO = oven). */
export function inferProcessType(code: string): 'flame' | 'bake' | 'other' {
  const c = code.toUpperCase();
  if (c.startsWith('SLF')) return 'flame';
  if (c.startsWith('SLO')) return 'bake';
  return 'other';
}

const KIND_ORDER: Record<ImportKind, number> = { workloss_detail: 0, defect_catalog: 1, defect_detail: 2 };

/**
 * Order of "Import all": orders first (Cognos, oldest first), so every defect row finds its order; then the catalog;
 * then defect exports newest first. A Jomar export replaces the days it covers unless a newer export already did,
 * so newest first refreshes each day once, from the newest export that covers it.
 */
export function importOrder(a: { file: { name: string }; kind: ImportKind | null }, b: { file: { name: string }; kind: ImportKind | null }): number {
  const k = KIND_ORDER[a.kind!] - KIND_ORDER[b.kind!];
  if (k) return k;
  const da = reportDateFromFileName(a.file.name) ?? '';
  const db = reportDateFromFileName(b.file.name) ?? '';
  return a.kind === 'defect_detail' ? db.localeCompare(da) : da.localeCompare(db);
}
